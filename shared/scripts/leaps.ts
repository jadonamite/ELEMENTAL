/**
 * Writes src/world/atlas/leap-plan.ts: AURA's glider leaps (worked out in atlas/leap-sites.ts, which works the hamlets
 * and farms out first and takes a few seconds) as a plain list. Run after the gale towers and the mills, and after changing the
 * roads, the hamlets, the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/leaps.ts`. A test
 * checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planLeaps } from '../src/world/atlas/leap-sites.js';

const rows = planLeaps().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/leap-plan.ts', import.meta.url), `/** AURA's glider leaps, written by scripts/leaps.ts from atlas/leap-sites.ts; do not edit by hand. */
import type { Leap } from './leaps.js';

export const LEAP_PLAN: readonly Leap[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} leaps written`);
