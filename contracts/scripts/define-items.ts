// Defines the item catalogue (deployments/items.json) on the Items contract recorded in
// deployments/<network>.json, without redeploying. Safe to rerun: defined items are checked, not redefined.
import { network } from "hardhat";
import { readFileSync } from "node:fs";
import { mnemonicSigner } from "./lib/live";
import { defineCatalogue, loadCatalogue } from "./lib/items";

async function main() {
  const rec = JSON.parse(readFileSync(`../deployments/${network.name}.json`, "utf8"));
  await defineCatalogue(rec.contracts.Items.address, mnemonicSigner(0), loadCatalogue());
}
main().catch((e) => { console.error(e); process.exit(1); });
