import { worldLand } from './world.js';
import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { hamletName, hamlets, offRoad, steadings } from './country.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { isleSitesNear } from './isle-sites.js';
import { type HerbGarden } from './herb-gardens.js';
import { WORLD_PLACES } from './places.js';

/**
 * Works out where AQUES's herb gardens stand (see atlas/herb-gardens.ts): on level dry ground in its open country, off
 * the roads but not far from them, clear of the hamlets, farms and everything else, spread apart. Slow, since it needs
 * the hamlets and farms: scripts/herb-gardens.ts writes the result to atlas/herb-garden-plan.ts.
 */

const STEP = 160, APART = 1200, MAX = 20;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** The ground's height at (x, z) if it is AQUES's dry open ground. */
function open(x: number, z: number): number | null {
  const g = worldGround(x, z);
  if (g.water !== null || g.kind !== 'land' || g.nation !== 'AQUES' || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds') return null;
  return g.y;
}

/** The floor height at (x, z) if the ground for 14 m round is open and within 1.6 m of level. */
function levelAt(x: number, z: number): number | null {
  const y = open(x, z);
  if (y === null) return null;
  let lo = y, hi = y;
  for (let k = 0; k < 12; k++) for (const r of [8, 16]) {
    const a = (k / 12) * Math.PI * 2, py = open(x + Math.sin(a) * r, z + Math.cos(a) * r);
    if (py === null) return null;
    lo = Math.min(lo, py); hi = Math.max(hi, py);
  }
  return hi - lo <= 1.6 ? y : null;
}

/** Every herb garden. */
export function planHerbGardens(): HerbGarden[] {
  const out: HerbGarden[] = [];
  const towns = [...hamlets(), ...steadings()], foes = wildEncounters();
  const spots: Array<{ x: number; z: number; key: number; turn: number }> = [];
  for (let ix = -220; ix <= 220; ix++) for (let iz = -220; iz <= 220; iz++) {
    const x = ix * STEP + (hash(ix + 37, iz - 89) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 401, ix + 19) - 0.5) * STEP * 0.6;
    const land = worldLand(x, z);
    if (land.nation !== 'AQUES' || land.inland < 60) continue;
    spots.push({ x, z, key: hash(ix * 29 + 11, iz * 7 + 13), turn: hash(ix - 143, iz + 77) });
  }
  spots.sort((a, b) => a.key - b.key);
  // Names already given to another place are not given again.
  const taken = new Set(WORLD_PLACES.filter(p => !p.id.startsWith('herb-garden:')).map(p => p.name.split(' ')[0]));
  let k = 160;
  for (const s of spots) {
    if (out.length >= MAX) break;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    if (!offRoad(s.x, s.z, 50)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 400) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 200)) continue;
    if (fieldAt(s.x, s.z, 60) || onWayside(s.x, s.z, 120) || onRuin(s.x, s.z, 120) || onLanding(s.x, s.z, 120) || isleSitesNear(s.x, s.z, 100).length) continue;
    const y = levelAt(s.x, s.z);
    if (y === null) continue;
    const n = out.length;
    while (taken.has(hamletName('AQUES', k))) k++;
    const name = hamletName('AQUES', k++);
    taken.add(name);
    out.push({ id: `herb-garden:aques:${n}`, name: `${name} Herb Garden`, x: round(s.x, 2), y: round(y, 2), z: round(s.z, 2), yaw: round(s.turn * Math.PI * 2, 4), seed: Math.floor(s.turn * 1e9) });
  }
  return out;
}
