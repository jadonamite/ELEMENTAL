// A player's coin, items and notes. Each action encrypts its amount bound to the relayer, has the
// player sign it, hands the request to the relayer and waits for the receipt. Then it decrypts the
// amount that actually moved from the receipt's event. A move larger than the balance moves zero
// without reverting, so `moved` is the only honest answer to "did it work".
import { isAddressEqual, parseEventLogs, zeroHash, type Address, type Hex, type Log, type TransactionReceipt } from "viem";
import { chromaAbi, gateAbi, itemsAbi, lootAbi, marketAbi, notesAbi, rumoursAbi } from "./abi.js";
import { ACTIONS, actionTypedData, randomNonce, type ActionName } from "./actions.js";
import { itemId, type Deployment } from "./deployment.js";
import { grantNotSeenYet, type Fhe } from "./fhe.js";
import type { RelayRequest } from "./relay.js";

/** Signs EIP-712 typed data as the player. A viem LocalAccount fits; for a wallet client use `walletSigner`. */
export interface PlayerSigner {
  address: Address;
  signTypedData(typedData: ReturnType<typeof actionTypedData>): Promise<Hex>;
}

export function walletSigner(wallet: { signTypedData(args: any): Promise<Hex> }, address: Address): PlayerSigner {
  return { address, signTypedData: (td) => wallet.signTypedData({ account: address, ...td }) };
}

/** Chain reads: a viem PublicClient fits. */
export interface ChainReader {
  readContract(args: any): Promise<any>;
  waitForTransactionReceipt(args: { hash: Hex }): Promise<TransactionReceipt>;
}

export interface HoldingsOptions {
  deployment: Deployment;
  player: PlayerSigner;
  /** The relayer key that sends this player's transactions; inputs are encrypted bound to it. */
  relayer: Address;
  fhe: Fhe;
  client: ChainReader;
  /** Delivers a signed request to the server relayer and resolves with the transaction hash. */
  relay(request: RelayRequest): Promise<Hex>;
  /** How long a signature stays valid. Default 900 s. */
  deadlineSeconds?: number;
  /** Retries for a read that lands on a node a block behind. Default 10 tries, 3 s apart. */
  readRetry?: { tries: number; delayMs: number };
}

export interface Moved {
  hash: Hex;
  /** What actually moved: the amount asked for, or 0 when the balance was short. */
  moved: bigint;
}

export type ItemRef = string | bigint;
const idOf = (item: ItemRef) => (typeof item === "string" ? itemId(item) : item);

