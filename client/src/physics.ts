import type RAPIER from '@dimforge/rapier3d-compat';
import type { ShapeStream } from './world/shape/stream.js';

export interface PhysicsWorld {
  world: RAPIER.World;
  /** Puts fixed solids into the world: the streamed scene's, and runtime ones (a bending wall, a plot's stalls). */
  shapes: ShapeStream;
  step(): void;
  dispose(): void;
}
