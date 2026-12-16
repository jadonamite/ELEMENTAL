import balance from '../../balance.json' with { type: 'json' };

/**
 * How long each animation clip runs, and for each kind of robber when its swings turn, glow, land and end. The
 * simulation never reads a model file: it asks these tables, so the server and the browser time every swing, flinch
 * and get-up alike.
 *
 * WHERE STAGE 2's TABLE PLUGS IN: the timing table on branch claude/combos-timing (shared/src/combat/robber-clips.ts,
 * written from the model files by shared/scripts/robber-timings.ts) has exactly these shapes. Once it is merged, hand
 * it to the fight as `new FightSim({ ..., timings: { clips: ROBBER_CLIPS, kinds: ROBBER_TIMINGS } })`. Until then
 * `FALLBACK_TIMINGS` stands in, built the same way from the clip lengths the browser plays with today.
 * Anything a given table leaves out (husks, which that table leaves to the monsters) is filled from the fallback.
 */

/** One clip as the model files hold it: its length in seconds at its authored speed. */
export interface ClipLength {
  readonly seconds: number;
}

/** One swing or cast as a robber plays it; every time is seconds from its start (stage 2's `Swing`). */
export interface Swing {
  readonly clip: string;
  /** Playback speed of the clip. */
  readonly speed: number;
  /** How long it lasts as played. */
  readonly seconds: number;
  /** Until when it turns to follow its target. */
  readonly trackUntil: number;
  /** Until when the warning glow shows. */
  readonly glowUntil: number;
  /** The moment the blow lands (or the fire leaves the hand). */
  readonly landsAt: number;
  /** The moment recovery ends and the robber may move again. */
  readonly recoveredAt: number;
}

/** One kind of robber's swings (stage 2's `KindTiming`). */
export interface KindTiming {
  readonly swings: readonly Swing[];
  readonly cast?: Swing;
  /** Seconds after a swing ends before it may swing again. */
  readonly cooldown: number;
  /** Seconds after a cast ends before it may cast again. */
  readonly castCooldown?: number;
  /** How long a fake swing lasts. */
  readonly feintSeconds: number;
}

/** What the fight is given: clip lengths by clip name, and swing timings by kind of robber. */
export interface Timings {
  readonly clips: Readonly<Record<string, ClipLength>>;
  readonly kinds: Readonly<Record<string, KindTiming>>;
}

/** The warning glow's share of a swing, as client/src/enemy.ts draws it. */
export const GLOW_FRACTION = 0.55;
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

/**
 * The clip lengths the browser plays with today, read from client/public/assets/characters/*.glb on 16 Dec 2026
 * (hero, combat, unarmed_a, unarmed_b, mixamo, reactions, and enemy with its clips renamed husk_*). `stagger_big` is
 * left out because people have no such clip (only husks do, as husk_stagger_big), exactly as the browser finds today.
 */
export const FALLBACK_CLIPS: Readonly<Record<string, ClipLength>> = Object.fromEntries(Object.entries({
  idle: 1.6667, walk: 1.3333, run: 0.9333, hit: 0.3333, death: 2.4, cast: 0.5,
  light_1: 0.3667, light_2: 0.4333, light_3: 0.8667, heavy_1: 0.7333, heavy_2: 0.5, knockback: 0.8333, uppercut: 0.7,
  dash_strike: 1.5667, ground_pound: 1.1667,
  punch_jab: 0.8667, punch_cross: 1, cast_shoot: 0.5, punch_hook: 0.4667, knee: 0.8667, punch_uppercut: 1.0667, throw: 1.3333,
  death_flying: 3.0333, standing: 3.6, hit_react: 1.8333,
  react_head_l: 0.9333, react_head_r: 1.0667, react_head_f: 1.0667,
  react_body_l: 1.2, react_body_r: 1, react_body_f: 1.2, react_legs: 1.2,
  react_mid_l: 1.1667, react_mid_r: 1.1667, react_mid_f: 1.2333,
  react_heavy_l: 1.5667, react_heavy_r: 1.5667, react_heavy_f: 1.3667,
  react_knockdown: 2.1333, react_getup: 3.2,
  husk_attack: 1.8, husk_attack_bite: 1.5, husk_spawn: 2.8333,
  husk_stagger_big: 0.8333, husk_idle: 1.3333, husk_walk: 1.3333, husk_run: 0.7333,
}).map(([clip, seconds]) => [clip, { seconds }]));

export const FALLBACK_TIMINGS: Timings = { clips: FALLBACK_CLIPS, kinds: kindTimings(FALLBACK_CLIPS) };

/** A table as given, with whatever it leaves out filled from the fallback. */
export function fillTimings(given?: Partial<Timings>): Timings {
  if (!given) return FALLBACK_TIMINGS;
  const clips = { ...FALLBACK_CLIPS, ...given.clips };
  return { clips, kinds: { ...kindTimings(clips), ...given.kinds } };
}
