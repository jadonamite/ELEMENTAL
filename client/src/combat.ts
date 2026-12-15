import balance from '../../shared/balance.json';
import type { AnimationPlayer } from './anim/index.js';
import { SWORD_WEAPON, type WeaponSlotData } from './weapon.js';
import { ELEMENT_CLIPS } from './element-moves.js';
import type { StrikeLimb } from './anim/strike-limb.js';
import { rootVelocity, type RootMotion } from './anim/root-motion.js';
import { MARK_RULES, createCombatRules, type CombatBalance, type Kit, type Element, type FinishKind, type Weapon } from '../../shared/src/index.js';

/** Moves every style maps the same way: bending slots, the ultimate and the Hush spark. */
const sharedOpeners: Partial<Record<CombatAction, string>> = {
  uppercut: 'uppercut', ground_pound: 'ground_pound', dash: 'dash_strike', ultimate: 'ultimate', spark: 'shard_spark',
};

/** What the player asked for this frame. */
export type CombatAction = 'light' | 'heavy' | 'uppercut' | 'ground_pound' | 'dash' | 'ultimate' | 'spark' | 'dodge';
export type FightingStyle = 'weapon' | 'bare_hands' | 'legs' | 'bending';
export type StrikingLimb = 'blade' | 'hand_r' | 'hand_l' | 'foot_r' | 'foot_l' | 'projectile' | 'area';

/** What judges a move: the blade, a hand or foot, a thrown projectile, or an area round the body. */
export type StrikeKind = 'blade' | 'limb' | 'projectile' | 'area';

export function strikeKind(move: string | null, style: FightingStyle = 'weapon'): StrikeKind {
  if (!move) return style === 'weapon' ? 'blade' : 'limb';
  if (move === 'ultimate') return 'area';
  if (move === 'shard_spark') return 'projectile';
  if (style === 'bare_hands') return move === 'ground_pound' ? 'area' : 'limb';
  if (style === 'legs') return move === 'ground_pound' ? 'area' : 'limb';
  if (style === 'bending') {
    // Every press of the palm chain casts from the hands.
    if (move.startsWith('bend_palm')) return 'projectile';
    // The dash carries the body itself into the target, so it is judged around the body.
    return 'area';
  }
  if (move.startsWith('bare_')) return 'limb';
  if (move.startsWith('bend_palm')) return 'projectile';
  if (move === 'bend_sweep' || move === 'ground_pound') return 'area';
  return 'blade';
}

interface MoveSpec { clip: string; next?: string; lunge: number; speed: number }

const finishRules = createCombatRules(balance.combat as unknown as CombatBalance);
const weaponTable = balance.combat.weapons as unknown as Record<Weapon, Record<string, { finish?: FinishKind; clip?: string }>>;
const elementTable = balance.combat.elements as unknown as Record<Element, Record<string, { clip?: string }>>;
/** What the HUD calls the last blow of a chain. Chain blows have no names of their own until the lore gives them some. */
export const FINISH_WORDS: Readonly<Record<FinishKind, string>> = { knockback: 'Knockback', knockdown: 'Knockdown', launch: 'Launcher' };

/** The presses of each chain, in order. */
export const LIGHT_CHAIN = ['light_1', 'light_2', 'light_3', 'light_4', 'light_5'] as const;
export const HEAVY_CHAIN = ['heavy_1', 'heavy_2', 'heavy_3', 'heavy_4'] as const;
export const THROW_CHAIN = ['bend_palm', 'bend_palm_2', 'bend_palm_3', 'bend_palm_4'] as const;

/** Which press of its chain a move is (1-based), or 0 when it is in no chain. */
export function pressOf(move: string | null): number {
  if (!move) return 0;
  for (const chain of [LIGHT_CHAIN, HEAVY_CHAIN, THROW_CHAIN] as readonly (readonly string[])[]) {
    const i = chain.indexOf(move);
    if (i >= 0) return i + 1;
  }
  return 0;
}

/** What the last blow of a weapon chain does and its words on screen, or null for any other blow. */
export function finisherOf(move: string | null, weapon: Weapon): { kind: FinishKind; name: string } | null {
  if (!move) return null;
  const kind = weaponTable[weapon]?.[move]?.finish;
  return kind ? { kind, name: FINISH_WORDS[kind] } : null;
}

