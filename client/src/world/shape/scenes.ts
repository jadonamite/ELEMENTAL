import { HOME_ZONES, type HomeZone } from '../../../../shared/src/world/home/hometowns.js';
import { HOME_FRAME, homeCells, homeTownShapeSources, homeWaterAt } from './home-town.js';
import { HOLLOW_FRAME, hollowCells, hollowShapeSources } from './hollow.js';
import { sindrShapeSources, sindrWaterAt, SINDR_FRAME } from './sindr.js';
import type { Frame } from './solids.js';
import type { ShapeSource } from './stream.js';

/** The scenes a game server's room can stand in, each built from the browser's own town files. */
export type SceneName = 'sindr' | HomeZone | 'hollow';
export const SCENE_NAMES: readonly SceneName[] = ['sindr', ...HOME_ZONES, 'hollow'];
export const isSceneName = (name: string): name is SceneName => (SCENE_NAMES as readonly string[]).includes(name);

/** A range of cells, inclusive. */
export interface CellRange { x0: number; x1: number; z0: number; z1: number }

export interface WorldScene {
  name: SceneName;
  /** Where the scene's origin stands in its cells' metres. */
  frame: Frame;
  /** Every cell a piece of the scene may stand in. */
  cells: CellRange;
  /** Builds the scene's sources (Sindr's take about 1.6 s). */
  sources(): ShapeSource[];
  /** The water's surface at a point of the scene, or null on dry land. */
  waterAt(x: number, z: number): number | null;
}

/** Every cell the IGNIS nation spans (63 x 71 cells of 256 m) with four cells to spare. */
const SINDR_CELLS: CellRange = { x0: -4, x1: 66, z0: -4, z1: 74 };

export function worldScene(name: SceneName): WorldScene {
  if (name === 'sindr') return { name, frame: SINDR_FRAME, cells: SINDR_CELLS, sources: () => sindrShapeSources(), waterAt: sindrWaterAt };
  // The Hollow has no water: its pit holds lava far below the floor, and a fall there is the pit's, not a swim.
  if (name === 'hollow') return { name, frame: HOLLOW_FRAME, cells: hollowCells(), sources: () => hollowShapeSources(), waterAt: () => null };
  return { name, frame: HOME_FRAME, cells: homeCells(name), sources: () => homeTownShapeSources(name), waterAt: homeWaterAt(name) };
}
