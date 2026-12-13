import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { WaysideStop } from '../../../shared/src/world/atlas/wayside.js';
import type { Surface } from './materials.js';
import { seeded, type WorldBuilder } from './builder.js';
import { parkedCart, sack } from './street.js';
import { brazier } from './style-kit.js';

/**
 * A stop beside an open road (shared/src/world/atlas/wayside.ts). A shelter: a timber roof on four posts over a stone
 * floor, a back wall and a bench under it, a water trough and a hitching rail out front, a hay heap, sometimes a cart
 * left for the night. A camp: a fire ring with logs to sit on, bedrolls, a lean-to of cloth, a cart drawn off the road
 * and sacks, and two travellers. A border watch: the nation's stone watchtower in its colours, a barrier raised over
 * the road, flags either side of it, a brazier, a spear rack and its guards. Built in the land's own stone and roofing; the stop's frame faces the road along +z.
 */

const STONE: Record<WaysideStop['land'], Surface> = { AQUES: 'pale_stone', TERRA: 'ashlar_stone_blocks', AURA: 'pale_stone', IGNIS: 'basalt_rock_face', WILD: 'basalt_rock_face' };
const ROOF: Record<WaysideStop['land'], Surface> = { AQUES: 'roof_tile_charcoal', TERRA: 'roof_tile_red', AURA: 'roof_tile_charcoal', IGNIS: 'roof_tile_red', WILD: 'charred_timber_beams' };
const TIMBER: Record<WaysideStop['land'], Surface> = { AQUES: 'raw_timber', TERRA: 'charred_timber_beams', AURA: 'raw_timber', IGNIS: 'charred_timber_beams', WILD: 'raw_timber' };

export function buildWayside(b: WorldBuilder, w: WaysideStop): void {
  const rand = seeded(w.seed);
  const c = Math.cos(w.yaw), s = Math.sin(w.yaw);
  const world = (u: number, v: number): { x: number; z: number } => ({ x: w.x + u * c + v * s, z: w.z - u * s + v * c });
  const groundAt = (u: number, v: number): number => { const p = world(u, v); return worldGround(p.x, p.z).y; };
  const frame = (): void => { b.at(w.x, w.z, w.yaw, 0); };
  if (w.kind === 'shelter') shelter(b, w, rand, groundAt, world, frame);
  else if (w.kind === 'watch') watch(b, w, rand, groundAt, world, frame);
  else camp(b, w, rand, groundAt, world, frame);
  b.at(0, 0, 0);
}

type At = (u: number, v: number) => number;
type World = (u: number, v: number) => { x: number; z: number };

