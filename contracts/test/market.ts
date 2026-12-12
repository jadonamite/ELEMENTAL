import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expectRejected } from "./helpers/revert";
import { authFor } from "./helpers/auth";
import { FOREVER, GAME, holdingsWorld, opened } from "./helpers/world";

const SHARD = 7n;
const BASE = 100n; // floor in [90, 150), ceiling in [40, 90)
const KEEPER = ethers.keccak256(ethers.toUtf8Bytes("keeper.sindr.shards"));
const [FAR, CLOSE, DEAL, WALKED, SHORT] = [0n, 1n, 2n, 3n, 4n];

describe("Lane D: haggling with hidden prices (mock)", function () {
  let admin: any, treasury: any, server: any, relayer: any, player: any, other: any;
  let w: any, market: any, M: string;

  const answerOf = async (receipt: any) => {
    const ev = receipt.logs.map((l: any) => { try { return market.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "OfferMade");
    const id = ev.args.offerId as bigint;
    const handle = ev.args.answer as string;
    return { id, handle, answer: await fhevm.userDecryptEuint(FhevmType.euint8, handle, M, player) };
  };
  const buy = async (price: bigint, count = 1n, who = player) => {
    const e = await fhevm.encryptUint(FhevmType.euint64, price, M, who.address);
    const noAuth = { nonce: 0n, deadline: 0n, signature: "0x" };
    return (await (await market.connect(who).offerToBuy(who.address, KEEPER, SHARD, count, e.externalEuint, e.inputProof, noAuth)).wait());
  };
  const sell = async (price: bigint, count = 1n) => {
    const e = await fhevm.encryptUint(FhevmType.euint64, price, M, player.address);
    const noAuth = { nonce: 0n, deadline: 0n, signature: "0x" };
    return (await (await market.connect(player).offerToSell(player.address, KEEPER, SHARD, count, e.externalEuint, e.inputProof, noAuth)).wait());
  };
  const purse = async () => fhevm.userDecryptEuint(FhevmType.euint64, await market.purseOf(KEEPER), M, server);
  const stock = async () => fhevm.userDecryptEuint(FhevmType.euint64, await market.stockOf(KEEPER, SHARD), M, server);

  beforeEach(async function () {
    [admin, treasury, server, relayer, player, other] = await ethers.getSigners();
    w = await holdingsWorld(admin, treasury);
    market = await (await ethers.getContractFactory("Market")).deploy(admin.address, w.C, w.I, treasury.address);
    M = await market.getAddress();
    await (await w.carried.setUntracked(M, true)).wait();
    await (await w.items.defineItem(SHARD, BASE, true)).wait();
    await (await w.items.grantRole(GAME, M)).wait();
    await (await market.grantRole(GAME, server.address)).wait();
    await (await market.setHouse(server.address)).wait();
    await (await w.chroma.connect(treasury).setOperator(M, FOREVER)).wait();
    for (const p of [player, other]) {
      await w.pay(p.address, 1000n);
      await (await w.chroma.connect(p).setOperator(M, FOREVER)).wait();
      await (await w.items.connect(p).setOperator(M, FOREVER)).wait();
    }
    await (await market.connect(server).defineKeeper(KEEPER)).wait();
    await (await market.connect(server).fund(KEEPER, 5000n)).wait();
    await (await market.connect(server).restock(KEEPER, SHARD, 10n)).wait();
    await (await market.connect(server).rollPrices(KEEPER, [SHARD])).wait();
  });

  it("a high offer is a deal: coin and goods move together, and the answer opens publicly", async function () {
    const r = await buy(150n);
    console.log(`      offer to buy: gas ${r.gasUsed} HCU ${fhevm.computeTransactionHCU(r).globalHCU}`);
    const { id, handle, answer } = await answerOf(r);
    expect(answer).to.equal(DEAL);
    expect(await w.coin(player)).to.equal(850n);
    expect(await w.held(player, SHARD)).to.equal(1n);
    expect(await purse()).to.equal(5150n);
    expect(await stock()).to.equal(9n);

    const open = await opened(handle);
    await expectRejected(market.connect(other).confirmAnswer(id, FAR, open.proof), "a false answer");
    await (await market.connect(other).confirmAnswer(id, open.value, open.proof)).wait();
    const o = await market.offerOf(id);
    expect([o.answered, o.openAnswer]).to.deep.equal([true, DEAL]);
  });

  it("a low offer moves nothing and is never a deal; the keeper's floor is never readable", async function () {
    const r = await buy(30n);
    expect((await answerOf(r)).answer).to.equal(FAR);
    const near = await answerOf(await buy(89n));
    expect([FAR, CLOSE]).to.include(near.answer);
    expect(await w.coin(player)).to.equal(1000n);
    expect(await w.held(player, SHARD)).to.equal(0n);
    expect(await stock()).to.equal(10n);
    // The contract exposes no floor or ceiling, and the house is allowed purses and stock only.
    expect(market.interface.fragments.some((f: any) => /floor|ceiling/i.test(f.name ?? ""))).to.equal(false);
  });

  it("selling: an ask under the hidden ceiling is paid from the purse; a greedy ask is refused", async function () {
    await (await w.items.grantRole(GAME, admin.address)).wait();
    const MockGame = await ethers.getContractFactory("MockGame");
    const mg = await MockGame.deploy(w.I, w.K);
    await (await w.items.grantRole(GAME, await mg.getAddress())).wait();
    await (await mg.mint(player.address, SHARD, 3n)).wait();

    const greedy = await answerOf(await sell(500n));
    expect(greedy.answer).to.equal(FAR);
    const r = await sell(35n, 2n);
    console.log(`      offer to sell: gas ${r.gasUsed} HCU ${fhevm.computeTransactionHCU(r).globalHCU}`);
    expect((await answerOf(r)).answer).to.equal(DEAL);
    expect(await w.held(player, SHARD)).to.equal(1n);
    expect(await w.coin(player)).to.equal(1070n);
    expect(await purse()).to.equal(4930n);
    expect(await stock()).to.equal(12n);
  });

  it("the shelf can follow the town's shelf down: destock takes goods to the treasury, never more than it holds", async function () {
    await (await market.connect(server).destock(KEEPER, SHARD, 4n)).wait();
    expect(await stock()).to.equal(6n);
    expect(await w.held(treasury, SHARD)).to.equal(4n);
    await (await market.connect(server).destock(KEEPER, SHARD, 50n)).wait();
    expect(await stock()).to.equal(0n);
    expect(await w.held(treasury, SHARD)).to.equal(10n, "only the 6 left were taken");
    await expectRejected(market.connect(player).destock(KEEPER, SHARD, 1n), "player empties the shelf");
  });

  it("the right price with too little stock or coin is SHORT, and nothing moves", async function () {
    expect((await answerOf(await buy(150n, 11n))).answer).to.equal(SHORT, "11 wanted, 10 in stock");
    expect((await answerOf(await buy(150n, 7n))).answer).to.equal(SHORT, "1050 owed, 1000 held");
    expect(await w.coin(player)).to.equal(1000n);
    expect(await stock()).to.equal(10n);
  });

  it("patience runs out after a few refused offers: then even a good offer is turned away, until tomorrow", async function () {
    let refused = 0;
    let last = FAR;
    while (last !== WALKED) {
      last = (await answerOf(await buy(1n))).answer;
      if (last !== WALKED) refused++;
      expect(refused).to.be.at.most(5);
    }
    expect(refused).to.be.at.least(2);
    expect((await answerOf(await buy(150n))).answer).to.equal(WALKED);
    expect(await w.coin(player)).to.equal(1000n);
    // Offers after the keeper walked away don't count, so 256 more can't wrap the count back to patient.
    // (With the count wrapping, one of offers 251 to 256 would find the keeper patient again.)
    for (let i = 0; i < 250; i++) await buy(1n);
    for (let i = 0; i < 6; i++) expect((await answerOf(await buy(1n))).answer).to.equal(WALKED, `offer ${251 + i}`);
    // Another player has their own patience.
    const e = await fhevm.encryptUint(FhevmType.euint64, 150n, M, other.address);
    const noAuth = { nonce: 0n, deadline: 0n, signature: "0x" };
    const r = await (await market.connect(other).offerToBuy(other.address, KEEPER, SHARD, 1n, e.externalEuint, e.inputProof, noAuth)).wait();
    const ev = market.interface.parseLog(r.logs.find((l: any) => { try { return market.interface.parseLog(l)?.name === "OfferMade"; } catch { return false; } }));
    expect(await fhevm.userDecryptEuint(FhevmType.euint8, ev!.args.answer, M, other)).to.equal(DEAL);

    await ethers.provider.send("evm_increaseTime", [86400]);
    await ethers.provider.send("evm_mine", []);
    await expectRejected(buy(150n), "yesterday's prices");
    await (await market.connect(server).rollPrices(KEEPER, [SHARD])).wait();
    expect((await answerOf(await buy(150n))).answer).to.equal(DEAL);
  });

  it("a relayed offer: input bound to the relayer, the player's signature names keeper, item, count and price", async function () {
    const e = await fhevm.encryptUint(FhevmType.euint64, 150n, M, relayer.address);
    const args = [KEEPER, SHARD, 2n, e.externalEuint];
    const types = ["bytes32", "uint256", "uint64", "bytes32"];
    const auth = await authFor(market, "ELEMENTAL Market", player, player.address, "ACTION_BUY", types, args);
    await expectRejected(market.connect(relayer).offerToBuy(player.address, KEEPER, SHARD, 3n, e.externalEuint, e.inputProof, auth), "count changed");
    await (await market.connect(relayer).offerToBuy(player.address, KEEPER, SHARD, 2n, e.externalEuint, e.inputProof, auth)).wait();
    expect(await w.held(player, SHARD)).to.equal(2n);
    expect(await w.coin(player)).to.equal(700n);
  });

  it("the purse check opens only 'below the line', and only the game may run the keeper", async function () {
    await (await market.connect(server).checkPurse(KEEPER)).wait();
    let k = await market.keeperOf(KEEPER);
    let handle = (await market.queryFilter(market.filters.PurseCheckAsked(KEEPER))).at(-1)!.args.below;
    let open = await opened(handle);
    await expectRejected(market.confirmPurse(KEEPER, true, open.proof), "false verdict");
    await (await market.confirmPurse(KEEPER, open.value, open.proof)).wait();
    expect(open.value).to.equal(false);
    expect((await market.keeperOf(KEEPER)).brokeSince).to.equal(0n);

    await (await market.connect(server).payOut(KEEPER, treasury.address, 4500n)).wait();
    expect(await purse()).to.equal(500n);
    await (await market.connect(server).payOut(KEEPER, treasury.address, 900n)).wait();
    expect(await purse()).to.equal(500n, "a payout larger than the purse moves nothing");
    await (await market.connect(server).checkPurse(KEEPER)).wait();
    handle = (await market.queryFilter(market.filters.PurseCheckAsked(KEEPER))).at(-1)!.args.below;
    open = await opened(handle);
    await (await market.confirmPurse(KEEPER, open.value, open.proof)).wait();
    k = await market.keeperOf(KEEPER);
    expect(open.value).to.equal(true);
    expect(k.brokeSince).to.equal(await market.today());

    for (const call of [
      () => market.connect(player).defineKeeper(ethers.ZeroHash),
      () => market.connect(player).fund(KEEPER, 1n),
      () => market.connect(player).payOut(KEEPER, player.address, 1n),
      () => market.connect(player).restock(KEEPER, SHARD, 1n),
      () => market.connect(player).rollPrices(KEEPER, [SHARD]),
      () => market.connect(player).checkPurse(KEEPER),
    ]) await expectRejected(call(), "player runs the keeper");
  });
  it("a price so large that price x count would wrap is no offer: FAR, and nothing moves", async function () {
    // 2 units at 2^63 + 1 each: price * 2 wraps to 2. Before the fix this was a deal for 2 CHROMA.
    const huge = 2n ** 63n + 1n;
    const r = await buy(huge, 2n);
    expect((await answerOf(r)).answer).to.equal(FAR);
    expect(await w.coin(player)).to.equal(1000n);
    expect(await w.held(player, SHARD)).to.equal(0n);
    expect(await stock()).to.equal(10n);
    // A price that wraps only at x100 is refused too, and never reads as close.
    const r2 = await buy(2n ** 64n / 100n + 1n, 1n);
    expect((await answerOf(r2)).answer).to.equal(FAR);
    expect(await w.coin(player)).to.equal(1000n);
  });

  it("an offer for more units than MAX_COUNT is refused outright", async function () {
    const max = await market.MAX_COUNT();
    await expectRejected(buy(150n, max + 1n), "too many units");
  });
});
