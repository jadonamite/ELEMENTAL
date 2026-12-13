import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { ReedGround } from '../../../shared/src/world/atlas/reeds.js';
import { seeded, type WorldBuilder } from './builder.js';

/** The standing beds round the back, the stooks, the rack, the weaving frame and the punt, in the ground's frame. */
const BEDS = [[-8, -7], [-3, -10], [3, -10], [8, -7], [-10, -1], [10, -1]] as const,
  STOOKS = [[-4, -3.5], [-1.5, -4.5], [1.2, -3.8], [3.8, -4.4], [-2.6, -1.4], [2.4, -1.2]] as const,
  RACK = { u: -6, v: 3 }, FRAME = { u: 5.5, v: 3 }, PUNT = { u: 0, v: 8.5 };

/**
 * One of AQUES's reed cutters' grounds (shared/src/world/atlas/reeds.ts): standing reed beds round its back and sides,
 * the cut reed stood in stooks to dry in the middle, bundles tied with blue cord laid on a rack, a frame with a reed mat
 * half woven on it, a flat-bottomed punt pulled up on a wet patch at the front with its pole beside it, and the
 * cutters: one in the beds, one at the frame and a carrier at the rack. In the ground's frame the front looks along +z.
 */
export function buildReeds(b: WorldBuilder, t: ReedGround): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const frame = (): void => { b.at(t.x, t.z, t.yaw, 0); };
  frame();

  // --- The standing beds: clumps of tall green reed, their heads gone pale, leaning a little with the wind. ---
  for (const [bu, bv] of BEDS) {
    const lean = (rand() - 0.5) * 0.2;
    for (let k = 0; k < 22; k++) {
      const u = bu + (rand() - 0.5) * 2.6, v = bv + (rand() - 0.5) * 2.2, h = 1.6 + rand() * 0.9, y = ground(u, v);
      b.box('moss', u, y + h / 2, v, 0.05, h, 0.05, { x: lean + (rand() - 0.5) * 0.12, z: (rand() - 0.5) * 0.12 });
      b.box('raw_timber', u, y + h + 0.12, v, 0.07, 0.26, 0.07, { x: lean });
    }
    b.box('moss', bu, ground(bu, bv) + 0.02, bv, 2.8, 0.04, 2.4, { y: rand() });
  }

  // --- The stooks: cut reed stood on end in cones, tied near the top. ---
  for (const [u, v] of STOOKS) {
    const y = ground(u, v), h = 1.7 + rand() * 0.4;
    b.cylinder('raw_timber', u, y + h / 2, v, 0.08, 0.55, h, 10);
    b.cylinder('indigo_cloth', u, y + h * 0.78, v, 0.17, 0.19, 0.08, 8);
    b.solid(u, y + h / 2, v, 0.9, h, 0.9);
  }

  // --- The rack: two trestles and a pole with bundles laid along it, a heap of bundles under it. ---
  b.at(...world(RACK.u, RACK.v), t.yaw, ground(RACK.u, RACK.v));
  for (const du of [-1.4, 1.4]) {
    b.box('raw_timber', du, 0.55, -0.3, 0.07, 1.2, 0.07, { x: 0.3 });
    b.box('raw_timber', du, 0.55, 0.3, 0.07, 1.2, 0.07, { x: -0.3 });
  }
  b.box('raw_timber', 0, 1.05, 0, 3.2, 0.08, 0.08);
  for (let k = 0; k < 6; k++) {
    const u = -1.2 + k * 0.48;
    b.cylinder('raw_timber', u, 0.82, 0.12, 0.13, 0.13, 1.6, 8);
    b.cylinder('indigo_cloth', u, 0.82, 0.12, 0.14, 0.14, 0.06, 8);
  }
  for (let k = 0; k < 4; k++) b.box('raw_timber', -0.6 + k * 0.4, 0.13, -0.6, 0.26, 0.26, 1.5, { y: (rand() - 0.5) * 0.3 });
  b.solid(0, 0.6, 0, 3.2, 1.2, 1.4);

  // --- The weaving frame: two posts and two bars, a mat half made on it, a bundle waiting. ---
  b.at(...world(FRAME.u, FRAME.v), t.yaw, ground(FRAME.u, FRAME.v));
  for (const du of [-1.2, 1.2]) b.box('raw_timber', du, 0.95, 0, 0.1, 1.9, 0.1);
  for (const y of [0.3, 1.8]) b.box('raw_timber', 0, y, 0, 2.6, 0.08, 0.08);
  b.box('raw_timber', 0, 1.3, 0.02, 2.3, 1.0, 0.04);
  for (let k = 0; k < 8; k++) b.box('indigo_cloth', -1.05 + k * 0.3, 1.05, 0.05, 0.015, 1.5, 0.015);
  b.cylinder('raw_timber', 1.7, 0.15, 0.6, 0.15, 0.15, 1.5, 8);
  b.solid(0, 0.95, 0, 2.6, 1.9, 0.3);

  // --- The wet patch at the front and the punt pulled up on it, its pole laid beside it. ---
  const py = ground(PUNT.u, PUNT.v);
  b.at(...world(PUNT.u, PUNT.v), t.yaw + Math.PI / 2, py);
  b.box('wet', 0, 0.02, 0, 7, 0.03, 3.4, { y: 0.1 });
  b.box('raw_timber', 0, 0.12, 0, 4.6, 0.12, 1.1);
  for (const side of [-1, 1]) b.box('raw_timber', 0, 0.3, side * 0.52, 4.6, 0.3, 0.07);
  for (const end of [-1, 1]) b.box('raw_timber', end * 2.4, 0.32, 0, 0.3, 0.26, 1.1, { z: end * 0.5 });
  b.box('raw_timber', 0.4, 0.28, 0, 0.3, 0.06, 1.0);
  b.box('raw_timber', 0.2, 0.06, 1.3, 4.8, 0.05, 0.05);
  b.solid(0, 0.25, 0, 4.8, 0.5, 1.2);

  // --- The cutter in the beds, the weaver at the frame, the carrier at the rack. ---
  frame();
  b.post('crew', -3, -7.6, 0, ground(-3, -7.6));
  b.post('crew', FRAME.u, FRAME.v + 1, Math.PI, ground(FRAME.u, FRAME.v + 1));
  b.post('porter', RACK.u + 0.5, RACK.v + 1.3, Math.PI, ground(RACK.u + 0.5, RACK.v + 1.3));
}
