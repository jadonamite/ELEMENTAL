import { CHROMARA_CITY, worldFbm, worldLand, type WorldNation } from './world.js';
import { gradedRoads, walkSceneAt, worldGround, zoneOwned, type WorldGround } from './ground.js';
import { wildEncounters } from './wild-encounters.js';
import { isleSitesNear } from './isle-sites.js';
import { fieldAt } from './fields.js';
import { onLanding } from './landings.js';
import { onWayside } from './wayside.js';
import { onRuin } from './ruins.js';
import { onWindTower } from './wind-towers.js';
import { onCliffHouses } from './cliff-houses.js';
import { onBloomery } from './bloomeries.js';
import { onHerbGarden } from './herb-gardens.js';
import { onQuarry } from './quarries.js';
import { onMill } from './mills.js';
import { onWeir } from './weirs.js';
import { onLeap } from './leaps.js';
import { onTerraces } from './terraces.js';
import { onClamp } from './charcoal.js';
import { onRefuge } from './refuges.js';
import { onDrillYard } from './drill-yards.js';
import { onHarp } from './harps.js';
import { onBleachGreen } from './bleach-greens.js';
import { onOchreWorks } from './ochre-works.js';
import { onSpring } from './springs.js';
import { onSeep } from './seeps.js';
import { onBellStair } from './bell-stairs.js';
import { onBrickyard } from './brickyards.js';
import { onReeds } from './reeds.js';
import { offRoad } from './off-road.js';
import { cairnsIn } from './cairns.js';
import { FLOCK_RADIUS, flocksIn } from './flocks.js';

/**
 * What stands on the open world's country between the built places, worked out the same way wherever it is asked
 * for (world metres): each land's own growth (the delta's reeds and maples, TERRA's scrub and boulders, AURA's pines
 * below the snow, IGNIS's burnt snags on its ash highlands, the wild isles' wind-bitten scrub), in groves and
 * clearings, never on a road or in deep water; waystones and lanterns along the march roads and far ways; and
 * hamlets beside the roads in each nation's country, in its own manner (stilt houses in the delta, stone in the
 * canyons, a wind tower on the heights). The wild isles have none: nobody speaks the names there.
 */

export type CountryPlantKind = 'ginkgo' | 'maple' | 'weed' | 'fern' | 'pine' | 'snag';
export interface CountryPlant { kind: CountryPlantKind; x: number; y: number; z: number; yaw: number; scale: number }
export interface CountryRock { x: number; y: number; z: number; yaw: number; scale: number; /** Squat or tall. */ tall: boolean; land: CountryLand }
export interface CountryCell { plants: CountryPlant[]; rocks: CountryRock[] }

export const COUNTRY_CELL = 128;

/** The land the country stands in, for its growth and its hamlets. */
export type CountryLand = 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'WILD';

const countryLand = (nation: WorldGround['nation'] | WorldNation | 'WILD' | null): CountryLand | null =>
  nation === 'IGNIS' || nation === 'AQUES' || nation === 'TERRA' || nation === 'AURA' || nation === 'WILD' ? nation : null;

