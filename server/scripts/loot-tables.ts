// Writes deployments/loot-tables.json from the game's drop rules, with each item's on-chain id. The
// feature deploy defines these tables on the Loot contract; rerun after changing drop odds.
import { readFileSync, writeFileSync } from 'node:fs';
import { chainLootTables } from '@elements/shared';
import { itemId, parseCatalogue } from '@elemental/holdings';
import { armour } from '../src/net/balance.js';

const root = new URL('../../deployments/', import.meta.url);
const catalogue = parseCatalogue(JSON.parse(readFileSync(new URL('items.json', root), 'utf8')));
const tables = chainLootTables(armour).map((t) => ({
  ...t,
  groups: t.groups.map((g) => g.map((o) => {
    if (!catalogue.has(o.item)) throw new Error(`${t.key} drops ${o.item}, which is not in items.json`);
    return { ...o, id: itemId(o.item).toString() };
  })),
}));
writeFileSync(new URL('loot-tables.json', root), JSON.stringify({ rollRange: 1024, tables }, null, 2) + '\n');
console.log(`${tables.length} tables written`);
