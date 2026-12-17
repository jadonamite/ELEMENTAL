import type RAPIER from '@dimforge/rapier3d-compat';
import balance from '../../balance.json' with { type: 'json' };
import type { FinishKind } from '../combat/types.js';
import type { Affliction } from './afflictions.js';
import { PoseHistory } from './history.js';
import { BODY, Mover, type MoveInput, type Rapier } from './mover.js';
import { answerBlow, FLIGHT_CLIP_SPEED, heightOf, sideOf, type Height, type Side, type Strike, type Weight } from './reactions.js';
import { UNKNOWN_CLIP_SECONDS, type KindTiming, type Swing, type Timings } from './timings.js';
import { bearing, copy, flatDistance, inFront, wrap, type Flat, type Vec3 } from './vec.js';

const tuning = balance.enemy;
/** Gravity multiplier while launched, so bodies arc up and drop instead of drifting. */
const AIR_GRAVITY = 2.4;
/** How close a challenger stands to the player while waiting for an answer. */
const CHALLENGE_STAND = 2.8;
/** A reaction starts on the frame the blow lands: the blend in is this short. */
const REACT_FADE = 0.05;
/** The standing get-up after a fall plays this much faster than the clip. */
const STAND_SPEED = 1.75;
/** How far from home a robber follows a player before it gives up, and how far it sees one, metres (the server's). */
export const LEASH = 30;
export const NOTICE = 12;

/**
 * How a robber fights. Brawlers use fists, the armed carry a sword or club, benders throw fire from range, husks are
 * the shambling dead, robbers are street outlaws, deserters are rogue soldiers. Numbers in balance.json `enemy.kinds`.
 */
export type RobberKind = 'brawler' | 'armed' | 'bender' | 'husk' | 'robber' | 'deserter';
export type KindTuning = {
  attacks: string[]; attackDamage: number; attackRange: number; attackSpeed: number;
  attackHitFraction: number; attackCooldown: number; walkSpeed: number; runSpeed: number;
  clipSpeeds: { walk: number; run: number }; weapons?: string[];
  element?: string; cast?: string; castSpeed?: number; castHitFraction?: number; castRange?: number;
  castMin?: number; castDamage?: number; castCooldown?: number; boltSpeed?: number;
  keepDistance?: number;
};
export const KINDS = tuning.kinds as Record<RobberKind, KindTuning>;

export type RobberState =
  | 'spawn' | 'idle' | 'challenge' | 'chase' | 'circle' | 'feint' | 'attack' | 'cast'
  | 'stagger' | 'standing' | 'flee' | 'return' | 'dead';

/** A player a robber may fight, as the room sees them now. */
export interface Quarry { id: string; position: Vec3; alive: boolean }

/** What happened to or by a robber this step, for the room to send and the browser to draw. */
export type RobberEvent =
  /** A real swing starts: the warning glow shows until `glowUntil`, the blow lands at `landsAt` (seconds in). */
  | { type: 'swing'; robber: string; clip: string; speed: number; length: number; glowUntil: number; landsAt: number; target: string }
  /** A fake swing: the wind-up of a swing that never comes, without the glow. */
  | { type: 'feint'; robber: string; clip: string; speed: number; length: number }
  /** A bender gathers a cast. */
  | { type: 'cast'; robber: string; clip: string; speed: number; length: number; landsAt: number; element: string }
  /** A robber's blow reached a player (melee, or a bolt that flew into them). */
  | { type: 'hit'; robber: string; target: string; damage: number; from: Vec3; element: string; bolt: boolean }
  /** A swing that would have landed was stopped by something solid between the two. */
  | { type: 'blocked'; robber: string; target: string; at: Vec3 }
  /** A blow the robber took, and how it answers it. */
  | {
    type: 'blow'; robber: string; move: string; by: string | null; damage: number; hp: number; fatal: boolean;
    side: Side; height: Height; weight: Weight; clip: string; speed: number; fade: number;
    knockdown: boolean; launch: boolean;
  }
  /** Stunned or parried: a swing or cast in progress is cancelled. */
  | { type: 'stagger'; robber: string; clip: string; speed: number; length: number; parried: boolean }
  /** Getting up off the ground after a knockdown or a fall. */
  | { type: 'getup'; robber: string; clip: string; speed: number; length: number }
  | { type: 'death'; robber: string; clip: string; speed: number; by: string | null }
  | { type: 'revive'; robber: string };

