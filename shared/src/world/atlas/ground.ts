import { groundHeight, waterHeight } from '../ignis/ground.js';
import { LAND_POLYGON } from '../ignis/land-form.js';
import { LEGACY_SINDR_ORIGIN } from '../ignis/coordinates.js';
import { landHeight, type NationLand } from '../home/nation-lands.js';
import { NATION_LANDS } from '../home/nation-world.js';
import type { HomeZone } from '../home/hometowns.js';
import {
  CHROMARA_CITY, IGNIS_OFFSET, isleDistance, lineDistance, polygonDistance, WILD_ISLES, worldFbm, worldLand, ZONE_ORIGINS,
  type Pt, type WorldNation, type WorldZone,
} from './world.js';
import { WORLD_ROADS, type WorldRoad } from './places.js';

/**
 * The world's ground as it is walked: height in world metres above the sea, the water standing over it, and what it
 * is. The same relief the world map is painted from (paint.ts), so the map and the ground agree, and the same ground
 * every zone is built on where a zone lies: IGNIS's own heights inside its land, each home land's height grid inside
 * its walkable land, Chromara's streets at the city's level. Between them the open world (the wilds scene) stands on
 * this ground, and a walker crosses from one scene to the next on ground both draw the same.
 *
 * Roads between the zones are graded: each one's profile follows the ground smoothed, and where it crosses water or
 * runs high over a hollow it is a bridge, whose deck the wilds scene raises.
 */

const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

// --- Levels -------------------------------------------------------------------------------------------------------

/** The sea, the moat and the straits. */
export const SEA_Y = 0;
/** Chromara's streets: the city stands on a raised rock over the sea, behind its sea wall. */
export const CITY_Y = 40;
/** The ring canals' water, held up inside the city by its locks; their beds lie below it. */
export const CANAL_Y = 34;
export const CANAL_DEPTH = 3;
/** The moat's bed, and the floor of the open sea. */
export const MOAT_BED = -6;
export const SEA_FLOOR = -30;

/** Where a home land's town ground (its height 0) stands in the world. */
export const HOME_BASE: Readonly<Record<HomeZone, number>> = { varda: 0, halda: 220, naust: 110 };

/** The world height of each zone's own y = 0. */
export const ZONE_Y: Readonly<Record<WorldZone, number>> = {
  sindr: LEGACY_SINDR_ORIGIN.y, ashfield: LEGACY_SINDR_ORIGIN.y, chromara: CITY_Y, hollow: CITY_Y,
  varda: HOME_BASE.varda, halda: HOME_BASE.halda, naust: HOME_BASE.naust,
};

/** A point in a zone's own metres, in world metres, height and all. */
export function zonePointToWorld(zone: WorldZone, x: number, y: number, z: number): { x: number; y: number; z: number } {
  const o = ZONE_ORIGINS[zone];
  return { x: x + o.x, y: y + ZONE_Y[zone], z: z + o.z };
}
/** A world point in a zone's own metres. */
export function worldPointToZone(zone: WorldZone, x: number, y: number, z: number): { x: number; y: number; z: number } {
  const o = ZONE_ORIGINS[zone];
  return { x: x - o.x, y: y - ZONE_Y[zone], z: z - o.z };
}

// --- The countries' relief -------------------------------------------------------------------------------------------

/** Rivers and gorges the home lands carry on past their walkable ground, world metres. */
export const WORLD_RIVERS: ReadonlyArray<{ id: string; name: string; width: number; points: readonly Pt[] }> = [
  { id: 'azure_upper', name: 'The Azure', width: 70, points: [[-2700, 15900], [-2400, 16600], [-1600, 19000], [-900, 22000], [-380, 24500]] },
  { id: 'tilt_upper', name: 'The Tilt', width: 56, points: [[3600, 15900], [3200, 16800], [2300, 19500], [1300, 22300], [620, 24500]] },
];
export const WORLD_GORGES: ReadonlyArray<{ id: string; name: string; width: number; depth: number; points: readonly Pt[] }> = [
  { id: 'rift_north', name: 'The Ochre Rift', width: 90, depth: 60, points: [[-17500, -1350], [-17200, -5000], [-16400, -9200]] },
  { id: 'rift_south', name: 'The Ochre Rift', width: 90, depth: 60, points: [[-17400, 1650], [-17800, 6000], [-18800, 10800]] },
  { id: 'cleft_west', name: 'The Cleft', width: 110, depth: 90, points: [[-1900, -17220], [-5200, -17000], [-10300, -17500]] },
  { id: 'cleft_east', name: 'The Cleft', width: 110, depth: 90, points: [[1900, -17400], [5600, -17800], [9600, -18200]] },
  { id: 'gash_north', name: "Vakna's Gash", width: 100, depth: 110, points: [[-600, -19100], [-1100, -22100], [-1700, -25700]] },
];

