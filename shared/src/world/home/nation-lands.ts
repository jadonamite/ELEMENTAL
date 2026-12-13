import type { HomeNation, HomeZone } from './hometowns.js';

/**
 * The lands of AQUES, TERRA and AURA round their home towns: a nation, not a town. Each is a stretch of country a few
 * kilometres across in the home town's own metres (the town stands at its heart, at height 0), with its villages,
 * its border fort, its shrine and its wild places, joined by roads. Like IGNIS's map, the ground is worked out here
 * from the land's plan, so the server, the tests and the browser agree on every height:
 *
 * - the relief: the delta's low wet ground and channels, the canyon's mesas and floors, the heights' plateau, peaks
 *   and gorges;
 * - the cuts: rivers, channels and gorges carved into it;
 * - the pads: level ground under the town, its field of plots and every settlement;
 * - the roads: levelled into the ground along a smoothed, graded line, crossing a cut on a bridge.
 *
 * Everything here is plain data and arithmetic. What the land looks like is the browser's (client/src/world/home).
 */

export type Relief = 'delta' | 'canyon' | 'heights';
export type SettlementKind = 'village' | 'harbour' | 'mill' | 'infirmary' | 'fort' | 'shrine' | 'mine' | 'cliffs' | 'serai'
  | 'granary' | 'eyrie' | 'windmills' | 'hermitage' | 'pasture' | 'ruin' | 'camp';

export interface LandSettlement {
  id: string;
  name: string;
  kind: SettlementKind;
  x: number;
  z: number;
  /** Which way its heart faces: its gate or its main front. */
  yaw: number;
  /** Level ground round its centre, metres. */
  radius: number;
}

export interface LandRoad {
  id: string;
  name: string;
  /** Centre line, town metres; the first and last points sit on pads (a gate apron, a settlement). */
  points: ReadonlyArray<readonly [number, number]>;
  /** Paved width, metres. */
  width: number;
  /** A path or a track rather than a made road: drawn narrower and rougher. */
  track?: boolean;
}

export interface LandCut {
  id: string;
  name: string;
  points: ReadonlyArray<readonly [number, number]>;
  /** Width of the floor, and of the banks that fall to it. */
  width: number;
  bank: number;
  /** Height of the floor. */
  floor: number;
}

/** Hounds hunt in packs on land; a river serpent lies alone in deep water by a path. */
export type WildCreature = 'hounds' | 'serpent' | 'robber' | 'deserter';

export interface WildZone {
  id: string;
  name: string;
  x: number;
  z: number;
  radius: number;
  creature: WildCreature;
  /** What the hounds are called here, and the notice when they come. */
  houndName?: string;
}

export interface NationLand {
  zone: HomeZone;
  nation: HomeNation;
  name: string;
  relief: Relief;
  seed: number;
  /** Where a body may walk; walls of air stand round it. */
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** The ground drawn beyond the bounds, for the view. */
  view: number;
  /** Still water over the whole land, if any (the delta's channels and the sea). */
  water: number | null;
  /** Road surfaces never sink below this (causeways over the delta's low ground). */
  roadMin: number;
  /** Level rectangles at height 0: the town in its walls with its apron, the field of plots. */
  flats: ReadonlyArray<{ x0: number; x1: number; z0: number; z1: number }>;
  settlements: readonly LandSettlement[];
  roads: readonly LandRoad[];
  cuts: readonly LandCut[];
  wilds: readonly WildZone[];
  /** Open ground kept low and gentle, as the roads' margins are: meadows and floors where caches are buried. */
  clearings?: ReadonlyArray<{ x0: number; x1: number; z0: number; z1: number }>;
}

// --- Noise -----------------------------------------------------------------------------------------------------

function hash2(ix: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iz, 668265263) ^ Math.imul(seed, 2246822519);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Smooth value noise in 0..1. */
export function valueNoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const sx = fx * fx * (3 - 2 * fx), sz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed), b = hash2(ix + 1, iz, seed), c = hash2(ix, iz + 1, seed), d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * sx + (c - a) * sz + (a - b - c + d) * sx * sz;
}

