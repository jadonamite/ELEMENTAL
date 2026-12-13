// The signed-in player's holdings on chain: coin in the purse and coin in the counting house.
// Amounts are decrypted here, in the player's own browser; the game server only ever relays
// actions the player's wallet signed, and sees handles, never amounts.
import { getAddress, isAddressEqual, type Address, type Hex } from 'viem';
import { chestOfPile, createHoldings, itemId, keeperId, lootAbi, walletSigner, type ActionName, type Deployment, type RelayRequest } from '@elemental/holdings';
import { armourCatalogue, chainLootTables } from '@elements/shared';
import balance from '../../../shared/balance.json';
import { basicsFrom, fheFor, type ChainFacts } from './sdk.js';
import type { Fhe } from '@elemental/holdings';
import { IncomingPayments, type IncomingJob } from './incoming.js';
import { call, EconomyError } from '../economy/api.js';
import { startWalletHost } from './wallet-host.js';
import { operatorKeeper } from './operators.js';

interface ServerChainConfig extends ChainFacts {
  wallet?: string | null;
  relayer?: string | null;
  /** Where the town's charges (the coach, a meal, a fine) are paid from the wallet. */
  treasury?: string | null;
}

/** News the room pushes when something moved for this player on chain. */
export interface ChainNews {
  contract: 'chroma' | 'items' | 'notes';
  event: string;
  tx: Hex;
}

/** A chest the player picked up and has not opened. `chest` is its loot table, or 'seized'. */
export interface SealedChest {
  pileId: string;
  chest: string;
}

/** Every item a chest can pay out, so the items a player holds on chain can be read. */
const CHAIN_ITEMS = [...new Set(chainLootTables(armourCatalogue((balance as any).economy?.armour)).flatMap((t) => t.groups.flat().map((o) => o.item)))];

/** How long a picked-up chest may take to become the player's on chain. */
const CLAIM_WAIT_MS = 120_000;

export interface ChainHoldingsView {
  /** Null until the first decryption has finished. */
  purse: bigint | null;
  banked: bigint | null;
  /** Items held on chain (from opened chests), by item id; null until read. */
  items: Record<string, number> | null;
  chests: SealedChest[];
  /** An action of the player's is on its way to the chain. */
  settling: string | null;
  lastTx: Hex | null;
}

type Holdings = ReturnType<typeof createHoldings>;


/** Payment hashes this device sent to the treasury that the town has not counted yet, kept per wallet. */
export const unconfirmed = {
  key: (address: string) => `elements.unconfirmedFees.${address.toLowerCase()}`,
  list(address: string): Hex[] {
    try {
      const raw = JSON.parse(globalThis.localStorage?.getItem(this.key(address)) ?? '[]');
      return Array.isArray(raw) ? raw.filter((h): h is Hex => typeof h === 'string' && /^0x[0-9a-fA-F]{64}$/.test(h)) : [];
    } catch { return []; }
  },
  add(address: string, hash: Hex): void {
    const all = this.list(address);
    if (!all.includes(hash)) all.push(hash);
    try { globalThis.localStorage?.setItem(this.key(address), JSON.stringify(all.slice(-50))); } catch { /* storage full or off */ }
  },
  drop(address: string, hash: Hex): void {
    const rest = this.list(address).filter((h) => h !== hash);
    try {
      if (rest.length) globalThis.localStorage?.setItem(this.key(address), JSON.stringify(rest));
      else globalThis.localStorage?.removeItem(this.key(address));
    } catch { /* storage off */ }
  },
};

export class ChainSession {
  readonly view: ChainHoldingsView = { purse: null, banked: null, items: null, chests: [], settling: null, lastTx: null };
  private readonly listeners = new Set<(view: ChainHoldingsView) => void>();
  private refreshing: Promise<void> | null = null;
  private refreshAgain = false;
  private warming: Promise<void> | null = null;
  private readonly operator: ReturnType<typeof operatorKeeper>;

  private constructor(
    private readonly holdings: Holdings,
    private readonly deployment: Deployment,
    private readonly client: { readContract(args: any): Promise<unknown> },
    readonly address: Address,
    private readonly treasury: Address | null = null,
  ) {
    this.operator = operatorKeeper(holdings);
  }