/** Distance to a gorge's line, read through noise so it winds like cut rock; straight where it meets a home land. */
function gorgeDistance(points: readonly Pt[], x: number, z: number): number {
  const [sx, sz] = points[0]!;
  const k = smooth(400, 2200, Math.hypot(x - sx, z - sz));
  const mx = x + (worldFbm(x, z, 1100, 117) - 0.5) * 1100 * k, mz = z + (worldFbm(x, z, 1100, 119) - 0.5) * 1100 * k;
  return lineDistance(points, mx, mz);
}

/** A home nation's wider country, beyond its walkable land: height, water, how wet and how cut the ground is. */
export interface CountryGround { h: number; water: number | null; wet: number; bed: number }

export function countryGround(nation: 'AQUES' | 'TERRA' | 'AURA', x: number, z: number, inland: number): CountryGround {
  let h: number, wet = 0, bed = 0, water: number | null = null;
  if (nation === 'AQUES') {
    // Low delta country: water meadows, meres in the north, the rivers' upper courses.
    h = 2 + 7 * worldFbm(x, z, 2200, 101) + 2 * worldFbm(x, z, 300, 103) + 14 * smooth(20000, 13500, z);
    h *= smooth(0, 1400, inland);
    const mere = worldFbm(x, z, 1100, 107);
    if (z < 21000) {
      const k = smooth(0.69, 0.73, mere);
      if (k > 0) { water = h; h -= k * 2.5; }
    }
    // The rivers wind: their course is read through a little noise.
    const mx = x + (worldFbm(x, z, 1400, 109) - 0.5) * 900, mz = z + (worldFbm(x, z, 1400, 113) - 0.5) * 500;
    for (const r of WORLD_RIVERS) {
      const k = smooth(15400, 16400, z) * (1 - smooth(22600, 24300, z));
      const d = lineDistance(r.points, mx, mz) * k + lineDistance(r.points, x, z) * (1 - k);
      const cut = 1 - smooth(r.width * 0.3, r.width * 0.55, d);
      if (cut > 0) { water = water === null ? h : Math.min(water, h); h -= cut * 3; }
      wet = Math.max(wet, 1 - smooth(r.width / 2, r.width * 3, d));
    }
    wet = Math.max(wet, smooth(0.62, 0.71, mere));
  } else if (nation === 'TERRA') {
    // The canyon country: floors between layered mesas, the Rift running north and south through it.
    const floor = 160 + 120 * worldFbm(x, z, 3200, 201);
    const n = worldFbm(x, z, 1500, 203);
    const raw = smooth(0.44, 0.52, n) * (60 + 160 * worldFbm(x, z, 4000, 205));
    const stepped = Math.floor(raw / 30) * 30 + smooth(0.2, 0.8, (raw / 30) % 1) * 30;
    h = floor + stepped;
    for (const g of WORLD_GORGES) {
      if (!g.id.startsWith('rift')) continue;
      const d = gorgeDistance(g.points, x, z);
      const k = 1 - smooth(g.width / 2, g.width * 2.5, d);
      h -= k * g.depth; bed = Math.max(bed, k);
    }
    h *= smooth(0, 900, inland);
  } else {
    // The heights: a plateau over the North March cliffs, climbing north to the snow.
    const north = smooth(-15500, -27500, z);
    h = 115 + 40 * worldFbm(x, z, 900, 301) + north * (300 + 1300 * smooth(0.4, 0.85, worldFbm(x, z, 5200, 303)));
    // The North March cliffs, in line with Naust's own cliff edge.
    const edge = -14310 + 500 * (worldFbm(x, 0, 3000, 305) - 0.5) * smooth(1500, 3500, Math.abs(x));
    h = h * (1 - smooth(edge - 60, edge + 120, z)) + 30 * smooth(edge - 60, edge + 120, z);
    for (const g of WORLD_GORGES) {
      if (g.id.startsWith('rift')) continue;
      const d = gorgeDistance(g.points, x, z);
      const k = 1 - smooth(g.width / 2, g.width * 2.2, d);
      h -= k * g.depth; bed = Math.max(bed, k);
    }
    h *= smooth(0, 500, inland);
  }
  return { h, water, wet, bed };
}

