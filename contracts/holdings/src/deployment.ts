// Contract addresses and the item catalogue, parsed from deployments/<network>.json and
// deployments/items.json. The caller loads the JSON; this package never reads files.
import { getAddress, keccak256, toBytes, type Address } from "viem";

export interface Deployment {
  chainId: number;
  chroma: Address;
  items: Address;
  notes: Address;
  carried: Address;
  /** Feature contracts, present once deployed. */
  drawing?: Address;
  loot?: Address;
  market?: Address;
  roads?: Address;
  gate?: Address;
  rumours?: Address;
  maps?: Address;
}

const FEATURES = { drawing: "Drawing", loot: "Loot", market: "Market", roads: "Roads", gate: "Gate", rumours: "Rumours", maps: "Maps" } as const;

export function parseDeployment(record: any): Deployment {
  const c = record?.contracts ?? {};
  const need = (name: string): Address => {
    const a = c[name]?.address;
    if (typeof a !== "string") throw new Error(`deployment record has no ${name} address`);
    return getAddress(a);
  };
  if (typeof record?.chainId !== "number") throw new Error("deployment record has no chainId");
  const optional = (name: string): Address | undefined => (typeof c[name]?.address === "string" ? getAddress(c[name].address) : undefined);
  const d: Deployment = { chainId: record.chainId, chroma: need("Chroma"), items: need("Items"), notes: need("Notes"), carried: need("Carried") };
  for (const [key, name] of Object.entries(FEATURES) as [keyof typeof FEATURES, string][]) {
    const a = optional(name);
    if (a) d[key] = a;
  }
  return d;
}

/** The on-chain id of an item: uint256(keccak256(key)), where key is the game's item id string. */
export function itemId(key: string): bigint {
  return BigInt(keccak256(toBytes(key)));
}

export interface CatalogueItem {
  key: string;
  id: bigint;
  name: string;
  basePrice: bigint;
  taxable: boolean;
}

export function parseCatalogue(file: any): Map<string, CatalogueItem> {
  const out = new Map<string, CatalogueItem>();
  for (const r of file?.items ?? []) {
    const item: CatalogueItem = { key: String(r.key), id: BigInt(r.id), name: String(r.name), basePrice: BigInt(r.basePrice), taxable: r.taxable === true };
    if (item.id !== itemId(item.key)) throw new Error(`catalogue: id of ${item.key} is not keccak256 of its key`);
    out.set(item.key, item);
  }
  return out;
}
