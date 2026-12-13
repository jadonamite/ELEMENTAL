import { CHROMARA_CITY } from './world.js';
import {
  avenueHalf, blockHouses, blocksInBand, blockYards, CITY_ARC, CITY_BAND, cityBlock, cityFree, cityPark, hash2, LANE,
  laneDistance, nearestAvenue, RADIAL_STREET, RING_ROAD_HALF, RING_ROADS, type CityBlock, type CityHouse, type CityYard,
} from './city-plan.js';

/**
 * What stands in Chromara's wards besides the houses: trees in its gardens, its parks and along its avenues, lamps at
 * its street corners and down its avenues and ring roads, and the yards behind the houses kept as each ward keeps
 * them (allotments and sheds in the outer wards, market courts, greens with a well and benches, working yards with
 * washing lines and woodpiles).
 */

export type CityPropKind = 'tree' | 'lamp' | 'well' | 'bench' | 'planter' | 'stall' | 'washing' | 'firewood' | 'cart' | 'shed' | 'plot'
  | 'quay' | 'boat';

export interface CityProp {
  kind: CityPropKind;
  x: number; z: number;
  /** Turn about y; a prop's front faces (sin yaw, cos yaw). */
  yaw: number;
  /** A tree's kind and size. */
  tree?: 'ginkgo' | 'maple';
  scale?: number;
  /** A plot's or shed's size: w across its front, d deep; a quay stretch's length along the bank; a boat's length. */
  w?: number; d?: number;
  /** Height of its foot above the streets (a lamp on a quay's paving). */
  lift?: number;
  seed: number;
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

/** Clear of every house of the block by `gap` metres, as a circle against each footprint. */
function clearOfHouses(houses: readonly CityHouse[], x: number, z: number, gap: number): boolean {
  for (const h of houses) {
    const dx = x - h.x, dz = z - h.z;
    if (Math.abs(dx) > 20 || Math.abs(dz) > 20) continue;
    const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw);
    const v = dx * fx + dz * fz, u = dx * fz - dz * fx;
    const ou = Math.max(0, Math.abs(u) - h.w / 2), ov = Math.max(0, Math.abs(v) - h.d / 2);
    if (Math.hypot(ou, ov) < gap) return false;
  }
  return true;
}

/** True where the block's own street or lane runs, or the street round it. */
function onWay(block: CityBlock, x: number, z: number, margin: number): boolean {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  if (r < block.r0 + margin || r > block.r1 - margin) return true;
  if ((a - block.a0) * r < RADIAL_STREET + margin || (block.a1 - a) * r < margin) return true;
  return laneDistance(block, x, z) < LANE / 2 + margin;
}

const polar = (r: number, a: number): [number, number] => [Math.cos(a) * r, Math.sin(a) * r];
/** Yaw that turns a front to face along +radius at bearing a (outward), or -radius with `inward`. */
const radialYaw = (a: number, inward = false): number => Math.atan2(Math.cos(a) * (inward ? -1 : 1), Math.sin(a) * (inward ? -1 : 1));

