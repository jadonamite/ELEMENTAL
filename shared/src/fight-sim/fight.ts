import type RAPIER from '@dimforge/rapier3d-compat';
import balance from '../../balance.json' with { type: 'json' };
import { AttackDirector, ringSlots, type Contender } from '../combat/attack-director.js';
import { createCombatRules, isBendMove } from '../combat/index.js';
import type { CombatBalance, Element, Kit, MoveId } from '../combat/types.js';
import { afflictionFor, burstAffliction, finishAffliction } from './afflictions.js';
import { judgeHit, type CombatRules, type Fighter, type HitClaim, type HitVerdict, type JudgeOptions } from './judge.js';
import { BODY, type Rapier } from './mover.js';
import type { Strike } from './reactions.js';
import { Robber, type Quarry, type RobberEvent, type RobberSpawn, type TimedRobberEvent } from './robber.js';
import type { Routes } from './routes.js';
import { FightSpace } from './space.js';
import { fillTimings, type Timings } from './timings.js';
import { chest, flatDistance, type Vec3 } from './vec.js';

const tuning = balance.enemy;
/** Radius of a robber's bolt, metres. */
const BOLT_RADIUS = 0.3;
/** How far in front of the chest a bolt leaves the hand, metres. */
const BOLT_OUT = 0.8;
/** Radius of the ball swept between two chests to see whether a swing reaches, metres. */
const SWING_PROBE = 0.15;
/** Radius of the ball swept to see whether a robber can walk straight at its quarry, metres. */
const SIGHT_PROBE = 0.3;
/** A settling robber looks for its floor from this far above its feet first (a step up, a kerb), metres... */
const SETTLE_NEAR = 2;
/** ...then from this far above, for a robber placed below the ground, and this far down in all. */
const SETTLE_FAR = 60;
const SETTLE_DEPTH = 200;

export interface FightSimOptions {
  /** The Rapier module the world was made with. */
  rapier: Rapier;
  /** The solid world to fight in (the server's room shape, or the browser's scene). The fight builds none. */
  world: RAPIER.World;
  /** Clip lengths and hit moments; stage 2's generated table goes here. Defaults to today's lengths. */
  timings?: Partial<Timings>;
  /** Ways round walls; today's walk map goes here. None: robbers walk straight at the player. */
  routes?: Routes | null;
  /** Random numbers 0 to 1 (seeded in tests). */
  rand?: () => number;
  /** Step the world after every fixed step (default). Pass false when the room already steps it once per step. */
  stepWorld?: boolean;
  /** The combat rules; built from balance.json when left out. */
  rules?: CombatRules;
}

/** A bolt in flight. */
interface Bolt { robber: string; target: string; at: Vec3; dir: Vec3; speed: number; left: number; element: string; damage: number }

/** A player's blow on a robber, as the room hands it in. */
export interface PlayerBlow {
  attacker: Fighter;
  claim: HitClaim;
  now: number;
  /** Side and height the attacker's clip says the blow came in at. */
  strike?: Strike;
  /** Where the blade met the body, when known. */
  at?: Vec3;
  /** Bending strength (meter and tier) and a meter chain, from state the room holds. */
  bendScale?: number;
  chained?: boolean;
  /** Extra share the room adds to a blow that lands (a held relic), 1 by default. */
  scale?: number;
}

/**
 * The whole robber fight in one place, run by the server for every fight and never by the browser: robbers move in the
 * solid world, attack directors hand out turns per player, swings and bolts reach players (or stop at walls), and
 * players' blows are judged and answered. What happened comes out as events (`takeEvents`) for the room to send.
 *
 * No drawing, no browser code, no world building: the world, the timings and the walk map are handed in.
 */
export class FightSim {
  readonly robbers = new Map<string, Robber>();
  readonly space: FightSpace;
  readonly rules: CombatRules;
  routes: Routes | null;
  private readonly world: RAPIER.World;
  private readonly rapier: Rapier;
  readonly timings: Timings;
  private readonly rand: () => number;
  private readonly stepWorld: boolean;
  private readonly events: RobberEvent[] = [];
  /** The room's clock when each event happened, side by side with `events`. */
  private readonly stamps: number[] = [];
  /** The room's clock of the step or blow being run now. */
  private at = 0;
  private readonly directors = new Map<string, AttackDirector<Robber>>();
  private readonly ways = new Map<Robber, { path: Vec3[]; until: number }>();
  private readonly stuck = new Map<Robber, number>();
  private readonly burns = new Map<Robber, { left: number; tick: number }>();
  private readonly bolts: Bolt[] = [];
  private clock = 0;
  private owed = 0;

