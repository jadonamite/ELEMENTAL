import { WorldBuilder } from '../builder.js';
import { buildHollow, CLIFF_RADIUS } from '../hollow-ground.js';
import { cellSource, safetyFloor } from './sources.js';
import { CELL, solidsOf, type Frame, type Solids } from './solids.js';
import type { ShapeSource } from './stream.js';

/** The Hollow's scene keeps the arena's own metres: the boss at the origin, the causeway coming in from the north. */
export const HOLLOW_FRAME: Frame = { x: 0, z: 0 };

/** The Hollow's floor, ruins, causeway, cliff and the city wall above as solids alone, as the game server builds them. */
export function hollowSolids(): Solids {
  const b = new WorldBuilder({ low: false, solids: true });
  buildHollow(b);
  return solidsOf(b);
}

/** Every source of the Hollow's shape: what it builds, and the last floor under the pit. */
export function hollowShapeSources(): ShapeSource[] {
  const built = hollowSolids(), floor = safetyFloor();
  return [cellSource('hollow', HOLLOW_FRAME, { ...built, boxes: [...floor.boxes, ...built.boxes] })];
}

/** The cells the Hollow spans: the pit, the cliff round it and the city wall on its top, with room to spare. */
export function hollowCells(): { x0: number; x1: number; z0: number; z1: number } {
  const reach = CLIFF_RADIUS + 70;
  return { x0: Math.floor(-reach / CELL), x1: Math.floor(reach / CELL), z0: Math.floor(-reach / CELL), z1: Math.floor(reach / CELL) };
}