function hash(a: number, b: number, c = 0): number {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Each land's growth: chances per 8 m square of a tree, brush and a boulder, and which trees. */
interface Growth { tree: number; trees: ReadonlyArray<readonly [CountryPlantKind, number]>; weed: number; fern: number; rock: number }
const GROWTH: Record<CountryLand, Growth> = {
  AQUES: { tree: 0.06, trees: [['maple', 0.7], ['ginkgo', 0.3]], weed: 0.3, fern: 0.14, rock: 0.004 },
  TERRA: { tree: 0.02, trees: [['ginkgo', 0.6], ['snag', 0.4]], weed: 0.24, fern: 0, rock: 0.05 },
  AURA: { tree: 0.05, trees: [['pine', 0.75], ['ginkgo', 0.25]], weed: 0.12, fern: 0.1, rock: 0.012 },
  IGNIS: { tree: 0.035, trees: [['snag', 0.55], ['pine', 0.45]], weed: 0.14, fern: 0, rock: 0.03 },
  // The wild isles are the least worked ground in the world: pine and maple woods, thick undergrowth, old snags.
  WILD: { tree: 0.045, trees: [['pine', 0.5], ['maple', 0.35], ['snag', 0.15]], weed: 0.3, fern: 0.14, rock: 0.03 },
};
const GROVE_SEED: Record<CountryLand, number> = { AQUES: 911, TERRA: 913, AURA: 917, IGNIS: 919, WILD: 923 };
/** AURA's heights: thinner growth above this, only rock above the snow. */
const AURA_TREELINE = 900, AURA_SNOW = 1250;

/** The slope at a point, rise over run, from the ground either side. */
function slopeAt(x: number, z: number, y: number): number {
  const e = worldGround(x + 2, z).y, n = worldGround(x, z + 2).y;
  return Math.hypot(e - y, n - y) / 2;
}

export { offRoad };

/** One cell of the country's growth and boulders. */
export function countryCell(ix: number, iz: number): CountryCell {
  const plants: CountryPlant[] = [], rocks: CountryRock[] = [];
  const x0 = ix * COUNTRY_CELL, z0 = iz * COUNTRY_CELL;
  const cx = x0 + COUNTRY_CELL / 2, cz = z0 + COUNTRY_CELL / 2;
  if (Math.hypot(cx, cz) < CHROMARA_CITY.moat + 40) return { plants, rocks };
  const near = hamletsNear(cx, cz, COUNTRY_CELL);
  const sites = isleSitesNear(cx, cz, COUNTRY_CELL);
  // The waymarks along the roadless ways stand clear of the growth and the boulders.
  const marks = cairnsIn(x0 - 4, z0 - 4, x0 + COUNTRY_CELL + 4, z0 + COUNTRY_CELL + 4);
  // So do the flocks at grass and their herders.
  const herds = flocksIn(x0 - FLOCK_RADIUS, z0 - FLOCK_RADIUS, x0 + COUNTRY_CELL + FLOCK_RADIUS, z0 + COUNTRY_CELL + FLOCK_RADIUS);
  const step = 8, n = COUNTRY_CELL / step;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const r = rng(Math.floor(hash(ix * n + a, iz * n + b, 77) * 4294967296));
    const x = x0 + (a + r()) * step, z = z0 + (b + r()) * step;
    // IGNIS's own ground and the home lands are dressed by their own scenes; the hamlets' fields are kept clear.
    if (zoneOwned(x, z) || fieldAt(x, z, 3) || onLanding(x, z) || onWayside(x, z, 2) || onRuin(x, z, 3) || onWindTower(x, z, 3) || onCliffHouses(x, z, 2) || onBloomery(x, z, 2) || onHerbGarden(x, z, 2) || onQuarry(x, z, 2) || onMill(x, z, 2) || onWeir(x, z, 2) || onLeap(x, z, 2) || onTerraces(x, z, 2) || onClamp(x, z, 2) || onRefuge(x, z, 2) || onDrillYard(x, z, 2) || onHarp(x, z, 2) || onBleachGreen(x, z, 2) || onOchreWorks(x, z, 2) || onSpring(x, z, 2) || onSeep(x, z, 2) || onBellStair(x, z, 2) || onBrickyard(x, z, 2) || onReeds(x, z, 2)) continue;
    const g = worldGround(x, z);
    const land = countryLand(g.nation);
    if (!land || g.kind === 'city' || g.kind === 'wall' || g.kind === 'moat' || g.kind === 'canal') continue;
    const grow = GROWTH[land];
    const wet = g.water !== null && g.water > g.y - 0.1;
    // Reeds stand in the shallows; deep water and the sea grow nothing.
    if (wet) {
      if (g.water! - g.y < 0.9 && g.water! > 0.5 && (land === 'AQUES' || land === 'WILD' || land === 'TERRA') && r() < 0.35) {
        plants.push({ kind: 'weed', x, y: g.water!, z, yaw: r() * 6.28, scale: 1.5 + r() * 0.8 });
      }
      continue;
    }
    if (near.some(h => Math.hypot(h.x - x, h.z - z) < h.radius)) continue;
    if (sites.some(h => Math.hypot(h.x - x, h.z - z) < h.radius)) continue;
    if (marks.some(c => Math.hypot(c.x - x, c.z - z) < 3)) continue;
    if (herds.some(f => Math.hypot(f.x - x, f.z - z) < FLOCK_RADIUS + 1)) continue;
    // Above AURA's snow line only rock; above its tree line the growth thins.
    const high = land === 'AURA' ? (g.y > AURA_SNOW ? 0 : g.y > AURA_TREELINE ? 0.4 : 1) : 1;
    // Groves and clearings: the trees gather where the land's own noise is high.
    const grove = worldFbm(x, z, 220, GROVE_SEED[land]);
    const treeChance = grow.tree * high * (grove > 0.55 ? 3.2 : grove > 0.42 ? 1 : 0.15);
    const roll = r();
    if (roll < treeChance) {
      if (!offRoad(x, z, 6) || slopeAt(x, z, g.y) > 0.75) continue;
      let pick = r(), kind: CountryPlantKind = grow.trees[0]![0];
      for (const [k, share] of grow.trees) { if (pick < share) { kind = k; break; } pick -= share; }
      plants.push({ kind, x, y: g.y - 0.05, z, yaw: r() * 6.28, scale: (kind === 'snag' ? 0.7 : 0.75) + r() * 0.55 });
      continue;
    }
    const rest = roll - treeChance;
    if (rest < grow.rock * (land === 'AURA' && g.y > AURA_SNOW ? 2 : 1)) {
      if (!offRoad(x, z, 2)) continue;
      rocks.push({ x, y: g.y, z, yaw: r() * 6.28, scale: 0.6 + r() * r() * 2.4, tall: r() < 0.3, land });
      continue;
    }
    const brush = rest - grow.rock;
    if (brush < (grow.weed + grow.fern) * high && offRoad(x, z, 1.5)) {
      const fern = brush < grow.fern * high;
      plants.push({ kind: fern ? 'fern' : 'weed', x, y: g.y, z, yaw: r() * 6.28, scale: 0.8 + r() * 0.8 });
    }
  }
  return { plants, rocks };
}

