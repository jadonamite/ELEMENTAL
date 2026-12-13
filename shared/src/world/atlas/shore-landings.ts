import { hamlets, offRoad } from './country.js';
import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { wildEncounters } from './wild-encounters.js';
import { fieldAt } from './fields.js';
import { LANDING_RADIUS, type ShoreLanding } from './landings.js';
import { nearestRoad } from './places.js';

/**
 * Works out the fishing landings: for every hamlet within REACH of the sea, the nearest stretch of shore that slopes
 * gently into water deep enough for a jetty (no cliffs), clear of the roads, the fields, the towns' own ground and the
 * road foes. Takes a few seconds (it works the hamlets out first), so scripts/shore-landings.ts writes the result to
 * atlas/landing-plan.ts and everything else reads that.
 */

const REACH = 1000, DIRECTIONS = 64, STEP = 4, ROAD_WALK = 780;

function hash(a: number, b: number): number {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

const isSea = (x: number, z: number): boolean => worldGround(x, z).kind === 'sea';

/** The shore along one direction from a point: the last dry metres before the sea, or null if the sea is beyond reach. */
function shoreAlong(x: number, z: number, a: number): { x: number; z: number; d: number } | null {
  const sx = Math.sin(a), sz = Math.cos(a);
  for (let d = STEP; d < REACH; d += STEP) {
    if (!isSea(x + sx * d, z + sz * d)) continue;
    // Back to the waterline: the first point where the ground stands above the sea.
    let back = d;
    while (back > 0 && worldGround(x + sx * back, z + sz * back).y < 0.4) back -= 1;
    return { x: x + sx * back, z: z + sz * back, d: back };
  }
  return null;
}

/** Whether a landing can stand at a shore point looking out along `yaw`, and how long its jetty runs. */
function landingAt(x: number, z: number, yaw: number): { y: number; jetty: number } | null {
  const sx = Math.sin(yaw), sz = Math.cos(yaw), px = Math.cos(yaw), pz = -Math.sin(yaw);
  const y = worldGround(x, z).y;
  // A gentle shore: the ground behind stays low and the shore either side is shore too, no cliff over the water.
  for (let back = 6; back <= 36; back += 6) {
    const gx = x - sx * back, gz = z - sz * back, g = worldGround(gx, gz);
    if (g.y > y + back * 0.18 + 1 || g.y > 9) return null;
    if (g.water !== null && g.water > g.y - 0.1) return null;
  }
  for (const side of [-1, 1]) for (const along of [10, 22]) {
    const gx = x + px * side * along, gz = z + pz * side * along, g = worldGround(gx, gz);
    if (g.y > y + 4) return null;
  }
  for (let back = 0; back <= LANDING_RADIUS; back += 8) for (const side of [-1, 0, 1]) {
    const gx = x - sx * back + px * side * 14, gz = z - sz * back + pz * side * 14;
    if (isSea(gx, gz)) continue;
    if (!offRoad(gx, gz, 4) || zoneOwned(gx, gz) || walkSceneAt(gx, gz) !== 'wilds' || fieldAt(gx, gz, 6)) return null;
  }
  // Out to sea: deep enough for boats within a short jetty, and open water ahead.
  let jetty = 0;
  for (let d = 4; d <= 56; d += 2) {
    const g = worldGround(x + sx * d, z + sz * d);
    if (g.y > 0.6) return null;
    if (g.y < -1.6) { jetty = Math.max(16, d + 4); break; }
  }
  if (!jetty) return null;
  for (let d = jetty; d <= jetty + 40; d += 8) if (!isSea(x + sx * d, z + sz * d)) return null;
  return { y, jetty: Math.min(jetty, 52) };
}

/** Every landing. Worked out afresh each call; read atlas/landing-plan.ts instead. */
export function planLandings(): ShoreLanding[] {
  const out: ShoreLanding[] = [];
  const foes = wildEncounters();
  for (const h of hamlets()) {
    const tries: Array<{ x: number; z: number; d: number }> = [];
    for (let k = 0; k < DIRECTIONS; k++) {
      const s = shoreAlong(h.x, h.z, (k / DIRECTIONS) * Math.PI * 2);
      if (s) tries.push(s);
    }
    tries.sort((a, b) => a.d - b.d);
    for (const s of tries.slice(0, 24)) {
      // Look straight out from the shore: away from the land round it.
      let ax = 0, az = 0;
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, gx = s.x + Math.sin(a) * 30, gz = s.z + Math.cos(a) * 30;
        if (isSea(gx, gz)) { ax += Math.sin(a); az += Math.cos(a); }
      }
      if (!ax && !az) continue;
      const yaw = Math.atan2(ax, az);
      if (foes.some(f => Math.hypot(f.x - s.x, f.z - s.z) < 160)) continue;
      if (out.some(o => Math.hypot(o.x - s.x, o.z - s.z) < 400)) continue;
      // Within a short walk of a road, so the map's road network reaches it.
      if (nearestRoad(s.x, s.z).distance > ROAD_WALK) continue;
      const at = landingAt(s.x, s.z, yaw);
      if (!at) continue;
      out.push({
        id: `${h.id}:landing`, hamlet: h.id, land: h.land, x: Math.round(s.x * 100) / 100, z: Math.round(s.z * 100) / 100,
        y: Math.round(at.y * 100) / 100, yaw: Math.round(yaw * 1e4) / 1e4, jetty: at.jetty, seed: Math.floor(hash(Math.round(s.x), Math.round(s.z)) * 1e9),
      });
      break;
    }
  }
  return out;
}
