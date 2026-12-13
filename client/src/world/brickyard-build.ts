import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Brickyard } from '../../../shared/src/world/atlas/brickyards.js';
import { seeded, type WorldBuilder } from './builder.js';
import { parkedCart } from './street.js';

/** The kiln at the back, the clay pit to one side, the drying rows, the moulding table and the hacks, in the yard's frame. */
const KILN = { v: -8.5, r: 2.4, h: 3.4 }, PIT = { u: -8, v: -2, w: 3.6, d: 2.8 }, ROWS = { vs: [-0.5, 1.5, 3.5, 5.5], u0: -3.5, u1: 9 },
  TABLE = { u: 6.8, v: -4 }, HACKS = [[-6.5, 6.5], [-3.6, 9]] as const;

/**
 * One of TERRA's brickyards (shared/src/world/atlas/brickyards.ts): a round kiln of fired brick at the back with its
 * fire mouth glowing, firewood stacked beside it and smoke from its crown; a clay pit dug into the earth, wet in the
 * bottom, with a puddling trough beside it; a moulding table under an ochre awning with a mould and a lump of clay on
 * it; long rows of mud bricks set out on the ground to dry; the fired bricks stacked in hacks by the mouth for the
 * wagons, a hand cart; the moulder, the digger and a carrier. In the yard's frame the mouth looks along +z.
 */
