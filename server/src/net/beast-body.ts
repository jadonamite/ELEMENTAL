import RAPIER from '@dimforge/rapier3d-compat';
import type { Routes } from '@elements/shared/fight-sim';
import { balance } from './balance.js';
import type { BodySize } from './enemies.js';

const tuning = balance.controller;
const enemy = balance.enemy;
const walk = balance.world.walk;
const rad = Math.PI / 180;

/** How far above its feet a waiting beast looks for its floor, and how deep (as the fight's people do). */
const SETTLE_NEAR = 2;
const SETTLE_DEPTH = 200;
const SETTLE_FAR = 60;
/** Height of the line a beast looks along for an open way, above the feet, and how thick it is (a robber's look). */
const LOOK_HEIGHT = 0.6;
const LOOK_RADIUS = 0.3;
/** A corner this near counts as reached. */
const CORNER = 1;
/** A goal moved this far since its way was found needs a new way at once. */
const GOAL_MOVED = 3;
/** Seconds a beast counts as wanting the walk map after it last asked where to go. */
const SEEKING = 2;

/** What a body needs from its room to find a way round: the walk map, when the room has one, and a look along a line. */
export interface BeastWays {
  routes(): Routes | null;
  clear(from: { x: number; y: number; z: number }, to: { x: number; y: number; z: number }, radius: number): boolean;
}

/** Where a beast's body stands after a move: its feet. */
export interface Footing { x: number; y: number; z: number }

/** The part of a room that moves a beast: its body walks where the room is solid and stops at its walls. */
export interface BeastMoves {
  /** Moves the feet by (vx, vz) m/s for dt seconds and returns where they end up. */
  move(vx: number, vz: number, dt: number): Footing;
  /** Puts the feet at a spot at once (a revive at home). */
  place(x: number, z: number): void;
  /**
   * Where to walk next to reach (x, y, z): the point itself while the way there is open, else the next corner of a
   * way round along the room's walk map (as a chasing robber finds one). Called once a tick before move.
   */
  toward(x: number, y: number, z: number, dt: number): { x: number; z: number };
  /** A fallen body stops blocking the living; a revived one blocks again. */
  solid: boolean;
  readonly y: number;
}

/**
 * A beast's body in a room's Rapier world (a hound, a rival guild fighter, the world boss): a capsule (the boss a
 * column) the size the browser stands it at, moved by Rapier's character controller with the open world's walking
 * rules, so it climbs the land's slopes, steps up kerbs and stops at walls as the people of the room's fight do. It waits where it is until a floor
 * shows under it (the room's solid world is built round it as it goes).
 */
export class BeastBody implements BeastMoves {
  private readonly body: RAPIER.RigidBody;
  private readonly collider: RAPIER.Collider;
  private readonly character: RAPIER.KinematicCharacterController;
  private readonly lift: number;
  private readonly feet: Footing;
  private falling = 0;
  /** True until a floor has shown under it. */
  waiting = true;
  /** How fast its last move asked to go and how fast it really went, m/s: a beast asking and not going is stuck. */
  private asked = 0;
  private went = 0;
  private stuckFor = 0;
  private clock = 0;
  private lastSought = -Infinity;
  /** The way round it is following: corners left, when to look again, and the goal it was found for. */
  private way: { path: { x: number; y: number; z: number }[]; until: number; goal: { x: number; z: number } } | null = null;

