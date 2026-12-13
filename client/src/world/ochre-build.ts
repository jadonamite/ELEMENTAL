import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { OchreWorks } from '../../../shared/src/world/atlas/ochre-works.js';
import { seeded, type WorldBuilder } from './builder.js';
import { parkedCart, sack } from './street.js';

/** The bank of ochre earth along the back, the settling pits' row and the drying racks' row, in the works' frame. */
const BANK = { v: -9, w: 11, d: 4, h: 2.6 }, PITS = { v: 1.5, us: [-5, 0, 5], w: 3.4, d: 2.4 }, RACKS = { v: 7.5, us: [-4, 0.5] };

/**
 * One of TERRA's ochre works (shared/src/world/atlas/ochre-works.ts): a bank of ochre earth along the back, a digging
 * face cut into it in steps with a pick and shovel left against it, the spoil heaped to one side; a row of stone-lined
 * settling pits where the washed earth sinks out of the slurry; racks of red and yellow ochre cakes drying; the
 * pigment sacked and a hand cart to take it to the canyon towns; a digger at the face, a washer at the pits and a
 * carrier at the racks. In the works' frame the bank lies along the back (-z).
 */
export function buildOchreWorks(b: WorldBuilder, t: OchreWorks): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const frame = (): void => { b.at(t.x, t.z, t.yaw, 0); };
  frame();

  // --- The bank of ochre earth, its digging face cut in two steps, a pick and shovel against it. ---
  const by = Math.min(ground(-BANK.w / 2, BANK.v), ground(BANK.w / 2, BANK.v), ground(0, BANK.v + BANK.d / 2)) - 0.3;
  b.box('ochre_stone', 0, by + BANK.h / 2, BANK.v, BANK.w, BANK.h, BANK.d);
  b.box('terracotta', 0, by + BANK.h + 0.25, BANK.v - 0.3, BANK.w - 1.2, 0.5, BANK.d - 1.4, { x: -0.08 });
  b.box('moss', 0, by + BANK.h + 0.52, BANK.v - 0.6, BANK.w - 2, 0.06, BANK.d - 2.2);
  // The face: cut back from the front, the earth below it bared red, two steps down to the floor of the dig.
  b.box('terracotta', -1.2, by + 0.95, BANK.v + BANK.d / 2 + 0.6, 3.6, 1.9, 1.2);
  b.box('terracotta', -1.2, by + 0.45, BANK.v + BANK.d / 2 + 1.5, 3.6, 0.9, 0.8);
  b.solid(0, by + BANK.h / 2, BANK.v, BANK.w, BANK.h, BANK.d);
  b.solid(-1.2, by + 0.95, BANK.v + BANK.d / 2 + 0.9, 3.6, 1.9, 1.8);
  const fy = ground(2, BANK.v + BANK.d / 2 + 1);
  b.box('raw_timber', 1.4, fy + 0.85, BANK.v + BANK.d / 2 + 0.25, 0.05, 1.7, 0.05, { x: -0.3 });
  b.box('blackened_rusted_iron', 1.4, fy + 1.62, BANK.v + BANK.d / 2 + 0.03, 0.5, 0.06, 0.08, { x: -0.3 });
  b.box('raw_timber', 2.1, fy + 0.8, BANK.v + BANK.d / 2 + 0.3, 0.05, 1.6, 0.05, { x: -0.35 });
  b.box('blackened_rusted_iron', 2.1, fy + 0.12, BANK.v + BANK.d / 2 + 0.55, 0.26, 0.04, 0.3, { x: -0.35 });

  // --- The spoil heap to one side. ---
  { const u = 8.5, v = -4.5, y = ground(u, v);
    b.cylinder('terracotta', u, y + 0.6, v, 0.5, 2.3, 1.4, 10);
    b.cylinder('ochre_stone', u - 0.3, y + 0.25, v + 0.4, 1.4, 1.9, 0.5, 9);
    b.solid(u, y + 0.6, v, 3.2, 1.2, 3.2); }

  // --- The settling pits: stone kerbs, the slurry settling in them, a wooden scoop on a kerb. ---
  for (const u of PITS.us) {
    const v = PITS.v, y = Math.max(ground(u - PITS.w / 2, v), ground(u + PITS.w / 2, v), ground(u, v - PITS.d / 2), ground(u, v + PITS.d / 2)) + 0.25;
    const low = Math.min(ground(u - PITS.w / 2, v), ground(u + PITS.w / 2, v), ground(u, v)) - 0.3;
    for (const side of [-1, 1]) {
      b.box('ashlar_stone_blocks', u, (low + y) / 2, v + side * (PITS.d / 2 - 0.15), PITS.w, y - low, 0.3);
      b.box('ashlar_stone_blocks', u + side * (PITS.w / 2 - 0.15), (low + y) / 2, v, 0.3, y - low, PITS.d - 0.6);
    }
    b.box(u === 0 ? 'ochre_stone' : 'terracotta', u, y - 0.18, v, PITS.w - 0.6, 0.1, PITS.d - 0.6);
    b.box('wet', u, y - 0.12, v, PITS.w - 0.62, 0.01, PITS.d - 0.62);
    b.box('raw_timber', u + PITS.w / 2 - 0.15, y + 0.05, v + 0.3, 0.12, 0.08, 0.6);
    b.solid(u, (low + y) / 2, v, PITS.w, y - low, PITS.d);
  }
  // The trough that feeds them, along the front of the row.
  { const v = PITS.v + PITS.d / 2 + 0.55, y = ground(0, v);
    b.box('raw_timber', 0, y + 0.35, v, 12, 0.12, 0.4);
    for (const u of [-5.5, -2, 2, 5.5]) b.box('charred_timber_beams', u, y + 0.15, v, 0.1, 0.3, 0.3); }

  // --- The drying racks: three shelves of ochre cakes, red and yellow, under a plank roof. ---
  for (const u of RACKS.us) {
    const v = RACKS.v, y = ground(u, v);
    for (const du of [-1.6, 1.6]) for (const dv of [-0.4, 0.4]) b.box('charred_timber_beams', u + du, y + 0.95, v + dv, 0.09, 1.9, 0.09);
    b.box('raw_timber', u, y + 1.95, v, 3.6, 0.06, 1.2, { x: 0.08 });
    for (let k = 0; k < 3; k++) {
      const h = y + 0.35 + k * 0.5;
      b.box('raw_timber', u, h, v, 3.3, 0.04, 0.8);
      for (let j = 0; j < 7; j++) b.box(rand() < 0.5 ? 'terracotta' : 'ochre_stone', u - 1.4 + j * 0.47, h + 0.06, v + (rand() - 0.5) * 0.3, 0.3, 0.08, 0.3);
    }
    b.solid(u, y + 0.95, v, 3.4, 1.9, 1);
  }

  // --- The pigment sacked, and the hand cart to take it. ---
  for (let k = 0; k < 5; k++) {
    const u = 4.6 + (k % 3) * 0.55, v = 5.4 + Math.floor(k / 3) * 0.6;
    sack(b, u, v, ground(u, v), rand);
  }
  { const [x, z] = world(7.5, 7.5); parkedCart(b, x, z, worldGround(x, z).y, t.yaw + Math.PI / 2, rand); }
  frame();

  // --- The digger at the face, the washer at the pits, a carrier at the racks. ---
  b.post('crew', -1.2, BANK.v + BANK.d / 2 + 2.6, Math.PI, ground(-1.2, BANK.v + BANK.d / 2 + 2.6));
  b.post('crew', 0, PITS.v + PITS.d / 2 + 1.3, Math.PI, ground(0, PITS.v + PITS.d / 2 + 1.3));
  b.post('porter', 2.6, RACKS.v + 1.3, Math.PI, ground(2.6, RACKS.v + 1.3));
  b.at(0, 0, 0);
}
