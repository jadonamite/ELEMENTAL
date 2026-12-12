import { baseGround } from '../ignis/base-ground.js';
import { waterHeight } from '../ignis/ground.js';
import { LAND_COUNT, landAt, landColour } from '../ignis/land.js';
import { fbm, landHeight, landMask, type NationLand } from '../home/nation-lands.js';
import { NATION_LANDS } from '../home/nation-world.js';
import type { HomeZone } from '../home/hometowns.js';
import {
  CHROMARA_CITY, IGNIS_OFFSET, lineDistance, polygonDistance, worldFbm, worldLand, worldNoise, WORLD, ZONE_ORIGINS,
  type Pt,
} from './world.js';
import { LAND_POLYGON } from '../ignis/land-form.js';

/**
 * The world painted as a map, from the same ground every zone is built from: IGNIS's own heights, water and land
 * colours; each home land's height grid and its colours (the palettes of client/src/world/nation-land-view.ts)
 * inside its walkable land, and the same palettes on the nation's wider country round it; the capital's wards,
 * canals and avenues; the sea, shallow by the coasts and deep between. Lit from the north-west like the nation map.
 *
 * Plain arithmetic, so a script can render it to a picture and a test can sample it.
 */

type RGB = [number, number, number];
const rgb = (hex: number): RGB => [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255];
const mix3 = (a: RGB, b: RGB, t: number): RGB => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (v: number): number => Math.max(0, Math.min(1, v));
const smooth = (a: number, b: number, x: number): number => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };

/** The home lands' ground colours (client/src/world/nation-land-view.ts PALETTES), so the map matches the ground. */
const PALETTES: Record<NationLand['nation'], { low: number; open: number; open2: number; high: number; worn: number; bed: number; road: number }> = {
  AQUES: { low: 0x5d5a46, open: 0x6b7f4a, open2: 0x87945c, high: 0x7c8a5a, worn: 0x8a7c62, bed: 0x3f4438, road: 0x9a8a6a },
  TERRA: { low: 0xa27448, open: 0xb88454, open2: 0xc89a62, high: 0x8e5a36, worn: 0xb09272, bed: 0x7a5a3e, road: 0xc4a47c },
  AURA: { low: 0x8e9478, open: 0xa4ac88, open2: 0xbab89c, high: 0xd6d2c6, worn: 0xc2b8a4, bed: 0x7c7e6c, road: 0xd0c6b0 },
};

const SEA_DEEP = rgb(0x123a5c), SEA_MID = rgb(0x1d6380), SEA_SHALLOW = rgb(0x2f8f98), SEA_SHORE = rgb(0x6cb8ae);
const INLAND_WATER = rgb(0x2e6f86), CANAL = rgb(0x2c7a8c);
const SNOW = rgb(0xeef0f2);

/** Where a home land's walkable ground (and the view round it) lies, and the height its town stands at. */
const HOME_BASE: Record<HomeZone, number> = { varda: 0, halda: 220, naust: 110 };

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

const HOME: ReadonlyArray<{ zone: HomeZone; land: NationLand }> = (Object.keys(NATION_LANDS) as HomeZone[]).map(zone => ({ zone, land: NATION_LANDS[zone] }));

/** One sample of the map: unshaded colour, height for the shading, and what water lies there. */
export interface MapSample { rgb: RGB; height: number; water: 0 | 1 | 2; /** Shading strength: the city is lit flatter. */ relief: number }

const IGNIS_WEIGHTS = new Float32Array(LAND_COUNT), IGNIS_RGBA = new Uint8Array(4);

function ignisSample(lx: number, lz: number, slope: number): MapSample {
  const h = baseGround(lx, lz).height;
  const surface = waterHeight(lx, lz);
  if (surface !== null && surface > h - 0.01) return { rgb: surface < 1 ? SEA_SHALLOW : INLAND_WATER, height: surface, water: surface < 1 ? 2 : 1, relief: 0 };
  const glow = landAt(lx, lz, h, slope, IGNIS_WEIGHTS);
  landColour(IGNIS_WEIGHTS, glow, lx, lz, h, IGNIS_RGBA, 0);
  const g = IGNIS_RGBA[3]! / 255;
  const c: RGB = [IGNIS_RGBA[0]!, IGNIS_RGBA[1]!, IGNIS_RGBA[2]!];
  return { rgb: mix3(c, [255, 110, 30], g), height: h, water: 0, relief: 1 };
}

