import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { DrillYard } from '../../../shared/src/world/atlas/drill-yards.js';
import { seeded, type WorldBuilder } from './builder.js';
import { tent } from './isle-build.js';
import { brazier } from './style-kit.js';

/** The sparring ring's middle and radius, and the straw men's row, in the yard's frame. */
const RING = { u: -5, v: 3, r: 4.2 }, STRAW = { v: 5.5, us: [4, 6.6, 9.2] as const };

/**
 * One of IGNIS's drill yards (shared/src/world/atlas/drill-yards.ts): a company's yard of beaten earth, four canvas
 * tents along the back each with its crimson pennant, a crimson standard on its pole before them, a brazier, a rack of
 * practice swords and shields, a sparring ring staked and roped with two levies at it, straw men on posts to cut at
 * with a third levy working down the row, a water trough and barrels, the sergeant watching and a sentry at the mouth.
 * In the yard's frame the mouth looks along +z.
 */
export function buildDrillYard(b: WorldBuilder, t: DrillYard): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  const frame = (): void => { b.at(t.x, t.z, t.yaw, 0); };
  const place = (u: number, v: number, turn = 0, sink = 0): void => { const [x, z] = world(u, v); b.at(x, z, t.yaw + turn, ground(u, v) - sink); };

  // --- The beaten earth of the yard, laid in overlapping patches that follow the ground. ---
  frame();
  for (let u = -11; u <= 11; u += 2.75) for (let v = -7; v <= 10; v += 2.75) {
    if (Math.hypot(u, v) > 14) continue;
    b.box(rand() < 0.3 ? 'ash_cinder_ground' : 'packed_dirt_road', u, ground(u, v) - 0.12, v, 3.1, 0.3, 3.1, { y: rand() * 0.3 });
  }

  // --- The tents along the back, doors to the yard, a crimson pennant on each ridge. ---
  for (const u of [-9.5, -3.2, 3.2, 9.5]) {
    const v = -11 + Math.abs(u) * 0.12, len = 4.3 + rand() * 0.5, high = 2.1 + rand() * 0.3;
    place(u, v, 0, 0.05);
    tent(b, len, 3.1, high, 'ash_plaster');
    b.box('charred_timber_beams', 0, high + 0.55, len / 2 + 0.2, 0.05, 1.1, 0.05);
    b.box('red_lacquer', 0, high + 0.85, len / 2 + 0.55, 0.03, 0.4, 0.7);
  }

  // --- The company's standard before the tents: a tall pole, a crossbar and the crimson cloth hanging from it. ---
  frame();
  const sy = ground(0, -5.5);
  b.cylinder('charred_timber_beams', 0, sy + 3.6, -5.5, 0.08, 0.11, 7.2, 8);
  b.box('blackened_rusted_iron', 0, sy + 6.9, -5.5, 1.6, 0.07, 0.07);
  b.box('red_lacquer', 0, sy + 5.75, -5.47, 1.45, 2.2, 0.03);
  b.box('gold_trim', 0, sy + 4.62, -5.47, 1.45, 0.08, 0.04);
  b.cylinder('gold_trim', 0, sy + 7.3, -5.5, 0.01, 0.12, 0.35, 6);
  b.cylinder('basalt_rock_face', 0, sy + 0.2, -5.5, 0.5, 0.6, 0.5, 8);
  b.solid(0, sy + 3.6, -5.5, 0.6, 7.2, 0.6);

  // --- The brazier by the standard. ---
  { const [x, z] = world(-2.2, -4.5); brazier(b, x, z, ground(-2.2, -4.5)); }

  // --- The rack of practice swords and shields. ---
  place(5.5, -4.5);
  for (const side of [-1, 1]) b.box('charred_timber_beams', side * 1.4, 0.8, 0, 0.12, 1.6, 0.12);
  b.box('charred_timber_beams', 0, 1.45, 0, 3, 0.1, 0.12);
  b.box('charred_timber_beams', 0, 0.35, 0.35, 3, 0.08, 0.5);
  for (let k = 0; k < 7; k++) {
    const x = -1.15 + k * 0.38;
    b.box('blackened_rusted_iron', x, 0.95, 0.12, 0.05, 1.05, 0.015, { x: 0.18 });
    b.box('charred_timber_beams', x, 1.52, 0.02, 0.18, 0.04, 0.05);
  }
  for (const x of [-0.8, 0.4]) {
    b.box('red_lacquer', x, 0.42, -0.25, 0.7, 0.7, 0.05, { x: -0.12 });
    b.cylinder('blackened_rusted_iron', x, 0.45, -0.31, 0.09, 0.09, 0.06, 8);
  }
  b.solid(0, 0.8, 0, 3, 1.6, 0.6);

  // --- The sparring ring: stakes round it, rope between them, a gap to walk in. ---
  frame();
  const N = 12;
  const stake = (k: number): [number, number] => { const a = (k / N) * Math.PI * 2; return [RING.u + Math.sin(a) * RING.r, RING.v + Math.cos(a) * RING.r]; };
  for (let k = 1; k < N; k++) {
    const [u, v] = stake(k), y = ground(u, v);
    b.cylinder('charred_timber_beams', u, y + 0.55, v, 0.06, 0.08, 1.1, 6);
    if (k < 2) continue;  // No stake at the ring's +z point: the gap faces the mouth.
    const [u0, v0] = stake(k - 1);
    const mu = (u + u0) / 2, mv = (v + v0) / 2, len = Math.hypot(u - u0, v - v0), my = (y + ground(u0, v0)) / 2;
    const [mx, mz] = world(mu, mv);
    b.at(mx, mz, t.yaw + Math.atan2(u - u0, v - v0), my);
    b.box('ochre_cloth', 0, 0.9, 0, 0.03, 0.03, len);
    b.box('ochre_cloth', 0, 0.5, 0, 0.03, 0.03, len);
    frame();
  }
  b.cylinder('ash_cinder_ground', RING.u, ground(RING.u, RING.v) + 0.04, RING.v, RING.r - 0.3, RING.r - 0.3, 0.05, 16);

  // --- The straw men: a post, a crossbar for arms, a bound straw body and a sacking head, hacked about. ---
  for (const u of STRAW.us) {
    const v = STRAW.v, y = ground(u, v);
    b.cylinder('raw_timber', u, y + 0.85, v, 0.07, 0.09, 1.7, 6);
    b.box('raw_timber', u, y + 1.35, v, 1.0, 0.07, 0.07, { y: rand() * 0.2 - 0.1 });
    b.cylinder('ochre_cloth', u, y + 1.15, v, 0.24, 0.28, 0.8, 8);
    b.cylinder('charred_timber_beams', u, y + 1.4, v, 0.26, 0.26, 0.05, 8);
    b.cylinder('charred_timber_beams', u, y + 0.95, v, 0.29, 0.29, 0.05, 8);
    b.cylinder('ash_plaster', u, y + 1.78, v, 0.14, 0.15, 0.26, 8);
    b.solid(u, y + 0.9, v, 0.6, 1.8, 0.6);
  }

  // --- The water trough and barrels by the tents. ---
  { const u = 10, v = -4.5, y = ground(u, v);
    b.box('charred_timber_beams', u, y + 0.3, v, 0.8, 0.6, 2.2);
    b.box('blackened_rusted_iron', u, y + 0.58, v, 0.62, 0.03, 2.0);
    b.solid(u, y + 0.3, v, 0.8, 0.6, 2.2); }
  for (let k = 0; k < 3; k++) {
    const u = -11 + k * 0.75, v = -5 + (k % 2) * 0.4, y = ground(u, v);
    b.cylinder('raw_timber', u, y + 0.45, v, 0.3, 0.33, 0.9, 10);
    b.cylinder('blackened_rusted_iron', u, y + 0.7, v, 0.31, 0.31, 0.05, 10);
  }

  // --- The company: the sergeant watching the ring, two levies sparring, one at the straw men, a sentry at the mouth. ---
  b.post('guard', -0.5, 1, -Math.PI / 2, ground(-0.5, 1));
  b.post('crew', RING.u - 1.2, RING.v, Math.PI / 2, ground(RING.u - 1.2, RING.v));
  b.post('crew', RING.u + 1.2, RING.v, -Math.PI / 2, ground(RING.u + 1.2, RING.v));
  b.post('crew', STRAW.us[1], STRAW.v + 1.3, Math.PI, ground(STRAW.us[1], STRAW.v + 1.3));
  b.post('sentry', 3, 12, 0, ground(3, 12));
  b.at(0, 0, 0);
}
