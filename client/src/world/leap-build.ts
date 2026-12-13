import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Leap } from '../../../shared/src/world/atlas/leaps.js';
import { seeded, type WorldBuilder } from './builder.js';
import { sack } from './street.js';
import { townHouse, withHouseForm } from './style-kit.js';
import { nationHouseForm, nationSwap } from './nation-style.js';

/** The launch deck: from a little behind the brink out over the drop, its width. */
const DECK = { back: -3, out: 7, w: 3 };
/** The keeper's hut and the glider rack on the shelf behind. */
const HUT = { x: 4.6, z: -7.5, w: 4.4, d: 3.8 }, RACK = { x: -4.6, z: -6.5 };

/**
 * One of AURA's glider leaps (shared/src/world/atlas/leaps.ts): a plank launch deck run out over the brink on a timber
 * trestle, pale streamers on tall poles to read the gale, a rack of gliders leaning on the shelf behind and one laid
 * out ready at the deck's root, the keeper's hut, and two of the gliders' folk waiting their turn. In the root's frame
 * the deck runs out over the drop along +z.
 */
export function buildLeap(b: WorldBuilder, t: Leap): void {
  const swap = nationSwap('AURA');
  withHouseForm(nationHouseForm('AURA'), () => { if (swap) b.restyled(swap, () => leap(b, t)); else leap(b, t); });
}

/** One glider in the current frame: its cloth wing, spar and keel, its middle at (x, y, z), tilted `tilt` about x. */
function glider(b: WorldBuilder, x: number, y: number, z: number, tilt: number): void {
  b.box('sail_cloth', x, y, z, 6.2, 0.04, 2.1, { x: tilt });
  b.box('raw_timber', x, y + Math.cos(tilt) * 0.05, z - Math.sin(tilt) * 0.05, 6.4, 0.07, 0.09, { x: tilt });
  b.box('raw_timber', x, y + Math.cos(tilt) * 0.06, z, 0.08, 0.08, 2.5, { x: tilt });
}

