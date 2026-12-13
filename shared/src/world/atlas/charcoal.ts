import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { offRoad } from './off-road.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { STEADING_PLACES } from './steading-places.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onBloomery } from './bloomeries.js';
import { wildEncounters } from './wild-encounters.js';

/**
 * IGNIS's charcoal burners (LORE.md: IGNIS, the forge nation; its bloomeries out in the country want charcoal): in
 * the open country, a burners' camp on a level clearing, one clamp smouldering under its skin of earth and ash, a
 * second stack of billets half raised, the collier's turf hut, wood stacked to season and the charcoal sacked for the
 * bloomeries, the colliers at work. Each stands at (x, z), the ground there at `y`, turned `yaw`. One chance of a camp
 * in each 512 m square, worked out the first time its square is wanted, so it needs no plan.
 */
export interface Clamp { x: number; y: number; z: number; yaw: number; seed: number }

const SQUARE = 512, CHANCE = 0.55;
/** How far round its middle a camp's clamps, hut and stacks reach: the country grows nothing there. */
export const CLAMP_RADIUS = 14;

function hash(a: number, b: number, c: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917) ^ Math.imul(c | 0, 668265263);
  v = Math.imul(v ^ (v >>> 15), 2654435761);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

const squares = new Map<string, Clamp | null>();
let foes: ReturnType<typeof wildEncounters> | null = null;

/** Whether the ground round (x, z) is IGNIS's dry open country within 1.8 m of level out to the camp's edge. */
function level(x: number, z: number, y: number): boolean {
  for (let k = 0; k < 12; k++) for (const r of [6, CLAMP_RADIUS]) {
    const a = (k / 12) * Math.PI * 2, px = x + Math.sin(a) * r, pz = z + Math.cos(a) * r, g = worldGround(px, pz);
    if (g.nation !== 'IGNIS' || g.water !== null || g.kind !== 'land' || zoneOwned(px, pz) || Math.abs(g.y - y) > 1.8) return false;
  }
  return true;
}

/** Whether (x, z) is clear of the roads, the farms, every place and the wild beasts' haunts. */
function clear(x: number, z: number): boolean {
  if (!offRoad(x, z, CLAMP_RADIUS + 6)) return false;
  if (HAMLET_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 160) || STEADING_PLACES.some(h => Math.hypot(h.x - x, h.z - z) < 90)) return false;
  const m = CLAMP_RADIUS + 10;
  if (fieldAt(x, z, m) || onLanding(x, z, m) || onWayside(x, z, m) || onRuin(x, z, m) || onBloomery(x, z, m + 60)) return false;
  foes ??= wildEncounters();
  return !foes.some(f => Math.hypot(f.x - x, f.z - z) < 250);
}

function clampAt(ix: number, iz: number): Clamp | null {
  const key = `${ix},${iz}`;
  if (squares.has(key)) return squares.get(key)!;
  let out: Clamp | null = null;
  if (hash(ix, iz, 21) < CHANCE) {
    for (let k = 0; k < 4 && !out; k++) {
      const x = (ix + 0.15 + hash(ix, iz, 22 + k) * 0.7) * SQUARE, z = (iz + 0.15 + hash(ix, iz, 40 + k) * 0.7) * SQUARE;
      const g = worldGround(x, z);
      if (g.nation !== 'IGNIS') break;
      if (g.water !== null || g.kind !== 'land' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds' || g.y > 1100) continue;
      if (!level(x, z, g.y) || !clear(x, z)) continue;
      out = { x: Math.round(x * 100) / 100, y: Math.round(g.y * 100) / 100, z: Math.round(z * 100) / 100, yaw: Math.round(hash(ix, iz, 60) * Math.PI * 2e4) / 1e4,
        seed: Math.floor(hash(ix, iz, 61) * 1e9) };
    }
  }
  squares.set(key, out);
  return out;
}

/** The camps whose middle is in a box. */
export function clampsIn(x0: number, z0: number, x1: number, z1: number): Clamp[] {
  const out: Clamp[] = [];
  for (let ix = Math.floor(x0 / SQUARE); ix <= Math.floor((x1 - 1e-6) / SQUARE); ix++) for (let iz = Math.floor(z0 / SQUARE); iz <= Math.floor((z1 - 1e-6) / SQUARE); iz++) {
    const t = clampAt(ix, iz);
    if (t && t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1) out.push(t);
  }
  return out;
}

/** Whether a point lies on a burners' camp, `margin` metres round it counted in. */
export function onClamp(x: number, z: number, margin = 0): boolean {
  const r = CLAMP_RADIUS + margin;
  return clampsIn(x - r, z - r, x + r, z + r).some(t => Math.hypot(t.x - x, t.z - z) < r);
}