/** An event with the room's clock (seconds) when it happened, as rooms send them to the browser. */
export interface TimedRobberEvent { t: number; ev: RobberEvent }

/** What the robber needs from the fight that runs it. */
export interface RobberContext {
  readonly rapier: Rapier;
  readonly world: RAPIER.World;
  /** Filled: every clip and kind it may ask for is there (see `fillTimings`). */
  readonly timings: Timings;
  readonly rand: () => number;
  emit(event: RobberEvent): void;
}

export interface RobberSpawn {
  id: string;
  kind: RobberKind;
  /** Feet; y is the ground's height there. */
  x: number; y: number; z: number;
  maxHealth?: number;
  facing?: number;
  /** Where it lives, rests and walks back to; the spawn point when left out. */
  home?: Vec3;
  /** Stands up again at home after its respawn time (a zone's own residents); encounter robbers stay down. */
  revives?: boolean;
  /** How far it sees a player to fight when it has none (0: only fights who it is set on or who strikes it). */
  notice?: number;
  /** How far from home it follows a player before it gives up. */
  leash?: number;
  /**
   * The ground under it may not be solid yet (the room's world is still loading there): it stands still until a floor
   * shows below its feet, then is put down on it. Without this it is placed at its spawn and moves at once.
   */
  settle?: boolean;
}

/** A blow a player landed on a robber, already accepted by the rules. */
export interface Blow {
  move: string;
  /** Health after the blow. */
  hp: number;
  /** Who struck it (it turns on them). */
  by?: string | null;
  /** The attacker's feet: the knock goes away from here and the robber turns to face it. */
  from?: Vec3;
  lit?: boolean;
  /** Side and height the blow came in at, when the attacker's clip says; otherwise read from `at`. */
  strike?: Strike;
  /** Where the blow met the body. */
  at?: Vec3;
  /** The move's own effect: slow, stun, push, launch. */
  effect?: Affliction | null;
  /** The blow ends a weapon chain: what it does to the body. */
  finish?: FinishKind | null;
}

/** A bolt a bender throws this step, for the fight to fly. */
export interface Throw { robber: string; target: string; origin: Vec3; facing: number; element: string; damage: number; speed: number; range: number }

/**
 * One robber: its body in the physics world, its fight, and how it answers blows. No drawing: it reports the clip it
 * plays (`clip`, `clipSpeed`) and what happened (events), and the browser draws that.
 * The browser's client/src/enemy.ts Enemy, with the server's many-player targeting, home and leash added.
 */
export class Robber {
  readonly id: string;
  readonly kind: RobberKind;
  readonly fit: KindTuning;
  readonly mover: Mover;
  readonly home: Vec3;
  readonly maxHealth: number;
  readonly history = new PoseHistory(1);
  readonly revives: boolean;
  readonly notice: number;
  readonly leash: number;
  hp: number;
  state: RobberState = 'spawn';
  /** The player it fights, by id. */
  target: string | null = null;
  lastAttacker: string | null = null;
  /** The clip it plays now and how fast, for the browser to draw. */
  clip = 'idle';
  clipSpeed = 1;
  /** A street corner to make for first when the player cannot be reached in a straight line (set by the fight). */
  via: Vec3 | null = null;
  /** Its place on the ring round the player while it waits for a turn, a bearing (set by the fight). */
  ringSlot: number | null = null;
  /** The attack director's permission: only foes holding a turn swing or cast (set by the fight). */
  mayAttack = false;
  /** Damage of the swing in progress. */
  attackDamage = 0;
  /** Waiting for a floor to show below it before it moves (see RobberSpawn.settle; set again on revive). */
  waiting: boolean;
  private timer = 0;
  private length = 0;
  /** The swing or cast in progress, with its seconds for turning, landing and recovery. */
  private swing: Swing | null = null;
  private struck = false;
  private cooldown = 0;
  private castCooldown = 0;
  private swayAt: number;
  private feintIn: number;
  private readonly knock: Vec3 = { x: 0, y: 0, z: 0 };
  private airborne = false;
  private knockedDown = false;
  private getUpNext = false;
  private slowScale = 1;
  private slowLeft = 0;
  private thrown: Throw | null = null;

