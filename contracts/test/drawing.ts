import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expectRejected } from "./helpers/revert";
import { authFor } from "./helpers/auth";

const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));

describe("Lane C: the Drawing (mock)", function () {
  let admin: any, server: any, guest: any, player: any, other: any;
  let drawing: any, D: string;

  beforeEach(async function () {
    [admin, server, guest, player, other] = await ethers.getSigners();
    drawing = await (await ethers.getContractFactory("Drawing")).deploy(admin.address);
    D = await drawing.getAddress();
    await (await drawing.grantRole(GAME, server.address)).wait();
  });

  const read = async (who: any) => fhevm.userDecryptEuint(FhevmType.euint8, await drawing.resultOf(who.address), D, who);

  it("rolls once per address, only for the game, readable only by the player", async function () {
    await expectRejected(drawing.connect(player).rise(player.address), "player rolls for itself");
    const r = await (await drawing.connect(server).rise(player.address)).wait();
    console.log(`      rise: gas ${r.gasUsed} HCU ${fhevm.computeTransactionHCU(r).globalHCU}`);
    const code = await read(player);
    expect(code).to.be.lessThan(8n);
    await expectRejected(read(other), "stranger reads the result");
    await expectRejected(drawing.connect(server).rise(player.address), "second rise");
  });

  it("moves a guest's sealed result to the player's wallet, spending the guest key", async function () {
    await (await drawing.connect(server).rise(guest.address)).wait();
    const code = await read(guest);
    const auth = await authFor(drawing, "ELEMENTAL Drawing", guest, guest.address, "ACTION_MOVE", ["address"], [player.address]);
    await expectRejected(drawing.connect(server).move(guest.address, other.address, auth), "signature for another wallet");
    await (await drawing.connect(server).move(guest.address, player.address, auth)).wait();
    expect(await read(player)).to.equal(code);
    expect(await drawing.stageOf(guest.address)).to.equal(2n);
    await expectRejected(drawing.connect(server).rise(guest.address), "spent guest key rolls again");
    await (await drawing.connect(server).rise(other.address)).wait();
    const again = await authFor(drawing, "ELEMENTAL Drawing", other, other.address, "ACTION_MOVE", ["address"], [player.address]);
    await expectRejected(drawing.connect(server).move(other.address, player.address, again), "second result onto one wallet");
  });

  it("opens publicly only after the player reveals, and only with a valid proof", async function () {
    await (await drawing.connect(server).rise(player.address)).wait();
    const code = await read(player);
    await expectRejected(drawing.openResultOf(player.address), "open before reveal");
    const auth = await authFor(drawing, "ELEMENTAL Drawing", player, player.address, "ACTION_REVEAL", [], []);
    await (await drawing.connect(server).reveal(player.address, auth)).wait();
    const handle = await drawing.resultOf(player.address);
    const proof = await fhevm.publicDecrypt([handle]);
    const lie = (Number(code) + 1) % 8;
    await expectRejected(drawing.connect(other).confirmReveal(player.address, lie, proof.decryptionProof), "false result");
    await (await drawing.connect(other).confirmReveal(player.address, Number(code), proof.decryptionProof)).wait();
    expect(await drawing.openResultOf(player.address)).to.equal(code);
  });

  it("draws Hush near 15% and every nation", async function () {
    this.timeout(120000);
    const signers = Array.from({ length: 60 }, () => ethers.Wallet.createRandom().connect(ethers.provider));
    const seen = new Map<bigint, number>();
    for (const s of signers) {
      await (await drawing.connect(server).rise(s.address)).wait();
      const c = await read(s);
      seen.set(c, (seen.get(c) ?? 0) + 1);
    }
    const hush = [...seen].filter(([c]) => c >= 4n).reduce((n, [, k]) => n + k, 0);
    console.log(`      60 draws: ${JSON.stringify(Object.fromEntries([...seen].map(([c, k]) => [String(c), k])))}, hush ${hush}`);
    expect(hush).to.be.lessThan(25);
    expect(new Set([...seen.keys()].map((c) => c % 4n)).size).to.equal(4);
  });
});