export function createHoldings(o: HoldingsOptions) {
  const d = o.deployment;
  const me = o.player.address;
  const retry = o.readRetry ?? { tries: 10, delayMs: 3000 };

  async function decrypt(handle: Hex, contract: Address): Promise<bigint> {
    if (handle === zeroHash) return 0n;
    for (let i = 1; ; i++) {
      try {
        return await o.fhe.decrypt64(handle, contract);
      } catch (e: any) {
        if (i >= retry.tries || !grantNotSeenYet(e)) throw e;
        await new Promise((r) => setTimeout(r, retry.delayMs));
      }
    }
  }

  async function send(action: ActionName, args: unknown[], inputProof?: Hex): Promise<TransactionReceipt> {
    const nonce = randomNonce();
    const deadline = BigInt(Math.floor(Date.now() / 1000) + (o.deadlineSeconds ?? 900));
    const signature = await o.player.signTypedData(actionTypedData(d, action, me, args, nonce, deadline));
    const request: RelayRequest = {
      action,
      player: me,
      args: args.map((a) => String(a)),
      ...(inputProof ? { inputProof } : {}),
      auth: { nonce: nonce.toString(), deadline: deadline.toString(), signature },
    };
    const hash = await o.relay(request);
    const receipt = await o.client.waitForTransactionReceipt({ hash });
    if (receipt.status !== "success") throw new Error(`${action} reverted in ${hash}`);
    return receipt;
  }

  function event<A extends readonly unknown[]>(abi: A, name: string, receipt: TransactionReceipt, at: Address, match: (args: any) => boolean): any {
    const logs = parseEventLogs({ abi: abi as any, logs: receipt.logs as Log[], eventName: name as any }) as any[];
    const hit = logs.find((l) => isAddressEqual(l.address, at) && match(l.args));
    if (!hit) throw new Error(`no ${name} event in ${receipt.transactionHash}`);
    return hit.args;
  }

  const encrypt = (amount: bigint, contract: Address) => o.fhe.encrypt64(amount, contract, o.relayer);

  return {
    address: me,

    /** One permit covering the three holdings contracts, so reads need no further signature. */
    grantPermit: () => o.fhe.grantPermit?.([d.chroma, d.items, d.notes]) ?? Promise.resolve(),

    // Reads, decrypted for the player.
    purse: async () => decrypt(await o.client.readContract({ address: d.chroma, abi: chromaAbi, functionName: "confidentialBalanceOf", args: [me] }), d.chroma),
    banked: async () => decrypt(await o.client.readContract({ address: d.notes, abi: notesAbi, functionName: "bankedOf", args: [me] }), d.notes),
    itemCount: async (item: ItemRef) =>
      decrypt(await o.client.readContract({ address: d.items, abi: itemsAbi, functionName: "confidentialBalanceOf", args: [me, idOf(item)] }), d.items),
    /** A note's holder, and its value when this player is or was a holder. */
    note: async (noteId: bigint) => {
      const [owner, value] = (await o.client.readContract({ address: d.notes, abi: notesAbi, functionName: "noteOf", args: [noteId] })) as [Address, Hex];
      return { owner, value: owner !== "0x0000000000000000000000000000000000000000" ? await decrypt(value, d.notes) : 0n };
    },
    isOperator: async (contract: "chroma" | "items", operator: Address) =>
      (await o.client.readContract({ address: d[contract], abi: contract === "chroma" ? chromaAbi : itemsAbi, functionName: "isOperator", args: [me, operator] })) as boolean,

    // Coin.
    async pay(to: Address, amount: bigint): Promise<Moved> {
      const e = await encrypt(amount, d.chroma);
      const r = await send("chroma.transfer", [to, e.handle], e.inputProof);
      const ev = event(chromaAbi, "ConfidentialTransfer", r, d.chroma, (a) => isAddressEqual(a.from, me) && isAddressEqual(a.to, to));
      return { hash: r.transactionHash, moved: await decrypt(ev.amount, d.chroma) };
    },

    /** Lets a game contract move this player's coin or items until `until` (unix seconds). */
    async allowOperator(contract: "chroma" | "items", operator: Address, until: bigint): Promise<{ hash: Hex }> {
      const r = await send(contract === "chroma" ? "chroma.setOperator" : "items.setOperator", [operator, until]);
      return { hash: r.transactionHash };
    },

    /** Opens a chest this player owns: coin into the purse, items into the satchel, read back exactly. */
    async openChest(chestId: bigint): Promise<{ hash: Hex; coin: bigint; items: { id: bigint; count: bigint }[] }> {
      if (!d.loot) throw new Error("loot is not deployed");
      const r = await send("loot.open", [chestId]);
      const ev = event(lootAbi, "ChestOpened", r, d.loot, (a) => a.chestId === chestId);
      const coin = await decrypt(ev.coin, d.loot);
      const items = await Promise.all((ev.itemIds as bigint[]).map(async (id, i) => ({ id, count: await decrypt(ev.counts[i], d.loot!) })));
      return { hash: r.transactionHash, coin, items };
    },

    /** Signs and relays any action that carries no encrypted amount (a Drawing reveal, a hand-over). */
    async act(action: ActionName, args: unknown[]): Promise<{ hash: Hex }> {
      if (ACTIONS[action].encrypted) throw new Error(`${action} carries an encrypted amount; use its own method`);
      const r = await send(action, args);
      return { hash: r.transactionHash };
    },

    /**
     * An offer to a keeper at a price only the keeper's contract compares. Needs Market as this player's
     * operator: on Chroma to buy, on Items to sell. The answer is sealed; the game opens it publicly.
     */
    async offer(side: "buy" | "sell", keeper: Hex, item: ItemRef, count: bigint, price: bigint): Promise<{ hash: Hex; offerId: bigint; answer: Hex }> {
      if (!d.market) throw new Error("market is not deployed");
      const id = idOf(item);
      const e = await encrypt(price, d.market);
      const r = await send(side === "buy" ? "market.buy" : "market.sell", [keeper, id, count, e.handle], e.inputProof);
      const ev = event(marketAbi, "OfferMade", r, d.market, (a) => isAddressEqual(a.player, me) && a.itemId === id);
      return { hash: r.transactionHash, offerId: ev.offerId, answer: ev.answer };
    },

    /** Declares the value of taxable goods at the gate. Only the gate's sums ever see it. */
    async declare(value: bigint): Promise<{ hash: Hex }> {
      if (!d.gate) throw new Error("gate is not deployed");
      const e = await encrypt(value, d.gate);
      const r = await send("gate.declare", [e.handle], e.inputProof);
      event(gateAbi, "Declared", r, d.gate, (a) => isAddressEqual(a.traveller, me));
      return { hash: r.transactionHash };
    },

    /** Pays for a sealed rumour. Needs Rumours as this player's Chroma operator. */
    async buyRumour(rumourId: bigint): Promise<{ hash: Hex; purchaseId: bigint; paid: Hex }> {
      if (!d.rumours) throw new Error("rumours is not deployed");
      const r = await send("rumours.buy", [rumourId]);
      const ev = event(rumoursAbi, "RumourBought", r, d.rumours, (a) => a.rumourId === rumourId && isAddressEqual(a.buyer, me));
      return { hash: r.transactionHash, purchaseId: ev.purchaseId, paid: ev.paid };
    },

    /** Reads a value this player may decrypt on any feature contract (a rumour, a map's spot). */
    readSealed: (handle: Hex, contract: Address) => decrypt(handle, contract),

    // Items.
    async giveItem(to: Address, item: ItemRef, amount: bigint): Promise<Moved> {
      const id = idOf(item);
      const e = await encrypt(amount, d.items);
      const r = await send("items.transfer", [to, id, e.handle], e.inputProof);
      const ev = event(itemsAbi, "ConfidentialTransfer", r, d.items, (a) => isAddressEqual(a.from, me) && isAddressEqual(a.to, to) && a.id === id);
      return { hash: r.transactionHash, moved: await decrypt(ev.amount, d.items) };
    },

    // Counting house. Banking needs Notes as this player's Chroma operator (allowOperator).
    async bank(amount: bigint): Promise<Moved> {
      const e = await encrypt(amount, d.notes);
      const r = await send("notes.bank", [e.handle], e.inputProof);
      const ev = event(notesAbi, "Banked", r, d.notes, (a) => isAddressEqual(a.player, me));
      return { hash: r.transactionHash, moved: await decrypt(ev.moved, d.notes) };
    },
    async withdraw(amount: bigint): Promise<Moved> {
      const e = await encrypt(amount, d.notes);
      const r = await send("notes.withdraw", [e.handle], e.inputProof);
      const ev = event(notesAbi, "Withdrawn", r, d.notes, (a) => isAddressEqual(a.player, me));
      return { hash: r.transactionHash, moved: await decrypt(ev.moved, d.notes) };
    },
    /** Writes a note from banked coin. A short bank gives a note worth 0. */
    async issueNote(amount: bigint): Promise<{ hash: Hex; noteId: bigint; value: bigint }> {
      const e = await encrypt(amount, d.notes);
      const r = await send("notes.issue", [e.handle], e.inputProof);
      const ev = event(notesAbi, "NoteIssued", r, d.notes, (a) => isAddressEqual(a.owner, me));
      return { hash: r.transactionHash, noteId: ev.noteId, value: await decrypt(ev.value, d.notes) };
    },
    async handNote(noteId: bigint, to: Address): Promise<{ hash: Hex }> {
      const r = await send("notes.transferNote", [noteId, to]);
      return { hash: r.transactionHash };
    },
    /** Puts a held note's value into this player's bank. */
    async redeemNote(noteId: bigint): Promise<{ hash: Hex; value: bigint }> {
      const r = await send("notes.redeem", [noteId]);
      const ev = event(notesAbi, "NoteRedeemed", r, d.notes, (a) => a.noteId === noteId);
      return { hash: r.transactionHash, value: await decrypt(ev.value, d.notes) };
    },
  };
}

export type Holdings = ReturnType<typeof createHoldings>;