/** The clip a weapon or throw press plays for this weapon and element, or null when the move has none of its own. */
export function chainClip(move: string, weapon: Weapon, element: Element): string | null {
  return weaponTable[weapon]?.[move]?.clip ?? (move.startsWith('bend_palm') ? elementTable[element]?.[move]?.clip ?? null : null);
}

/** On-screen words for a mark or burst, made of the element's own move names (marks and bursts have none of their own). */
export function comboWords(kind: 'marked' | 'burst', rule: { by: string; burst: string }, kit: Kit): string {
  const name = (move: string) => (finishRules.moveFor(move as never, kit).name as string | undefined) ?? move;
  return kind === 'burst' ? `${name(rule.burst)} burst` : `${name(rule.by)} mark`;
}

/** The clip an element's burst plays when its burst move sets off a live mark. */
export const burstClip = (element: Element): string => `burst_${element}`;
/** Unarmed clips for the moves both styles share. */
const bareClips: Record<string, string> = { uppercut: 'punch_uppercut', dash_strike: 'punch_combo', ground_pound: 'ground_pound' };
const tuning = balance.combat;
const moves = tuning.moves as Record<string, MoveSpec>;

/**
 * Move state: one move at a time, light and heavy presses chain into
 * combos inside a window near the end of the current move, and block is held.
 * Weapon moves and combo sequences are completely data-driven by the equipped WeaponSlotData.
 */
export class Combat {
  private move: string | null = null;
  /** The clip the current move is playing. */
  private clipName: string | null = null;
  private elapsed = 0;
  private length = 0;
  private queued: string | null = null;
  private clock = 0;
  private style: FightingStyle = 'weapon';
  private weapon: WeaponSlotData = SWORD_WEAPON;
  /** Picks the element's own clips for its bending moves. */
  element: Element = 'IGNIS';
  /** The weapon the rules judge the hero by; it picks each finisher's motion. */
  kitWeapon: Weapon = 'sword';
  /** Whether a live mark waits for this element's burst move: then the move plays the burst's own clip. */
  primedBurst: () => boolean = () => false;
  /** Clips that carry the body themselves, and the body's size against the clip rig. */
  rootMotion: RootMotion = new Map();
  /** Seconds into each clip its blow lands; the next press of a chain may start just after. */
  hitTimes: ReadonlyMap<string, number> = new Map();
  bodyScale = 1;
  private guarding = false;
  private guardSince = 0;
  /** Counts swings, so each one can strike a given target at most once. */
  swing = 0;
  /** Game time in seconds when the current swing started. */
  swingAt = 0;

  /** `ready` says whether a move is off cooldown; `onStart` records its cooldown immediately. */
  constructor(
    private readonly anim: AnimationPlayer,
    private readonly ready: (move: string) => boolean = () => true,
    private readonly onStart?: (move: string, swingAt: number) => void,
    weapon: WeaponSlotData = SWORD_WEAPON,
    /** Which hand or foot a clip strikes with (the hero reads it from the clip). */
    private readonly limbOf: (clip: string) => StrikeLimb | null = () => null,
  ) {
    this.weapon = weapon;
  }

  /** Held block; raising it starts the parry timer. */
  get blocking(): boolean { return this.guarding; }
  set blocking(on: boolean) {
    if (on && !this.guarding) this.guardSince = this.clock;
    // Raising the guard cancels a blow at any point, and with it the chain.
    if (on && this.cancellable) { this.move = null; this.clipName = null; this.queued = null; }
    this.guarding = on;
  }
  /** Seconds the guard has been up, or Infinity when it is down. */
  get blockAge(): number { return this.guarding ? this.clock - this.guardSince : Infinity; }

  /** The active fighting style: weapon, bare_hands, or bending. */
  get fightingStyle(): FightingStyle { return this.style; }
  setStyle(style: FightingStyle): void { this.style = style; }

  /** Active weapon slot data and reach. */
  get weaponData(): WeaponSlotData { return this.weapon; }
  get weaponReach(): number { return this.weapon.reach; }
  setWeapon(weapon: WeaponSlotData): void { this.weapon = weapon; }

  /** The limb or projectile responsible for the current move's impact; a hand or foot is read from the clip. */
  get strikingLimb(): StrikingLimb {
    const kind = strikeKind(this.move, this.style);
    if (kind !== 'limb') return kind;
    return (this.clipName && this.limbOf(this.clipName)) || 'hand_r';
  }

  /** The hand a thrown move leaves from: the one the clip throws with, the right by default. */
  get castingHand(): 'hand_r' | 'hand_l' {
    return this.clipName && this.limbOf(this.clipName) === 'hand_l' ? 'hand_l' : 'hand_r';
  }

