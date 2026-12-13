/**
 * Writes src/world/atlas/herb-garden-plan.ts: AQUES's herb gardens (worked out in atlas/herb-garden-sites.ts, which works
 * the hamlets and farms out first and takes a few seconds) as a plain list. Run after changing the roads, the hamlets,
 * the farms, their fields, landings, wayside stops or ruins: `npx tsx scripts/herb-gardens.ts`. A test checks the list
 * still matches.
 */
import { writeFileSync } from 'node:fs';
import { planHerbGardens } from '../src/world/atlas/herb-garden-sites.js';

const rows = planHerbGardens().map(t => `  { id: '${t.id}', name: '${t.name}', x: ${t.x}, y: ${t.y}, z: ${t.z}, yaw: ${t.yaw}, seed: ${t.seed} },`);
writeFileSync(new URL('../src/world/atlas/herb-garden-plan.ts', import.meta.url), `/** AQUES's herb gardens, written by scripts/herb-gardens.ts from atlas/herb-garden-sites.ts; do not edit by hand. */
import type { HerbGarden } from './herb-gardens.js';

export const HERB_GARDEN_PLAN: readonly HerbGarden[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} herb gardens written`);
