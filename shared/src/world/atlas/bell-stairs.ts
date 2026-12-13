import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onWindTower } from './wind-towers.js';
import { onMill } from './mills.js';
import { onLeap } from './leaps.js';
import { onRefuge } from './refuges.js';
import { onHarp } from './harps.js';
import { onBleachGreen } from './bleach-greens.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * AURA's bell stairs (LORE.md: AURA, "high cliffs, wind towers and rope bridges", pale white and peaceable): on its
 * steep middle slopes, a flight of pale stone steps climbing straight up the hill between poles hung with streamers,
 * and at its head a small open bell-house of pale stone under a slate roof, its bell hung so the wind off the heights
 * rings it, a bowl of offerings below it and a bench to sit and look out from. Each stands at (x, z), the ground there
 * at `y`; the slope falls along `yaw`, so the stair climbs against it and the bell-house sits at the top. One chance
 * in each 650 m square, worked out the first time its square is wanted, so it needs no plan.
 */
export interface BellStair { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 650, CHANCE = 0.24, LOW = 150, HIGH = 1300;
/** How far round its middle a stair, its poles and its bell-house reach: the country grows nothing there. */
export const BELL_RADIUS = 12;
/** The stair runs from `BELL_FOOT` downhill of the middle up to the bell-house `BELL_HEAD` uphill of it. */
export const BELL_FOOT = 9, BELL_HEAD = 8;
/** The least and most the ground climbs from the stair's foot to its head: a real slope, not a cliff. */
export const BELL_CLIMB = [2.5, 10] as const;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, BellStair | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Which way the ground falls steepest from (x, z), over 16 directions 8 m out. */
function downhill(x: number, z: number, y: number): number {
  let best = 0, drop = -Infinity;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, d = y - worldGround(x + Math.sin(a) * 8, z + Math.cos(a) * 8).y;
    if (d > drop) { drop = d; best = a; }
  }
  return best;
}

/** Whether the ground round (x, z) is AURA's dry open country, and climbs a real slope from foot to head along `yaw`. */
function fits(x: number, z: number, y: number, yaw: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [6, BELL_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'AURA' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > BELL_CLIMB[1]) return false;
  }
  const s = Math.sin(yaw), c = Math.cos(yaw);
  const foot = worldGround(x + s * BELL_FOOT, z + c * BELL_FOOT).y, head = worldGround(x - s * BELL_HEAD, z - c * BELL_HEAD).y;
  return head - foot >= BELL_CLIMB[0] && head - foot <= BELL_CLIMB[1];
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, BELL_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = BELL_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onWindTower(x, z, m + 60) || onMill(x, z, m) || onLeap(x, z, m + 40)
    || onRefuge(x, z, m + 40) || onHarp(x, z, m + 40) || onBleachGreen(x, z, m + 20)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function stairAt(ix: number, iz: number): BellStair | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: BellStair | null = null;
  if (hash(ix, iz, 561) < CHANCE) {
    for (let k = 0; k < 8 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 562 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 580 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'AURA') break;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y < LOW || g.y > HIGH) continue;
      const yaw = Math.round(downhill(x, z, g.y) * 1e4) / 1e4;
      if (!fits(x, z, g.y, yaw) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw, seed: Math.floor(hash(ix, iz, 601) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The bell stairs whose middle is in a box. */
export function bellStairsIn(x0: number, z0: number, x1: number, z1: number): BellStair[] {
  const out: BellStair[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = stairAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a bell stair, `margin` metres round it counted in. */
export function onBellStair(x: number, z: number, margin = 0): boolean {
  const r = BELL_RADIUS + margin;
  return bellStairsIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
