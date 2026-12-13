import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Refuge } from '../../../shared/src/world/atlas/refuges.js';
import { seeded, type WorldBuilder } from './builder.js';
import { lantern } from './style-kit.js';

/** The hut: across (x) and deep (z), its walls' height and thickness, the door's width. */
const HUT = { w: 4.6, d: 5.2, h: 2.2, t: 0.5, door: 1.0 };

/**
 * One of AURA's refuges on its high ground (shared/src/world/atlas/refuges.ts): a low hut of dry pale stone on its
 * footing under a pitched slate roof, its door open, a lantern by it and a bench along the front, wood stacked to
 * one side, a fog bell on its frame to guide walkers in, pale streamers on a pole, the keeper at the door and a walker
 * resting on the bench. In the refuge's frame the door looks along +z.
 */
export function buildRefuge(b: WorldBuilder, t: Refuge): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const ground = (u: number, v: number): number => worldGround(t.x + u * c + v * s, t.z - u * s + v * c).y;
  b.at(t.x, t.z, t.yaw, 0);

  // --- The hut on its footing: stone walls, the door open in the front, a pitched slate roof. ---
  let hi = -Infinity, lo = Infinity;
  for (const u of [-HUT.w / 2, 0, HUT.w / 2]) for (const v of [-HUT.d / 2, 0, HUT.d / 2]) { const y = ground(u, v); hi = Math.max(hi, y); lo = Math.min(lo, y); }
  const F = hi + 0.15, foot = lo - 0.3, H = HUT.h, T = HUT.t;
  b.box('pale_stone', 0, (foot + F) / 2, 0, HUT.w + 0.3, F - foot, HUT.d + 0.3);
  b.box('worn_flagstones', 0, F + 0.02, 0, HUT.w - T, 0.04, HUT.d - T);
  b.box('pale_stone', 0, F + H / 2, -HUT.d / 2 + T / 2, HUT.w, H, T);
  for (const side of [-1, 1]) b.box('pale_stone', side * (HUT.w / 2 - T / 2), F + H / 2, 0, T, H, HUT.d);
  const jamb = (HUT.w - HUT.door) / 2;
  for (const side of [-1, 1]) b.box('pale_stone', side * (HUT.door / 2 + jamb / 2), F + H / 2, HUT.d / 2 - T / 2, jamb, H, T);
  b.box('pale_stone', 0, F + H - 0.2, HUT.d / 2 - T / 2, HUT.door, 0.4, T);
  b.box('charred_timber_beams', 0, F + H - 0.42, HUT.d / 2 + 0.02, HUT.door + 0.3, 0.12, 0.1);
  // The door, swung open against the inside of the wall; the dark within.
  b.box('raw_timber', HUT.door / 2 + 0.05, F + (H - 0.45) / 2, HUT.d / 2 - T - 0.45, 0.08, H - 0.45, 0.9);
  b.box('ash_cinder_ground', 0, F + (H - 0.45) / 2, HUT.d / 2 - T - 0.02, HUT.door, H - 0.45, 0.02);
  // Gables stepped in stone, the roof pitched across them.
  for (const v of [-HUT.d / 2 + T / 2, HUT.d / 2 - T / 2]) {
    b.box('pale_stone', 0, F + H + 0.3, v, HUT.w * 0.75, 0.6, T);
    b.box('pale_stone', 0, F + H + 0.8, v, HUT.w * 0.4, 0.4, T);
  }
  for (const side of [-1, 1]) b.box('roof_slates', side * 1.25, F + H + 0.62, 0, 2.9, 0.16, HUT.d + 0.6, { z: -side * 0.5 });
  b.box('roof_slates', 0, F + H + 1.27, 0, 0.3, 0.2, HUT.d + 0.6);
  b.solid(0, (foot + F + H) / 2, 0, HUT.w + 0.3, F + H - foot, HUT.d + 0.3);
  lantern(b, HUT.door / 2 + 0.55, F + 1.8, HUT.d / 2 + 0.22);

  // --- A bench along the front, wood stacked at the corner. ---
  const bu = 1.6, bv = HUT.d / 2 + 0.55, by = ground(bu, bv);
  b.box('raw_timber', bu, by + 0.45, bv, 1.6, 0.08, 0.4);
  for (const side of [-1, 1]) b.box('pale_stone', bu + side * 0.65, by + 0.21, bv, 0.24, 0.42, 0.36);
  const wu = -HUT.w / 2 - 0.7, wv = 1.2, wy = ground(wu, wv);
  for (let r = 0; r < 4; r++) for (let k = 0; k < 4 - (r >> 1); k++) {
    b.box(rand() < 0.5 ? 'raw_timber' : 'charred_timber_beams', wu, wy + 0.1 + r * 0.19, wv - 0.6 + k * 0.3 + (r % 2) * 0.12, 0.9, 0.17, 0.17);
  }
  b.solid(wu, wy + 0.4, wv, 1, 0.8, 1.4);

  // --- The fog bell on its frame. ---
  const lu = 4, lv = 2.4, ly = ground(lu, lv);
  for (const side of [-1, 1]) b.box('raw_timber', lu + side * 0.7, ly + 1.3, lv, 0.16, 2.6, 0.16);
  b.box('raw_timber', lu, ly + 2.55, lv, 1.7, 0.18, 0.2);
  b.box('raw_timber', lu, ly + 2.85, lv, 2.0, 0.08, 0.9, { z: 0 });
  b.cylinder('blackened_rusted_iron', lu, ly + 2.0, lv, 0.16, 0.36, 0.55, 12);
  b.cylinder('blackened_rusted_iron', lu, ly + 2.33, lv, 0.06, 0.06, 0.12, 6);
  b.box('raw_timber', lu, ly + 1.05, lv, 0.02, 0.9, 0.02);
  b.solid(lu, ly + 1.3, lv, 1.7, 2.6, 0.3);

  // --- Streamers on a pole, out along the gale. ---
  const pu = -3.8, pv = -1.5, py = ground(pu, pv), ph = 7;
  b.cylinder('raw_timber', pu, py + ph / 2, pv, 0.06, 0.1, ph, 6);
  for (let k = 0; k < 2; k++) {
    const L = 2.4 + rand() * 1.2, tilt = 0.3 + rand() * 0.3, top = py + ph - 0.3 - k * 0.7;
    b.box(k ? 'lime_plaster' : 'sail_cloth', pu, top - Math.sin(tilt) * L / 2, pv + Math.cos(tilt) * L / 2, 0.03, 0.22, L, { x: tilt });
  }
  b.solid(pu, py + ph / 2, pv, 0.3, ph, 0.3);

  // --- The keeper at the door, a walker resting by the bench. ---
  const kv = HUT.d / 2 + 1.4;
  b.post('keeper', -0.4, kv, 0, ground(-0.4, kv));
  b.post('porter', bu, bv + 0.9, Math.PI, ground(bu, bv + 0.9));
  b.at(0, 0, 0);
}
