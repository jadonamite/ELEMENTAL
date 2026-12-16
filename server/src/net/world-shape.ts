import RAPIER from '@dimforge/rapier3d-compat';
import { balance } from './balance.js';
import type { ShapeStream, ShapeSource } from '../generated/world-shape.js';

/** The bundled world shape (server/scripts/bundle-world-shape.mjs), loaded when a room first needs it. */
export type ShapeModule = typeof import('../generated/world-shape.js');
const loadBundle = (): Promise<ShapeModule> => import('../generated/world-shape.js');

let ready: Promise<void> | null = null;
let sindr: ShapeSource[] | null = null;

/**
 * A room's solid world: the same walls, roofs, ground and trunks the browser stands on, built from the same code,
 * kept only in the cells near the given points. Sindr has one so far; the other zones follow.
 */
export class RoomShape {
  private constructor(readonly world: RAPIER.World, readonly shapes: ShapeStream) {}

  /** The zone's solid world, or null for a zone that has none yet. Sources are built once per process. */
  static async forZone(zone: string, load: () => Promise<ShapeModule> = loadBundle): Promise<RoomShape | null> {
    if (zone !== 'sindr') return null;
    const shape = await load();
    await (ready ??= RAPIER.init());
    sindr ??= shape.sindrShapeSources();
    const world = new RAPIER.World({ x: 0, y: -balance.controller.gravity, z: 0 });
    world.timestep = balance.controller.fixedStep;
    const shapes = new shape.ShapeStream(world, { frame: shape.SINDR_FRAME });
    for (const source of sindr) shapes.addSource(source);
    return new RoomShape(world, shapes);
  }

  /**
   * Like forZone, but never fails: if the bundle is missing or Rapier will not load, the reason is logged and the
   * room runs without a shape (as every room did before), instead of the failure stopping the whole server.
   */
  static async load(zone: string, log: (message: string) => void = console.error,
    load: () => Promise<ShapeModule> = loadBundle): Promise<RoomShape | null> {
    try {
      return await RoomShape.forZone(zone, load);
    } catch (err) {
      log(`world shape for ${zone} not built, room runs without walls: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  /** Keeps the cells near these points solid; queries see the change after the world's next step. */
  update(points: readonly { x: number; z: number }[]): void {
    this.shapes.update(points);
    this.world.step();
  }

  dispose(): void { this.shapes.dispose(); this.world.free(); }
}
