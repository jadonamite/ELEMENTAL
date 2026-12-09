// The item catalogue in deployments/items.json. Each item's id is uint256(keccak256(key)), where key is
// the game's item id string, so the server and client derive ids from names with no table to sync.
import { ethers } from "hardhat";
import { readFileSync } from "node:fs";
import type { Signer } from "ethers";

export interface CatalogueItem { key: string; id: bigint; name: string; basePrice: bigint; taxable: boolean }

export const itemId = (key: string) => BigInt(ethers.keccak256(ethers.toUtf8Bytes(key)));

export function loadCatalogue(file = "../deployments/items.json"): CatalogueItem[] {
  const raw: any[] = JSON.parse(readFileSync(file, "utf8")).items;
  const seen = new Set<string>();
  return raw.map((r) => {
    const item = { key: String(r.key), id: BigInt(r.id), name: String(r.name), basePrice: BigInt(r.basePrice), taxable: r.taxable === true };
    if (item.id !== itemId(item.key)) throw new Error(`items.json: id of ${item.key} is not keccak256 of its key`);
    if (seen.has(item.key)) throw new Error(`items.json: ${item.key} listed twice`);
    if (item.basePrice <= 0n || item.basePrice >= 2n ** 64n) throw new Error(`items.json: basePrice of ${item.key} out of range`);
    if (typeof r.taxable !== "boolean") throw new Error(`items.json: taxable of ${item.key} must be true or false`);
    seen.add(item.key);
    return item;
  });
}

// Defines every catalogue item not yet on chain. An item already defined must match exactly, because
// price and taxable flag can never change once set.
export async function defineCatalogue(itemsAddress: string, admin: Signer, catalogue: CatalogueItem[]) {
  const items = await ethers.getContractAt("Items", itemsAddress, admin);
  for (const it of catalogue) {
    const info = await items.itemInfo(it.id);
    if (info.defined) {
      if (info.basePrice !== it.basePrice || info.taxable !== it.taxable) {
        throw new Error(`${it.key} is on chain at ${info.basePrice} taxable=${info.taxable}, items.json says ${it.basePrice} taxable=${it.taxable}`);
      }
      console.log(`item ${it.key} already defined`);
      continue;
    }
    const r = (await (await items.defineItem(it.id, it.basePrice, it.taxable)).wait())!;
    console.log(`item ${it.key} defined at ${it.basePrice}${it.taxable ? " taxable" : ""}, gas ${r.gasUsed} at ${ethers.formatUnits(r.gasPrice, "gwei")} gwei`);
  }
}
