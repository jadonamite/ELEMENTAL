import RAPIER from '@dimforge/rapier3d-compat';
import { balance } from './balance.js';
import { ShapeStream, sindrShapeSources, SINDR_FRAME, type ShapeSource } from '../generated/world-shape.js';

let ready: Promise<void> | null = null;
let sindr: ShapeSource[] | null = null;

/**
 * A room's solid world: the same walls, roofs, ground and trunks the browser stands on, built from the same code,
 * kept only in the cells near the given points. Sindr has one so far; the other zones follow.
 */
export class RoomShape {
  private constructor(readonly world: RAPIER.World, readonly shapes: ShapeStream) {}

  /** The zone's solid world, or null for a zone that has none yet. Sources are built once per process. */
  static async forZone(zone: string): Promise<RoomShape | null> {
    if (zone !== 'sindr') return null;
    await (ready ??= RAPIER.init());
    sindr ??= sindrShapeSources();
    const world = new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
    world.timestep = balance.controller.fixedStep;
    const shapes = new ShapeStream(world, { frame: SINDR_FRAME });
    for (const source of sindr) shapes.addSource(source);
    return new RoomShape(world, shapes);
  }

  /** Keeps the cells near these points solid; queries see the change after the world's next step. */
  update(points: readonly { x: number; z: number }[]): void {
    this.shapes.update(points);
    this.world.step();
  }

  dispose(): void { this.shapes.dispose(); this.world.free(); }
}
