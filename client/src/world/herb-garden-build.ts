import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { HerbGarden } from '../../../shared/src/world/atlas/herb-gardens.js';
import { seeded, WorldBuilder } from './builder.js';
import { sack } from './street.js';
import { townHouse, withHouseForm } from './style-kit.js';
import { nationHouseForm, nationSwap } from './nation-style.js';

/**
 * One of AQUES's herb gardens (shared/src/world/atlas/herb-gardens.ts), where its healers grow their herbs out in the
 * delta: the healer's house on piles at the back, a plank stair down from its door; raised beds of herbs in rows
 * inside a low wattle fence, a path down the middle; a stone-edged soaking pool of clear water with benches; racks of
 * herb bundles drying; a row of beehives; the healer at the door and gardeners in the beds. The house's door looks
 * along the garden's yaw.
 */

/** The healer's house: its middle in the garden's frame, size, and how high its floor stands on its piles. */
export const HOUSE = { z: -11, w: 7, d: 5.5, lift: 1.4 } as const;
/** The beds: how many rows either side of the path, how long, their spacing. */
const ROWS = 3, BED = { w: 1.3, l: 6.5, gap: 2.1 } as const;

export function buildHerbGarden(b: WorldBuilder, t: HerbGarden): void {
  const swap = nationSwap('AQUES');
  withHouseForm(nationHouseForm('AQUES'), () => { if (swap) b.restyled(swap, () => garden(b, t)); else garden(b, t); });
}

/** The healer's house's floor: its piles lift it clear of the highest ground across its middle. */
function houseFloor(t: HerbGarden): number {
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const ground = (x: number, z: number): number => worldGround(t.x + x * c + z * s, t.z - x * s + z * c).y;
  return Math.max(ground(0, HOUSE.z), ground(-HOUSE.w / 2, HOUSE.z), ground(HOUSE.w / 2, HOUSE.z)) + HOUSE.lift;
}

