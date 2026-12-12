import { SINDR_ANCHORS } from '../world/ignis/sindr.js';

// The forge. Only the Hush craft from raw shards and materials; a Shaper can merge two crafted pieces of the same
// kind into a stronger one but never craft from raw. Every crafted piece is one item in the satchel
// (forged_<id>, count 1) and its own record on the server: what it is, how well it was made, how worn it is and
// how many times it was merged. A piece goes where the satchel goes: traded, carried, kept on a fall.
//
// Quality comes from the timing mini-game: the server issues a beat schedule, the player strikes on each beat,
// and the server times the strikes on its own clock. Only the gaps between strikes count, so the delay of the
// player's connection cancels out.

export type ForgeKind = 'relic' | 'gear';

export interface ForgeRecipe {
  id: string;
  name: string;
  kind: ForgeKind;
  /** The craft tier a Hush needs to forge it. */
  tier: number;
  /** Satchel items the forge takes: shard_<colour>, material. */
  cost: Record<string, number>;
  /** Relics: the share added to every blow that lands (0.1 = +10%), at common quality. */
  might?: number;
  /** Gear: armour, in the armour catalogue's scale, at common quality. */
  armour?: number;
  /** Gear: the outfit the wearer draws in. */
  outfit?: string;
  /** Durability when new or fully mended. */
  durability: number;
  /** CHROMA a smith charges to mend one point of wear. */
  repairPerPoint: number;
  blurb: string;
}

export const FORGE_RECIPES: Record<string, ForgeRecipe> = {
  relic_ember_knife: {
    id: 'relic_ember_knife', name: 'Ember knife', kind: 'relic', tier: 1,
    cost: { shard_ignis: 3, material: 2 }, might: 0.08, durability: 80, repairPerPoint: 0.5,
    blurb: 'A short blade quenched around a crimson shard. It bites a little deeper.',
  },
  relic_tide_hook: {
    id: 'relic_tide_hook', name: 'Tide hook', kind: 'relic', tier: 1,
    cost: { shard_aques: 3, material: 2 }, might: 0.08, durability: 80, repairPerPoint: 0.5,
    blurb: 'A hooked iron set with an azure shard that pulls at whatever it strikes.',
  },
  gear_forge_apron: {
    id: 'gear_forge_apron', name: 'Forge apron', kind: 'gear', tier: 1,
    cost: { material: 4, shard_ignis: 1 }, armour: 15, outfit: 'hush_ignis', durability: 100, repairPerPoint: 0.4,
    blurb: 'Thick leather and riveted plates, the way every smith in Sindr dresses.',
  },
  relic_stone_maul: {
    id: 'relic_stone_maul', name: 'Stone maul', kind: 'relic', tier: 2,
    cost: { shard_terra: 4, material: 3 }, might: 0.14, durability: 90, repairPerPoint: 0.7,
    blurb: 'A heavy head of ochre stone bound in iron bands.',
  },
  relic_gale_spear: {
    id: 'relic_gale_spear', name: 'Gale spear', kind: 'relic', tier: 2,
    cost: { shard_aura: 4, material: 3 }, might: 0.14, durability: 90, repairPerPoint: 0.7,
    blurb: 'A light spear with a white shard in the socket. It never seems to tire the arm.',
  },
  gear_tidewoven_coat: {
    id: 'gear_tidewoven_coat', name: 'Tidewoven coat', kind: 'gear', tier: 2,
    cost: { material: 5, shard_aques: 2 }, armour: 25, outfit: 'hush_aques', durability: 110, repairPerPoint: 0.5,
    blurb: 'A long coat of oiled cloth over scale, made the AQUES way.',
  },
  gear_stonebound_mail: {
    id: 'gear_stonebound_mail', name: 'Stonebound mail', kind: 'gear', tier: 3,
    cost: { material: 6, shard_terra: 4 }, armour: 40, outfit: 'hush_terra', durability: 130, repairPerPoint: 0.7,
    blurb: 'Rings of iron with ochre shard set in the links. Blows slide off it.',
  },
  relic_cinder_blade: {
    id: 'relic_cinder_blade', name: 'Cinder blade', kind: 'relic', tier: 3,
    cost: { shard_ignis: 6, material: 4 }, might: 0.2, durability: 100, repairPerPoint: 0.9,
    blurb: 'A long sword that glows along the edge like coals under ash.',
  },
  gear_ember_plate: {
    id: 'gear_ember_plate', name: 'Ember plate', kind: 'gear', tier: 3,
    cost: { material: 6, shard_ignis: 5 }, armour: 45, outfit: 'shaper_ignis', durability: 130, repairPerPoint: 0.8,
    blurb: 'Blackened plate cut in the style the IGNIS Shapers wear.',
  },
  gear_skyhide: {
    id: 'gear_skyhide', name: 'Skyhide', kind: 'gear', tier: 4,
    cost: { material: 8, shard_aura: 6 }, armour: 60, outfit: 'shaper_aura', durability: 150, repairPerPoint: 1,
    blurb: 'Pale hide and white shard lacquer, light as a shirt and hard as a door.',
  },
  relic_allshard_blade: {
    id: 'relic_allshard_blade', name: 'Allshard blade', kind: 'relic', tier: 4,
    cost: { shard_ignis: 3, shard_aques: 3, shard_terra: 3, shard_aura: 3, material: 6 }, might: 0.3, durability: 120, repairPerPoint: 1.2,
    blurb: 'Four shards in one blade. The Edict would call it a crime; the Hush call it a masterpiece.',
  },
};