  constructor(private readonly ctx: RobberContext, spawn: RobberSpawn) {
    this.id = spawn.id;
    this.kind = spawn.kind;
    this.fit = KINDS[spawn.kind];
    this.maxHealth = spawn.maxHealth ?? tuning.maxHealth;
    this.hp = this.maxHealth;
    this.home = spawn.home ? copy(spawn.home) : { x: spawn.x, y: spawn.y, z: spawn.z };
    this.revives = spawn.revives ?? false;
    this.notice = spawn.notice ?? NOTICE;
    this.leash = spawn.leash ?? LEASH;
    this.waiting = spawn.settle ?? false;
    this.mover = new Mover(ctx.rapier, ctx.world, spawn, { walkSpeed: this.fit.walkSpeed, runSpeed: this.fit.runSpeed });
    this.mover.facing = spawn.facing ?? Math.atan2(-spawn.x, -spawn.z);
    this.swayAt = ctx.rand() * Math.PI * 2;
    this.feintIn = this.feintWait();
    // Husks climb out of the ground; people walk in ready.
    if (spawn.kind === 'husk') this.once('husk_spawn', 1);
    else { this.once('idle', 1); this.length = 0.5; }
  }

  get position(): Vec3 { return this.mover.position; }
  get facing(): number { return this.mover.facing; }
  get alive(): boolean { return this.state !== 'dead'; }
  /** Spawning robbers (husks still climbing out) cannot be hit yet. */
  get hittable(): boolean { return this.state !== 'dead' && this.state !== 'spawn'; }
  get attacking(): boolean { return this.state === 'attack' || this.state === 'cast'; }
  get element(): string { return this.fit.element ?? tuning.element; }
  /** In a fight with its quarry: neither resting, walking up to talk, running off, climbing out nor dead. */
  get fighting(): boolean {
    return this.target !== null && !['spawn', 'idle', 'return', 'challenge', 'flee', 'dead'].includes(this.state);
  }
  get challenging(): boolean { return this.state === 'challenge'; }
  /** Within this distance of its quarry a robber is at its place in the fight and may be given a turn. */
  get reach(): number { return (this.fit.keepDistance ?? tuning.circleRadius) + 1.5; }
  /** Could start an attack now if given a turn. */
  get ready(): boolean {
    return (this.state === 'chase' || this.state === 'circle') && this.cooldown === 0 && (this.fit.cast === undefined || this.castCooldown === 0);
  }
  /** Seconds since the state began (since death, for sinking). */
  get elapsed(): number { return this.timer; }
  /** Seconds the current clip or state runs. */
  get span(): number { return this.length; }
  /** The body has lain long enough to be taken away (only for robbers that do not stand up again). */
  get gone(): boolean { return this.state === 'dead' && !this.revives && this.timer > tuning.corpseSeconds + tuning.sinkSeconds; }
  /** The capsule a blade is tested against. */
  get body(): { feet: Vec3; height: number; radius: number } { return { feet: this.mover.position, height: BODY.height, radius: BODY.radius + 0.08 }; }

  /** Walks up to the player and stands squared up, waiting for an answer, without attacking. */
  challenge(target: string): void {
    if (!this.alive) return;
    this.target = target;
    this.lastAttacker = null;
    this.state = 'challenge';
    this.timer = 0;
  }

  /** The challenge is accepted (or answered with a blow): the fight starts. */
  engage(): void { if (this.state === 'challenge') this.state = 'chase'; }

  /** Sets it on a player (a gang sending it in). */
  setOn(target: string): void {
    if (!this.alive) return;
    this.target = target;
    if (this.state === 'idle' || this.state === 'return') this.state = 'chase';
  }

