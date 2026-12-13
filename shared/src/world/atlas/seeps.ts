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
import { onDrillYard } from './drill-yards.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * IGNIS's lava seeps (LORE.md: IGNIS is "a volcanic forge city: black stone, ember-lit streets"): out on its broken
 * slopes, where the open country is too steep to farm or camp on, the ground splits and the fire under the land shows
 * through. A seep is a few glowing cracks in a fan of cooled black crust, steam rising off them, basalt slabs heaved
 * up round the edge, iron stakes and a chain to keep the careless off, and a slag-picker with a basket gathering the
 * glassy clinker the forges buy. Each stands at (x, z), the ground there at `y`, its fan running down `yaw`. One chance
 * of a seep in each 600 m square, worked out the first time its square is wanted, so it needs no plan.
 */
export interface Seep { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 600, CHANCE = 0.35;
/** How far round its middle a seep's crust, cracks and slabs reach: the country grows nothing there. */
export const SEEP_RADIUS = 13;
/** The most the ground may rise or fall across a seep: a broken slope, not a cliff. */
export const SEEP_FALL = 7;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, Seep | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is IGNIS's dry open country, falling no more than SEEP_FALL out to the edge. */
function fits(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [6, SEEP_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'IGNIS' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > SEEP_FALL * (r / SEEP_RADIUS)) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, SEEP_RADIUS + 8)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 200) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 120)) return false;
  const m = SEEP_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onBloomery(x, z, m + 40) || onClamp(x, z, m + 40) || onDrillYard(x, z, m + 40)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

/** Which way the ground falls steepest from (x, z), over 16 directions 8 m out. */
function downhill(x: number, z: number, y: number): number {
  let best = 0, drop = -Infinity;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, d = y - worldGround(x + Math.sin(a) * 8, z + Math.cos(a) * 8).y;
    if (d > drop) { drop = d; best = a; }
  }
  return best;
}

function seepAt(ix: number, iz: number): Seep | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: Seep | null = null;
  if (hash(ix, iz, 501) < CHANCE) {
    for (let k = 0; k < 8 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 502 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 520 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'IGNIS') break;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y > 1100) continue;
      if (!fits(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(downhill(x, z, g.y) * 1e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 541) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The lava seeps whose middle is in a box. */
export function seepsIn(x0: number, z0: number, x1: number, z1: number): Seep[] {
  const out: Seep[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = seepAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a lava seep, `margin` metres round it counted in. */
export function onSeep(x: number, z: number, margin = 0): boolean {
  const r = SEEP_RADIUS + margin;
  return seepsIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
