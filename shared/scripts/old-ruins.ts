/**
 * Writes src/world/atlas/ruin-plan.ts: the ruins from before the Edict (worked out in atlas/old-ruins.ts, which works
 * the hamlets out first and takes a few seconds) as a plain list. Run after changing the roads, the hamlets, their
 * fields, landings or the wayside stops: `npx tsx scripts/old-ruins.ts`. A test checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planRuins } from '../src/world/atlas/old-ruins.js';

const rows = planRuins().map(r => `  { id: '${r.id}', name: '${r.name}', land: '${r.land}', x: ${r.x}, y: ${r.y}, z: ${r.z}, yaw: ${r.yaw}, seed: ${r.seed} },`);
writeFileSync(new URL('../src/world/atlas/ruin-plan.ts', import.meta.url), `/** The ruins from before the Edict, written by scripts/old-ruins.ts from atlas/old-ruins.ts; do not edit by hand. */
import type { OldRuin } from './ruins.js';

export const RUIN_PLAN: readonly OldRuin[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} ruins written`);