export const recipeOf = (id: string): ForgeRecipe | null => FORGE_RECIPES[id] ?? null;

/** Craft tiers: a Hush climbs them by crafting, then pays the master smith and passes a test piece. */
export const CRAFT_TIERS = [
  { tier: 1, name: 'Apprentice', xp: 0, fee: 0 },
  { tier: 2, name: 'Journeyman', xp: 12, fee: 60 },
  { tier: 3, name: 'Smith', xp: 40, fee: 150 },
  { tier: 4, name: 'Master smith', xp: 100, fee: 400 },
] as const;

export const MAX_CRAFT_TIER = CRAFT_TIERS.length;

export const craftTierName = (tier: number): string =>
  CRAFT_TIERS[Math.max(1, Math.min(MAX_CRAFT_TIER, Math.floor(tier))) - 1]!.name;

/** The next tier above `tier`, or null at the top. */
export function nextCraftTier(tier: number): (typeof CRAFT_TIERS)[number] | null {
  return CRAFT_TIERS[tier] ?? null;
}

/** Whether a Hush of this tier and craft xp may sit the test piece for the next tier. */
export function trialReady(tier: number, xp: number): boolean {
  const next = nextCraftTier(tier);
  return !!next && xp >= next.xp;
}

export type Quality = 'crude' | 'common' | 'fine' | 'masterwork';
export const QUALITIES: readonly Quality[] = ['crude', 'common', 'fine', 'masterwork'];

export const QUALITY: Record<Quality, { name: string; mult: number; xp: number; maxErrorMs: number }> = {
  masterwork: { name: 'Masterwork', mult: 1.4, xp: 5, maxErrorMs: 60 },
  fine: { name: 'Fine', mult: 1.2, xp: 3, maxErrorMs: 130 },
  common: { name: 'Common', mult: 1.0, xp: 2, maxErrorMs: 240 },
  crude: { name: 'Crude', mult: 0.7, xp: 1, maxErrorMs: Infinity },
};

export const isQuality = (q: unknown): q is Quality => typeof q === 'string' && q in QUALITY;
const QUALITY_RANK: Record<Quality, number> = { crude: 0, common: 1, fine: 2, masterwork: 3 };
export const betterQuality = (a: Quality, b: Quality): Quality => (QUALITY_RANK[a] >= QUALITY_RANK[b] ? a : b);
export const atLeast = (q: Quality, floor: Quality): boolean => QUALITY_RANK[q] >= QUALITY_RANK[floor];

/** A test piece must come out at least this well to pass. */
export const TRIAL_PASS: Quality = 'fine';