/** A home land's own ground and colour at its own metres (the formula of nation-land-view.ts landColours). */
function homeSample(land: NationLand, base: number, x: number, z: number): MapSample {
  const p = PALETTES[land.nation];
  const y = landHeight(land, x, z);
  if (land.water !== null && y < land.water) return { rgb: INLAND_WATER, height: base + land.water, water: 1, relief: 0 };
  const top = land.relief === 'delta' ? 4 : land.relief === 'canyon' ? 60 : 90;
  const n = fbm(x, z, 90, land.seed + 7, 3), m = fbm(x, z, 23, land.seed + 13, 2);
  let c = mix3(rgb(p.open), rgb(p.open2), clamp01(n * 1.6 - 0.3));
  c = mix3(c, rgb(p.high), clamp01((y - top * 0.35) / (top * 0.6)));
  c = mix3(c, rgb(p.low), clamp01(((land.water ?? -Infinity) + 1.2 - y) / 1.4) * 0.85);
  c = mix3(c, rgb(p.bed), landMask(land, 'cut', x, z) * 0.8);
  c = mix3(c, rgb(p.worn), landMask(land, 'pad', x, z) * 0.7);
  c = mix3(c, rgb(p.road), landMask(land, 'road', x, z) * 0.55);
  const grain = 0.9 + m * 0.2;
  return { rgb: [c[0] * grain, c[1] * grain, c[2] * grain], height: base + y, water: 0, relief: 1 };
}

