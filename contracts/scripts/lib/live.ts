// The one way scripts send transactions on a live network. Every live signer is a FeeWallet, which
// prices each transaction from the node's suggested tip and the latest base fee, and refuses to send
// above a fee ceiling. The sepolia network config holds no accounts, so Hardhat's own signer (which
// takes the median tip of a single block and paid ~1 gwei on Sepolia) cannot be used by mistake.
import { ethers } from "hardhat";
import { vars } from "hardhat/config";
import type { TransactionReceipt, TransactionRequest } from "ethers";

// Lowest tip we offer, so a node that suggests 0-2 wei does not leave us waiting.
const MIN_TIP = BigInt(process.env.MIN_TIP_WEI ?? "1000000"); // 0.001 gwei
// Highest maxFeePerGas we accept before refusing to send.
const MAX_FEE = BigInt(Math.round(Number(process.env.MAX_FEE_GWEI ?? "1") * 1e9));

export async function liveFees() {
  const provider = ethers.provider;
  const [tipHex, block] = await Promise.all([provider.send("eth_maxPriorityFeePerGas", []), provider.getBlock("latest")]);
  if (block?.baseFeePerGas == null) throw new Error("latest block has no base fee");
  const suggested = BigInt(tipHex);
  const maxPriorityFeePerGas = suggested > MIN_TIP ? suggested : MIN_TIP;
  const maxFeePerGas = 2n * block.baseFeePerGas + maxPriorityFeePerGas;
  if (maxFeePerGas > MAX_FEE) {
    throw new Error(`maxFeePerGas ${ethers.formatUnits(maxFeePerGas, "gwei")} gwei is above the ceiling ${ethers.formatUnits(MAX_FEE, "gwei")} gwei (set MAX_FEE_GWEI to raise it)`);
  }
  return { maxPriorityFeePerGas, maxFeePerGas };
}

export class FeeWallet extends ethers.Wallet {
  override async populateTransaction(tx: TransactionRequest) {
    if (tx.gasPrice == null && (tx.maxFeePerGas == null || tx.maxPriorityFeePerGas == null)) {
      tx = { ...tx, ...(await liveFees()) };
    }
    return super.populateTransaction(tx);
  }
}

// Account `index` of the MNEMONIC hardhat var (0 = deployer and treasury).
export function mnemonicSigner(index = 0) {
  const w = ethers.HDNodeWallet.fromPhrase(vars.get("MNEMONIC"), undefined, `m/44'/60'/0'/0/${index}`);
  return new FeeWallet(w.privateKey, ethers.provider);
}

// The game server's relayer pool: account 1' of the same phrase (the server's ZAMA_SERVER_MNEMONIC).
export function serverRelayerAddresses(count = Number(process.env.ZAMA_RELAYER_COUNT ?? 4)): string[] {
  return Array.from({ length: count }, (_, i) => ethers.HDNodeWallet.fromPhrase(vars.get("MNEMONIC"), undefined, `m/44'/60'/1'/0/${i}`).address);
}

export function keySigner(privateKey: string) {
  return new FeeWallet(privateKey.trim(), ethers.provider);
}

// The fee a mined transaction actually paid, in gwei, for logs.
export function paidGwei(r: TransactionReceipt) {
  return ethers.formatUnits(r.gasPrice, "gwei");
}
