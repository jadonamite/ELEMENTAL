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
import { WIND_TOWER_RADIUS, type WindTower } from './wind-towers.js';

/**
 * Works out where AURA's high wind towers stand (see atlas/wind-towers.ts): on crests of the heights, higher than the
 * ground round them, on a footing level enough for a plinth, well off the roads and clear of the hamlets, farms, ruins
 * and everything else, spread far apart. Slow, since it needs the hamlets and farms: scripts/high-towers.ts writes the
 * result to atlas/wind-tower-plan.ts.
 */

const STEP = 300, APART = 1700, MAX = 30, CREST = 140;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** The tower's floor if one can stand here: on dry AURA ground in the open world, its footing within a plinth's height. */
function floorAt(x: number, z: number): number | null {
  let high = -Infinity, low = Infinity;
  for (let k = 0; k < 13; k++) {
    const a = (k / 12) * Math.PI * 2, r = k === 12 ? 0 : WIND_TOWER_RADIUS - 4;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, g = worldGround(px, pz);
    if (g.water !== null || g.kind !== 'land' || g.nation !== 'AURA') return null;
    if (zoneOwned(px, pz) || walkSceneAt(px, pz) !== 'wilds') return null;
    high = Math.max(high, g.y); low = Math.min(low, g.y);
  }
  return high - low > 6 ? null : high;
}

/** Every high wind tower. */
export function planWindTowers(): WindTower[] {
  const out: WindTower[] = [];
  const towns = [...hamlets(), ...steadings()], foes = wildEncounters();
  const spots: Array<{ x: number; z: number; key: number; turn: number }> = [];
  for (let ix = -120; ix <= 120; ix++) for (let iz = -120; iz <= 120; iz++) {
    const x = ix * STEP + (hash(ix + 31, iz - 7) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 613, ix + 89) - 0.5) * STEP * 0.6;
    const land = worldLand(x, z);
    if (land.nation !== 'AURA' || land.inland < 150) continue;
    spots.push({ x, z, key: hash(ix * 11 + 5, iz * 17 + 3), turn: hash(ix - 211, iz + 409) });
  }
  spots.sort((a, b) => a.key - b.key);
  // Names already given to a place are not given again.
  const taken = new Set(WORLD_PLACES.filter(p => !p.id.startsWith('wind-tower:')).map(p => p.name.split(' ')[0]));
  let k = 120;
  for (const s of spots) {
    if (out.length >= MAX) break;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    const centre = worldGround(s.x, s.z);
    // A crest: no ground a short walk round it stands higher.
    let crest = true;
    for (let k = 0; k < 8 && crest; k++) {
      const a = (k / 8) * Math.PI * 2;
      if (worldGround(s.x + Math.cos(a) * CREST, s.z + Math.sin(a) * CREST).y > centre.y + 1) crest = false;
    }
    if (!crest) continue;
    if (!offRoad(s.x, s.z, 60)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 450) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 220)) continue;
    if (fieldAt(s.x, s.z, 80) || onWayside(s.x, s.z, 150) || onRuin(s.x, s.z, 150) || onLanding(s.x, s.z, 150) || isleSitesNear(s.x, s.z, 120).length) continue;
    const y = floorAt(s.x, s.z);
    if (y === null) continue;
    const n = out.length;
    const nextName = (): string => { while (taken.has(hamletName('AURA', k))) k++; const name = hamletName('AURA', k++); taken.add(name); return name; };
    out.push({
      id: `wind-tower:aura:${n}`, name: `${nextName()} Gale Tower`,
      x: round(s.x, 2), y: round(y, 2), z: round(s.z, 2), yaw: round(s.turn * Math.PI * 2 - Math.PI, 4), seed: Math.floor(s.turn * 1e9),
    });
  }
  return out;
}
