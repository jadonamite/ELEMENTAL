import { worldLand } from './world.js';
import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { hamletName, hamlets, offRoad, steadings } from './country.js';
import { WORLD_PLACES } from './places.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { isleSitesNear } from './isle-sites.js';
import { type CliffHouses } from './cliff-houses.js';

/**
 * Works out where TERRA's cliff houses stand (see atlas/cliff-houses.ts): at the foot of a canyon wall, where the
 * ground in front is a level floor for a yard and the wall behind climbs steeply, well off the roads and clear of the
 * hamlets, farms, ruins and everything else, spread apart. Slow, since it needs the hamlets and farms:
 * scripts/cliff-houses.ts writes the result to atlas/cliff-house-plan.ts.
 */

const STEP = 180, APART = 1500, MAX = 28, DIRS = 24;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** Whether (x, z) is TERRA's dry open ground. */
function open(x: number, z: number): number | null {
  const g = worldGround(x, z);
  if (g.water !== null || g.kind !== 'land' || g.nation !== 'TERRA' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds') return null;
  return g.y;
}

/**
 * The way out from a cliff at (x, z), if one rises behind it: steep for a good height a few metres back, the floor in
 * front and to either side level enough for the yard. With the yard's floor height.
 */
export function cliffAt(x: number, z: number): { yaw: number; y: number } | null {
  const y = open(x, z);
  if (y === null) return null;
  let best: { yaw: number; y: number; rise: number } | null = null;
  for (let k = 0; k < DIRS; k++) {
    const yaw = (k / DIRS) * Math.PI * 2, fx = Math.sin(yaw), fz = Math.cos(yaw);
    // Behind (against yaw): the wall.
    const back = (d: number): number | null => open(x - fx * d, z - fz * d);
    const b8 = back(8), b16 = back(16), b26 = back(26);
    if (b8 === null || b16 === null || b26 === null) continue;
    if (b8 - y < 4 || b16 - y < 10 || b26 - y < 18) continue;
    // In front and to the sides: the yard.
    let level = true;
    for (const [u, v] of [[0, 6], [0, 14], [-14, 4], [14, 4], [-10, 12], [10, 12]] as const) {
      const py = open(x + fz * u + fx * v, z - fx * u + fz * v);
      if (py === null || Math.abs(py - y) > 2.2) { level = false; break; }
    }
    if (!level) continue;
    const rise = b26 - y;
    if (!best || rise > best.rise) best = { yaw, y, rise };
  }
  return best && { yaw: best.yaw, y: best.y };
}

/** Every cliff house. */
export function planCliffHouses(): CliffHouses[] {
  const out: CliffHouses[] = [];
  const towns = [...hamlets(), ...steadings()], foes = wildEncounters();
  const spots: Array<{ x: number; z: number; key: number; turn: number }> = [];
  for (let ix = -200; ix <= 200; ix++) for (let iz = -200; iz <= 200; iz++) {
    const x = ix * STEP + (hash(ix + 57, iz - 13) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 271, ix + 33) - 0.5) * STEP * 0.6;
    const land = worldLand(x, z);
    if (land.nation !== 'TERRA' || land.inland < 150) continue;
    spots.push({ x, z, key: hash(ix * 13 + 7, iz * 19 + 1), turn: hash(ix - 97, iz + 305) });
  }
  spots.sort((a, b) => a.key - b.key);
  // Names already given to a place are not given again.
  const taken = new Set(WORLD_PLACES.filter(p => !p.id.startsWith('cliff-houses:')).map(p => p.name.split(' ')[0]));
  let k = 120;
  for (const s of spots) {
    if (out.length >= MAX) break;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    if (!offRoad(s.x, s.z, 60)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 450) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 220)) continue;
    if (fieldAt(s.x, s.z, 80) || onWayside(s.x, s.z, 150) || onRuin(s.x, s.z, 150) || onLanding(s.x, s.z, 150) || isleSitesNear(s.x, s.z, 120).length) continue;
    // The cliff's foot near the spot: walk in toward the nearest wall until the ground starts to climb.
    let found: { x: number; z: number; yaw: number; y: number } | null = null;
    for (let r = 0; r <= 60 && !found; r += 12) for (let k = 0; k < (r ? 8 : 1) && !found; k++) {
      const a = (k / 8) * Math.PI * 2, x = s.x + Math.sin(a) * r, z = s.z + Math.cos(a) * r;
      const c = cliffAt(x, z);
      if (c) found = { x, z, ...c };
    }
    if (!found) continue;
    const n = out.length;
    const nextName = (): string => { while (taken.has(hamletName('TERRA', k))) k++; const name = hamletName('TERRA', k++); taken.add(name); return name; };
    out.push({
      id: `cliff-houses:terra:${n}`, name: `${nextName()} Cliff Houses`,
      x: round(found.x, 2), y: round(found.y, 2), z: round(found.z, 2), yaw: round(found.yaw, 4), fronts: 3 + Math.floor(s.turn * 3), seed: Math.floor(s.turn * 1e9),
    });
  }
  return out;
}