  constructor(options: FightSimOptions) {
    this.rapier = options.rapier;
    this.world = options.world;
    this.timings = fillTimings(options.timings);
    this.routes = options.routes ?? null;
    this.rand = options.rand ?? Math.random;
    this.stepWorld = options.stepWorld ?? true;
    this.rules = options.rules ?? createCombatRules(balance.combat as unknown as CombatBalance);
    this.space = new FightSpace(this.rapier, this.world);
  }

  /** Seconds of fight run so far (whole fixed steps). */
  get time(): number { return this.clock; }

  /** Puts a robber into the fight. */
  add(spawn: RobberSpawn): Robber {
    const robber = new Robber({ rapier: this.rapier, world: this.world, timings: this.timings, rand: this.rand, emit: e => this.emit(e) }, spawn);
    this.robbers.set(robber.id, robber);
    return robber;
  }

  /** Takes a robber out of the fight and the world. */
  remove(id: string): void {
    const robber = this.robbers.get(id);
    if (!robber) return;
    robber.mover.dispose();
    this.robbers.delete(id);
    this.ways.delete(robber);
    this.stuck.delete(robber);
    this.burns.delete(robber);
  }

  /** Everything that happened since last asked. */
  takeEvents(): RobberEvent[] {
    this.stamps.length = 0;
    return this.events.splice(0);
  }

  /**
   * Everything that happened since last asked, each with the room's clock when it happened: one call can run several
   * fixed steps, and a blow lands between calls, so the browser starts each clip at its own moment.
   */
  takeTimedEvents(): TimedRobberEvent[] {
    const t = this.stamps.splice(0);
    return this.events.splice(0).map((ev, i) => ({ t: t[i] ?? this.at, ev }));
  }

  private emit(e: RobberEvent): void {
    this.events.push(e);
    this.stamps.push(this.at);
  }

  /**
   * Runs the fight for `dt` seconds in whole fixed steps (the rest is carried to the next call). `now` is the room's
   * clock at the end of the call, for the pose records hits are judged against. Returns the number of steps run.
   */
  step(dt: number, now: number, quarries: readonly Quarry[], quarriesFor?: (robber: Robber) => readonly Quarry[] | null): number {
    this.owed += Math.max(0, dt);
    let steps = 0;
    const h = BODY.step;
    while (this.owed + 1e-9 >= h) { this.owed -= h; steps++; }
    for (let i = 0; i < steps; i++) this.fixedStep(now - (steps - 1 - i) * h, quarries, quarriesFor);
    return steps;
  }

  /** A player's claim to have struck a robber: judged, and if it holds, the robber takes the blow. */
  landBlow(blow: PlayerBlow): HitVerdict {
    const robber = this.robbers.get(blow.claim.e);
    const options: JudgeOptions = { space: this.space };
    if (blow.bendScale !== undefined) options.bendScale = blow.bendScale;
    if (blow.chained) options.chained = true;
    const verdict = judgeHit(this.rules, blow.attacker, robber && {
      id: robber.id, alive: robber.hittable, hp: robber.hp, maxHp: robber.maxHealth,
      radius: robber.body.radius, element: robber.element, history: robber.history,
    }, blow.claim, blow.now, options);
    if (!verdict.ok || !robber) return verdict;
    this.at = blow.now;
    const { attacker } = blow;
    const move = blow.claim.m;
    const damage = blow.scale !== undefined && blow.scale !== 1 ? Math.min(robber.hp, Math.round(verdict.damage * blow.scale)) : verdict.damage;
    const hp = robber.hp - damage;
    const from = attacker.history.at(blow.now) ?? verdict.attacker;
    const kit: Kit = { element: attacker.element, weapon: attacker.weapon, hush: attacker.hush };
    const finish = isBendMove(move) ? undefined : this.rules.moveFor(move as MoveId, kit).finish;
    const lit = blow.claim.lit && !attacker.hush;
    const elemental = isBendMove(move) || (lit && (move.startsWith('leg_') || move.startsWith('bare_')));
    const here = robber.position;
    const effect = finish ? finishAffliction(finish, from, here)
      : verdict.burst ? burstAffliction(attacker.element, from, here)
      : elemental ? afflictionFor(attacker.element, move, from, here, Math.min(1, blow.bendScale ?? 1))
      : null;
    // Ignite sets the heated foe burning where it stands.
    if (verdict.burst && attacker.element === 'IGNIS' && hp > 0) this.ignite(robber.id, (balance.combat.burn?.villainBurnDuration ?? 2.5) * 1.5);
    const killed = robber.takeBlow({
      move, hp, by: attacker.id, from: { x: from.x, y: from.y, z: from.z }, lit, effect, finish: finish ?? null,
      ...(blow.strike ? { strike: blow.strike } : {}), ...(blow.at ? { at: blow.at } : {}),
    });
    return { ...verdict, damage, killed };
  }