// --- Along the roads -------------------------------------------------------------------------------------------------

export interface Waystone { x: number; y: number; z: number; yaw: number; land: CountryLand; /** A lantern post beside it, on the march roads. */ lantern: boolean }

const WAYSTONE_EVERY = 160;
let waystoneList: Waystone[] | null = null;

/** Every waystone along the open roads, alternating sides, never on a bridge, in the city or in a zone's own ground. */
export function waystones(): readonly Waystone[] {
  if (waystoneList) return waystoneList;
  const out: Waystone[] = [];
  for (const g of gradedRoads()) {
    let next = WAYSTONE_EVERY / 2, n = 0;
    for (let i = 1; i < g.samples.length - 1; i++) {
      const s = g.samples[i]!;
      if (s.s < next) continue;
      next = s.s + WAYSTONE_EVERY;
      if (s.bridge || g.samples[i - 1]!.bridge || g.samples[i + 1]!.bridge) continue;
      if (Math.hypot(s.x, s.z) < CHROMARA_CITY.moat + 60 || walkSceneAt(s.x, s.z) !== 'wilds' || zoneOwned(s.x, s.z)) continue;
      const a = g.samples[i - 1]!, c = g.samples[i + 1]!;
      const yaw = Math.atan2(c.x - a.x, c.z - a.z), side = n++ % 2 ? 1 : -1, off = g.width / 2 + 1.6;
      const x = s.x + Math.cos(yaw) * off * side, z = s.z - Math.sin(yaw) * off * side;
      const ground = worldGround(x, z);
      if (ground.water !== null && ground.water > ground.y - 0.2) continue;
      const land = countryLand(worldLand(x, z).nation) ?? 'WILD';
      out.push({ x, y: ground.y, z, yaw, land, lantern: g.road.kind === 'march' });
    }
  }
  return waystoneList = out;
}