/** Fractal noise in roughly 0..1, `scale` metres to the first octave. */
export function fbm(x: number, z: number, scale: number, seed: number, octaves = 4): number {
  let sum = 0, amp = 0.5, norm = 0, f = 1 / scale;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoise(x * f, z * f, seed + o * 101) * amp;
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / norm;
}

const smooth = (a: number, b: number, t: number): number => {
  const k = Math.max(0, Math.min(1, (t - a) / (b - a)));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

// --- The ground ------------------------------------------------------------------------------------------------

/** The land's height grid: `heights[iz + ix * (nz + 1)]` at (x0 + ix * step, z0 + iz * step). */
export interface LandGround {
  x0: number; z0: number; step: number; nx: number; nz: number;
  heights: Float32Array;
  /** 0..1 per vertex: how much road, how much cut (river, gorge), how much pad. For colouring and checks. */
  road: Float32Array;
  cut: Float32Array;
  pad: Float32Array;
  /** Distance to the nearest road, pad or wild place, capped: where the canyon's mesas may rise. */
  clear: Float32Array;
  /** Each road's graded line, a sample every ROAD_STEP metres: where it runs and how high its surface is. */
  profiles: ReadonlyMap<string, readonly RoadSample[]>;
}

export interface RoadSample { x: number; z: number; y: number; /** Metres along the road. */ d: number; /** The ground under it, if a bridge carries it. */ bridge: boolean }

export const LAND_STEP = 6;
export const ROAD_STEP = 4;
/** Metres over which a road's levelled bed blends back into the land either side. */
const ROAD_BLEND = 16;
/** Metres over which a pad blends back into the land. */
const PAD_BLEND = 40;
/** How far a cut must fall below a road for the road to cross it on a bridge. */
export const BRIDGE_DROP = 1.2;
/** Where the heights' brink runs, south of Hjall's parapet (the town's wall stands at z 56 to 59). */
const BRINK_Z = 66;
/** Steepest grade a road climbs. */
export const ROAD_GRADE = 0.12;

/** The land's relief before anything is cut or levelled into it. */
function relief(land: NationLand, x: number, z: number, clear: number): number {
  const s = land.seed;
  if (land.relief === 'delta') {
    // Low, wet ground a metre or two above the water, in long swells; the coast falls to tidal flats in the south.
    let h = 1.1 + 2.2 * fbm(x, z, 420, s) + 0.6 * fbm(x, z, 60, s + 7);
    // Pools and meres where the noise dips.
    const mere = fbm(x, z, 180, s + 13);
    h -= 2.4 * smooth(0.6, 0.72, mere);
    const coast = smooth(land.bounds.z1 - 420, land.bounds.z1 - 120, z + 80 * (fbm(x, 0, 300, s + 3) - 0.5));
    h = mix(h, -1.2 + 0.5 * fbm(x, z, 40, s + 5), coast);
    // The wetlands of each wild place: a fen sunk to the water's edge.
    for (const w of land.wilds) {
      if (w.creature !== 'hounds') continue;
      const k = 1 - smooth(w.radius * 0.6, w.radius * 1.2, Math.hypot(x - w.x, z - w.z));
      h = mix(h, -0.55 + 1.2 * fbm(x, z, 26, s + 17), k * 0.9);
    }
    return h;
  }
  if (land.relief === 'canyon') {
    // Canyon floors near the roads and settlements; mesas of layered rock rise where the land is clear of them.
    const floor = 0.6 + 2.5 * fbm(x, z, 260, s) + 0.8 * fbm(x, z, 40, s + 9);
    const n = fbm(x, z, 340, s + 21);
    const rise = smooth(28, 70, clear);
    const mesa = smooth(0.42, 0.5, n) * rise;
    // Strata: the mesa's height in steps, each ledge a band.
    const top = 22 + 34 * fbm(x, z, 700, s + 31);
    const raw = mesa * top;
    const stepped = Math.floor(raw / 7) * 7 + smooth(0.15, 0.85, (raw / 7) % 1) * 7;
    const buttes = 10 * smooth(0.66, 0.72, fbm(x, z, 90, s + 41)) * smooth(16, 40, clear);
    return floor + Math.max(stepped, buttes);
  }
  // Heights: a rolling plateau rising northward to peaks; south of the cliff edge the land falls away.
  // Near roads, settlements and clearings the rolling detail is laid down, but the plateau's long climb is kept.
  const north = smooth(-300, -1800, z);
  const broad = 3.5 + north * (30 + 110 * smooth(0.45, 0.8, fbm(x, z, 520, s + 11)));
  const detail = 8 * (fbm(x, z, 380, s) - 0.5) + 4 * fbm(x, z, 70, s + 3);
  const h = broad + detail * mix(0.25, 1, smooth(10, 50, clear));
  const edge = land.bounds.z1 - 22 + 40 * (fbm(x, 0, 260, s + 23) - 0.5);
  const drop = smooth(edge - 6, edge + 26, z);
  return mix(h, -16 - 60 * smooth(land.bounds.z1, land.bounds.z1 + 220, z) + 2 * fbm(x, z, 30, s + 2), drop);
}

/** Distance from (px, pz) to segment a-b, and how far along it (0..1). */
function segment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): { d: number; t: number } {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  const t = len2 > 0 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / len2)) : 0;
  return { d: Math.hypot(px - ax - dx * t, pz - az - dz * t), t };
}

