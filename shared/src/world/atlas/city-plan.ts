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

/** Every house of one block, in order round it. */
export function blockHouses(band: number, cell: number): CityHouse[] {
  const count = blocksInBand(band);
  const r0 = band * CITY_BAND + RING_STREET, r1 = (band + 1) * CITY_BAND;
  const mid = (r0 + r1) / 2;
  if (r1 < 160 || mid > CHROMARA_CITY.radius) return [];
  if (gardenBlock(band, cell, mid)) return [];
  const a0 = (cell / count) * 2 * Math.PI - Math.PI, a1 = ((cell + 1) / count) * 2 * Math.PI - Math.PI;
  const rand = mulberry(Math.floor(hash2(band * 7 + 3, cell * 13 + 5) * 4294967296));
  const out: CityHouse[] = [];
  const ward = wardAt(mid);
  const place = (x: number, z: number, fx: number, fz: number, w: number, d: number): void => {
    // The whole footprint must be clear, not only the centre.
    const tx = fz, tz = -fx;
    for (const [u, v] of [[0, 0], [w / 2, d / 2], [-w / 2, d / 2], [w / 2, -d / 2], [-w / 2, -d / 2]] as const) {
      if (!cityFree(x + tx * u - fx * v, z + tz * u - fz * v)) return;
    }
    if (worldFbm(x, z, 1800, 601) > 0.72) return;
    const ranks = RANKS[ward];
    out.push({
      x, z, yaw: Math.atan2(fx, fz), w, d, floors: ward < 3 ? (rand() < 0.75 ? 2 : 1) : (rand() < 0.4 ? 2 : 1),
      rank: ranks[Math.floor(rand() * ranks.length)]!, ward, seed: Math.floor(rand() * 1e9),
    });
  };
  // Along an arc (the block's inner and outer edges): fronts face the ring street.
  const arc = (r: number, outward: 1 | -1): void => {
    let s = 0;
    const lenStart = a0 * r + RADIAL_STREET, total = (a1 - a0) * r - RADIAL_STREET;
    s = 12;
    while (s < total - 12) {
      const w = 8 + rand() * 5, d = 9 + rand() * 3;
      if (s + w > total - 12) break;
      const a = (lenStart + s + w / 2) / r;
      const rr = r - outward * (d / 2 + 1.2);
      const fx = Math.cos(a) * outward, fz = Math.sin(a) * outward;
      place(Math.cos(a) * rr, Math.sin(a) * rr, fx, fz, w, d);
      s += w + 0.4;
    }
  };
  arc(r0, -1);
  arc(r1, 1);
  // Along the radial edges: fronts face the radial streets.
  const radial = (a: number, side: 1 | -1): void => {
    let s = r0 + 14;
    while (s < r1 - 14) {
      const w = 8 + rand() * 5, d = 9 + rand() * 3;
      if (s + w > r1 - 14) break;
      const r = s + w / 2;
      // The street runs at angle a; houses stand off it, toward the block.
      const off = (side > 0 ? RADIAL_STREET : 0) + d / 2 + 1.2;
      const ta = a + (side > 0 ? off / r : -(off / r));
      const fx = -Math.sin(a) * -side, fz = Math.cos(a) * -side;
      place(Math.cos(ta) * r, Math.sin(ta) * r, fx, fz, w, d);
      s += w + 0.4;
    }
  };
  radial(a0, 1);
  radial(a1, -1);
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
