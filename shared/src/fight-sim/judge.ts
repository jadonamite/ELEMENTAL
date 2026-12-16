import { createCombatRules, isBendMove } from '../combat/index.js';
import type { MarkBook } from '../combat/marks.js';
import { MOVE_IDS, type ActionState, type Element, type MoveId, type Weapon } from '../combat/types.js';
import type { PoseHistory, Pose } from './history.js';
import type { FightSpace } from './space.js';

export type CombatRules = ReturnType<typeof createCombatRules>;

/** How far back a hit may be judged, seconds: the browser's rewind plus one snapshot of slack. */
export const REWIND_LIMIT = 0.35 + 0.1;
/** Slack on reach for the gap between what the attacker saw and what the server holds, metres. */
export const REACH_SLACK = 0.35;
/** Half-angle in front of the attacker a blow can land in, radians. */
export const STRIKE_ARC = 1.6;
/** Moves that reach all the way round the attacker. */
const ALL_ROUND = new Set<string>(['ground_pound', 'ultimate']);
/** Chest height above the feet, where the wall check runs from and to. */
const CHEST = 1.15;
/** Radius of the ball swept between the two chests for the wall check, metres. */
const WALL_PROBE = 0.1;

/** A player who claims blows, as the server holds them. */
export interface Fighter {
  id: string;
  element: Element;
  weapon: Weapon;
  hush: boolean;
  /** Fighting tier: moves above it never land. */
  tier: number;
  alive: boolean;
  history: PoseHistory;
  action: ActionState;
  /** Swings already seen: number to start time, move, and targets already struck. */
  swings: Map<number, { at: number; move: string; struck: Set<string> }>;
  lastSwing: number;
  /** Marks this player's bend shots have left on targets, by id. Only the server writes them. */
  marks?: MarkBook<string>;
}

/** Anything a blow can be judged against: a robber, and later the beasts. */
export interface Target {
  id: string;
  alive: boolean;
  hp: number;
  maxHp: number;
  /** Radius of the body a blade meets, metres. */
  radius: number;
  element: string;
  history: PoseHistory;
}

/** What the browser sends when its blade or bolt touched a target. Nothing in it sets damage. */
export interface HitClaim {
  /** Target id. */
  e: string;
  /** Move. */
  m: string;
  /** Swing number. */
  sw: number;
  /** When the swing started. */
  t: number;
  /** The moment the attacker saw the touch (the rewind time). */
  v: number;
  lit: boolean;
}

export type HitVerdict =
  | { ok: true; damage: number; killed: boolean; action: ActionState; combo: 'burst' | 'marked' | null; burst: boolean; attacker: Pose; target: Pose }
  | { ok: false; reason: string };

const finite = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n);
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** Reads an untrusted hit message; null when any field is missing or the wrong type. */
export function parseHit(raw: unknown): HitClaim | null {
  if (!raw || typeof raw !== 'object') return null;
  const m = raw as Record<string, unknown>;
  if (typeof m.e !== 'string' || m.e.length > 40 || typeof m.m !== 'string' || m.m.length > 40) return null;
  if (!finite(m.sw) || !Number.isInteger(m.sw) || m.sw < 0 || !finite(m.t) || !finite(m.v)) return null;
  return { e: m.e, m: m.m, sw: m.sw, t: m.t, v: m.v, lit: m.lit === true };
}

export interface JudgeOptions {
  /** The solid world: a blow is refused when something solid stood between the two chests at that moment. */
  space?: FightSpace | null;
  /** Extra damage scale a target takes from where the attacker stood (a hound's back, a serpent's gills). */
  scale?: (attacker: Pose, move: string) => number;
  /** Bending strength from the meter and tier, 1 at full strength. Only from state the caller holds. */
  bendScale?: number;
  /** A bending move chained with the meter (skips the cooldown). Only from state the caller holds, never a claim. */
  chained?: boolean;
}

/**
 * Judges a player's claim to have struck a target, using only what the server holds: the attacker's kit and
 * recorded poses, the target's recorded poses rewound to the moment the attacker saw, and the shared combat rules
 * for reach, cooldown and damage. The server's server/src/net/hit-check.ts, with a wall check added.
 * The verdict carries the new action state; the caller keeps it on the attacker.
 */
