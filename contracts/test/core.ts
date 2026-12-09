import { expect } from "chai";
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { expectRejected } from "./helpers/revert";
import { authFor } from "./helpers/auth";

const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));
const SUPPLY = 1_000_000n;
const ID_SHARD = 7n;
const ID_SALT = 8n;
const SOURCE = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.carried-source"));
const PRICE_SHARD = 40n; // taxable
const PRICE_SALT = 5n;

describe("Lane A core: Chroma, Items, Notes (mock)", function () {
  let admin: any, treasury: any, relayer: any, player: any, other: any, game: any;
  let carried: any, chroma: any, items: any, notes: any, mockGame: any;
  let C: string, I: string, N: string, G: string;

  const enc = (value: bigint, contract: string, boundTo: string) => fhevm.encryptUint(FhevmType.euint64, value, contract, boundTo);
  const coin = async (who: string, signer: any) => {
    const h = await chroma.confidentialBalanceOf(who);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, C, signer);
  };
  const itemsOf = async (who: string, id: bigint, signer: any) => {
    const h = await items.confidentialBalanceOf(who, id);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, I, signer);
  };
  const banked = async (who: string, signer: any) => {
    const h = await notes.bankedOf(who);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, N, signer);
  };
  // [carried value, taxable value] as a game contract sees them.
  const carriedOf = async (who: string) => {
    await (await mockGame.connect(admin).peekCarried(who)).wait();
    return [
      await fhevm.userDecryptEuint(FhevmType.euint64, await mockGame.lastValue(), G, admin),
      await fhevm.userDecryptEuint(FhevmType.euint64, await mockGame.lastTaxable(), G, admin),
    ];
  };
  const hcu = async (txp: Promise<any>, label: string) => {
    const r = await (await txp).wait();
    const h = fhevm.computeTransactionHCU(r);
    console.log(`      ${label}: gas ${r.gasUsed} HCU ${h.globalHCU} depth ${h.maxHCUDepth}`);
    return r;
  };

  // Relayed CHROMA transfer: input bound to the relayer, player signs.
  async function relayedChromaTransfer(from: any, to: string, amount: bigint, signer = from, nonce?: bigint) {
    const e = await enc(amount, C, relayer.address);
    const auth = await authFor(chroma, "ELEMENTAL Chroma", signer, from.address, "ACTION_TRANSFER", ["address", "bytes32"], [to, e.externalEuint], { nonce });
    return chroma.connect(relayer).transferFor(from.address, to, e.externalEuint, e.inputProof, auth);
  }

  beforeEach(async function () {
    [admin, treasury, relayer, player, other, game] = await ethers.getSigners();
    carried = await (await ethers.getContractFactory("Carried")).deploy(admin.address);
    const K = await carried.getAddress();
    chroma = await (await ethers.getContractFactory("Chroma")).deploy(admin.address, K);
    items = await (await ethers.getContractFactory("Items")).deploy(admin.address, K);
    C = await chroma.getAddress();
    I = await items.getAddress();
    notes = await (await ethers.getContractFactory("Notes")).deploy(admin.address, C, K);
    N = await notes.getAddress();
    for (const s of [C, I, N]) await (await carried.grantRole(SOURCE, s)).wait();
    for (const u of [N, treasury.address]) await (await carried.setUntracked(u, true)).wait();
    await (await chroma.mintGenesis(treasury.address, SUPPLY)).wait();
    await (await items.defineItem(ID_SHARD, PRICE_SHARD, true)).wait();
    await (await items.defineItem(ID_SALT, PRICE_SALT, false)).wait();
    mockGame = await (await ethers.getContractFactory("MockGame")).deploy(I, K);
    G = await mockGame.getAddress();
    await (await items.grantRole(GAME, G)).wait();
    await (await carried.grantRole(GAME, G)).wait();
    await (await chroma.grantRole(GAME, game.address)).wait();
    await (await notes.grantRole(GAME, game.address)).wait();
    // Treasury pays the player 1000 coin directly.
    const e = await enc(1000n, C, treasury.address);
    await (await chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](player.address, e.externalEuint, e.inputProof)).wait();
  });

  describe("Chroma", function () {
    it("genesis supply sits with the treasury, 0 decimals", async function () {
      expect(await chroma.decimals()).to.equal(0n);
      expect(await coin(treasury.address, treasury)).to.equal(SUPPLY - 1000n);
      expect(await coin(player.address, player)).to.equal(1000n);
    });

    it("relayed transfer moves coin; the relayer never pays from its own balance", async function () {
      await hcu(relayedChromaTransfer(player, other.address, 250n), "chroma.transferFor");
      expect(await coin(player.address, player)).to.equal(750n);
      expect(await coin(other.address, other)).to.equal(250n);
      expect(await chroma.confidentialBalanceOf(relayer.address)).to.equal(ethers.ZeroHash);
    });

    it("rejects a wrong signer, a replayed nonce, an expired deadline and altered args", async function () {
      await expectRejected(relayedChromaTransfer(player, other.address, 10n, other), "wrong signer");
      await (await relayedChromaTransfer(player, other.address, 10n, player, 900n)).wait();
      await expectRejected(relayedChromaTransfer(player, other.address, 10n, player, 900n), "replayed nonce");
      const e = await enc(10n, C, relayer.address);
      const old = await authFor(chroma, "ELEMENTAL Chroma", player, player.address, "ACTION_TRANSFER", ["address", "bytes32"], [other.address, e.externalEuint], { deadline: 1n });
      await expectRejected(chroma.connect(relayer).transferFor(player.address, other.address, e.externalEuint, e.inputProof, old), "expired");
      const auth = await authFor(chroma, "ELEMENTAL Chroma", player, player.address, "ACTION_TRANSFER", ["address", "bytes32"], [other.address, e.externalEuint]);
      await expectRejected(chroma.connect(relayer).transferFor(player.address, relayer.address, e.externalEuint, e.inputProof, auth), "redirected recipient");
      expect(await coin(player.address, player)).to.equal(990n);
    });

    it("rejects a relayed input bound to the player instead of the relayer", async function () {
      const e = await enc(10n, C, player.address);
      const auth = await authFor(chroma, "ELEMENTAL Chroma", player, player.address, "ACTION_TRANSFER", ["address", "bytes32"], [other.address, e.externalEuint]);
      await expectRejected(chroma.connect(relayer).transferFor(player.address, other.address, e.externalEuint, e.inputProof, auth), "player-bound input");
    });

    it("a transfer larger than the balance moves zero without reverting", async function () {
      await (await relayedChromaTransfer(player, other.address, 5000n)).wait();
      expect(await coin(player.address, player)).to.equal(1000n);
      expect(await coin(other.address, other)).to.equal(0n);
    });

    it("seizeAll is game-only and moves the whole carried purse", async function () {
      await expectRejected(chroma.connect(other).seizeAll(player.address, other.address), "non-game seize");
      await hcu(chroma.connect(game).seizeAll(player.address, other.address), "chroma.seizeAll");
      expect(await coin(player.address, player)).to.equal(0n);
      expect(await coin(other.address, other)).to.equal(1000n);
    });
  });

  describe("Items", function () {
    it("game role mints; others cannot", async function () {
      await hcu(mockGame.mint(player.address, ID_SHARD, 12n), "items.mint");
      expect(await itemsOf(player.address, ID_SHARD, player)).to.equal(12n);
      await expectRejected(items.connect(other).mint(player.address, ID_SHARD, ethers.ZeroHash), "non-game mint");
    });

    it("relayed transfer per id; over-balance moves zero; other ids untouched", async function () {
      await (await mockGame.mint(player.address, ID_SHARD, 12n)).wait();
      await (await mockGame.mint(player.address, ID_SALT, 3n)).wait();
      const send = async (amount: bigint, signer = player) => {
        const e = await enc(amount, I, relayer.address);
        const auth = await authFor(items, "ELEMENTAL Items", signer, player.address, "ACTION_TRANSFER", ["address", "uint256", "bytes32"], [other.address, ID_SHARD, e.externalEuint]);
        return items.connect(relayer).transferFor(player.address, other.address, ID_SHARD, e.externalEuint, e.inputProof, auth);
      };
      await hcu(send(5n), "items.transferFor");
      await (await send(50n)).wait();
      await expectRejected(send(1n, other), "wrong signer");
      expect(await itemsOf(player.address, ID_SHARD, player)).to.equal(7n);
      expect(await itemsOf(other.address, ID_SHARD, other)).to.equal(5n);
      expect(await itemsOf(player.address, ID_SALT, player)).to.equal(3n);
    });

    it("seizeAll moves every listed id", async function () {
      await (await mockGame.mint(player.address, ID_SHARD, 12n)).wait();
      await (await mockGame.mint(player.address, ID_SALT, 3n)).wait();
      await (await items.grantRole(GAME, game.address)).wait();
      await hcu(items.connect(game).seizeAll(player.address, other.address, [ID_SHARD, ID_SALT, 99n]), "items.seizeAll x2");
      expect(await itemsOf(other.address, ID_SHARD, other)).to.equal(12n);
      expect(await itemsOf(other.address, ID_SALT, other)).to.equal(3n);
      expect(await itemsOf(player.address, ID_SHARD, player)).to.equal(0n);
    });
  });

  describe("Notes (counting house)", function () {
    async function operatorFor(p: any) {
      const until = 2n ** 47n;
      const auth = await authFor(chroma, "ELEMENTAL Chroma", p, p.address, "ACTION_SET_OPERATOR", ["address", "uint48"], [N, until]);
      await (await chroma.connect(relayer).setOperatorFor(p.address, N, until, auth)).wait();
    }
    async function call(fn: "bank" | "withdraw" | "issue", amount: bigint, p = player) {
      const action = { bank: "ACTION_BANK", withdraw: "ACTION_WITHDRAW", issue: "ACTION_ISSUE" }[fn];
      const e = await enc(amount, N, relayer.address);
      const auth = await authFor(notes, "ELEMENTAL Notes", p, p.address, action, ["bytes32"], [e.externalEuint]);
      return notes.connect(relayer)[fn](p.address, e.externalEuint, e.inputProof, auth);
    }

    it("banking needs the operator grant, then moves carried coin into the house", async function () {
      await expectRejected(call("bank", 100n), "bank without operator");
      await operatorFor(player);
      await hcu(call("bank", 400n), "notes.bank");
      expect(await coin(player.address, player)).to.equal(600n);
      expect(await banked(player.address, player)).to.equal(400n);
      await (await call("bank", 5000n)).wait();
      expect(await banked(player.address, player)).to.equal(400n);
    });

    it("withdraw returns coin; over-withdraw moves zero", async function () {
      await operatorFor(player);
      await (await call("bank", 400n)).wait();
      await hcu(call("withdraw", 150n), "notes.withdraw");
      await (await call("withdraw", 9999n)).wait();
      expect(await banked(player.address, player)).to.equal(250n);
      expect(await coin(player.address, player)).to.equal(750n);
    });

    it("a note is issued from banked coin, handed over, and redeemed by its new holder", async function () {
      await operatorFor(player);
      await (await call("bank", 400n)).wait();
      await hcu(call("issue", 300n), "notes.issue");
      const id = await notes.noteCount();
      const [, value] = await notes.noteOf(id);
      expect(await fhevm.userDecryptEuint(FhevmType.euint64, value, N, player)).to.equal(300n);
      await expectRejected(fhevm.userDecryptEuint(FhevmType.euint64, value, N, other), "stranger reads note");

      const auth = await authFor(notes, "ELEMENTAL Notes", player, player.address, "ACTION_TRANSFER_NOTE", ["uint256", "address"], [id, other.address]);
      await (await notes.connect(relayer).transferNote(player.address, id, other.address, auth)).wait();
      const bad = await authFor(notes, "ELEMENTAL Notes", player, player.address, "ACTION_REDEEM", ["uint256"], [id]);
      await expectRejected(notes.connect(relayer).redeem(player.address, id, bad), "old holder redeems");
      const good = await authFor(notes, "ELEMENTAL Notes", other, other.address, "ACTION_REDEEM", ["uint256"], [id]);
      await hcu(notes.connect(relayer).redeem(other.address, id, good), "notes.redeem");
      expect(await banked(other.address, other)).to.equal(300n);
      expect(await banked(player.address, player)).to.equal(100n);
      expect((await notes.noteOf(id))[0]).to.equal(ethers.ZeroAddress);
    });

    it("seizeNote is game-only and moves a note with the death drop", async function () {
      await operatorFor(player);
      await (await call("bank", 400n)).wait();
      await (await call("issue", 100n)).wait();
      await expectRejected(notes.connect(other).seizeNote(1n, other.address), "non-game seize");
      await (await notes.connect(game).seizeNote(1n, other.address)).wait();
      expect((await notes.noteOf(1n))[0]).to.equal(other.address);
    });
  });

  describe("Carried value", function () {
    it("tracks coin, items at base price and held notes; banked coin and untracked accounts are not counted", async function () {
      expect(await carriedOf(player.address)).to.deep.equal([1000n, 0n]);
      await hcu(mockGame.mint(player.address, ID_SHARD, 3n), "items.mint (with carried)");
      await (await mockGame.mint(player.address, ID_SALT, 4n)).wait();
      // 1000 + 3*40 + 4*5
      expect(await carriedOf(player.address)).to.deep.equal([1140n, 120n]);

      const until = 2n ** 47n;
      const op = await authFor(chroma, "ELEMENTAL Chroma", player, player.address, "ACTION_SET_OPERATOR", ["address", "uint48"], [N, until]);
      await (await chroma.connect(relayer).setOperatorFor(player.address, N, until, op)).wait();
      const notesCall = async (fn: "bank" | "issue", amount: bigint) => {
        const e = await enc(amount, N, relayer.address);
        const auth = await authFor(notes, "ELEMENTAL Notes", player, player.address, fn === "bank" ? "ACTION_BANK" : "ACTION_ISSUE", ["bytes32"], [e.externalEuint]);
        return notes.connect(relayer)[fn](player.address, e.externalEuint, e.inputProof, auth);
      };
      await hcu(notesCall("bank", 600n), "notes.bank (with carried)");
      expect(await carriedOf(player.address)).to.deep.equal([540n, 120n]);
      await hcu(notesCall("issue", 200n), "notes.issue (with carried)");
      expect(await carriedOf(player.address)).to.deep.equal([740n, 120n]);

      // A failed (over-balance) move changes nothing.
      await (await relayedChromaTransfer(player, other.address, 9999n)).wait();
      expect(await carriedOf(player.address)).to.deep.equal([740n, 120n]);
      await hcu(relayedChromaTransfer(player, other.address, 40n), "chroma.transferFor (with carried)");
      expect(await carriedOf(player.address)).to.deep.equal([700n, 120n]);
      expect(await carriedOf(other.address)).to.deep.equal([40n, 0n]);
      expect(await carriedOf(N)).to.deep.equal([0n, 0n]);
      expect(await carriedOf(treasury.address)).to.deep.equal([0n, 0n]);
    });

    it("a death drop moves the whole carried value to the winner", async function () {
      await (await mockGame.mint(player.address, ID_SHARD, 2n)).wait();
      await (await items.grantRole(GAME, game.address)).wait();
      await (await chroma.connect(game).seizeAll(player.address, other.address)).wait();
      await hcu(items.connect(game).seizeAll(player.address, other.address, [ID_SHARD, ID_SALT]), "items.seizeAll (with carried)");
      expect(await carriedOf(player.address)).to.deep.equal([0n, 0n]);
      expect(await carriedOf(other.address)).to.deep.equal([1080n, 80n]);
    });

    it("a note counts for whoever holds it and leaves carried value when redeemed", async function () {
      const until = 2n ** 47n;
      const op = await authFor(chroma, "ELEMENTAL Chroma", player, player.address, "ACTION_SET_OPERATOR", ["address", "uint48"], [N, until]);
      await (await chroma.connect(relayer).setOperatorFor(player.address, N, until, op)).wait();
      for (const [fn, amount] of [["bank", 500n], ["issue", 300n]] as const) {
        const e = await enc(amount, N, relayer.address);
        const auth = await authFor(notes, "ELEMENTAL Notes", player, player.address, fn === "bank" ? "ACTION_BANK" : "ACTION_ISSUE", ["bytes32"], [e.externalEuint]);
        await (await notes.connect(relayer)[fn](player.address, e.externalEuint, e.inputProof, auth)).wait();
      }
      expect(await carriedOf(player.address)).to.deep.equal([800n, 0n]);
      await (await notes.connect(game).seizeNote(1n, other.address)).wait();
      expect(await carriedOf(player.address)).to.deep.equal([500n, 0n]);
      expect(await carriedOf(other.address)).to.deep.equal([300n, 0n]);
      const r = await authFor(notes, "ELEMENTAL Notes", other, other.address, "ACTION_REDEEM", ["uint256"], [1n]);
      await (await notes.connect(relayer).redeem(other.address, 1n, r)).wait();
      expect(await carriedOf(other.address)).to.deep.equal([0n, 0n]);
    });

    it("only sources report, only game contracts read, item prices are fixed and undefined items cannot be minted", async function () {
      await expectRejected(carried.connect(other).onMove(other.address, player.address, ethers.ZeroHash, false), "stranger reports");
      await expectRejected(carried.connect(other).carriedOf(player.address), "stranger reads");
      await expectRejected(items.defineItem(ID_SHARD, 1n, false), "price redefined");
      await expectRejected(items.connect(other).defineItem(99n, 1n, false), "stranger defines");
      await expectRejected(mockGame.mint(player.address, 99n, 1n), "undefined item minted");
      await expectRejected(chroma.mintGenesis(treasury.address, 1n), "second genesis");
    });
  });
});