  /**
   * Starts the player's chain session, or answers null when the server has no chain open. Answers as soon as
   * the wallet is linked, so signing actions (the Drawing's reveal, a payment) can start at once: the
   * encryption library loads and warms, and the read permit is signed, in the background, and only what
   * encrypts or decrypts waits for them.
   */
  static async start(): Promise<ChainSession | null> {
    let config = await call<ServerChainConfig>('/api/zama/config');
    if (!config.enabled) return null;
    const wallet = await startWalletHost();
    if (config.wallet !== wallet.address) {
      config = await call<ServerChainConfig>('/api/zama/wallet', { method: 'POST', body: JSON.stringify({ address: wallet.address }) });
    }
    const basics = basicsFrom(config);
    if (!basics || !config.relayer) throw new Error('The chain answered without its settings');
    const d = basics.deployment;
    const holdings = createHoldings({
      deployment: d,
      player: walletSigner(wallet.client as any, wallet.address),
      relayer: getAddress(config.relayer),
      fhe: backgroundFhe(() => fheFor(basics, wallet.client), [d.chroma, d.items, d.notes]),
      client: basics.publicClient as any,
      relay: async (request: RelayRequest) => (await call<{ hash: Hex }>('/api/zama/relay', { method: 'POST', body: JSON.stringify(request) })).hash,
    });
    const session = new ChainSession(holdings, d, basics.publicClient as any, wallet.address, config.treasury ? getAddress(config.treasury) : null);
    void session.refresh().catch((e: unknown) => console.warn('[chain] purse not read:', e instanceof Error ? e.message : e));
    void session.confirmLeftover();
    void incoming.check();
    // Operators are granted by `warmOperators`, once the player is in the world: queued here, they would
    // go out on the player's relayer ahead of the Drawing's move and keep the registrar waiting a block each.
    return session;
  }

  /**
   * Lets each game contract that draws from the purse or the satchel (the gate's duty, the counting house,
   * the market, the rumour board) do so, once, one after another, in the background: the first ride out, deposit,
   * offer or rumour then waits on nothing but itself. The relayer pays; the wallet signs without a window.
   */
  warmOperators(): Promise<void> {
    this.warming ??= (async () => {
      const d = this.deployment;
      const wanted: Array<['chroma' | 'items', Address | undefined]> = [
        ['chroma', d.gate], ['chroma', d.notes], ['chroma', d.market], ['items', d.market], ['chroma', d.rumours],
      ];
      for (const [kind, operator] of wanted) {
        if (!operator) continue;
        try { await this.operator(kind, operator); } catch { /* granted again when it is first needed */ }
      }
    })();
    return this.warming;
  }

  /** Makes Gate an operator of this player's coin, once; a no-op where the gate is not on chain. */
  gateReady(): Promise<void> {
    return this.deployment.gate ? this.operator('chroma', this.deployment.gate) : Promise.resolve();
  }

  /** Signs and relays an action that carries no amount, such as opening the Drawing. */
  act(action: ActionName, args: unknown[]): Promise<{ hash: Hex }> {
    return this.holdings.act(action, args);
  }

  subscribe(fn: (view: ChainHoldingsView) => void): () => void {
    this.listeners.add(fn);
    fn(this.view);
    return () => this.listeners.delete(fn);
  }

  /** The room said something moved: read the balances again. */
  news(_news: ChainNews): void {
    void this.refresh();
    void incoming.check();
  }

  /** Decrypts purse and counting-house balance; concurrent calls share one read and queue one more. */
  refresh(): Promise<void> {
    if (this.refreshing) {
      this.refreshAgain = true;
      return this.refreshing;
    }
    this.refreshing = (async () => {
      do {
        this.refreshAgain = false;
        const [purse, banked, counts, chests] = await Promise.all([
          this.holdings.purse(),
          this.holdings.banked(),
          Promise.all(CHAIN_ITEMS.map((item) => this.holdings.itemCount(item))),
          this.sealedChests(),
        ]);
        this.view.purse = purse;
        this.view.banked = banked;
        this.view.items = Object.fromEntries(CHAIN_ITEMS.map((item, i) => [item, Number(counts[i])]).filter(([, n]) => (n as number) > 0));
        this.view.chests = chests;
        this.emit();
      } while (this.refreshAgain);
    })().finally(() => (this.refreshing = null));
    return this.refreshing;
  }

