/**
 * The hero's bending between moves: the combo meter, chains of bending moves,
 * the AQUES waterskin and the shards a Hush carries for Shard Sparks.
 */

import { Vector3 } from 'three';
import balance from '../../shared/balance.json';
import { CHAIN_WINDOW as SHARED_CHAIN_WINDOW, createCombatRules, MARK_RULES, type BendMoveId, type CombatBalance, type Kit } from '../../shared/src/index.js';

const rules = createCombatRules(balance.combat as unknown as CombatBalance);
const skin = balance.combat.waterskin;
/** Seconds after a bending move during which the next one counts as a chain link: the same window the server's meter uses. */
const CHAIN_WINDOW = SHARED_CHAIN_WINDOW;

export type BendRefusal = 'no_water' | 'cooldown' | 'tier' | 'hush' | 'no_shards';
export type BendStart =
  | { readonly go: true; readonly chained: boolean; readonly strength: number; readonly link: number; readonly fromSkin: boolean; readonly free?: boolean }
  | { readonly go: false; readonly why: BendRefusal };

export class BendState {
  meter = 0;
  /** Seconds since the hero last landed a hit, parried or blocked. */
  private idle = 99;
  private sinceBend = 99;
  private link = 0;
  waterskin = skin.charges;
  shards: number;
  private refill = 0;
  /** Moves with charges (AURA's Wind Step): uses left, and seconds until the next comes back. */
  charges = 0;
  private recharge = 0;

  /** Seconds the hero's freshest mark has left on a foe; the burst move is primed while it lasts. */
  private primed = 0;

  /** Moon tide: set under a full moon. The +300% damage edge is applied once, in the shared checkHit. */
  isFullMoon = false;
  /** Environment with ambient water (rain, canals, river): water is infinite and reusable. */
  hasWaterEnvironment = false;
  /** Special technique toggles */
  windskiffActive = false;
  lightningReady = false;
  stonehearingActive = false;
  stonehearingCooldown = 0;

  constructor(
    public kit: Kit,
    public tier = 5,
    private readonly sources: () => readonly Vector3[] = () => [],
    private readonly wellspringSources: () => readonly Vector3[] = () => []
  ) {
    this.shards = kit.hush ? balance.combat.shardSpark.testShards : 0;
    this.charges = this.maxCharges;
  }

  private get maxCharges(): number { return this.kit.hush ? 0 : rules.moveFor('dash_strike', this.kit).charges ?? 0; }

  get max(): number { return rules.meter.max; }
  /** Below this, bending is weaker and chains are closed. */
  get weakBelow(): number { return rules.meter.weakBelow; }

  /**
   * Whether a water source is within reach of this spot.
   * If in a water-rich environment (wet terrain, rain, canals), water is everywhere.
   */
  nearWater(at: Vector3): boolean {
    if (this.hasWaterEnvironment) return true;
    return this.sources().some(s => Math.hypot(s.x - at.x, s.z - at.z) <= skin.sourceRadius);
  }

  /**
   * Whether wellspring water (Wellspring only found in the AQUES nation) is within reach.
   */
  nearWellspring(at: Vector3): boolean {
    return this.wellspringSources().some(s => Math.hypot(s.x - at.x, s.z - at.z) <= skin.sourceRadius * 1.5);
  }

  /** Quality of water used for healing: waterskin, natural water, or wellspring water. */
  healingQuality(at: Vector3): 'waterskin' | 'natural' | 'wellspring' {
    if (this.nearWellspring(at)) return 'wellspring';
    if (this.nearWater(at)) return 'natural';
    return 'waterskin';
  }

  /** Healing scale based on water quality: Wellspring water gives the purest, most potent restoration. */
  healingMultiplier(at: Vector3): number {
    const quality = this.healingQuality(at);
    if (quality === 'wellspring') return 2.5; // +150% healing from wellspring water
    if (quality === 'natural') return 1.5; // +50% healing from natural standing water
    return 1.0;
  }

  /** Per frame: the meter drains when idle, and standing at water refills the waterskin. */
  tick(delta: number, at: Vector3): void {
    this.idle += delta;
    this.sinceBend += delta;
    this.primed = Math.max(0, this.primed - delta);
    if (this.stonehearingCooldown > 0) this.stonehearingCooldown -= delta;
    this.meter = rules.meterDrain(this.meter, this.idle, delta);
    if (this.charges < this.maxCharges && (this.recharge -= delta) <= 0) {
      this.charges += 1;
      this.recharge = rules.moveFor('dash_strike', this.kit).cooldownSeconds;
    }
    const refillMultiplier = (this.kit.element === 'AQUES' && this.isFullMoon) ? 2.0 : 1.0;
    if (this.kit.element === 'AQUES' && this.waterskin < skin.charges && this.nearWater(at)) {
      this.refill += delta * refillMultiplier;
      if (this.refill >= skin.refillSeconds) { this.refill = 0; this.waterskin = skin.charges; }
    } else {
      this.refill = 0;
    }
  }

  gain(event: 'hit' | 'parry' | 'blocked'): void {
    this.meter = rules.meterGain(this.meter, event);
    this.idle = 0;
  }

