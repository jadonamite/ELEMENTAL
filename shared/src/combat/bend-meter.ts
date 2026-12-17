import { MARK_RULES } from './marks.js';
import { BEND_MOVE_IDS, type BendMoveId, type Kit } from './types.js';
import type { createCombatRules } from './index.js';

type Rules = ReturnType<typeof createCombatRules>;

/** Seconds after a bending move during which the next one counts as a chain link. */
export const CHAIN_WINDOW = 1.1;

/** How a bending move started: chained (paid from the meter, so its cooldown is skipped) and how strong it hits. */
export interface BendStartRecord { chained: boolean; strength: number }

/**
 * The combo meter and bending chains as the server keeps them for one player, from what it sees itself: hits it
 * accepted, parries and blocks it judged, and the bending moves the player says they started. The same rules as the
 * browser's BendState (client/src/bend-state.ts), without the water, shards and other browser-only parts. It is what
 * lets the server pass `chained` and the bending strength to the hit check, never taken from a claim.
 */
export class BendMeter {
  meter = 0;
  /** Seconds since the player last landed a hit, parried or was blocked. */
  private idle = 99;
  /** When the last bending move started, server time. */
  private lastBendAt = -Infinity;
  private link = 0;
  /** Charges of a move that has them (AURA's Wind Step), and seconds until the next comes back. */
  private charges: number;
  private recharge = 0;
  /** Server time until which a mark the player left primes their element's burst. */
  private primedUntil = -Infinity;
  /** How each recent swing started, by swing number. */
  private readonly swings = new Map<number, BendStartRecord>();

  constructor(private readonly rules: Rules, private readonly kit: Kit) {
    this.charges = this.maxCharges;
  }

  private get maxCharges(): number { return this.kit.hush ? 0 : this.rules.moveFor('dash_strike', this.kit).charges ?? 0; }

  tick(dt: number): void {
    this.idle += dt;
    this.meter = this.rules.meterDrain(this.meter, this.idle, dt);
    if (this.charges < this.maxCharges && (this.recharge -= dt) <= 0) {
      this.charges += 1;
      this.recharge = this.rules.moveFor('dash_strike', this.kit).cooldownSeconds;
    }
  }

  gain(event: 'hit' | 'parry' | 'blocked'): void {
    this.meter = this.rules.meterGain(this.meter, event);
    this.idle = 0;
  }

  /** A blow landed with a mark or a burst: the burst is primed for the mark's life, or spent. */
  combo(kind: 'marked' | 'burst' | null, now: number): void {
    if (kind === 'marked') this.primedUntil = now + this.rules.marks.seconds;
    else if (kind === 'burst') this.primedUntil = -Infinity;
  }

  /** How swing `sw` of `move` started; worked out now (at `at`) if the player never said. Null for any other move. */
  swing(sw: number, move: string, at: number, tier: number): BendStartRecord | null {
    if (!(BEND_MOVE_IDS as readonly string[]).includes(move) || this.kit.hush) return null;
    return this.swings.get(sw) ?? this.start(sw, move as BendMoveId, at, tier);
  }

  /**
   * A bending move started at server time `at`. Inside the chain window (or while a mark primes the burst) it is a
   * chain link the meter pays for, so it skips its cooldown; otherwise it spends the meter as usual, weaker when low.
   */
  start(sw: number, move: BendMoveId, at: number, tier: number): BendStartRecord {
    const known = this.swings.get(sw);
    if (known) return known;
    const tierScale = this.rules.tierBendScale(tier);
    let record: BendStartRecord;
    if (move === 'dash_strike' && this.maxCharges > 0) {
      // A charge pays for it: it skips the cooldown while one is left.
      const free = this.charges > 0;
      if (free) {
        if (this.charges === this.maxCharges) this.recharge = this.rules.moveFor('dash_strike', this.kit).cooldownSeconds;
        this.charges -= 1;
      }
      record = { chained: free, strength: tierScale };
    } else {
      const primed = at <= this.primedUntil && MARK_RULES[this.kit.element].burst === move;
      const chain = (at - this.lastBendAt <= CHAIN_WINDOW || primed) && move !== 'ultimate'
        ? this.rules.chainBend(this.meter, this.link + 1, tier, primed) : null;
      if (chain) {
        this.meter = chain.meter;
        this.link += 1;
        record = { chained: true, strength: chain.damageScale * tierScale };
      } else {
        this.link = 0;
        const spent = this.rules.spendBend(this.meter, move);
        this.meter = spent.meter;
        record = { chained: false, strength: spent.strength * tierScale };
      }
    }
    this.lastBendAt = Math.max(this.lastBendAt, at);
    this.swings.set(sw, record);
    for (const key of this.swings.keys()) if (key < sw - 16) this.swings.delete(key);
    return record;
  }
}
