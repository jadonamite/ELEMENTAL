import { openRoadAt, walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { isleDistance, WILD_ISLES, type WildIsle } from './world.js';

/**
 * What stands on the wild isles between the straits, where the far roads stay lawless (LORE: the Sentries keep only
 * the roads near Chromara, and deserters from the Lord's army work the roads between nations): on every isle a
 * deserters' camp off its way, a palisade of stakes round stripped army tents and a cook fire; on the larger isles the
 * burnt stump of an old watch post on the high ground; and on the largest, a wreck run up on the shore.
 */

export type IsleSiteKind = 'camp' | 'watch' | 'wreck';

export interface IsleSite {
  id: string;
  kind: IsleSiteKind;
  isle: string;
  x: number; y: number; z: number;
  /** The camp's gap in its stakes, the wreck's bow: it faces (sin yaw, cos yaw). */
  yaw: number;
  /** How far round it the country's own growth and boulders keep off. */
  radius: number;
  seed: number;
}

const RADIUS: Record<IsleSiteKind, number> = { camp: 26, watch: 16, wreck: 22 };

function hash(a: number, b: number, c = 0): number {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

/** Dry, open, flat enough ground for a site of radius r, clear of roads by `road` metres; its height, or null. */
function standing(x: number, z: number, r: number, road: number, rise: number): number | null {
  const g = worldGround(x, z);
  if (g.nation !== 'WILD' || g.kind !== 'land' || (g.water !== null && g.water > g.y - 0.2)) return null;
  let low = g.y, high = g.y;
  for (let k = 0; k < 12; k++) {
    const a = (k / 12) * Math.PI * 2;
    for (const d of [r * 0.5, r]) {
      const px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
      if (zoneOwned(px, pz) || walkSceneAt(px, pz) !== 'wilds') return null;
      const p = worldGround(px, pz);
      if (p.nation !== 'WILD' || p.kind !== 'land' || (p.water !== null && p.water > p.y - 0.2)) return null;
      const on = openRoadAt(px, pz);
      if (on && on.distance < on.road.width / 2 + road) return null;
      low = Math.min(low, p.y); high = Math.max(high, p.y);
    }
  }
  return high - low > rise ? null : g.y;
}

/** The nearest road to a point within `reach`, with its bearing there; null where none is that close. */
function roadNear(x: number, z: number, reach: number): { x: number; z: number; d: number } | null {
  let best: { x: number; z: number; d: number } | null = null;
  for (let k = 0; k < 16; k++) for (let d = 20; d <= reach; d += 20) {
    const a = (k / 16) * Math.PI * 2, px = x + Math.cos(a) * d, pz = z + Math.sin(a) * d;
    const on = openRoadAt(px, pz);
    if (on && on.distance < on.road.width / 2 && (!best || d < best.d)) best = { x: px, z: pz, d };
  }
  return best;
}

/** Points over an isle on a grid, `step` apart, `inland` metres or more inside its coast. */
function isleGrid(isle: WildIsle, step: number, inland: number): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  const reach = Math.max(isle.rx, isle.rz) * 1.2;
  for (let x = isle.x - reach; x <= isle.x + reach; x += step) for (let z = isle.z - reach; z <= isle.z + reach; z += step) {
    if (isleDistance(isle, x, z) >= inland) out.push([x, z]);
  }
  return out;
}

function campOn(isle: WildIsle): IsleSite | null {
  let best: { x: number; z: number; y: number; score: number; road: { x: number; z: number } | null } | null = null;
  for (const [x, z] of isleGrid(isle, 90, 140)) {
    // Within sight of the way, not on it: the deserters watch the road from cover.
    const road = roadNear(x, z, 240);
    const score = road ? Math.abs(road.d - 110) : 400 + Math.hypot(x - isle.x, z - isle.z) / 10;
    if (best && score >= best.score) continue;
    const y = standing(x, z, RADIUS.camp, 25, 3.2);
    if (y === null) continue;
    best = { x, z, y, score, road };
  }
  if (!best) return null;
  const yaw = best.road ? Math.atan2(best.road.x - best.x, best.road.z - best.z) : hash(isle.seed, 3) * 6.28;
  return { id: `isle:${isle.id}:camp`, kind: 'camp', isle: isle.id, x: best.x, y: best.y, z: best.z, yaw, radius: RADIUS.camp, seed: Math.floor(hash(isle.seed, 1) * 1e9) };
}

function watchOn(isle: WildIsle, camp: IsleSite | null): IsleSite | null {
  let best: { x: number; z: number; y: number } | null = null;
  for (const [x, z] of isleGrid(isle, 70, 200)) {
    if (camp && Math.hypot(x - camp.x, z - camp.z) < 350) continue;
    const g = worldGround(x, z);
    if (best && g.y <= best.y) continue;
    const y = standing(x, z, RADIUS.watch, 40, 4);
    if (y !== null) best = { x, z, y };
  }
  if (!best) return null;
  return { id: `isle:${isle.id}:watch`, kind: 'watch', isle: isle.id, x: best.x, y: best.y, z: best.z, yaw: hash(isle.seed, 5) * 6.28, radius: RADIUS.watch, seed: Math.floor(hash(isle.seed, 2) * 1e9) };
}

function wreckOn(isle: WildIsle): IsleSite | null {
  // Round the shore from a start of the isle's own, for a low, dry, gently sloping beach.
  const start = hash(isle.seed, 7) * Math.PI * 2;
  for (let k = 0; k < 72; k++) {
    const a = start + (k / 72) * Math.PI * 2;
    for (let d = Math.max(isle.rx, isle.rz) * 1.2; d > 0; d -= 10) {
      const x = isle.x + Math.cos(a) * d, z = isle.z + Math.sin(a) * d;
      const inland = isleDistance(isle, x, z);
      if (inland < 25) continue;
      if (inland > 80) break;
      const g = worldGround(x, z);
      if (g.y < 0.6 || g.y > 5) break;
      const y = standing(x, z, RADIUS.wreck * 0.7, 30, 3);
      if (y === null) break;
      // The bow points up the beach, inland.
      const yaw = Math.atan2(isle.x - x, isle.z - z);
      return { id: `isle:${isle.id}:wreck`, kind: 'wreck', isle: isle.id, x, y, z, yaw, radius: RADIUS.wreck, seed: Math.floor(hash(isle.seed, 9) * 1e9) };
    }
  }
  return null;
}

let sites: IsleSite[] | null = null;

/** Every site on the wild isles. Worked out once. */
export function isleSites(): readonly IsleSite[] {
  if (sites) return sites;
  const out: IsleSite[] = [];
  for (const isle of WILD_ISLES) {
    const camp = campOn(isle);
    if (camp) out.push(camp);
    if (Math.max(isle.rx, isle.rz) >= 1400) { const watch = watchOn(isle, camp); if (watch) out.push(watch); }
    if (Math.max(isle.rx, isle.rz) >= 2000) { const wreck = wreckOn(isle); if (wreck) out.push(wreck); }
  }
  return sites = out;
}

/** The sites within `reach` of a point. */
export function isleSitesNear(x: number, z: number, reach: number): IsleSite[] {
  return isleSites().filter(s => Math.hypot(s.x - x, s.z - z) < reach + s.radius);
}