/** IGNIS's border highlands where its own ground is not drawn. */
export const highlandHeight = (x: number, z: number, inland: number): number => (120 + 420 * worldFbm(x, z, 1600, 801)) * smooth(0, 900, inland);
/** The wild isles' rock and scrub. */
export const isleHeight = (x: number, z: number, inland: number): number => (40 + 180 * worldFbm(x, z, 900, 501)) * smooth(0, 700, inland);

// --- Ground without the roads ----------------------------------------------------------------------------------------

export type GroundKind = 'sea' | 'moat' | 'canal' | 'city' | 'wall' | 'land' | 'inland_water';

export interface WorldGround {
  /** The ground (or the bed under water), world metres. */
  y: number;
  /** The surface of water standing here, or null on dry ground. */
  water: number | null;
  kind: GroundKind;
  nation: WorldNation | 'WILD' | null;
}

const HOME: ReadonlyArray<{ zone: HomeZone; land: NationLand }> = (Object.keys(NATION_LANDS) as HomeZone[]).map(zone => ({ zone, land: NATION_LANDS[zone] }));

/** Distance outside a rectangle, 0 inside. */
export const outsideRect = (b: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): number =>
  Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));

/** How far out from IGNIS's land border its own ground is used as is, and where the world's takes over. */
export const IGNIS_OWN = 400, IGNIS_BLEND = 1100;

/** How far inside IGNIS's land border a world point is (negative outside it). */
export const fromIgnis = (x: number, z: number): number => polygonDistance(LAND_POLYGON, x - IGNIS_OFFSET.x, z - IGNIS_OFFSET.z);

/**
 * Ground a zone's own scene draws as well as the open world: IGNIS and a band past its border, and each home land
 * with the near part of its view. Roads through it lie on that ground as it is, so both scenes agree at a handover.
 */
export function zoneOwned(x: number, z: number): boolean {
  if (polygonDistance(LAND_POLYGON, x - IGNIS_OFFSET.x, z - IGNIS_OFFSET.z) > -IGNIS_OWN) return true;
  for (const { zone, land } of HOME) {
    const o = ZONE_ORIGINS[zone];
    if (outsideRect(land.bounds, x - o.x, z - o.z) < land.view * 0.35) return true;
  }
  return false;
}

/** The sea floor shelving out from a coast. */
const seaBed = (inland: number): number => Math.max(SEA_FLOOR, Math.min(-0.6, inland * 0.035));

/** A coast's beach: land rises a little out of the water before the country's own relief takes over. */
const beach = (inland: number): number => 1.2 * smooth(0, 70, inland);

function cityGround(r: number): WorldGround {
  const { radius, moat, canals } = CHROMARA_CITY;
  if (r > radius) return { y: r < moat - 20 ? MOAT_BED : mix(MOAT_BED, SEA_FLOOR * 0.3, smooth(moat - 20, moat + 400, r)), water: SEA_Y, kind: 'moat', nation: null };
  for (const c of canals) if (r > c.r0 && r < c.r1) return { y: CANAL_Y - CANAL_DEPTH, water: CANAL_Y, kind: 'canal', nation: 'CHROMARA' };
  return { y: CITY_Y, water: null, kind: r > radius - 14 ? 'wall' : 'city', nation: 'CHROMARA' };
}

/** IGNIS's own ground at a national point: its heights, and its water where it stands over them. */
function ignisGround(lx: number, lz: number): { y: number; water: number | null } {
  const y = groundHeight(lx, lz), w = waterHeight(lx, lz);
  return { y, water: w !== null && w > y - 0.01 ? w : null };
}