  /** Whether the current move is a blow the guard or a dodge may cut short (not a flinch, a fall or a dodge). */
  get cancellable(): boolean { return !!this.move && this.move !== 'hit' && this.move !== 'death' && this.move !== 'dodge'; }

  /** The move playing now, or null while the hero is free to walk. */
  get current(): string | null { return this.move; }

  /** The clip playing now, and how far into it in the clip's own seconds. */
  get clip(): string | null { return this.clipName; }
  get elapsedClip(): number { return this.move ? this.elapsed * moves[this.move]!.speed : 0; }

  /** How far through the current move, 0 to 1. */
  get progress(): number { return this.move && this.length > 0 ? this.elapsed / this.length : 0; }

  /** True while the blade or limb can connect. */
  /** True once the current clip reaches its release (or hit) moment; a clip with no known moment releases as it starts striking. */
  get released(): boolean {
    if (!this.move) return false;
    const hit = this.clipName ? this.hitTimes.get(this.clipName) : undefined;
    return hit === undefined ? this.striking : this.elapsed >= hit / moves[this.move]!.speed;
  }

  get striking(): boolean {
    if (!this.move || this.move === 'dodge' || this.move === 'hit' || this.move === 'death') return false;
    // A clip that knows when its blow lands is live around that moment; any other, over the usual share of the move.
    const hit = this.clipName ? this.hitTimes.get(this.clipName) : undefined;
    if (hit !== undefined) {
      const at = hit / moves[this.move]!.speed;
      return this.elapsed >= at - tuning.hitLead && this.elapsed <= at + tuning.chainAfterHit;
    }
    const [start, end] = tuning.activeWindow as [number, number];
    return this.progress >= start && this.progress <= end;
  }

  /** Whether the running dodge found open ground; a cornered dodge is short and only briefly safe. */
  dodgeOpen = true;

  /** True during the dodge's invulnerable frames: nearly all of it in the open, a sliver when cornered. */
  get invulnerable(): boolean {
    const [start, end] = (this.dodgeOpen ? tuning.dodgeOpenInvulnerable : tuning.dodgeInvulnerable) as [number, number];
    // AURA's Wind Step is a dash with no opening at all.
    if (this.move === 'dash_strike' && this.element === 'AURA') return true;
    return this.move === 'dodge' && this.progress >= start && this.progress <= end;
  }

  /** Interrupt whatever is playing with a reaction such as `hit` or `death`. */
  react(name: 'hit' | 'death'): void { this.start(name); }

  /**
   * How the current clip carries the body (m/s along its facing and to its left), or null when the clip has no
   * root motion and the move's lunge applies instead.
   */
  drive(delta: number): { forward: number; side: number } | null {
    const track = this.clipName ? this.rootMotion.get(this.clipName) : undefined;
    if (!track || !this.move) return null;
    const speed = moves[this.move]!.speed;
    const t = this.elapsed * speed;
    return rootVelocity(track, t, t + delta * speed, this.bodyScale * speed);
  }

  /** Forward speed in m/s the current move carries the hero, or 0. */
  get lunge(): number {
    if (!this.move) return 0;
    if (this.clipName && this.rootMotion.has(this.clipName)) return 0;
    // Lunges only during the first part of a move, so recoveries stay planted.
    if (this.elapsed >= this.length * tuning.lungeFraction) return 0;
    const lunge = moves[this.move]!.lunge;
    return this.move === 'dodge' && !this.dodgeOpen ? lunge * tuning.dodgeCorneredLunge : lunge;
  }

