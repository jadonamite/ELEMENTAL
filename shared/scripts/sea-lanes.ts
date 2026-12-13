/**
 * Writes src/world/atlas/sea-lane-plan.ts: the ships' lanes round the seas (worked out in atlas/sea-lanes.ts on a
 * grid of the whole sea, which takes a few seconds). Run after changing the coasts, the isles or the roads' bridges:
 * `npx tsx scripts/sea-lanes.ts`. A test checks every lane still keeps to deep water clear of the bridges.
 */
import { writeFileSync } from 'node:fs';
import { planLanes } from '../src/world/atlas/sea-lanes.js';

const lanes = planLanes();
const rows = lanes.map(l => `  { id: '${l.id}', name: '${l.name}', length: ${l.length}, ships: ${l.ships}, kind: '${l.kind}', turn: ${l.turn}, points: [${l.points.map(([x, z]) => `[${x}, ${z}]`).join(', ')}] },`);
writeFileSync(new URL('../src/world/atlas/sea-lane-plan.ts', import.meta.url), `/** The ships' lanes round the seas, written by scripts/sea-lanes.ts from atlas/sea-lanes.ts; do not edit by hand. */
import type { SeaLane } from './sea-traffic.js';

export const SEA_LANE_PLAN: readonly SeaLane[] = [
${rows.join('\n')}
];
`);
console.log(lanes.map(l => `${l.id} ${l.name}: ${l.points.length} points, ${l.length} m, ${l.ships} ships`).join('\n'));