/** The ground before any road between the zones is graded into it. */
export function baseWorldGround(x: number, z: number): WorldGround {
  const r = Math.hypot(x, z);
  if (r < CHROMARA_CITY.moat) return cityGround(r);
  const land = worldLand(x, z);
  const lx = x - IGNIS_OFFSET.x, lz = z - IGNIS_OFFSET.z;
  const fromIgnis = polygonDistance(LAND_POLYGON, lx, lz);
  // IGNIS: its own ground inside its land and a little way past the border, the world's beyond.
  if (fromIgnis > -IGNIS_OWN) {
    const own = ignisGround(lx, lz);
    return { ...own, kind: own.water === null ? 'land' : own.water < 1 ? 'sea' : 'inland_water', nation: own.water !== null && own.water < 1 ? null : 'IGNIS' };
  }
  const world = openGround(x, z, land);
  if (fromIgnis > -IGNIS_BLEND && land.nation === 'IGNIS') {
    const own = ignisGround(lx, lz), k = smooth(-IGNIS_OWN, -IGNIS_BLEND, fromIgnis);
    // IGNIS's own ground past its sea edges is the sea; the world's coast decides there.
    if (own.water === null || own.water > 1) return { y: mix(own.y, world.y, k), water: own.water !== null && k < 0.5 ? own.water : world.water, kind: world.kind, nation: world.nation };
  }
  return world;
}

/** The open world's own ground: the countries, the isles, the highlands and the sea. */
function openGround(x: number, z: number, land: ReturnType<typeof worldLand>): WorldGround {
  if (land.nation === null) return { y: seaBed(land.inland), water: SEA_Y, kind: 'sea', nation: null };
  if (land.nation === 'WILD') return { y: isleHeight(x, z, land.inland) + beach(land.inland), water: null, kind: 'land', nation: 'WILD' };
  if (land.nation === 'IGNIS') return { y: highlandHeight(x, z, land.inland) + beach(land.inland), water: null, kind: 'land', nation: 'IGNIS' };
  if (land.nation === 'CHROMARA') return { y: CITY_Y, water: null, kind: 'city', nation: 'CHROMARA' };
  const c = countryGround(land.nation, x, z, land.inland);
  let y = c.h + beach(land.inland), water = c.water;
  for (const { zone, land: home } of HOME) {
    if (home.nation !== land.nation) continue;
    const o = ZONE_ORIGINS[zone], hx = x - o.x, hz = z - o.z;
    const out = outsideRect(home.bounds, hx, hz);
    if (out >= home.view) continue;
    const own = HOME_BASE[zone] + landHeight(home, hx, hz);
    const ownWater = home.water !== null && own < HOME_BASE[zone] + home.water ? HOME_BASE[zone] + home.water : null;
    const w = 1 - smooth(home.view * 0.35, home.view, out);
    y = mix(y, own, w);
    water = w > 0.5 ? ownWater : water;
    break;
  }
  return { y, water, kind: water !== null ? 'inland_water' : 'land', nation: land.nation };
}

// --- Roads between the zones -----------------------------------------------------------------------------------------

/** One sample along a graded road. */
export interface RoadSample {
  x: number; z: number; /** Distance along the road. */ s: number; y: number; bridge: boolean;
  /** On a zone's own ground, where the road lies on the ground as the zone draws it. */
  owned?: boolean;
}

export interface GradedRoad {
  road: WorldRoad;
  width: number;
  samples: readonly RoadSample[];
}

/** The roads the open world grades: the march roads and the far ways. The zones' own roads are in their own ground. */
export const OPEN_ROADS: readonly WorldRoad[] = WORLD_ROADS.filter(r => r.kind === 'march' || r.kind === 'way');

export const roadWidth = (road: WorldRoad): number => road.kind === 'march' ? 9 : road.kind === 'way' ? 6 : road.kind === 'avenue' ? 26 : road.kind === 'ring' ? 18 : 5;

const STEP = 16;
/** The steepest a road between the zones climbs. */
export const MAX_GRADE = 0.12;
/** A dry hollow at least this long under a road is filled as an embankment rather than bridged. */
export const EMBANK_RUN = 240;
/** ...unless it stands more than this above the ground. */
export const EMBANK_HIGH = 70;
/**
 * The steepest each kind of road climbs. The march roads are carriage roads; the wild ways are tracks that go down
 * off the heights to the shore the way a mule path does, rather than on a viaduct kilometres long.
 */
export const roadGrade = (road: WorldRoad): number => road.kind === 'way' ? 0.3 : MAX_GRADE;

