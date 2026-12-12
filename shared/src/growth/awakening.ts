import { SHRINES } from '../net/places.js';
import { NATION_SHRINES } from '../world/home/nation-world.js';

/**
 * Awakening (LORE 10, GAME-DESIGN "Awakening"): a Hush of crafting tier 4 or more may try, once a season, at the
 * shrine the world picks for that season, to awaken as a Vakna. Each try burns CHROMA. The chance starts at 0.5%
 * and shrinks as the population grows, and the Vakna can never be more than 0.5% of everyone. A Vakna keeps the
 * Hush crafting and gains their nation's element to bend.
 */
export interface AwakeningConfig {
  minCraftTier: number;
  /** CHROMA burned on every try, whatever comes of it. */
  burn: number;
  seasonDays: number;
  /** The chance with this many risen or fewer; above it the chance falls in step with the population. */
  baseChance: number;
  referencePopulation: number;
  /** The most the Vakna may be, as a share of everyone risen. */
  cap: number;
  /** How close to the season's shrine a Hush stands to try, metres. */
  reach: number;
}

export const AWAKENING: AwakeningConfig = {
  minCraftTier: 4,
  burn: 300,
  seasonDays: 28,
  baseChance: 0.005,
  referencePopulation: 1000,
  cap: 0.005,
  reach: 7,
};

/** The account CHROMA burned at a shrine goes to: out of every purse for good. */
export const BURNED_ACCOUNT_ID = 'burned';

const DAY = 24 * 60 * 60 * 1000;

export const seasonOf = (now: number, cfg = AWAKENING): number => Math.floor(now / (cfg.seasonDays * DAY));

/** When the season after `now` starts. */
export const nextSeasonAt = (now: number, cfg = AWAKENING): number => (seasonOf(now, cfg) + 1) * cfg.seasonDays * DAY;

/** Every shrine a Hush may awaken at: IGNIS's, then one in each of the lands of AQUES, TERRA and AURA. */
export const AWAKENING_SHRINES: ReadonlyArray<{ id: string; name: string; zone: string | null }> = [
  ...SHRINES.map((s) => ({ id: s.id, name: s.name, zone: null })),
  ...NATION_SHRINES.map((s) => ({ id: s.id, name: s.name, zone: s.zone })),
];

export const awakeningShrineName = (id: string): string => AWAKENING_SHRINES.find((s) => s.id === id)?.name ?? id;

/** The shrine the world picks for a season: one of the world's shrines, the same for everyone. */
export function seasonShrine(season: number, shrineIds: readonly string[] = AWAKENING_SHRINES.map((s) => s.id)): string {
  // A fixed scramble of the season number, so the pick moves round the map rather than stepping along the list.
  let h = Math.imul(season, 2654435761) >>> 0;
  h = (h ^ (h >>> 15)) >>> 0;
  h = Math.imul(h, 2246822519) >>> 0;
  h = (h ^ (h >>> 13)) >>> 0;
  return shrineIds[h % shrineIds.length]!;
}

/** The chance a try succeeds with `population` risen. */
export function awakeningChance(population: number, cfg = AWAKENING): number {
  return cfg.baseChance * Math.min(1, cfg.referencePopulation / Math.max(1, population));
}

/** How many Vakna the world can hold with `population` risen. */
export const vaknaRoom = (population: number, cfg = AWAKENING): number => Math.floor(cfg.cap * Math.max(0, population));

export type AwakeningRefusal = 'not_hush' | 'vakna' | 'craft_tier' | 'wrong_shrine' | 'tried' | 'short' | 'full' | 'guest' | 'fight';

export interface AwakeningState {
  role: string;
  vakna: boolean;
  craftTier: number;
  /** The shrine the Hush stands at, or null if none. */
  shrine: string | null;
  seasonShrine: string;
  triedThisSeason: boolean;
  purse: number;
  vaknaCount: number;
  population: number;
}

/** Why a try is refused, checked before anything is burned; null when the shrine will take it. */
export function awakeningRefusal(s: AwakeningState, cfg = AWAKENING): AwakeningRefusal | null {
  if (s.role !== 'Hush') return 'not_hush';
  if (s.vakna) return 'vakna';
  if (s.craftTier < cfg.minCraftTier) return 'craft_tier';
  if (s.shrine !== s.seasonShrine) return 'wrong_shrine';
  if (s.triedThisSeason) return 'tried';
  if (s.vaknaCount >= vaknaRoom(s.population, cfg)) return 'full';
  if (s.purse < cfg.burn) return 'short';
  return null;
}

/** What the shrine says to a refusal, in plain words. */
export function awakeningRefusalLine(reason: AwakeningRefusal, shrineName: string, cfg = AWAKENING): string {
  switch (reason) {
    case 'not_hush': return 'Only the Hush can awaken here';
    case 'vakna': return 'You have already awakened';
    case 'craft_tier': return `The shrine answers only a Hush of the fourth craft tier (Markman) or above`;
    case 'wrong_shrine': return `This season the world listens at ${shrineName}, not here`;
    case 'tried': return 'You have tried once this season. The shrine will hear you again next season';
    case 'full': return 'The shrine is cold: the world holds all the Vakna it can for now';
    case 'short': return `Awakening burns ${cfg.burn} CHROMA, and you carry less`;
    case 'guest': return 'Sign in to try the awakening';
    case 'fight': return 'Not in the middle of a fight';
  }
}
