import { HOLLOW } from '../../economy/world-boss.js';
import { CHROMARA_CITY, worldFbm, ZONE_ORIGINS } from './world.js';

/**
 * Chromara's wards as built: the blocks between its streets and the houses along them. The same layout the world map
 * paints (paint.ts citySample): rings of blocks 230 m deep, each ring cut into blocks about 260 m along by radial
 * streets; a ring street 14 m wide at the inner edge of every ring, a radial street 12 m wide at the start of every
 * block; the grand avenues, the ward avenues and the ring roads across them; the canals; gardens where the map has
 * them. Houses stand shoulder to shoulder round each block facing its streets, with a court behind them.
 */

export const CITY_BAND = 230;
export const CITY_ARC = 260;
export const RING_STREET = 14;
export const RADIAL_STREET = 12;

export type CityRank = 'common' | 'merchant' | 'guild' | 'noble';

export interface CityHouse {
  x: number; z: number;
  /** Turn about y; the front faces (sin yaw, cos yaw). */
  yaw: number;
  w: number; d: number;
  floors: 1 | 2;
  rank: CityRank;
  /** 0 the Edict Ward, 1 the Guild Ring, 2 the Market Ring, 3 the Outer Wards. */
  ward: 0 | 1 | 2 | 3;
  seed: number;
  /** Stands on one of the block's own lanes, inside it, not on a street round it. */
  inner?: boolean;
}

export const hash2 = (a: number, b: number): number => {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
};

/** How many blocks a ring is cut into. */
export const blocksInBand = (band: number): number => Math.max(6, Math.round((2 * Math.PI * (band + 0.5) * CITY_BAND) / CITY_ARC));

/** Which ward a radius lies in. */
export function wardAt(r: number): 0 | 1 | 2 | 3 {
  const c = CHROMARA_CITY.canals;
  return r < c[0].r0 ? 0 : r < c[1].r0 ? 1 : r < c[2].r0 ? 2 : 3;
}

/** The ring roads: one just inside each canal's outer bank, and the wall road. */
export const RING_ROADS: readonly number[] = [...CHROMARA_CITY.canals.map(c => c.r1 + 70), CHROMARA_CITY.radius - 100];
export const RING_ROAD_HALF = 16;

/** Half the width of an avenue (the grand four, then the ward avenues), and where it runs. */
export const avenueHalf = (i: number): number => (i < 4 ? 34 : 20);
const avenueRuns = (i: number, r: number): boolean => i < 4 || r > CHROMARA_CITY.canals[0].r1;

/** Distance from a point to the nearest avenue's centre line, and that avenue's half width. */
export function nearestAvenue(x: number, z: number): { across: number; half: number; index: number } {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  let best = { across: Infinity, half: 0, index: -1 };
  CHROMARA_CITY.avenues.forEach((bearing, i) => {
    if (!avenueRuns(i, r)) return;
    const da = Math.abs(Math.atan2(Math.sin(a - bearing), Math.cos(a - bearing)));
    if (da >= Math.PI / 2) return;
    const across = r * Math.sin(da) - avenueHalf(i);
    if (across < best.across - best.half) best = { across: across + avenueHalf(i), half: avenueHalf(i), index: i };
  });
  return best;
}

/** True where a house may stand: not on a street, avenue, ring road, canal or its quay, a garden, or by the walls. */
export function cityFree(x: number, z: number, margin = 0): boolean {
  const r = Math.hypot(x, z);
  if (r > CHROMARA_CITY.radius - 40 - margin) return false;
  for (const c of CHROMARA_CITY.canals) if (r > c.r0 - 10 - margin && r < c.r1 + 10 + margin) return false;
  const q = CHROMARA_CITY.quarter;
  if (x > q.x0 - 30 - margin && x < q.x1 + 30 + margin && z > q.z0 - 30 - margin && z < q.z1 + 30 + margin) return false;
  const hollow = ZONE_ORIGINS.hollow, pit = HOLLOW.floor + 40 + margin;
  if (Math.abs(x - hollow.x) < pit && Math.abs(z - hollow.z) < pit) return false;
  const av = nearestAvenue(x, z);
  if (av.across < av.half + 3 + margin) return false;
  for (const ring of RING_ROADS) if (Math.abs(r - ring) < RING_ROAD_HALF + 3 + margin) return false;
  return true;
}

