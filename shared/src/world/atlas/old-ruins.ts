import { CHROMARA_CITY, worldLand } from './world.js';
import { openRoadAt, walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { hamlets } from './country.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { isleSitesNear } from './isle-sites.js';
import { RUIN_RADIUS, type OldRuin } from './ruins.js';
import { nearestRoad } from './places.js';

/**
 * Works out where the ruins from before the Edict stand (see atlas/ruins.ts): away from the roads (but within a walk of one), the hamlets and
 * the road foes, on firm ground level enough for a court, spread well apart, a few in each land. Slow, since it needs
 * the hamlets: scripts/old-ruins.ts writes the result to atlas/ruin-plan.ts.
 */

/** Names in no land's manner but the old one's: courts, halls and gates, none speaking a banished name. */
const NAMES: Record<OldRuin['land'], readonly string[]> = {
  AQUES: ['The Drowned Court', 'The Sunken Colonnade', 'The Reed Hall'],
  TERRA: ['The Buried Gate', 'The Red Vault', 'The Hollow Court'],
  AURA: ['The Cloud Steps', 'The Fallen Spire', 'The Windworn Hall'],
  IGNIS: ['The Ash Court', 'The Scorched Gate'],
  WILD: ['The Salt Sanctum', 'The Lost Colonnade', 'The Old Watch Hall', 'The Gull Court'],
};
const PER_LAND: Record<OldRuin['land'], number> = { AQUES: 3, TERRA: 3, AURA: 3, IGNIS: 2, WILD: 4 };
const STEP = 260, APART = 2600, ROAD_CLEAR = 140, ROAD_REACH = 2400;

const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d;
function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 2246822519) ^ Math.imul(b | 0, 3266489917);
  v = Math.imul(v ^ (v >>> 15), 668265263);
  return ((v ^ (v >>> 13)) >>> 0) / 4294967296;
}

/** The court's floor height if a ruin can stand here: dry, level, clear of everything else. */
function court(x: number, z: number, land: OldRuin['land']): number | null {
  const ys: number[] = [];
  for (let k = 0; k < 13; k++) {
    const a = (k / 12) * Math.PI * 2, r = k === 12 ? 0 : RUIN_RADIUS + 4;
    const px = x + Math.cos(a) * r, pz = z + Math.sin(a) * r, g = worldGround(px, pz);
    if (g.water !== null || g.kind !== 'land' || g.nation !== land) return null;
    if (zoneOwned(px, pz) || walkSceneAt(px, pz) !== 'wilds' || fieldAt(px, pz, 10) || onLanding(px, pz, 20) || onWayside(px, pz, 20)) return null;
    ys.push(g.y);
  }
  const lo = Math.min(...ys), hi = Math.max(...ys);
  if (hi - lo > 3.2 || lo > 1100) return null;
  return ys[12]!;
}

/** Every ruin. */
export function planRuins(): OldRuin[] {
  const out: OldRuin[] = [];
  const towns = hamlets(), foes = wildEncounters();
  const spots: Array<{ x: number; z: number; land: OldRuin['land']; key: number; turn: number }> = [];
  for (let ix = -120; ix <= 120; ix++) for (let iz = -120; iz <= 120; iz++) {
    const x = ix * STEP + (hash(ix, iz) - 0.5) * STEP * 0.6, z = iz * STEP + (hash(iz + 977, ix - 311) - 0.5) * STEP * 0.6;
    if (Math.hypot(x, z) < CHROMARA_CITY.moat + 600) continue;
    const land = worldLand(x, z);
    if (land.nation === null || land.nation === 'CHROMARA' || land.inland < 120) continue;
    spots.push({ x, z, land: land.nation as OldRuin['land'], key: hash(ix * 7 + 3, iz * 13 + 5), turn: hash(ix - 401, iz + 619) });
  }
  spots.sort((a, b) => a.key - b.key);
  const count: Partial<Record<OldRuin['land'], number>> = {};
  for (const s of spots) {
    const n = count[s.land] ?? 0;
    if (n >= PER_LAND[s.land]) continue;
    if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < APART)) continue;
    if (towns.some(h => Math.hypot(h.x - s.x, h.z - s.z) < 500) || foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 260)) continue;
    const road = openRoadAt(s.x, s.z);
    if (road && road.distance < ROAD_CLEAR) continue;
    // Off the road, but never beyond a walk across the country from it.
    if (nearestRoad(s.x, s.z).distance > ROAD_REACH) continue;
    if (isleSitesNear(s.x, s.z, 80).length) continue;
    const y = court(s.x, s.z, s.land);
    if (y === null) continue;
    count[s.land] = n + 1;
    out.push({
      id: `ruin:${s.land.toLowerCase()}:${n}`, name: NAMES[s.land][n]!, land: s.land,
      x: round(s.x, 2), y: round(y, 2), z: round(s.z, 2), yaw: round(s.turn * Math.PI * 2 - Math.PI, 4), seed: Math.floor(s.turn * 1e9),
    });
  }
  return out;
}