  /** `floor` finds the first fixed surface below a point (the room fight's own look, FightSpace.floor). */
  constructor(private readonly world: RAPIER.World, private readonly floor: (x: number, from: number, z: number, depth: number) => number | null,
    x: number, y: number, z: number, size: BodySize, private readonly ways: BeastWays | null = null) {
    const r = Math.min(size.radius, size.height / 2 - 0.05);
    this.lift = size.height / 2 + tuning.skin;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + this.lift, z));
    const shape = size.upright ? RAPIER.ColliderDesc.cylinder(size.height / 2, size.radius) : RAPIER.ColliderDesc.capsule(size.height / 2 - r, r);
    this.collider = world.createCollider(shape, this.body);
    this.character = world.createCharacterController(tuning.skin);
    this.character.setSlideEnabled(true);
    this.character.setApplyImpulsesToDynamicBodies(false);
    this.character.enableSnapToGround(walk.snapToGround);
    this.character.setMaxSlopeClimbAngle(walk.maxSlopeClimbDeg * rad);
    this.character.setMinSlopeSlideAngle(walk.minSlopeSlideDeg * rad);
    this.character.enableAutostep(walk.autostepHeight, walk.autostepMinWidth, false);
    world.propagateModifiedBodyPositionsToColliders();
    this.feet = { x, y, z };
  }

  get y(): number { return this.feet.y; }
  /** Where the feet stand now. */
  get at(): Readonly<Footing> { return this.feet; }

  set solid(on: boolean) { this.collider.setEnabled(on); }
  get solid(): boolean { return this.collider.isEnabled(); }

  /** Whether it asked where to go lately: the room keeps the walk map loaded round it while it does. */
  get seeking(): boolean { return this.clock - this.lastSought <= SEEKING; }

  /** The corners of the way round it is following, if any (for tests and the room). */
  get corners(): readonly { x: number; y: number; z: number }[] { return this.way?.path ?? []; }

  toward(x: number, y: number, z: number, dt: number): { x: number; z: number } {
    this.clock += dt;
    this.lastSought = this.clock;
    const goal = { x, y, z };
    const routes = this.ways?.routes() ?? null;
    if (!routes || this.waiting) { this.way = null; this.stuckFor = 0; return goal; }
    const at = this.feet;
    this.stuckFor = this.asked > enemy.stuckSpeed * 2 && this.went < enemy.stuckSpeed ? this.stuckFor + dt : 0;
    const look = (p: { x: number; y: number; z: number }) => ({ x: p.x, y: p.y + LOOK_HEIGHT, z: p.z });
    const open = this.stuckFor < enemy.routeSeconds && this.ways!.clear(look(at), look(goal), LOOK_RADIUS);
    // A way already taken is followed to its last corner before going straight again.
    if (open && !this.way?.path.length) { this.way = null; return goal; }
    const moved = this.way ? Math.hypot(this.way.goal.x - x, this.way.goal.z - z) : Infinity;
    if (!this.way || this.clock >= this.way.until || moved > GOAL_MOVED) {
      this.way = { path: routes.route({ ...at }, goal), until: this.clock + enemy.routeSeconds, goal: { x, z } };
      this.stuckFor = 0;
    }
    const path = this.way.path;
    while (path.length && Math.hypot(path[0]!.x - at.x, path[0]!.z - at.z) < CORNER) path.shift();
    return path[0] ?? goal;
  }

  move(vx: number, vz: number, dt: number): Footing {
    this.asked = Math.hypot(vx, vz);
    this.went = 0;
    if (this.waiting && !this.settle()) return { ...this.feet };
    if (dt <= 0) return { ...this.feet };
    this.falling -= tuning.gravity * dt;
    const at = this.body.translation();
    this.character.computeColliderMovement(this.collider, { x: vx * dt, y: this.falling * dt, z: vz * dt });
    const m = this.character.computedMovement();
    if (this.character.computedGrounded() && this.falling <= 0) this.falling = 0;
    this.went = Math.hypot(m.x, m.z) / dt;
    this.put(at.x + m.x, at.y + m.y, at.z + m.z);
    return { ...this.feet };
  }

  place(x: number, z: number): void {
    this.way = null;
    this.stuckFor = 0;
    this.falling = 0;
    this.waiting = true;
    this.put(x, this.feet.y + this.lift, z);
  }

  dispose(): void {
    this.world.removeCharacterController(this.character);
    this.world.removeRigidBody(this.body);
  }

  /** Looks for the floor under the feet, near first and then from high above; stands on it once found. */
  private settle(): boolean {
    const { x, y, z } = this.feet;
    const floor = this.floor(x, y + SETTLE_NEAR, z, SETTLE_DEPTH) ?? this.floor(x, y + SETTLE_FAR, z, SETTLE_FAR - SETTLE_NEAR);
    if (floor === null) return false;
    this.waiting = false;
    this.falling = 0;
    this.put(x, floor + this.lift, z);
    return true;
  }

  /** Moves the body's centre there at once, so the next move and every query start from it. */
  private put(cx: number, cy: number, cz: number): void {
    this.body.setTranslation({ x: cx, y: cy, z: cz }, true);
    this.world.propagateModifiedBodyPositionsToColliders();
    this.feet.x = cx; this.feet.y = cy - this.lift; this.feet.z = cz;
  }
}
