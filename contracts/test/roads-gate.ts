import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expectRejected } from "./helpers/revert";
import { authFor } from "./helpers/auth";
import { FOREVER, GAME, holdingsWorld, opened } from "./helpers/world";

const SHARD = 7n; // taxable, 10 a piece
const CLOAK = 9n; // not taxable
const [EMPTY, MODEST, RICH] = [0n, 1n, 2n];
const [HONEST, CAUGHT, CAUGHT_UNPAID] = [0n, 1n, 2n];

describe("Lane E: the road scan and the gate (mock)", function () {
  let admin: any, treasury: any, server: any, relayer: any, player: any, other: any;
  let w: any, roads: any, gate: any, mg: any, G: string;

  const give = async (who: any, id: bigint, n: bigint) => (await mg.mint(who.address, id, n)).wait();
  const scan = async (who: any) => {
    const r = await (await roads.connect(server).scan(who.address)).wait();
    const [, band] = await roads.scanOf(who.address);
    return { r, band, mine: await fhevm.userDecryptEuint(FhevmType.euint8, band, await roads.getAddress(), who) };
  };
  const declare = async (who: any, value: bigint) => {
    const e = await fhevm.encryptUint(FhevmType.euint64, value, G, who.address);
    const noAuth = { nonce: 0n, deadline: 0n, signature: "0x" };
    return (await gate.connect(who).declare(who.address, e.externalEuint, e.inputProof, noAuth)).wait();
  };
  const inspect = async (who: any) => {
    const r = await (await gate.connect(server).inspect(who.address)).wait();
    const id = await gate.inspectionCount();
    const [, verdict] = await gate.inspectionOf(id);
    return { r, id, verdict, mine: await fhevm.userDecryptEuint(FhevmType.euint8, verdict, G, who) };
  };

  beforeEach(async function () {
    [admin, treasury, server, relayer, player, other] = await ethers.getSigners();
    w = await holdingsWorld(admin, treasury);
    await (await w.items.defineItem(SHARD, 10n, true)).wait();
    await (await w.items.defineItem(CLOAK, 100n, false)).wait();
    mg = await (await ethers.getContractFactory("MockGame")).deploy(w.I, w.K);
    await (await w.items.grantRole(GAME, await mg.getAddress())).wait();

    roads = await (await ethers.getContractFactory("Roads")).deploy(admin.address, w.K);
    gate = await (await ethers.getContractFactory("Gate")).deploy(admin.address, w.C, w.K, treasury.address);
    G = await gate.getAddress();
    for (const c of [roads, gate]) {
      await (await w.carried.grantRole(GAME, await c.getAddress())).wait();
      await (await c.grantRole(GAME, server.address)).wait();
    }
    await (await w.carried.setUntracked(G, true)).wait();
    for (const p of [player, other]) await (await w.chroma.connect(p).setOperator(G, FOREVER)).wait();
  });

  it("the road scan gives a band, never the purse: empty, modest, rich", async function () {
    let s = await scan(player);
    expect(s.mine).to.equal(EMPTY);
    console.log(`      scan: gas ${s.r.gasUsed} HCU ${fhevm.computeTransactionHCU(s.r).globalHCU}`);

    await w.pay(player.address, 60n);
    await expectRejected(roads.connect(server).scan(player.address), "scan again within a minute");
    await ethers.provider.send("evm_increaseTime", [61]);
    s = await scan(player);
    expect(s.mine).to.equal(MODEST);

    await give(player, CLOAK, 4n); // 400 in goods, not taxable, still carried
    await ethers.provider.send("evm_increaseTime", [61]);
    s = await scan(player);
    expect(s.mine).to.equal(RICH);

    const open = await opened(s.band);
    await expectRejected(roads.confirmBand(player.address, EMPTY, open.proof), "false band");
    await (await roads.connect(other).confirmBand(player.address, open.value, open.proof)).wait();
    const after = await roads.scanOf(player.address);
    expect([after.opened, after.openBand]).to.deep.equal([true, RICH]);
    await expectRejected(roads.connect(player).scan(player.address), "a player scans");
  });

  it("an honest declaration pays only duty; a short one is fined; an unpayable fine is CAUGHT_UNPAID", async function () {
    await w.pay(player.address, 1000n);
    await give(player, SHARD, 20n); // 200 taxable
    await declare(player, 190n); // within 10%
    const h = await inspect(player);
    console.log(`      inspect: gas ${h.r.gasUsed} HCU ${fhevm.computeTransactionHCU(h.r).globalHCU}`);
    expect(h.mine).to.equal(HONEST);
    expect(await w.coin(player)).to.equal(1000n - 9n); // 5% of 190

    await declare(player, 50n);
    const c = await inspect(player);
    expect(c.mine).to.equal(CAUGHT);
    // duty 2 (5% of 50) + 150% of the 150 undeclared = 225
    expect(await w.coin(player)).to.equal(991n - 227n);

    const open = await opened(c.verdict);
    await expectRejected(gate.confirmVerdict(c.id, HONEST, open.proof), "false verdict");
    await (await gate.connect(other).confirmVerdict(c.id, open.value, open.proof)).wait();
    const i = await gate.inspectionOf(c.id);
    expect([i.opened, i.openVerdict]).to.deep.equal([true, CAUGHT]);

    // A smuggler who never declared and cannot pay: nothing moves, the verdict says so.
    await w.pay(other.address, 10n);
    await give(other, SHARD, 30n);
    const u = await inspect(other);
    expect(u.mine).to.equal(CAUGHT_UNPAID);
    expect(await w.coin(other)).to.equal(10n);
  });

  it("waving through charges duty on the declaration and clears it; relayed declarations need the signature", async function () {
    await w.pay(player.address, 100n);
    const e = await fhevm.encryptUint(FhevmType.euint64, 200n, G, relayer.address);
    const auth = await authFor(gate, "ELEMENTAL Gate", player, player.address, "ACTION_DECLARE", ["bytes32"], [e.externalEuint]);
    await expectRejected(gate.connect(relayer).declare(other.address, e.externalEuint, e.inputProof, auth), "someone else's declaration");
    await (await gate.connect(relayer).declare(player.address, e.externalEuint, e.inputProof, auth)).wait();
    expect(await gate.declaredAt(player.address)).to.be.greaterThan(0n);
    await (await gate.connect(server).waveThrough(player.address)).wait();
    expect(await w.coin(player)).to.equal(90n);
    expect(await gate.declaredAt(player.address)).to.equal(0n);
    await expectRejected(gate.connect(player).inspect(other.address), "a player inspects");
  });

  it("duty and fines wait in the strongbox; the treasury only ever sees a total over many passages", async function () {
    const start = await w.coin(treasury);
    await w.pay(player.address, 1000n);
    await w.pay(other.address, 1000n);
    const paidOut = start - (await w.coin(treasury)); // 2000 sent to the two travellers
    expect(paidOut).to.equal(2000n);

    await declare(player, 100n);
    await (await gate.connect(server).waveThrough(player.address)).wait(); // duty 5
    expect(await w.coin(treasury)).to.equal(start - 2000n); // nothing reached the treasury
    await expectRejected(gate.connect(admin).sweep(), "sweep after one passage");

    await declare(other, 200n);
    await (await gate.connect(server).waveThrough(other.address)).wait(); // duty 10
    expect(await gate.passagesSinceSweep()).to.equal(2n);
    await expectRejected(gate.connect(admin).sweep(), "sweep under the default 20");
    await expectRejected(gate.connect(admin).setMinSweepPassages(1n), "a one-passage sweep");
    await expectRejected(gate.connect(server).setMinSweepPassages(2n), "the server lowers the bar");

    await (await gate.connect(admin).setMinSweepPassages(2n)).wait();
    await expectRejected(gate.connect(server).sweep(), "the server sweeps");
    await (await gate.connect(admin).sweep()).wait();
    expect(await w.coin(treasury)).to.equal(start - 2000n + 15n); // the total, never 5 and 10 apart
    expect(await gate.passagesSinceSweep()).to.equal(0n);
  });
});
