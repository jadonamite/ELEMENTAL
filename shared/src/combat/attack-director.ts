/**
 * Who in a group fight may attack the hero, and where the rest stand while they wait.
 *
 * Turns are handed out one at a time with a pause between them. When enough foes are fighting, a second turn
 * may run alongside the first, but only from a clearly different side, so the hero can read both swings.
 * Every fighting foe is given a place on an even ring around the hero, in the order they already stand.
 */

const TAU = Math.PI * 2;
const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** What the director reads from one foe each step. */
export interface Contender {
  /** Bearing of the foe around the hero, `atan2(dx, dz)` of foe minus hero. */
  readonly bearing: number;
  /** Swinging or casting now. */
  readonly attacking: boolean;
  /** Could start an attack if given the turn (recovered, off cooldown). */
  readonly ready: boolean;
}

export interface DirectorTuning {
  /** Most foes holding a turn at once. */
  readonly groupMaxAttackers: number;
  /** Fighting foes needed before a second turn is handed out. */
  readonly groupPairFrom: number;
  /** Least angle around the hero between two foes holding turns (radians). */
  readonly groupPairAngle: number;
  /** Seconds between one turn being handed out or ending and the next being handed out. */
  readonly groupAttackGap: number;
  /** Seconds a foe may hold a turn without starting its attack before the turn passes on. */
  readonly groupClaimSeconds: number;
}

/**
 * Evenly spaced places around the hero, one for each bearing, returned in the order given. Foes keep their
 * order around the ring, and the ring is turned to sit as close as it can to where they already stand.
 */
export function ringSlots(bearings: readonly number[]): number[] {
  const n = bearings.length;
  if (n === 0) return [];
  if (n === 1) return [wrap(bearings[0]!)];
  const order = bearings.map((b, i) => ({ b: wrap(b), i })).sort((p, q) => p.b - q.b);
  let s = 0, c = 0;
  order.forEach(({ b }, k) => { s += Math.sin(b - (TAU * k) / n); c += Math.cos(b - (TAU * k) / n); });
  const turn = Math.atan2(s, c);
  const slots = new Array<number>(n);
  order.forEach(({ i }, k) => { slots[i] = wrap(turn + (TAU * k) / n); });
  return slots;
}

export class AttackDirector<T> {
  /** Foes holding a turn, with seconds held and whether their attack has started. */
  private readonly turns = new Map<T, { held: number; started: boolean }>();
  /** Seconds each fighting foe has gone without a turn; the longest wait goes next. */
  private readonly waited = new Map<T, number>();
  private gap = 0;

  constructor(private readonly tuning: DirectorTuning) {}

  /** True while `foe` holds a turn. */
  may(foe: T): boolean { return this.turns.has(foe); }

  /** Foes holding a turn now. */
  get attackers(): T[] { return [...this.turns.keys()]; }

  /**
   * One step. `fighting` holds every foe in the fight now; a turn held by anyone else ends. A turn also ends
   * when its attack finishes or is cut short, or when it is never started in time.
   */
  step(dt: number, fighting: ReadonlyMap<T, Contender>): void {
    for (const [foe, turn] of this.turns) {
      const c = fighting.get(foe);
      if (!c) { this.end(foe); continue; }
      turn.held += dt;
      if (c.attacking) turn.started = true;
      else if (turn.started || turn.held >= this.tuning.groupClaimSeconds || this.crowds(foe, c, fighting)) this.end(foe);
    }
    for (const foe of this.waited.keys()) if (!fighting.has(foe)) this.waited.delete(foe);
    for (const foe of fighting.keys()) if (!this.turns.has(foe)) this.waited.set(foe, (this.waited.get(foe) ?? 0) + dt);
    this.gap = Math.max(0, this.gap - dt);
    if (this.gap > 0) return;
    const most = fighting.size >= this.tuning.groupPairFrom ? this.tuning.groupMaxAttackers : 1;
    if (this.turns.size >= most) return;
    const taken = [...this.turns.keys()].map(foe => fighting.get(foe)!.bearing);
    let next: T | null = null, longest = -1;
    for (const [foe, c] of fighting) {
      if (this.turns.has(foe) || !c.ready || c.attacking) continue;
      if (taken.some(b => Math.abs(wrap(c.bearing - b)) < this.tuning.groupPairAngle)) continue;
      const w = this.waited.get(foe) ?? 0;
      if (w > longest) { longest = w; next = foe; }
    }
    if (next === null) return;
    this.turns.set(next, { held: 0, started: false });
    this.waited.set(next, 0);
    this.gap = this.tuning.groupAttackGap;
  }

  /** Forget every turn (the hero fell, the fight was cleared). */
  clear(): void {
    this.turns.clear();
    this.waited.clear();
    this.gap = 0;
  }

  /** True when `foe`, not yet swinging, has come round onto the same side as a foe given its turn earlier. */
  private crowds(foe: T, c: Contender, fighting: ReadonlyMap<T, Contender>): boolean {
    for (const other of this.turns.keys()) {
      if (other === foe) return false;
      const o = fighting.get(other);
      if (o && Math.abs(wrap(c.bearing - o.bearing)) < this.tuning.groupPairAngle) return true;
    }
    return false;
  }

  private end(foe: T): void {
    this.turns.delete(foe);
    this.waited.set(foe, 0);
    this.gap = Math.max(this.gap, this.tuning.groupAttackGap);
  }
}