  /** A bend shot left its mark on a foe: the element's burst move is primed for the mark's life. */
  noteMark(): void { this.primed = rules.marks.seconds; }
  /** A burst spent the mark. */
  spendMark(): void { this.primed = 0; }

  /**
   * While a mark is live: what the foe is left as and the move that sets it off, for the HUD.
   * The burst itself is judged where the blow lands, from the marks the fight (or the server) holds.
   */
  get primedBurst(): { mark: string; move: string; burst: string } | null {
    if (this.primed <= 0 || this.kit.hush) return null;
    const rule = MARK_RULES[this.kit.element];
    const shot = rules.moveFor(rule.by, this.kit).name ?? rule.by;
    const move = rules.moveFor(rule.burst, this.kit).name ?? rule.burst;
    return { mark: `${shot} mark`, move, burst: `${move} burst` };
  }

  /**
   * A burst move chained straight into a live mark costs the meter less than any other chain link:
   * the mark already did half the work. Returns the chain or null, as chainBend does.
   */
  private chainFor(move: BendMoveId): { meter: number; damageScale: number } | null {
    const burst = this.primed > 0 && MARK_RULES[this.kit.element].burst === move;
    return rules.chainBend(this.meter, this.link + 1, this.tier, burst);
  }

  /** Toggle the Windskiff technique for AURA benders. */
  toggleWindskiff(): boolean {
    if (this.kit.element !== 'AURA' || this.kit.hush) {
      this.windskiffActive = false;
      return false;
    }
    this.windskiffActive = !this.windskiffActive;
    return this.windskiffActive;
  }

  /** Trigger Stonehearing for TERRA benders. */
  triggerStonehearing(): boolean {
    if (this.kit.element !== 'TERRA' || this.kit.hush) return false;
    this.stonehearingActive = true;
    this.stonehearingCooldown = 4.0;
    return true;
  }

  /**
   * Asked when a bending move is pressed. `ready` says whether its cooldown is over.
   * Inside the chain window a move can skip its cooldown by paying for a link from the meter.
   * In a place with water, water is infinite and reusable: it never depletes.
   */
  begin(move: BendMoveId, ready: boolean, at: Vector3): BendStart {
    if (this.kit.hush) return { go: false, why: 'hush' };
    if (!rules.tierAllows(move, this.tier)) return { go: false, why: 'tier' };
    let fromSkin = false;
    const waterPresent = this.nearWater(at);
    if (this.kit.element === 'AQUES' && move !== 'dash_strike' && !waterPresent) {
      if (this.waterskin <= 0) return { go: false, why: 'no_water' };
      fromSkin = true;
    }
    const tierScale = rules.tierBendScale(this.tier);
    if (move === 'dash_strike' && this.maxCharges > 0) {
      if (this.charges <= 0) return { go: false, why: 'cooldown' };
      if (this.charges === this.maxCharges) this.recharge = rules.moveFor('dash_strike', this.kit).cooldownSeconds;
      this.charges -= 1;
      this.sinceBend = 0;
      return { go: true, chained: false, strength: tierScale, link: this.link, fromSkin: false, free: true };
    }
    // A primed burst may chain for as long as the mark lasts, not only inside the usual chain window.
    const primedBurst = this.primed > 0 && MARK_RULES[this.kit.element].burst === move;
    const chaining = (this.sinceBend <= CHAIN_WINDOW || primedBurst) && move !== 'ultimate';
    if (chaining) {
      const chain = this.chainFor(move);
      if (chain) {
        this.meter = chain.meter;
        this.link += 1;
        return this.started(true, chain.damageScale * tierScale, fromSkin);
      }
    }
    if (!ready) return { go: false, why: 'cooldown' };
    this.link = 0;
    const spent = rules.spendBend(this.meter, move);
    this.meter = spent.meter;
    return this.started(false, spent.strength * tierScale, fromSkin);
  }

  /** A Hush throwing a spark spends one shard. */
  spark(ready: boolean): BendStart {
    if (!this.kit.hush) return { go: false, why: 'hush' };
    if (this.shards <= 0) return { go: false, why: 'no_shards' };
    if (!ready) return { go: false, why: 'cooldown' };
    this.shards -= 1;
    return { go: true, chained: false, strength: 1, link: 0, fromSkin: false };
  }

  private started(chained: boolean, strength: number, fromSkin: boolean): BendStart {
    if (fromSkin) this.waterskin -= 1;
    this.sinceBend = 0;
    return { go: true, chained, strength, link: this.link, fromSkin };
  }

  /** A new element or role: the Hush get their test shards, everyone a full waterskin. */
  setKit(kit: Kit): void {
    this.kit = kit;
    this.reset();
  }

  reset(): void {
    this.meter = 0;
    this.link = 0;
    this.sinceBend = 99;
    this.waterskin = skin.charges;
    this.shards = this.kit.hush ? balance.combat.shardSpark.testShards : 0;
    this.charges = this.maxCharges;
    this.recharge = 0;
    this.primed = 0;
    this.windskiffActive = false;
    this.stonehearingActive = false;
  }
}