/** Grades a road: the ground under it smoothed, held over water and hollows as a bridge, pinned at both ends. */
export function gradeRoad(road: WorldRoad): GradedRoad {
  const pts: Array<{ x: number; z: number; s: number }> = [];
  let s = 0;
  for (let i = 1; i < road.points.length; i++) {
    const [ax, az] = road.points[i - 1]!, [bx, bz] = road.points[i]!;
    const len = Math.hypot(bx - ax, bz - az), n = Math.max(1, Math.ceil(len / STEP));
    for (let k = i === 1 ? 0 : 1; k <= n; k++) pts.push({ x: ax + ((bx - ax) * k) / n, z: az + ((bz - az) * k) / n, s: s + (len * k) / n });
    s += len;
  }
  const ground = pts.map(p => baseWorldGround(p.x, p.z));
  // Water and the moat carry no ground to follow: the deck spans them, from bank to bank.
  const g: Array<number | null> = ground.map(q => q.water !== null && q.water > q.y + 0.4 ? null : q.y);
  // Through a zone's own ground the road lies on the ground as the zone draws it.
  const pinned = pts.map((p, i) => g[i] !== null && zoneOwned(p.x, p.z));
  // A road that starts at the moat starts on the city's bridge, at the city's level.
  if (Math.hypot(pts[0]!.x, pts[0]!.z) < CHROMARA_CITY.moat + 40) g[0] = CITY_Y;
  if (Math.hypot(pts.at(-1)!.x, pts.at(-1)!.z) < CHROMARA_CITY.moat + 40) g[g.length - 1] = CITY_Y;
  const filled = g.slice();
  let last = -1;
  for (let i = 0; i < filled.length; i++) {
    if (filled[i] === null) continue;
    if (last >= 0 && i - last > 1) for (let k = last + 1; k < i; k++) filled[k] = mix(filled[last]!, filled[i]!, (k - last) / (i - last));
    else if (last < 0) for (let k = 0; k < i; k++) filled[k] = filled[i]!;
    last = i;
  }
  for (let k = last + 1; k < filled.length; k++) filled[k] = last >= 0 ? filled[last]! : SEA_Y + 8;
  // Over water the deck keeps clear of the surface.
  const target = filled.map((v, i) => {
    const q = ground[i]!;
    return q.water !== null && q.water > q.y + 0.4 ? Math.max(v!, q.water + 7) : v!;
  });
  // Smooth: a long window, so the road climbs steadily rather than over every rise.
  const n = pts.length, half = Math.round(240 / STEP);
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i]! + target[i]!;
  const y = target.map((_, i) => {
    const a = Math.max(0, i - half), b = Math.min(n - 1, i + half);
    return (prefix[b + 1]! - prefix[a]!) / (b - a + 1);
  });
  // Pinned at both ends to the ground (or the city's bridge) it meets, and never steeper than a cart can climb.
  y[0] = target[0]!; y[n - 1] = target[n - 1]!;
  const grade = roadGrade(road);
  for (let i = 0; i < n; i++) if (pinned[i]) y[i] = target[i]!;
  for (let pass = 0; pass < 3; pass++) {
    for (let i = 1; i < n - 1; i++) {
      if (pinned[i]) continue;
      const g = grade * (pts[i]!.s - pts[i - 1]!.s);
      y[i] = Math.min(y[i - 1]! + g, Math.max(y[i - 1]! - g, y[i]!));
    }
    for (let i = n - 2; i > 0; i--) {
      if (pinned[i]) continue;
      const g = grade * (pts[i + 1]!.s - pts[i]!.s);
      y[i] = Math.min(y[i + 1]! + g, Math.max(y[i + 1]! - g, y[i]!));
    }
  }
  const samples = pts.map((p, i) => {
    const q = ground[i]!;
    const wet = q.water !== null && q.water > q.y + 0.4;
    return { x: p.x, z: p.z, s: p.s, y: y[i]!, bridge: wet || y[i]! - q.y > 5, ...(pinned[i] ? { owned: true } : {}) };
  });
  // Over dry ground a long stretch held above the land is not a viaduct but an embankment: the road comes down a
  // built-up bank (see worldGround), and only a hollow narrower than EMBANK_RUN is bridged.
  for (let i = 0; i < samples.length;) {
    if (!samples[i]!.bridge || (ground[i]!.water !== null && ground[i]!.water! > ground[i]!.y + 0.4)) { i++; continue; }
    let j = i;
    while (j < samples.length && samples[j]!.bridge && !(ground[j]!.water !== null && ground[j]!.water! > ground[j]!.y + 0.4)) j++;
    // A stretch too high to bank (a viaduct over a gorge, or the climb to a cliff top) stays a bridge.
    let high = 0;
    for (let k = i; k < j; k++) high = Math.max(high, samples[k]!.y - ground[k]!.y);
    if (high <= EMBANK_HIGH && samples[Math.min(j, samples.length - 1)]!.s - samples[i]!.s >= EMBANK_RUN) for (let k = i; k < j; k++) samples[k]!.bridge = false;
    i = j;
  }
  // A bridge never stops for one sample of dry ground: short gaps are spanned.
  for (let i = 1; i < samples.length - 1; i++) if (!samples[i]!.bridge && samples[i - 1]!.bridge) {
    let j = i;
    while (j < samples.length && !samples[j]!.bridge && j - i < 3) j++;
    if (j < samples.length && samples[j]!.bridge) for (let k = i; k < j; k++) samples[k]!.bridge = true;
  }
  return { road, width: roadWidth(road), samples };
}

