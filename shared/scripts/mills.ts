/**
 * Writes src/world/atlas/mill-plan.ts: AURA's mills (worked out in atlas/mill-sites.ts, which works the hamlets
 * and farms out first and takes a few seconds) as a plain list. Run after the gale towers, and after changing the
 * roads, the hamlets, the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/mills.ts`. A test
 * checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planMills } from '../src/world/atlas/mill-sites.js';

const rows = planMills().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/mill-plan.ts', import.meta.url), `/** AURA's mills, written by scripts/mills.ts from atlas/mill-sites.ts; do not edit by hand. */
import type { Mill } from './mills.js';

export const MILL_PLAN: readonly Mill[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} mills written`);