  /** Breaks off and runs away. */
  flee(): void { if (this.alive) { this.state = 'flee'; this.timer = 0; } }

  /** The bolt thrown this step, if any; the fight flies it once. */
  takeThrow(): Throw | null { const t = this.thrown; this.thrown = null; return t; }

  /**
   * Effects from a player's move on their own (a parry, a stun with no blow): a slow (the strongest wins while two
   * overlap), a stun or parry that cancels any wind-up and holds a stagger, and a push added to the knock.
   */
  afflict(effect: Affliction): void {
    if (!this.alive) return;
    this.slow(effect);
    if (effect.shove) {
      this.knock.x += effect.shove.x; this.knock.y += effect.shove.y; this.knock.z += effect.shove.z;
      if (effect.launch) { this.airborne = true; this.knockedDown = true; }
    }
    const stun = effect.stunSeconds ?? (effect.parried ? 0.8 : 0);
    if (stun > 0) {
      // A parry or stun cancels the swing or cast before it lands; the cooldown is left as it was.
      this.struck = true;
      this.state = 'stagger';
      const clip = stun >= 0.6 && this.has('stagger_big') ? 'stagger_big' : this.has('hit_react') ? 'hit_react' : 'hit';
      this.play(clip, 1);
      this.timer = 0;
      this.length = stun;
      this.ctx.emit({ type: 'stagger', robber: this.id, clip, speed: 1, length: stun, parried: effect.parried === true });
    }
  }

  /**
   * Takes a blow already accepted by the rules: turns on the attacker, is knocked by the blow's weight (or the move's
   * own push), plays the reaction for where it landed, and falls when it kills. Returns true when it killed.
   */
  takeBlow(blow: Blow): boolean {
    if (!this.alive) return false;
    const here = this.mover.position;
    const damage = Math.max(0, this.hp - blow.hp);
    const fatal = blow.hp <= 0;
    let dirX = -Math.sin(this.mover.facing), dirZ = -Math.cos(this.mover.facing);
    if (blow.from) {
      const dx = here.x - blow.from.x, dz = here.z - blow.from.z, d = Math.hypot(dx, dz);
      if (d > 1e-2) { dirX = dx / d; dirZ = dz / d; }
      // Face the attacker on impact.
      if (d > 1e-2) this.mover.facing = bearing(here, blow.from);
    }
    const strike: Strike = {
      side: blow.strike?.side ?? sideOf(here, this.mover.facing, blow.at),
      height: blow.strike?.height ?? heightOf(here.y, blow.at),
    };
    const answer = answerBlow(blow.move, blow.lit === true, fatal, strike, c => this.has(c), this.ctx.rand());
    this.knock.x = dirX * answer.away; this.knock.y = answer.up; this.knock.z = dirZ * answer.away;
    this.airborne = answer.flying || answer.up > 0;
    this.knockedDown = answer.flying;
    let { clip, speed, knockdown, weight } = answer;
    let reaction = answer.reaction;
    let launch = answer.flying;
    let stun = 0;
    const effect = fatal ? null : blow.effect;
    if (effect) {
      // The move's own push, launch and stun win over the blow's weight (in the browser they were overwritten).
      this.slow(effect);
      if (effect.shove) {
        this.knock.x = effect.shove.x; this.knock.z = effect.shove.z; this.knock.y = Math.max(this.knock.y, effect.shove.y);
        if (this.knock.y > 0) this.airborne = true;
      }
      // A knockdown finisher keeps its fall-and-get-up on the ground; any other launch throws the body.
      if (effect.launch && !launch && !(blow.finish === 'knockdown' && knockdown)) {
        launch = true;
        this.airborne = true;
        this.knockedDown = true;
        knockdown = false;
        reaction = false;
        weight = 'launch';
        if (this.has('death_flying')) { clip = 'death_flying'; speed = FLIGHT_CLIP_SPEED; }
      }
      stun = effect.stunSeconds ?? 0;
    }
    this.hp = Math.max(0, blow.hp);
    if (blow.by) { this.lastAttacker = blow.by; this.target = blow.by; }
    const fade = reaction ? REACT_FADE : 0.12;
    this.ctx.emit({
      type: 'blow', robber: this.id, move: blow.move, by: blow.by ?? null, damage, hp: this.hp, fatal,
      side: answer.side, height: answer.height, weight, clip, speed, fade, knockdown, launch,
    });
    if (!fatal) {
      this.struck = true;
      this.state = 'stagger';
      this.once(clip, speed);
      this.length = Math.max(this.length, stun);
      this.getUpNext = knockdown;
      return false;
    }
    this.die(clip, speed, blow.by ?? null);
    return true;
  }