let graded: GradedRoad[] | null = null;
/** Every open road, graded once. */
export function gradedRoads(): readonly GradedRoad[] {
  return graded ??= OPEN_ROADS.map(gradeRoad);
}

/** Road segments bucketed by 512 m cells, for finding the roads near a point. */
const BUCKET = 512;
let buckets: Map<string, Array<{ road: GradedRoad; i: number }>> | null = null;
let bankBuckets: Map<string, Array<{ road: GradedRoad; i: number }>> | null = null;
function roadBuckets(): Map<string, Array<{ road: GradedRoad; i: number }>> {
  return buckets ??= bucketRoads(road => road.width / 2 + SHOULDER, () => true);
}
/** Dry road segments, bucketed as far out as a cut bank reaches. */
function cutBuckets(): Map<string, Array<{ road: GradedRoad; i: number }>> {
  return bankBuckets ??= bucketRoads(road => road.width / 2 + BANK_REACH, (a, b) => !a.bridge && !b.bridge);
}
function bucketRoads(
  reachOf: (road: GradedRoad) => number,
  keep: (a: GradedRoad['samples'][number], b: GradedRoad['samples'][number]) => boolean,
): Map<string, Array<{ road: GradedRoad; i: number }>> {
  const out = new Map<string, Array<{ road: GradedRoad; i: number }>>();
  for (const road of gradedRoads()) {
    const reach = reachOf(road);
    for (let i = 1; i < road.samples.length; i++) {
      const a = road.samples[i - 1]!, b = road.samples[i]!;
      if (!keep(a, b)) continue;
      const x0 = Math.floor((Math.min(a.x, b.x) - reach) / BUCKET), x1 = Math.floor((Math.max(a.x, b.x) + reach) / BUCKET);
      const z0 = Math.floor((Math.min(a.z, b.z) - reach) / BUCKET), z1 = Math.floor((Math.max(a.z, b.z) + reach) / BUCKET);
      for (let bx = x0; bx <= x1; bx++) for (let bz = z0; bz <= z1; bz++) {
        const key = `${bx}:${bz}`, list = out.get(key);
        if (list) list.push({ road, i }); else out.set(key, [{ road, i }]);
      }
    }
  }
  return out;
}

/** The graded ground eases back to the land over this many metres beyond a road's edge. */
export const SHOULDER = 14;

/** The nearest open road at a point: its height there, distance from its line, and whether it is a bridge. */
export function openRoadAt(x: number, z: number): { road: GradedRoad; distance: number; y: number; bridge: boolean; s: number } | null {
  const list = roadBuckets().get(`${Math.floor(x / BUCKET)}:${Math.floor(z / BUCKET)}`);
  if (!list) return null;
  let best: { road: GradedRoad; distance: number; y: number; bridge: boolean; s: number } | null = null;
  for (const { road, i } of list) {
    const a = road.samples[i - 1]!, b = road.samples[i]!;
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? clamp01(((x - a.x) * dx + (z - a.z) * dz) / l2) : 0;
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d > road.width / 2 + SHOULDER || (best && d >= best.distance)) continue;
    best = { road, distance: d, y: mix(a.y, b.y, t), bridge: t < 0.5 ? a.bridge : b.bridge, s: mix(a.s, b.s, t) };
  }
  return best;
}

/** The world's ground as walked: the base ground with the open roads graded into it (bridges leave it as it is). */
export function worldGround(x: number, z: number): WorldGround {
  const base = baseWorldGround(x, z);
  if (zoneOwned(x, z)) return base;
  const road = openRoadAt(x, z);
  if (road?.bridge) return base;
  const y = road ? mix(road.y, base.y, smooth(road.road.width / 2, road.road.width / 2 + SHOULDER, road.distance)) : base.y;
  const banked = bank(x, z, y, base.water === null);
  return banked === base.y ? base : { ...base, y: banked };
}

