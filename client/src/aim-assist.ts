/** Aim assist: which foe a blow goes to, and how the hero turns and closes on it until the blow lands. */

export interface AimPoint { readonly x: number; readonly z: number }

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * The foe a blow should go to: of those within `range` and `halfAngle` of where the player is aiming, the one that
 * best fits the aim, closeness to the aim line counting more than distance. The foe already being fought is kept
 * (through a whole combo) while it stays in reach and roughly ahead, so the assist does not hop between foes.
 */
export function pickTarget<T extends { readonly position: AimPoint }>(from: AimPoint, aimYaw: number, foes: readonly T[],
  range: number, halfAngle: number, current?: T | null): T | null {
  const off = (f: T) => Math.abs(wrap(Math.atan2(f.position.x - from.x, f.position.z - from.z) - aimYaw));
  const dist = (f: T) => Math.hypot(f.position.x - from.x, f.position.z - from.z);
  if (current && foes.includes(current) && dist(current) <= range + 1 && off(current) <= halfAngle * 1.6) return current;
  let best: T | null = null;
  let bestCost = Infinity;
  for (const f of foes) {
    const d = dist(f), a = off(f);
    if (d > range || a > halfAngle) continue;
    const cost = 0.6 * (a / halfAngle) + 0.4 * (d / range);
    if (cost < bestCost) { bestCost = cost; best = f; }
  }
  return best;
}

/** Turns `facing` toward `toward` by at most `rate` radians a second. */
export function turnAt(facing: number, toward: number, rate: number, dt: number): number {
  const d = wrap(toward - facing);
  const step = rate * dt;
  return Math.abs(d) <= step ? toward : facing + Math.sign(d) * step;
}

/**
 * How far to close on a foe this step: what is left to the stand-off distance, spread over the time left before the
 * blow lands, no faster than `maxSpeed`. Nothing when already close or when the foe is out of gliding range.
 */
export function closeStep(distance: number, standoff: number, untilHit: number, dt: number, maxSpeed = 6, maxRange = 3.8): number {
  const gap = distance - standoff;
  if (gap <= 0.05 || distance > maxRange) return 0;
  const speed = Math.min(maxSpeed, gap / Math.max(dt, untilHit));
  return Math.min(gap, speed * dt);
}