export function buildBrickyard(b: WorldBuilder, t: Brickyard): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const frame = (): void => { b.at(t.x, t.z, t.yaw, 0); };
  frame();

  // --- The kiln: a round body of fired brick on a footing, a tapering crown, banded with iron, its mouth to the yard. ---
  const ky = Math.min(ground(-KILN.r, KILN.v), ground(KILN.r, KILN.v), ground(0, KILN.v - KILN.r), ground(0, KILN.v + KILN.r)) - 0.2;
  b.cylinder('ochre_stone', 0, ky + 0.35, KILN.v, KILN.r + 0.25, KILN.r + 0.35, 0.7, 16);
  b.cylinder('terracotta', 0, ky + 0.7 + KILN.h / 2, KILN.v, KILN.r, KILN.r + 0.1, KILN.h, 16);
  b.cylinder('terracotta', 0, ky + 0.7 + KILN.h + 0.8, KILN.v, 1.0, KILN.r, 1.6, 16);
  b.cylinder('terracotta', 0, ky + 0.7 + KILN.h + 1.75, KILN.v, 0.95, 1.0, 0.3, 14, true);
  for (const hgt of [1.4, 2.9]) b.cylinder('blackened_rusted_iron', 0, ky + 0.7 + hgt, KILN.v, KILN.r + 0.04, KILN.r + 0.06, 0.12, 16, true);
  b.solid(0, ky + 2.5, KILN.v, KILN.r * 1.8, 5, KILN.r * 1.8);
  b.chimneys.push(b.world(0, ky + 0.7 + KILN.h + 2, KILN.v));
  // The fire mouth: an arched opening at the foot, the fire glowing in it.
  const mv = KILN.v + KILN.r + 0.05, my = ky + 0.7;
  b.box('ochre_stone', 0, my + 0.6, mv + 0.15, 1.6, 1.4, 0.35);
  b.box('forge', 0, my + 0.45, mv + 0.34, 0.8, 0.8, 0.04);
  b.box('ochre_stone', 0, my + 1.25, mv + 0.36, 1.0, 0.18, 0.08);
  b.fire(0, my + 0.15, mv + 0.15, 0.7);
  b.light(0, my + 0.9, mv + 1.2, 0xff7a2a, 26, 11, 0.3);

  // --- The firewood stacked beside the kiln. ---
  const fy = ground(4.4, KILN.v + 0.5);
  b.at(...world(4.4, KILN.v + 0.5), t.yaw, fy);
  for (let row = 0; row < 3; row++) for (let k = 0; k < 6 - row; k++) b.cylinder('charred_timber_beams', -1.05 + row * 0.2 + k * 0.42, 0.2 + row * 0.36, 0, 0.18, 0.18, 2.2, 7);
  b.box('raw_timber', 0, 0.05, 0, 2.8, 0.1, 2.3);
  b.solid(0, 0.6, 0, 2.6, 1.2, 2.2);

  // --- The clay pit: dug down, its bottom wet, its sides cut back, a plank across, the puddling trough beside it. ---
  frame();
  const py = Math.min(ground(PIT.u - PIT.w / 2, PIT.v), ground(PIT.u + PIT.w / 2, PIT.v), ground(PIT.u, PIT.v - PIT.d / 2), ground(PIT.u, PIT.v + PIT.d / 2));
  b.box('wet', PIT.u, py - 0.55, PIT.v, PIT.w - 0.4, 0.04, PIT.d - 0.4);
  b.box('terracotta', PIT.u, py - 0.75, PIT.v, PIT.w, 0.3, PIT.d);
  for (const side of [-1, 1]) {
    b.box('terracotta', PIT.u + side * (PIT.w / 2 + 0.25), py - 0.2, PIT.v, 0.5, 0.7, PIT.d + 1, { z: side * 0.35 });
    b.box('terracotta', PIT.u, py - 0.2, PIT.v + side * (PIT.d / 2 + 0.25), PIT.w + 1, 0.7, 0.5, { x: -side * 0.35 });
  }
  b.box('raw_timber', PIT.u, py + 0.06, PIT.v, 0.35, 0.06, PIT.d + 1.2);
  const ty = ground(PIT.u + 0.4, PIT.v + 3.1);
  b.box('raw_timber', PIT.u + 0.4, ty + 0.3, PIT.v + 3.1, 2.6, 0.6, 0.9);
  b.box('wet', PIT.u + 0.4, ty + 0.58, PIT.v + 3.1, 2.4, 0.03, 0.7);
  b.solid(PIT.u + 0.4, ty + 0.3, PIT.v + 3.1, 2.6, 0.6, 0.9);
  b.box('raw_timber', PIT.u + 2.1, ty + 0.7, PIT.v + 3.3, 0.05, 1.4, 0.05, { x: 0.35, z: -0.2 });

  // --- The moulding table under its ochre awning: a mould, a lump of clay, a row of fresh bricks. ---
  const tby = ground(TABLE.u, TABLE.v);
  b.at(...world(TABLE.u, TABLE.v), t.yaw, tby);
  for (const [du, dv] of [[-1.5, -1.1], [1.5, -1.1], [-1.5, 1.1], [1.5, 1.1]] as const) {
    b.cylinder('raw_timber', du, 1.15, dv, 0.06, 0.07, 2.3 + (dv < 0 ? 0.3 : 0), 6);
    b.solid(du, 1.15, dv, 0.16, 2.3, 0.16);
  }
  b.box('ochre_cloth', 0, 2.45, 0, 3.4, 0.04, 2.6, { x: 0.12 });
  b.box('raw_timber', 0, 0.82, 0, 2.2, 0.08, 0.9);
  for (const du of [-0.9, 0.9]) b.box('raw_timber', du, 0.4, 0, 0.08, 0.8, 0.8);
  b.box('raw_timber', -0.4, 0.92, 0, 0.36, 0.1, 0.22);
  b.cylinder('terracotta', 0.5, 0.98, -0.1, 0.2, 0.26, 0.24, 8);
  for (let k = 0; k < 4; k++) b.box('terracotta', -0.95 + k * 0.32, 0.92, 0.3, 0.26, 0.1, 0.13);
  b.solid(0, 0.45, 0, 2.2, 0.9, 0.9);

  // --- The drying rows: mud bricks laid out on the ground in long lines, a little gap between each. ---
  frame();
  for (const v of ROWS.vs) for (let u = ROWS.u0; u <= ROWS.u1; u += 0.4) {
    if (rand() < 0.06) continue;
    const y = ground(u, v);
    b.box('terracotta', u, y + 0.05, v, 0.26, 0.1, 0.13, { y: (rand() - 0.5) * 0.08 });
    b.box('terracotta', u, y + 0.05, v + 0.5, 0.26, 0.1, 0.13, { y: (rand() - 0.5) * 0.08 });
  }

  // --- The hacks: fired bricks stacked in open courses, ready for the wagons. ---
  for (const [u, v] of HACKS) {
    const y = ground(u, v);
    b.at(...world(u, v), t.yaw + (rand() - 0.5) * 0.2, y);
    for (let course = 0; course < 6; course++) {
      const along = course % 2 === 0;
      b.box('ochre_stone', 0, 0.11 + course * 0.22, 0, along ? 2.2 : 2.0, 0.2, along ? 0.9 : 1.0);
    }
    b.box('terracotta', 0, 1.35, 0, 1.6, 0.06, 0.7);
    b.solid(0, 0.67, 0, 2.2, 1.34, 1.0);
  }

  // --- The hand cart by the hacks. ---
  parkedCart(b, ...world(-9, 8.5), ground(-9, 8.5), t.yaw + 0.5, rand);

  // --- The moulder at the table, the digger at the pit, the carrier at the hacks. ---
  frame();
  b.post('crew', TABLE.u, TABLE.v + 1.2, Math.PI, ground(TABLE.u, TABLE.v + 1.2));
  b.post('crew', PIT.u + 2.6, PIT.v, -Math.PI / 2, ground(PIT.u + 2.6, PIT.v));
  b.post('porter', -5, 8, -Math.PI / 2, ground(-5, 8));
}