// --- Hamlets ---------------------------------------------------------------------------------------------------------

export interface HamletHouse { x: number; z: number; y: number; yaw: number; w: number; d: number; floors: 1 | 2; /** Raised on piles over wet ground. */ stilts: boolean; seed: number }
export interface Hamlet {
  id: string;
  /** What its people call it. */
  name: string;
  land: Exclude<CountryLand, 'WILD'>;
  /** The green at its heart, beside the road; over wet ground, a boardwalk half a metre above the water. */
  x: number; z: number; y: number;
  /** Along the road, toward the road from the green. */
  yaw: number; facing: number;
  radius: number;
  houses: HamletHouse[];
  /** AURA's hamlets keep a wind tower; the others a well. */
  tower: boolean;
  /** A lone steading off the roads: a farm's few houses round a yard, no notice board or road lamp. */
  lone?: boolean;
}

/** Hamlet names in each land's own manner (none speaks the banished names): the land's things, then the kind of place. */
const HAMLET_NAMES: Record<Exclude<CountryLand, 'WILD'>, readonly [readonly string[], readonly string[]]> = {
  AQUES: [['Heron', 'Silt', 'Eel', 'Sedge', 'Willow', 'Otter', 'Pike', 'Lily', 'Carp', 'Brine', 'Ferry', 'Wade', 'Mire', 'Rush'], ['ford', 'wick', 'staithe', 'mere', 'hythe', 'fen', 'marsh', 'brook']],
  TERRA: [['Ochre', 'Flint', 'Dust', 'Rust', 'Clay', 'Shale', 'Burr', 'Thorn', 'Gravel', 'Red'], ['cut', 'scar', 'stead', 'gully', 'cleft', 'butte', 'wall']],
  AURA: [['Cloud', 'Lark', 'Frost', 'Eyrie', 'Hawk', 'Snow', 'Thistle', 'Swift', 'Rime', 'Pale'], ['fell', 'crag', 'ridge', 'loft', 'shield', 'scaur', 'top']],
  IGNIS: [['Ember', 'Cinder', 'Soot', 'Char', 'Brand', 'Slag'], ['holt', 'cross', 'stead', 'thorpe']],
};

/** The n-th hamlet of a land's name, never the same as another's. */
export function hamletName(land: Exclude<CountryLand, 'WILD'>, n: number): string {
  const [first, last] = HAMLET_NAMES[land];
  const a = first[n % first.length]!, b = last[(n * 3 + Math.floor(n / first.length)) % last.length]!;
  return a + b;
}

const HAMLET_EVERY = 1700;
let hamletList: Hamlet[] | null = null;

/** Whether a house's footprint stands clear of the roads and deep water, and the heights under its corners. */
function footing(x: number, z: number, yaw: number, w: number, d: number): { low: number; high: number; wet: boolean; water: number } | null {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  let low = Infinity, high = -Infinity, wet = false, water = -Infinity;
  for (const [u, v] of [[0, 0], [-w / 2, -d / 2], [w / 2, -d / 2], [-w / 2, d / 2], [w / 2, d / 2]] as const) {
    const px = x + u * c + v * s, pz = z - u * s + v * c;
    if (!offRoad(px, pz, 3) || zoneOwned(px, pz) || walkSceneAt(px, pz) !== 'wilds') return null;
    const g = worldGround(px, pz);
    if (g.nation === null || g.kind === 'sea') return null;
    if (g.water !== null && g.water > g.y - 0.1) {
      if (g.water - g.y > 1.6) return null;
      wet = true; water = Math.max(water, g.water);
    }
    low = Math.min(low, g.y); high = Math.max(high, g.y);
  }
  return { low, high, wet, water };
}