/** Samples along a polyline every `step` metres, with the distance along it. */
export function alongLine(points: ReadonlyArray<readonly [number, number]>, step: number): Array<{ x: number; z: number; d: number }> {
  const out: Array<{ x: number; z: number; d: number }> = [];
  let d = 0;
  for (let i = 0; i < points.length - 1; i++) {
    const [ax, az] = points[i]!, [bx, bz] = points[i + 1]!;
    const len = Math.hypot(bx - ax, bz - az);
    const n = Math.max(1, Math.ceil(len / step));
    for (let k = 0; k < n; k++) out.push({ x: ax + (bx - ax) * (k / n), z: az + (bz - az) * (k / n), d: d + len * (k / n) });
    d += len;
  }
  const [lx, lz] = points[points.length - 1]!;
  out.push({ x: lx, z: lz, d });
  return out;
}

/** Calls `fn` for every grid vertex within `reach` of the polyline, with the nearest distance, segment and t. */
function nearLine(g: { x0: number; z0: number; step: number; nx: number; nz: number }, points: ReadonlyArray<readonly [number, number]>,
  reach: number, fn: (i: number, d: number, seg: number, t: number) => void): void {
  const best = new Map<number, { d: number; seg: number; t: number }>();
  for (let s = 0; s < points.length - 1; s++) {
    const [ax, az] = points[s]!, [bx, bz] = points[s + 1]!;
    const ix0 = Math.max(0, Math.floor((Math.min(ax, bx) - reach - g.x0) / g.step));
    const ix1 = Math.min(g.nx, Math.ceil((Math.max(ax, bx) + reach - g.x0) / g.step));
    const iz0 = Math.max(0, Math.floor((Math.min(az, bz) - reach - g.z0) / g.step));
    const iz1 = Math.min(g.nz, Math.ceil((Math.max(az, bz) + reach - g.z0) / g.step));
    for (let ix = ix0; ix <= ix1; ix++) for (let iz = iz0; iz <= iz1; iz++) {
      const { d, t } = segment(g.x0 + ix * g.step, g.z0 + iz * g.step, ax, az, bx, bz);
      if (d > reach) continue;
      const i = iz + ix * (g.nz + 1);
      const was = best.get(i);
      if (!was || d < was.d) best.set(i, { d, seg: s, t });
    }
  }
  for (const [i, b] of best) fn(i, b.d, b.seg, b.t);
}