/** True where the block holding (band, cell) is a garden. */
export function gardenBlock(band: number, cell: number, r: number): boolean {
  return hash2(band, cell) < (r < CHROMARA_CITY.canals[0].r0 ? 0.25 : 0.08);
}

const RANKS: Record<0 | 1 | 2 | 3, readonly CityRank[]> = {
  0: ['noble', 'noble', 'guild'], 1: ['guild', 'guild', 'merchant'], 2: ['merchant', 'merchant', 'common'], 3: ['common', 'common', 'merchant'],
};

/** A lane through a block: 7 m of paving between the houses that front it. */
export const LANE = 7;
const LANE_HALF = LANE / 2;
/** How far a house row reaches from the street or lane it fronts: its deepest house and the step before it. */
const ROW = 13.2;

/** One block of the wards: its ring of radii, its arc of bearings, and the two lanes that cross it. */
export interface CityBlock {
  band: number; cell: number;
  /** The block's ground runs from r0 (the ring street's outer kerb) to r1, and from bearing a0 to a1. */
  r0: number; r1: number; a0: number; a1: number;
  /** The first 12 m of arc past a0 are the radial street. */
  ward: 0 | 1 | 2 | 3;
  garden: boolean;
  /** The arc lane's radius. */
  rm: number;
  /** The radial lane's bearing, or null where the block is too narrow to cut. */
  am: number | null;
}

/** The block at (band, cell), or null where the city has none. */
export function cityBlock(band: number, cell: number): CityBlock | null {
  const count = blocksInBand(band);
  const r0 = band * CITY_BAND + RING_STREET, r1 = (band + 1) * CITY_BAND;
  const mid = (r0 + r1) / 2;
  if (r1 < 160 || mid > CHROMARA_CITY.radius) return null;
  const a0 = (cell / count) * 2 * Math.PI - Math.PI, a1 = ((cell + 1) / count) * 2 * Math.PI - Math.PI;
  const rm = mid + (hash2(band * 31 + 7, cell * 17 + 1) - 0.5) * 24;
  const free = (a1 - a0) * mid - RADIAL_STREET;
  const am = free < 150 ? null : a0 + (RADIAL_STREET + free / 2 + (hash2(band * 11 + 5, cell * 23 + 9) - 0.5) * 20) / mid;
  return { band, cell, r0, r1, a0, a1, ward: wardAt(mid), garden: gardenBlock(band, cell, mid), rm, am };
}

/** The block a point lies in, and whether it is on the streets round it rather than inside it. */
export function blockAt(x: number, z: number): { band: number; cell: number; street: boolean } {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  const band = Math.floor(r / CITY_BAND), inBand = r - band * CITY_BAND;
  const count = blocksInBand(band);
  const sector = ((a + Math.PI) / (2 * Math.PI)) * count, cell = Math.min(count - 1, Math.floor(sector));
  const inSector = (sector - cell) * ((2 * Math.PI * r) / count);
  return { band, cell, street: inBand < RING_STREET || inSector < RADIAL_STREET };
}

/** Distance across from a point to the nearer of a block's two lanes (Infinity where it has none near). */
export function laneDistance(block: CityBlock, x: number, z: number): number {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  let d = Math.abs(r - block.rm);
  if (block.am !== null) {
    const da = Math.atan2(Math.sin(a - block.am), Math.cos(a - block.am));
    if (Math.abs(da) < Math.PI / 2) d = Math.min(d, Math.abs(r * Math.sin(da)));
  }
  return d;
}

/** What one yard of a block holds: allotments, a green, a market or a plain working yard. */
export type YardUse = 'plots' | 'green' | 'market' | 'yard';

/** The open ground behind a block's houses, between its rows: a ring sector of radii and bearings. */
export interface CityYard { r0: number; r1: number; a0: number; a1: number; use: YardUse; seed: number }