/** Every hamlet in the open world. Worked out once. */
export function hamlets(): readonly Hamlet[] {
  if (hamletList) return hamletList;
  const out: Hamlet[] = [];
  const foes = wildEncounters();
  const named: Record<string, number> = {};
  for (const g of gradedRoads()) {
    let next = HAMLET_EVERY * 0.6, n = 0;
    for (let i = 1; i < g.samples.length - 1; i++) {
      const s = g.samples[i]!;
      if (s.s < next || s.bridge) continue;
      if (Math.hypot(s.x, s.z) < CHROMARA_CITY.moat + 900 || walkSceneAt(s.x, s.z) !== 'wilds' || zoneOwned(s.x, s.z)) continue;
      const land = countryLand(worldLand(s.x, s.z).nation);
      if (!land || land === 'WILD') continue;
      const a = g.samples[i - 1]!, c = g.samples[i + 1]!;
      const yaw = Math.atan2(c.x - a.x, c.z - a.z);
      const seed = Math.floor(hash(Math.round(s.x), Math.round(s.z), 91) * 4294967296);
      const r = rng(seed);
      const side = r() < 0.5 ? 1 : -1, off = g.width / 2 + 34;
      const hx = s.x + Math.cos(yaw) * off * side, hz = s.z - Math.sin(yaw) * off * side;
      if (zoneOwned(hx, hz) || walkSceneAt(hx, hz) !== 'wilds') continue;
      // Not where the road's foes lie in wait, nor on a steep side.
      if (foes.some(f => Math.hypot(f.x - hx, f.z - hz) < 220)) continue;
      const centre = worldGround(hx, hz);
      if (centre.water !== null && centre.water > centre.y - 0.1 && land !== 'AQUES') continue;
      let steep = false;
      for (const [u, v] of [[30, 0], [-30, 0], [0, 30], [0, -30]] as const) if (Math.abs(worldGround(hx + u, hz + v).y - centre.y) > 6) steep = true;
      if (steep) continue;
      // Houses round the green, their fronts to it; the road side is left open.
      const facing = Math.atan2(s.x - hx, s.z - hz);
      const houses: HamletHouse[] = [];
      const count = 4 + Math.floor(r() * 4);
      for (let k = 0; k < count * 3 && houses.length < count; k++) {
        const ang = facing + Math.PI * (0.35 + r() * 1.3) * (r() < 0.5 ? 1 : -1);
        const dist = 15 + r() * 14;
        const x = hx + Math.sin(ang) * dist, z = hz + Math.cos(ang) * dist;
        const w = 6 + Math.round(r() * 3), d = 5 + Math.round(r() * 2);
        const hyaw = Math.atan2(hx - x, hz - z);
        if (houses.some(h => Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d, w, d) + 2)) continue;
        const foot = footing(x, z, hyaw, w + 1, d + 1);
        if (!foot || foot.high - foot.low > 3.5) continue;
        if (foot.wet && land !== 'AQUES') continue;
        const stilts = land === 'AQUES' && (foot.wet || r() < 0.4);
        const y = stilts ? Math.max(foot.high, foot.wet ? foot.water : -Infinity) + 1.6 : foot.high;
        houses.push({ x, z, y, yaw: hyaw, w, d, floors: r() < 0.25 ? 2 : 1, stilts, seed: Math.floor(r() * 1e9) });
      }
      if (houses.length < 3) continue;
      next = s.s + HAMLET_EVERY;
      out.push({ id: `hamlet:${g.road.id}:${n++}`, name: hamletName(land, named[land] = (named[land] ?? -1) + 1), land, x: hx, z: hz, y: centre.water !== null && centre.water > centre.y - 0.1 ? centre.water + 0.5 : centre.y, yaw, facing, radius: 34, houses, tower: land === 'AURA' });
    }
  }
  return hamletList = out;
}