function bilinear(g: { x0: number; z0: number; step: number; nx: number; nz: number }, field: Float32Array, x: number, z: number): number {
  const fx = Math.max(0, Math.min(g.nx - 1e-6, (x - g.x0) / g.step)), fz = Math.max(0, Math.min(g.nz - 1e-6, (z - g.z0) / g.step));
  const ix = Math.floor(fx), iz = Math.floor(fz), tx = fx - ix, tz = fz - iz;
  const n = g.nz + 1;
  const a = field[iz + ix * n]!, b = field[iz + (ix + 1) * n]!, c = field[iz + 1 + ix * n]!, d = field[iz + 1 + (ix + 1) * n]!;
  return (a * (1 - tx) + b * tx) * (1 - tz) + (c * (1 - tx) + d * tx) * tz;
}

/** How far (x, z) is outside a rectangle (0 inside). */
const outside = (r: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): number =>
  Math.hypot(Math.max(r.x0 - x, 0, x - r.x1), Math.max(r.z0 - z, 0, z - r.z1));

/**
 * Grade-limits and smooths a road's raw heights, keeping both ends where they join (a pad, another road). `floor` is
 * the lowest the road may run at each sample (on a pad the pad's own height rules).
 */
function grade(raw: number[], step: number, floor: number[]): number[] {
  let h = raw.map((v, i) => Math.max(v, floor[i]!));
  const n = h.length;
  for (let pass = 0; pass < 3; pass++) {
    const next = h.slice();
    for (let i = 1; i < n - 1; i++) {
      let sum = 0, w = 0;
      for (let k = -6; k <= 6; k++) { const j = Math.max(0, Math.min(n - 1, i + k)); sum += h[j]!; w++; }
      next[i] = sum / w;
    }
    h = next;
  }
  for (let i = 0; i < n; i++) h[i] = Math.max(h[i]!, floor[i]!);
  h[0] = raw[0]!; h[n - 1] = raw[n - 1]!;
  const rise = ROAD_GRADE * step;
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 1; i < n; i++) h[i] = Math.max(h[i - 1]! - rise, Math.min(h[i - 1]! + rise, h[i]!));
    h[n - 1] = raw[n - 1]!;
    for (let i = n - 2; i >= 0; i--) h[i] = Math.max(h[i + 1]! - rise, Math.min(h[i + 1]! + rise, h[i]!));
    h[0] = raw[0]!;
  }
  return h;
}

const grounds = new Map<string, LandGround>();