  /**
   * One fixed step. `quarries` are the players it may fight (the room filters them, as for a story's owner).
   * Returns the player its melee blow reaches on the step it lands; the fight checks for walls in between.
   */
  step(quarries: readonly Quarry[], now: number): Quarry | null {
    const dt = BODY.step;
    this.timer += dt;
    this.cooldown = Math.max(0, this.cooldown - dt);
    this.castCooldown = Math.max(0, this.castCooldown - dt);
    this.slowLeft = Math.max(0, this.slowLeft - dt);
    const here = this.mover.position;
    const impulse = this.knockStep(dt);

    if (this.state === 'dead') {
      if (impulse) this.mover.step({ forward: 0, right: 0, running: false }, 0, 0, 1, impulse);
      if (this.revives && this.timer >= tuning.corpseSeconds + tuning.sinkSeconds + tuning.respawnSeconds + 10) this.revive();
      this.history.push(now, here.x, here.z, this.mover.facing, here.y);
      return null;
    }

    let quarry = this.pickQuarry(quarries);
    if (quarry && this.state !== 'challenge' && this.state !== 'flee' && flatDistance(here, this.home) > this.leash) {
      this.target = null;
      quarry = null;
      this.state = 'return';
    }

    let move: MoveInput = { forward: 0, right: 0, running: false };
    let yaw = 0;
    let lunge = 0;
    let speedScale = this.slowLeft > 0 ? this.slowScale : 1;
    let landed: Quarry | null = null;
    const dx = quarry ? quarry.position.x - here.x : 0;
    const dz = quarry ? quarry.position.z - here.z : 0;
    const distance = Math.hypot(dx, dz);
    const toward = Math.atan2(dx, dz);
    // movementVelocity walks toward -yaw's forward, so `behind` (the bearing turned round) walks toward the quarry.
    const behind = Math.atan2(-dx, -dz);

    switch (this.state) {
      case 'spawn':
      case 'stagger':
      case 'standing':
        if (this.timer >= this.length) {
          if (this.getUpNext && this.has('react_getup')) {
            this.getUpNext = false;
            this.state = 'standing';
            this.once('react_getup', 1.5);
            this.ctx.emit({ type: 'getup', robber: this.id, clip: 'react_getup', speed: 1.5, length: this.length });
          } else this.state = quarry ? 'chase' : 'idle';
        }
        break;
      case 'idle':
        break;
      case 'return': {
        const away = Math.hypot(this.home.x - here.x, this.home.z - here.z);
        if (away < 0.5) { this.state = 'idle'; break; }
        yaw = Math.atan2(here.x - this.home.x, here.z - this.home.z);
        move = { forward: 1, right: 0, running: false };
        speedScale *= 1.5;
        break;
      }
      case 'chase':
      case 'circle': {
        if (!quarry) break;
        const fit = this.fit;
        const close = distance <= fit.attackRange;
        if (close && this.mayAttack && this.cooldown === 0) { this.startSwing(quarry.id); break; }
        // Benders throw from range when it's their turn.
        const castable = fit.cast !== undefined && distance >= (fit.castMin ?? 0) && distance <= (fit.castRange ?? 0);
        const cast = this.timing.cast;
        if (castable && cast && this.mayAttack && this.castCooldown === 0) {
          this.state = 'cast';
          this.struck = false;
          this.mover.facing = toward;
          this.begin(cast);
          this.ctx.emit({ type: 'cast', robber: this.id, clip: cast.clip, speed: cast.speed, length: cast.seconds, landsAt: cast.landsAt, element: this.element });
          break;
        }
        // Waiting foes hold their place on the ring round the player instead of crowding in; benders hold further out.
        const circleAt = fit.keepDistance ?? tuning.circleRadius;
        this.state = fit.keepDistance !== undefined
          ? (distance <= circleAt + 1 ? 'circle' : 'chase')
          : (distance <= circleAt && !this.mayAttack ? 'circle' : 'chase');
        yaw = behind;
        // Waiting in its place it sways slowly from side to side across it, sizing the player up, never frozen.
        this.swayAt += (dt * Math.PI * 2) / tuning.ringSwaySeconds;
        const place = this.ringSlot === null ? null : this.ringSlot + Math.sin(this.swayAt) * tuning.ringSway;
        const off = place === null || this.mayAttack ? 0 : wrap(place - yaw);
        const round = Math.max(-1, Math.min(1, off * 2)) * tuning.ringSpeed;
        if (this.state === 'circle') {
          move = { forward: distance < circleAt - 0.6 ? -0.5 : 0, right: round, running: false };
          // Settled in its place, it steps in now and then with a fake swing to keep the player guessing.
          if (this.ringSlot !== null && Math.abs(wrap(this.ringSlot - yaw)) < tuning.ringSettle && fit.keepDistance === undefined) {
            this.feintIn -= dt;
            if (this.feintIn <= 0) { this.feint(); break; }
          }
        } else if (!close) {
          // Given the turn, it closes at a run; otherwise it runs only to reach the ring.
          move = { forward: 1, right: round, running: this.mayAttack ? distance > fit.attackRange + 0.5 : distance > circleAt + 1.5 };
          // Something solid stands in the way: run round it by the street the fight found.
          if (this.via && this.state === 'chase') {
            yaw = Math.atan2(here.x - this.via.x, here.z - this.via.z);
            move = { forward: 1, right: 0, running: true };
          }
        }
        break;
      }
      case 'feint': {
        if (!quarry) { this.state = 'idle'; break; }
        // In for the first half, back out for the second; the clip is cut before its blow, and no warning glow shows.
        const speed = tuning.feintStep / (this.length / 2);
        this.mover.facing = toward;
        yaw = behind;
        if (this.timer < this.length / 2) { if (distance > tuning.attackStandOff + 0.4) lunge = speed; }
        else move = { forward: -speed / this.fit.runSpeed, right: 0, running: true };
        if (this.timer >= this.length) { this.state = 'circle'; this.feintIn = this.feintWait(); }
        break;
      }
      case 'attack': {
        const swing = this.swing!;
        // Track the player while winding up, then commit to the swing.
        if (quarry && this.timer < swing.trackUntil) {
          this.mover.facing = toward;
          // Close the gap to sword range, never into the player's body.
          if (distance > tuning.attackStandOff) lunge = tuning.attackLunge;
        }
        if (!this.struck && this.timer >= swing.landsAt) {
          this.struck = true;
          if (quarry && distance <= this.fit.attackRange + BODY.radius && inFront(here, this.mover.facing, quarry.position, tuning.attackAngle)) landed = quarry;
        }
        if (this.timer >= swing.recoveredAt) { this.state = quarry ? 'chase' : 'idle'; this.cooldown = this.timing.cooldown; this.swing = null; }
        break;
      }
      case 'cast': {
        const fit = this.fit;
        const cast = this.swing!;
        if (this.timer < cast.landsAt) { if (quarry && this.timer < cast.trackUntil) this.mover.facing = toward; }
        else if (!this.struck) {
          this.struck = true;
          // The fight flies it as a real bolt; moving off its line dodges it, a wall stops it.
          if (quarry) this.thrown = { robber: this.id, target: quarry.id, origin: copy(here), facing: this.mover.facing, element: this.element,
            damage: fit.castDamage ?? 14, speed: fit.boltSpeed ?? 14, range: (fit.castRange ?? 12) + 2 };
        }
        if (this.timer >= cast.recoveredAt) {
          this.state = quarry ? 'chase' : 'idle';
          this.castCooldown = this.timing.castCooldown ?? 3;
          this.cooldown = this.timing.cooldown;
          this.swing = null;
        }
        break;
      }
      case 'challenge': {
        if (!quarry) break;
        // Walk up to a talking distance and stand facing the player.
        yaw = behind;
        if (distance > CHALLENGE_STAND) move = { forward: 1, right: 0, running: false };
        else this.mover.facing = toward;
        break;
      }
      case 'flee': {
        // Run straight away from the quarry; with none left, run home. (The browser's turned it the wrong way round.)
        if (quarry) yaw = toward;
        else {
          if (Math.hypot(this.home.x - here.x, this.home.z - here.z) < 0.5) { this.state = 'idle'; break; }
          yaw = Math.atan2(here.x - this.home.x, here.z - this.home.z);
        }
        move = { forward: 1, right: 0, running: true };
        break;
      }
    }
    this.mover.step(move, yaw, lunge, speedScale, impulse);
    // Face the player while circling or feinting rather than the way the feet go.
    if (quarry && (this.state === 'circle' || this.state === 'feint')) this.mover.facing = toward;
    this.gait();
    this.history.push(now, here.x, here.z, this.mover.facing, here.y);
    return landed;
  }