/** The hamlets within `reach` of a point, the lone steadings too. */
export function hamletsNear(x: number, z: number, reach: number): Hamlet[] {
  return [...hamlets(), ...steadings()].filter(h => Math.hypot(h.x - x, h.z - z) < reach + h.radius + 20);
}

/** Steading names: the land's things, then the kind of farm. */
const STEADING_KINDS: Record<Exclude<CountryLand, 'WILD'>, readonly string[]> = {
  AQUES: ['Farm', 'Croft', 'Holding', 'Garth'],
  TERRA: ['Farm', 'Steading', 'Croft', 'Yard'],
  AURA: ['Farm', 'Shieling', 'Fold', 'Croft'],
  IGNIS: ['Farm', 'Croft', 'Steading'],
};
const STEADING_CELL = 1300;
let steadingList: Hamlet[] | null = null;

/**
 * Lone steadings in the country between the roads, so the open land away from them is farmed and lived in, not empty:
 * one at most in each square of STEADING_CELL metres, well off the roads and clear of the hamlets, fields, landings,
 * wayside stops, ruins and the road's foes, on ground flat enough to farm. Worked out once.
 */
export function steadings(): readonly Hamlet[] {
  if (steadingList) return steadingList;
  const out: Hamlet[] = [];
  const towns = hamlets(), foes = wildEncounters();
  const named: Record<string, number> = {};
  const N = Math.ceil(36000 / STEADING_CELL);
  for (let i = -N; i <= N; i++) for (let j = -N; j <= N; j++) {
    const r = rng(Math.floor(hash(i, j, 517) * 4294967296));
    // Not every square is farmed; the rest stay wood and hill.
    if (r() < 0.25) continue;
    const hx = (i + 0.2 + r() * 0.6) * STEADING_CELL, hz = (j + 0.2 + r() * 0.6) * STEADING_CELL;
    if (Math.hypot(hx, hz) < CHROMARA_CITY.moat + 900 || zoneOwned(hx, hz) || walkSceneAt(hx, hz) !== 'wilds') continue;
    const land = countryLand(worldLand(hx, hz).nation);
    if (!land || land === 'WILD') continue;
    if (!offRoad(hx, hz, 70)) continue;
    if (towns.some(t => Math.hypot(t.x - hx, t.z - hz) < 400) || out.some(t => Math.hypot(t.x - hx, t.z - hz) < 700)) continue;
    if (foes.some(f => Math.hypot(f.x - hx, f.z - hz) < 240)) continue;
    if (fieldAt(hx, hz, 60) || onWayside(hx, hz, 80) || onRuin(hx, hz, 90) || onLanding(hx, hz, 90)) continue;
    const centre = worldGround(hx, hz);
    if (centre.kind === 'sea' || centre.nation === null) continue;
    const wetCentre = centre.water !== null && centre.water > centre.y - 0.1;
    if (wetCentre && land !== 'AQUES') continue;
    if (land === 'AURA' && centre.y > AURA_TREELINE) continue;
    let steep = false;
    for (const [u, v] of [[24, 0], [-24, 0], [0, 24], [0, -24]] as const) if (Math.abs(worldGround(hx + u, hz + v).y - centre.y) > 4) steep = true;
    if (steep) continue;
    // The houses face into the yard from one side of it; the other side is open to the farm's own track.
    const facing = r() * Math.PI * 2;
    const houses: HamletHouse[] = [];
    const count = 1 + Math.floor(r() * 3);
    for (let k = 0; k < count * 4 && houses.length < count; k++) {
      const ang = facing + Math.PI + (r() - 0.5) * 2.2;
      const dist = 12 + r() * 6;
      const x = hx + Math.sin(ang) * dist, z = hz + Math.cos(ang) * dist;
      const w = 6 + Math.round(r() * 2), d = 5 + Math.round(r() * 2);
      const hyaw = Math.atan2(hx - x, hz - z);
      // Wide enough apart for the delta's deep eaves.
      if (houses.some(h => Math.hypot(h.x - x, h.z - z) < Math.max(h.w, h.d, w, d) + 6.5)) continue;
      const foot = footing(x, z, hyaw, w + 1, d + 1);
      if (!foot || foot.high - foot.low > 3) continue;
      if (foot.wet && land !== 'AQUES') continue;
      const stilts = land === 'AQUES' && foot.wet;
      const y = stilts ? Math.max(foot.high, foot.water) + 1.6 : foot.high;
      houses.push({ x, z, y, yaw: hyaw, w, d, floors: r() < 0.15 ? 2 : 1, stilts, seed: Math.floor(r() * 1e9) });
    }
    if (!houses.length) continue;
    const n = named[land] = (named[land] ?? -1) + 1;
    const kinds = STEADING_KINDS[land];
    out.push({
      id: `steading:${i}:${j}`, name: `${hamletName(land, n + 40)} ${kinds[n % kinds.length]}`,
      land, x: hx, z: hz, y: wetCentre ? centre.water! + 0.5 : centre.y, yaw: facing, facing, radius: 24, houses, tower: false, lone: true,
    });
  }
  return steadingList = out;
}