  press(action: CombatAction): boolean {
    if (this.move === 'death') return false;
    // Dodge always answers at once: it cancels attacks, flinches and the guard.
    if (action === 'dodge') {
      if (this.move === 'dodge' || !this.ready('dodge')) return false;
      this.blocking = false;
      this.start('dodge');
      return true;
    }
    if (this.move === 'hit' || this.blocking) return false;
    if (!this.move) {
      let openerMove: string | undefined = action === 'ultimate' || action === 'spark' || action === 'dash' ? sharedOpeners[action] : undefined;
      if (openerMove) { /* same in every style */ } else if (this.style === 'weapon') {
        if (action === 'light') openerMove = this.weapon.moves.light[0] ?? 'light_1';
        else if (action === 'heavy') openerMove = this.weapon.moves.heavy[0] ?? 'heavy_1';
        else if (action === 'uppercut') openerMove = this.weapon.moves.uppercut ?? 'uppercut';
        else if (action === 'ground_pound') openerMove = this.weapon.moves.ground_pound ?? 'ground_pound';
        else if (action === 'dash') openerMove = this.weapon.moves.dash ?? 'dash_strike';
      } else if (this.style === 'bare_hands') {
        if (action === 'light') openerMove = 'bare_light_1';
        else if (action === 'heavy') openerMove = 'bare_heavy_1';
        else if (action === 'uppercut') openerMove = 'uppercut';
        else if (action === 'ground_pound') openerMove = 'ground_pound';
        else if (action === 'dash') openerMove = 'dash_strike';
      } else if (this.style === 'legs') {
        if (action === 'light') openerMove = 'leg_light_1';
        else if (action === 'heavy') openerMove = 'leg_heavy_1';
        else if (action === 'uppercut') openerMove = 'uppercut';
        else if (action === 'ground_pound') openerMove = 'ground_pound';
        else if (action === 'dash') openerMove = 'dash_strike';
      } else if (this.style === 'bending') {
        if (action === 'light') openerMove = 'bend_palm';
        else if (action === 'heavy') openerMove = 'bend_sweep';
        else if (action === 'uppercut') openerMove = 'uppercut';
        else if (action === 'ground_pound') openerMove = 'ground_pound';
        else if (action === 'dash') openerMove = 'dash_strike';
      }
      if (!openerMove || !this.ready(openerMove)) return false;
      this.start(openerMove);
      return true;
    }
    // One buffered press: it may come any time during the blow and plays once the blow has landed.
    if (this.queued) return false;
    const next = this.chainNext(action);
    if (next && this.ready(next)) { this.queued = next; return true; }
    return false;
  }

  /**
   * The move a press of `action` leads to from the current one: the next blow of the same chain, or the first blow of
   * the other button's chain. Null when the chain is spent or the press does not chain from here.
   */
  private chainNext(action: CombatAction): string | null {
    const move = this.move!;
    const follow = (chain: readonly string[]): string | null => {
      const i = chain.indexOf(move);
      return i >= 0 ? chain[i + 1] ?? null : null;
    };
    if (this.style === 'weapon') {
      const light = this.weapon.moves.light, heavy = this.weapon.moves.heavy;
      if (action === 'light') return light.includes(move) ? follow(light) : heavy.includes(move) ? light[0] ?? null : null;
      if (action === 'heavy') return heavy.includes(move) ? follow(heavy) : light.includes(move) ? heavy[0] ?? null : null;
      return null;
    }
    if (this.style === 'bending') return action === 'light' ? follow(THROW_CHAIN) : null;
    if (this.style === 'bare_hands') return action === 'light' ? follow(['bare_light_1', 'bare_light_2', 'bare_light_3']) : null;
    if (this.style === 'legs') {
      if (action === 'light') return move === 'leg_light_2' ? 'leg_heavy_1' : follow(['leg_light_1', 'leg_light_2']);
      if (action === 'heavy') return move === 'leg_light_1' || move === 'leg_light_2' ? 'leg_heavy_1' : null;
    }
    return null;
  }

  /** Whether `next` is the blow right after `move` in one of the weapon's chains (the pair the clips are joined for). */
  private follows(move: string, next: string): boolean {
    if (this.style !== 'weapon') return false;
    for (const chain of [this.weapon.moves.light, this.weapon.moves.heavy]) {
      const i = chain.indexOf(move);
      if (i >= 0 && chain[i + 1] === next) return true;
    }
    return false;
  }

  /** How far the current clip's blow lands off the body's facing (radians); 0 for any clip that strikes straight ahead. */
  /** Seconds left before the current blow lands (or its cast leaves the hand), or null when the clip has no known moment. */
  get untilHit(): number | null {
    const hit = this.move && this.clipName ? this.hitTimes.get(this.clipName) : undefined;
    return hit === undefined ? null : hit / moves[this.move!]!.speed - this.elapsed;
  }

  get aim(): number { return (this.clipName && this.rootMotion.get(this.clipName)?.aim) || 0; }

  /** Where the current clip's blow lands, measured from where it began (metres), when known. */
  get reach(): number | undefined { return (this.clipName && this.rootMotion.get(this.clipName)?.reach) || undefined; }