/** The wider country of a home nation, beyond its walkable land: the same palette over the nation's own relief. */
function countrySample(nation: NationLand['nation'], x: number, z: number, inland: number): MapSample {
  const p = PALETTES[nation];
  const shore = smooth(0, 1400, inland);
  let h: number;
  let wet = 0, bed = 0;
  if (nation === 'AQUES') {
    // Low delta country: water meadows, meres in the north, the rivers' upper courses.
    h = 2 + 7 * worldFbm(x, z, 2200, 101) + 2 * worldFbm(x, z, 300, 103) + 14 * smooth(20000, 13500, z);
    const mere = worldFbm(x, z, 1100, 107);
    if (mere > 0.71 && z < 21000) return { rgb: INLAND_WATER, height: h, water: 1, relief: 0 };
    // The rivers wind: their course is read through a little noise.
    const mx = x + (worldFbm(x, z, 1400, 109) - 0.5) * 900, mz = z + (worldFbm(x, z, 1400, 113) - 0.5) * 500;
    for (const r of WORLD_RIVERS) {
      const k = smooth(15400, 16400, z) * (1 - smooth(22600, 24300, z));
      const d = lineDistance(r.points, mx, mz) * k + lineDistance(r.points, x, z) * (1 - k);
      if (d < r.width / 2) return { rgb: INLAND_WATER, height: h, water: 1, relief: 0 };
      wet = Math.max(wet, 1 - smooth(r.width / 2, r.width * 3, d));
    }
    wet = Math.max(wet, smooth(0.62, 0.71, mere));
    h *= shore;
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
  const top = nation === 'AQUES' ? 22 : nation === 'TERRA' ? 420 : 1800;
  const n = worldFbm(x, z, 700, 401), m = worldFbm(x, z, 140, 403);
  let c = mix3(rgb(p.open), rgb(p.open2), clamp01(n * 1.6 - 0.3));
  c = mix3(c, rgb(p.high), clamp01((h - top * 0.35) / (top * 0.6)));
  c = mix3(c, rgb(p.low), wet * 0.8 + (1 - smooth(0, 500, inland)) * 0.5);
  c = mix3(c, rgb(p.bed), bed * 0.8);
  if (nation === 'AURA') c = mix3(c, SNOW, smooth(1250, 1600, h + (m - 0.5) * 160));
  const grain = 0.9 + m * 0.2;
  return { rgb: [c[0] * grain, c[1] * grain, c[2] * grain], height: h, water: 0, relief: 1 };
}

/** IGNIS's border highlands where its own ground is not drawn: grey ash and dark rock. */
function highlandSample(x: number, z: number, inland: number): MapSample {
  const h = (120 + 420 * worldFbm(x, z, 1600, 801)) * smooth(0, 900, inland);
  let c = mix3(rgb(0x8c8a86), rgb(0x6e6b68), worldFbm(x, z, 400, 803));
  c = mix3(c, rgb(0xa8a49c), 1 - smooth(0, 200, inland));
  return { rgb: c, height: h, water: 0, relief: 1 };
}

/** The wild isles: rock and scrub, wind-bitten. */
function isleSample(x: number, z: number, inland: number): MapSample {
  const h = (40 + 180 * worldFbm(x, z, 900, 501)) * smooth(0, 700, inland);
  const n = worldFbm(x, z, 300, 503);
  let c = mix3(rgb(0x6f7458), rgb(0x8a8366), n);
  c = mix3(c, rgb(0x5f5a52), smooth(90, 200, h));
  c = mix3(c, rgb(0xb4a58a), 1 - smooth(0, 160, inland));
  return { rgb: c, height: h, water: 0, relief: 1 };
}

// --- The capital ----------------------------------------------------------------------------------------------------

const ROOFS: RGB[] = [rgb(0xa8573f), rgb(0xb86a48), rgb(0x8f4a3a), rgb(0x7d7a78), rgb(0x9a8f84), rgb(0xc2a27a), rgb(0x6f6a6a), rgb(0xd4c3a8)];
const WARD_ROOFS: RGB[][] = [
  [rgb(0xd8cdb8), rgb(0xb9a98e)], [rgb(0xb4634a), rgb(0x9a5040)], [rgb(0xc08a5a), rgb(0xa2735a)], [rgb(0x8a8078), rgb(0x9c8a6c)],
];
const STREET = rgb(0x8f877c), AVENUE = rgb(0xd8ccb4), PARK = rgb(0x5d7a43), WALL = rgb(0x4a4642), PLAZA = rgb(0xe2d8c4);

const hash = (a: number, b: number): number => {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
};

function citySample(x: number, z: number): MapSample {
  const r = Math.hypot(x, z), a = Math.atan2(z, x);
  const { radius, moat, canals, avenues } = CHROMARA_CITY;
  if (r > radius && r < moat) return { rgb: CANAL, height: 2, water: 1, relief: 0 };
  for (const c of canals) if (r > c.r0 && r < c.r1) return { rgb: CANAL, height: 2, water: 1, relief: 0 };
  // The city wall, a dark ring inside the moat.
  if (r > radius - 90) return { rgb: WALL, height: 30, water: 0, relief: 0.3 };
  // The Edict Quarter's walls and its plaza.
  const q = CHROMARA_CITY.quarter;
  if (x > q.x0 - 6 && x < q.x1 + 6 && z > q.z0 - 6 && z < q.z1 + 6) {
    const edge = Math.min(x - q.x0, q.x1 - x, z - q.z0, q.z1 - z);
    return { rgb: edge < 6 ? WALL : r < 30 ? PLAZA : mix3(PLAZA, ROOFS[0]!, 0.35), height: 20, water: 0, relief: 0.2 };
  }
  // Avenues: the grand four wide, the diagonals narrower; ring roads inside each canal.
  for (let i = 0; i < avenues.length; i++) {
    const da = Math.abs(Math.atan2(Math.sin(a - avenues[i]!), Math.cos(a - avenues[i]!)));
    const across = r * Math.sin(Math.min(da, Math.PI / 2));
    if (da < Math.PI / 2 && across < (i < 4 ? 34 : 20) && (i < 4 || r > canals[0].r1)) return { rgb: AVENUE, height: 20, water: 0, relief: 0.2 };
  }
  for (const ringR of [...canals.map(c => c.r1 + 70), radius - 100]) if (Math.abs(r - ringR) < 16) return { rgb: AVENUE, height: 20, water: 0, relief: 0.2 };
  // Wards in blocks: rings of streets every 230 m, radial streets every ~260 m of arc.
  const band = Math.floor(r / 230), inBand = r - band * 230;
  const count = Math.max(6, Math.round((2 * Math.PI * (band + 0.5) * 230) / 260));
  const sector = ((a + Math.PI) / (2 * Math.PI)) * count, cell = Math.floor(sector), inSector = (sector - cell) * ((2 * Math.PI * r) / count);
  if (inBand < 14 || inSector < 12) return { rgb: STREET, height: 20, water: 0, relief: 0.2 };
  const roll = hash(band, cell);
  // Parks: the Edict Ward's gardens, and greens scattered through the rest.
  const garden = r < canals[0].r0 ? 0.25 : 0.08;
  if (roll < garden || worldFbm(x, z, 1800, 601) > 0.72) return { rgb: mix3(PARK, rgb(0x7a9456), worldNoise(x, z, 60, 603)), height: 21, water: 0, relief: 0.4 };
  // Each ward has its own run of roofs: pale stone at the heart, terracotta in the guild ring, mixed market roofs,
  // slate and thatch in the outer wards.
  const ward = r < canals[0].r0 ? 0 : r < canals[1].r0 ? 1 : r < canals[2].r0 ? 2 : 3;
  const tone = WARD_ROOFS[ward]!;
  const roof = mix3(tone[0]!, tone[1]!, hash(cell, band + 77));
  // Courtyards: a lighter heart in each block.
  const court = inBand > 70 && inBand < 160 && inSector > 70 && inSector < (2 * Math.PI * r) / count - 70 && roll > 0.55;
  const shade = 0.93 + worldNoise(x, z, 35, 605) * 0.14;
  const c = court ? mix3(roof, PLAZA, 0.55) : roof;
  return { rgb: [c[0] * shade, c[1] * shade, c[2] * shade], height: 22 + roll * 6, water: 0, relief: 0.3 };
}

// --- The whole --------------------------------------------------------------------------------------------------

/** Distance outside a rectangle, 0 inside. */
const outsideRect = (b: { x0: number; x1: number; z0: number; z1: number }, x: number, z: number): number =>
  Math.hypot(Math.max(b.x0 - x, 0, x - b.x1), Math.max(b.z0 - z, 0, z - b.z1));

/** The map at one world point, before shading. `slope` is IGNIS's ground slope there (its land types read it). */
export function mapSample(x: number, z: number, slope = 0): MapSample {
  if (Math.hypot(x, z) < CHROMARA_CITY.moat) return citySample(x, z);
  const land = worldLand(x, z);
  const lx = x - IGNIS_OFFSET.x, lz = z - IGNIS_OFFSET.z;
  // IGNIS, its highlands and its shore: the nation's own ground.
  if (land.nation === 'IGNIS') {
    const s = ignisSample(lx, lz, slope);
    if (s.water !== 2) return s;
    // Past IGNIS's own drawn ground the world's coast decides: ash highlands down to the shore.
    return polygonDistance(LAND_POLYGON, lx, lz) >= 0 ? { ...s, rgb: seaColour(land.inland), water: 2 } : highlandSample(x, z, land.inland);
  }
  if (land.nation === null) return { rgb: seaColour(land.inland), height: 0, water: 2, relief: 0 };
  if (land.nation === 'WILD') return isleSample(x, z, land.inland);
  if (land.nation === 'CHROMARA') return citySample(x, z);
  const country = countrySample(land.nation, x, z, land.inland);
  for (const { zone, land: home } of HOME) {
    if (home.nation !== land.nation) continue;
    const o = ZONE_ORIGINS[zone], hx = x - o.x, hz = z - o.z;
    const out = outsideRect(home.bounds, hx, hz);
    if (out >= home.view) continue;
    const own = homeSample(home, HOME_BASE[zone], hx, hz);
    const w = 1 - smooth(home.view * 0.35, home.view, out);
    if (w > 0.5 && own.water) return own;
    return {
      rgb: mix3(country.rgb, own.rgb, w), height: country.height + (own.height - country.height) * w,
      water: w > 0.5 ? own.water : country.water, relief: 1,
    };
  }
  return country;
}

/** The sea's colour by how far it lies from the coast: pale at the shore, deep blue in the open sea. */
export function seaColour(inland: number): RGB {
  const d = -inland;
  if (d < 60) return mix3(SEA_SHORE, SEA_SHALLOW, smooth(0, 60, d));
  if (d < 1400) return mix3(SEA_SHALLOW, SEA_MID, smooth(60, 1400, d));
  return mix3(SEA_MID, SEA_DEEP, smooth(1400, 6000, d));
}

/**
 * The whole world as an RGBA picture, `size` pixels a side, shaded from the north-west. `progress` hears each row.
 */
export function paintWorld(size: number, progress?: (row: number) => void, area: { x0: number; z0: number; x1: number } = WORLD): Uint8Array {
  const step = (area.x1 - area.x0) / size;
  const heights = new Float32Array(size * size), colours = new Float32Array(size * size * 3);
  const water = new Uint8Array(size * size), relief = new Float32Array(size * size);
  for (let j = 0; j < size; j++) {
    const z = area.z0 + (j + 0.5) * step;
    for (let i = 0; i < size; i++) {
      const x = area.x0 + (i + 0.5) * step;
      // IGNIS's land types read the slope: take it from its own ground a step either side.
      let slope = 0;
      const lx = x - IGNIS_OFFSET.x, lz = z - IGNIS_OFFSET.z;
      if (lx > -4000 && lx < 20000 && lz > -4000 && lz < 22000) {
        const d = Math.min(step, 32);
        slope = Math.hypot(baseGround(lx + d, lz).height - baseGround(lx - d, lz).height, baseGround(lx, lz + d).height - baseGround(lx, lz - d).height) / (4 * d);
      }
      const s = mapSample(x, z, slope), k = j * size + i;
      heights[k] = s.height; water[k] = s.water; relief[k] = s.relief;
      colours[k * 3] = s.rgb[0]; colours[k * 3 + 1] = s.rgb[1]; colours[k * 3 + 2] = s.rgb[2];
    }
    progress?.(j);
  }
  const out = new Uint8Array(size * size * 4);
  const h = (i: number, j: number): number => heights[Math.min(size - 1, Math.max(0, j)) * size + Math.min(size - 1, Math.max(0, i))]!;
  const lift = 2.2;
  for (let j = 0; j < size; j++) for (let i = 0; i < size; i++) {
    const k = j * size + i, o = k * 4;
    let shade = 1;
    if (!water[k]) {
      const sx = ((h(i + 1, j) - h(i - 1, j)) / (2 * step)) * lift, sz = ((h(i, j + 1) - h(i, j - 1)) / (2 * step)) * lift;
      shade = 1 + Math.max(-0.4, Math.min(0.3, -(sx + sz) * 1.1)) * relief[k]!;
    } else {
      // A lighter line where water meets land, and a little swell on the open sea.
      const shore = (i > 0 && !water[k - 1]) || (i < size - 1 && !water[k + 1]) || (j > 0 && !water[k - size]) || (j < size - 1 && !water[k + size]);
      if (shore) shade = 1.18;
      else if (water[k] === 2) shade = 0.96 + worldNoise(i * step, j * step, 900, 707) * 0.08;
    }
    out[o] = Math.min(255, colours[k * 3]! * shade);
    out[o + 1] = Math.min(255, colours[k * 3 + 1]! * shade);
    out[o + 2] = Math.min(255, colours[k * 3 + 2]! * shade);
    out[o + 3] = 255;
  }
  return out;
}

/** World metres to a pixel of a picture `size` across. */
export const worldPixel = (x: number, z: number, size: number): { px: number; pz: number } => ({
  px: ((x - WORLD.x0) / (WORLD.x1 - WORLD.x0)) * size,
  pz: ((z - WORLD.z0) / (WORLD.z1 - WORLD.z0)) * size,
});
