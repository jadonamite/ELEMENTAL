import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Bloomery } from '../../../shared/src/world/atlas/bloomeries.js';
import { seeded, WorldBuilder } from './builder.js';
import { parkedCart, sack, timberStack } from './street.js';

/**
 * One of IGNIS's bloomeries (shared/src/world/atlas/bloomeries.ts), an iron burners' works out in the open country: a
 * clay shaft furnace on a stone hearth, its mouth glowing, leather bellows at its side; a timber shed over the anvil
 * and quench trough; two charcoal clamps under their sooty turf; heaps of red ore and black slag; stacked wood for the
 * clamps, a cart and sacks; the smith at the anvil and the burners at their work. The furnace's mouth looks along the
 * bloomery's yaw.
 */

/** The furnace: its middle in the bloomery's frame, its foot and top radius and height. */
export const FURNACE = { z: -2, r0: 1.35, r1: 0.75, h: 3.6 } as const;

export function buildBloomery(b: WorldBuilder, t: Bloomery): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (x: number, z: number): [number, number] => [t.x + x * c + z * s, t.z - x * s + z * c];
  const ground = (x: number, z: number): number => { const [wx, wz] = world(x, z); return worldGround(wx, wz).y; };
  const lowAround = (x: number, z: number, r: number): number => {
    let lo = ground(x, z);
    for (let k = 0; k < 8; k++) lo = Math.min(lo, ground(x + Math.sin(k) * r, z + Math.cos(k) * r));
    return lo;
  };
  b.at(t.x, t.z, t.yaw, 0);

  // --- The furnace: a stone hearth, a tapering clay shaft banded with iron, its mouth glowing. ---
  {
    const z = FURNACE.z, low = lowAround(0, z, 1.9) - 0.3, F = ground(0, z) + 0.5;
    b.cylinder('ashlar_stone_blocks', 0, (low + F) / 2, z, 1.75, 1.9, F - low, 10);
    b.cylinder('terracotta', 0, F + FURNACE.h / 2, z, FURNACE.r1, FURNACE.r0, FURNACE.h, 12);
    for (const h of [0.9, 2.2, 3.3]) {
      const r = FURNACE.r0 + (FURNACE.r1 - FURNACE.r0) * (h / FURNACE.h) + 0.03;
      b.cylinder('blackened_rusted_iron', 0, F + h, z, r, r, 0.12, 12);
    }
    b.cylinder('basalt_rock_face', 0, F + FURNACE.h + 0.05, z, FURNACE.r1 + 0.1, FURNACE.r1 + 0.1, 0.12, 12);
    b.chimneys.push(b.world(0, F + FURNACE.h + 0.3, z));
    // The mouth at its foot, glowing, and the bloom's bed of slag before it.
    b.box('forge', 0, F + 0.45, z + FURNACE.r0 - 0.08, 0.62, 0.55, 0.06);
    b.box('basalt_rock_face', 0, F + 0.06, z + FURNACE.r0 + 0.55, 1.2, 0.12, 0.9);
    b.light(0, F + 0.6, z + FURNACE.r0 + 0.6, 0xff7a2a, 1.6, 8, 0.4);
    b.solid(0, (low + F + FURNACE.h) / 2, z, 2.4, F + FURNACE.h - low, 2.4);
    // The bellows on a timber frame at its side, their pipe into the shaft.
    const bx = 1.9;
    for (const dz of [-0.5, 0.5]) b.box('raw_timber', bx, F + 0.3, z + dz, 0.9, 0.6, 0.12);
    b.box('charred_timber_beams', bx, F + 0.72, z, 1.1, 0.24, 1.1, { z: 0.12 });
    b.box('charred_timber_beams', bx, F + 0.86, z, 1.0, 0.06, 0.9, { z: -0.08 });
    b.box('blackened_rusted_iron', bx - 0.85, F + 0.7, z, 0.7, 0.14, 0.14);
  }

  // --- The shed over the anvil, the quench trough beside it. ---
  {
    const sx = -5.2, sz = -1, w = 4.4, d = 3.6, y = ground(sx, sz), lo = lowAround(sx, sz, 2.6);
    b.box('ashlar_stone_blocks', sx, (lo + y + 0.15) / 2, sz, w + 0.4, y + 0.15 - lo, d + 0.4);
    const posts: Array<[number, number, number]> = [[-w / 2, -d / 2, 2.9], [w / 2, -d / 2, 2.9], [-w / 2, d / 2, 2.4], [w / 2, d / 2, 2.4]];
    for (const [px, pz, h] of posts) {
      b.box('charred_timber_beams', sx + px, y + h / 2, sz + pz, 0.18, h, 0.18);
      b.solid(sx + px, y + h / 2, sz + pz, 0.18, h, 0.18);
    }
    b.box('roof_tile_charcoal', sx, y + 2.75, sz, w + 0.9, 0.12, d + 0.9, { x: -Math.atan2(0.5, d) });
    b.box('charred_timber_beams', sx, y + 2.55, sz + d / 2, w + 0.3, 0.14, 0.14);
    b.box('charred_timber_beams', sx, y + 3.0, sz - d / 2, w + 0.3, 0.14, 0.14);
    b.prop('anvil', sx + 0.4, sz + 0.3, rand() * 0.6 - 0.3, 1.1, y + 0.15);
    b.solid(sx + 0.4, y + 0.55, sz + 0.3, 0.9, 0.8, 0.5);
    // The quench trough, dark with water.
    b.box('charred_timber_beams', sx - 1.4, y + 0.45, sz + 0.2, 0.7, 0.6, 1.6);
    b.box('basalt_rock_face', sx - 1.4, y + 0.74, sz + 0.2, 0.56, 0.02, 1.46);
    // Blooms and bars by the back wall.
    for (let k = 0; k < 4; k++) b.box('blackened_rusted_iron', sx - 1 + k * 0.55, y + 0.3, sz - d / 2 + 0.5, 0.4, 0.3 - k * 0.04, 0.4, { y: rand() });
    b.light(sx, y + 2.3, sz + d / 2 - 0.2, 0xffb060, 0.8, 6, 0.2);
    b.post('smith', sx + 0.4, sz + 1.2, Math.PI, y + 0.15);
  }

  // --- Two charcoal clamps: low domes of sooty turf, one opened at its side. ---
  for (const [cx, cz, r] of [[7.2, -3.6, 2.6], [6.4, 3.4, 2.1]] as const) {
    const y = lowAround(cx, cz, r) - 0.15;
    const top = ground(cx, cz) + r * 0.62;
    const tiers = 4;
    for (let k = 0; k < tiers; k++) {
      const f0 = k / tiers, f1 = (k + 1) / tiers;
      const h0 = y + (top - y) * f0, h1 = y + (top - y) * f1;
      b.cylinder('ash_cinder_ground', cx, (h0 + h1) / 2, cz, r * Math.cos(f1 * 1.25), r * Math.cos(f0 * 1.25), h1 - h0, 12);
    }
    b.solid(cx, (y + top) / 2, cz, r * 1.4, top - y, r * 1.4);
    // Stakes left round its foot.
    for (let k = 0; k < 5; k++) {
      const a = rand() * Math.PI * 2;
      b.box('charred_timber_beams', cx + Math.sin(a) * (r + 0.3), ground(cx, cz) + 0.4, cz + Math.cos(a) * (r + 0.3), 0.08, 0.8, 0.08, { x: 0.2, y: a });
    }
  }

  // --- Heaps: red ore by the furnace, black slag beyond it. ---
  const heap = (hx: number, hz: number, surface: 'blackened_rusted_iron' | 'basalt_rock_face', n: number, r: number): void => {
    const y = ground(hx, hz);
    for (let k = 0; k < n; k++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r, sz = 0.35 + rand() * 0.4;
      const h = (1 - d / r) * r * 0.5;
      b.box(surface, hx + Math.sin(a) * d, y + h + sz * 0.3, hz + Math.cos(a) * d, sz, sz * 0.8, sz, { x: rand(), y: rand() * 3, z: rand() });
    }
    b.box(surface, hx, y + r * 0.18, hz, r * 1.1, r * 0.4, r * 1.1, { y: rand() * 3 });
    b.solid(hx, y + r * 0.25, hz, r * 1.2, r * 0.5, r * 1.2);
  };
  heap(-2.4, 4.6, 'blackened_rusted_iron', 26, 1.7);
  heap(3.4, 6.4, 'basalt_rock_face', 30, 2.1);

  // --- Wood for the clamps, a cart and sacks of charcoal. ---
  b.at(0, 0, 0);
  for (const [x, z] of [[10.5, 0], [9.6, -8]] as const) {
    const [wx, wz] = world(x, z);
    b.at(0, 0, 0, worldGround(wx, wz).y);
    timberStack(b, wx, wz, t.yaw + Math.PI / 2, rand);
  }
  {
    const [wx, wz] = world(-1.2, 8.5);
    parkedCart(b, wx, wz, worldGround(wx, wz).y, t.yaw + 0.6 + rand(), rand);
    for (let k = 0; k < 3; k++) {
      const [sx, sz] = world(1.6 + k * 0.6, -6.2 + rand() * 0.4);
      sack(b, sx, sz, worldGround(sx, sz).y, rand);
    }
  }

  // --- The burners: one tending the furnace, one at the clamps, one at the ore. ---
  b.at(t.x, t.z, t.yaw, 0);
  b.post('porter', 1.2, FURNACE.z + 2.4, Math.PI + 0.4, ground(1.2, FURNACE.z + 2.4));
  b.post('porter', 4.2, 0, Math.PI / 2, ground(4.2, 0));
  b.post('porter', -1.2, 3, Math.PI, ground(-1.2, 3));
  b.at(0, 0, 0);
}

/** Every bloomery as it reads from afar: the furnace's shaft and the clamps' domes as plain shapes, inside the near build. */
export function buildFarBloomeries(b: WorldBuilder, all: readonly Bloomery[]): void {
  for (const t of all) {
    const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
    const ground = (x: number, z: number): number => worldGround(t.x + x * c + z * s, t.z - x * s + z * c).y;
    b.at(t.x, t.z, t.yaw, 0);
    // The same floor the near furnace stands on, so the far shaft stays inside it.
    const F = ground(0, FURNACE.z) + 0.5;
    b.cylinder('terracotta', 0, F + FURNACE.h / 2 - 0.3, FURNACE.z, FURNACE.r1 - 0.08, FURNACE.r0 - 0.08, FURNACE.h - 0.4, 8);
    const cy = ground(7.2, -3.6);
    b.cylinder('ash_cinder_ground', 7.2, cy + 0.5, -3.6, 0.9, 2.2, 1.0, 8);
  }
}
