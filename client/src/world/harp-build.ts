import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { HARP_DECK, type Harp } from '../../../shared/src/world/atlas/harps.js';
import { seeded, type WorldBuilder } from './builder.js';
import { lantern } from './style-kit.js';

/**
 * One of AURA's wind harps (shared/src/world/atlas/harps.ts): a timber deck run out downhill from a stone sill on
 * the slope, standing on braced stilts where the ground falls away, railed along its sides, and at its far end a tall
 * frame of pale posts strung with wires over a sounding box, pale streamers flying from its posts so the wind can be
 * seen as well as heard. A bench and a lantern at the deck's root, flagstones on the landing behind it, the keeper out
 * on the deck and a walker on the landing. In the harp's frame the deck runs out along +z from its root at the origin.
 */
export function buildHarp(b: WorldBuilder, t: Harp): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const ground = (u: number, v: number): number => worldGround(t.x + u * c + v * s, t.z - u * s + v * c).y;
  b.at(t.x, t.z, t.yaw, 0);
  const OUT = HARP_DECK.out, W = HARP_DECK.wide, D = t.y + 0.35, back = -0.8, mid = (OUT + back) / 2, len = OUT - back;

  // --- The landing behind the root: flagstones following the ground, and the stone sill the deck rests on. ---
  for (const u of [-1.6, 0, 1.6]) for (const v of [-1.6, -3]) {
    const y = ground(u, v);
    b.box('worn_flagstones', u, y - 0.08, v, 1.5, 0.2, 1.4, { y: rand() * 0.1 - 0.05 });
  }
  const sillFoot = Math.min(ground(-W / 2, back), ground(W / 2, back), ground(0, 0.4)) - 0.4;
  b.box('pale_stone', 0, (sillFoot + D - 0.12) / 2, back + 0.6, W + 0.4, D - 0.12 - sillFoot, 1.2);
  b.solid(0, (sillFoot + D - 0.12) / 2, back + 0.6, W + 0.4, D - 0.12 - sillFoot, 1.2);

  // --- The deck: planks on three joists, out over the fall. ---
  b.box('raw_timber', 0, D - 0.06, mid, W, 0.12, len);
  for (let v = back + 0.3; v < OUT; v += 0.9) b.box('charred_timber_beams', 0, D - 0.005, v, W, 0.01, 0.04);
  for (const u of [-W / 2 + 0.3, 0, W / 2 - 0.3]) b.box('charred_timber_beams', u, D - 0.22, mid + 0.3, 0.18, 0.2, len - 0.6);
  b.solid(0, D - 0.15, mid, W, 0.3, len);

  // --- The stilts where the ground falls away, braced across and back to the sill. ---
  for (const v of [2.6, OUT - 0.3]) {
    for (const u of [-W / 2 + 0.3, W / 2 - 0.3]) {
      const gy = ground(u, v) - 0.3, h = D - 0.3 - gy;
      if (h < 0.3) continue;
      b.cylinder('charred_timber_beams', u, gy + h / 2, v, 0.11, 0.14, h, 7);
      b.cylinder('pale_stone', u, gy + 0.2, v, 0.24, 0.28, 0.4, 7);
    }
    const low = Math.min(ground(-W / 2 + 0.3, v), ground(W / 2 - 0.3, v));
    const by = (low + D - 0.3) / 2;
    if (D - 0.3 - low > 1.2) {
      b.box('raw_timber', 0, by, v, W - 0.5, 0.1, 0.08, { z: 0.45 });
      b.box('raw_timber', 0, by, v, W - 0.5, 0.1, 0.08, { z: -0.45 });
    }
  }

  // --- The rails along the sides. ---
  for (const side of [-1, 1]) {
    const u = side * (W / 2 - 0.06);
    for (let v = 0.2; v <= OUT - 1; v += 1.6) b.box('charred_timber_beams', u, D + 0.5, v, 0.09, 1.0, 0.09);
    b.box('raw_timber', u, D + 1.0, (0.2 + OUT - 0.8) / 2, 0.1, 0.08, OUT - 0.6);
    b.box('raw_timber', u, D + 0.55, (0.2 + OUT - 0.8) / 2, 0.05, 0.05, OUT - 0.6);
    b.solid(u, D + 0.5, (0.2 + OUT - 0.8) / 2, 0.12, 1.0, OUT - 0.6);
  }

  // --- The harp: two pale posts, a top beam, the sounding box and the wires between, streamers off the posts. ---
  const hv = OUT - 0.45, HH = 5.4, span = 3.6;
  for (const side of [-1, 1]) {
    const u = side * span / 2;
    b.box('pale_stone', u, D + HH / 2, hv, 0.28, HH, 0.28);
    b.cylinder('gold_trim', u, D + HH + 0.2, hv, 0.02, 0.16, 0.4, 6);
    for (let k = 0; k < 3; k++) {
      const L = 1.6 + rand() * 1.4, y = D + HH - 0.3 - k * 0.32;
      b.box(k % 2 ? 'sail_cloth' : 'indigo_cloth', u + side * (L / 2 + 0.14), y, hv, L, 0.16 - k * 0.03, 0.02, { z: side * (0.06 + rand() * 0.1) });
    }
  }
  b.box('pale_stone', 0, D + HH - 0.12, hv, span + 0.4, 0.24, 0.3);
  b.box('raw_timber', 0, D + 0.45, hv, span - 0.28, 0.9, 0.42);
  b.box('charred_timber_beams', 0, D + 0.92, hv, span - 0.2, 0.06, 0.46);
  for (let k = 0; k < 11; k++) {
    const u = -span / 2 + 0.35 + (k * (span - 0.7)) / 10;
    b.box('gold_trim', u, D + (0.95 + HH - 0.24) / 2, hv, 0.012, HH - 0.24 - 0.95, 0.012);
  }
  b.solid(0, D + HH / 2, hv, span + 0.3, HH, 0.4);

  // --- A bench at the root, the lantern on a post by it. ---
  b.box('raw_timber', -0.8, D + 0.45, 0.5, 2.2, 0.08, 0.45);
  for (const u of [-1.7, 0.1]) b.box('charred_timber_beams', u, D + 0.21, 0.5, 0.1, 0.42, 0.35);
  b.box('charred_timber_beams', 1.6, D + 1.1, 0.25, 0.1, 2.2, 0.1);
  lantern(b, 1.6, D + 1.75, 0.45);

  // --- The keeper out on the deck by the wires; a walker on the landing. ---
  b.post('keeper', 1, OUT - 2, Math.PI, D);
  b.post('porter', -1.2, -2.4, 0, ground(-1.2, -2.4));
  b.at(0, 0, 0);
}
