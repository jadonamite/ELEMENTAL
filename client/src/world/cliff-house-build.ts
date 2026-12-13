import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { CliffHouses } from '../../../shared/src/world/atlas/cliff-houses.js';
import { seeded, WorldBuilder } from './builder.js';
import { beast, LAND_STOCK, STOCK_SPACING } from './livestock.js';
import { clutter, parkedCart, timberStack } from './street.js';
import { townHouse, withHouseForm } from './style-kit.js';
import { nationHouseForm, nationSwap } from './nation-style.js';

/**
 * TERRA's cliff houses (shared/src/world/atlas/cliff-houses.ts), out in the canyon country: a row of flat-roofed
 * houses of the cliffs' own stone backed into the foot of a canyon wall, a second row set back on the slope over their
 * roofs, ladders up from the yard to the roofs and from roof to roof. The canyon floor in front is their yard: a
 * cistern, a goat fold with the goats, drying racks hung with red cloth, jars, a woodpile, a hand cart and the people
 * who live there.
 */

/** A front's width along the cliff, the houses' depth into it, and how high a house's roof stands over its floor. */
const W = 5.6, D = 7, ROOF = 0.45 + 3.1 + 0.28;
/** The front row's middle out from the cliff's foot, and the back row's. */
const Z1 = 1.5, Z2 = Z1 - D - 0.5;

export function buildCliffHouses(b: WorldBuilder, t: CliffHouses): void {
  const swap = nationSwap('TERRA');
  withHouseForm(nationHouseForm('TERRA'), () => { if (swap) b.restyled(swap, () => houses(b, t)); else houses(b, t); });
}

/** World (x, z) of a point in the cliff houses' own frame: x along the cliff, z out from it. */
function place(t: CliffHouses, x: number, z: number): [number, number] {
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  return [t.x + x * c + z * s, t.z - x * s + z * c];
}
const groundAt = (t: CliffHouses, x: number, z: number): number => { const [wx, wz] = place(t, x, z); return worldGround(wx, wz).y; };

/** A ladder in the frame, its foot at (x, y0, z0), leaning back to its top at (y1, z1): two rails and rungs. */
export function ladder(b: WorldBuilder, x: number, y0: number, z0: number, y1: number, z1: number): void {
  const rise = y1 - y0, run = z1 - z0, len = Math.hypot(rise, run), tilt = Math.atan2(run, rise);
  const my = (y0 + y1) / 2, mz = (z0 + z1) / 2;
  for (const sx of [-0.24, 0.24]) b.box('raw_timber', x + sx, my, mz, 0.07, len + 0.5, 0.07, { x: tilt });
  for (let k = 0.3; k < len; k += 0.32) {
    const f = k / len;
    b.box('raw_timber', x, y0 + rise * f, z0 + run * f, 0.5, 0.05, 0.05);
  }
}

/**
 * Each row's floors: a front house's is the yard's ground before its door, a back house's the higher of the roofs
 * under it and the slope before it. Shared with the far view, so its blocks stay inside the houses.
 */
function rowFloors(t: CliffHouses): { floors1: number[]; floors2: number[] } {
  const n = t.fronts, span = n * W, floors1: number[] = [], floors2: number[] = [];
  for (let i = 0; i < n; i++) floors1.push(groundAt(t, -span / 2 + W * (i + 0.5), Z1 + D / 2 + 0.6) + 0.1);
  for (let i = 0; i < n - 1; i++) {
    const under = Math.max(floors1[i]!, floors1[i + 1]!) + ROOF;
    floors2.push(Math.max(under, groundAt(t, -span / 2 + W * (i + 1), Z2 + D / 2) + 0.1));
  }
  return { floors1, floors2 };
}

