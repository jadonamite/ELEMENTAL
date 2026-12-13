import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { BELL_FOOT, type BellStair } from '../../../shared/src/world/atlas/bell-stairs.js';
import { seeded, type WorldBuilder } from './builder.js';

/** The bell-house's footprint at the stair's head, and the stair's width, in the stair's frame (the slope falls along +z). */
const HOUSE = { v: -9, w: 3.6, d: 3.2, wall: 2.5 }, STAIR_W = 1.8;

/**
 * One of AURA's bell stairs (shared/src/world/atlas/bell-stairs.ts): a flight of pale stone steps climbing straight up
 * the hill between kerbs, poles on both sides hung with pale streamers and little chimes, and at its head a level
 * stone floor with a small open bell-house on it: a back wall, low parapets, two pillars, a slate roof, the bell hung
 * from a beam under the ridge, a bowl of offerings on a ledge, a lantern and a bench to look out over the slope from.
 * Its keeper waits at the foot of the stair and a sweeper works the steps.
 */
export function buildBellStair(b: WorldBuilder, t: BellStair): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const frame = (): void => { b.at(t.x, t.z, t.yaw, 0); };
  frame();

  // --- The bell-house's floor: level, its top just above the highest ground under it, its sides down to the lowest. ---
  const v0 = HOUSE.v - HOUSE.d / 2, v1 = HOUSE.v + HOUSE.d / 2, hw = HOUSE.w / 2;
  let top = -Infinity, low = Infinity;
  for (const u of [-hw - 0.3, 0, hw + 0.3]) for (const v of [v0 - 0.3, HOUSE.v, v1 + 0.3]) { const y = ground(u, v); top = Math.max(top, y); low = Math.min(low, y); }
  top += 0.2;
  const base = low - 0.4, fh = top - base;
  b.box('pale_stone', 0, base + fh / 2, HOUSE.v, HOUSE.w + 0.6, fh, HOUSE.d + 0.6);
  b.box('worn_flagstones', 0, top + 0.02, HOUSE.v, HOUSE.w + 0.4, 0.04, HOUSE.d + 0.4);
  b.solid(0, base + fh / 2, HOUSE.v, HOUSE.w + 0.6, fh, HOUSE.d + 0.6);

  // --- The walls: a back wall, low parapets along the sides, two pillars at the front. ---
  const W = HOUSE.wall;
  b.box('lime_plaster', 0, top + W / 2, v0 + 0.15, HOUSE.w, W, 0.3);
  b.solid(0, top + W / 2, v0 + 0.15, HOUSE.w, W, 0.3);
  for (const side of [-1, 1]) {
    b.box('pale_stone', side * (hw - 0.15), top + 0.45, HOUSE.v - 0.25, 0.3, 0.9, HOUSE.d - 0.5);
    b.solid(side * (hw - 0.15), top + 0.45, HOUSE.v - 0.25, 0.3, 0.9, HOUSE.d - 0.5);
    b.box('pale_stone', side * (hw - 0.15), top + W / 2, v1 - 0.15, 0.3, W, 0.3);
    b.solid(side * (hw - 0.15), top + W / 2, v1 - 0.15, 0.3, W, 0.3);
    b.box('pale_stone', side * (hw - 0.15), top + W + 0.05, v1 - 0.15, 0.42, 0.1, 0.42);
  }
  // A beam across the front and back under the eaves.
  for (const v of [v0 + 0.15, v1 - 0.15]) b.box('raw_timber', 0, top + W + 0.16, v, HOUSE.w + 0.2, 0.18, 0.2);
  b.box('raw_timber', 0, top + W + 0.16, HOUSE.v, 0.16, 0.16, HOUSE.d);

  // --- The roof: slate on two pitches, the ridge running front to back, the eaves out past the walls. ---
  const pitch = 0.5, half = hw + 0.45, rise = Math.tan(pitch) * half;
  for (const side of [-1, 1]) b.box('roof_slates', side * half / 2, top + W + 0.3 + rise / 2, HOUSE.v, half / Math.cos(pitch) + 0.1, 0.1, HOUSE.d + 0.9, { z: -side * pitch });
  b.box('roof_slates', 0, top + W + 0.32 + rise, HOUSE.v, 0.24, 0.14, HOUSE.d + 0.95);
  b.cylinder('gold_trim', 0, top + W + 0.55 + rise, v1 + 0.3, 0.02, 0.07, 0.4, 6);

  // --- The bell under the ridge, its clapper and its rope, and the offerings on a ledge on the back wall. ---
  const bellY = top + W - 0.45;
  b.cylinder('raw_timber', 0, top + W + 0.02, HOUSE.v, 0.04, 0.04, 0.22, 6);
  b.cylinder('gold_trim', 0, bellY, HOUSE.v, 0.16, 0.38, 0.62, 14);
  b.cylinder('gold_trim', 0, bellY + 0.36, HOUSE.v, 0.06, 0.16, 0.12, 10);
  b.cylinder('blackened_rusted_iron', 0, bellY - 0.36, HOUSE.v, 0.05, 0.05, 0.14, 6);
  b.box('sail_cloth', 0.12, bellY - 0.95, HOUSE.v + 0.05, 0.03, 0.95, 0.03);
  b.box('pale_stone', 0, top + 0.95, v0 + 0.45, 1.6, 0.1, 0.3);
  b.cylinder('terracotta', -0.35, top + 1.06, v0 + 0.45, 0.16, 0.1, 0.12, 10);
  b.cylinder('gold_trim', 0.35, top + 1.04, v0 + 0.45, 0.1, 0.1, 0.08, 8);
  b.box('ochre_cloth', 0.02, top + 1.03, v0 + 0.45, 0.18, 0.05, 0.12);
  b.box('window', -0.95, top + 1.18, v0 + 0.42, 0.18, 0.28, 0.18);
  b.box('blackened_rusted_iron', -0.95, top + 1.35, v0 + 0.42, 0.24, 0.04, 0.24);
  b.light(-0.95, top + 1.5, v0 + 0.8, 0xffe2b0, 10, 8, 0.15);
  // The bench along one parapet.
  b.box('raw_timber', hw - 0.7, top + 0.45, HOUSE.v, 0.45, 0.07, 1.8);
  for (const dv of [-0.7, 0.7]) b.box('raw_timber', hw - 0.7, top + 0.21, HOUSE.v + dv, 0.35, 0.42, 0.08);

  // --- The stair: from the foot up to the bell-house floor, every step the same rise, kerbed on both sides. ---
  const foot = BELL_FOOT, head = v1 + 0.3, yFoot = ground(0, foot);
  const n = Math.max(4, Math.ceil((top - yFoot) / 0.22)), run = (foot - head) / n, stepRise = (top - yFoot) / n;
  for (let i = 0; i < n; i++) {
    const v = foot - (i + 0.5) * run, stepTop = Math.max(yFoot + (i + 1) * stepRise, ground(0, v) + 0.04);
    const under = Math.min(ground(-STAIR_W / 2, v), ground(STAIR_W / 2, v), ground(0, v - run / 2), ground(0, v + run / 2)) - 0.25;
    const h = stepTop - under;
    b.box('pale_stone', 0, under + h / 2, v, STAIR_W, h, run + 0.04);
    for (const side of [-1, 1]) b.box('worn_flagstones', side * (STAIR_W / 2 + 0.14), under + (h + 0.16) / 2, v, 0.28, h + 0.16, run + 0.06);
  }

  // --- The poles along the stair, each on a stone, a streamer and a cluster of chimes from its arm. ---
  for (const v of [7.5, 3.5, -0.5, -4.5]) for (const side of [-1, 1]) {
    const u = side * 1.9, y = ground(u, v), hgt = 3.6 + rand() * 0.8;
    b.at(...world(u, v), t.yaw, y);
    b.cylinder('pale_stone', 0, 0.15, 0, 0.22, 0.28, 0.3, 8);
    b.cylinder('raw_timber', 0, hgt / 2, 0, 0.05, 0.07, hgt, 6);
    b.box('raw_timber', side * 0.35, hgt - 0.2, 0, 0.75, 0.05, 0.05);
    b.box('sail_cloth', side * 0.7, hgt - 0.95, 0.05, 0.02, 1.4, 0.24, { x: 0.25 + rand() * 0.2, z: side * 0.1 });
    for (let k = 0; k < 3; k++) b.cylinder('gold_trim', side * (0.15 + k * 0.18), hgt - 0.45 - (k % 2) * 0.12, 0, 0.018, 0.018, 0.4, 5);
    b.solid(0, hgt / 2, 0, 0.3, hgt, 0.3);
  }

  // --- The keeper at the stair's foot, looking up it, and the sweeper beside the steps. ---
  frame();
  b.post('keeper', -2.4, foot + 0.6, Math.PI, ground(-2.4, foot + 0.6));
  b.post('crew', 2.8, 1.5, -Math.PI / 2, ground(2.8, 1.5));
}