/** The land's ground, worked out once and kept. */
export function landGround(land: NationLand): LandGround {
  const cached = grounds.get(land.zone);
  if (cached) return cached;
  const step = LAND_STEP;
  const x0 = land.bounds.x0 - land.view, z0 = land.bounds.z0 - land.view;
  const nx = Math.ceil((land.bounds.x1 + land.view - x0) / step), nz = Math.ceil((land.bounds.z1 + land.view - z0) / step);
  const count = (nx + 1) * (nz + 1);
  const g = { x0, z0, step, nx, nz };
  const heights = new Float32Array(count), road = new Float32Array(count), cut = new Float32Array(count), pad = new Float32Array(count);
  const clear = new Float32Array(count).fill(200);
  const at = (i: number): [number, number] => [x0 + Math.floor(i / (nz + 1)) * step, z0 + (i % (nz + 1)) * step];

  // How clear each point is of roads, pads and wild places.
  for (const r of land.roads) nearLine(g, r.points, 200, (i, d) => { clear[i] = Math.min(clear[i]!, Math.max(0, d - r.width / 2)); });
  for (let i = 0; i < count; i++) {
    const [x, z] = at(i);
    for (const s of land.settlements) clear[i] = Math.min(clear[i]!, Math.max(0, Math.hypot(x - s.x, z - s.z) - s.radius));
    for (const f of land.flats) clear[i] = Math.min(clear[i]!, outside(f, x, z));
    for (const w of land.wilds) clear[i] = Math.min(clear[i]!, Math.max(0, Math.hypot(x - w.x, z - w.z) - w.radius));
    for (const c of land.clearings ?? []) clear[i] = Math.min(clear[i]!, outside(c, x, z));
  }

  for (let i = 0; i < count; i++) { const [x, z] = at(i); heights[i] = relief(land, x, z, clear[i]!); }

  // Level the pads: the town and its field at 0, each settlement at the land's height under its heart.
  const padY = new Map(land.settlements.map((s) => [s.id, Math.max(land.roadMin, Math.round(relief(land, s.x, s.z, 0) * 10) / 10)]));
  const levelPads = (): void => {
    for (let i = 0; i < count; i++) {
      const [x, z] = at(i);
      let h = heights[i]!, p = pad[i]!;
      for (const f of land.flats) {
        const o = outside(f, x, z);
        if (o >= PAD_BLEND) continue;
        const k = 1 - smooth(0, PAD_BLEND, o);
        h = mix(h, 0, k); p = Math.max(p, k);
      }
      for (const s of land.settlements) {
        const o = Math.hypot(x - s.x, z - s.z) - s.radius;
        if (o >= PAD_BLEND) continue;
        const k = 1 - smooth(0, PAD_BLEND, o);
        h = mix(h, padY.get(s.id)!, k); p = Math.max(p, k);
      }
      heights[i] = h; pad[i] = p;
    }
  };
  levelPads();
  if (land.relief === 'heights') {
    // The brink: past the town's south parapet the heights end in a sheer drop, not a slope, so from the wall the land
    // falls away below the walker's feet. Pads stand over it as over a cut; the town's own pad stops short of it.
    for (let i = 0; i < count; i++) {
      const [x, z] = at(i);
      const edge = BRINK_Z + 5 * fbm(x, 0, 140, land.seed + 51);
      const k = smooth(edge, edge + 9, z);
      if (k <= 0) continue;
      const floor = -42 - 30 * smooth(edge + 9, edge + 140, z) + 4 * fbm(x, z, 24, land.seed + 53);
      heights[i] = Math.min(heights[i]!, mix(heights[i]!, floor, k));
    }
  }
  const before = heights.slice();

  // Cut the rivers and gorges.
  for (const c of land.cuts) {
    nearLine(g, c.points, c.width / 2 + c.bank, (i, d) => {
      const k = 1 - smooth(c.width / 2, c.width / 2 + c.bank, d);
      const lower = mix(heights[i]!, c.floor, k);
      if (lower < heights[i]!) heights[i] = lower;
      cut[i] = Math.max(cut[i]!, k);
    });
  }
  // Pads stand over any cut that strays under them.
  for (let i = 0; i < count; i++) {
    if (pad[i]! <= 0) continue;
    heights[i] = mix(heights[i]!, before[i]!, pad[i]!);
    cut[i] = cut[i]! * (1 - pad[i]!);
  }

  // The roads: graded along the uncut land, levelled in, bridging any cut.
  const profiles = new Map<string, RoadSample[]>();
  const uncut = { ...g };
  for (const r of land.roads) {
    const samples = alongLine(r.points, ROAD_STEP);
    const raw = samples.map((p) => bilinear(uncut, before, p.x, p.z));
    // An end on another road joins it at that road's height.
    for (const end of [0, samples.length - 1]) {
      const p = samples[end]!;
      for (const line of profiles.values()) {
        const hit = line.find((q) => Math.hypot(q.x - p.x, q.z - p.z) < ROAD_STEP);
        if (hit) { raw[end] = hit.y; break; }
      }
    }
    const floors = samples.map((p) => bilinear(uncut, pad, p.x, p.z) > 0.5 ? -Infinity : land.roadMin);
    const ys = grade(raw, ROAD_STEP, floors);
    const line = samples.map((p, k) => ({ x: p.x, z: p.z, d: p.d, y: ys[k]!, bridge: false }));
    profiles.set(r.id, line);
    // Cumulative distance at each polyline vertex, to find the profile at a segment's t.
    const vertexD: number[] = [0];
    for (let s = 1; s < r.points.length; s++) vertexD.push(vertexD[s - 1]! + Math.hypot(r.points[s]![0] - r.points[s - 1]![0], r.points[s]![1] - r.points[s - 1]![1]));
    const yAt = (d: number): number => {
      const f = Math.max(0, Math.min(line.length - 1, d / ROAD_STEP));
      // Samples are spaced per segment, not exactly ROAD_STEP: find by distance.
      let lo = Math.min(line.length - 1, Math.floor(f)), hi = lo;
      while (lo > 0 && line[lo]!.d > d) lo--;
      while (hi < line.length - 1 && line[hi]!.d < d) hi++;
      const a = line[lo]!, b = line[hi]!;
      return b.d > a.d ? mix(a.y, b.y, (d - a.d) / (b.d - a.d)) : a.y;
    };
    const half = r.width / 2 + 1;
    nearLine(g, r.points, half + ROAD_BLEND, (i, d, seg, t) => {
      const y = yAt(vertexD[seg]! + t * (vertexD[seg + 1]! - vertexD[seg]!));
      // Over a cut the road crosses on a bridge: the ground under it stays cut.
      if (cut[i]! > 0.25 && heights[i]! < y - BRIDGE_DROP) return;
      const k = 1 - smooth(half, half + ROAD_BLEND, d);
      heights[i] = mix(heights[i]!, y, k);
      road[i] = Math.max(road[i]!, 1 - smooth(r.width / 2 - 0.5, r.width / 2 + 1.5, d));
    });
  }
  const ground: LandGround = { ...g, heights, road, cut, pad, clear, profiles };
  for (const line of profiles.values()) for (const p of line) p.bridge = bilinear(g, heights, p.x, p.z) < p.y - 0.3;
  grounds.set(land.zone, ground);
  return ground;
}

