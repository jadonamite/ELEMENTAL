/**
 * Writes src/world/atlas/hamlet-places.ts: the open world's hamlets (worked out in atlas/country.ts, which takes a
 * second or more) as a plain list, so the map and the place names never have to work them out. Run after changing the
 * roads, the country or the hamlets: `npx tsx scripts/hamlet-places.ts`. A test checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { hamlets } from '../src/world/atlas/country.js';

const rows = hamlets().map(h => `  { id: '${h.id}', name: '${h.name}', land: '${h.land}', x: ${Math.round(h.x)}, z: ${Math.round(h.z)} },`);
writeFileSync(new URL('../src/world/atlas/hamlet-places.ts', import.meta.url), `/** The open world's hamlets by name, written by scripts/hamlet-places.ts from atlas/country.ts; do not edit by hand. */
export interface HamletPlace { id: string; name: string; land: 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA'; x: number; z: number }

export const HAMLET_PLACES: readonly HamletPlace[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} hamlets written`);
