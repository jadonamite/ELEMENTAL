// Sends one zero-value transaction from the deployer to itself and prints the fees it was offered and
// the price it paid. Run it before a deploy to confirm the fee policy in lib/live.ts on this network.
import { ethers } from "hardhat";
import { liveFees, mnemonicSigner, paidGwei } from "./lib/live";

async function main() {
  const signer = mnemonicSigner(0);
  const fees = await liveFees();
  console.log(`offer: tip ${ethers.formatUnits(fees.maxPriorityFeePerGas, "gwei")} gwei, max ${ethers.formatUnits(fees.maxFeePerGas, "gwei")} gwei`);
  const r = (await (await signer.sendTransaction({ to: signer.address, value: 0 })).wait())!;
  console.log(`tx ${r.hash} status ${r.status} gas ${r.gasUsed} paid ${paidGwei(r)} gwei, cost ${ethers.formatEther(r.gasUsed * r.gasPrice)} ETH`);
  console.log(`balance ${ethers.formatEther(await ethers.provider.getBalance(signer.address))} ETH`);
}
main().catch((e) => { console.error(e); process.exit(1); });