function shelter(b: WorldBuilder, w: WaysideStop, rand: () => number, groundAt: At, world: World, frame: () => void): void {
  frame();
  const timber = TIMBER[w.land], stone = STONE[w.land];
  // The floor: a stone plinth, level, its top a hand above the highest corner.
  const cv = -3, W = 6, D = 4;
  const corners = [[-W / 2, cv - D / 2], [W / 2, cv - D / 2], [-W / 2, cv + D / 2], [W / 2, cv + D / 2]].map(([u, v]) => groundAt(u!, v!));
  const lo = Math.min(...corners) - 0.2, top = Math.max(...corners) + 0.2;
  b.box(stone, 0, (lo + top) / 2, cv, W + 0.4, top - lo, D + 0.4);
  b.solid(0, (lo + top) / 2, cv, W + 0.4, top - lo, D + 0.4);
  // Four posts and the plates on them.
  const H = 2.5;
  for (const u of [-W / 2 + 0.2, W / 2 - 0.2]) for (const v of [cv - D / 2 + 0.2, cv + D / 2 - 0.2]) {
    b.box(timber, u, top + H / 2, v, 0.22, H, 0.22);
    b.solid(u, top + H / 2, v, 0.22, H, 0.22);
  }
  for (const v of [cv - D / 2 + 0.2, cv + D / 2 - 0.2]) b.box('charred_timber_beams', 0, top + H + 0.1, v, W, 0.2, 0.24);
  // A gable roof, its ridge along the road.
  const pitch = 0.5, half = D / 2 + 0.5, slab = half / Math.cos(pitch), ridge = top + H + 0.2 + half * Math.tan(pitch);
  for (const side of [-1, 1]) {
    b.box(ROOF[w.land], 0, ridge - (half / 2) * Math.tan(pitch), cv + side * half / 2, W + 0.8, 0.14, slab, { x: side * pitch });
  }
  b.box('charred_timber_beams', 0, ridge + 0.06, cv, W + 0.9, 0.12, 0.16);
  for (const u of [-W / 2 + 0.2, W / 2 - 0.2]) b.box('charred_timber_beams', u, top + H + 0.2 + half * Math.tan(pitch) / 2, cv, 0.14, half * Math.tan(pitch), 0.14);
  // A plank wall at the back, a bench along it.
  b.box(timber, 0, top + 0.9, cv - D / 2 + 0.2, W - 0.4, 1.8, 0.1);
  b.solid(0, top + 0.9, cv - D / 2 + 0.2, W - 0.4, 1.8, 0.2);
  b.box(timber, 0, top + 0.46, cv - D / 2 + 0.6, W - 1, 0.08, 0.45);
  for (const u of [-2, 0, 2]) b.box('charred_timber_beams', u, top + 0.21, cv - D / 2 + 0.6, 0.1, 0.42, 0.36);
  // A water trough and a hitching rail out front, toward the road.
  const tu = 4.6, tv = -0.4, ty = groundAt(tu, tv);
  b.box(stone, tu, ty + 0.3, tv, 0.9, 0.62, 2.4);
  b.solid(tu, ty + 0.3, tv, 0.9, 0.62, 2.4);
  b.box('fresh_water', tu, ty + 0.56, tv, 0.6, 0.02, 2.1);
  const hv = 1.2;
  for (const u of [-5.5, -2.5]) b.cylinder(timber, u, groundAt(u, hv) + 0.6, hv, 0.08, 0.1, 1.2, 6);
  b.box(timber, -4, Math.max(groundAt(-5.5, hv), groundAt(-2.5, hv)) + 1.1, hv, 3.3, 0.1, 0.1);
  b.solid(-4, Math.max(groundAt(-5.5, hv), groundAt(-2.5, hv)) + 0.6, hv, 3.3, 1.2, 0.2);
  // A heap of hay for the beasts, and barrels by the corner.
  const yu = -W / 2 - 1.6, yv = cv - 0.6, yy = groundAt(yu, yv);
  b.cylinder('raw_timber', yu, yy + 0.55, yv, 0.9, 1, 1.1, 12);
  b.cylinder('raw_timber', yu, yy + 1.4, yv, 0.1, 0.9, 0.6, 12);
  b.solid(yu, yy + 0.6, yv, 1.7, 1.2, 1.7);
  for (let k = 0; k < 2; k++) {
    const u = W / 2 + 0.7, v = cv - 1 + k * 0.85;
    b.cylinder('charred_timber_beams', u, groundAt(u, v) + 0.45, v, 0.34, 0.3, 0.9, 10);
  }
  for (let k = 0; k < 2; k++) sack(b, -1 + k * 0.6, cv - D / 2 + 0.9, top, rand);
  // A carter's cart left for the night, now and then; someone resting on the bench.
  if (rand() < 0.5) {
    const p = world(7.5, -3.5);
    parkedCart(b, p.x, p.z, worldGround(p.x, p.z).y, w.yaw + Math.PI / 2 + (rand() - 0.5) * 0.3, rand);
    frame();
  }
  if (rand() < 0.7) b.post('porter', 1.4, cv, 0, top);
  // Grass grows round its edges.
  for (let k = 0; k < 6; k++) {
    const a = rand() * Math.PI * 2, r = 6 + rand() * 3;
    b.plant('weed', Math.cos(a) * r, cv + Math.sin(a) * r, 0.8 + rand() * 0.5, groundAt(Math.cos(a) * r, cv + Math.sin(a) * r));
  }
}

