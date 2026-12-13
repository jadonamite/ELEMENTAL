import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Clamp } from '../../../shared/src/world/atlas/charcoal.js';
import { seeded, type WorldBuilder } from './builder.js';
import { sack, timberStack } from './street.js';

/** The smouldering clamp and the half-raised stack, in the camp's frame; how wide each is at its foot. */
const BURNING = { x: -3.5, z: 1.5, r: 3.2 }, RAISING = { x: 4.5, z: 2.5, r: 2.6 };

/**
 * One of IGNIS's charcoal burners' camps (shared/src/world/atlas/charcoal.ts): a clamp smouldering under its skin of
 * earth and ash, its vents glowing, a second stack of billets half raised round its centre pole, the collier's
 * conical turf hut, cordwood stacked to season, the charcoal sacked for the bloomeries, a collier tending the clamp
 * and another at the stacks. Built in the camp's frame.
 */
export function buildClamp(b: WorldBuilder, t: Clamp): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const frame = (): void => { b.at(t.x, t.z, t.yaw, 0); };
  frame();

  // --- The burning clamp: a low dome of earth and ash in rings, its vents glowing, a ladder against it. ---
  const by = Math.min(ground(BURNING.x, BURNING.z), ground(BURNING.x - BURNING.r, BURNING.z), ground(BURNING.x + BURNING.r, BURNING.z)) - 0.1;
  const rings: Array<[number, number]> = [[1, 0.55], [0.86, 0.5], [0.66, 0.45], [0.4, 0.35]];
  let y = by;
  for (const [f, h] of rings) {
    b.cylinder('ash_cinder_ground', BURNING.x, y + h / 2, BURNING.z, BURNING.r * f * 0.92, BURNING.r * f, h, 14);
    y += h;
  }
  b.cylinder('cooled_lava_crust', BURNING.x, y + 0.05, BURNING.z, 0.35, BURNING.r * 0.4, 0.12, 10);
  b.cylinder('forge', BURNING.x, y + 0.1, BURNING.z, 0.22, 0.22, 0.06, 8);
  for (let k = 0; k < 5; k++) {
    const a = (k / 5) * Math.PI * 2 + rand(), r = BURNING.r * 0.93;
    b.box('forge', BURNING.x + Math.sin(a) * r, by + 0.3, BURNING.z + Math.cos(a) * r, 0.2, 0.14, 0.2);
  }
  b.light(BURNING.x, y + 0.6, BURNING.z, 0xff6a20, 1.1, 7, 0.5);
  // Smoke seeping from the crown and a vent.
  b.chimneys.push(b.world(BURNING.x, y + 0.3, BURNING.z), b.world(BURNING.x + BURNING.r * 0.5, by + 1.2, BURNING.z + BURNING.r * 0.4));
  b.solid(BURNING.x, by + (y - by) / 2, BURNING.z, BURNING.r * 1.6, y - by, BURNING.r * 1.6);
  b.box('raw_timber', BURNING.x + BURNING.r * 0.62, by + 1.1, BURNING.z, 0.5, 0.05, 2.4, { z: 0.6, y: Math.PI / 2 });

  // --- The stack being raised: billets leaning in a ring round the centre pole, the lower course laid. ---
  const ry = ground(RAISING.x, RAISING.z);
  b.cylinder('charred_timber_beams', RAISING.x, ry + 1.4, RAISING.z, 0.08, 0.1, 2.8, 6);
  for (let ring = 0; ring < 2; ring++) {
    const r = RAISING.r * (ring ? 0.55 : 1), n = ring ? 10 : 16, lean = ring ? 0.3 : 0.42, L = ring ? 1.7 : 1.3;
    for (let k = 0; k < n; k++) {
      if (!ring && k > n * 0.7) continue;
      const a = (k / n) * Math.PI * 2 + ring * 0.2;
      const [wx, wz] = world(RAISING.x + Math.sin(a) * r, RAISING.z + Math.cos(a) * r);
      b.at(wx, wz, t.yaw + a, ry);
      b.box(rand() < 0.5 ? 'raw_timber' : 'charred_timber_beams', 0, L / 2 * Math.cos(lean), -L / 2 * Math.sin(lean), 0.14, L, 0.14, { x: -lean });
    }
  }
  frame();
  b.solid(RAISING.x, ry + 0.8, RAISING.z, RAISING.r * 1.5, 1.6, RAISING.r * 1.5);

  // --- The collier's turf hut: a cone of poles and turf, its door toward the clamps. ---
  const hu = 0.5, hv = -7, hy = ground(hu, hv);
  b.cylinder('charred_timber_beams', hu, hy + 1.6, hv, 0.12, 2.1, 3.2, 10);
  b.cylinder('moss', hu, hy + 1.15, hv, 0.9, 2.15, 2.0, 10);
  b.box('charred_timber_beams', hu, hy + 0.7, hv + 1.75, 0.8, 1.4, 0.3);
  b.box('ash_cinder_ground', hu, hy + 0.6, hv + 1.92, 0.62, 1.2, 0.04);
  b.solid(hu, hy + 1.3, hv, 3, 2.6, 3);

  // --- Cordwood stacked to season, the charcoal sacked and baskets of it. ---
  b.at(0, 0, 0, 0);
  for (const [u, v] of [[6.5, -5], [-6, -5.5]] as const) {
    const [x, z] = world(u, v);
    b.at(0, 0, 0, worldGround(x, z).y);
    timberStack(b, x, z, t.yaw + Math.PI / 2, rand);
  }
  b.at(0, 0, 0);
  for (let k = 0; k < 5; k++) {
    const [x, z] = world(-1.8 + (k % 3) * 0.6, -2.6 - Math.floor(k / 3) * 0.6);
    sack(b, x, z, worldGround(x, z).y, rand);
  }
  frame();
  for (let k = 0; k < 3; k++) {
    const u = 2.4 + k * 0.75, v = -3, gy = ground(u, v);
    b.cylinder('raw_timber', u, gy + 0.25, v, 0.32, 0.26, 0.5, 9);
    b.cylinder('basalt_rock_face', u, gy + 0.48, v, 0.28, 0.28, 0.08, 9);
  }
  // A rake and a shovel leaning on the hut.
  b.box('raw_timber', hu + 1.9, hy + 0.9, hv + 0.6, 0.05, 1.8, 0.05, { z: 0.25 });
  b.box('raw_timber', hu + 2.1, hy + 0.85, hv - 0.4, 0.05, 1.7, 0.05, { z: 0.3 });

  // --- The colliers: one tending the clamp, one at the stacks. ---
  b.post('crew', BURNING.x + BURNING.r + 1.1, BURNING.z - 0.6, -Math.PI / 2, ground(BURNING.x + BURNING.r + 1.1, BURNING.z - 0.6));
  b.post('porter', 4.5, -3.6, Math.PI, ground(4.5, -3.6));
  b.at(0, 0, 0);
}
