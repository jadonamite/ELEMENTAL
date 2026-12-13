import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Spring } from '../../../shared/src/world/atlas/springs.js';
import { seeded, type WorldBuilder } from './builder.js';
import { lantern } from './style-kit.js';

/** The pool's middle and radius, the pavilion's middle and size, the herb rack's place, in the spring's frame. */
const POOL = { u: 0, v: -1.5, r: 4 }, PAV = { u: 7, v: 3.5, w: 5, d: 3.6 }, RACK = { u: -7, v: 3.5 };

/**
 * One of AQUES's healing springs (shared/src/world/atlas/springs.ts): a warm spring rising among boulders into a
 * stone-rimmed pool with steam hanging over it and steps up to its rim, a pavilion on four posts under an azure awning
 * with two cots and bowls set out and herbs hung from its rail, a rack of herbs drying, a lantern; the healer at the
 * pavilion, an attendant by the pool and a visitor come to be healed. In the spring's frame the pool's steps face +z.
 */
export function buildSpring(b: WorldBuilder, t: Spring): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const ground = (u: number, v: number): number => worldGround(t.x + u * c + v * s, t.z - u * s + v * c).y;
  b.at(t.x, t.z, t.yaw, 0);

  // --- The pool: a raised stone rim, the warm water in it, steps up to the rim, steam over it. ---
  let lo = Infinity, hi = -Infinity;
  for (let k = 0; k < 8; k++) { const a = (k / 8) * Math.PI * 2, y = ground(POOL.u + Math.sin(a) * POOL.r, POOL.v + Math.cos(a) * POOL.r); lo = Math.min(lo, y); hi = Math.max(hi, y); }
  const rim = hi + 0.55, foot = lo - 0.3;
  b.cylinder('pale_stone', POOL.u, (foot + rim) / 2, POOL.v, POOL.r, POOL.r + 0.15, rim - foot, 16);
  b.cylinder('ashlar_stone_blocks', POOL.u, rim + 0.02, POOL.v, POOL.r + 0.05, POOL.r + 0.05, 0.3, 16, true);
  b.cylinder('river_cobbles', POOL.u, rim + 0.02, POOL.v, POOL.r - 0.35, POOL.r - 0.35, 0.1, 16);
  b.cylinder('fresh_water', POOL.u, rim + 0.09, POOL.v, POOL.r - 0.4, POOL.r - 0.4, 0.02, 16);
  b.solid(POOL.u, (foot + rim) / 2, POOL.v, POOL.r * 1.6, rim - foot, POOL.r * 1.6);
  for (let k = 0; k < 2; k++) {
    const v = POOL.v + POOL.r + 0.35 + k * 0.5, top = rim - (k + 1) * ((rim - ground(0, v)) / 3);
    const y0 = ground(0, v) - 0.2;
    b.box('pale_stone', 0, (y0 + top) / 2, v, 1.8, top - y0, 0.55);
  }
  for (const [u, v] of [[-1.5, -1.5], [1.2, -0.6], [0.4, -2.6]] as const) b.steam.push(b.world(POOL.u + u, rim + 0.4, POOL.v + v));

  // --- The spring itself: boulders at the back of the pool, the water spilling from among them. ---
  for (let k = 0; k < 5; k++) {
    const a = Math.PI + (k - 2) * 0.32, r = POOL.r + 0.3 + rand() * 0.5, u = POOL.u + Math.sin(a) * r, v = POOL.v + Math.cos(a) * r;
    const h = 0.9 + rand() * 0.9, y = ground(u, v);
    b.cylinder('basalt_rock_face', u, y + h / 2 - 0.2, v, 0.45 + rand() * 0.3, 0.75 + rand() * 0.3, h + 0.4, 7);
  }
  b.box('fresh_water', POOL.u, rim + 0.35, POOL.v - POOL.r + 0.2, 0.5, 0.7, 0.04, { x: 0.3 });

  // --- The pavilion: four posts, an azure awning, two cots, bowls on a low table, herbs hung from its rail. ---
  const py = Math.max(ground(PAV.u - PAV.w / 2, PAV.v - PAV.d / 2), ground(PAV.u + PAV.w / 2, PAV.v + PAV.d / 2), ground(PAV.u, PAV.v)) + 0.1;
  const pfoot = Math.min(ground(PAV.u - PAV.w / 2, PAV.v + PAV.d / 2), ground(PAV.u + PAV.w / 2, PAV.v - PAV.d / 2), ground(PAV.u, PAV.v)) - 0.3;
  b.box('worn_flagstones', PAV.u, (pfoot + py) / 2, PAV.v, PAV.w + 0.4, py - pfoot, PAV.d + 0.4);
  for (const du of [-1, 1]) for (const dv of [-1, 1]) b.box('raw_timber', PAV.u + du * (PAV.w / 2 - 0.1), py + 1.2, PAV.v + dv * (PAV.d / 2 - 0.1), 0.14, 2.4, 0.14);
  b.box('indigo_cloth', PAV.u, py + 2.45, PAV.v, PAV.w + 0.5, 0.05, PAV.d + 0.5, { x: 0.06 });
  for (const dv of [-1, 1]) b.box('indigo_cloth', PAV.u, py + 2.3, PAV.v + dv * (PAV.d / 2 + 0.25), PAV.w + 0.5, 0.3, 0.03);
  b.box('raw_timber', PAV.u, py + 2.15, PAV.v - PAV.d / 2 + 0.1, PAV.w - 0.2, 0.06, 0.06);
  for (let k = 0; k < 7; k++) b.box('moss', PAV.u - PAV.w / 2 + 0.6 + k * 0.62, py + 1.9, PAV.v - PAV.d / 2 + 0.1, 0.16, 0.4, 0.12);
  for (const du of [-1.3, 1.1]) {
    b.box('raw_timber', PAV.u + du, py + 0.35, PAV.v - 0.2, 0.9, 0.08, 2.0);
    b.box('ash_plaster', PAV.u + du, py + 0.45, PAV.v - 0.2, 0.8, 0.12, 1.9);
    for (const e of [-0.9, 0.9]) b.box('charred_timber_beams', PAV.u + du, py + 0.16, PAV.v - 0.2 + e, 0.8, 0.32, 0.08);
  }
  b.box('raw_timber', PAV.u - 0.1, py + 0.28, PAV.v + 1.2, 0.7, 0.06, 0.5);
  for (let k = 0; k < 3; k++) b.cylinder(k === 1 ? 'terracotta' : 'pale_stone', PAV.u - 0.35 + k * 0.25, py + 0.36, PAV.v + 1.2, 0.09, 0.06, 0.1, 8);
  lantern(b, PAV.u + PAV.w / 2 - 0.1, py + 1.8, PAV.v + PAV.d / 2 + 0.1);
  b.solid(PAV.u, (pfoot + py) / 2, PAV.v, PAV.w + 0.4, py - pfoot, PAV.d + 0.4);
  b.solid(PAV.u, py + 2.4, PAV.v, PAV.w + 0.5, 0.1, PAV.d + 0.5);

  // --- The herb rack: an A-frame with bundles hung along its bars. ---
  { const y = ground(RACK.u, RACK.v);
    for (const du of [-1.4, 1.4]) for (const dv of [-1, 1]) b.box('charred_timber_beams', RACK.u + du, y + 0.85, RACK.v + dv * 0.35, 0.08, 1.8, 0.08, { x: -dv * 0.22 });
    for (const h of [1.65, 1.1]) {
      b.box('raw_timber', RACK.u, y + h, RACK.v, 3, 0.05, 0.05);
      for (let k = 0; k < 6; k++) b.box(rand() < 0.7 ? 'moss' : 'terracotta', RACK.u - 1.2 + k * 0.48, y + h - 0.22, RACK.v, 0.14, 0.36, 0.12);
    }
    b.solid(RACK.u, y + 0.85, RACK.v, 3, 1.7, 0.8); }

  // --- The healer at the pavilion, an attendant by the pool, a visitor come to be healed. ---
  b.post('keeper', PAV.u - 0.2, PAV.v + PAV.d / 2 + 0.9, Math.PI, ground(PAV.u - 0.2, PAV.v + PAV.d / 2 + 0.9));
  b.post('crew', 2.2, POOL.v + POOL.r + 1.4, -Math.PI / 2, ground(2.2, POOL.v + POOL.r + 1.4));
  b.post('porter', -2.5, 7, Math.PI, ground(-2.5, 7));
  b.at(0, 0, 0);
}