function camp(b: WorldBuilder, w: WaysideStop, rand: () => number, groundAt: At, world: World, frame: () => void): void {
  frame();
  const timber = TIMBER[w.land], stone = STONE[w.land];
  // The fire ring, burning.
  const fu = 0, fv = -3, fy = groundAt(fu, fv);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    const u = fu + Math.cos(a) * 0.85, v = fv + Math.sin(a) * 0.85;
    b.box(stone, u, groundAt(u, v) + 0.12, v, 0.38, 0.26, 0.3, { y: -a });
  }
  b.box('ash_cinder_ground', fu, fy + 0.03, fv, 1.3, 0.06, 1.3);
  for (let k = 0; k < 3; k++) b.box('charred_timber_beams', fu, fy + 0.16, fv, 0.9, 0.1, 0.1, { y: (k / 3) * Math.PI });
  b.fire(fu, fy + 0.2, fv, 0.55);
  b.solid(fu, fy + 0.3, fv, 2, 0.6, 2);
  // Logs to sit on, bedrolls by the fire.
  for (const [u, v, yaw] of [[0, -5, 0], [-2.4, -2.6, Math.PI / 2 + 0.3]] as const) {
    const y = groundAt(u, v);
    b.box(timber, u, y + 0.2, v, 1.9, 0.38, 0.38, { y: yaw });
    b.solid(u, y + 0.2, v, 1.9, 0.4, 0.4);
  }
  for (const [u, v, yaw, cloth] of [[2.6, -3.4, 0.2, 'indigo_cloth'], [2.2, -5.6, 0.6, 'terracotta']] as const) {
    const y = groundAt(u, v);
    b.box(cloth, u, y + 0.08, v, 0.8, 0.14, 1.9, { y: yaw });
    b.cylinder(cloth, u + Math.sin(yaw) * 0.85, y + 0.17, v + Math.cos(yaw) * 0.85, 0.16, 0.16, 0.18, 8);
  }
  // A lean-to of cloth on two crossed poles, its open side toward the fire.
  const lu = -2.2, lv = -6.6, ly = groundAt(lu, lv), lean = 0.9;
  for (const u of [lu - 1.3, lu + 1.3]) b.cylinder(timber, u, ly + 0.8, lv + 0.6, 0.05, 0.06, 1.6, 6);
  b.box(timber, lu, ly + 1.6, lv + 0.6, 2.9, 0.07, 0.07);
  // The cloth runs from the pole down to the ground behind, away from the fire.
  const len = 1.85, cy = ly + 1.6 - (len / 2) * Math.sin(lean), cz = lv + 0.6 - (len / 2) * Math.cos(lean);
  b.box('indigo_cloth', lu, cy, cz, 2.9, 0.04, len, { x: -lean });
  b.solidTilted(lu, cy, cz, 2.9, 0.1, len, -lean);
  // A cart drawn off the road, sacks and a pack beside it.
  const cu = 4.6, cv = -1.2, p = world(cu, cv);
  parkedCart(b, p.x, p.z, worldGround(p.x, p.z).y, w.yaw + Math.PI / 2 + (rand() - 0.5) * 0.4, rand);
  frame();
  for (let k = 0; k < 3; k++) {
    const u = cu - 0.8 + k * 0.55, v = cv - 1.6;
    sack(b, u, v, groundAt(u, v), rand);
  }
  b.cylinder('charred_timber_beams', 5.8, groundAt(5.8, -3) + 0.45, -3, 0.34, 0.3, 0.9, 10);
  // Two travellers, one at the fire, one by the cart.
  b.post('crew', -1.2, -4.2, 0.6, groundAt(-1.2, -4.2), 'always');
  b.post('porter', 3.6, -2.6, -Math.PI / 2, groundAt(3.6, -2.6));
  for (let k = 0; k < 5; k++) {
    const a = rand() * Math.PI * 2, r = 7 + rand() * 3;
    b.plant('weed', Math.cos(a) * r, fv + Math.sin(a) * r, 0.8 + rand() * 0.5, groundAt(Math.cos(a) * r, fv + Math.sin(a) * r));
  }
}

