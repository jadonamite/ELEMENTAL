import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expectRejected } from "./helpers/revert";
import { authFor } from "./helpers/auth";

const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));
const SOURCE = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.carried-source"));
const SHARD = 7n, ARMOUR = 9n;
const VILLAIN = ethers.keccak256(ethers.toUtf8Bytes("villain.soldier.IGNIS"));

describe("Lane C: loot chests (mock)", function () {
  let admin: any, treasury: any, server: any, player: any, other: any;
  let chroma: any, items: any, loot: any, C: string, I: string, L: string;

  const coin = async (who: any) => {
    const h = await chroma.confidentialBalanceOf(who.address);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, C, who);
  };
  const held = async (who: any, id: bigint) => {
    const h = await items.confidentialBalanceOf(who.address, id);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, I, who);
  };
  const openAuth = (who: any, chestId: bigint) => authFor(loot, "ELEMENTAL Loot", who, who.address, "ACTION_OPEN", ["uint256"], [chestId]);
  let nextChest = 1n;

  beforeEach(async function () {
    [admin, treasury, server, player, other] = await ethers.getSigners();
    const carried = await (await ethers.getContractFactory("Carried")).deploy(admin.address);
    const K = await carried.getAddress();
    chroma = await (await ethers.getContractFactory("Chroma")).deploy(admin.address, K);
    items = await (await ethers.getContractFactory("Items")).deploy(admin.address, K);
    C = await chroma.getAddress();
    I = await items.getAddress();
    loot = await (await ethers.getContractFactory("Loot")).deploy(admin.address, C, I, treasury.address);
    L = await loot.getAddress();
    for (const s of [C, I]) await (await carried.grantRole(SOURCE, s)).wait();
    for (const u of [L, treasury.address]) await (await carried.setUntracked(u, true)).wait();
    await (await chroma.mintGenesis(treasury.address, 1_000_000n)).wait();
    await (await items.defineItem(SHARD, 10n, true)).wait();
    await (await items.defineItem(ARMOUR, 60n, false)).wait();
    for (const c of [chroma, items]) await (await c.grantRole(GAME, L)).wait();
    await (await loot.grantRole(GAME, server.address)).wait();
    await (await chroma.connect(treasury).setOperator(L, 2n ** 47n)).wait();
    // soldier: 35 coin; shard 40% (410/1024); armour 4% (41/1024)
    await (await loot.defineTable(VILLAIN, 35n, [[{ itemId: SHARD, from: 0, to: 410, count: 1n }], [{ itemId: ARMOUR, from: 0, to: 41, count: 1n }]])).wait();
  });

  it("rolls a sealed chest from a public table; only its owner opens it, then reads it", async function () {
    const id = nextChest++;
    const r = await (await loot.connect(server).roll(id, VILLAIN, player.address)).wait();
    console.log(`      roll: gas ${r.gasUsed} HCU ${fhevm.computeTransactionHCU(r).globalHCU}`);
    await expectRejected(loot.connect(server).roll(id, VILLAIN, other.address), "same chest id twice");
    const [owner, table, seized, ids] = await loot.chestOf(id);
    expect([owner, table, seized, ids]).to.deep.equal([player.address, VILLAIN, false, [SHARD, ARMOUR]]);
    await expectRejected(loot.connect(server).open(other.address, id, await openAuth(other, id)), "stranger opens");
    const o = await (await loot.connect(server).open(player.address, id, await openAuth(player, id))).wait();
    console.log(`      open: gas ${o.gasUsed} HCU ${fhevm.computeTransactionHCU(o).globalHCU}`);
    expect(await coin(player)).to.equal(35n);
    expect(await held(player, SHARD)).to.be.oneOf([0n, 1n]);
    expect(await held(player, ARMOUR)).to.be.oneOf([0n, 1n]);
    await expectRejected(loot.connect(server).open(player.address, id, await openAuth(player, id)), "opened twice");
  });

  it("hands a chest on unopened; a ground chest belongs to whoever the game saw pick it up", async function () {
    const id = nextChest++;
    await (await loot.connect(server).roll(id, VILLAIN, player.address)).wait();
    const auth = await authFor(loot, "ELEMENTAL Loot", player, player.address, "ACTION_HAND", ["uint256", "address"], [id, other.address]);
    await (await loot.connect(server).hand(player.address, id, other.address, auth)).wait();
    await expectRejected(loot.connect(server).open(player.address, id, await openAuth(player, id)), "old owner opens");
    await (await loot.connect(server).open(other.address, id, await openAuth(other, id))).wait();
    expect(await coin(other)).to.equal(35n);

    const ground = nextChest++;
    await (await loot.connect(server).roll(ground, VILLAIN, ethers.ZeroAddress)).wait();
    await expectRejected(loot.connect(player).claim(ground, player.address), "player claims for itself");
    await (await loot.connect(server).claim(ground, player.address)).wait();
    await expectRejected(loot.connect(server).claim(ground, other.address), "claimed twice");
  });

  it("a fallen player's carried coin and shards move into a chest unread, and out to its opener", async function () {
    const e = await fhevm.encryptUint(FhevmType.euint64, 120n, C, treasury.address);
    await (await chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](player.address, e.externalEuint, e.inputProof)).wait();
    const first = nextChest++;
    await (await loot.connect(server).roll(first, VILLAIN, player.address)).wait();
    await (await loot.connect(server).open(player.address, first, await openAuth(player, first))).wait();
    const purse = await coin(player);
    const shards = await held(player, SHARD);
    const id = nextChest++;
    const s = await (await loot.connect(server).seize(id, player.address, other.address, [SHARD])).wait();
    console.log(`      seize: gas ${s.gasUsed} HCU ${fhevm.computeTransactionHCU(s).globalHCU}`);
    expect(await coin(player)).to.equal(0n);
    expect(await held(player, SHARD)).to.equal(0n);
    await (await loot.connect(server).open(other.address, id, await openAuth(other, id))).wait();
    await expectRejected(loot.connect(server).roll(id, VILLAIN, player.address), "reuse an opened chest id");
    expect(await coin(other)).to.equal(purse);
    expect(await held(other, SHARD)).to.equal(shards);
  });

  it("an unclaimed chest is reclaimed: seized goods go back to the treasury, a roll is discarded", async function () {
    const e = await fhevm.encryptUint(FhevmType.euint64, 50n, C, treasury.address);
    await (await chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](player.address, e.externalEuint, e.inputProof)).wait();
    const before = await coin(treasury);
    const seized = nextChest++;
    await (await loot.connect(server).seize(seized, player.address, ethers.ZeroAddress, [SHARD])).wait();
    await expectRejected(loot.connect(player).reclaim(seized), "player reclaims");
    await (await loot.connect(server).reclaim(seized)).wait();
    expect(await coin(treasury)).to.equal(before + 50n);
    await expectRejected(loot.connect(server).reclaim(seized), "reclaimed twice");

    const rolled = nextChest++;
    await (await loot.connect(server).roll(rolled, VILLAIN, ethers.ZeroAddress)).wait();
    await (await loot.connect(server).reclaim(rolled)).wait();
    expect(await coin(treasury)).to.equal(before + 50n, "a discarded roll pays nobody");

    const owned = nextChest++;
    await (await loot.connect(server).roll(owned, VILLAIN, player.address)).wait();
    await expectRejected(loot.connect(server).reclaim(owned), "a chest someone holds");
  });

  it("refuses overlapping or out-of-range table options", async function () {
    await expectRejected(loot.defineTable(VILLAIN, 1n, [[{ itemId: SHARD, from: 0, to: 600, count: 1n }, { itemId: ARMOUR, from: 500, to: 700, count: 1n }]]), "overlap");
    await expectRejected(loot.defineTable(VILLAIN, 1n, [[{ itemId: SHARD, from: 0, to: 2000, count: 1n }]]), "out of range");
    await expectRejected(loot.connect(server).defineTable(VILLAIN, 1n, []), "game defines tables");
  });
});
