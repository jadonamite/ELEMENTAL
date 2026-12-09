// Deploys Carried, Chroma, Items and Notes, wires them together, mints the genesis supply to the treasury,
// defines the item kinds in ../deployments/items.json, and records everything in ../deployments/<network>.json.
import { existsSync } from "node:fs";
import { mnemonicSigner } from "./lib/live";
import { defineCatalogue, loadCatalogue } from "./lib/items";
import { DEPLOYMENTS, deployInto, openRecord, step } from "./lib/record";

const GENESIS_SUPPLY = BigInt(process.env.GENESIS_SUPPLY ?? "100000000");

async function main() {
  const deployer = mnemonicSigner(0);
  const treasury = process.env.TREASURY ?? deployer.address;
  const { record, save } = openRecord();
  const deploy = (name: string, args: unknown[]) => deployInto(record, name, args, deployer);

  const carried = await deploy("Carried", [deployer.address]);
  const K = await carried.getAddress();
  const chroma = await deploy("Chroma", [deployer.address, K]);
  const items = await deploy("Items", [deployer.address, K]);
  const notes = await deploy("Notes", [deployer.address, await chroma.getAddress(), K]);
  const SOURCE = await carried.SOURCE();
  for (const c of [chroma, items, notes]) await step(`carried source ${await c.getAddress()}`, carried.grantRole(SOURCE, await c.getAddress()));
  for (const u of [await notes.getAddress(), treasury]) await step(`untracked ${u}`, carried.setUntracked(u, true));
  await step("genesis", chroma.mintGenesis(treasury, GENESIS_SUPPLY));
  if (existsSync(`${DEPLOYMENTS}/items.json`)) await defineCatalogue(await items.getAddress(), deployer, loadCatalogue(`${DEPLOYMENTS}/items.json`));
  record.treasury = treasury;
  record.genesisSupply = GENESIS_SUPPLY.toString();
  save();
}
main().catch((e) => { console.error(e); process.exit(1); });
