import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Mill } from '../../../shared/src/world/atlas/mills.js';
import { seeded, WorldBuilder } from './builder.js';
import { beast, STOCK_SPACING } from './livestock.js';
import { parkedCart, sack } from './street.js';
import { townHouse, withHouseForm } from './style-kit.js';
import { nationHouseForm, nationSwap } from './nation-style.js';

/**
 * One of AURA's mills (shared/src/world/atlas/mills.ts), alone on a rise of the open leas: a white tower on a pale
 * stone footing, a gallery round it, its slate cap turned so the sails face the gale, the tail pole down to the ground
 * behind; the miller's house beside it, a dry-stone fold of sheep, the millstone waiting by the door, sacks of grain
 * and meal, a cart; the miller, the household and the carters. The sails look out along the mill's yaw; they turn, so
 * they are built apart (millSails) and set going by mill-sails.ts.
 */

/** The tower: its foot and top radius, its height over the footing, and the cap's height over that. */
export const TOWER = { r0: 3.0, r1: 2.1, h: 11, cap: 2.4 } as const;
const SAIL = 7.0;
/** Where the sails' hub stands in the mill's frame: its height and how far out in front of the tower's middle. */
export function millHub(t: Mill): { y: number; z: number } {
  return { y: towerFloor(t) + TOWER.h + 0.9, z: TOWER.r1 + 1.6 };
}

/**
 * A mill's four sails about their hub at the builder's origin, in its x-y plane, looking along +z: each a stock with
 * its lattice frame, the cloth spread on most of them and reefed on the others, as the mill's own seed has it.
 */
export function millSails(b: WorldBuilder, seed: number): void {
  const rand = seeded(seed ^ 0x5a11);
  b.box('blackened_rusted_iron', 0, 0, 0, 0.7, 0.7, 0.4);
  const mid = SAIL / 2 + 0.4, off = 0.95;
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2, ux = -Math.sin(a), uy = Math.cos(a), px = Math.cos(a), py = Math.sin(a);
    b.box('raw_timber', ux * mid, uy * mid, 0.1, 0.2, SAIL, 0.2, { z: a });
    b.box('raw_timber', ux * (mid + 0.5) + px * off * 1.9, uy * (mid + 0.5) + py * off * 1.9, 0.12, 0.07, SAIL - 1.6, 0.07, { z: a });
    for (let j = 0; j < 6; j++) {
      const d = 1.6 + j * ((SAIL - 1.6) / 5);
      b.box('raw_timber', ux * d + px * off, uy * d + py * off, 0.12, 1.9, 0.06, 0.06, { z: a });
    }
    if (k === 0 || rand() < 0.75) b.box('sail_cloth', ux * (mid + 0.5) + px * off, uy * (mid + 0.5) + py * off, 0.16, 1.8, SAIL - 1.7, 0.03, { z: a });
  }
}

/** The miller's house's middle in the mill's frame. */
const HOUSE = { x: -11, z: -1, w: 6.4, d: 5.6 } as const;

/** The tower's floor: its footing lifts it just clear of the highest ground round its foot. Shared with the far view. */
export function towerFloor(t: Mill): number {
  let hi = t.y;
  for (let k = 0; k < 8; k++) hi = Math.max(hi, worldGround(t.x + Math.sin(k) * TOWER.r0, t.z + Math.cos(k) * TOWER.r0).y);
  return hi + 0.3;
}

export function buildMill(b: WorldBuilder, t: Mill): void {
  const swap = nationSwap('AURA');
  withHouseForm(nationHouseForm('AURA'), () => { if (swap) b.restyled(swap, () => mill(b, t)); else mill(b, t); });
}

