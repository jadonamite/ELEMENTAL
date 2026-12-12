import { LEGACY_SINDR_ORIGIN } from '../ignis/coordinates.js';
import { LAND_POLYGON } from '../ignis/land-form.js';
import { CHROMARA_BOUNDS } from '../chromara/chromara.js';
import type { HomeZone } from '../home/hometowns.js';

/**
 * The one world of ELEMENTS, in world metres: x east, z south, the Edict stone in Chromara's plaza at (0, 0).
 *
 * docs/LORE.md: Chromara is the big city at the centre and takes about 40% of the world; each of the four nations
 * about 15%; wild lands lie between the nations, the Lord's army holds a border fort in each, and deserters keep the
 * far roads. So the world is a great round city ringed by canals inside a moat, the four nations around it on their
 * own landmasses (IGNIS east, TERRA west, AURA north, AQUES south), and the wild isles in the four straits between
 * them, all in one sea.
 *
 * Every zone the game loads keeps its own metres; this file says where each one lies in the world. No zone is
 * turned: each zone's +x is world east and its +z world south, so a nation's own map and the world map agree.
 *
 * - IGNIS (16 by 18 km, the nation around Sindr) lies east of the city. Its land border with the highlands is its
 *   west side, where the East Border Fort stands over the road to Chromara's East Bridge (the capital's east
 *   march: the fort keeps the capital's eastern border); its east and south-east coasts are the open sea.
 * - TERRA's walkable land, the Ochre Reaches round Halda, lies west of the city with the Lord's Bastion at the
 *   march facing the West Bridge; the rest of TERRA's canyons run on west to the Salt Coast.
 * - AURA's Pale Heights lie north: Naust on the southern cliff edge of the plateau, looking down over the North
 *   March to the city, the Lord's Spire guarding the Cliff Road up from the North Bridge.
 * - AQUES's Azure Delta lies south: the Azure and the Tilt run from the northern meres down past Varda to the sea at
 *   Saltmere; the Delta Road runs up the Tilt from Mereside Infirmary to the South Bridge.
 */

export type WorldNation = 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'CHROMARA';
export type Pt = readonly [number, number];

/** The world drawn on the map, metres. Sea beyond every coast. */
export const WORLD = { x0: -34000, x1: 34000, z0: -34000, z1: 34000 } as const;

// --- Chromara -----------------------------------------------------------------------------------------------------

/**
 * The capital: a round city of wards between ring canals, inside a moat. The walled Edict Quarter at its heart is
 * the part built so far (the city zone); the rings are drawn on the map. The four grand avenues run out from the
 * quarter's gates to the four bridges over the moat; four lesser avenues run on the diagonals.
 */
export const CHROMARA_CITY = {
  /** The city's outer wall, and the far bank of the moat. */
  radius: 12500,
  moat: 13200,
  /** Ring canals, inner and outer edge, and the ward each one closes. */
  canals: [
    { r0: 1150, r1: 1330, ward: 'The Edict Ward' },
    { r0: 4100, r1: 4360, ward: 'The Guild Ring' },
    { r0: 7900, r1: 8240, ward: 'The Market Ring' },
  ],
  outerWard: 'The Outer Wards',
  /** Avenue bearings, radians from east toward south (0 east, PI/2 south). The first four are the grand avenues. */
  avenues: [0, Math.PI / 2, Math.PI, -Math.PI / 2, Math.PI / 4, (3 * Math.PI) / 4, (-3 * Math.PI) / 4, -Math.PI / 4],
  /** The Edict Quarter: the walled city zone, in world metres (its own metres are world metres, offset 0). */
  quarter: CHROMARA_BOUNDS,
} as const;

/** Which ward of the city a point lies in, or null outside the wall. */
export function chromaraWard(x: number, z: number): string | null {
  const r = Math.hypot(x, z);
  if (r > CHROMARA_CITY.radius) return null;
  for (const c of CHROMARA_CITY.canals) if (r < c.r1) return c.ward;
  return CHROMARA_CITY.outerWard;
}

/** True over the water of a ring canal or the moat. */
export function chromaraWater(x: number, z: number): boolean {
  const r = Math.hypot(x, z);
  if (r > CHROMARA_CITY.radius && r < CHROMARA_CITY.moat) return true;
  return CHROMARA_CITY.canals.some(c => r > c.r0 && r < c.r1);
}

// --- Zones --------------------------------------------------------------------------------------------------------

