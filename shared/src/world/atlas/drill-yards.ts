import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onBloomery } from './bloomeries.js';
import { onClamp } from './charcoal.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * IGNIS's drill yards (LORE.md: IGNIS, "at war with everyone", arrogant and ambitious; it favours the sword): out in
 * its open country, a company's yard of beaten earth where the levies train, a row of canvas tents, a rack of practice
 * swords and shields, straw men on posts to cut at, a sparring ring staked out with rope, a crimson standard, a
 * brazier, a sergeant watching and the levies at drill. Each stands at (x, z), the ground there at `y`, its tents
 * along the back and its mouth looking along `yaw`. One chance of a yard in each 700 m square, worked out the first
 * time its square is wanted, so it needs no plan.
 */
export interface DrillYard { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 700, CHANCE = 0.7;
/** How far round its middle a yard's tents, ring and racks reach: the country grows nothing there. */
export const DRILL_RADIUS = 18;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, DrillYard | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is IGNIS's dry open country within 1.6 m of level out to the yard's edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [8, DRILL_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'IGNIS' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > 1.6) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, DRILL_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = DRILL_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onBloomery(x, z, m + 60) || onClamp(x, z, m + 40)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function yardAt(ix: number, iz: number): DrillYard | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: DrillYard | null = null;
  if (hash(ix, iz, 121) < CHANCE) {
    for (let k = 0; k < 8 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 122 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 140 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'IGNIS') break;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y > 1100) continue;
      if (!level(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(hash(ix, iz, 160) * Math.PI * 2e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 161) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The drill yards whose middle is in a box. */
export function drillYardsIn(x0: number, z0: number, x1: number, z1: number): DrillYard[] {
  const out: DrillYard[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = yardAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a drill yard, `margin` metres round it counted in. */
export function onDrillYard(x: number, z: number, margin = 0): boolean {
  const r = DRILL_RADIUS + margin;
  return drillYardsIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