/** A road cut through high ground is banked back at this slope (rise per metre out from the road's edge)... */
export const BANK_SLOPE = 0.9;
/** ...as far as this from the road's edge, where the bank gives the land back. */
export const BANK_REACH = 200;

/**
 * The banks of the roads nearby. Ground standing above a road is cut back to a bank climbing no steeper than
 * BANK_SLOPE from the road's edge, so a road through a hill runs in a sloped cutting and not between walls; dry
 * ground below a road off a bridge is built up to an embankment falling at the same slope.
 */
function bank(x: number, z: number, y: number, dry: boolean): number {
  const list = cutBuckets().get(`${Math.floor(x / BUCKET)}:${Math.floor(z / BUCKET)}`);
  if (!list) return y;
  let top = Infinity, topAt = 0, bottom = -Infinity, bottomAt = 0;
  for (const { road, i } of list) {
    const a = road.samples[i - 1]!, b = road.samples[i]!;
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? clamp01(((x - a.x) * dx + (z - a.z) * dz) / l2) : 0;
    const out = Math.hypot(x - a.x - dx * t, z - a.z - dz * t) - road.width / 2;
    if (out > BANK_REACH) continue;
    const at = mix(a.y, b.y, t), rise = BANK_SLOPE * Math.max(0, out);
    if (at + rise < top) { top = at + rise; topAt = out; }
    if (at - rise > bottom) { bottom = at - rise; bottomAt = out; }
  }
  if (y > top) return mix(top, y, smooth(BANK_REACH - 40, BANK_REACH, topAt));
  if (dry && y < bottom) return mix(bottom, y, smooth(BANK_REACH - 40, BANK_REACH, bottomAt));
  return y;
}

// --- Who walks where ---------------------------------------------------------------------------------------------------

/** The scenes a walker can be in: a built zone, or the open world between them. */
export type WalkScene = 'sindr' | 'chromara' | HomeZone | 'wilds';

/**
 * The scene a world point is walked in. A walker already in a zone keeps it a little past its edge (and the open
 * world keeps a walker a little short of a zone's), so stepping to and fro on the line does not hand them back and
 * forth. Sindr's scene holds IGNIS; Chromara's the Edict Quarter inside its walls; a home town's scene its walkable land.
 */
export function walkSceneAt(x: number, z: number, from: WalkScene = 'wilds'): WalkScene {
  const q = CHROMARA_CITY.quarter;
  const inQuarter = from === 'chromara' ? outsideRect(q, x, z) < 30 : x > q.x0 + 4 && x < q.x1 - 4 && z > q.z0 + 4 && z < q.z1 - 4;
  if (inQuarter) return 'chromara';
  for (const { zone, land } of HOME) {
    const o = ZONE_ORIGINS[zone];
    const hx = x - o.x, hz = z - o.z, b = land.bounds;
    if (from === zone ? outsideRect(b, hx, hz) < HOME_EXIT : hx > b.x0 + 10 && hx < b.x1 - 10 && hz > b.z0 + 10 && hz < b.z1 - 10) return zone;
  }
  const fromIgnis = polygonDistance(LAND_POLYGON, x - IGNIS_OFFSET.x, z - IGNIS_OFFSET.z);
  if (from === 'sindr' ? fromIgnis > -IGNIS_EXIT : fromIgnis > 20) return 'sindr';
  return 'wilds';
}

/** A home land's walker is handed to the open world this far past its bounds; its walls of air stand further out. */
export const HOME_EXIT = 50;
/** Sindr's walker is handed to the open world this far past IGNIS's border (inside IGNIS_OWN, where both scenes agree). */
export const IGNIS_EXIT = 160;

/** The zone a walk scene is, for converting positions. */
export const sceneZone = (scene: Exclude<WalkScene, 'wilds'>): WorldZone => scene;

/** The coasts and isles for a test: every isle has dry ground at its middle. */
export const isleCentres = (): Array<{ id: string; x: number; z: number; inland: number }> =>
  WILD_ISLES.map(i => ({ id: i.id, x: i.x, z: i.z, inland: isleDistance(i, i.x, i.z) }));