/** The things standing in one yard. */
function dressYard(yard: CityYard, block: CityBlock, houses: readonly CityHouse[], out: CityProp[]): void {
  const rand = mulberry(yard.seed);
  const rmid = (yard.r0 + yard.r1) / 2, amid = (yard.a0 + yard.a1) / 2;
  const depth = yard.r1 - yard.r0, width = (yard.a1 - yard.a0) * yard.r0;
  const push = (p: CityProp): void => {
    if (!cityFree(p.x, p.z, 4) || onWay(block, p.x, p.z, 3) || !clearOfHouses(houses, p.x, p.z, 3)) return;
    if (cityPark(p.x, p.z)) return;
    out.push(p);
  };
  // A point in the yard: u across it (metres along the arc from its middle), v out from its middle radius.
  const at = (u: number, v: number): [number, number] => polar(rmid + v, amid + u / (rmid + v));
  const tree = (u: number, v: number, kind: 'ginkgo' | 'maple', scale: number): void => {
    const [x, z] = at(u, v);
    push({ kind: 'tree', x, z, yaw: rand() * 6.28, tree: kind, scale, seed: Math.floor(rand() * 1e9) });
  };
  const thing = (kind: CityPropKind, u: number, v: number, yaw: number, extra: Partial<CityProp> = {}): void => {
    const [x, z] = at(u, v);
    push({ kind, x, z, yaw, seed: Math.floor(rand() * 1e9), ...extra });
  };
  const outward = radialYaw(amid), across = outward + Math.PI / 2;
  switch (yard.use) {
    case 'green': {
      // A well in the middle, benches facing it, planters at the corners of the path round it, trees beyond.
      thing('well', 0, 0, 0);
      for (const [u, v, yaw] of [[0, 6, outward + Math.PI], [0, -6, outward], [6, 0, across], [-6, 0, across + Math.PI]] as const) thing('bench', u, v, yaw);
      for (const [u, v] of [[4.5, 4.5], [-4.5, 4.5], [4.5, -4.5], [-4.5, -4.5]] as const) thing('planter', u, v, 0);
      const kind = block.ward === 0 ? 'ginkgo' : rand() < 0.5 ? 'maple' : 'ginkgo';
      for (let u = -width / 2 + 7; u <= width / 2 - 7; u += 11) for (let v = -depth / 2 + 7; v <= depth / 2 - 7; v += 11) {
        if (Math.abs(u) < 11 && Math.abs(v) < 11) continue;
        if (rand() < 0.2) continue;
        tree(u + (rand() - 0.5) * 4, v + (rand() - 0.5) * 4, rand() < 0.8 ? kind : kind === 'maple' ? 'ginkgo' : 'maple', 0.85 + rand() * 0.4);
      }
      break;
    }
    case 'market': {
      // Two rows of stalls facing a middle aisle that runs across the yard, a well at its head, lamps at its ends.
      thing('well', -width / 2 + 8, 0, 0);
      for (let u = -width / 2 + 16; u <= width / 2 - 6; u += 4.2) {
        thing('stall', u, 4.2, outward + Math.PI);
        thing('stall', u, -4.2, outward);
      }
      thing('lamp', -width / 2 + 12, 2.2, outward + Math.PI);
      thing('lamp', width / 2 - 3, -2.2, outward);
      for (const v of [-depth / 2 + 6, depth / 2 - 6]) for (let u = -width / 2 + 8; u <= width / 2 - 8; u += 16) tree(u + (rand() - 0.5) * 4, v, 'maple', 0.8 + rand() * 0.3);
      thing('cart', width / 2 - 6, 9, across);
      break;
    }
    case 'plots': {
      // Allotments in a grid of plots with a path between, a shed and a well to water from.
      const pw = 12, pd = 9;
      for (let u = -width / 2 + 4 + pw / 2; u <= width / 2 - 4 - pw / 2; u += pw + 3) {
        for (let v = -depth / 2 + 4 + pd / 2; v <= depth / 2 - 4 - pd / 2; v += pd + 3) {
          if (Math.abs(u) < pw && Math.abs(v) < pd) continue;
          if (rand() < 0.12) continue;
          thing('plot', u, v, outward, { w: pw, d: pd });
        }
      }
      thing('well', 0, 0, 0);
      thing('shed', 6, -6, outward, { w: 4, d: 3 });
      if (rand() < 0.7) tree(-7, 6, 'maple', 0.9 + rand() * 0.3);
      break;
    }
    case 'yard': {
      // A working yard: a well, washing strung between posts, woodpiles against the back walls, a cart, a few trees.
      thing('well', (rand() - 0.5) * 10, (rand() - 0.5) * 10, 0);
      for (let i = 0; i < 3; i++) thing('washing', (rand() - 0.5) * (width - 16), (rand() - 0.5) * (depth - 16), across + (rand() - 0.5) * 0.6);
      for (const v of [-depth / 2 + 1.5, depth / 2 - 1.5]) {
        for (let u = -width / 2 + 6; u < width / 2 - 6; u += 14 + rand() * 10) if (rand() < 0.5) thing('firewood', u, v, across);
      }
      if (rand() < 0.6) thing('cart', (rand() - 0.5) * (width - 12), depth / 2 - 3, across);
      const n = 6 + Math.floor(rand() * 6);
      for (let i = 0; i < n; i++) tree((rand() - 0.5) * (width - 10), (rand() - 0.5) * (depth - 10), rand() < 0.6 ? 'maple' : 'ginkgo', 0.8 + rand() * 0.35);
      break;
    }
  }
}

