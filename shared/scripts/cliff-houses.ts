/**
 * Writes src/world/atlas/cliff-house-plan.ts: TERRA's cliff houses (worked out in atlas/cliff-house-sites.ts, which works
 * the hamlets and farms out first and takes a few seconds) as a plain list. Run after changing the roads, the hamlets,
 * the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/cliff-houses.ts`. A test checks the list
 * still matches.
 */
import { writeFileSync } from 'node:fs';
import { planCliffHouses } from '../src/world/atlas/cliff-house-sites.js';

const rows = planCliffHouses().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, fronts: ${t.fronts}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/cliff-house-plan.ts', import.meta.url), `/** TERRA's cliff houses, written by scripts/cliff-houses.ts from atlas/cliff-house-sites.ts; do not edit by hand. */
import type { CliffHouses } from './cliff-houses.js';

export const CLIFF_HOUSE_PLAN: readonly CliffHouses[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} cliff houses written`);