/** Each ward keeps its yards its own way: gardens at the heart, workshops and greens in the guild ring, market
 *  courts in the Market Ring, allotments in the outer wards where the common folk grow their own. */
const YARD_USES: Record<0 | 1 | 2 | 3, readonly YardUse[]> = {
  0: ['green', 'green', 'green', 'yard'],
  1: ['green', 'yard', 'green', 'yard'],
  2: ['market', 'yard', 'green', 'yard'],
  3: ['plots', 'plots', 'yard', 'plots'],
};

/** The yards of a block: four where both lanes cross it, two where only the arc lane does. None in a garden block. */
export function blockYards(block: CityBlock): CityYard[] {
  if (block.garden) return [];
  const { r0, r1, a0, a1, rm, am, band, cell } = block;
  const gap = ROW + 4, laneGap = LANE_HALF + ROW + 4;
  const radii: Array<[number, number]> = [[r0 + gap, rm - laneGap], [rm + laneGap, r1 - gap]];
  const out: CityYard[] = [];
  const turn = Math.floor(hash2(band * 5 + 1, cell * 3 + 2) * 4);
  let i = 0;
  for (const [ry0, ry1] of radii) {
    if (ry1 - ry0 < 20) continue;
    // Bearings taken at the yard's inner radius, where the same distance is the widest angle, so it fits at both.
    const lo = a0 + (RADIAL_STREET + gap) / ry0, hi = a1 - gap / ry0;
    const spans: Array<[number, number]> = am === null ? [[lo, hi]] : [[lo, am - laneGap / ry0], [am + laneGap / ry0, hi]];
    for (const [ya0, ya1] of spans) {
      if ((ya1 - ya0) * ry0 >= 20) {
        out.push({ r0: ry0, r1: ry1, a0: ya0, a1: ya1, use: YARD_USES[block.ward][(i + turn) % 4]!, seed: Math.floor(hash2(band * 13 + i, cell * 7 + 3) * 1e9) });
      }
      i++;
    }
  }
  return out;
}

/** The yard a point lies in, if any. */
export function yardAt(block: CityBlock, x: number, z: number): CityYard | null {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  for (const y of blockYards(block)) if (r >= y.r0 && r <= y.r1 && a >= y.a0 && a <= y.a1) return y;
  return null;
}

/** True where a point lies in the green the map paints over the wards, where no house stands. */
export const cityPark = (x: number, z: number): boolean => worldFbm(x, z, 1800, 601) > 0.72;

const houseCache = new Map<number, CityHouse[]>();

/** Every house of one block, in order round it: the rows fronting its streets, then the rows fronting its lanes. */
export function blockHouses(band: number, cell: number): CityHouse[] {
  const key = band * 4096 + cell;
  const cached = houseCache.get(key);
  if (cached) return cached;
  const list = blockHousesUncached(band, cell);
  houseCache.set(key, list);
  if (houseCache.size > 800) houseCache.delete(houseCache.keys().next().value!);
  return list;
}