function leap(b: WorldBuilder, t: Leap): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (u: number, v: number): [number, number] => [t.x + u * c + v * s, t.z - u * s + v * c];
  const ground = (u: number, v: number): number => { const [x, z] = world(u, v); return worldGround(x, z).y; };
  b.at(t.x, t.z, t.yaw, 0);

  // --- The deck on its trestle, out over the drop; rails along its sides, a lip at its end. ---
  const D = Math.max(t.y, ground(0, DECK.back), ground(-DECK.w / 2, 0), ground(DECK.w / 2, 0)) + 0.35;
  const len = DECK.out - DECK.back, mid = (DECK.out + DECK.back) / 2;
  b.box('raw_timber', 0, D - 0.1, mid, DECK.w, 0.2, len);
  b.solid(0, D - 0.1, mid, DECK.w, 0.2, len);
  for (let v = DECK.back + 0.5; v < DECK.out; v += 0.9) b.box('charred_timber_beams', 0, D + 0.01, v, DECK.w - 0.1, 0.02, 0.05);
  for (const side of [-1, 1]) {
    b.box('charred_timber_beams', side * (DECK.w / 2 + 0.06), D - 0.22, mid, 0.14, 0.28, len);
    // The rails run from the brink outward, leaving the root open for the gliders to be carried on.
    const r0 = 0.4, r1 = DECK.out - 1.2;
    b.box('raw_timber', side * (DECK.w / 2 - 0.05), D + 0.95, (r0 + r1) / 2, 0.08, 0.08, r1 - r0);
    for (let v = r0; v <= r1 + 0.01; v += (r1 - r0) / 3) b.cylinder('raw_timber', side * (DECK.w / 2 - 0.05), D + 0.47, v, 0.04, 0.05, 0.95, 6);
    b.solid(side * (DECK.w / 2 - 0.05), D + 0.5, (r0 + r1) / 2, 0.12, 1, r1 - r0);
    // The trestle: legs down to the rock under the deck, braced across.
    for (let v = 0; v <= DECK.out - 0.5; v += 2.2) {
      const u = side * (DECK.w / 2 - 0.15), foot = Math.min(ground(u, v), D - 0.6), h = D - 0.2 - foot;
      b.cylinder('charred_timber_beams', u, foot + h / 2, v, 0.1, 0.13, h, 7);
      if (side > 0 && h > 1.4) b.box('charred_timber_beams', 0, foot + h * 0.55, v, DECK.w - 0.2, 0.1, 0.1, { z: 0.5 });
    }
  }
  b.box('raw_timber', 0, D + 0.12, DECK.out - 0.15, DECK.w, 0.25, 0.3, { x: -0.25 });
  // A glider laid out ready at the root, on two trestles.
  for (const v of [-2.2, -0.6]) for (const side of [-1, 1]) b.box('raw_timber', side * 1.1, D + 0.25, v, 0.08, 0.5, 0.08);
  glider(b, 0, D + 0.55, -1.4, 0.06);

  // --- Streamers on tall poles, blown out over the drop. ---
  for (const [u, v, h] of [[-4, -1, 8], [4, -0.5, 9], [-2.2, -11, 7]] as const) {
    const y0 = ground(u, v);
    b.cylinder('charred_timber_beams', u, y0 + h / 2, v, 0.06, 0.1, h, 6);
    for (let k = 0; k < 2; k++) {
      const L = 2.6 + rand() * 1.4, tilt = 0.25 + rand() * 0.35, top = y0 + h - 0.3 - k * 0.7;
      b.box(k ? 'lime_plaster' : 'sail_cloth', u + (k - 0.5) * 0.12, top - Math.sin(tilt) * L / 2, v + Math.cos(tilt) * L / 2, 0.03, 0.22, L, { x: tilt });
    }
    b.solid(u, y0 + h / 2, v, 0.3, h, 0.3);
  }

  // --- The glider rack on the shelf: an A-frame, three gliders leaning on it. ---
  const ry = ground(RACK.x, RACK.z);
  for (const side of [-1, 1]) {
    b.box('raw_timber', RACK.x + side * 3.4, ry + 1.1, RACK.z, 0.1, 2.3, 0.1);
    b.box('raw_timber', RACK.x + side * 3.4, ry + 0.9, RACK.z + 0.55, 0.08, 2.0, 0.08, { x: -0.55 });
  }
  b.box('raw_timber', RACK.x, ry + 2.2, RACK.z, 7, 0.1, 0.12);
  for (let k = 0; k < 3; k++) glider(b, RACK.x, ry + 1.15, RACK.z + 0.6 + k * 0.35, -1.05 + k * 0.08);
  b.solid(RACK.x, ry + 1.1, RACK.z + 0.6, 7.2, 2.3, 1.6);

  // --- The keeper's hut, a coil of rope and sacks of ballast by it. ---
  const floor = Math.max(ground(HUT.x, HUT.z), ground(HUT.x - HUT.w / 2, HUT.z - HUT.d / 2), ground(HUT.x + HUT.w / 2, HUT.z + HUT.d / 2),
    ground(HUT.x - HUT.w / 2, HUT.z + HUT.d / 2), ground(HUT.x + HUT.w / 2, HUT.z - HUT.d / 2)) + 0.15;
  const [hx, hz] = world(HUT.x, HUT.z);
  b.at(0, 0, 0);
  // The hut faces the deck, across the shelf.
  townHouse(b, { x: hx, z: hz, y: floor, yaw: t.yaw - Math.PI / 2, w: HUT.w, d: HUT.d, floors: 1, rank: 'common', lantern: true, footing: 0.5 }, rand);
  for (let k = 0; k < 2; k++) { const [x, z] = world(1.6 + k * 0.6, -9.6); sack(b, x, z, worldGround(x, z).y, rand); }
  b.at(t.x, t.z, t.yaw, 0);
  const cy = ground(2.2, -5.2);
  b.cylinder('raw_timber', 2.2, cy + 0.12, -5.2, 0.42, 0.45, 0.24, 12);
  b.cylinder('charred_timber_beams', 2.2, cy + 0.25, -5.2, 0.18, 0.18, 0.04, 10);

  // --- The keeper at the hut, two of the gliders' folk at the deck's root looking out. ---
  b.post('keeper', HUT.x - HUT.d / 2 - 1.1, HUT.z, -Math.PI / 2, ground(HUT.x - HUT.d / 2 - 1.1, HUT.z));
  b.post('crew', -0.8, -4.2, 0, ground(-0.8, -4.2));
  b.post('crew', 0.9, -5, 0.2, ground(0.9, -5));
  b.at(0, 0, 0);
}