/** The ground's height at (x, z), town metres. */
export const landHeight = (land: NationLand, x: number, z: number): number => bilinear(landGround(land), landGround(land).heights, x, z);

/** How much road, cut or pad lies under (x, z), 0..1. */
export const landMask = (land: NationLand, kind: 'road' | 'cut' | 'pad', x: number, z: number): number =>
  bilinear(landGround(land), landGround(land)[kind], x, z);

/** The height a body stands at: a bridge's deck where one carries a road, else the ground; and the water over it. */
export function standHeight(land: NationLand, x: number, z: number): number {
  let y = landHeight(land, x, z);
  for (const [id, line] of landGround(land).profiles) {
    const r = land.roads.find((q) => q.id === id)!;
    for (let k = 0; k < line.length - 1; k++) {
      const a = line[k]!, b = line[k + 1]!;
      if (!a.bridge && !b.bridge) continue;
      const { d, t } = segment(x, z, a.x, a.z, b.x, b.z);
      if (d <= r.width / 2) y = Math.max(y, mix(a.y, b.y, t));
    }
  }
  return y;
}

/** Whether (x, z) is under still water. */
export const underWater = (land: NationLand, x: number, z: number): boolean => land.water !== null && landHeight(land, x, z) < land.water;

export const inLand = (land: NationLand, x: number, z: number): boolean =>
  x >= land.bounds.x0 && x <= land.bounds.x1 && z >= land.bounds.z0 && z <= land.bounds.z1;

/** A settlement's level ground height. */
export function settlementY(land: NationLand, id: string): number {
  const s = land.settlements.find((q) => q.id === id);
  if (!s) throw new Error(`${land.name} has no settlement ${id}`);
  return landHeight(land, s.x, s.z);
}
