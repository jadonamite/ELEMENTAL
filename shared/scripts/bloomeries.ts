/**
 * Writes src/world/atlas/bloomery-plan.ts: IGNIS's bloomeries (worked out in atlas/bloomery-sites.ts, which works
 * the hamlets and farms out first and takes a few seconds) as a plain list. Run after changing the roads, the hamlets,
 * the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/bloomeries.ts`. A test checks the list
 * still matches.
 */
import { writeFileSync } from 'node:fs';
import { planBloomeries } from '../src/world/atlas/bloomery-sites.js';

const rows = planBloomeries().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/bloomery-plan.ts', import.meta.url), `/** IGNIS's bloomeries, written by scripts/bloomeries.ts from atlas/bloomery-sites.ts; do not edit by hand. */
import type { Bloomery } from './bloomeries.js';

export const BLOOMERY_PLAN: readonly Bloomery[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} bloomeries written`);
