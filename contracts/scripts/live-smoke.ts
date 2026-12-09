// Live Sepolia smoke: treasury pays a fresh player, the relayer delivers a signed transfer, the player
// grants the counting house as operator and banks coin. Every value is read back by user decryption.
import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";
import { readFileSync } from "node:fs";
import { keySigner, mnemonicSigner, paidGwei } from "./lib/live";

const TYPES = { Action: [
  { name: "player", type: "address" }, { name: "action", type: "bytes32" }, { name: "args", type: "bytes32" },
  { name: "nonce", type: "uint256" }, { name: "deadline", type: "uint64" } ] };

async function main() {
  await fhevm.initializeCLIApi();
  const rec = JSON.parse(readFileSync("../deployments/sepolia.json", "utf8"));
  const treasury = mnemonicSigner(0);
  const keyFile = process.env.RELAYER_KEY_FILE;
  if (!keyFile) throw new Error("set RELAYER_KEY_FILE to a file holding a funded relayer private key");
  const relayer = keySigner(readFileSync(keyFile, "utf8"));
  const player = ethers.Wallet.createRandom().connect(ethers.provider);
  const other = ethers.Wallet.createRandom();
  const chroma = await ethers.getContractAt("Chroma", rec.contracts.Chroma.address);
  const notes = await ethers.getContractAt("Notes", rec.contracts.Notes.address);
  const C = rec.contracts.Chroma.address, N = rec.contracts.Notes.address;
  const coder = ethers.AbiCoder.defaultAbiCoder();
  const sign = async (contract: string, name: string, action: string, types: string[], values: unknown[]) => {
    const nonce = BigInt(Date.now()); const deadline = BigInt(Math.floor(Date.now() / 1000) + 3600);
    const args = ethers.keccak256(coder.encode(types, values));
    const signature = await player.signTypedData({ name, version: "1", chainId: 11155111n, verifyingContract: contract }, TYPES, { player: player.address, action, args, nonce, deadline });
    return { nonce, deadline, signature };
  };
  // A node a block behind reports a fresh handle as not yet allowed; retry before calling it a failure.
  const read = async (handle: string, contract: string) => {
    if (handle === ethers.ZeroHash) return 0n;
    for (let i = 0; ; i++) {
      try { return await fhevm.userDecryptEuint(FhevmType.euint64, handle, contract, player as any); }
      catch (e: any) { if (i >= 10 || !/not authorized/.test(e.message)) throw e; await new Promise((r) => setTimeout(r, 3000)); }
    }
  };
  const timed = async (label: string, p: Promise<any>) => { const t = Date.now(); const r = await (await p).wait(); console.log(`${label}: status ${r.status} gas ${r.gasUsed} at ${paidGwei(r)} gwei ${Date.now() - t} ms ${r.hash}`); return r; };

  console.log(`player ${player.address}`);
  let e = await fhevm.encryptUint(FhevmType.euint64, 1000n, C, treasury.address);
  await timed("treasury pays 1000", chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](player.address, e.externalEuint, e.inputProof));

  e = await fhevm.encryptUint(FhevmType.euint64, 250n, C, relayer.address);
  let auth = await sign(C, "ELEMENTAL Chroma", await chroma.ACTION_TRANSFER(), ["address", "bytes32"], [other.address, e.externalEuint]);
  await timed("relayed transfer 250", chroma.connect(relayer).transferFor(player.address, other.address, e.externalEuint, e.inputProof, auth));

  const until = 2n ** 47n;
  auth = await sign(C, "ELEMENTAL Chroma", await chroma.ACTION_SET_OPERATOR(), ["address", "uint48"], [N, until]);
  await timed("relayed setOperator(Notes)", chroma.connect(relayer).setOperatorFor(player.address, N, until, auth));

  e = await fhevm.encryptUint(FhevmType.euint64, 400n, N, relayer.address);
  auth = await sign(N, "ELEMENTAL Notes", await notes.ACTION_BANK(), ["bytes32"], [e.externalEuint]);
  await timed("relayed bank 400", notes.connect(relayer).bank(player.address, e.externalEuint, e.inputProof, auth));

  const carried = await read(await chroma.confidentialBalanceOf(player.address), C);
  const banked = await read(await notes.bankedOf(player.address), N);
  console.log(`carried ${carried} (expect 350), banked ${banked} (expect 400)`);
  if (carried !== 350n || banked !== 400n) throw new Error("live smoke mismatch");
  console.log("LIVE SMOKE PASS");
  process.exit(0);
}
main().catch((e) => { console.error(e); process.exit(1); });
