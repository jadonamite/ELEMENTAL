import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { BleachGreen } from '../../../shared/src/world/atlas/bleach-greens.js';
import { seeded, type WorldBuilder } from './builder.js';

/** The tenter frames: how many rows, how long each runs (along x) and how far apart they stand (along z). */
const ROWS = { n: 3, len: 9, gap: 3.4, v0: -6 };

/**
 * One of AURA's bleaching greens (shared/src/world/atlas/bleach-greens.ts): rows of tenter frames on a level lea, pale
 * cloth stretched along each and bellying in the wind, a vat of lye on its stone footing with a paddle in it, bolts of
 * finished cloth stood in baskets, an open shed on four posts with more bolts drying under its slate roof, the
 * bleachers at the frames and a carrier with the bolts. In the green's frame the rows run along x.
 */
export function buildBleachGreen(b: WorldBuilder, t: BleachGreen): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const ground = (u: number, v: number): number => worldGround(t.x + u * c + v * s, t.z - u * s + v * c).y;
  b.at(t.x, t.z, t.yaw, 0);

  // --- The tenter frames: posts along each row, top and bottom rails, the cloth stretched between, bellied. ---
  for (let r = 0; r < ROWS.n; r++) {
    const v = ROWS.v0 + r * ROWS.gap, x0 = -ROWS.len / 2 - 1.5 + (r % 2) * 1.2, belly = 0.12 + rand() * 0.12;
    const posts = 4;
    for (let k = 0; k < posts; k++) {
      const u = x0 + (k * ROWS.len) / (posts - 1), y = ground(u, v);
      b.box('charred_timber_beams', u, y + 0.85, v, 0.1, 1.7, 0.1);
    }
    for (let k = 0; k < posts - 1; k++) {
      const u0 = x0 + (k * ROWS.len) / (posts - 1), u1 = u0 + ROWS.len / (posts - 1), um = (u0 + u1) / 2, span = u1 - u0;
      const y = Math.min(ground(u0, v), ground(u1, v));
      b.box('raw_timber', um, y + 1.62, v, span, 0.06, 0.06);
      b.box('raw_timber', um, y + 0.38, v, span, 0.05, 0.05);
      // The cloth in two panels, the lower pushed out by the wind.
      b.box('sail_cloth', um, y + 1.25, v + belly * 0.4, span - 0.14, 0.7, 0.02, { x: -0.18 });
      b.box('sail_cloth', um, y + 0.72, v + belly, span - 0.14, 0.62, 0.02, { x: 0.14 });
    }
    // A short guy rope and peg at each end, against the wind.
    for (const [u, side] of [[x0, -1], [x0 + ROWS.len, 1]] as const) {
      const y = ground(u + side * 0.9, v);
      b.box('ochre_cloth', u + side * 0.45, y + 0.85, v, 1.1, 0.025, 0.025, { z: side * -0.95 });
      b.cylinder('raw_timber', u + side * 0.9, y + 0.12, v, 0.03, 0.05, 0.3, 5);
    }
    b.solid(x0 + ROWS.len / 2, ground(x0 + ROWS.len / 2, v) + 0.85, v, ROWS.len, 1.7, 0.3);
  }

  // --- The vat of lye on its footing, a paddle standing in it. ---
  const vu = 8, vv = 3.5, vy = ground(vu, vv);
  b.cylinder('pale_stone', vu, vy + 0.15, vv, 1.25, 1.35, 0.3, 12);
  b.cylinder('raw_timber', vu, vy + 0.75, vv, 1.05, 1.0, 0.9, 14);
  for (const h of [0.45, 1.05]) b.cylinder('blackened_rusted_iron', vu, vy + h, vv, 1.07, 1.07, 0.06, 14);
  b.cylinder('fresh_water', vu, vy + 1.12, vv, 0.95, 0.95, 0.02, 14);
  b.box('raw_timber', vu + 0.3, vy + 1.5, vv, 0.06, 1.6, 0.06, { z: 0.35 });
  b.solid(vu, vy + 0.6, vv, 2.4, 1.2, 2.4);

  // --- Bolts of finished cloth stood in baskets by the vat. ---
  for (let k = 0; k < 3; k++) {
    const u = 5.4 + k * 0.7, v = 5.6, y = ground(u, v);
    b.cylinder('raw_timber', u, y + 0.17, v, 0.3, 0.24, 0.34, 10);
    b.cylinder('charred_timber_beams', u, y + 0.34, v, 0.31, 0.31, 0.03, 10);
    for (let j = 0; j < 3; j++) b.cylinder('sail_cloth', u - 0.1 + (j % 2) * 0.18, y + 0.55, v - 0.08 + j * 0.08, 0.07, 0.07, 0.75, 8);
  }

  // --- The drying shed: four posts, a slate roof pitched to one side, bolts laid on racks beneath. ---
  const su = -7.5, sv = 5.5, W = 4.2, D = 3, sy = Math.max(ground(su - W / 2, sv - D / 2), ground(su + W / 2, sv + D / 2), ground(su, sv));
  b.box('worn_flagstones', su, sy - 0.15, sv, W + 0.4, 0.4, D + 0.4);
  for (const du of [-1, 1]) for (const dv of [-1, 1]) {
    const h = dv < 0 ? 2.8 : 2.3;
    b.box('charred_timber_beams', su + du * (W / 2 - 0.1), sy + h / 2, sv + dv * (D / 2 - 0.1), 0.16, h, 0.16);
  }
  b.box('roof_slates', su, sy + 2.62, sv, W + 0.6, 0.1, D + 0.8, { x: 0.17 });
  for (const h of [0.6, 1.3]) {
    b.box('raw_timber', su, sy + h, sv - 0.6, W - 0.5, 0.06, 0.8);
    for (let k = 0; k < 6; k++) b.box('sail_cloth', su - W / 2 + 0.6 + k * 0.58, sy + h + 0.1, sv - 0.6, 0.16, 0.14, 0.7);
  }
  b.solid(su, sy + 1.3, sv, W, 2.6, D);

  // --- The bleachers at the frames, a carrier with the bolts. ---
  b.post('crew', -1.5, ROWS.v0 + 1.4, Math.PI, ground(-1.5, ROWS.v0 + 1.4));
  b.post('crew', 2.5, ROWS.v0 + ROWS.gap + 1.4, Math.PI, ground(2.5, ROWS.v0 + ROWS.gap + 1.4));
  b.post('porter', 5.5, 7, Math.PI, ground(5.5, 7));
  b.at(0, 0, 0);
}