export function judgeHit(rules: CombatRules, attacker: Fighter, target: Target | undefined, claim: HitClaim, now: number, options: JudgeOptions = {}): HitVerdict {
  if (!target) return { ok: false, reason: 'target_missing' };
  if (!attacker.alive) return { ok: false, reason: 'attacker_dead' };
  if (!target.alive) return { ok: false, reason: 'target_dead' };
  if (!(MOVE_IDS as readonly string[]).includes(claim.m)) return { ok: false, reason: 'unknown_move' };
  const move = claim.m as MoveId;
  if (move === 'dodge') return { ok: false, reason: 'not_attack' };
  if (!rules.tierAllows(move, attacker.tier)) return { ok: false, reason: 'tier' };
  // Timing: the pose seen and the swing start must be recent, in order, and not in the future.
  if (claim.v > now + 0.05 || claim.v < now - REWIND_LIMIT) return { ok: false, reason: 'stale' };
  if (claim.t > claim.v + 0.05 || claim.t < now - REWIND_LIMIT - 1.5) return { ok: false, reason: 'stale' };

  const seen = attacker.swings.get(claim.sw);
  if (seen) {
    if (seen.move !== move) return { ok: false, reason: 'swing_mismatch' };
    if (seen.struck.has(target.id)) return { ok: false, reason: 'repeat' };
  } else if (claim.sw <= attacker.lastSwing) {
    return { ok: false, reason: 'swing_reused' };
  }
  const swingAt = seen ? seen.at : Math.max(0, Math.min(claim.t, now));

  const me = attacker.history.at(claim.v);
  const them = target.history.at(claim.v);
  if (!me || !them) return { ok: false, reason: 'no_record' };
  const dx = them.x - me.x;
  const dz = them.z - me.z;
  const dist = Math.hypot(dx, dz);
  // Line: the target must be in front of the attacker unless the move reaches all round.
  if (!ALL_ROUND.has(move) && dist > target.radius && Math.abs(wrap(Math.atan2(dx, dz) - me.f)) > STRIKE_ARC) {
    return { ok: false, reason: 'out_of_line' };
  }
  // Nothing solid may stand between the two bodies.
  if (options.space && dist > target.radius
    && !options.space.clear({ x: me.x, y: me.y + CHEST, z: me.z }, { x: them.x, y: them.y + CHEST, z: them.z }, WALL_PROBE)) {
    return { ok: false, reason: 'wall' };
  }
  // Reach is measured to the target's body, not its centre, with a little slack for the network.
  const gap = Math.max(0, dist - target.radius - REACH_SLACK);
  const along = dist > 0 ? gap / dist : 0;
  const lit = claim.lit && !attacker.hush;
  // A burst is read from the marks the server itself recorded, never from the claim.
  const marked = attacker.marks?.armed(target.id, attacker.element, move, now) ?? false;
  const result = rules.checkHit({
    attacker: { element: attacker.element, weapon: attacker.weapon, hush: attacker.hush, position: { x: me.x, y: 0, z: me.z }, health: { current: 1, maximum: 1 }, armour: 0 },
    target: { element: target.element as Element, position: { x: me.x + dx * along, y: 0, z: me.z + dz * along }, health: { current: target.hp, maximum: target.maxHp }, armour: 0 },
    moveId: move, now, state: attacker.action, swingAt, isLit: lit, marked,
    ...(options.bendScale !== undefined && isBendMove(move) ? { bendScale: options.bendScale } : {}),
    ...(options.chained ? { chained: true } : {}),
  });
  if (!result.accepted) return { ok: false, reason: result.reason };

  let damage = result.damage * (options.scale?.(me, move) ?? 1);
  damage = Math.min(target.hp, Math.max(1, Math.round(damage)));
  if (seen) seen.struck.add(target.id);
  else {
    attacker.swings.set(claim.sw, { at: swingAt, move, struck: new Set([target.id]) });
    attacker.lastSwing = claim.sw;
    for (const key of attacker.swings.keys()) if (key < claim.sw - 8) attacker.swings.delete(key);
  }
  const combo = attacker.hush ? null : attacker.marks?.landed(target.id, attacker.element, move, now, result.burst) ?? null;
  return { ok: true, damage, killed: damage >= target.hp, action: result.state, combo, burst: result.burst, attacker: me, target: them };
}