function mill(b: WorldBuilder, t: Mill): void {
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

  // --- The tower on its footing, banded, a door at the back, small windows up it. ---
  const F = towerFloor(t), top = F + TOWER.h;
  const at = (h: number): number => TOWER.r0 + (TOWER.r1 - TOWER.r0) * (h / TOWER.h);
  {
    const low = lowAround(0, 0, TOWER.r0 + 0.5) - 0.4;
    b.cylinder('pale_stone', 0, (low + F) / 2, 0, TOWER.r0 + 0.45, TOWER.r0 + 0.6, F - low, 14);
    b.cylinder('lime_plaster', 0, F + TOWER.h / 2, 0, TOWER.r1, TOWER.r0, TOWER.h, 14);
    for (const h of [0.15, 5.6]) b.cylinder('pale_stone', 0, F + h, 0, at(h) + 0.06, at(h) + 0.06, 0.3, 14);
    b.solid(0, F + 3, 0, TOWER.r0 * 1.5, 6, TOWER.r0 * 1.5);
    b.solid(0, F + 8.5, 0, TOWER.r1 * 1.5, 5, TOWER.r1 * 1.5);
    b.solid(0, (low + F) / 2, 0, TOWER.r0 * 1.9, F - low, TOWER.r0 * 1.9);
    // The door, at the back, away from the sails.
    b.box('raw_timber', 0, F + 1.05, -at(1) - 0.02, 1.1, 2.1, 0.12);
    b.box('pale_stone', 0, F + 2.2, -at(2.2) - 0.03, 1.5, 0.22, 0.2);
    // Windows, one each floor, round the tower.
    for (const [h, a] of [[3.2, 1.6], [6.6, -1.4], [9.2, 0.4]] as const) {
      const r = at(h) + 0.02;
      b.at(t.x, t.z, t.yaw + a, 0);
      b.box('window', 0, F + h, -r, 0.5, 0.7, 0.08);
      b.box('pale_stone', 0, F + h - 0.42, -r - 0.04, 0.7, 0.1, 0.16);
      b.at(t.x, t.z, t.yaw, 0);
    }
  }

  // --- The gallery a third of the way up, its posts and rail, a stair up to it. ---
  {
    // Low enough that the sails sweep clear above its rail.
    const g = F + 3.0, R = at(3.0) + 1.3;
    b.cylinder('raw_timber', 0, g, 0, R, R, 0.16, 16, true);
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      // In a frame turned to face out from the tower here: a rail post at the edge, a strut up from the wall.
      b.at(t.x, t.z, t.yaw + a, 0);
      b.box('raw_timber', 0, g + 0.55, R - 0.1, 0.08, 1.0, 0.08);
      b.box('raw_timber', 0, g - 0.55, at(2.5) + 0.55, 0.1, 1.4, 0.1, { x: 0.7 });
    }
    b.at(t.x, t.z, t.yaw, 0);
    b.cylinder('raw_timber', 0, g + 1.05, 0, R - 0.1, R - 0.1, 0.07, 16, true);
  }

  // --- The cap, turned into the gale; the windshaft out to the sails (they turn, see mill-sails.ts), and the tail pole
  // down behind. ---
  {
    b.cylinder('roof_slates', 0, top + TOWER.cap / 2, 0, 0.35, TOWER.r1 + 0.45, TOWER.cap, 12);
    b.cylinder('raw_timber', 0, top + 0.12, 0, TOWER.r1 + 0.5, TOWER.r1 + 0.5, 0.24, 12);
    const hub = millHub(t);
    b.box('raw_timber', 0, hub.y, (hub.z + TOWER.r1 - 0.5) / 2 - 0.2, 0.42, 0.42, hub.z - TOWER.r1 + 0.4, { x: -0.08 });
    // The tail pole from the cap's back down to a post in the ground.
    const z0 = -TOWER.r1 - 0.3, y0 = top + 0.3, z1 = -9, y1 = ground(0, z1) + 0.7, dz = z0 - z1, dy = y0 - y1;
    b.box('raw_timber', 0, (y0 + y1) / 2, (z0 + z1) / 2, 0.24, Math.hypot(dz, dy), 0.24, { x: Math.atan2(dz, dy) });
    b.box('raw_timber', 0, ground(0, z1) + 0.45, z1, 0.3, 0.9, 0.3);
    b.solid(0, ground(0, z1) + 0.45, z1, 0.4, 0.9, 0.4);
  }

  // --- The millstone waiting by the door, sacks of grain stacked against the tower. ---
  {
    const y = ground(3.4, -4.4);
    b.cylinder('pale_stone', 3.4, y + 0.17, -4.4, 0.85, 0.85, 0.34, 14);
    b.box('basalt_rock_face', 3.4, y + 0.35, -4.4, 0.3, 0.02, 0.3);
    b.solid(3.4, y + 0.17, -4.4, 1.6, 0.34, 1.6);
    b.at(0, 0, 0);
    for (let k = 0; k < 5; k++) {
      const [wx, wz] = world(-1.8 - k * 0.55, -3.4 - (k % 2) * 0.3);
      sack(b, wx, wz, worldGround(wx, wz).y, rand);
    }
    b.at(t.x, t.z, t.yaw, 0);
    b.light(0, F + 2.5, -at(2.5) - 0.4, 0xffc070, 0.7, 6, 0.2);
  }

  // --- The miller's house beside the mill. ---
  {
    const floor = Math.max(ground(HOUSE.x, HOUSE.z), ground(HOUSE.x - HOUSE.w / 2, HOUSE.z), ground(HOUSE.x + HOUSE.w / 2, HOUSE.z)) + 0.15;
    const [hx, hz] = world(HOUSE.x, HOUSE.z);
    b.at(0, 0, 0);
    townHouse(b, { x: hx, z: hz, y: floor, yaw: t.yaw + Math.PI / 2, w: HOUSE.w, d: HOUSE.d, floors: rand() < 0.5 ? 2 : 1, rank: 'common', lantern: true, footing: 0.5 }, rand);
    b.at(t.x, t.z, t.yaw, 0);
    b.post('household', HOUSE.x + HOUSE.d / 2 + 1.2, HOUSE.z + 1, Math.PI / 2, ground(HOUSE.x + HOUSE.d / 2 + 1.2, HOUSE.z + 1));
  }

  // --- A dry-stone fold of sheep below the mill. ---
  {
    const fx = 10, fz = -5, R = 5;
    for (let k = 0; k < 18; k++) {
      if (k === 4) continue; // the gate
      const a = (k / 18) * Math.PI * 2, x = fx + Math.sin(a) * R, z = fz + Math.cos(a) * R, gy = ground(x, z);
      // A frame at the stone, turned so its x runs along the wall.
      const [wx, wz] = world(x, z);
      b.at(wx, wz, t.yaw + a, 0);
      b.box('pale_stone', 0, gy + 0.42, 0, 1.8, 0.95, 0.55, { y: (rand() - 0.5) * 0.1 });
      b.solid(0, gy + 0.42, 0, 1.8, 0.95, 0.55);
    }
    b.at(t.x, t.z, t.yaw, 0);
    const placed: Array<[number, number]> = [];
    const want = 4 + Math.floor(rand() * 4);
    for (let tries = 0; placed.length < want && tries < want * 15; tries++) {
      const a = rand() * Math.PI * 2, r = Math.sqrt(rand()) * (R - 1.4), x = fx + Math.sin(a) * r, z = fz + Math.cos(a) * r;
      if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING.sheep + 0.3)) continue;
      placed.push([x, z]);
      const [wx, wz] = world(x, z);
      b.at(0, 0, 0);
      beast(b, 'sheep', wx, wz, rand() * Math.PI * 2, worldGround(wx, wz).y, rand);
      b.at(t.x, t.z, t.yaw, 0);
    }
    const ga = (4 / 18) * Math.PI * 2;
    b.post('porter', fx + Math.sin(ga) * (R + 1.2), fz + Math.cos(ga) * (R + 1.2), ga + Math.PI, ground(fx + Math.sin(ga) * (R + 1.2), fz + Math.cos(ga) * (R + 1.2)));
  }

  // --- A cart come up with grain; the miller at the door, a carter at the cart. ---
  {
    const [cx, cz] = world(-3.5, -9);
    b.at(0, 0, 0);
    parkedCart(b, cx, cz, worldGround(cx, cz).y, t.yaw + 0.4 + rand() * 0.5, rand);
    b.at(t.x, t.z, t.yaw, 0);
    b.post('keeper', 0.6, -at(0) - 1.4, 0, ground(0.6, -at(0) - 1.4));
    b.post('porter', -2.2, -7.8, 0.3, ground(-2.2, -7.8));
  }
  b.at(0, 0, 0);
}

/** Every mill as it reads from afar: the tower and its cap as plain shapes, inside the near ones. */
export function buildFarMills(b: WorldBuilder, all: readonly Mill[]): void {
  for (const t of all) {
    b.at(t.x, t.z, t.yaw, 0);
    const F = towerFloor(t);
    b.cylinder('lime_plaster', 0, F + TOWER.h / 2, 0, TOWER.r1 - 0.08, TOWER.r0 - 0.08, TOWER.h - 0.2, 8);
    b.cylinder('roof_slates', 0, F + TOWER.h + TOWER.cap / 2 - 0.1, 0, 0.3, TOWER.r1 + 0.3, TOWER.cap - 0.3, 8);
  }
  b.at(0, 0, 0);
}
