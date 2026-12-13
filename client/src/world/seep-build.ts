import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Seep } from '../../../shared/src/world/atlas/seeps.js';
import { seeded, type WorldBuilder } from './builder.js';

/** The rope of stakes and chain across the seep's top, and the slag-picker's heap beside the cracks, in its frame. */
const CHAIN = { v: -7.5, us: [-6, -3, 0, 3, 6] as const }, HEAP = { u: 6.2, v: -3.2 };

/**
 * One of IGNIS's lava seeps (shared/src/world/atlas/seeps.ts): a fan of cooled black crust spreading down the slope,
 * three cracks wandering down it with the fire showing through them and steam rising off them, basalt slabs heaved up
 * round the edge, a row of iron stakes and a chain across the top to keep the careless off, a heap of glassy clinker
 * with a basket and a rake beside it, a slag-picker at the heap and a carrier waiting above the chain. In the seep's
 * frame the slope falls along +z.
 */
export function buildSeep(b: WorldBuilder, t: Seep): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const place = (u: number, v: number, turn = 0, sink = 0): void => { const [x, z] = world(u, v); b.at(x, z, t.yaw + turn, ground(u, v) - sink); };

  // --- The crust: cooled black slabs fanning out down the slope, each laid on the ground where it lies. ---
  for (let v = -5; v <= 10; v += 2.2) {
    const half = 2.5 + (v + 5) * 0.32;
    for (let u = -half; u <= half; u += 2.3) {
      const pu = u + (rand() - 0.5) * 0.8, pv = v + (rand() - 0.5) * 0.8;
      if (Math.hypot(pu, pv) > 11.5) continue;
      place(pu, pv, rand() * Math.PI, 0.22);
      b.box('cooled_lava_crust', 0, 0, 0, 2.7 + rand() * 0.6, 0.5, 2.6 + rand() * 0.6, { x: (rand() - 0.5) * 0.12, z: (rand() - 0.5) * 0.12 });
    }
  }

  // --- The cracks: three wandering seams running down the crust, the fire bright in each, lipped with rock. ---
  const vents: Array<[number, number]> = [];
  for (const start of [-2.2, 0.3, 2.6]) {
    let u = start, v = -4 + rand() * 1.5, heading = (rand() - 0.5) * 0.5 + start * 0.08;
    const steps = 7 + Math.floor(rand() * 4);
    for (let k = 0; k < steps; k++) {
      const len = 1.1, nu = u + Math.sin(heading) * len, nv = v + Math.cos(heading) * len;
      if (Math.hypot(nu, nv) > 10.5) break;
      const mu = (u + nu) / 2, mv = (v + nv) / 2, width = 0.22 + (1 - k / steps) * 0.25;
      place(mu, mv, heading, 0);
      b.box('lava', 0, 0.06, 0, width, 0.06, len + 0.12);
      b.box('basalt_rock_face', -width / 2 - 0.14, 0.1, 0, 0.26, 0.24, len + 0.2, { z: 0.25 });
      b.box('basalt_rock_face', width / 2 + 0.14, 0.1, 0, 0.26, 0.24, len + 0.2, { z: -0.25 });
      if (k % 3 === 1) vents.push([mu, mv]);
      u = nu; v = nv; heading += (rand() - 0.5) * 0.7;
    }
  }
  // Steam off the vents, and the fire's glow on the crust round them.
  for (const [u, v] of vents.slice(0, 5)) { place(u, v); b.steam.push(b.world(0, 0.4, 0)); }
  for (const i of new Set([0, Math.floor(vents.length / 2)])) {
    const at = vents[i];
    if (!at) continue;
    place(at[0], at[1]); b.light(0, 1.2, 0, 0xff5a1a, 18, 10, 0.35);
  }

  // --- Basalt slabs heaved up round the edge, leaning out. ---
  for (let k = 0; k < 7; k++) {
    const a = (k / 7) * Math.PI * 2 + rand() * 0.4, r = 9.5 + rand() * 1.5, u = Math.sin(a) * r, v = Math.cos(a) * r;
    if (Math.abs(u) < 7.5 && v < -6) continue;  // The top is the chain's: leave it open.
    const w = 1.4 + rand() * 1, h = 0.9 + rand() * 1, d = 0.8 + rand() * 0.6;
    place(u, v, a, 0.3);
    b.box('basalt_rock_face', 0, h / 2, 0, w, h, d, { x: 0.18 + rand() * 0.15 });
    b.solid(0, h / 2, 0, w, h, d);
  }

  // --- Iron stakes along the top with a chain hung between them. ---
  for (let i = 0; i < CHAIN.us.length; i++) {
    const u = CHAIN.us[i]!, y = ground(u, CHAIN.v);
    place(u, CHAIN.v);
    b.cylinder('blackened_rusted_iron', 0, 0.55, 0, 0.04, 0.05, 1.1, 6);
    b.cylinder('blackened_rusted_iron', 0, 1.12, 0, 0.07, 0.07, 0.06, 6);
    b.solid(0, 0.55, 0, 0.12, 1.1, 0.12);
    if (i === 0) continue;
    const u0 = CHAIN.us[i - 1]!, y0 = ground(u0, CHAIN.v);
    b.at(...world((u + u0) / 2, CHAIN.v), t.yaw, (y + y0) / 2);
    const rise = y - y0;
    b.box('blackened_rusted_iron', 0, 0.9, 0, 3, 0.035, 0.035, { z: Math.atan2(rise, 3) });
    b.box('blackened_rusted_iron', 0, 0.72, 0, 1.4, 0.03, 0.03, { z: Math.atan2(rise, 3) });
  }
  // A warning plate on the middle stake, crimson on black.
  place(0, CHAIN.v);
  b.box('blackened_rusted_iron', 0, 0.85, 0.07, 0.42, 0.3, 0.02);
  b.box('red_lacquer', 0, 0.85, 0.085, 0.3, 0.18, 0.01);

  // --- The slag-picker's heap of glassy clinker, a basket of it and a rake. ---
  place(HEAP.u, HEAP.v, rand(), 0.15);
  for (let k = 0; k < 6; k++) {
    const a = k * 1.1, r = k ? 0.55 : 0;
    b.box('cooled_lava_crust', Math.sin(a) * r, 0.25 + (k ? 0 : 0.2), Math.cos(a) * r, 0.7, 0.5, 0.7, { y: a, x: 0.2 });
  }
  b.box('blackened_rusted_iron', 0.2, 0.8, 0.1, 0.4, 0.3, 0.35, { y: 0.6, z: 0.3 });
  b.solid(0, 0.4, 0, 1.8, 0.8, 1.8);
  place(HEAP.u - 1.6, HEAP.v + 0.6);
  b.cylinder('raw_timber', 0, 0.28, 0, 0.32, 0.24, 0.55, 10, true);
  b.cylinder('cooled_lava_crust', 0, 0.5, 0, 0.29, 0.29, 0.06, 10);
  place(HEAP.u + 1.2, HEAP.v + 1.1, 0.4);
  b.box('raw_timber', 0, 0.05, 0, 0.05, 0.05, 1.8, { x: 0.05 });
  b.box('blackened_rusted_iron', 0, 0.06, 0.92, 0.5, 0.04, 0.08);

  // --- The slag-picker at the heap, looking down at the cracks, and the carrier above the chain. ---
  b.at(t.x, t.z, t.yaw, 0);
  b.post('crew', HEAP.u - 1.2, HEAP.v - 0.6, -Math.PI / 2, ground(HEAP.u - 1.2, HEAP.v - 0.6));
  b.post('porter', -3.5, CHAIN.v - 2.5, 0, ground(-3.5, CHAIN.v - 2.5));
}
