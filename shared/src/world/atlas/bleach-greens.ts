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
import { wildEncounters } from './wild-encounters.js';

/**
 * AURA's bleaching greens (LORE.md: AURA, the wind nation in pale white, whose people fly gliders and carry war fans):
 * on level leas of its middle slopes, the pale cloth its sails, gliders and streamers are made from stretched on
 * tenter frames to whiten in sun and wind, rows of it bellying in the gale; a vat of lye, bolts rolled and stacked,
 * an open drying shed, the bleachers at work. Each lies at (x, z), the ground there at `y`, its rows running across
 * `yaw`. One chance of a green in each 900 m square, worked out the first time its square is wanted, so it needs no
 * plan.
 */
export interface BleachGreen { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 900, CHANCE = 0.3, LOW = 120, HIGH = 900;
/** How far round its middle a green's frames, vat and shed reach: the country grows nothing there. */
export const BLEACH_RADIUS = 15;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, BleachGreen | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is AURA's dry open ground within 1.5 m of level out to the green's edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [7, BLEACH_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'AURA' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > 1.5) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, BLEACH_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = BLEACH_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onWindTower(x, z, m + 100) || onMill(x, z, m) || onLeap(x, z, m + 60) || onRefuge(x, z, m) || onHarp(x, z, m)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function greenAt(ix: number, iz: number): BleachGreen | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: BleachGreen | null = null;
  if (hash(ix, iz, 271) < CHANCE) {
    for (let k = 0; k < 10 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 272 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 290 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'AURA') break;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y < LOW || g.y > HIGH) continue;
      if (!level(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(hash(ix, iz, 310) * Math.PI * 2e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 311) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The bleaching greens whose middle is in a box. */
export function bleachGreensIn(x0: number, z0: number, x1: number, z1: number): BleachGreen[] {
  const out: BleachGreen[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = greenAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a bleaching green, `margin` metres round it counted in. */
export function onBleachGreen(x: number, z: number, margin = 0): boolean {
  const r = BLEACH_RADIUS + margin;
  return bleachGreensIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