  /** A step spent waiting for its floor: it stays where it is, and its record says so. */
  hold(now: number): void {
    const here = this.mover.position;
    this.history.push(now, here.x, here.z, this.mover.facing, here.y);
  }

  /** Puts it down on the floor found under it; the first landing at home sets home's height too. */
  land(y: number): void {
    const here = this.mover.position;
    if (Math.hypot(here.x - this.home.x, here.z - this.home.z) < 0.01) this.home.y = y;
    this.mover.place(here.x, y, here.z);
    this.waiting = false;
  }

  /** Burning or bleeding damage with no attacker: a light flinch, as the browser's burn ticks do. */
  sear(hp: number): boolean { return this.takeBlow({ move: 'light_1', hp }); }

  /** The player it fights now, or the nearest it notices when it has none. */
  private pickQuarry(quarries: readonly Quarry[]): Quarry | null {
    let quarry = this.target ? quarries.find(q => q.id === this.target && q.alive) ?? null : null;
    if (quarry) return quarry;
    if (this.state === 'challenge') return null;
    this.target = null;
    if (this.state === 'chase' || this.state === 'circle' || this.state === 'feint') this.state = 'idle';
    if (this.state !== 'idle' || this.notice <= 0) return null;
    let best = this.notice;
    for (const q of quarries) {
      if (!q.alive) continue;
      const d = flatDistance(q.position, this.mover.position);
      if (d <= best) { best = d; quarry = q; }
    }
    if (quarry) { this.target = quarry.id; this.state = 'chase'; }
    return quarry;
  }

