// Empties the Gate's strongbox (duty and fines) into the treasury. The Gate refuses until enough
// passages have paid in since the last sweep, so the treasury only ever reads a total over many
// travellers, never one traveller's duty or fine. Run by the admin key, by hand, now and then.
import { ethers } from "hardhat";
import { mnemonicSigner } from "./lib/live";
import { openRecord, step } from "./lib/record";

async function main() {
  const admin = mnemonicSigner(0);
  const { record } = openRecord();
  const address = record.contracts.Gate?.address;
  if (!address) throw new Error("no Gate in the deployment record");
  const gate = await ethers.getContractAt("Gate", address, admin);
  const [passages, needed] = [await gate.passagesSinceSweep(), await gate.minSweepPassages()];
  if (passages < needed) {
    console.log(`Only ${passages} of ${needed} passages since the last sweep; nothing to do yet.`);
    return;
  }
  await step(`sweep the Gate strongbox (${passages} passages) to the treasury`, gate.sweep());
}
main().catch((e) => { console.error(e); process.exit(1); });
