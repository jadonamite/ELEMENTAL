import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onTerraces } from './terraces.js';
import { onQuarry } from './quarries.js';
import { onCliffHouses } from './cliff-houses.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * TERRA's ochre works (LORE.md: TERRA, the canyon fortress cut into ochre cliffs, the richest nation after Chromara):
 * on level ground in its open country, where the earth runs red and yellow, a digging face cut into a bank of ochre
 * earth with its spoil heaped beside it, a row of stone-lined settling pits where the washed earth sinks out of the
 * water, racks of ochre cakes drying, the pigment sacked for the dyers and painters of the canyon towns, the diggers
 * and washers at work. Each lies at (x, z), the ground there at `y`, turned `yaw`. One chance of a works in each
 * 900 m square, worked out the first time its square is wanted, so it needs no plan.
 */
export interface OchreWorks { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 900, CHANCE = 0.2;
/** How far round its middle a works' bank, pits and racks reach: the country grows nothing there. */
export const OCHRE_RADIUS = 15;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, OchreWorks | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is TERRA's dry open country within 1.6 m of level out to the works' edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [6, OCHRE_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'TERRA' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > 1.6) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, OCHRE_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = OCHRE_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onTerraces(x, z, m + 30) || onQuarry(x, z, m + 60) || onCliffHouses(x, z, m + 30)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function worksAt(ix: number, iz: number): OchreWorks | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: OchreWorks | null = null;
  if (hash(ix, iz, 321) < CHANCE) {
    for (let k = 0; k < 8 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 322 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 340 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'TERRA') continue;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y > 700) continue;
      if (!level(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(hash(ix, iz, 360) * Math.PI * 2e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 361) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The ochre works whose middle is in a box. */
export function ochreWorksIn(x0: number, z0: number, x1: number, z1: number): OchreWorks[] {
  const out: OchreWorks[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = worksAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on an ochre works, `margin` metres round it counted in. */
export function onOchreWorks(x: number, z: number, margin = 0): boolean {
  const r = OCHRE_RADIUS + margin;
  return ochreWorksIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
