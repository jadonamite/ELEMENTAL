import { worldLand } from './world.js';
import { hamletName, hamlets, offRoad, steadings } from './country.js';
import { WORLD_PLACES } from './places.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { isleSitesNear } from './isle-sites.js';
import { onCliffHouses } from './cliff-houses.js';
import { cliffAt } from './cliff-house-sites.js';
import { type Quarry } from './quarries.js';

/**
 * Works out where TERRA's quarries stand (see atlas/quarries.ts): at the foot of a canyon wall, with a level floor in
 * front for the yard, the same kind of ground the cliff houses take, but well apart from them, off the roads and clear
 * of the hamlets, farms and everything else. Slow, since it needs the hamlets and farms: scripts/quarries.ts writes the
 * result to atlas/quarry-plan.ts.
 */

const STEP = 170, APART = 1300, MAX = 22, FROM_HOUSES = 800;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** Every quarry. */
export function planQuarries(): Quarry[] {
  const out: Quarry[] = [];
  const towns = [...hamlets(), ...steadings()], foes = wildEncounters();
  const spots: Array<{ x: number; z: number; key: number; turn: number }> = [];
  for (let ix = -220; ix <= 220; ix++) for (let iz = -220; iz <= 220; iz++) {
    const x = ix * STEP + (hash(ix + 811, iz - 67) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 419, ix + 5) - 0.5) * STEP * 0.6;
    const land = worldLand(x, z);
    if (land.nation !== 'TERRA' || land.inland < 120) continue;
    spots.push({ x, z, key: hash(ix * 31 + 3, iz * 17 + 11), turn: hash(ix - 41, iz + 777) });
  }
  spots.sort((a, b) => a.key - b.key);
  // Names already given to a place are not given again.
  const taken = new Set(WORLD_PLACES.filter(p => !p.id.startsWith('quarry:')).map(p => p.name.split(' ')[0]));
  let k = 200;
  for (const s of spots) {
    if (out.length >= MAX) break;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    if (onCliffHouses(s.x, s.z, FROM_HOUSES) || !offRoad(s.x, s.z, 60)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 400) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 220)) continue;
    if (fieldAt(s.x, s.z, 80) || onWayside(s.x, s.z, 150) || onRuin(s.x, s.z, 150) || onLanding(s.x, s.z, 150) || isleSitesNear(s.x, s.z, 120).length) continue;
    let found: { x: number; z: number; yaw: number; y: number } | null = null;
    for (let r = 0; r <= 60 && !found; r += 12) for (let a = 0; a < (r ? 8 : 1) && !found; a++) {
      const t = (a / 8) * Math.PI * 2, x = s.x + Math.sin(t) * r, z = s.z + Math.cos(t) * r;
      const c = cliffAt(x, z);
      if (c) found = { x, z, ...c };
    }
    if (!found) continue;
    const n = out.length;
    while (taken.has(hamletName('TERRA', k))) k++;
    const name = hamletName('TERRA', k++);
    taken.add(name);
    out.push({ id: `quarry:terra:${n}`, name: `${name} Quarry`, x: round(found.x, 2), y: round(found.y, 2), z: round(found.z, 2), yaw: round(found.yaw, 4), seed: Math.floor(s.turn * 1e9) });
  }
  return out;
}