/** IGNIS nation-global metres to world metres: the nation's west border stands 3 km past the moat. */
export const IGNIS_OFFSET = { x: 14200, z: -9000 } as const;

export type WorldZone = 'sindr' | 'ashfield' | 'chromara' | 'hollow' | HomeZone;

/**
 * Where each zone's own metres sit in the world: world = own + origin. Sindr's scene is IGNIS's legacy Sindr frame;
 * the Ashfield lies just out of Sindr's East Gate on the north side of the port road; the Hollow is the pit under
 * Chromara's south road gate.
 */
export const ZONE_ORIGINS: Readonly<Record<WorldZone, { x: number; z: number }>> = {
  sindr: { x: LEGACY_SINDR_ORIGIN.x + IGNIS_OFFSET.x, z: LEGACY_SINDR_ORIGIN.z + IGNIS_OFFSET.z },
  ashfield: { x: 7500 + IGNIS_OFFSET.x, z: 8820 + IGNIS_OFFSET.z },
  chromara: { x: 0, z: 0 },
  hollow: { x: 0, z: 220 },
  halda: { x: -18000, z: 150 },
  naust: { x: 0, z: -16700 },
  varda: { x: 0, z: 26000 },
};

export const isWorldZone = (zone: string): zone is WorldZone => Object.hasOwn(ZONE_ORIGINS, zone);

/** A point in a zone's own metres, in world metres. */
export function zoneToWorld(zone: WorldZone, x: number, z: number): { x: number; z: number } {
  const o = ZONE_ORIGINS[zone];
  return { x: x + o.x, z: z + o.z };
}

/** A point in IGNIS nation-global metres, in world metres. */
export const ignisToWorld = (x: number, z: number): { x: number; z: number } => ({ x: x + IGNIS_OFFSET.x, z: z + IGNIS_OFFSET.z });
/** A world point in IGNIS nation-global metres. */
export const worldToIgnis = (x: number, z: number): { x: number; z: number } => ({ x: x - IGNIS_OFFSET.x, z: z - IGNIS_OFFSET.z });

/** Which nation each zone belongs to. */
export const ZONE_NATION: Readonly<Record<WorldZone, WorldNation>> = {
  sindr: 'IGNIS', ashfield: 'IGNIS', chromara: 'CHROMARA', hollow: 'CHROMARA', varda: 'AQUES', halda: 'TERRA', naust: 'AURA',
};

// --- Land ---------------------------------------------------------------------------------------------------------

/**
 * The landmasses of AQUES, TERRA and AURA, world metres, coast to coast (each about as large as IGNIS). Where one
 * reaches in toward the city, the moat cuts it: the land on the city side of the moat is the city's.
 */
export const NATION_COASTS: Readonly<Record<'AQUES' | 'TERRA' | 'AURA', readonly Pt[]>> = {
  AURA: [
    [-7400, -15000], [-3600, -14700], [-1200, -15600], [2400, -15100], [5200, -14700], [7400, -15300], [9800, -16200], [10600, -19000], [9200, -24800], [5600, -29300], [-400, -30800],
    [-6400, -29600], [-10200, -25400], [-11000, -19400], [-10000, -16400],
  ],
  TERRA: [
    [-15000, -7400], [-14700, -3800], [-15500, -1400], [-15100, 2600], [-14700, 5000], [-15300, 7400], [-16200, 10400], [-18200, 11600], [-23400, 10800], [-27600, 8000], [-29800, 2800],
    [-29200, -3600], [-26600, -8800], [-22000, -11400], [-17000, -11600], [-15800, -10400],
  ],
  AQUES: [
    [-7400, 15000], [-4400, 14700], [-1600, 15500], [1800, 14900], [4800, 14700], [7400, 15200], [9000, 16400], [7400, 19400], [5600, 23200], [4400, 26300], [2600, 27500],
    [-200, 27300], [-2800, 27600], [-5600, 26800], [-8600, 24600], [-10400, 20400], [-10200, 16600],
  ],
};

/** IGNIS's coast and border in world metres: the nation's own polygon, moved. */
export const IGNIS_COAST: readonly Pt[] = LAND_POLYGON.map(([x, z]) => [x + IGNIS_OFFSET.x, z + IGNIS_OFFSET.z] as const);
/** IGNIS's own land runs this far past its land border as highlands (land-form.ts BEYOND). */
export const IGNIS_HIGHLANDS = 3000;

/** The wild isles in the four straits between the nations, each a ring of points (world metres). */
export interface WildIsle { id: string; name: string; strait: 'NE' | 'SE' | 'SW' | 'NW'; x: number; z: number; rx: number; rz: number; turn: number; seed: number }