/** Each merge adds this share of the piece's power; a piece takes at most MAX_MERGES. */
export const MERGE_BONUS = 0.15;
export const MAX_MERGES = 3;

/** One crafted piece as the server keeps it. */
export interface ForgedPiece {
  id: string;
  recipe: string;
  quality: Quality;
  durability: number;
  maxDurability: number;
  merges: number;
  maker: string;
}

export const FORGED_PREFIX = 'forged_';
export const forgedItemId = (pieceId: string): string => `${FORGED_PREFIX}${pieceId}`;
export const isForgedItem = (itemId: string): boolean => itemId.startsWith(FORGED_PREFIX) && itemId.length > FORGED_PREFIX.length;
export const pieceIdOf = (itemId: string): string | null => (isForgedItem(itemId) ? itemId.slice(FORGED_PREFIX.length) : null);

/** What a piece adds as it stands: nothing once it is broken. */
export function pieceStats(piece: Pick<ForgedPiece, 'recipe' | 'quality' | 'merges' | 'durability'>): { might: number; armour: number; outfit: string | null; broken: boolean } {
  const r = recipeOf(piece.recipe);
  const broken = piece.durability <= 0;
  if (!r) return { might: 0, armour: 0, outfit: null, broken };
  const power = QUALITY[piece.quality].mult * (1 + MERGE_BONUS * Math.min(MAX_MERGES, piece.merges));
  return {
    might: broken || !r.might ? 0 : Math.round(r.might * power * 1000) / 1000,
    armour: broken || !r.armour ? 0 : Math.round(r.armour * power),
    outfit: r.outfit ?? null,
    broken,
  };
}

/** A piece's name as a player reads it: "Fine Ember knife +1". */
export function pieceName(piece: Pick<ForgedPiece, 'recipe' | 'quality' | 'merges'>): string {
  const r = recipeOf(piece.recipe);
  const base = r ? r.name : 'Forged piece';
  return `${QUALITY[piece.quality]?.name ?? ''} ${base}${piece.merges > 0 ? ` +${piece.merges}` : ''}`.trim();
}

/** Why two pieces cannot be merged, or null when they can. */
export function mergeRefusal(a: ForgedPiece, b: ForgedPiece): string | null {
  if (a.id === b.id) return 'Choose two different pieces';
  if (a.recipe !== b.recipe) return 'Only two pieces of the same kind can be merged';
  if (a.merges + b.merges + 1 > MAX_MERGES) return `A piece takes at most ${MAX_MERGES} merges`;
  return null;
}

/** The piece a merge leaves: the better make, every merge carried, mended to full. */
export function mergedPiece(a: ForgedPiece, b: ForgedPiece): ForgedPiece {
  return { ...a, quality: betterQuality(a.quality, b.quality), merges: a.merges + b.merges + 1, durability: a.maxDurability };
}

/** Who does the mending, which sets the price. */
export type Mender = 'self' | 'hush' | 'smithy';
export const MENDER_RATE: Record<Mender, number> = { self: 0.5, hush: 1, smithy: 1.5 };
/** The share of a Hush's repair fee the Lord's treasury takes. */
export const REPAIR_TAX = 0.1;

/** CHROMA to mend a piece fully: a Hush mends their own at the cost of coal, the town smithy charges the most. */
export function repairCost(piece: Pick<ForgedPiece, 'recipe' | 'durability' | 'maxDurability'>, mender: Mender): number {
  const r = recipeOf(piece.recipe);
  const points = Math.max(0, piece.maxDurability - piece.durability);
  if (!r || points === 0) return 0;
  return Math.max(1, Math.ceil(points * r.repairPerPoint * MENDER_RATE[mender]));
}

/** Wear: gear loses a point for every GEAR_BLOWS blows it takes, a relic for every RELIC_HITS blows it lands. */
export const GEAR_BLOWS = 2;
export const RELIC_HITS = 3;
/** Points each held piece loses when its owner falls. */
export const DEATH_WEAR = 6;

// --- The timing mini-game ---

