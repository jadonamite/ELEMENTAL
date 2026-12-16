import balance from '../../balance.json' with { type: 'json' };

import { ROBBER_CLIPS, ROBBER_TIMINGS } from '../combat/robber-clips.js';
import { GLOW_FRACTION, type KindTiming, type Swing } from '../combat/robber-timing.js';

/**
 * How long each animation clip runs, and for each kind of robber when its swings turn, glow, land and end. The
 * simulation never reads a model file: it asks these tables, so the server and the browser time every swing, flinch
 * and get-up alike.
 *
 * The table is stage 2's (shared/src/combat/robber-clips.ts, written from the model files by
 * shared/scripts/robber-timings.ts). It holds people only; husks, the walking dead, keep the clip lengths their
 * model file had on 16 Dec 2026 and are timed by the same rule.
 */

export type { KindTiming, Swing };
export { GLOW_FRACTION };

/** One clip's length in seconds at its authored speed. */
export interface ClipLength {
  readonly seconds: number;
}

/** What the fight is given: clip lengths by clip name, and swing timings by kind of robber. */
export interface Timings {
  readonly clips: Readonly<Record<string, ClipLength>>;
  readonly kinds: Readonly<Record<string, KindTiming>>;
}

/** Clips no table knows run this long, as the server assumes today. */
export const UNKNOWN_CLIP_SECONDS = 1;
const round = (s: number): number => Math.round(s * 1e4) / 1e4;

function swing(clips: Timings['clips'], clip: string, speed: number, track: number, lands: number): Swing {
  const seconds = (clips[clip]?.seconds ?? UNKNOWN_CLIP_SECONDS) / speed;
  return {
    clip, speed, seconds: round(seconds), trackUntil: round(seconds * track), glowUntil: round(seconds * GLOW_FRACTION),
    landsAt: round(seconds * lands), recoveredAt: round(seconds),
  };
}

type KindNumbers = {
  attacks: readonly string[]; attackSpeed: number; attackHitFraction: number; attackCooldown: number;
  cast?: string; castSpeed?: number; castHitFraction?: number; castCooldown?: number;
};

/** Every kind's swings timed from clip lengths, by the rule the browser plays today (stage 2's `robberTimings`). */
export function kindTimings(clips: Timings['clips']): Record<string, KindTiming> {
  const enemy = balance.enemy;
  const out: Record<string, KindTiming> = {};
  for (const [kind, k] of Object.entries(enemy.kinds as Record<string, KindNumbers>)) {
    const castFraction = k.castHitFraction ?? 0.5;
    out[kind] = {
      swings: k.attacks.map(clip => swing(clips, clip, k.attackSpeed, enemy.attackTrackFraction, k.attackHitFraction)),
      ...(k.cast ? { cast: swing(clips, k.cast, k.castSpeed ?? 1, castFraction, castFraction), castCooldown: k.castCooldown ?? 3 } : {}),
      cooldown: k.attackCooldown,
      feintSeconds: enemy.feintSeconds,
    };
  }
  return out;
}

/** Husk clips (enemy.glb, renamed husk_*), which the people's table leaves out. Read 16 Dec 2026. */
export const HUSK_CLIPS: Readonly<Record<string, ClipLength>> = Object.fromEntries(Object.entries({
  husk_attack: 1.8, husk_attack_bite: 1.5, husk_spawn: 2.8333,
  husk_stagger_big: 0.8333, husk_idle: 1.3333, husk_walk: 1.3333, husk_run: 0.7333,
}).map(([clip, seconds]) => [clip, { seconds }]));

const TABLE_CLIPS: Readonly<Record<string, ClipLength>> = { ...HUSK_CLIPS, ...ROBBER_CLIPS };

/** What the fight uses unless told otherwise: the people's table, with husks timed from their own clips. */
export const DEFAULT_TIMINGS: Timings = { clips: TABLE_CLIPS, kinds: { ...kindTimings(TABLE_CLIPS), ...ROBBER_TIMINGS } };

/** A table as given, with whatever it leaves out filled from the default. */
export function fillTimings(given?: Partial<Timings>): Timings {
  if (!given) return DEFAULT_TIMINGS;
  const clips = { ...DEFAULT_TIMINGS.clips, ...given.clips };
  return { clips, kinds: { ...kindTimings(clips), ...given.kinds } };
}
