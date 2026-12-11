import { ethers, fhevm } from "hardhat";
import { FhevmType } from "@fhevm/hardhat-plugin";

export const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));
export const SOURCE = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.carried-source"));
export const FOREVER = 2n ** 47n;

/** Carried, Chroma and Items wired as deploy.ts wires them, with the genesis supply at the treasury. */
export async function holdingsWorld(admin: any, treasury: any, supply = 1_000_000n) {
  const carried = await (await ethers.getContractFactory("Carried")).deploy(admin.address);
  const K = await carried.getAddress();
  const chroma = await (await ethers.getContractFactory("Chroma")).deploy(admin.address, K);
  const items = await (await ethers.getContractFactory("Items")).deploy(admin.address, K);
  const C = await chroma.getAddress();
  const I = await items.getAddress();
  for (const s of [C, I]) await (await carried.grantRole(SOURCE, s)).wait();
  await (await carried.setUntracked(treasury.address, true)).wait();
  await (await chroma.mintGenesis(treasury.address, supply)).wait();

  const coin = async (who: any) => {
    const h = await chroma.confidentialBalanceOf(who.address);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, C, who);
  };
  const held = async (who: any, id: bigint) => {
    const h = await items.confidentialBalanceOf(who.address, id);
    return h === ethers.ZeroHash ? 0n : fhevm.userDecryptEuint(FhevmType.euint64, h, I, who);
  };
  /** Treasury pays `amount` coin to `to`. */
  const pay = async (to: string, amount: bigint) => {
    const e = await fhevm.encryptUint(FhevmType.euint64, amount, C, treasury.address);
    await (await chroma.connect(treasury)["confidentialTransfer(address,bytes32,bytes)"](to, e.externalEuint, e.inputProof)).wait();
  };
  return { carried, chroma, items, K, C, I, coin, held, pay };
}

/** Opens a publicly decryptable handle and returns its clear value and proof. */
export async function opened(handle: string) {
  const r: any = await fhevm.publicDecrypt([handle]);
  const value = r.clearValues[handle];
  return { value, proof: r.decryptionProof as string };
}
