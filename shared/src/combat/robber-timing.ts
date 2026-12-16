/**
 * When a robber's swing lands and when it is over, worked out from its clip lengths and balance.json the same way
 * the browser's fight does it today (client/src/enemy.ts), so the server can run robbers without guessing.
 *
 * The rule (it is enemy.ts's, unchanged):
 * - A clip's length is its authored length in seconds: the time of its last key on any channel that moves a node,
 *   as three.js reads it from the model file. The model files carry no named markers for the blow.
 * - A swing plays its clip at the kind's attackSpeed, so it lasts the clip's length divided by that speed.
 * - The robber turns to follow the hero for the first attackTrackFraction of the swing, then commits.
 * - The warning glow shows for the first 0.55 of the swing (enemy.ts draw).
 * - The blow lands attackHitFraction of the way through the swing.
 * - Recovery ends when the clip ends: the robber goes back to chasing, and its attackCooldown starts then.
 * - A cast (a bender's thrown fire) plays its clip at castSpeed (1 when unset), follows the hero until the throw,
 *   throws castHitFraction (0.5 when unset) of the way through, and is over when the clip ends.
 * - A fake swing plays the start of a real swing clip for feintSeconds and never lands.
 *
 * Only people are here (brawlers, the armed, benders, robbers, deserters); husks are the walking dead and belong
 * with the monsters.
 */

/** One clip as the model files hold it. */
export interface ClipLength {
  /** The model file it comes from, in client/public/assets/characters. */
  readonly file: string;
  /** Its length in seconds at its authored speed. */
  readonly seconds: number;
}

/** One swing or cast as a robber plays it; every time is seconds from its start. */
export interface Swing {
  readonly clip: string;
  /** Playback speed of the clip. */
  readonly speed: number;
  /** How long it lasts as played. */
  readonly seconds: number;
  /** Until when it turns to follow the hero. */
  readonly trackUntil: number;
  /** Until when the warning glow shows. */
  readonly glowUntil: number;
  /** The moment the blow lands (or the fire leaves the hand). */
  readonly landsAt: number;
  /** The moment recovery ends and the robber may move again. */
  readonly recoveredAt: number;
}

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

/** The part of balance.enemy the rule reads. */
export interface RobberBalance {
  readonly attackTrackFraction: number;
  readonly feintSeconds: number;
  readonly kinds: Readonly<Record<string, {
    readonly attacks: readonly string[];
    readonly attackSpeed: number;
    readonly attackHitFraction: number;
    readonly attackCooldown: number;
    readonly cast?: string;
    readonly castSpeed?: number;
    readonly castHitFraction?: number;
    readonly castCooldown?: number;
  }>>;
}

/** The warning glow's share of a swing, as enemy.ts draws it. */
export const GLOW_FRACTION = 0.55;
/** Kinds that are not people. */
const NOT_PEOPLE = new Set(['husk']);
/** Times are kept to a tenth of a millisecond, so the written table reads cleanly. */
const round = (s: number): number => Math.round(s * 1e4) / 1e4;

function swing(clips: Readonly<Record<string, ClipLength>>, clip: string, speed: number, track: number, lands: number): Swing {
  const found = clips[clip];
  if (!found) throw new Error(`The clip "${clip}" named in balance.json is in none of the robbers' model files.`);
  const seconds = found.seconds / speed;
  return {
    clip, speed, seconds: round(seconds), trackUntil: round(seconds * track), glowUntil: round(seconds * GLOW_FRACTION),
    landsAt: round(seconds * lands), recoveredAt: round(seconds),
  };
}

/** Every person kind's swings and cast, timed from the clip lengths. */
export function robberTimings(clips: Readonly<Record<string, ClipLength>>, enemy: RobberBalance): Record<string, KindTiming> {
  const out: Record<string, KindTiming> = {};
  for (const [kind, k] of Object.entries(enemy.kinds)) {
    if (NOT_PEOPLE.has(kind)) continue;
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
