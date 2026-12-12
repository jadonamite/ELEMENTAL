// Writes deployments/rumour-tables.json from the world director's rumour table. The feature deploy defines
// it on the Rumours contract; the server seals every rumour from it (by its key's keccak).
import { writeFileSync } from 'node:fs';
import { RUMOUR_KINDS, RUMOUR_ROLL, RUMOUR_TARGETS, RUMOURS } from '@elements/shared';

const root = new URL('../../deployments/', import.meta.url);
const range = ({ code, from, to }: { code: number; from: number; to: number }) => ({ code, from, to });
const tables = [{
  key: RUMOURS.table,
  price: RUMOURS.price,
  minDelay: RUMOURS.minDelaySeconds,
  window: RUMOURS.windowSeconds,
  kinds: RUMOUR_KINDS.map(range),
  targets: RUMOUR_TARGETS.map(range),
}];
writeFileSync(new URL('rumour-tables.json', root), JSON.stringify({ rollRange: RUMOUR_ROLL, tables }, null, 2) + '\n');
console.log(`${tables.length} rumour table written`);