/** The waystones in a square. */
export function waystonesIn(x0: number, z0: number, x1: number, z1: number): Waystone[] {
  return waystones().filter(w => w.x >= x0 && w.x < x1 && w.z >= z0 && w.z < z1);
}

// --- Seen from afar --------------------------------------------------------------------------------------------------

/** A stand of trees as seen from far off: one card standing for the trees round one square, sized by how thick they grow. */
export interface CountryStand { kind: CountryPlantKind; x: number; y: number; z: number; scale: number }

export const COUNTRY_FAR_CELL = 512;
const FAR_STEP = 32;

/** The country's woods in one far cell, as stands: thick where its groves are, none in clearings, water or the city. */
export function countryStands(mx: number, mz: number): CountryStand[] {
  const out: CountryStand[] = [];
  const x0 = mx * COUNTRY_FAR_CELL, z0 = mz * COUNTRY_FAR_CELL;
  const cx = x0 + COUNTRY_FAR_CELL / 2, cz = z0 + COUNTRY_FAR_CELL / 2;
  if (Math.hypot(cx, cz) < CHROMARA_CITY.moat - COUNTRY_FAR_CELL) return out;
  const n = COUNTRY_FAR_CELL / FAR_STEP;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const r = rng(Math.floor(hash(mx * n + a, mz * n + b, 131) * 4294967296));
    const x = x0 + (a + 0.2 + r() * 0.6) * FAR_STEP, z = z0 + (b + 0.2 + r() * 0.6) * FAR_STEP;
    if (Math.hypot(x, z) < CHROMARA_CITY.moat + 40 || zoneOwned(x, z) || fieldAt(x, z, 6) || onWayside(x, z, 8) || onRuin(x, z, 10)) continue;
    const land = countryLand(worldLand(x, z).nation);
    if (!land) continue;
    const grove = worldFbm(x, z, 220, GROVE_SEED[land]);
    const grow = GROWTH[land];
    // The trees an 8 m square would bear, over the 16 squares this stand stands for.
    const thick = grow.tree * (grove > 0.55 ? 3.2 : grove > 0.42 ? 1 : 0.15) * 16;
    if (r() > Math.min(1, thick)) continue;
    const g = worldGround(x, z);
    if (g.kind === 'city' || g.kind === 'wall' || g.kind === 'moat' || g.kind === 'canal' || g.kind === 'sea') continue;
    if (g.water !== null && g.water > g.y - 0.1) continue;
    if (land === 'AURA' && g.y > AURA_SNOW) continue;
    let pick = r(), kind: CountryPlantKind = grow.trees[0]![0];
    for (const [k, share] of grow.trees) { if (pick < share) { kind = k; break; } pick -= share; }
    out.push({ kind, x, y: g.y, z, scale: (0.8 + r() * 0.5) * (thick > 2 ? 1.35 : 1) });
  }
  return out;
}
