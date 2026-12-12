import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expectRejected } from "./helpers/revert";
import { authFor } from "./helpers/auth";
import { FOREVER, GAME, holdingsWorld, opened } from "./helpers/world";
import { cacheChestIdOf } from "../holdings/dist/index.js";

const TABLE = ethers.keccak256(ethers.toUtf8Bytes("rumours.sindr"));
const CHEST = ethers.keccak256(ethers.toUtf8Bytes("cache.sindr"));
const SHARD = 7n;

describe("Lane F: rumours and treasure maps (mock)", function () {
  let admin: any, treasury: any, server: any, player: any, other: any;
  let w: any;

  beforeEach(async function () {
    [admin, treasury, server, player, other] = await ethers.getSigners();
    w = await holdingsWorld(admin, treasury);
    await (await w.items.defineItem(SHARD, 10n, true)).wait();
  });

  describe("rumours", function () {
    let rumours: any, R: string;
    const kinds = [{ code: 1, from: 0, to: 512 }, { code: 2, from: 512, to: 1024 }];
    const targets = [{ code: 10, from: 0, to: 256 }, { code: 11, from: 256, to: 768 }, { code: 12, from: 768, to: 1024 }];
    const buyAuth = (who: any, id: bigint) => authFor(rumours, "ELEMENTAL Rumours", who, who.address, "ACTION_BUY", ["uint256"], [id]);

    beforeEach(async function () {
      rumours = await (await ethers.getContractFactory("Rumours")).deploy(admin.address, w.C, treasury.address);
      R = await rumours.getAddress();
      await (await rumours.grantRole(GAME, server.address)).wait();
      await (await rumours.defineTable(TABLE, 25n, 600n, 1024, kinds, targets)).wait();
      for (const p of [player, other]) await (await w.chroma.connect(p).setOperator(R, FOREVER)).wait();
    });

    it("tables must cover the roll exactly", async function () {
      await expectRejected(rumours.defineTable(TABLE, 1n, 0n, 1024, [{ code: 1, from: 0, to: 1000 }], targets), "a gap");
      await expectRejected(rumours.defineTable(TABLE, 1n, 0n, 1000, kinds, targets), "window not a power of two");
    });

    it("a sealed rumour is read only by those who paid, then opens for all and proves it was fixed in advance", async function () {
      const s = await (await rumours.connect(server).seal(1n, TABLE)).wait();
      console.log(`      seal: gas ${s.gasUsed} HCU ${fhevm.computeTransactionHCU(s).globalHCU}`);
      await expectRejected(rumours.connect(server).seal(1n, TABLE), "sealed twice");
      await w.pay(player.address, 100n);
      await w.pay(other.address, 10n);

      const b = await (await rumours.connect(server).buy(player.address, 1n, await buyAuth(player, 1n))).wait();
      console.log(`      buy: gas ${b.gasUsed} HCU ${fhevm.computeTransactionHCU(b).globalHCU}`);
      await (await rumours.connect(server).buy(other.address, 1n, await buyAuth(other, 1n))).wait();
      expect(await w.coin(player)).to.equal(75n);
      expect(await w.coin(other)).to.equal(10n, "too poor: nothing moves");
      await expectRejected(rumours.connect(server).buy(player.address, 1n, await buyAuth(player, 1n)), "buy again while the first waits");

      for (const pid of [1n, 2n]) {
        const ev = (await rumours.queryFilter(rumours.filters.RumourBought(pid)))[0];
        const open = await opened(ev.args.paid);
        await (await rumours.confirmPurchase(pid, open.value, open.proof)).wait();
      }
      expect(await rumours.canRead(1n, player.address)).to.equal(true);
      expect(await rumours.canRead(1n, other.address)).to.equal(false);
      await expectRejected(rumours.connect(server).buy(player.address, 1n, await buyAuth(player, 1n)), "buy a rumour already read");
      await (await rumours.connect(server).buy(other.address, 1n, await buyAuth(other, 1n))).wait();
      expect(await w.coin(other)).to.equal(10n, "a short buyer may try again, and still pays nothing");

      const r = await rumours.rumourOf(1n);
      const rAt = r[4]; // `at` clashes with Array.prototype.at on ethers results
      const kind = await fhevm.userDecryptEuint(FhevmType.euint8, r.kind, R, player);
      const target = await fhevm.userDecryptEuint(FhevmType.euint8, r.target, R, player);
      const at = await fhevm.userDecryptEuint(FhevmType.euint64, rAt, R, player);
      expect([1n, 2n]).to.include(kind);
      expect([10n, 11n, 12n]).to.include(target);
      expect(at).to.be.gte(r.sealedAt + 600n).and.lt(r.sealedAt + 600n + 1024n);

      await expectRejected(rumours.confirmReveal(1n, kind, target, at, "0x"), "before reveal");
      await (await rumours.connect(server).reveal(1n)).wait();
      const res: any = await fhevm.publicDecrypt([r.kind, r.target, rAt]);
      await expectRejected(rumours.confirmReveal(1n, kind, target, at + 1n, res.decryptionProof), "moved time");
      await (await rumours.confirmReveal(1n, kind, target, at, res.decryptionProof)).wait();
      const done = await rumours.rumourOf(1n);
      expect([done.opened, done.openKind, done.openTarget, done[8], done.early]).to.deep.equal([true, kind, target, at, true]);
      await expectRejected(rumours.connect(server).buy(player.address, 1n, await buyAuth(player, 1n)), "buy an open rumour");
    });

    it("the game can ask whether a rumour is due, and only yes or no opens", async function () {
      await (await rumours.connect(server).seal(2n, TABLE)).wait();
      await expectRejected(rumours.connect(player).checkDue(2n), "only the game asks");
      await (await rumours.connect(server).checkDue(2n)).wait();
      expect((await opened(await rumours.dueCheckOf(2n))).value).to.equal(false);
      await ethers.provider.send("evm_increaseTime", [600 + 1024]);
      await ethers.provider.send("evm_mine", []);
      await (await rumours.connect(server).checkDue(2n)).wait();
      expect((await opened(await rumours.dueCheckOf(2n))).value).to.equal(true);
      await (await rumours.connect(server).reveal(2n)).wait();
      await expectRejected(rumours.connect(server).checkDue(2n), "already opening");
    });
  });

  describe("treasure maps", function () {
    let maps: any, loot: any, P: string;
    const handAuth = (who: any, mapId: bigint, to: string) =>
      authFor(maps, "ELEMENTAL Maps", who, who.address, "ACTION_HAND", ["uint256", "address"], [mapId, to]);

    beforeEach(async function () {
      loot = await (await ethers.getContractFactory("Loot")).deploy(admin.address, w.C, w.I, treasury.address);
      const L = await loot.getAddress();
      await (await w.carried.setUntracked(L, true)).wait();
      for (const c of [w.chroma, w.items]) await (await c.grantRole(GAME, L)).wait();
      await (await w.chroma.connect(treasury).setOperator(L, FOREVER)).wait();
      await (await loot.defineTable(CHEST, 50n, [[{ itemId: SHARD, from: 0, to: 1024, count: 2n }]])).wait();
      maps = await (await ethers.getContractFactory("Maps")).deploy(admin.address, L);
      P = await maps.getAddress();
      await (await loot.grantRole(GAME, P)).wait();
      await (await maps.grantRole(GAME, server.address)).wait();
    });

    it("the spot is rolled on chain; a map lets its holder read it; the earliest dig that found it claims the chest", async function () {
      const b = await (await maps.connect(server).bury(1n, -500, 200, 64, 2, CHEST)).wait();
      console.log(`      bury: gas ${b.gasUsed} HCU ${fhevm.computeTransactionHCU(b).globalHCU}`);
      await expectRejected(maps.connect(server).bury(2n, 0, 0, 60, 2, CHEST), "square not a power of two");
      await (await maps.connect(server).drawMap(7n, 1n, player.address)).wait();
      const c = await maps.cacheOf(1n);
      const x = await fhevm.userDecryptEuint(FhevmType.euint16, c.x, P, player);
      const z = await fhevm.userDecryptEuint(FhevmType.euint16, c.z, P, player);
      expect(x).to.be.lt(64n);

      await expectRejected(maps.connect(server).hand(other.address, 7n, other.address, await handAuth(other, 7n, other.address)), "not the holder");
      await (await maps.connect(server).hand(player.address, 7n, other.address, await handAuth(player, 7n, other.address))).wait();
      expect(await maps.holderOf(7n)).to.equal(other.address);
      expect(await fhevm.userDecryptEuint(FhevmType.euint16, c.x, P, other)).to.equal(x);

      const settle = async (digId: bigint) => {
        const d = await maps.digOf(digId);
        const open = await opened(d.found);
        await (await maps.confirmDig(digId, open.value, open.proof)).wait();
        return open.value as boolean;
      };
      const far = (v: bigint) => (v + 32n) % 64n;
      const spot = async (sx: bigint, sz: bigint) => {
        const e = await fhevm.createEncryptedInput(P, server.address).add64(sx * 65536n + sz).encrypt();
        return [e.handles[0], e.inputProof] as const;
      };
      await (await maps.connect(server).drawMap(8n, 1n, player.address)).wait();
      await expectRejected(maps.connect(server).dig(8n, other.address, ...(await spot(x, z))), "dig without holding the map");
      const d1 = await (await maps.connect(server).dig(8n, player.address, ...(await spot(far(x), far(z))))).wait();
      const dug = d1.logs.map((l: any) => { try { return maps.interface.parseLog(l); } catch { return null; } }).find((e: any) => e?.name === "Dug");
      expect(dug.fragment.inputs.map((i: any) => i.name)).to.deep.equal(["digId", "cacheId", "digger", "found"], "the spot is not in the event");
      expect(await settle(1n)).to.equal(false);
      // A spot past the square counts as its edge rather than being refused.
      await (await maps.connect(server).dig(8n, player.address, ...(await spot(65535n, 65535n)))).wait();
      expect(await settle(2n)).to.equal(x === 63n && z === 63n);
      if (x === 63n && z === 63n) return;

      // The holder digs on the spot; a watcher with the other map digs near it after. The watcher's proof lands
      // first, but the earliest find claims.
      await (await maps.connect(server).dig(8n, player.address, ...(await spot(x, z)))).wait();
      await (await maps.connect(server).dig(7n, other.address, ...(await spot(x > 0n ? x - 1n : x + 1n, z)))).wait();
      expect(await settle(4n)).to.equal(true);
      expect((await maps.cacheOf(1n)).claimed).to.equal(false, "not judged while an earlier dig waits for its proof");
      expect(await maps.unsettledBefore(1n, 4n)).to.deep.equal([3n]);
      expect(await settle(3n)).to.equal(true);
      const after = await maps.cacheOf(1n);
      expect(after.claimed).to.equal(true);
      expect(await maps.claimOf(1n)).to.equal(3n);
      expect(await maps.chestIdOf(1n)).to.equal(cacheChestIdOf(1n), "the game lists the chest under the id the contract rolls");
      const [owner] = await loot.chestOf(await maps.chestIdOf(1n));
      expect(owner).to.equal(player.address, "the earliest find wins, not the first proof");
      await expectRejected(maps.connect(server).dig(8n, player.address, ...(await spot(x, z))), "a claimed cache");
    });
  });
});