export const WILD_ISLES: readonly WildIsle[] = [
  { id: 'cinder_skerry', name: 'Cinder Skerry', strait: 'NE', x: 14600, z: -15600, rx: 2300, rz: 1500, turn: -0.6, seed: 11 },
  { id: 'gullstone', name: 'Gullstone', strait: 'NE', x: 13200, z: -19400, rx: 1500, rz: 1100, turn: 0.3, seed: 12 },
  { id: 'ash_holm', name: 'Ash Holm', strait: 'NE', x: 18600, z: -15400, rx: 1300, rz: 900, turn: 0.9, seed: 13 },
  { id: 'steam_isle', name: 'The Steam Isle', strait: 'SE', x: 15200, z: 15600, rx: 2400, rz: 1600, turn: 0.7, seed: 21 },
  { id: 'kelp_holm', name: 'Kelp Holm', strait: 'SE', x: 10600, z: 19800, rx: 1500, rz: 1000, turn: -0.4, seed: 22 },
  { id: 'salt_skerry', name: 'Salt Skerry', strait: 'SE', x: 19400, z: 13200, rx: 1100, rz: 800, turn: 0.2, seed: 23 },
  { id: 'silt_isle', name: 'The Silt Isle', strait: 'SW', x: -14400, z: 15600, rx: 2300, rz: 1500, turn: -0.7, seed: 31 },
  { id: 'reed_holm', name: 'Reed Holm', strait: 'SW', x: -11400, z: 19400, rx: 1400, rz: 1000, turn: 0.5, seed: 32 },
  { id: 'gale_isle', name: 'The Gale Isle', strait: 'NW', x: -14600, z: -15400, rx: 2300, rz: 1500, turn: 0.7, seed: 41 },
  { id: 'kite_skerry', name: 'Kite Skerry', strait: 'NW', x: -11600, z: -19400, rx: 1400, rz: 1000, turn: -0.3, seed: 42 },
];

// --- Geometry -----------------------------------------------------------------------------------------------------

/** Signed distance to a closed polygon: positive inside, negative outside. */
export function polygonDistance(poly: readonly Pt[], x: number, z: number): number {
  let inside = false, d2 = Infinity;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [ax, az] = poly[j]!, [bx, bz] = poly[i]!;
    if ((az > z) !== (bz > z) && x < ((bx - ax) * (z - az)) / (bz - az) + ax) inside = !inside;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    d2 = Math.min(d2, (x - ax - dx * t) ** 2 + (z - az - dz * t) ** 2);
  }
  return Math.sqrt(d2) * (inside ? 1 : -1);
}

/** Distance from (x, z) to a polyline. */
export function lineDistance(points: readonly Pt[], x: number, z: number): number {
  let best = Infinity;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1]!, [bx, bz] = points[i]!;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
  }
  return best;
}

export const lineLength = (points: readonly Pt[]): number => {
  let s = 0;
  for (let i = 1; i < points.length; i++) s += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  return s;
};

/** Hash-based smooth noise in 0..1, `scale` metres to a feature. */
export function worldNoise(x: number, z: number, scale: number, seed = 0): number {
  const fx = x / scale, fz = z / scale, ix = Math.floor(fx), iz = Math.floor(fz);
  const tx = fx - ix, tz = fz - iz, sx = tx * tx * (3 - 2 * tx), sz = tz * tz * (3 - 2 * tz);
  const h = (a: number, b: number): number => {
    let v = Math.imul(a, 374761393) ^ Math.imul(b, 668265263) ^ Math.imul(seed + 1, 2246822519);
    v = Math.imul(v ^ (v >>> 13), 1274126177);
    return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
  };
  const top = h(ix, iz) + (h(ix + 1, iz) - h(ix, iz)) * sx;
  const bottom = h(ix, iz + 1) + (h(ix + 1, iz + 1) - h(ix, iz + 1)) * sx;
  return top + (bottom - top) * sz;
}

export function worldFbm(x: number, z: number, scale: number, seed = 0, octaves = 4): number {
  let sum = 0, amp = 0.5, norm = 0, s = scale;
  for (let o = 0; o < octaves; o++) { sum += worldNoise(x, z, s, seed + o * 31) * amp; norm += amp; amp *= 0.5; s /= 2.03; }
  return sum / norm;
}