/** Seconds from the schedule's arrival to the first beat. */
export const BEAT_LEAD = 1.6;
/** Furthest a whole strike sequence may sit off the schedule: the connection's delay, seconds. */
export const MAX_LATENCY = 0.6;
/** A beat with no strike within this many seconds is a miss. */
export const MISS_SECONDS = 0.4;
/** The error a missed beat counts for: worse than any strike that found it. */
export const MISS_PENALTY = 0.6;
/** Each strike beyond the beats adds this much error to the total. */
export const SPARE_STRIKE_SECONDS = 0.15;

/** Beats for a piece of this tier, seconds after the schedule's arrival. A test piece is longer and quicker. */
export function beatPlan(tier: number, rng: () => number, trial = false): number[] {
  const count = 4 + Math.max(1, Math.min(MAX_CRAFT_TIER, tier)) + (trial ? 2 : 0);
  const [lo, hi] = trial ? [0.42, 0.8] : [0.55, 1.0];
  const beats: number[] = [];
  let t = BEAT_LEAD;
  for (let i = 0; i < count; i++) {
    beats.push(Math.round(t * 1000) / 1000);
    t += lo + rng() * (hi - lo);
  }
  return beats;
}

/** Total error matching strikes to beats shifted by `offset`: nearest unused strike per beat, misses and spares counted. */
function alignedError(beats: readonly number[], strikes: readonly number[], offset: number): number {
  const used = new Set<number>();
  let total = 0;
  for (const b of beats) {
    let best = -1;
    let bestErr = MISS_SECONDS;
    for (let i = 0; i < strikes.length; i++) {
      if (used.has(i)) continue;
      const err = Math.abs(strikes[i]! - (b + offset));
      if (err < bestErr) { bestErr = err; best = i; }
    }
    if (best >= 0) used.add(best);
    total += best >= 0 ? bestErr : MISS_PENALTY;
  }
  total += Math.max(0, strikes.length - used.size) * SPARE_STRIKE_SECONDS;
  return total;
}

/**
 * Grades a strike sequence against its beats. Strikes are seconds after the schedule went out, timed by the
 * server. The sequence is shifted by the one delay (up to MAX_LATENCY) that fits it best, so only the gaps between
 * strikes decide the quality.
 */
export function gradeStrikes(beats: readonly number[], strikes: readonly number[]): { quality: Quality; errorMs: number; offset: number } {
  if (beats.length === 0) return { quality: 'crude', errorMs: 999, offset: 0 };
  let bestTotal = alignedError(beats, strikes, 0);
  let bestOffset = 0;
  for (const s of strikes) {
    for (const b of beats) {
      const o = s - b;
      if (o < -0.05 || o > MAX_LATENCY) continue;
      const total = alignedError(beats, strikes, o);
      if (total < bestTotal) { bestTotal = total; bestOffset = o; }
    }
  }
  const errorMs = Math.round((bestTotal / beats.length) * 1000);
  const quality = (['masterwork', 'fine', 'common'] as const).find((q) => errorMs <= QUALITY[q].maxErrorMs) ?? 'crude';
  return { quality, errorMs, offset: bestOffset };
}

// --- Where the forges are ---

export interface ForgePlace { id: string; name: string; town: string; x: number; y: number; z: number; reach: number }

const great = SINDR_ANCHORS.find((a) => a.id === 'great_forge');
/** How far from its centre a forge's hall counts as the forge: the Great Forge's outer anvils stand 8 m out. */
const FORGE_HALL_REACH = 11;
/** Forges, in their town's own metres (Sindr's legacy town metres). */
export const FORGE_PLACES: readonly ForgePlace[] = great
  ? [{ id: great.id, name: great.name, town: 'sindr', x: great.x, y: great.y, z: great.z, reach: Math.max(great.reach, FORGE_HALL_REACH) }]
  : [];

/** The forge a point in a town stands at, or null. */
export function forgeAt(town: string, x: number, z: number, y?: number): ForgePlace | null {
  return FORGE_PLACES.find((f) => f.town === town && Math.hypot(x - f.x, z - f.z) <= f.reach && (y === undefined || Math.abs(y - f.y) <= 4)) ?? null;
}
