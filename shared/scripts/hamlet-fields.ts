/**
 * Writes src/world/atlas/field-plan.ts: the farmed fields round the open world's hamlets (worked out in
 * atlas/hamlet-fields.ts, which works the hamlets out first and takes a few seconds) as a plain list, so the ground,
 * the map and the country read them at once. Run after changing the roads, the country, the hamlets or the fields:
 * `npx tsx scripts/hamlet-fields.ts`. A test checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planFields } from '../src/world/atlas/hamlet-fields.js';

const rows = planFields().map(f => `  { id: '${f.id}', hamlet: '${f.hamlet}', land: '${f.land}', crop: '${f.crop}', x: ${f.x}, z: ${f.z}, yaw: ${f.yaw}, w: ${f.w}, d: ${f.d}, seed: ${f.seed} },`);
writeFileSync(new URL('../src/world/atlas/field-plan.ts', import.meta.url), `/** The open world's farmed fields, written by scripts/hamlet-fields.ts from atlas/hamlet-fields.ts; do not edit by hand. */
import type { HamletField } from './fields.js';

export const FIELD_PLAN: readonly HamletField[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} fields written`);
