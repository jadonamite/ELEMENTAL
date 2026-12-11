// The item catalogue in deployments/items.json: each item's base price and whether the gate taxes it.
// The same file defines the items on chain, so carried and taxable values agree on and off chain.
import { readFileSync } from 'node:fs';
import path from 'node:path';

export interface CatalogueEntry { basePrice: number; taxable: boolean }

const FILE = path.resolve(import.meta.dirname, '../../../deployments/items.json');
let cached: Map<string, CatalogueEntry> | null = null;

export function catalogue(): Map<string, CatalogueEntry> {
  if (cached) return cached;
  const raw = JSON.parse(readFileSync(FILE, 'utf8')) as { items: Array<{ key: string; basePrice: number; taxable: boolean }> };
  cached = new Map(raw.items.map((i) => [i.key, { basePrice: Number(i.basePrice), taxable: i.taxable === true }]));
  return cached;
}

/** Carried value as Carried.sol counts it: coin, plus items at base price; taxable is the taxed items only. */
export function valueOf(coin: number, satchel: Record<string, number>): { value: number; taxable: number } {
  let value = Math.max(0, coin);
  let taxable = 0;
  for (const [key, count] of Object.entries(satchel)) {
    const entry = catalogue().get(key);
    if (!entry || count <= 0) continue;
    value += entry.basePrice * count;
    if (entry.taxable) taxable += entry.basePrice * count;
  }
  return { value, taxable };
}