  /** Seconds into the current move when a buffered press may cut in: just after its blow lands. */
  private get opensAt(): number {
    const hit = this.clipName ? this.hitTimes.get(this.clipName) : undefined;
    const speed = this.move ? moves[this.move]!.speed : 1;
    // The next blow of the same chain leaves at the frame measured to meet its entry pose.
    const exit = this.queued && this.follows(this.move!, this.queued) && this.clipName ? this.rootMotion.get(this.clipName)?.exitAt : undefined;
    if (exit !== undefined) return Math.min(this.length, exit / speed);
    if (hit !== undefined) return Math.min(this.length, (hit + tuning.chainAfterHit) / speed);
    return this.length * (1 - tuning.comboWindow);
  }

  /** Advance the current move; returns true on the frame a move starts. */
  /** Seconds the current clip stays held at its release pose (a fire jet pouring), and how slowly it drifts meanwhile. */
  private holdLeft = 0;
  private static readonly HOLD_DRIFT = 0.06;
  /** After a hold, the rest of the clip (its own lingering pose and recovery) plays this much faster. */
  private static readonly AFTER_HOLD = 3.5;
  private hurry = 1;

  /** Holds the current move at its release pose for `seconds` (the arm stays out while fire pours), then lets it finish. */
  hold(seconds: number): void {
    if (!this.move || !this.clipName) return;
    this.holdLeft = seconds;
    this.anim.setSpeed(this.clipName, moves[this.move]!.speed * Combat.HOLD_DRIFT);
  }

  /** True while the current move is held at its release pose. */
  get holding(): boolean { return this.holdLeft > 0; }

  update(delta: number): boolean {
    this.clock += delta;
    if (!this.move) return false;
    if (this.holdLeft > 0) {
      this.holdLeft -= delta;
      this.elapsed += delta * Combat.HOLD_DRIFT;
      if (this.holdLeft > 0) return false;
      this.hurry = Combat.AFTER_HOLD;
      if (this.clipName) this.anim.setSpeed(this.clipName, moves[this.move]!.speed * this.hurry);
      // A press made during the pour goes the moment it ends.
      if (this.queued && this.ready(this.queued)) { this.start(this.queued); return true; }
      return false;
    }
    this.elapsed += delta * this.hurry;
    // A buffered chain press cuts in once the blow has landed, skipping the recovery.
    if (this.queued && this.elapsed >= this.opensAt && this.ready(this.queued)) { this.start(this.queued); return true; }
    // Death holds its last pose until the hero respawns.
    if (this.elapsed < this.length || this.move === 'death') return false;
    const next = this.queued;
    if (next && this.ready(next)) { this.start(next); return true; }
    this.move = null;
    this.clipName = null;
    this.queued = null;
    return false;
  }

  /** Clear a held death pose. */
  reset(): void { this.move = null; this.clipName = null; this.queued = null; this.holdLeft = 0; }

  private start(name: string): void {
    const spec = moves[name]!;
    // Bending moves play the element's own clips; without a weapon the shared moves use unarmed ones.
    const own = name.startsWith('bend_') || name === 'dash_strike' || name === 'ultimate' || this.style !== 'weapon'
      ? ELEMENT_CLIPS[this.element][name] : undefined;
    const chained = this.style === 'weapon' || name.startsWith('bend_palm') ? chainClip(name, this.kitWeapon, this.element) : null;
    const burst = this.style !== 'weapon' && MARK_RULES[this.element].burst === name && this.primedBurst();
    const wanted = chained ?? (burst ? burstClip(this.element) : own ?? (this.style !== 'weapon' ? (bareClips[name] ?? spec.clip) : spec.clip));
    const clip = this.anim.hasClip(wanted) ? wanted : spec.clip;
    // A blow chained from the one before enters its clip where its pose meets the last one's, skipping its own windup.
    const joined = chained && this.move && this.follows(this.move, name) ? this.rootMotion.get(clip)?.enterAt : undefined;
    const from = joined ?? 0;
    this.holdLeft = 0;
    this.hurry = 1;
    this.move = name;
    this.clipName = clip;
    // Elapsed counts from the clip's start, so hit times and root motion read the clip's own seconds.
    this.elapsed = from / spec.speed;
    this.queued = null;
    this.swing++;
    this.swingAt = this.clock;
    this.length = this.anim.duration(clip) / spec.speed;
    this.anim.playOnce(clip, joined !== undefined ? tuning.chainFade : tuning.fade, from);
    this.anim.setSpeed(clip, spec.speed);
    this.onStart?.(name, this.swingAt);
  }
}
