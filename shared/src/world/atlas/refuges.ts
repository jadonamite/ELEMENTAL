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
import { wildEncounters } from './wild-encounters.js';

/**
 * AURA's refuges on its high ground (LORE.md: AURA, "high cliffs: wind towers and rope bridges", peaceable toward
 * everybody): up where the leas give way to bare rock and snow, a low hut of dry pale stone under a slate roof kept
 * open for anyone caught by the gale, a fog bell on its frame to guide walkers in, pale streamers on a pole, a bench
 * against the wall and wood stacked by the door, the keeper and a walker resting. Each stands at (x, z), the ground
 * there at `y`, its door looking along `yaw`. One chance of a refuge in each 600 m square, worked out the first time
 * its square is wanted, so it needs no plan.
 */
export interface Refuge { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 600, CHANCE = 0.5, LOW = 750, HIGH = 1700;
/** How far round its middle a refuge's hut, bell and pole reach: the country grows nothing there. */
export const REFUGE_RADIUS = 11;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, Refuge | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is AURA's dry open ground within 2.6 m of level out to the refuge's edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [6, REFUGE_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'AURA' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > 2.6) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, REFUGE_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = REFUGE_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onWindTower(x, z, m + 100) || onMill(x, z, m) || onLeap(x, z, m + 100)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function refugeAt(ix: number, iz: number): Refuge | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: Refuge | null = null;
  if (hash(ix, iz, 71) < CHANCE) {
    for (let k = 0; k < 10 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 72 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 90 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'AURA') break;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y < LOW || g.y > HIGH) continue;
      if (!level(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(hash(ix, iz, 110) * Math.PI * 2e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 111) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The refuges whose middle is in a box. */
export function refugesIn(x0: number, z0: number, x1: number, z1: number): Refuge[] {
  const out: Refuge[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = refugeAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a refuge's ground, `margin` metres round it counted in. */
export function onRefuge(x: number, z: number, margin = 0): boolean {
  const r = REFUGE_RADIUS + margin;
  return refugesIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
