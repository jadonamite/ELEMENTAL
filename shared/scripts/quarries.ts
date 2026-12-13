/**
 * Writes src/world/atlas/quarry-plan.ts: TERRA's quarries (worked out in atlas/quarry-sites.ts, which works the hamlets
 * and farms out first and takes a few seconds) as a plain list. Run after the cliff houses, and after changing the
 * roads, the hamlets, the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/quarries.ts`. A test
 * checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planQuarries } from '../src/world/atlas/quarry-sites.js';

const rows = planQuarries().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/quarry-plan.ts', import.meta.url), `/** TERRA's quarries, written by scripts/quarries.ts from atlas/quarry-sites.ts; do not edit by hand. */
import type { Quarry } from './quarries.js';

export const QUARRY_PLAN: readonly Quarry[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} quarries written`);
