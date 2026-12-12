import { NATION_DIG_SQUARES } from './home/nation-world.js';

/**
 * Treasure maps (BUILD-LIST 7). A cache is buried at a spot rolled inside a public square of IGNIS land,
 * and a map is the right to read that spot. A map comes out of a fallen foe's chest now and then, or is
 * pinned to the notice board when a cache rumour opens. Its holder walks to the square and digs; the
 * server compares where it has the digger standing with the spot, and the first find claims the cache.
 *
 * Squares are in IGNIS nation-global metres; spots are whole-metre offsets from the square's corner, as
 * Maps.sol keeps them.
 */
export interface DigSquare {
  id: string;
  /** The home town's zone whose land holds it, in that town's metres; none for IGNIS land. */
  zone?: string;
  name: string;
  /** Where a traveller hears of it. */
  near: string;
  cornerX: number;
  cornerZ: number;
  /** Side, a power of two. */
  size: number;
}

/** IGNIS's squares: dry, gentle land clear of roads, rivers and every settlement's precinct (tests/treasure.test.ts). */
const IGNIS_DIG_SQUARES: readonly DigSquare[] = [
  { id: 'sindr_back_hills', name: "Sindr's back hills", near: 'Sindr', cornerX: 7248, cornerZ: 8624, size: 128 },
  { id: 'fort_meadow', name: 'The meadow below the Border Fort', near: 'East Border Fort', cornerX: 2336, cornerZ: 8696, size: 128 },
  { id: 'pinewatch_clearing', name: 'The Pinewatch clearing', near: 'Pinewatch', cornerX: 4440, cornerZ: 5696, size: 128 },
  { id: 'cinderpit_flats', name: 'The Cinderpit ash flats', near: 'Cinderpit', cornerX: 10440, cornerZ: 6496, size: 128 },
  { id: 'terrace_slopes', name: 'The Terrace village slopes', near: 'Terrace village', cornerX: 9376, cornerZ: 10976, size: 128 },
  { id: 'march_fields', name: 'The March station fields', near: 'March station', cornerX: 8080, cornerZ: 14440, size: 128 },
];

/** Every square a cache may lie in: IGNIS's first, then the lands of AQUES, TERRA and AURA (tests/nation-lands.test.ts). */
export const DIG_SQUARES: readonly DigSquare[] = [...IGNIS_DIG_SQUARES, ...NATION_DIG_SQUARES];

export const TREASURE = {
  /** How close a dig must be on each axis, metres. */
  reach: 2,
  /** The chance a fallen foe's chest also holds a map. */
  mapChance: 0.06,
  /** The table a found cache rolls from. */
  lootTable: 'cache.IGNIS',
  /** Coin in a cache. */
  coin: 90,
  /** Most maps a player may carry unfound. */
  mapsHeld: 5,
  /** A spade needs this long between digs. */
  digCooldownMs: 2500,
  /** Unclaimed caches the world holds at once, so maps stay rare. */
  openCaches: 12,
  /** The keeper who sells a surveyor's map: Dari's packs and road supplies in Sindr. */
  mapSeller: 'sindr_packs',
  /** What a surveyor's map costs at the stall. */
  mapPrice: 60,
  /** A player may buy one surveyor's map a day. */
  mapsSoldEveryMs: 24 * 60 * 60 * 1000,
  /** A map pinned to the notice board that nobody takes in a day is taken down, and its cache with it. */
  pinnedForMs: 24 * 60 * 60 * 1000,
  /** A cache nobody digs up in two weeks is lost: its mark washes out of the map. Keeps the world's share free. */
  heldForMs: 14 * 24 * 60 * 60 * 1000,
} as const;

export const digSquare = (id: string): DigSquare | undefined => DIG_SQUARES.find((s) => s.id === id);

/** The square a point stands in, if any: IGNIS nation-global metres, or a home town's metres with its `zone`. */
export function squareAt(x: number, z: number, zone?: string | null): DigSquare | null {
  return DIG_SQUARES.find((s) => (s.zone ?? null) === (zone ?? null)
    && x >= s.cornerX && x < s.cornerX + s.size && z >= s.cornerZ && z < s.cornerZ + s.size) ?? null;
}

/** A point's whole-metre offset inside its square, as the server attests it to the contract. */
export const offsetIn = (s: DigSquare, x: number, z: number): { x: number; z: number } => ({
  x: Math.max(0, Math.min(s.size - 1, Math.floor(x - s.cornerX))),
  z: Math.max(0, Math.min(s.size - 1, Math.floor(z - s.cornerZ))),
});

/** The contract's test: within reach on each axis. */
export const digFinds = (spot: { x: number; z: number }, at: { x: number; z: number }, reach: number = TREASURE.reach): boolean =>
  Math.abs(spot.x - at.x) <= reach && Math.abs(spot.z - at.z) <= reach;

/** What a holder is told of how near a dig came, off the record: the map is all they get. */
export function digLine(found: boolean, square: DigSquare | null): string {
  if (found) return 'The spade strikes wood. The cache is yours.';
  if (!square) return 'Nothing here. Your maps mark other ground.';
  return `Only stones. The mark on the map is somewhere else in ${square.name.replace(/^The /, 'the ')}.`;
}
