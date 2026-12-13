import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { OldRuin } from '../../../shared/src/world/atlas/ruins.js';
import type { Surface } from './materials.js';
import { seeded, type WorldBuilder } from './builder.js';

/**
 * A ruin from before the Edict (shared/src/world/atlas/ruins.ts): a raised court of worn flags, two rows of columns
 * standing whole, snapped or fallen, a back wall broken along its top with a band of the old names carved across it,
 * and in the middle a stair going down into the ground, choked with fallen stone a few steps down. Older than any
 * nation's building, so the same pale stone in every land, IGNIS's scorched dark. Moss and fern have the rest.
 * The court's frame looks out along +z, its stair entrance to the front.
 */

const HALF_W = 9, BACK = -12, FRONT = 10;
/** The stairwell's opening in the floor. */
const HOLE = { u: 1.6, v0: -6.5, v1: -1.5 };

export function buildRuin(b: WorldBuilder, r: OldRuin): void {
  const rand = seeded(r.seed);
  const c = Math.cos(r.yaw), s = Math.sin(r.yaw);
  const groundAt = (u: number, v: number): number => worldGround(r.x + u * c + v * s, r.z - u * s + v * c).y;
  const scorched = r.land === 'IGNIS';
  const column: Surface = scorched ? 'basalt_rock_face' : 'pale_stone';
  const wall: Surface = scorched ? 'basalt_rock_face' : 'ashlar_stone_blocks';
  b.at(r.x, r.z, r.yaw, 0);

  // --- The raised court, in four pieces round the stairwell. ---
  const corners: number[] = [];
  for (const u of [-HALF_W, 0, HALF_W]) for (const v of [BACK, 0, FRONT]) corners.push(groundAt(u, v));
  const top = Math.max(...corners) + 0.3, low = Math.min(...corners) - 0.4;
  const slab = (u0: number, u1: number, v0: number, v1: number): void => {
    b.box(wall, (u0 + u1) / 2, (low + top) / 2 - 0.06, (v0 + v1) / 2, u1 - u0, top - low - 0.12, v1 - v0);
    b.solid((u0 + u1) / 2, (low + top) / 2, (v0 + v1) / 2, u1 - u0, top - low, v1 - v0);
  };
  slab(-HALF_W, HALF_W, BACK, HOLE.v0);
  slab(-HALF_W, HALF_W, HOLE.v1, FRONT);
  slab(-HALF_W, -HOLE.u, HOLE.v0, HOLE.v1);
  slab(HOLE.u, HALF_W, HOLE.v0, HOLE.v1);
  // The flags on top, some lifted, some gone to moss.
  for (let u = -HALF_W + 1; u < HALF_W; u += 2) for (let v = BACK + 1; v < FRONT; v += 2) {
    if (Math.abs(u) < HOLE.u + 0.5 && v > HOLE.v0 - 0.5 && v < HOLE.v1 + 0.5) continue;
    const k = rand();
    if (k < 0.16) { b.box('moss', u, top - 0.04, v, 2, 0.06, 2); continue; }
    b.box('worn_flagstones', u, top + 0.02 + (k > 0.9 ? 0.06 : 0), v, 1.94, 0.08, 1.94, k > 0.9 ? { x: (rand() - 0.5) * 0.12, z: (rand() - 0.5) * 0.12 } : undefined);
  }
  // Steps up from the ground at the front.
  const foot = groundAt(0, FRONT + 3), rise = top - foot;
  const steps = Math.max(1, Math.ceil(rise / 0.3));
  for (let k = 0; k < steps; k++) {
    const y = foot + (rise * (k + 1)) / steps, v = FRONT + 3 - (3 * (k + 0.5)) / steps;
    b.box(wall, 0, (y + low) / 2 - 0.02, v, 6, y - low, 3 / steps);
  }
  b.solidTilted(0, (top + foot) / 2 - 0.15, FRONT + 1.5, 6, 0.3, Math.hypot(3, rise), Math.atan2(rise, 3));

  // --- The stairwell: steps down to where the fallen stone stops them. ---
  const depth = 3.4, stairs = 9;
  for (const side of [-1, 1]) {
    b.box(wall, side * (HOLE.u + 0.2), top - depth / 2, (HOLE.v0 + HOLE.v1) / 2, 0.4, depth, HOLE.v1 - HOLE.v0);
  }
  b.box(wall, 0, top - depth / 2, HOLE.v0 - 0.2, HOLE.u * 2 + 0.8, depth, 0.4);
  for (let k = 0; k < stairs; k++) {
    const y = top - (depth * (k + 1)) / stairs, v = HOLE.v1 - ((HOLE.v1 - HOLE.v0) * (k + 0.5)) / stairs;
    b.box(column, 0, y - 0.15, v, HOLE.u * 2, 0.3, (HOLE.v1 - HOLE.v0) / stairs + 0.02);
  }
  const run = HOLE.v1 - HOLE.v0;
  b.solidTilted(0, top - depth / 2 - 0.15, (HOLE.v0 + HOLE.v1) / 2, HOLE.u * 2, 0.3, Math.hypot(run, depth), -Math.atan2(depth, run));
  // Fallen stone choking the way on, and the dark beyond it.
  b.box('basalt_rock_face', 0, top - depth + 0.8, HOLE.v0 + 0.05, HOLE.u * 2, 1.6, 0.1);
  for (let k = 0; k < 7; k++) {
    const u = (rand() - 0.5) * HOLE.u * 1.6, v = HOLE.v0 + 0.4 + rand() * 1.6, size = 0.4 + rand() * 0.5;
    b.box(k % 2 ? wall : column, u, top - depth + 0.2 + rand() * 0.9, v, size, size * 0.8, size, { x: rand(), y: rand() * 3, z: rand() });
  }
  b.solid(0, top - depth + 0.9, HOLE.v0 + 1, HOLE.u * 2, 1.8, 2);
  // A low kerb round the opening on three sides.
  for (const side of [-1, 1]) {
    b.box(column, side * (HOLE.u + 0.2), top + 0.2, (HOLE.v0 + HOLE.v1) / 2, 0.4, 0.4, HOLE.v1 - HOLE.v0 + 0.8);
    b.solid(side * (HOLE.u + 0.2), top + 0.2, (HOLE.v0 + HOLE.v1) / 2, 0.4, 0.4, HOLE.v1 - HOLE.v0 + 0.8);
  }
  b.box(column, 0, top + 0.2, HOLE.v0 - 0.2, HOLE.u * 2 + 0.8, 0.4, 0.4);
  b.solid(0, top + 0.2, HOLE.v0 - 0.2, HOLE.u * 2 + 0.8, 0.4, 0.4);

  // --- Two rows of columns: whole, snapped or fallen. ---
  const whole: Array<[number, number]> = [];
  for (const u of [-7, 7]) for (let v = BACK + 2; v <= FRONT - 1.5; v += 3.6) {
    const k = rand();
    b.box(column, u, top + 0.15, v, 1.3, 0.3, 1.3);
    b.box(column, u, top + 0.38, v, 1.1, 0.16, 1.1);
    if (k < 0.32) {
      b.cylinder(column, u, top + 0.46 + 2.7, v, 0.42, 0.48, 5.4, 12);
      b.box(column, u, top + 6.0, v, 1.2, 0.3, 1.2);
      b.solid(u, top + 3, v, 1, 6, 1);
      whole.push([u, v]);
    } else if (k < 0.72) {
      const h = 1 + rand() * 2.6;
      b.cylinder(column, u, top + 0.46 + h / 2, v, 0.44, 0.48, h, 12);
      b.cylinder(column, u + 0.08, top + 0.46 + h + 0.12, v, 0.3, 0.42, 0.24, 7);
      b.solid(u, top + 0.46 + h / 2, v, 1, h, 1);
    } else {
      // Fallen: its drums lie across the court.
      const lie = (u > 0 ? -1 : 1) * (0.4 + rand() * 1.1);
      for (let d = 0; d < 3; d++) {
        const along = 1.2 + d * 1.25, du = Math.sin(lie) * along * Math.sign(-u), dv = Math.cos(lie) * along * 0.4;
        b.box(column, u + du, top + 0.45, v + dv, 0.9, 0.85, 1.15, { y: lie + (rand() - 0.5) * 0.3 });
        b.solid(u + du, top + 0.45, v + dv, 0.9, 0.85, 0.9);
      }
    }
    if (rand() < 0.5) b.plant('weed', u + 0.9, v + 0.6, 0.7 + rand() * 0.4, top);
  }
  // A lintel still carried across two whole columns in a row.
  for (const [u, v] of whole) {
    if (!whole.some(([u2, v2]) => u2 === u && Math.abs(v2 - v - 3.6) < 0.1)) continue;
    b.box(wall, u, top + 6.45, v + 1.8, 1.2, 0.6, 4.6);
  }

  // --- The back wall, broken along its top, the old names carved across it. ---
  const pieces = [[-HALF_W, -3.2], [-2.6, 3.8], [4.6, HALF_W]] as const;
  for (const [u0, u1] of pieces) {
    let u = u0;
    while (u < u1 - 0.1) {
      const w = Math.min(u1 - u, 1.2 + rand() * 1.6), h = 1.6 + rand() * 3.6;
      b.box(wall, u + w / 2, top + h / 2, BACK + 0.5, w, h, 0.9);
      b.box('moss', u + w / 2, top + h + 0.03, BACK + 0.5, w * 0.8, 0.06, 0.7);
      b.solid(u + w / 2, top + h / 2, BACK + 0.5, w, h, 0.9);
      // The carved band where the wall still reaches it.
      if (h > 2.4) {
        b.box(column, u + w / 2, top + 2, BACK + 0.97, w, 0.5, 0.04);
        for (let g = u + 0.15; g < u + w - 0.15; g += 0.22) {
          if (rand() < 0.25) continue;
          b.box('basalt_rock_face', g, top + 2 + (rand() - 0.5) * 0.1, BACK + 1, 0.1, 0.18 + rand() * 0.16, 0.03);
        }
      }
      u += w;
    }
  }
  // Low remains of the side walls.
  for (const side of [-1, 1]) for (let v = BACK + 1; v < FRONT - 4; v += 2.4) {
    if (rand() < 0.35) continue;
    const h = 0.4 + rand() * 1.4;
    b.box(wall, side * (HALF_W - 0.4), top + h / 2, v, 0.8, h, 2.2);
    b.solid(side * (HALF_W - 0.4), top + h / 2, v, 0.8, h, 2.2);
  }

  // --- The country taking it back: ferns and grass, a tree at a corner, stones in the grass. ---
  for (let k = 0; k < 14; k++) {
    const u = (rand() - 0.5) * (HALF_W * 2 - 2), v = BACK + 1 + rand() * (FRONT - BACK - 2);
    if (Math.abs(u) < HOLE.u + 1 && v > HOLE.v0 - 1 && v < HOLE.v1 + 1) continue;
    b.plant(rand() < 0.5 ? 'fern' : 'weed', u, v, 0.6 + rand() * 0.5, top);
  }
  if (!scorched) b.plant('maple', (rand() < 0.5 ? -1 : 1) * (HALF_W + 3), BACK - 2, 0.9 + rand() * 0.3, groundAt(HALF_W + 3, BACK - 2));
  for (let k = 0; k < 6; k++) {
    const a = rand() * Math.PI * 2, d = 15 + rand() * 5, u = Math.cos(a) * d, v = Math.sin(a) * d - 1;
    const size = 0.5 + rand() * 0.8;
    b.box(wall, u, groundAt(u, v) + size * 0.3, v, size * 1.3, size * 0.7, size, { y: rand() * 3, x: (rand() - 0.5) * 0.3 });
  }
  b.at(0, 0, 0);
}
