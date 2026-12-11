// End-to-end check of the @elemental/holdings package against the mock contracts: the browser side
// (encrypt bound to the relayer, sign, read back) and the server side (check, encode, send) together.
import { expect } from "chai";
import { ethers, fhevm, network } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { createPublicClient, custom, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { ACTIONS, RelayRejected, actionId, actionTypedData, checkRelayRequest, createHoldings, drawingResult, itemId, keeperId, lootTableId, offerAnswer, parseDeployment, randomNonce, type ActionName, type RelayRequest } from "../holdings/dist/index.js";

const SOURCE = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.carried-source"));

describe("holdings client (mock)", function () {
  let admin: any, treasury: any, relayer: any, mockGame: any, chroma: any, items: any, notes: any, drawing: any, loot: any;
  let market: any, gate: any, rumours: any, maps: any;
  let deployment: ReturnType<typeof parseDeployment>;
  const client = createPublicClient({ transport: custom(network.provider as any), pollingInterval: 20 });
  const sent: RelayRequest[] = [];

  // The server: check the request as it arrives over JSON, then send it from the relayer key.
  async function relay(request: RelayRequest): Promise<Hex> {
    const wire = JSON.parse(JSON.stringify(request)) as RelayRequest;
    sent.push(wire);
    const call = await checkRelayRequest(deployment, wire, { now: BigInt((await ethers.provider.getBlock("latest"))!.timestamp) });
    return (await relayer.sendTransaction(call)).hash as Hex;
  }

  function playerHoldings() {
    const wallet = ethers.Wallet.createRandom().connect(ethers.provider);
    const holdings = createHoldings({
      deployment,
      player: privateKeyToAccount(wallet.privateKey as Hex),
      relayer: relayer.address,
      client,
      relay,
      fhe: {
        async encrypt64(value, contract, user) {
          const e = await fhevm.encryptUint(FhevmType.euint64, value, contract, user);
          return { handle: ethers.hexlify(e.externalEuint) as Hex, inputProof: ethers.hexlify(e.inputProof) as Hex };
        },
        decrypt64: (handle, contract) => fhevm.userDecryptEuint(FhevmType.euint64, handle, contract, wallet as any),
      },
    });
    return holdings;
  }

  beforeEach(async function () {
    [admin, treasury, relayer] = await ethers.getSigners();
    const carried = await (await ethers.getContractFactory("Carried")).deploy(admin.address);
    const K = await carried.getAddress();
    chroma = await (await ethers.getContractFactory("Chroma")).deploy(admin.address, K);
    items = await (await ethers.getContractFactory("Items")).deploy(admin.address, K);
    notes = await (await ethers.getContractFactory("Notes")).deploy(admin.address, await chroma.getAddress(), K);
    for (const c of [chroma, items, notes]) await (await carried.grantRole(SOURCE, await c.getAddress())).wait();
    for (const u of [await notes.getAddress(), treasury.address]) await (await carried.setUntracked(u, true)).wait();
    await (await chroma.mintGenesis(treasury.address, 1_000_000n)).wait();
    await (await items.defineItem(itemId("shard_ignis"), 10n, true)).wait();
    mockGame = await (await ethers.getContractFactory("MockGame")).deploy(await items.getAddress(), K);
    await (await items.grantRole(ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game")), await mockGame.getAddress())).wait();
    drawing = await (await ethers.getContractFactory("Drawing")).deploy(admin.address);
    loot = await (await ethers.getContractFactory("Loot")).deploy(admin.address, await chroma.getAddress(), await items.getAddress(), treasury.address);
    const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));
    for (const c of [chroma, items]) await (await c.grantRole(GAME, await loot.getAddress())).wait();
    await (await loot.grantRole(GAME, relayer.address)).wait();
    await (await carried.setUntracked(await loot.getAddress(), true)).wait();
    await (await chroma.connect(treasury).setOperator(await loot.getAddress(), 2n ** 47n)).wait();
    await (await loot.defineTable(lootTableId("villain.boss.IGNIS"), 250n, [[{ itemId: itemId("shard_ignis"), from: 0, to: 1024, count: 1n }]])).wait();
    await (await drawing.grantRole(ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game")), relayer.address)).wait();
    market = await (await ethers.getContractFactory("Market")).deploy(admin.address, await chroma.getAddress(), await items.getAddress(), treasury.address);
    gate = await (await ethers.getContractFactory("Gate")).deploy(admin.address, await chroma.getAddress(), K, treasury.address);
    rumours = await (await ethers.getContractFactory("Rumours")).deploy(admin.address, await chroma.getAddress(), treasury.address);
    maps = await (await ethers.getContractFactory("Maps")).deploy(admin.address, await loot.getAddress());
    await (await carried.setUntracked(await market.getAddress(), true)).wait();
    await (await items.grantRole(GAME, await market.getAddress())).wait();
    await (await carried.grantRole(GAME, await gate.getAddress())).wait();
    for (const c of [market, gate, rumours, maps]) await (await c.grantRole(GAME, relayer.address)).wait();
    await (await chroma.connect(treasury).setOperator(await market.getAddress(), 2n ** 47n)).wait();
    const { chainId } = await ethers.provider.getNetwork();
    deployment = parseDeployment({
      chainId: Number(chainId),
      contracts: Object.fromEntries(await Promise.all([["Chroma", chroma], ["Items", items], ["Notes", notes], ["Carried", carried], ["Drawing", drawing], ["Loot", loot], ["Market", market], ["Gate", gate], ["Rumours", rumours], ["Maps", maps]].map(async ([n, c]: any) => [n, { address: await c.getAddress() }]))),
    });
    sent.length = 0;
  });

  it("uses the same action ids as the contracts", async function () {
    const onChain: Record<string, string> = {
      "chroma.transfer": await chroma.ACTION_TRANSFER(), "chroma.setOperator": await chroma.ACTION_SET_OPERATOR(),
      "items.transfer": await items.ACTION_TRANSFER(), "items.setOperator": await items.ACTION_SET_OPERATOR(),
      "notes.bank": await notes.ACTION_BANK(), "notes.withdraw": await notes.ACTION_WITHDRAW(), "notes.issue": await notes.ACTION_ISSUE(),
      "notes.transferNote": await notes.ACTION_TRANSFER_NOTE(), "notes.redeem": await notes.ACTION_REDEEM(),
      "drawing.move": await drawing.ACTION_MOVE(), "drawing.reveal": await drawing.ACTION_REVEAL(),
      "loot.open": await loot.ACTION_OPEN(), "loot.hand": await loot.ACTION_HAND(),
      "market.buy": await market.ACTION_BUY(), "market.sell": await market.ACTION_SELL(), "gate.declare": await gate.ACTION_DECLARE(),
      "rumours.buy": await rumours.ACTION_BUY(), "maps.hand": await maps.ACTION_HAND(),
    };
    for (const name of Object.keys(ACTIONS) as (keyof typeof ACTIONS)[]) expect(actionId(name), name).to.equal(onChain[name]);
  });

  it("pays, banks, writes and redeems notes and moves items, reading back what moved", async function () {
    const a = playerHoldings(), b = playerHoldings();
    const e = await fhevm.encryptUint(FhevmType.euint64, 1000n, await chroma.getAddress(), treasury.address);
    await (await chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](a.address, e.externalEuint, e.inputProof)).wait();
    expect(await a.purse()).to.equal(1000n);

    expect((await a.pay(b.address, 250n)).moved).to.equal(250n);
    expect((await a.pay(b.address, 5000n)).moved).to.equal(0n); // short: moves nothing, does not revert
    expect([await a.purse(), await b.purse()]).to.deep.equal([750n, 250n]);

    await a.allowOperator("chroma", deployment.notes, 2n ** 47n);
    expect(await a.isOperator("chroma", deployment.notes)).to.equal(true);
    expect((await a.bank(400n)).moved).to.equal(400n);
    expect((await a.withdraw(100n)).moved).to.equal(100n);
    expect([await a.purse(), await a.banked()]).to.deep.equal([450n, 300n]);

    const note = await a.issueNote(200n);
    expect(note.value).to.equal(200n);
    expect((await a.issueNote(999n)).value).to.equal(0n); // short bank: a note worth nothing
    await a.handNote(note.noteId, b.address);
    expect(await b.note(note.noteId)).to.deep.equal({ owner: b.address, value: 200n });
    expect((await b.redeemNote(note.noteId)).value).to.equal(200n);
    expect([await a.banked(), await b.banked()]).to.deep.equal([100n, 200n]);

    await (await mockGame.mint(a.address, itemId("shard_ignis"), 5n)).wait();
    expect((await a.giveItem(b.address, "shard_ignis", 3n)).moved).to.equal(3n);
    expect([await a.itemCount("shard_ignis"), await b.itemCount(itemId("shard_ignis"))]).to.deep.equal([2n, 3n]);
  });

  it("the server refuses a changed, expired or unknown request before paying for it", async function () {
    const a = playerHoldings(), b = playerHoldings();
    await a.allowOperator("chroma", deployment.notes, 2n ** 47n);
    const good = sent[0];
    const now = BigInt((await ethers.provider.getBlock("latest"))!.timestamp);
    const reject = async (req: RelayRequest, opts = {}) => {
      try { await checkRelayRequest(deployment, req, { now, ...opts }); } catch (e) { return e instanceof RelayRejected ? e.message : `other: ${e}`; }
      return "accepted";
    };
    expect(await reject({ ...good, args: [b.address, good.args[1]] })).to.match(/signature/);
    expect(await reject(good, { now: BigInt(good.auth.deadline) + 1n })).to.match(/expired/);
    expect(await reject({ ...good, auth: { ...good.auth, deadline: String(now + 99_999n) } }, {})).to.match(/too far/);
    expect(await reject({ ...good, action: "notes.mint" as any })).to.match(/unknown action/);
    expect(await reject({ ...good, args: [good.args[0]] })).to.match(/takes 2 args/);
  });

  it("relays a guest Drawing to the player's wallet and opens it", async function () {
    const guest = privateKeyToAccount(ethers.Wallet.createRandom().privateKey as Hex);
    const player = privateKeyToAccount(ethers.Wallet.createRandom().privateKey as Hex);
    const signed = async (who: typeof guest, action: ActionName, args: string[]): Promise<RelayRequest> => {
      const nonce = randomNonce();
      const deadline = BigInt((await ethers.provider.getBlock("latest"))!.timestamp + 600);
      const signature = await who.signTypedData(actionTypedData(deployment, action, who.address, args, nonce, deadline) as any);
      return { action, player: who.address, args, auth: { nonce: String(nonce), deadline: String(deadline), signature } };
    };
    await (await drawing.connect(relayer).rise(guest.address)).wait();
    await client.waitForTransactionReceipt({ hash: await relay(await signed(guest, "drawing.move", [player.address])) });
    await client.waitForTransactionReceipt({ hash: await relay(await signed(player, "drawing.reveal", [])) });
    const proof = await fhevm.publicDecrypt([await drawing.resultOf(player.address)]);
    const code = Number(Object.values(proof.clearValues)[0]);
    await (await drawing.connect(admin).confirmReveal(player.address, code, proof.decryptionProof)).wait();
    expect(drawingResult(Number(await drawing.openResultOf(player.address)))).to.deep.equal(drawingResult(code));
  });

  it("opens a chest through the package and reads back what came out", async function () {
    const a = playerHoldings();
    await (await loot.connect(relayer).roll(77n, lootTableId("villain.boss.IGNIS"), a.address)).wait();
    const opened = await a.openChest(77n);
    expect(opened.coin).to.equal(250n);
    expect(opened.items).to.deep.equal([{ id: itemId("shard_ignis"), count: 1n }]);
    expect(await a.purse()).to.equal(250n);
  });

  it("haggles with a keeper and declares at the gate through the package", async function () {
    const a = playerHoldings();
    const keeper = keeperId("sindr.test");
    const shard = itemId("shard_ignis");
    await (await market.connect(relayer).defineKeeper(keeper)).wait();
    await (await market.connect(relayer).fund(keeper, 1000n)).wait();
    await (await market.connect(relayer).restock(keeper, shard, 5n)).wait();
    await (await market.connect(relayer).rollPrices(keeper, [shard])).wait();
    const e = await fhevm.encryptUint(FhevmType.euint64, 100n, await chroma.getAddress(), treasury.address);
    await (await chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](a.address, e.externalEuint, e.inputProof)).wait();
    await a.allowOperator("chroma", deployment.market!, 2n ** 47n);

    const offer = await a.offer("buy", keeper, "shard_ignis", 2n, 15n); // floor is 9..14 a piece
    const open = await fhevm.publicDecrypt([offer.answer]);
    const code = Number(Object.values(open.clearValues)[0]);
    expect(offerAnswer(code)).to.equal("deal");
    await (await market.confirmAnswer(offer.offerId, code, open.decryptionProof)).wait();
    expect([await a.purse(), await a.itemCount("shard_ignis")]).to.deep.equal([70n, 2n]);

    await a.declare(20n);
    expect(await gate.declaredAt(a.address)).to.be.greaterThan(0n);
  });
});