/** How far inside a wild isle's coast (x, z) lies, metres; negative in the sea. */
export function isleDistance(isle: WildIsle, x: number, z: number): number {
  const dx = x - isle.x, dz = z - isle.z, c = Math.cos(isle.turn), s = Math.sin(isle.turn);
  const u = (dx * c + dz * s) / isle.rx, v = (-dx * s + dz * c) / isle.rz;
  const a = Math.atan2(v, u);
  const wobble = 0.78 + 0.34 * worldNoise(Math.cos(a) * 3 + isle.seed * 7, Math.sin(a) * 3, 1, isle.seed);
  return (wobble - Math.hypot(u, v)) * Math.min(isle.rx, isle.rz);
}

/**
 * How far inside the coast (x, z) lies, metres (negative in the sea), and whose land it is. The city's moat and
 * ring canals are water. Coasts wander a little so no shore is a ruled line.
 */
export function worldLand(x: number, z: number): { inland: number; nation: WorldNation | 'WILD' | null } {
  const r = Math.hypot(x, z);
  if (r < CHROMARA_CITY.moat) {
    if (chromaraWater(x, z)) return { inland: -Math.min(Math.abs(r - CHROMARA_CITY.radius), Math.abs(r - CHROMARA_CITY.moat), 40), nation: null };
    return { inland: r <= CHROMARA_CITY.radius ? CHROMARA_CITY.radius - r : 0, nation: 'CHROMARA' };
  }
  const wander = (worldFbm(x, z, 2600, 5) - 0.5) * 1800 + (worldFbm(x, z, 700, 9) - 0.5) * 520;
  // IGNIS: its own coast, and the highlands it draws past its land border.
  const lx = x - IGNIS_OFFSET.x, lz = z - IGNIS_OFFSET.z;
  let best = -Infinity, nation: WorldNation | 'WILD' | null = null;
  const ignis = polygonDistance(LAND_POLYGON, lx, lz);
  const ignisLand = ignis >= 0 ? ignis : ignis + ignisHighlands(lx, lz) * (1 + Math.max(0, wander) / IGNIS_HIGHLANDS) + wander * 0.25;
  if (ignisLand > best) { best = ignisLand; nation = 'IGNIS'; }
  for (const [id, poly] of Object.entries(NATION_COASTS) as Array<[keyof typeof NATION_COASTS, readonly Pt[]]>) {
    const d = polygonDistance(poly, x, z) + wander;
    if (d > best) { best = d; nation = id; }
  }
  for (const isle of WILD_ISLES) {
    const d = isleDistance(isle, x, z) + wander * 0.4;
    if (d > best) { best = d; nation = 'WILD'; }
  }
  return { inland: best, nation: best >= 0 ? nation : null };
}

/**
 * How far IGNIS's highlands reach past its land border at a point outside it: none off its sea edges (land-form.ts:
 * edges 4 to 7, the east and south-east), a narrow belt on the west where the strait to the capital runs, the full belt
 * to the north and south, blended between edges so no shore turns a corner.
 */
export function ignisHighlands(x: number, z: number): number {
  let sum = 0, weight = 0;
  for (let i = 0; i < LAND_POLYGON.length; i++) {
    const [ax, az] = LAND_POLYGON[i]!, [bx, bz] = LAND_POLYGON[(i + 1) % LAND_POLYGON.length]!;
    const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz;
    const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
    const d = Math.hypot(x - ax - dx * t, z - az - dz * t);
    const w = 1 / (d * d + 250_000) ** 2;
    sum += w * (i >= 4 && i <= 7 ? 0 : i >= 10 || i === 0 ? 1000 : i === 9 || i === 1 ? 2000 : IGNIS_HIGHLANDS); weight += w;
  }
  return sum / weight;
}

/** Where each nation's name stands on the world map, over its own country. */
export const NATION_LABELS: ReadonlyArray<{ nation: WorldNation; name: string; subtitle: string; x: number; z: number }> = [
  { nation: 'CHROMARA', name: 'CHROMARA', subtitle: 'The Lord’s capital', x: 0, z: -6200 },
  { nation: 'IGNIS', name: 'IGNIS', subtitle: 'The forge nation', x: 25600, z: -6800 },
  { nation: 'TERRA', name: 'TERRA', subtitle: 'The ochre nation', x: -22800, z: -7600 },
  { nation: 'AURA', name: 'AURA', subtitle: 'The high nation', x: 0, z: -26200 },
  { nation: 'AQUES', name: 'AQUES', subtitle: 'The river nation', x: -4200, z: 19600 },
];
