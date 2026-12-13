import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onCliffHouses } from './cliff-houses.js';
import { onQuarry } from './quarries.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * TERRA's vine terraces (LORE.md: TERRA, "the richest nation after Chromara", a canyon fortress cut into ochre
 * cliffs): on the open slopes of its canyon country, steps of ochre stone walls hold up level beds of soil, each
 * planted in rows of vines on posts and wires, stairs climbing from bed to bed, the pickers at work with their
 * baskets and a cart at the foot for the crop. Each stands at (x, z) on the slope, the ground there at `y`, its beds
 * climbing along `yaw` (uphill). One chance of a set in each 640 m square, worked out the first time its square is
 * wanted, so it needs no plan.
 */
export interface Terraces { x: number; y: number; z: number; yaw: number; seed: number }

/** The square a set may be in, how likely one is in each; how far its beds reach along the slope and across it. */
const SQUARE = 640, CHANCE = 0.55;
export const TERRACE_ALONG = 16, TERRACE_ACROSS = 13;
/** How far round its middle a set's beds, stairs and cart reach: the country grows nothing there. */
export const TERRACE_RADIUS = 22;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 3266489917);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, Terraces | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** TERRA's dry open ground at (x, z), or null. */
function open(x: number, z: number): number | null {
  const g = worldGround(x, z);
  if (g.nation !== 'TERRA' || g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds') return null;
  return g.y;
}

/**
 * The uphill heading at (x, z) if the slope there is a steady one the beds can be cut into: rising 1.5 to 6 m over
 * each 8 m bed along it all the way, and within 2.5 m of level across it, the whole of it TERRA's open ground.
 */
export function terraceSlope(x: number, z: number): number | null {
  const y = open(x, z);
  if (y === null || y > 1100) return null;
  const gx = (worldGround(x + 6, z).y - worldGround(x - 6, z).y) / 12, gz = (worldGround(x, z + 6).y - worldGround(x, z - 6).y) / 12;
  if (Math.hypot(gx, gz) < 0.18) return null;
  const yaw = Math.atan2(gx, gz), s = Math.sin(yaw), c = Math.cos(yaw);
  let prev = -Infinity;
  for (let v = -TERRACE_ALONG; v <= TERRACE_ALONG; v += 8) {
    const row: number[] = [];
    for (const u of [-TERRACE_ACROSS, 0, TERRACE_ACROSS]) {
      const py = open(x + u * c + v * s, z - u * s + v * c);
      if (py === null) return null;
      row.push(py);
    }
    if (Math.max(...row) - Math.min(...row) > 2.5) return null;
    const mid = row[1]!;
    if (prev > -Infinity && (mid - prev < 1.5 || mid - prev > 6)) return null;
    prev = mid;
  }
  return yaw;
}

/** The set in one square, if it has one. */
function terracesAt(ix: number, iz: number): Terraces | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: Terraces | null = null;
  if (hash(ix, iz, 11) < CHANCE) {
    // A few tries round the square's point for a steady slope.
    for (let k = 0; k < 6 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 12 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 30 + k) * 0.7) * SQUARE;
      if (worldGround(x, z).nation !== 'TERRA') break;
      const yaw = terraceSlope(x, z);
      if (yaw === null || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(worldGround(x, z).y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(yaw * 1e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 50) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, TERRACE_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 170) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 100)) return false;
  const m = TERRACE_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onCliffHouses(x, z, m) || onQuarry(x, z, m)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

/** The sets whose middle is in a box. */
export function terracesIn(x0: number, z0: number, x1: number, z1: number): Terraces[] {
  const out: Terraces[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = terracesAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a set of terraces, `margin` metres round it counted in. */
export function onTerraces(x: number, z: number, margin = 0): boolean {
  const r = TERRACE_RADIUS + margin;
  return terracesIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