  /** The knock this step (m/s), with gravity while airborne and friction on the ground; lands a thrown body. */
  private knockStep(dt: number): Vec3 | undefined {
    const k = this.knock;
    if (k.x * k.x + k.y * k.y + k.z * k.z <= 0.01) return undefined;
    const impulse = copy(k);
    if (this.airborne) {
      k.y -= balance.controller.gravity * AIR_GRAVITY * dt;
      // Landed: on the ground and coming down.
      if (this.mover.grounded && k.y < 0 && this.mover.rising <= 0) {
        k.y = 0;
        this.airborne = false;
        // A body that survived being thrown gets up with the standing clip.
        if (this.alive && this.knockedDown && this.has('standing')) {
          this.knockedDown = false;
          this.state = 'standing';
          this.once('standing', STAND_SPEED);
          this.ctx.emit({ type: 'getup', robber: this.id, clip: 'standing', speed: STAND_SPEED, length: this.length });
        }
      }
    }
    const decay = Math.pow(this.airborne ? 0.95 : 0.8, dt * 60);
    k.x *= decay;
    k.z *= decay;
    return impulse;
  }

  /** Walking, running or standing clip from how fast the feet go, while it is not playing anything of its own. */
  private gait(): void {
    if (!['chase', 'circle', 'flee', 'challenge', 'return', 'idle'].includes(this.state)) return;
    const speed = this.mover.speed;
    if (this.state === 'challenge' && speed < balance.controller.idleSpeedThreshold && this.has('challenge_idle')) { this.play('challenge_idle', 1); return; }
    const g = this.state === 'flee' ? 'run' : speed < balance.controller.idleSpeedThreshold ? 'idle' : speed < this.fit.runSpeed - 0.5 ? 'walk' : 'run';
    const clip = this.kind === 'husk' ? `husk_${g}` : g;
    this.play(clip, g === 'idle' ? 1 : Math.max(0.5, speed / this.fit.clipSpeeds[g]));
  }