  /** A player's raised guard met a robber's swing in time: the swing is cancelled and the robber reels. */
  parried(id: string, hush = false): void {
    const robber = this.robbers.get(id);
    if (robber?.alive) robber.afflict({ parried: true, stunSeconds: this.rules.parryStagger(hush) });
  }

  /** Sets a robber burning for at least `seconds`. */
  ignite(id: string, seconds: number): void {
    const robber = this.robbers.get(id);
    if (!robber?.alive) return;
    const burn = this.burns.get(robber);
    if (burn) burn.left = Math.max(burn.left, seconds);
    else this.burns.set(robber, { left: seconds, tick: 0 });
  }

  private fixedStep(now: number, quarries: readonly Quarry[], quarriesFor?: (robber: Robber) => readonly Quarry[] | null): void {
    const dt = BODY.step;
    this.clock += dt;
    this.at = now;
    this.direct(dt, quarries);
    for (const robber of this.robbers.values()) {
      if (robber.waiting && !this.settle(robber)) { robber.hold(now); continue; }
      const quarry = robber.step(quarriesFor?.(robber) ?? quarries, now);
      const thrown = robber.takeThrow();
      if (thrown) this.throwBolt(thrown, quarries);
      if (!quarry) continue;
      // A swing reaches only if nothing fixed stands between the two bodies.
      const from = chest(robber.position), to = chest(quarry.position);
      const blockedAt = this.space.obstruction(from, to, SWING_PROBE);
      if (blockedAt !== null) {
        const d = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z) || 1;
        const k = blockedAt / d;
        this.emit({ type: 'blocked', robber: robber.id, target: quarry.id, at: { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k, z: from.z + (to.z - from.z) * k } });
        continue;
      }
      this.emit({ type: 'hit', robber: robber.id, target: quarry.id, damage: robber.attackDamage || tuning.attackDamage,
        from: { ...robber.position }, element: robber.element, bolt: false });
    }
    this.flyBolts(dt, quarries);
    this.burn(dt);
    if (this.stepWorld) this.world.step();
  }

  /**
   * A robber waiting for its floor: true once a floor shows under it and it stands on it. Looked for just above the
   * feet first, so a robber in a street is not put on a roof; from high up only when nothing is near.
   */
  private settle(robber: Robber): boolean {
    const at = robber.position;
    const y = this.space.floor(at.x, at.y + SETTLE_NEAR, at.z, SETTLE_DEPTH)
      ?? this.space.floor(at.x, at.y + SETTLE_FAR, at.z, SETTLE_FAR - SETTLE_NEAR);
    if (y === null) return false;
    robber.land(y);
    return true;
  }

  /** Spreads the robbers fighting each player round them and hands out attack turns, one director per player. */
  private direct(dt: number, quarries: readonly Quarry[]): void {
    const groups = new Map<string, Robber[]>();
    for (const robber of this.robbers.values()) {
      robber.mayAttack = false;
      robber.ringSlot = null;
      if (!robber.fighting) continue;
      const group = groups.get(robber.target!);
      if (group) group.push(robber); else groups.set(robber.target!, [robber]);
    }
    for (const id of this.directors.keys()) if (!groups.has(id)) this.directors.delete(id);
    for (const [id, foes] of groups) {
      const quarry = quarries.find(q => q.id === id);
      if (!quarry?.alive) { this.directors.get(id)?.clear(); continue; }
      let director = this.directors.get(id);
      if (!director) this.directors.set(id, director = new AttackDirector<Robber>(tuning));
      const hero = quarry.position;
      const bearings = foes.map(r => Math.atan2(r.position.x - hero.x, r.position.z - hero.z));
      const slots = ringSlots(bearings);
      const fighting = new Map<Robber, Contender>();
      foes.forEach((robber, i) => {
        this.steer(robber, hero, dt);
        robber.ringSlot = slots[i]!;
        const near = flatDistance(robber.position, hero) <= robber.reach;
        fighting.set(robber, { bearing: bearings[i]!, attacking: robber.attacking, ready: robber.ready && near });
      });
      director.step(dt, fighting);
      for (const robber of foes) robber.mayAttack = director.may(robber);
    }
  }

  /**
   * A chasing robber that cannot reach its player in a straight line is given the next corner of a way round, along
   * the walk map. Blocked means a wall in the line between them, or simply getting nowhere (a table, a cart, a step).
   */
  private steer(robber: Robber, hero: Vec3, dt: number): void {
    const at = robber.position;
    const chasing = robber.state === 'chase';
    const stuck = chasing && robber.mover.speed < tuning.stuckSpeed ? (this.stuck.get(robber) ?? 0) + dt : 0;
    this.stuck.set(robber, stuck);
    const open = stuck < tuning.routeSeconds && this.space.clear(chest(at), chest(hero), SIGHT_PROBE);
    // A way already taken is followed to its last corner before going straight again.
    if (!this.routes || !chasing || (open && !this.ways.get(robber)?.path.length)) {
      robber.via = null;
      this.ways.delete(robber);
      return;
    }
    let way = this.ways.get(robber);
    if (!way || this.clock >= way.until) {
      way = { path: this.routes.route(at, hero).map(p => ({ x: p.x, y: p.y, z: p.z })), until: this.clock + tuning.routeSeconds };
      this.ways.set(robber, way);
    }
    while (way.path.length && Math.hypot(way.path[0]!.x - at.x, way.path[0]!.z - at.z) < 1) way.path.shift();
    robber.via = way.path[0] ?? null;
  }

  private throwBolt(t: { robber: string; target: string; origin: Vec3; facing: number; element: string; damage: number; speed: number; range: number }, quarries: readonly Quarry[]): void {
    const quarry = quarries.find(q => q.id === t.target);
    const at = chest(t.origin);
    at.x += Math.sin(t.facing) * BOLT_OUT;
    at.z += Math.cos(t.facing) * BOLT_OUT;
    const aim = quarry ? chest(quarry.position) : { x: at.x + Math.sin(t.facing), y: at.y, z: at.z + Math.cos(t.facing) };
    const dx = aim.x - at.x, dy = aim.y - at.y, dz = aim.z - at.z;
    const d = Math.hypot(dx, dy, dz) || 1;
    this.bolts.push({ robber: t.robber, target: t.target, at, dir: { x: dx / d, y: dy / d, z: dz / d }, speed: t.speed, left: t.range, element: t.element, damage: t.damage });
  }

  /** Moves every bolt; a wall stops it, and the first living player whose body it reaches takes it. */
  private flyBolts(dt: number, quarries: readonly Quarry[]): void {
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i]!;
      const step = Math.min(b.speed * dt, b.left);
      const next = { x: b.at.x + b.dir.x * step, y: b.at.y + b.dir.y * step, z: b.at.z + b.dir.z * step };
      const wall = this.space.obstruction(b.at, next, BOLT_RADIUS);
      const reach = wall ?? step;
      let struck: Quarry | null = null;
      for (const q of quarries) {
        if (!q.alive) continue;
        if (segmentToBody(b.at, b.dir, reach, q.position) <= BOLT_RADIUS + BODY.radius) { struck = q; break; }
      }
      if (struck) {
        const from = this.robbers.get(b.robber)?.position ?? b.at;
        this.emit({ type: 'hit', robber: b.robber, target: struck.id, damage: b.damage, from: { ...from }, element: b.element, bolt: true });
      }
      b.left -= step;
      b.at = next;
      if (struck || wall !== null || b.left <= 1e-6) this.bolts.splice(i, 1);
    }
  }

  /** Burning robbers take a tick of fire damage every quarter second (with a flinch), until the burn runs out. */
  private burn(dt: number): void {
    const fire = this.rules.burn;
    for (const [robber, burn] of this.burns) {
      if (!robber.alive || burn.left <= 0) { this.burns.delete(robber); continue; }
      burn.left -= dt;
      burn.tick += dt;
      if (burn.tick >= fire.tickSeconds) {
        burn.tick -= fire.tickSeconds;
        const health = this.rules.applyBurnTick({ current: robber.hp, maximum: robber.maxHealth }, fire.tickSeconds, tuning.armour).health;
        robber.sear(health.current);
      }
    }
  }
}

/** Shortest distance from the bolt's path this step to the body's upright line (feet to head, inside the capsule). */
function segmentToBody(from: Vec3, dir: Vec3, length: number, feet: Vec3): number {
  const lo = feet.y + BODY.radius, hi = feet.y + BODY.height - BODY.radius;
  let best = Infinity;
  // Sample along the path: a step is a fraction of a metre, so a few samples find the closest pass.
  for (let k = 0; k <= 4; k++) {
    const s = (length * k) / 4;
    const p = { x: from.x + dir.x * s, y: from.y + dir.y * s, z: from.z + dir.z * s };
    const y = Math.max(lo, Math.min(hi, p.y));
    best = Math.min(best, Math.hypot(p.x - feet.x, p.y - y, p.z - feet.z));
  }
  return best;
}

export type { Element };
