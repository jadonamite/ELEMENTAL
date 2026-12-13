/**
 * Writes src/world/atlas/landing-plan.ts: the fishing landings below the hamlets near the sea (worked out in
 * atlas/shore-landings.ts, which works the hamlets out first and takes a few seconds) as a plain list. Run after
 * changing the roads, the coast, the hamlets or their fields: `npx tsx scripts/shore-landings.ts`. A test checks the
 * list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planLandings } from '../src/world/atlas/shore-landings.js';

const rows = planLandings().map(l => `  { id: '${l.id}', hamlet: '${l.hamlet}', land: '${l.land}', x: ${l.x}, z: ${l.z}, y: ${l.y}, yaw: ${l.yaw}, jetty: ${l.jetty}, seed: ${l.seed} },`);
writeFileSync(new URL('../src/world/atlas/landing-plan.ts', import.meta.url), `/** The open world's fishing landings, written by scripts/shore-landings.ts from atlas/shore-landings.ts; do not edit by hand. */
import type { ShoreLanding } from './landings.js';

export const LANDING_PLAN: readonly ShoreLanding[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} landings written`);