  /** This kind's swing timings (stage 2's table, or the fallback built the same way). */
  get timing(): KindTiming { return this.ctx.timings.kinds[this.kind]!; }

  private pickSwing(): Swing {
    const swings = this.timing.swings;
    return swings[Math.floor(this.ctx.rand() * swings.length)]!;
  }

  private startSwing(target: string): void {
    const swing = this.pickSwing();
    this.state = 'attack';
    this.struck = false;
    this.attackDamage = this.fit.attackDamage;
    this.begin(swing);
    this.ctx.emit({
      type: 'swing', robber: this.id, clip: swing.clip, speed: swing.speed, length: swing.seconds,
      glowUntil: swing.glowUntil, landsAt: swing.landsAt, target,
    });
  }

  /** A fake swing: the wind-up of a real attack, cut off as the foe steps back out. */
  private feint(): void {
    const swing = this.pickSwing();
    this.state = 'feint';
    this.timer = 0;
    this.length = this.timing.feintSeconds;
    this.play(swing.clip, swing.speed);
    this.ctx.emit({ type: 'feint', robber: this.id, clip: swing.clip, speed: swing.speed, length: this.length });
  }

  /** Starts a swing or cast from its first frame. */
  private begin(swing: Swing): void {
    this.timer = 0;
    this.swing = swing;
    this.length = swing.seconds;
    this.play(swing.clip, swing.speed);
  }

  private die(clip: string, speed: number, by: string | null): void {
    this.state = 'dead';
    this.timer = 0;
    this.slowLeft = 0;
    this.getUpNext = false;
    this.play(clip, speed);
    // The body stops blocking the living as soon as it falls.
    this.mover.solid = false;
    this.ctx.emit({ type: 'death', robber: this.id, clip, speed, by });
  }

  private revive(): void {
    this.mover.place(this.home.x, this.home.y, this.home.z);
    this.waiting = true;
    this.mover.solid = true;
    this.knock.x = this.knock.y = this.knock.z = 0;
    this.airborne = this.knockedDown = false;
    this.hp = this.maxHealth;
    this.target = null;
    this.lastAttacker = null;
    this.state = 'idle';
    this.timer = 0;
    this.history.clear();
    this.ctx.emit({ type: 'revive', robber: this.id });
  }

  private slow(effect: Affliction): void {
    if (effect.slowScale !== undefined && effect.slowSeconds) {
      if (this.slowLeft <= 0 || effect.slowScale < this.slowScale) this.slowScale = effect.slowScale;
      this.slowLeft = Math.max(this.slowLeft, effect.slowSeconds);
    }
  }

  private feintWait(): number {
    const [from, to] = tuning.feintEvery as [number, number];
    return from + this.ctx.rand() * (to - from);
  }

  private has(clip: string): boolean { return this.ctx.timings.clips[clip] !== undefined; }

  private play(clip: string, speed: number): void { this.clip = clip; this.clipSpeed = speed; }

  /** Plays a clip once from its start; the state runs for the clip's length at that speed. */
  private once(clip: string, speed: number): void {
    this.timer = 0;
    this.length = (this.ctx.timings.clips[clip]?.seconds ?? UNKNOWN_CLIP_SECONDS) / speed;
    this.swing = null;
    this.play(clip, speed);
  }
}

export type { Flat };
