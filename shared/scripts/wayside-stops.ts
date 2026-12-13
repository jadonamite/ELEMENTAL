/**
 * Writes src/world/atlas/wayside-plan.ts: the stops along the open roads (worked out in atlas/wayside-stops.ts, which
 * works the hamlets out first and takes a few seconds) as a plain list. Run after changing the roads, the hamlets,
 * their fields or landings: `npx tsx scripts/wayside-stops.ts`. A test checks the list still matches.
 */
import { writeFileSync } from 'node:fs';
import { planWayside } from '../src/world/atlas/wayside-stops.js';

const rows = planWayside().map(w => `  { id: '${w.id}', kind: '${w.kind}', x: ${w.x}, y: ${w.y}, z: ${w.z}, yaw: ${w.yaw}, land: '${w.land}', seed: ${w.seed}${w.name ? `, name: '${w.name}'` : ''} },`);
writeFileSync(new URL('../src/world/atlas/wayside-plan.ts', import.meta.url), `/** The open world's wayside stops, written by scripts/wayside-stops.ts from atlas/wayside-stops.ts; do not edit by hand. */
import type { WaysideStop } from './wayside.js';

export const WAYSIDE_PLAN: readonly WaysideStop[] = [
${rows.join('\n')}
];
`);
console.log(`${rows.length} stops written`);