/** Each nation's colour on its flags (docs/LORE.md: crimson, azure, ochre, pale white). */
const COLOURS: Record<WaysideStop['land'], Surface> = { IGNIS: 'red_lacquer', AQUES: 'indigo_cloth', TERRA: 'terracotta', AURA: 'sail_cloth', WILD: 'raw_timber' };
/** How far the watch stands back from the road's edge (atlas/wayside-stops.ts). */
const ROAD_EDGE = 16;

function watch(b: WorldBuilder, w: WaysideStop, rand: () => number, groundAt: At, world: World, frame: () => void): void {
  frame();
  const timber = TIMBER[w.land], stone = STONE[w.land], cloth = COLOURS[w.land];
  // The tower: a square stone keep on a plinth that takes up the slope, its door toward the road.
  const tv = -2, A = 2.6, H = 9;
  const corners = [[-A, tv - A], [A, tv - A], [-A, tv + A], [A, tv + A], [0, tv]].map(([u, v]) => groundAt(u!, v!));
  const lo = Math.min(...corners) - 0.4, top = Math.max(...corners) + 0.3;
  b.box(stone, 0, (lo + top) / 2, tv, A * 2 + 0.8, top - lo, A * 2 + 0.8);
  b.box(stone, 0, top + H / 2, tv, A * 2, H, A * 2);
  b.solid(0, (lo + top + H) / 2, tv, A * 2 + 0.8, top + H - lo, A * 2 + 0.8);
  // A string course under the battlements, and a merlon at every corner and mid-side.
  b.box('pale_stone', 0, top + H - 0.15, tv, A * 2 + 0.3, 0.3, A * 2 + 0.3);
  for (const u of [-A + 0.3, 0, A - 0.3]) for (const v of [-A + 0.3, 0, A - 0.3]) {
    if (u === 0 && v === 0) continue;
    b.box(stone, u, top + H + 0.45, tv + v, 0.8, 0.9, 0.8);
  }
  // A pyramid roof on four posts over the fighting top, in the land's own roofing.
  for (const u of [-A + 0.4, A - 0.4]) for (const v of [-A + 0.4, A - 0.4]) b.box(timber, u, top + H + 1.2, tv + v, 0.2, 2.4, 0.2);
  const p = world(0, tv);
  b.at(p.x, p.z, w.yaw + Math.PI / 4, 0);
  b.cylinder(ROOF[w.land], 0, top + H + 3.2, 0, 0.12, (A + 0.6) * Math.SQRT2, 1.8, 4);
  frame();
  // The door and slit windows, a lantern over the door, the nation's long banner down the road face.
  const face = tv + A;
  b.box('charred_timber_beams', 0, top + 1.1, face + 0.05, 1.2, 2.2, 0.1);
  b.box(stone, 0, top + 2.35, face + 0.08, 1.6, 0.3, 0.16);
  for (const [u, y] of [[-1.3, 4.6], [1.3, 4.6], [0, 7.1]] as const) b.box('charred_timber_beams', u, top + y, face + 0.03, 0.22, 1.1, 0.06);
  for (const side of [-1, 1]) {
    b.box('charred_timber_beams', side * (A + 0.03), top + 5.6, tv, 0.06, 1.1, 0.22);
    b.box('charred_timber_beams', 0, top + 5.6, tv - side * (A + 0.03), 0.22, 1.1, 0.06);
  }
  b.box(cloth, 1.55, top + 6.3, face + 0.06, 0.9, 3.4, 0.04);
  b.box('charred_timber_beams', 1.55, top + 8.05, face + 0.1, 1.1, 0.1, 0.1);
  b.light(0, top + 2.8, face + 0.5, 0xffb060, 10, 8, 0.2);
  // The barrier: a post on the road's very edge, down at the road's own level where it runs in a cutting, its boom
  // raised, a stone counterweight on the short end.
  const bu = 4.2, bv = ROAD_EDGE + 0.4, by = groundAt(bu, bv), pivot = by + 1.3;
  b.box(timber, bu, by + 0.65, bv, 0.36, 1.3, 0.36);
  b.solid(bu, by + 0.65, bv, 0.4, 1.3, 0.4);
  const L = 9, rise = 1.15;
  b.box('pale_stone', bu, pivot + Math.sin(rise) * L / 2, bv + Math.cos(rise) * L / 2, 0.16, 0.16, L, { x: -rise });
  for (let k = 0; k < 4; k++) {
    const t = 1.5 + k * 2;
    b.box(cloth, bu, pivot + Math.sin(rise) * t, bv + Math.cos(rise) * t, 0.18, 0.18, 0.5, { x: -rise });
  }
  b.box(stone, bu, pivot - Math.sin(rise) * 0.7, bv - Math.cos(rise) * 0.7, 0.5, 0.5, 0.6, { x: -rise });
  // Flags either side of the barrier, on tall poles.
  for (const u of [bu - 2.2, bu + 2.2]) {
    const y = groundAt(u, bv);
    b.cylinder(timber, u, y + 3.2, bv, 0.07, 0.09, 6.4, 6);
    b.solid(u, y + 3, bv, 0.25, 6, 0.25);
    b.box(cloth, u + 0.75, y + 5.7, bv, 1.4, 0.9, 0.04);
  }
  // A brazier by the door, a bench against the wall, barrels and a rack of spears.
  const fp = world(-2.2, face + 2.2);
  brazier(b, fp.x, fp.z, worldGround(fp.x, fp.z).y);
  frame();
  b.box(timber, -0.2, top + 0.45, face + 0.45, 1.6, 0.08, 0.4);
  b.box('charred_timber_beams', -0.2, top + 0.2, face + 0.45, 1.4, 0.4, 0.3);
  for (let k = 0; k < 2; k++) {
    const u = A + 0.9, v = tv - 1 + k * 0.9;
    b.cylinder('charred_timber_beams', u, groundAt(u, v) + 0.45, v, 0.34, 0.3, 0.9, 10);
    b.solid(u, groundAt(u, v) + 0.45, v, 0.7, 0.9, 0.7);
  }
  const ru = -A - 0.9, rv = tv + 0.5, ry = groundAt(ru, rv);
  b.box(timber, ru, ry + 1.1, rv, 0.12, 0.12, 1.8);
  for (let k = 0; k < 5; k++) {
    const v = rv - 0.75 + k * 0.37;
    b.box(timber, ru + 0.15, ry + 1.05, v, 0.05, 2.1, 0.05, { z: 0.12 });
    b.box('pale_stone', ru + 0.28, ry + 2.15, v, 0.04, 0.2, 0.06, { z: 0.12 });
  }
  b.solid(ru, ry + 1, rv, 0.5, 2, 2);
  sack(b, A + 0.9, tv + 1.3, groundAt(A + 0.9, tv + 1.3), rand);
  // The guards: one at the barrier, watching the road, one at the door.
  b.post('guard', bu - 1.1, bv - 1.2, 0, groundAt(bu - 1.1, bv - 1.2), 'always');
  b.post('guard', 0.9, face + 1.6, 0, groundAt(0.9, face + 1.6), 'always');
  for (let k = 0; k < 6; k++) {
    const a = rand() * Math.PI * 2, r = 7 + rand() * 3;
    b.plant('weed', Math.cos(a) * r, tv + Math.sin(a) * r, 0.8 + rand() * 0.5, groundAt(Math.cos(a) * r, tv + Math.sin(a) * r));
  }
}