function blockHousesUncached(band: number, cell: number): CityHouse[] {
  const block = cityBlock(band, cell);
  if (!block || block.garden) return [];
  const { r0, r1, a0, a1, rm, am, ward } = block;
  const rand = mulberry(Math.floor(hash2(band * 7 + 3, cell * 13 + 5) * 4294967296));
  const out: CityHouse[] = [];
  const place = (x: number, z: number, fx: number, fz: number, w: number, d: number, inner: boolean): void => {
    // The whole footprint must be clear, not only the centre, and no lane may run under it.
    const tx = fz, tz = -fx;
    // The corners and centre stand at most 6.5 m apart along a side, closer than a lane and its margin are wide,
    // so a lane can't pass between them unseen.
    for (const [u, v] of [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]] as const) {
      const px = x + tx * u - fx * v, pz = z + tz * u - fz * v;
      if (!cityFree(px, pz)) return;
      if (laneDistance(block, px, pz) < LANE_HALF + 0.8) return;
    }
    if (cityPark(x, z)) return;
    const ranks = RANKS[ward];
    out.push({
      x, z, yaw: Math.atan2(fx, fz), w, d, floors: ward < 3 ? (rand() < 0.75 ? 2 : 1) : (rand() < 0.4 ? 2 : 1),
      rank: ranks[Math.floor(rand() * ranks.length)]!, ward, seed: Math.floor(rand() * 1e9), ...(inner ? { inner: true } : {}),
    });
  };
  // Along an arc, from s0 to s1 metres past the radial street: fronts face `outward` (+1 away from the centre).
  const arc = (r: number, outward: 1 | -1, s0: number, s1: number, inner: boolean): void => {
    const lenStart = a0 * r + RADIAL_STREET, total = (a1 - a0) * r - RADIAL_STREET;
    let s = s0;
    while (s < total - s1) {
      const w = 8 + rand() * 5, d = 9 + rand() * 3;
      if (s + w > total - s1) break;
      const a = (lenStart + s + w / 2) / r;
      const rr = r - outward * (d / 2 + 1.2);
      place(Math.cos(a) * rr, Math.sin(a) * rr, Math.cos(a) * outward, Math.sin(a) * outward, w, d, inner);
      s += w + 0.4;
    }
  };
  arc(r0, -1, 12, 12, false);
  arc(r1, 1, 12, 12, false);
  // Along a radial line at bearing a, from radius s0 to s1: houses stand `side` of it (+1 toward larger bearings),
  // their fronts toward it. `clear` is the street or lane's width on that side.
  const radial = (a: number, side: 1 | -1, s0: number, s1: number, clear: number, inner: boolean): void => {
    let s = s0;
    while (s < s1) {
      const w = 8 + rand() * 5, d = 9 + rand() * 3;
      if (s + w > s1) break;
      const r = s + w / 2;
      const off = clear + d / 2 + 1.2;
      const ta = a + side * (off / r);
      place(Math.cos(ta) * r, Math.sin(ta) * r, Math.sin(a) * side, -Math.cos(a) * side, w, d, inner);
      s += w + 0.4;
    }
  };
  radial(a0, 1, r0 + 14, r1 - 14, RADIAL_STREET, false);
  radial(a1, -1, r0 + 14, r1 - 14, 0, false);
  // The lanes: the arc lane right across the block, the radial lane from ring street to ring street. Their rows stop
  // short of the street rows' backs and of each other.
  const back = ROW + 3;
  for (const outward of [1, -1] as const) arc(rm - outward * LANE_HALF, outward, back, back, true);
  if (am !== null) {
    const cross = LANE_HALF + ROW + 1.5;
    for (const side of [1, -1] as const) {
      radial(am, side, r0 + back, rm - cross, LANE_HALF, true);
      radial(am, side, rm + cross, r1 - back, LANE_HALF, true);
    }
  }
  return out;
}

/** Every house whose centre lies in the rectangle. */
export function housesIn(x0: number, z0: number, x1: number, z1: number): CityHouse[] {
  const out: CityHouse[] = [];
  const corners = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const;
  const inside = x0 <= 0 && x1 >= 0 && z0 <= 0 && z1 >= 0;
  const rMin = inside ? 0 : Math.hypot(Math.max(x0, 0, -x1), Math.max(z0, 0, -z1));
  const rMax = Math.max(...corners.map(([x, z]) => Math.hypot(x, z)));
  for (let band = Math.max(0, Math.floor(rMin / CITY_BAND)); band <= Math.floor(rMax / CITY_BAND); band++) {
    if (band * CITY_BAND > CHROMARA_CITY.radius) break;
    const count = blocksInBand(band);
    const rm = (band + 0.5) * CITY_BAND;
    for (let cell = 0; cell < count; cell++) {
      const a = ((cell + 0.5) / count) * 2 * Math.PI - Math.PI;
      const cx = Math.cos(a) * rm, cz = Math.sin(a) * rm, reach = CITY_BAND + CITY_ARC;
      if (cx < x0 - reach || cx > x1 + reach || cz < z0 - reach || cz > z1 + reach) continue;
      for (const h of blockHouses(band, cell)) if (h.x >= x0 && h.x < x1 && h.z >= z0 && h.z < z1) out.push(h);
    }
  }
  return out;
}

function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