  /** Purse into the counting house. Returns the amount that actually moved (zero if the purse was short). */
  bank(amount: bigint): Promise<bigint> {
    return this.settle('Depositing', async () => {
      // The counting house draws from the purse, so it must be the purse's operator first (once).
      await this.operator('chroma', this.deployment.notes);
      return this.holdings.bank(amount);
    });
  }

  /** Counting house back into the purse. */
  withdraw(amount: bigint): Promise<bigint> {
    return this.settle('Withdrawing', () => this.holdings.withdraw(amount));
  }

  /**
   * Opens a chest the player picked up: waits until the pickup has made it theirs on chain, then
   * their wallet signs the opening. Returns what came out, read from the opening itself.
   */
  async openChest(pileId: string): Promise<{ coin: bigint; items: Record<string, number>; hash: Hex }> {
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = 'Opening the chest';
    this.emit();
    try {
      const chestId = chestOfPile(pileId);
      const until = Date.now() + CLAIM_WAIT_MS;
      while (!(await this.ownsChest(chestId))) {
        if (Date.now() > until) throw new Error('The chest is still on its way to you; try again shortly');
        await new Promise((r) => setTimeout(r, 3000));
      }
      const opened = await this.holdings.openChest(chestId);
      const names = new Map(CHAIN_ITEMS.map((item) => [itemId(item), item]));
      const items: Record<string, number> = {};
      for (const { id, count } of opened.items) {
        const name = names.get(id);
        if (name && count > 0n) items[name] = Number(count);
      }
      this.view.lastTx = opened.hash;
      await this.refresh();
      return { coin: opened.coin, items, hash: opened.hash };
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  /** Whether this chain has keepers who haggle in sealed prices. */
  get haggles(): boolean {
    return !!this.deployment.market;
  }

  /** Whether the gate takes a sealed declaration. */
  get declares(): boolean {
    return !!this.deployment.gate;
  }

  /**
   * An offer to a keeper at a price that never leaves the player's browser in the clear. The server
   * readies the keeper for the item, the wallet signs the sealed offer, and the server opens only the
   * keeper's answer. On a deal the coin and goods have already moved on chain.
   */
  async haggle(side: 'buy' | 'sell', merchantId: string, item: string, count: number, price: number): Promise<{ answer: string; words: string }> {
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = 'Making an offer';
    this.emit();
    try {
      // The server readies the keeper and names the exact item on the shelf (a "shard" has a colour).
      const ready = await call<{ item: string }>('/api/zama/market/prepare', { method: 'POST', body: JSON.stringify({ merchantId, itemType: item }) });
      const market = this.deployment.market!;
      // The market draws coin to buy and goods to sell, so it must be the player's operator (once).
      const kind = side === 'buy' ? 'chroma' : 'items';
      await this.operator(kind, market);
      const made = await this.holdings.offer(side, keeperId(merchantId), ready.item, BigInt(count), BigInt(price));
      this.view.lastTx = made.hash;
      const answer = await call<{ answer: string; words: string }>('/api/zama/market/settle', {
        method: 'POST',
        body: JSON.stringify({ merchantId, itemType: ready.item, hash: made.hash }),
      });
      await this.refresh();
      return answer;
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  /** Declares at the gate. The value is sealed in the browser; only Gate.sol's sums see it. */
  async declare(value: number): Promise<Hex> {
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = 'Handing in your papers';
    this.emit();
    try {
      await this.gateReady();
      const { hash } = await this.holdings.declare(BigInt(value));
      this.view.lastTx = hash;
      return hash;
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  /** Chests the server saw this player pick up that the contract still holds sealed for them. */
  private async sealedChests(): Promise<SealedChest[]> {
    if (!this.deployment.loot) return [];
    const { chests } = await call<{ chests: SealedChest[] }>('/api/zama/chests');
    const owned = await Promise.all(chests.map((c) => this.ownsChest(chestOfPile(c.pileId))));
    return chests.filter((_, i) => owned[i]).map(({ pileId, chest }) => ({ pileId, chest }));
  }

  /** False too while the chest is not yet rolled, or once it is opened (the contract no longer knows it). */
  private async ownsChest(chestId: bigint): Promise<boolean> {
    try {
      const [owner] = (await this.client.readContract({ address: this.deployment.loot!, abi: lootAbi, functionName: 'chestOf', args: [chestId] })) as [Address];
      return isAddressEqual(owner, this.address);
    } catch {
      return false;
    }
  }

  txUrl(hash: Hex): string {
    return `https://sepolia.etherscan.io/tx/${hash}`;
  }

  /**
   * Pays for a rumour that Rumours.sol holds and reads it here, in the browser: the purse pays the
   * table's price, the server posts the "paid in full" proof, and then this wallet may decrypt what,
   * where and when. The server never learns it early.
   */
  async buyRumour(id: number): Promise<{ kind: number; target: number; at: number }> {
    const rumours = this.deployment.rumours;
    if (!rumours) throw new Error('Rumours are not on chain');
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = 'Paying the board';
    this.emit();
    try {
      // Rumours draws the price from the purse, so it must be the purse's operator first (once).
      await this.operator('chroma', rumours);
      const bought = await this.holdings.buyRumour(BigInt(id));
      this.view.lastTx = bought.hash;
      const { paid } = await call<{ paid: boolean }>('/api/zama/rumours/confirm', { method: 'POST', body: JSON.stringify({ purchaseId: bought.purchaseId.toString(), paid: bought.paid }) });
      if (!paid) throw new Error('Your purse was short: the board kept the rumour sealed');
      void this.refresh();
      return await this.readRumour(id);
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  /**
   * Pays a town charge the server asked for (the coach, a meal, a fine owed) from the purse to the treasury,
   * and has the server count it. The caller then asks again for what it wanted.
   */
  async payTown(amount: number, label = 'Paying'): Promise<void> {
    if (!this.treasury) throw new Error('The town takes no coin from your purse yet');
    if (!(amount > 0)) return;
    const moved = await this.settle(label, async () => {
      const paid = await this.holdings.pay(this.treasury!, BigInt(amount));
      if (paid.moved === 0n) return paid;
      // The coin has left the wallet: the hash is kept on this device until the town has counted it, so a
      // server that is down now still counts it on a later visit.
      unconfirmed.add(this.address, paid.hash);
      await this.confirmFee(paid.hash, 4);
      return paid;
    });
    if (moved === 0n) throw new Error('Your purse is short');
  }

  /** Has the town count one payment, trying `tries` times; done once it is counted (or was already). */
  private async confirmFee(hash: Hex, tries: number): Promise<void> {
    for (let attempt = 1; ; attempt++) {
      try {
        await call('/api/zama/fees/confirm', { method: 'POST', body: JSON.stringify({ hash }) });
        break;
      } catch (e) {
        if (e instanceof Error && /counted already/.test(e.message)) break;
        // The town looked at it and won't count it (not a payment to it): keeping it would only ask again forever.
        if (e instanceof EconomyError && (e.status === 400 || (e.status === 409 && /refused on chain|something else|paid nothing|was short/.test(e.message)))) {
          unconfirmed.drop(this.address, hash);
          throw e;
        }
        if (attempt >= tries) throw e;
        await new Promise((r) => setTimeout(r, 1500 * attempt));
      }
    }
    unconfirmed.drop(this.address, hash);
  }

  /** Payments left uncounted on an earlier visit (the server was down): has the town count them now. */
  async confirmLeftover(): Promise<void> {
    for (const hash of unconfirmed.list(this.address)) {
      try { await this.confirmFee(hash, 2); } catch { /* still down: next visit */ }
    }
  }

  /** Decrypts a rumour this wallet has paid for (its time in milliseconds). */
  async readRumour(id: number): Promise<{ kind: number; target: number; at: number }> {
    const s = await call<{ contract: Address; canRead: boolean; kind: Hex; target: Hex; at: Hex }>(`/api/zama/rumours/${id}/sealed`);
    if (!s.canRead) throw new Error('The board has no record of your coin for that one');
    const [kind, target, at] = await Promise.all([s.kind, s.target, s.at].map((h) => this.holdings.readSealed(h, s.contract)));
    return { kind: Number(kind), target: Number(target), at: Number(at) * 1000 };
  }

  /** Hands a map this wallet holds on Maps.sol to another player's wallet, who may then read its spot. */
  async handMap(mapId: number, to: string): Promise<void> {
    if (!this.deployment.maps) throw new Error('Maps are not on chain');
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = 'Handing the map on';
    this.emit();
    try {
      const { hash } = await this.holdings.act('maps.hand', [BigInt(mapId), to]);
      this.view.lastTx = hash;
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  /** Decrypts where a cache lies inside its square, for a map this wallet holds on Maps.sol. */
  async readMapSpot(cacheId: number): Promise<{ x: number; z: number }> {
    const s = await call<{ contract: Address; claimed: boolean; x: Hex; z: Hex }>(`/api/zama/maps/${cacheId}/sealed`);
    if (s.claimed) throw new Error('Someone dug that cache up already');
    const [x, z] = await Promise.all([this.holdings.readSealed(s.x, s.contract), this.holdings.readSealed(s.z, s.contract)]);
    return { x: Number(x), z: Number(z) };
  }

  private async settle(label: string, run: () => Promise<{ hash: Hex; moved: bigint }>): Promise<bigint> {
    if (this.view.settling) throw new Error('Wait for the last one to settle');
    this.view.settling = label;
    this.emit();
    try {
      const { hash, moved } = await run();
      this.view.lastTx = hash;
      await this.refresh();
      return moved;
    } finally {
      this.view.settling = null;
      this.emit();
    }
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.view);
  }
}

/**
 * The encryption library for a session, loaded and warmed in the background. Encrypting waits only for it to
 * load; decrypting waits too for the read permit over `permitFor`, signed once (again after a failure).
 */
export function backgroundFhe(load: () => Promise<Fhe>, permitFor: Address[]): Fhe {
  let loading: Promise<Fhe> | null = null;
  let permitted: Promise<Fhe> | null = null;
  const fhe = (): Promise<Fhe> => {
    loading ??= load().catch((e) => { loading = null; throw e; });
    return loading;
  };
  const readable = (): Promise<Fhe> => {
    permitted ??= fhe().then(async (f) => { await f.grantPermit?.(permitFor); return f; }).catch((e) => { permitted = null; throw e; });
    return permitted;
  };
  void readable().catch(() => undefined);
  return {
    encrypt64: async (value, contract, user) => (await fhe()).encrypt64(value, contract, user),
    decrypt64: async (handle, contract) => (await readable()).decrypt64(handle, contract),
    grantPermit: async (contracts) => { await (await fhe()).grantPermit?.(contracts); },
    publicDecrypt: async (handle) => {
      const f = await fhe();
      if (!f.publicDecrypt) throw new Error('No public decryption available');
      return f.publicDecrypt(handle);
    },
    publicDecryptMany: async (handles) => {
      const f = await fhe();
      if (!f.publicDecryptMany) throw new Error('No public decryption available');
      return f.publicDecryptMany(handles);
    },
  };
}

/** Coin the town has sent this player on chain that their purse does not show yet. */
export const incoming = new IncomingPayments(async () => (await call<{ jobs: IncomingJob[] }>('/api/zama/jobs')).jobs);

let shared: Promise<ChainSession | null> | null = null;

/** The one chain session for this page; a failed start is tried again on the next call. */
export function chainSession(): Promise<ChainSession | null> {
  shared ??= ChainSession.start().catch((e: unknown) => {
    console.warn('[chain] could not start:', e instanceof Error ? e.message : e);
    shared = null;
    return null;
  });
  return shared;
}