function houses(b: WorldBuilder, t: CliffHouses): void {
  const rand = seeded(t.seed);
  const n = t.fronts, span = n * W;
  const { floors1, floors2 } = rowFloors(t);

  // --- The front row, backed into the wall. Each house's floor is the yard's ground before its door. ---
  for (let i = 0; i < n; i++) {
    const x = -span / 2 + W * (i + 0.5);
    const y = floors1[i]!;
    const low = Math.min(y - 0.1, groundAt(t, x - W / 2, Z1 + D / 2), groundAt(t, x + W / 2, Z1 + D / 2));
    const [hx, hz] = place(t, x, Z1);
    townHouse(b, {
      x: hx, z: hz, y, yaw: t.yaw, w: W - 0.1, d: D, floors: 1, rank: i === Math.floor(n / 2) ? 'merchant' : 'common',
      lantern: rand() < 0.6, footing: Math.max(0.6, y - low + 0.6), weeds: true,
    }, rand);
  }

  // --- The back row, a step up the slope over the front row's roofs, one fewer and set between them. ---
  for (let i = 0; i < n - 1; i++) {
    const x = -span / 2 + W * (i + 1);
    const y = floors2[i]!;
    const [hx, hz] = place(t, x, Z2);
    townHouse(b, {
      x: hx, z: hz, y, yaw: t.yaw, w: W - 0.1, d: D, floors: 1, rank: 'common', lantern: rand() < 0.4,
      footing: Math.max(0.6, y - Math.min(floors1[i]!, floors1[i + 1]!) + 0.4),
    }, rand);
  }

  b.at(t.x, t.z, t.yaw, 0);
  // --- Ladders: up from the yard to the front roofs at both ends, and from a front roof to each back house. ---
  const z1Front = Z1 + D / 2;
  for (const i of [0, n - 1]) {
    const x = -span / 2 + W * (i + 0.5) + (i ? -1 : 1) * (W / 2 - 1);
    const y0 = groundAt(t, x, z1Front + 1.3);
    ladder(b, x, y0, z1Front + 1.3, floors1[i]! + ROOF + 0.9, z1Front - 0.05);
  }
  const z2Front = Z2 + D / 2;
  for (let i = 0; i < n - 1; i++) {
    const x = -span / 2 + W * (i + 1) + (rand() < 0.5 ? -1 : 1) * 1.3;
    const y0 = Math.max(floors1[i]!, floors1[i + 1]!) + ROOF;
    const top = floors2[i]! + ROOF + 0.9;
    if (top - y0 < 1) continue;
    ladder(b, x, y0, z2Front + 1.4, top, z2Front - 0.05);
  }

  // --- The yard: a cistern, the goat fold, drying racks, jars, a woodpile and a cart. ---
  const yardZ = z1Front + 7;
  const yard = (x: number, z: number): number => groundAt(t, x, z);
  // The cistern: a round stone kerb, dark still surface, a timber frame and bucket over it.
  {
    const cx = -span / 2 - 2.5 + rand() * 3, y = yard(cx, yardZ);
    b.cylinder('ashlar_stone_blocks', cx, y + 0.35, yardZ, 1.3, 1.4, 0.9, 12);
    b.cylinder('basalt_rock_face', cx, y + 0.78, yardZ, 1.05, 1.05, 0.04, 12);
    b.solid(cx, y + 0.45, yardZ, 2.5, 0.9, 2.5);
    for (const sx of [-1, 1]) b.box('charred_timber_beams', cx + sx * 1.2, y + 1.4, yardZ, 0.14, 2.1, 0.14);
    b.box('charred_timber_beams', cx, y + 2.4, yardZ, 2.7, 0.14, 0.14);
    b.cylinder('raw_timber', cx, y + 1.7, yardZ, 0.2, 0.17, 0.32, 8);
  }
  // The goat fold: a low dry stone wall round the goats, open toward the houses.
  const foldX = span / 2 + 1 + rand() * 2, foldZ = yardZ + 1, fw = 7, fd = 6;
  {
    const fy = yard(foldX, foldZ);
    const wall = (x: number, z: number, sx: number, sz: number): void => {
      const y = Math.min(yard(x - sx / 2, z - sz / 2), yard(x + sx / 2, z + sz / 2));
      b.box('basalt_rock_face', x, y + 0.35, z, sx, 1.1, sz);
      b.box('ashlar_stone_blocks', x, y + 0.92, z, sx + 0.06, 0.06, sz + 0.06);
      b.solid(x, y + 0.45, z, sx, 0.9, sz);
    };
    wall(foldX + fw / 2, foldZ, 0.5, fd);
    wall(foldX, foldZ + fd / 2, fw, 0.5);
    wall(foldX, foldZ - fd / 2, fw, 0.5);
    wall(foldX - fw / 2, foldZ + fd / 4 + 0.6, 0.5, fd / 2 - 1.2);
    const placed: Array<[number, number]> = [];
    const kind = LAND_STOCK.TERRA, want = 4 + Math.floor(rand() * 4);
    for (let tries = 0; placed.length < want && tries < want * 15; tries++) {
      const x = foldX + (rand() - 0.5) * (fw - 1.6), z = foldZ + (rand() - 0.5) * (fd - 1.6);
      if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING[kind] + 0.3)) continue;
      placed.push([x, z]);
      const [wx, wz] = place(t, x, z);
      b.at(0, 0, 0);
      beast(b, kind, wx, wz, rand() * Math.PI * 2, worldGround(wx, wz).y, rand);
      b.at(t.x, t.z, t.yaw, 0);
    }
    void fy;
  }
  // Drying racks before the houses, hung with ochre-red cloth.
  for (let k = 0; k < 2; k++) {
    const x = -span / 4 + k * span / 2 + (rand() - 0.5) * 2, z = z1Front + 3.4, y = yard(x, z);
    for (const sx of [-1.4, 1.4]) b.box('raw_timber', x + sx, y + 0.95, z, 0.1, 1.9, 0.1);
    b.box('raw_timber', x, y + 1.85, z, 3.0, 0.07, 0.07);
    for (let c = 0; c < 3; c++) b.box('terracotta', x - 0.9 + c * 0.9, y + 1.35, z, 0.7, 0.95, 0.03);
  }
  // Jars by the doors.
  for (let i = 0; i < n; i++) {
    if (rand() < 0.4) continue;
    const x = -span / 2 + W * (i + 0.5) + (rand() < 0.5 ? -1.8 : 1.8), z = z1Front + 0.6, y = floors1[i]! - 0.1;
    for (let j = 0; j < 1 + Math.floor(rand() * 3); j++) b.cylinder('terracotta', x + j * 0.5, y + 0.32, z, 0.16, 0.24, 0.64, 9);
  }
  // A woodpile and crates at the far end, a hand cart in the yard.
  {
    const [wx, wz] = place(t, -span / 2 - 1.6, z1Front + 1.2);
    b.at(0, 0, 0, worldGround(wx, wz).y);
    timberStack(b, wx, wz, t.yaw + Math.PI / 2, rand);
    const [cx, cz] = place(t, span / 4, yardZ + 2.5);
    clutter(b, cx, cz, worldGround(cx, cz).y, t.yaw, rand);
    const [px, pz] = place(t, -span / 4, yardZ + 1);
    parkedCart(b, px, pz, worldGround(px, pz).y, t.yaw + 2.2 + rand(), rand);
  }

  // --- The people: one at a door, one at the cistern, one by the fold; a sentry up on a roof. ---
  b.at(t.x, t.z, t.yaw, 0);
  const mid = Math.floor(n / 2), midX = -span / 2 + W * (mid + 0.5);
  b.post('household', midX + 1.4, z1Front + 1.1, 0, floors1[mid]! - 0.1);
  b.post('household', -span / 2 - 1, yardZ + 1.8, Math.PI, yard(-span / 2 - 1, yardZ + 1.8));
  b.post('porter', foldX - fw / 2 - 1.1, foldZ, Math.PI / 2, yard(foldX - fw / 2 - 1.1, foldZ));
  b.post('sentry', midX, Z1 + 1.5, 0, floors1[mid]! + ROOF);
  b.at(0, 0, 0);
}

/**
 * Every cliff house as it reads from afar, for the open world's far view: each house as a plain block of ochre stone, a
 * hand's breadth inside the near build so the two never fight where both are drawn.
 */
export function buildFarCliffHouses(b: WorldBuilder, all: readonly CliffHouses[]): void {
  for (const t of all) {
    const span = t.fronts * W, { floors1, floors2 } = rowFloors(t);
    b.at(t.x, t.z, t.yaw, 0);
    // One block per house, from below its floor to under its roof, inside its walls.
    floors1.forEach((y, i) => b.box('basalt_rock_face', -span / 2 + W * (i + 0.5), y + 1.2, Z1 - 0.2, W - 0.6, 3.4, D - 0.8));
    floors2.forEach((y, i) => b.box('basalt_rock_face', -span / 2 + W * (i + 1), y + 1.2, Z2 - 0.2, W - 0.6, 3.4, D - 0.8));
  }
}
