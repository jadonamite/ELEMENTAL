// Retires a feature contract: takes back every power it was given over the core contracts, moves it
// from the record's contracts to its retired list, and leaves it on chain powerless.
// RETIRE=<ContractName> hardhat run scripts/retire.ts --network sepolia
import { ethers } from "hardhat";
import { mnemonicSigner } from "./lib/live";
import { openRecord, step } from "./lib/record";

const GAME = ethers.keccak256(ethers.toUtf8Bytes("elemental.role.game"));

async function main() {
  const name = process.env.RETIRE;
  if (!name) throw new Error("set RETIRE to the contract name");
  const admin = mnemonicSigner(0);
  const { record, save } = openRecord();
  const entry = record.contracts[name];
  if (!entry) throw new Error(`${name} is not in the record`);
  const old = entry.address;
  for (const core of ["Chroma", "Items", "Notes", "Carried"]) {
    const c = await ethers.getContractAt(core === "Carried" ? "Carried" : core, record.contracts[core].address, admin);
    if (await c.hasRole(GAME, old)) await step(`${core} game role taken from ${name}`, c.revokeRole(GAME, old));
  }
  const chroma = await ethers.getContractAt("Chroma", record.contracts.Chroma.address, admin);
  if (await chroma.isOperator(admin.address, old)) await step(`treasury stops ${name} paying`, chroma.setOperator(old, 0));
  record.retired = [...(record.retired ?? []), { name, ...entry, retiredAt: new Date().toISOString() }];
  delete record.contracts[name];
  save();
}
main().catch((e) => { console.error(e); process.exit(1); });
