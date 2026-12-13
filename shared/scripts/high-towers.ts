/**
 * Writes src/world/atlas/wind-tower-plan.ts: AURA's high wind towers (worked out in atlas/high-towers.ts, which works
 * the hamlets and farms out first and takes a few seconds) as a plain list. Run after changing the roads, the hamlets,
 * the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/high-towers.ts`. A test checks the list
 * still matches.
 */
import { writeFileSync } from 'node:fs';
import { planWindTowers } from '../src/world/atlas/high-towers.js';

const rows = planWindTowers().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/wind-tower-plan.ts', import.meta.url), `/** AURA's high wind towers, written by scripts/high-towers.ts from atlas/high-towers.ts; do not edit by hand. */
import type { WindTower } from './wind-towers.js';

export const WIND_TOWER_PLAN: readonly WindTower[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} wind towers written`);
