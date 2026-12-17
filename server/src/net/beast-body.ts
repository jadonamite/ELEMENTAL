import RAPIER from '@dimforge/rapier3d-compat';
import { balance } from './balance.js';

const tuning = balance.controller;
const walk = balance.world.walk;
const rad = Math.PI / 180;

/** How far above its feet a waiting beast looks for its floor, and how deep (as the fight's people do). */
const SETTLE_NEAR = 2;
const SETTLE_DEPTH = 200;
const SETTLE_FAR = 60;

/** Where a beast's body stands after a move: its feet. */
export interface Footing { x: number; y: number; z: number }

/** The part of a room that moves a beast: its body walks where the room is solid and stops at its walls. */
export interface BeastMoves {
  /** Moves the feet by (vx, vz) m/s for dt seconds and returns where they end up. */
  move(vx: number, vz: number, dt: number): Footing;
  /** Puts the feet at a spot at once (a revive at home). */
  place(x: number, z: number): void;
  /** A fallen body stops blocking the living; a revived one blocks again. */
  solid: boolean;
  readonly y: number;
}

/**
 * A walking beast's body in a room's Rapier world (a hound, a rival guild fighter): a capsule the size the browser
 * stands it at, moved by Rapier's character controller with the open world's walking rules, so it climbs the land's
 * slopes, steps up kerbs and stops at walls as the people of the room's fight do. It waits where it is until a floor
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

  /** `floor` finds the first fixed surface below a point (the room fight's own look, FightSpace.floor). */
  constructor(private readonly world: RAPIER.World, private readonly floor: (x: number, from: number, z: number, depth: number) => number | null,
    x: number, y: number, z: number, size: { radius: number; height: number }) {
    const r = Math.min(size.radius, size.height / 2 - 0.05);
    this.lift = size.height / 2 + tuning.skin;
    this.body = world.createRigidBody(RAPIER.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + this.lift, z));
    this.collider = world.createCollider(RAPIER.ColliderDesc.capsule(size.height / 2 - r, r), this.body);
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

  move(vx: number, vz: number, dt: number): Footing {
    if (this.waiting && !this.settle()) return { ...this.feet };
    if (dt <= 0) return { ...this.feet };
    this.falling -= tuning.gravity * dt;
    const at = this.body.translation();
    this.character.computeColliderMovement(this.collider, { x: vx * dt, y: this.falling * dt, z: vz * dt });
    const m = this.character.computedMovement();
    if (this.character.computedGrounded() && this.falling <= 0) this.falling = 0;
    this.put(at.x + m.x, at.y + m.y, at.z + m.z);
    return { ...this.feet };
  }

  place(x: number, z: number): void {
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
