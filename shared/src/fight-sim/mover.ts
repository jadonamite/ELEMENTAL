import type RAPIER from '@dimforge/rapier3d-compat';
import balance from '../../balance.json' with { type: 'json' };
import type { Vec3 } from './vec.js';

/** The Rapier module itself, handed in by whoever runs the fight, so only one copy of the physics is ever loaded. */
export type Rapier = typeof RAPIER;

const tuning = balance.controller;
const walk = balance.world.walk;
const rad = Math.PI / 180;

export interface MoveInput { forward: number; right: number; running: boolean }
export interface Speeds { walkSpeed: number; runSpeed: number }

/** Velocity on the ground for an input held at `yaw` (same sum as the hero's controller). */
export function movementVelocity(input: MoveInput, yaw: number, speeds: Speeds): Vec3 {
  let x = input.right * Math.cos(yaw) - input.forward * Math.sin(yaw);
  let z = -input.right * Math.sin(yaw) - input.forward * Math.cos(yaw);
  const l2 = x * x + z * z;
  if (l2 > 1) { const l = Math.sqrt(l2); x /= l; z /= l; }
  const s = input.running ? speeds.runSpeed : speeds.walkSpeed;
  return { x: x * s, y: 0, z: z * s };
}

/** Eases a facing toward a target bearing at the controller's turn rate. */
export function turnToward(current: number, target: number, delta: number): number {
  const difference = Math.atan2(Math.sin(target - current), Math.cos(target - current));
  return current + difference * (1 - Math.exp(-tuning.turnRate * delta));
}

/**
 * A robber's body in the physics world: a capsule on a kinematic body, moved by Rapier's character controller with
 * the open world's walking rules (step up kerbs, climb lanes not cliffs, stay on the ground going down). It is the
 * hero's controller (client/src/controller.ts) for the open world, without three.js, so the server can run it.
 * Positions are the feet.
 */
export class Mover {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  readonly position: Vec3;
  /** Position before the latest step, for smooth drawing between steps. */
  readonly previous: Vec3;
  facing = Math.PI;
  /** Ground speed over the last step, m/s. */
  speed = 0;
  /** True while the feet are on something. */
  grounded = true;
  private verticalVelocity = 0;
  private readonly character: RAPIER.KinematicCharacterController;

  constructor(private readonly rapier: Rapier, private readonly world: RAPIER.World, spawn: Vec3, private readonly speeds: Speeds) {
    this.body = world.createRigidBody(rapier.RigidBodyDesc.kinematicPositionBased()
      .setTranslation(spawn.x, spawn.y + tuning.height / 2 + tuning.skin, spawn.z));
    this.collider = world.createCollider(rapier.ColliderDesc.capsule(tuning.height / 2 - tuning.radius, tuning.radius), this.body);
    this.character = world.createCharacterController(tuning.skin);
    this.character.setSlideEnabled(true);
    this.character.setApplyImpulsesToDynamicBodies(false);
    this.character.enableSnapToGround(walk.snapToGround);
    this.character.setMaxSlopeClimbAngle(walk.maxSlopeClimbDeg * rad);
    this.character.setMinSlopeSlideAngle(walk.minSlopeSlideDeg * rad);
    this.character.enableAutostep(walk.autostepHeight, walk.autostepMinWidth, false);
    world.propagateModifiedBodyPositionsToColliders();
    this.position = { x: spawn.x, y: spawn.y, z: spawn.z };
    this.previous = { ...this.position };
  }

  /** Upward speed in m/s; negative while falling. */
  get rising(): number { return this.verticalVelocity; }

  /**
   * Moves the body for one fixed step. A lunge (m/s) carries it along its facing instead of the input; an impulse
   * (a knock, m/s) is added on top, and its height part sets the body's own upward speed.
   * The world itself is stepped once per step by whoever runs the step, after every body has moved.
   */
  step(input: MoveInput, yaw: number, lunge = 0, speedScale = 1, impulse?: Vec3): void {
    const dt = tuning.fixedStep;
    const speeds = speedScale === 1 ? this.speeds
      : { walkSpeed: this.speeds.walkSpeed * speedScale, runSpeed: this.speeds.runSpeed * speedScale };
    const velocity = lunge > 0
      ? { x: Math.sin(this.facing) * lunge, y: 0, z: Math.cos(this.facing) * lunge }
      : movementVelocity(input, yaw, speeds);
    if (impulse) { velocity.x += impulse.x; velocity.z += impulse.z; }
    if (lunge === 0 && !impulse && (velocity.x !== 0 || velocity.z !== 0)) {
      this.facing = turnToward(this.facing, Math.atan2(velocity.x, velocity.z), dt);
    }
    const previous = this.body.translation();
    if (impulse && impulse.y !== 0) this.verticalVelocity = impulse.y;
    this.verticalVelocity -= tuning.gravity * dt;
    this.character.computeColliderMovement(this.collider, { x: velocity.x * dt, y: this.verticalVelocity * dt, z: velocity.z * dt });
    const m = this.character.computedMovement();
    const landed = this.character.computedGrounded() && this.verticalVelocity <= 0;
    if (landed) this.verticalVelocity = 0;
    this.grounded = landed;
    const next = { x: previous.x + m.x, y: previous.y + m.y, z: previous.z + m.z };
    this.speed = Math.hypot(m.x, m.z) / dt;
    this.body.setNextKinematicTranslation(next);
    Object.assign(this.previous, this.position);
    this.position.x = next.x;
    this.position.y = next.y - tuning.height / 2 - tuning.skin;
    this.position.z = next.z;
  }

  /** Puts the feet at a spot at once (spawn, respawn). */
  place(x: number, y: number, z: number): void {
    this.body.setTranslation({ x, y: y + tuning.height / 2 + tuning.skin, z }, true);
    this.world.propagateModifiedBodyPositionsToColliders();
    this.verticalVelocity = 0;
    this.position.x = x; this.position.y = y; this.position.z = z;
    Object.assign(this.previous, this.position);
  }

  /** A fallen body stops blocking the living; a revived one blocks again. */
  set solid(on: boolean) { this.collider.setEnabled(on); }

  dispose(): void {
    this.world.removeCharacterController(this.character);
    this.world.removeRigidBody(this.body);
  }
}

export const BODY = { height: tuning.height, radius: tuning.radius, step: tuning.fixedStep } as const;
