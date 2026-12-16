import { Vector3 } from 'three';
import type { Element } from '../../../shared/src/index.js';
import { segmentDistance } from '../hits.js';
import type { CombatSpace } from './space.js';

/** A thrown attack. The picture on screen follows `position` and ends when `done` is set. */
export interface Projectile {
  readonly id: number;
  readonly side: 'hero' | 'villain';
  readonly element: Element;
  /** The rules move it carries (hero), or the caster's damage (villain). */
  readonly move: string;
  readonly damage: number;
  readonly radius: number;
  readonly position: Vector3;
  readonly velocity: Vector3;
  /** Where it was thrown from; the rules measure reach from here. */
  readonly origin: Vector3;
  /** Game time of the throw, and the bending strength it carried. */
  readonly swingAt: number;
  readonly scale: number;
  /** How big it is drawn, against an ordinary throw. */
  readonly size: number;
  readonly chained: boolean;
  readonly lit: boolean;
  /** Seconds left before it falls apart in the air. */
  life: number;
  done: boolean;
  /** Where it ended, and why. */
  end?: { at: Vector3; reason: 'world' | 'body' | 'spent' };
  /** Bodies it already hit, so a piercing shot never hits the same one twice. */
  readonly struck: Set<unknown>;
  readonly shooter?: { id?: string; kind: string } | undefined;
  /**
   * A stream (a fire jet) instead of a thrown ball: it pours from `origin`, which follows the hand, its front pushing out
   * at the projectile's speed to `max`, cut short by a wall or the first body; it lasts `left` seconds.
   */
  stream?: { left: number; length: number; readonly max: number; readonly hand: 'hand_r' | 'hand_l' | 'both' } | undefined;
  /** Metres around where it ends that it also hits (a stone breaking). */
  readonly area?: number | undefined;
}

export interface Body { feet: Vector3; height: number; radius: number }

let nextId = 1;
const from = new Vector3();
const bottom = new Vector3();
const top = new Vector3();

export interface Throw {
  side: Projectile['side']; element: Element; move: string; damage: number;
  origin: Vector3; direction: Vector3; speed: number; radius: number; range: number;
  swingAt?: number; scale?: number; chained?: boolean; lit?: boolean; size?: number;
  shooter?: { id?: string; kind: string };
  /** Pour as a stream for this many seconds, from this hand, instead of flying as a ball. */
  stream?: { seconds: number; hand: 'hand_r' | 'hand_l' | 'both' };
  area?: number | undefined;
}

/** `struck` shares one record of bodies hit between projectiles thrown together. */
export function launch(t: Throw, struck: Set<unknown> = new Set()): Projectile {
  const { side, element, move, damage, radius, speed, range } = t;
  return {
    id: nextId++, side, element, move, damage, radius,
    position: t.origin.clone(), origin: t.origin.clone(),
    velocity: t.direction.clone().normalize().multiplyScalar(speed),
    swingAt: t.swingAt ?? 0, scale: t.scale ?? 1, size: t.size ?? 1, chained: t.chained ?? false, lit: t.lit ?? false,
    life: range / speed, done: false, struck, area: t.area,
    shooter: t.shooter,
    stream: t.stream ? { left: t.stream.seconds, length: 0, max: range, hand: t.stream.hand } : undefined,
  };
}

const tip = new Vector3();
const dir = new Vector3();

/**
 * One step of a stream: its root moves to `root` and points along `aim`; its front pushes out, stopping at a wall or the
 * nearest body in its path. Returns a body it reaches that it has not burned yet this pour (each body once).
 */
export function pour<T>(p: Projectile, dt: number, root: Vector3, aim: Vector3, space: CombatSpace,
  targets: ReadonlyArray<{ key: T; body: Body }>): { key: T } | null {
  const s = p.stream;
  if (!s || p.done) return null;
  p.origin.copy(root);
  dir.copy(aim).normalize();
  const speed = p.velocity.length();
  p.velocity.copy(dir).multiplyScalar(speed);
  let length = Math.min(s.max, s.length + speed * dt);
  tip.copy(root).addScaledVector(dir, length);
  const blockedAt = space.obstruction(root, tip, p.radius);
  if (blockedAt !== null) length = Math.min(length, blockedAt);
  // The nearest body in the stream stops its front, as flame splashes on what it meets.
  let best: { key: T } | null = null;
  let nearest = Infinity;
  for (const { key, body } of targets) {
    tip.copy(root).addScaledVector(dir, length);
    bottom.copy(body.feet).setY(body.feet.y + body.radius);
    top.copy(body.feet).setY(body.feet.y + body.height - body.radius);
    if (segmentDistance(root, tip, bottom, top) > body.radius + p.radius) continue;
    const along = Math.max(0, (body.feet.x - root.x) * dir.x + (body.feet.z - root.z) * dir.z - body.radius * 0.5);
    if (along < nearest) { nearest = along; best = p.struck.has(key) ? null : { key }; }
  }
  if (nearest < length) length = nearest + 0.15;
  s.length = length;
  p.position.copy(root).addScaledVector(dir, length);
  if (best) p.struck.add(best.key);
  s.left -= dt;
  if (s.left <= 0) { p.done = true; p.end = { at: p.position.clone(), reason: 'spent' }; }
  return best;
}

/**
 * Moves the projectile one step and returns the first body it touched on the way, if any.
 * The world is asked first, so nothing behind a wall can be reached.
 */
export function advance<T>(p: Projectile, dt: number, space: CombatSpace, targets: ReadonlyArray<{ key: T; body: Body }>): { key: T } | null {
  if (p.done) return null;
  from.copy(p.position);
  const step = p.velocity.length() * dt;
  p.position.addScaledVector(p.velocity, dt);
  p.life -= dt;

  const blockedAt = space.obstruction(from, p.position, p.radius);
  const reach = blockedAt ?? step;

  let best: { key: T } | null = null;
  let bestT = Infinity;
  for (const { key, body } of targets) {
    if (p.struck.has(key)) continue;
    bottom.copy(body.feet).setY(body.feet.y + body.radius);
    top.copy(body.feet).setY(body.feet.y + body.height - body.radius);
    if (segmentDistance(from, p.position, bottom, top) > body.radius + p.radius) continue;
    // How far along this step the body sits; only bodies before the wall count.
    const along = Math.max(0, ((body.feet.x - from.x) * p.velocity.x + (body.feet.z - from.z) * p.velocity.z)
      / Math.max(Math.hypot(p.velocity.x, p.velocity.z), 1e-6) - body.radius);
    if (along <= reach + p.radius && along < bestT) { best = { key }; bestT = along; }
  }

  if (best !== null) {
    p.struck.add(best.key);
    p.done = true;
    p.position.copy(from).addScaledVector(p.velocity, Math.min(bestT, step) / Math.max(step, 1e-6) * dt);
    p.end = { at: p.position.clone(), reason: 'body' };
    return best;
  }
  if (blockedAt !== null) {
    p.done = true;
    p.position.copy(from).addScaledVector(p.velocity, blockedAt / Math.max(step, 1e-6) * dt);
    p.end = { at: p.position.clone(), reason: 'world' };
    return null;
  }
  if (p.life <= 0 || p.position.y <= 0.05) {
    p.done = true;
    p.end = { at: p.position.clone(), reason: 'spent' };
  }
  return null;
}