function garden(b: WorldBuilder, t: HerbGarden): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (x: number, z: number): [number, number] => [t.x + x * c + z * s, t.z - x * s + z * c];
  const ground = (x: number, z: number): number => { const [wx, wz] = world(x, z); return worldGround(wx, wz).y; };

  // --- The healer's house on its piles, a plank stair from its door down into the garden. ---
  const floor = houseFloor(t);
  {
    const [hx, hz] = world(0, HOUSE.z);
    townHouse(b, { x: hx, z: hz, y: floor, yaw: t.yaw, w: HOUSE.w, d: HOUSE.d, floors: 2, rank: 'merchant', lantern: true, footing: 0.25, balcony: rand() < 0.5 }, rand);
    b.at(t.x, t.z, t.yaw, 0);
    for (const [u, v] of [[-1, -1], [1, -1], [-1, 1], [1, 1], [0, -1], [0, 1]] as const) {
      const px = u * HOUSE.w / 2, pz = HOUSE.z + v * HOUSE.d / 2, g = ground(px, pz), tall = floor - g + 0.6;
      b.cylinder('raw_timber', px, g - 0.6 + tall / 2, pz, 0.17, 0.22, tall, 8);
    }
    const foot = HOUSE.z + HOUSE.d / 2, drop = floor - ground(0, foot + 2), run = Math.max(1.6, drop * 1.4);
    b.box('raw_timber', 0, floor - drop / 2, foot + run / 2, 1.1, 0.12, Math.hypot(run, drop), { x: Math.atan2(drop, run) });
    b.solidTilted(0, floor - drop / 2, foot + run / 2, 1.1, 0.12, Math.hypot(run, drop), Math.atan2(drop, run));
    b.post('keeper', 0.9, foot + run + 0.6, 0, ground(0.9, foot + run + 0.6));
  }

  // --- The beds: rows either side of a path down the middle, each timber-edged and planted. ---
  b.at(t.x, t.z, t.yaw, 0);
  const z0 = -4, z1 = z0 + BED.l;
  for (const side of [-1, 1]) for (let r = 0; r < ROWS; r++) {
    const x = side * (1.6 + BED.w / 2 + r * BED.gap), zm = (z0 + z1) / 2, y = Math.min(ground(x, z0), ground(x, z1));
    b.box('raw_timber', x, y + 0.18, zm, BED.w, 0.36, BED.l);
    b.box('ash_cinder_ground', x, y + 0.37, zm, BED.w - 0.16, 0.02, BED.l - 0.16);
    // Each bed its own herb: low clumps along it, ferns or weeds standing among them.
    const tall = rand() < 0.4;
    for (let k = 0; k < 6; k++) {
      const z = z0 + 0.6 + k * (BED.l - 1.2) / 5;
      if (tall) b.plant(rand() < 0.5 ? 'fern' : 'weed', x + (rand() - 0.5) * 0.4, z, 0.5 + rand() * 0.25, y + 0.36);
      else b.box('moss', x + (rand() - 0.5) * 0.3, y + 0.5, z, 0.55, 0.24 + rand() * 0.14, 0.5, { y: rand() * 3 });
    }
  }
  // A gardener in the beds on each side, bent to their work.
  b.post('household', -1.6 - BED.w - BED.gap * 0.5, z0 + 2 + rand() * 2, Math.PI / 2, ground(-2.5, z0 + 3));
  b.post('household', 1.6 + BED.w + BED.gap * 1.5, z0 + 1 + rand() * 3, -Math.PI / 2, ground(4.2, z0 + 3));

  // --- The wattle fence round the beds, open at the path. ---
  const fx = 1.6 + ROWS * BED.gap + 0.6, fz0 = z0 - 1.6, fz1 = z1 + 1.4;
  const fence = (x0: number, za: number, x1: number, zb: number): void => {
    const len = Math.hypot(x1 - x0, zb - za), n = Math.max(2, Math.round(len / 1.3)), yaw = Math.atan2(x1 - x0, zb - za);
    for (let k = 0; k <= n; k++) {
      const f = k / n, x = x0 + (x1 - x0) * f, z = za + (zb - za) * f;
      b.box('charred_timber_beams', x, ground(x, z) + 0.45, z, 0.07, 0.9, 0.07);
    }
    for (let k = 0; k < n; k++) {
      const fa = k / n, fb = (k + 1) / n, xa = x0 + (x1 - x0) * fa, xb = x0 + (x1 - x0) * fb, a = za + (zb - za) * fa, bz = za + (zb - za) * fb;
      const y = (ground(xa, a) + ground(xb, bz)) / 2, mx = (xa + xb) / 2, mz = (a + bz) / 2;
      b.box('raw_timber', mx, y + 0.42, mz, 0.06, 0.6, len / n, { y: yaw });
    }
  };
  fence(-fx, fz0, -fx, fz1);
  fence(fx, fz0, fx, fz1);
  fence(-fx, fz1, -1, fz1);
  fence(1, fz1, fx, fz1);
  fence(-fx, fz0, -1.2, fz0);
  fence(1.2, fz0, fx, fz0);

  // --- The soaking pool beside the house: dressed stone round clear water, a bench either side. ---
  {
    const px = -fx - 4.6, pz = -6, w = 4.2, d = 5.6, y = Math.min(ground(px - w / 2, pz), ground(px + w / 2, pz), ground(px, pz - d / 2), ground(px, pz + d / 2));
    b.box('ashlar_stone_blocks', px, y + 0.2, pz - d / 2, w + 0.6, 0.5, 0.3);
    b.box('ashlar_stone_blocks', px, y + 0.2, pz + d / 2, w + 0.6, 0.5, 0.3);
    b.box('ashlar_stone_blocks', px - w / 2, y + 0.2, pz, 0.3, 0.5, d);
    b.box('ashlar_stone_blocks', px + w / 2, y + 0.2, pz, 0.3, 0.5, d);
    b.box('fresh_water', px, y + 0.32, pz, w - 0.3, 0.02, d - 0.3);
    b.solid(px, y + 0.2, pz, w + 0.6, 0.5, d + 0.3);
    for (const sx of [-1, 1]) {
      const bx = px + sx * (w / 2 + 1.1), by = ground(bx, pz);
      b.box('raw_timber', bx, by + 0.45, pz, 0.45, 0.08, 2.2);
      for (const dz of [-0.8, 0.8]) b.box('raw_timber', bx, by + 0.21, pz + dz, 0.35, 0.42, 0.08);
      b.solid(bx, by + 0.25, pz, 0.45, 0.5, 2.2);
    }
    b.post('household', px + w / 2 + 1.1, pz + 1.8, -Math.PI / 2, ground(px + w / 2 + 1.1, pz + 1.8));
  }

  // --- Drying racks of herb bundles beyond the fence, and a row of beehives. ---
  for (let k = 0; k < 2; k++) {
    const x = fx + 2.6, z = -3 + k * 4.2, y = ground(x, z);
    for (const dz of [-1.4, 1.4]) b.box('raw_timber', x, y + 1.0, z + dz, 0.1, 2.0, 0.1);
    b.box('raw_timber', x, y + 1.95, z, 0.07, 0.07, 3.0);
    for (let j = 0; j < 6; j++) {
      const zz = z - 1.15 + j * 0.46;
      b.box('raw_timber', x, y + 1.82, zz, 0.02, 0.22, 0.02);
      b.box('moss', x, y + 1.55, zz, 0.2, 0.42, 0.16, { y: rand() });
    }
    b.solid(x, y + 1, z, 0.4, 2, 3);
  }
  for (let k = 0; k < 4; k++) {
    const x = fx + 5.2, z = 3.6 + k * 1.4, y = ground(x, z);
    b.box('raw_timber', x, y + 0.25, z, 0.7, 0.5, 0.7);
    b.box('raw_timber', x, y + 0.78, z, 0.6, 0.56, 0.6);
    b.box('roof_tile_charcoal', x, y + 1.1, z, 0.8, 0.08, 0.8);
    b.box('basalt_rock_face', x - 0.31, y + 0.56, z, 0.02, 0.06, 0.16);
  }
  b.solid(fx + 5.2, ground(fx + 5.2, 5.7) + 0.55, 5.7, 0.8, 1.1, 5.6);
  // Sacks of cut herbs by the stair.
  for (let k = 0; k < 2; k++) {
    const [sx, sz] = world(2.2 + k * 0.7, HOUSE.z + HOUSE.d / 2 + 1.4);
    b.at(0, 0, 0);
    sack(b, sx, sz, worldGround(sx, sz).y, rand);
  }
  b.at(0, 0, 0);
}

/** Every herb garden as it reads from afar: the healer's house on its piles as a plain block, inside the near build. */
export function buildFarHerbGardens(b: WorldBuilder, all: readonly HerbGarden[]): void {
  for (const t of all) {
    b.at(t.x, t.z, t.yaw, 0);
    b.box('ashlar_stone_blocks', 0, houseFloor(t) + 2.8, HOUSE.z, HOUSE.w - 0.4, 5.6, HOUSE.d - 0.4);
  }
}