/** Trees over a stretch of open green: a garden block, or the parks the map paints. */
function greenTrees(block: CityBlock, houses: readonly CityHouse[], out: CityProp[], onlyParks: boolean): void {
  const rand = mulberry(Math.floor(hash2(block.band * 3 + 11, block.cell * 5 + 7) * 4294967296));
  const step = 13;
  const ginkgo = block.ward <= 1;
  for (let r = block.r0 + 8; r < block.r1 - 6; r += step) {
    const a0 = block.a0 + (RADIAL_STREET + 6) / r, a1 = block.a1 - 6 / r;
    for (let s = 0; s < (a1 - a0) * r; s += step) {
      const rr = r + (rand() - 0.5) * 6, aa = a0 + (s + (rand() - 0.5) * 6) / r;
      const [x, z] = polar(rr, aa);
      const keep = rand();
      if (onlyParks ? !cityPark(x, z) : false) continue;
      if (keep < 0.18) continue;
      if (!cityFree(x, z, 5) || onWay(block, x, z, 3)) continue;
      if (onlyParks && !clearOfHouses(houses, x, z, 6)) continue;
      out.push({ kind: 'tree', x, z, yaw: rand() * 6.28, tree: ginkgo ? (rand() < 0.75 ? 'ginkgo' : 'maple') : (rand() < 0.6 ? 'maple' : 'ginkgo'),
        scale: 0.85 + rand() * 0.45, seed: Math.floor(rand() * 1e9) });
    }
  }
  // Benches along the lanes through the green, facing the paving.
  if (!onlyParks) {
    for (let r = block.r0 + 20; r < block.r1 - 20; r += 30) {
      if (block.am === null || Math.abs(r - block.rm) < 12) continue;
      for (const side of [1, -1]) {
        const a = block.am + side * (LANE / 2 + 1.5) / r;
        const [x, z] = polar(r, a);
        if (cityFree(x, z, 3)) out.push({ kind: 'bench', x, z, yaw: Math.atan2(-Math.sin(a) * side, Math.cos(a) * side), seed: Math.floor(rand() * 1e9) });
      }
    }
    if (block.am !== null) {
      // Planters round the crossing of the lanes.
      for (const [dr, da] of [[1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
        const r = block.rm + dr * (LANE / 2 + 2), a = block.am + da * (LANE / 2 + 2) / block.rm;
        const [x, z] = polar(r, a);
        if (cityFree(x, z, 3)) out.push({ kind: 'planter', x, z, yaw: 0, seed: Math.floor(rand() * 1e9) });
      }
    }
  }
}

const propCache = new Map<number, CityProp[]>();

/** Everything standing in one block, its houses aside. */
export function blockProps(band: number, cell: number): CityProp[] {
  const key = band * 4096 + cell;
  const cached = propCache.get(key);
  if (cached) return cached;
  const out: CityProp[] = [];
  const block = cityBlock(band, cell);
  if (block) {
    const houses = blockHouses(band, cell);
    if (block.garden) greenTrees(block, houses, out, false);
    else {
      for (const yard of blockYards(block)) dressYard(yard, block, houses, out);
      greenTrees(block, houses, out, true);
    }
    // A lamp at the block's corner where the ring street meets the radial street, and one where each lane meets a
    // street, so every turning is lit.
    const corner = block.r0 + 1.2, ca = block.a0 + (RADIAL_STREET + 1.2) / corner;
    const [cx, cz] = polar(corner, ca);
    if (cityFree(cx, cz, 2)) out.push({ kind: 'lamp', x: cx, z: cz, yaw: radialYaw(ca, true), seed: band * 4096 + cell });
    if (block.am !== null) {
      const r = block.r0 + 1.2, a = block.am + (LANE / 2 + 1.2) / r;
      const [x, z] = polar(r, a);
      if (cityFree(x, z, 2) && clearOfHouses(houses, x, z, 0.6)) out.push({ kind: 'lamp', x, z, yaw: radialYaw(a, true), seed: band * 4096 + cell + 1 });
    }
  }
  propCache.set(key, out);
  if (propCache.size > 800) propCache.delete(propCache.keys().next().value!);
  return out;
}

// --- The avenues and ring roads ------------------------------------------------------------------------------------

const STREET_CELL = 512;
/** A quay is built in stretches this long; its paving stands this high over the street and reaches this far out. */
export const QUAY_STEP = 6, QUAY_TOP = 0.15, QUAY_WATER = 4;
let streetGrid: Map<string, CityProp[]> | null = null;

const nearRing = (r: number, gap: number): boolean => RING_ROADS.some(ring => Math.abs(r - ring) < RING_ROAD_HALF + gap);
const nearCanal = (r: number, gap: number): boolean => CHROMARA_CITY.canals.some(c => r > c.r0 - gap && r < c.r1 + gap);
function inQuarter(x: number, z: number, gap: number): boolean {
  const q = CHROMARA_CITY.quarter;
  return x > q.x0 - gap && x < q.x1 + gap && z > q.z0 - gap && z < q.z1 + gap;
}

/** Lamps down both kerbs of every avenue and ring road, and trees down every avenue, all worked out once. */
function streetProps(): Map<string, CityProp[]> {
  if (streetGrid) return streetGrid;
  const grid = new Map<string, CityProp[]>();
  const add = (p: CityProp): void => {
    const key = `${Math.floor(p.x / STREET_CELL)}:${Math.floor(p.z / STREET_CELL)}`;
    let list = grid.get(key);
    if (!list) grid.set(key, list = []);
    list.push(p);
  };
  const { avenues, radius, canals } = CHROMARA_CITY;
  avenues.forEach((bearing, i) => {
    const half = avenueHalf(i), c = Math.cos(bearing), s = Math.sin(bearing);
    const start = i < 4 ? 40 : canals[0].r1 + 20;
    const at = (r: number, across: number): [number, number] => [r * c - across * s, r * s + across * c];
    for (let r = start; r < radius - 110; r += 20) {
      const lamp = Math.round(r / 20) % 2 === 0;
      for (const side of [1, -1] as const) {
        const across = side * (lamp ? half - 1.5 : half - 5);
        const [x, z] = at(r, across);
        if (inQuarter(x, z, 12) || nearRing(r, lamp ? 4 : 8) || nearCanal(r, 14)) continue;
        // Inner ends of the diagonals: the four grand avenues pass close by, keep off their paving.
        const other = nearestAvenue(x, z);
        if (other.index !== i && other.across < other.half + 3) continue;
        const seed = Math.floor(hash2(i * 997 + side, Math.round(r)) * 1e9);
        if (lamp) add({ kind: 'lamp', x, z, yaw: Math.atan2(side * s, -side * c), seed });
        else add({ kind: 'tree', x, z, yaw: hash2(seed, 3) * 6.28, tree: i < 4 ? 'ginkgo' : 'maple', scale: 0.9 + hash2(seed, 5) * 0.25, seed });
      }
    }
  });
  RING_ROADS.forEach((ring, k) => {
    for (const side of [1, -1] as const) {
      const r = ring + side * (RING_ROAD_HALF - 1.5);
      const step = 40 / r;
      for (let a = -Math.PI; a < Math.PI; a += step) {
        const x = Math.cos(a) * r, z = Math.sin(a) * r;
        const av = nearestAvenue(x, z);
        if (av.across < av.half + 8 || inQuarter(x, z, 12)) continue;
        add({ kind: 'lamp', x, z, yaw: Math.atan2(-Math.cos(a) * side, -Math.sin(a) * side), seed: Math.floor(hash2(k * 7 + side, Math.round(a * 1e4)) * 1e9) });
      }
    }
  });
  // The canals' quays: a stone bank paved to the water's edge with a parapet along it, lamps down it, and boats
  // moored below. Where an avenue bridges the canal its abutments take the place of the quay.
  CHROMARA_CITY.canals.forEach((c, k) => {
    for (const [bank, toWater] of [[c.r0, 1], [c.r1, -1]] as const) {
      const step = QUAY_STEP / bank;
      for (let a = -Math.PI, i = 0; a < Math.PI - step / 2; a += step, i++) {
        const x = Math.cos(a) * bank, z = Math.sin(a) * bank;
        const av = nearestAvenue(x, z);
        if (av.across < av.half + 7 || inQuarter(x, z, 12)) continue;
        const yaw = Math.atan2(Math.cos(a) * toWater, Math.sin(a) * toWater);
        const seed = Math.floor(hash2(k * 17 + (toWater > 0 ? 1 : 2), i) * 1e9);
        add({ kind: 'quay', x, z, yaw, w: QUAY_STEP + 0.12, seed });
        if (i % 7 === 0 && av.across > av.half + 14) {
          const lr = bank - toWater * 2;
          add({ kind: 'lamp', x: Math.cos(a) * lr, z: Math.sin(a) * lr, yaw, lift: QUAY_TOP, seed: seed + 1 });
        }
        // A boat tied up now and then, lying along the bank below.
        if (i % 11 === 5 && hash2(seed, 7) < 0.55 && av.across > av.half + 40) {
          const br = bank + toWater * (QUAY_WATER + 2.4);
          add({ kind: 'boat', x: Math.cos(a) * br, z: Math.sin(a) * br, yaw: yaw + Math.PI / 2, w: hash2(seed, 9) < 0.3 ? 12 : 6, seed: seed + 2 });
        }
      }
    }
  });
  streetGrid = grid;
  return grid;
}

/** Every prop whose foot lies in the rectangle: the blocks' and the streets'. */
export function cityPropsIn(x0: number, z0: number, x1: number, z1: number): CityProp[] {
  const out: CityProp[] = [];
  const inside = (p: CityProp): boolean => p.x >= x0 && p.x < x1 && p.z >= z0 && p.z < z1;
  const corners = [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const;
  const centre = x0 <= 0 && x1 >= 0 && z0 <= 0 && z1 >= 0;
  const rMin = centre ? 0 : Math.hypot(Math.max(x0, 0, -x1), Math.max(z0, 0, -z1));
  const rMax = Math.max(...corners.map(([x, z]) => Math.hypot(x, z)));
  for (let band = Math.max(0, Math.floor(rMin / CITY_BAND)); band <= Math.floor(rMax / CITY_BAND); band++) {
    if (band * CITY_BAND > CHROMARA_CITY.radius) break;
    const count = blocksInBand(band);
    const rm = (band + 0.5) * CITY_BAND;
    for (let cell = 0; cell < count; cell++) {
      const a = ((cell + 0.5) / count) * 2 * Math.PI - Math.PI;
      const cx = Math.cos(a) * rm, cz = Math.sin(a) * rm, reach = CITY_BAND + CITY_ARC;
      if (cx < x0 - reach || cx > x1 + reach || cz < z0 - reach || cz > z1 + reach) continue;
      for (const p of blockProps(band, cell)) if (inside(p)) out.push(p);
    }
  }
  const grid = streetProps();
  for (let gx = Math.floor(x0 / STREET_CELL); gx <= Math.floor(x1 / STREET_CELL); gx++) {
    for (let gz = Math.floor(z0 / STREET_CELL); gz <= Math.floor(z1 / STREET_CELL); gz++) {
      for (const p of grid.get(`${gx}:${gz}`) ?? []) if (inside(p)) out.push(p);
    }
  }
  return out;
}
