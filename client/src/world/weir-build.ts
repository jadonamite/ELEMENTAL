import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Weir } from '../../../shared/src/world/atlas/weirs.js';
import { seeded, type WorldBuilder } from './builder.js';
import { basket, sack } from './street.js';
import { boat } from './wilds-city.js';

/**
 * One of the delta's fish weirs (shared/src/world/atlas/weirs.ts): a fence of stakes and wattle run out from the low
 * bank into the river, the round trap at its end where the fish are turned, a punt tied to a mooring post beside it,
 * and ashore the fisher's lean-to, a drying rack hung with the catch and a net, baskets and sacks, the fisher at the
 * fence's root and a hand at the rack. In the bank point's frame the fence runs out along +z.
 */
export function buildWeir(b: WorldBuilder, w: Weir): void {
  const rand = seeded(w.seed);
  const c = Math.cos(w.yaw), s = Math.sin(w.yaw);
  const world = (u: number, v: number): { x: number; z: number } => ({ x: w.x + u * c + v * s, z: w.z - u * s + v * c });
  const groundAt = (u: number, v: number): number => { const p = world(u, v); return worldGround(p.x, p.z).y; };
  const frame = (): void => { b.at(w.x, w.z, w.yaw, 0); };
  const top = w.y + 0.9;
  frame();

  // --- The fence: stakes out from the water's edge, wattle woven between them above the stream. ---
  const root = w.shore - 1.5, end = w.shore + w.reach;
  let low = top;
  for (let v = root; v <= end + 0.01; v += 1.1) {
    const u = (rand() - 0.5) * 0.12, bed = groundAt(u, v), h = top + rand() * 0.25 - bed;
    low = Math.min(low, bed);
    b.cylinder('charred_timber_beams', u, bed + h / 2, v, 0.06, 0.08, h, 6);
  }
  const fenceLen = end - root;
  b.box('raw_timber', 0, w.y + 0.25, (root + end) / 2, 0.08, 0.8, fenceLen);
  for (const h of [w.y + 0.05, w.y + 0.45, w.y + 0.8]) b.box('charred_timber_beams', 0.05, h, (root + end) / 2, 0.04, 0.05, fenceLen);
  b.solid(0, (low + top) / 2, (root + end) / 2, 0.3, top - low, fenceLen);

  // --- The trap at the fence's end: a ring of stakes and wattle, open on the bank side, a basket trap in its mouth. ---
  const R = 1.8, tv = end + R;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    // The ring is open toward the fence (a near pi), where the fish are led in.
    if (Math.abs(Math.cos(a) + 1) < 0.15) continue;
    const u = Math.sin(a) * R, v = tv + Math.cos(a) * R, bed = groundAt(u, v), h = top - bed;
    b.cylinder('charred_timber_beams', u, bed + h / 2, v, 0.06, 0.08, h, 6);
    const a2 = a + Math.PI / 12, len = 2 * R * Math.sin(Math.PI / 12) + 0.1;
    b.at(world(Math.sin(a2) * R, tv + Math.cos(a2) * R).x, world(Math.sin(a2) * R, tv + Math.cos(a2) * R).z, w.yaw + a2 + Math.PI / 2, 0);
    if (Math.abs(Math.cos(a2) + 1) > 0.15) b.box('raw_timber', 0, w.y + 0.25, 0, len, 0.8, 0.07);
    frame();
  }
  b.solid(0, (low + top) / 2, tv, R * 2, top - low, R * 2);
  // The long basket trap lying in the ring, its float and the rope back to the top stake.
  for (let k = 0; k < 4; k++) b.cylinder('raw_timber', 0.4, w.y + 0.1, tv - 0.4 + k * 0.45, 0.42 - k * 0.08, 0.46 - k * 0.08, 0.4, 10);
  b.cylinder('pale_stone', -0.9, w.y + 0.05, tv + 0.5, 0.16, 0.16, 0.22, 8);

  // --- The punt tied up beside the fence, its mooring post and pole. ---
  const pv = w.shore + Math.min(5, w.reach * 0.45), pu = 2.3;
  const pp = world(pu, pv);
  boat(b, pp.x, pp.z, w.yaw + (rand() - 0.5) * 0.1, w.y, 5.2 + rand() * 0.8, rand);
  frame();
  const mv = pv - 2.2, mbed = groundAt(1.2, mv);
  b.cylinder('charred_timber_beams', 1.2, (mbed + top + 0.4) / 2, mv, 0.1, 0.12, top + 0.4 - mbed, 7);
  b.box('raw_timber', pu + 0.6, w.y + 0.9, pv, 0.06, 0.06, 6.5, { x: -0.18 });

  // --- Ashore: the fisher's lean-to, the drying rack with the catch, a net hung up, baskets and sacks. ---
  const su = -6.5, sv = -5.5, sy = groundAt(su, sv);
  for (const [du, dv, h] of [[-1.6, -1.2, 2.5], [1.6, -1.2, 2.5], [-1.6, 1.3, 1.8], [1.6, 1.3, 1.8]] as const) {
    b.cylinder('raw_timber', su + du, sy + h / 2, sv + dv, 0.07, 0.09, h, 6);
  }
  b.box('roof_tile_charcoal', su, sy + 2.2, sv + 0.05, 3.8, 0.12, 3.2, { x: 0.22 });
  b.box('raw_timber', su, sy + 0.45, sv - 0.6, 2.8, 0.08, 1.1);
  for (const du of [-1.2, 1.2]) b.box('raw_timber', su + du, sy + 0.22, sv - 0.6, 0.1, 0.44, 1);
  b.solid(su, sy + 1.2, sv, 3.4, 2.4, 2.8);

  const ru = 4.5, rv = -6, ry = groundAt(ru, rv);
  for (const side of [-1, 1]) for (const e of [-1, 1]) b.cylinder('raw_timber', ru + side * 1.6, ry + 0.8, rv + e * 0.6, 0.05, 0.06, 1.6, 6);
  for (const h of [1.0, 1.45]) {
    b.box('raw_timber', ru, ry + h, rv, 3.4, 0.05, 1.3);
    for (let k = -1.3; k <= 1.3; k += 0.36) b.box('pale_stone', ru + k, ry + h + 0.05, rv + (rand() - 0.5) * 0.3, 0.11, 0.04, 0.45);
  }
  b.solid(ru, ry + 0.8, rv, 3.4, 1.6, 1.4);
  const nu = 0.5, nv = -9.5, ny = groundAt(nu, nv);
  for (const side of [-1, 1]) b.cylinder('raw_timber', nu + side * 1.7, ny + 1.1, nv, 0.06, 0.08, 2.3, 6);
  b.box('raw_timber', nu, ny + 2.2, nv, 3.6, 0.08, 0.08);
  b.box('indigo_cloth', nu, ny + 1.4, nv, 3.2, 1.5, 0.04, { x: 0.06 });
  b.solid(nu, ny + 1.1, nv, 3.6, 2.2, 0.3);
  for (let k = 0; k < 3; k++) { const u = -2.5 - k * 0.6, v = -2.2 - (k % 2) * 0.5; basket(b, u, v, groundAt(u, v), rand); }
  b.at(0, 0, 0);
  for (let k = 0; k < 2; k++) { const p = world(-4 - k * 0.6, -8.5); sack(b, p.x, p.z, worldGround(p.x, p.z).y, rand); }

  // --- The fisher at the fence's root, looking out over it; a hand at the rack. ---
  frame();
  const fv = Math.max(-1, root - 1.5);
  b.post('crew', -0.9, fv, 0, groundAt(-0.9, fv));
  b.post('porter', ru, rv - 1.4, 0, groundAt(ru, rv - 1.4));
  b.at(0, 0, 0);
}
