import { ZONE_Y, fromIgnis } from '../../../../shared/src/world/atlas/ground.js';
import { ZONE_ORIGINS } from '../../../../shared/src/world/atlas/world.js';
import { LEGACY_SINDR_ORIGIN as ORIGIN } from '../../../../shared/src/world/ignis/coordinates.js';
import { landCell } from '../../../../shared/src/world/ignis/land-form.js';
import { rockGroupCells } from '../../../../shared/src/world/ignis/rock-sites.js';
import { landmarkCells, settlementCells } from '../../../../shared/src/world/ignis/settlements.js';
import { waterHeight } from '../../../../shared/src/world/ignis/ground.js';
import { waterAt } from '../../../../shared/src/world/ignis/market-slice.js';
import { NATIONAL_WATERWORKS, waterworkCells } from '../../../../shared/src/world/ignis/waterworks.js';
import { IGNIS_MISSION } from '../../../../shared/src/story/missions.js';
import { WorldBuilder } from '../builder.js';
import { sampleField } from '../landscape.js';
import { nationalForestCell, trunkSolids } from '../national-forest.js';
import { buildQuarry, NATIONAL_QUARRY, nationalQuarryCells } from '../national-quarry.js';
import { buildNationalWaterwork } from '../national-waterworks.js';
import { buildSettlementOwner, SETTLEMENT_OWNERS, type SettlementOwner } from '../settlement-build.js';
import { sindrSceneGround, sindrSceneSolids, type SindrTrials } from '../sindr-scene.js';
import { SAFETY_FLOOR } from '../town-physics.js';
import { bridgeSolids } from '../wilds-bridges.js';
import { cellSource, ownedSource } from './sources.js';
import { CELL, noSolids, solidsOf, type Frame, type Solids } from './solids.js';
import type { ShapePiece, ShapeSource } from './stream.js';

/** The Sindr scene's frame: its origin in nation metres. */
export const SINDR_FRAME: Frame = { x: ORIGIN.x, z: ORIGIN.z };
/**
 * The water's surface at a point of the Sindr scene (scene metres), or null on dry land: the market canal, the public
 * races, the river, the lake and the sea. A bridge leaves the water under it in place.
 */
export function sindrWaterAt(x: number, z: number): number | null {
  const canal = waterAt(x, z);
  if (canal) return canal.surface;
  const surface = waterHeight(x + ORIGIN.x, z + ORIGIN.z);
  return surface === null ? null : surface - ORIGIN.y;
}

/** Ground cells are sampled every 2 m, as the near terrain is drawn. */
const GROUND_STEP = 2;

export interface SindrShapeOptions {
  trials?: SindrTrials;
  /** The town's solids if a drawn build already made them; built solids-only otherwise. */
  town?: Solids;
  /** The scene's ground height; worked out from the town's built ground otherwise. */
  height?: (x: number, z: number) => number;
  /**
   * The browser builds the ground, settlements, quarry, waterworks and trunks while drawing them and offers their
   * solids to the stream; with `offered` those pieces wait for the offer instead of being built twice.
   */
  offered?: boolean;
}

/** A last floor under the whole scene, below the deepest built ground, so nothing falls forever. */
export function safetyFloor(): Solids {
  const solids = noSolids();
  solids.boxes.push({ x: 0, y: SAFETY_FLOOR - 0.05, z: 0, hx: 2000, hy: 0.05, hz: 2000, q: { x: 0, y: 0, z: 0, w: 1 } });
  return solids;
}

/** The cart Neri takes cover behind in the first mission, by the East Gate road. */
export function missionCover(): Solids {
  const solids = noSolids(), c = IGNIS_MISSION.cover;
  solids.boxes.push({ x: c.x, y: 0.75, z: c.z - 1, hx: 1.8, hy: 0.75, hz: 0.65, q: { x: 0, y: 0, z: 0, w: 1 } });
  return solids;
}

/** One cell of near ground as a height field, sampled exactly as the drawn near terrain is. */
export function groundCell(ix: number, iz: number, height: (x: number, z: number) => number): Solids {
  const solids = noSolids();
  solids.fields.push(sampleField((ix + 0.5) * CELL - ORIGIN.x, (iz + 0.5) * CELL - ORIGIN.z, CELL, CELL, GROUND_STEP, height));
  return solids;
}

/** The cells a settlement owner (a precinct, a rock-house hamlet, a landmark) stands in. */
export function settlementOwnerCells(owner: SettlementOwner): readonly string[] {
  if (owner.kind === 'precinct') return settlementCells(owner.place);
  if (owner.kind === 'landmark') return landmarkCells(owner.landmark);
  return rockGroupCells(owner.group);
}

/** The near ground of every land cell; with `offered` each cell waits for the drawn terrain's own height field. */
export function groundSource(height: (x: number, z: number) => number, offered = false): ShapeSource {
  return {
    name: 'ground',
    at(cell) {
      const [ix, iz] = cell.split(':').map(Number) as [number, number];
      if (!landCell(ix, iz)) return [];
      return [{ id: `ground:${cell}`, cells: [cell], build: offered ? undefined : () => groundCell(ix, iz, height) }];
    },
  };
}

const solidsBuild = (fill: (b: WorldBuilder) => void): Solids => { const b = new WorldBuilder({ low: false, solids: true }); fill(b); return solidsOf(b); };

/** The settlements, rock-house hamlets and landmarks; with `offered` each waits for its drawn build's solids. */
export function settlementSource(offered = false): ShapeSource {
  return ownedSource('settlements', SETTLEMENT_OWNERS.map((owner): ShapePiece => ({
    id: `settlement:${owner.id}`, cells: settlementOwnerCells(owner),
    build: offered ? undefined : () => solidsBuild(b => buildSettlementOwner(b, owner)),
  })));
}

/** Every source of the Sindr scene's shape, for one ShapeStream in the browser or on the server. */
export function sindrShapeSources(options: SindrShapeOptions = {}): ShapeSource[] {
  const trials = options.trials ?? {};
  const height = options.height ?? sindrSceneGround(trials).height;
  const built = (make: () => Solids): (() => Solids) | undefined => options.offered ? undefined : make;

  const town = options.town ?? solidsOf(sindrSceneSolids(trials));
  const floor = safetyFloor();
  const townAndFloor: Solids = { ...town, boxes: [...floor.boxes, ...town.boxes, ...missionCover().boxes] };

  const forest: ShapeSource = {
    name: 'forest',
    at(cell) {
      const [ix, iz] = cell.split(':').map(Number) as [number, number];
      if (!landCell(ix, iz)) return [];
      return [{ id: `forest:${cell}`, cells: [cell], build: built(() => trunkSolids(nationalForestCell(ix, iz), ORIGIN)) }];
    },
  };
  const quarry = ownedSource('quarry', [{
    id: NATIONAL_QUARRY.id, cells: nationalQuarryCells(), build: built(() => solidsBuild(b => buildQuarry(b, ORIGIN, height))),
  }]);
  const waterworks = ownedSource('waterworks', NATIONAL_WATERWORKS.map((work): ShapePiece => ({
    id: `waterworks:${work.id}`, cells: waterworkCells(work), build: built(() => solidsBuild(b => buildNationalWaterwork(b, work))),
  })));
  const bridges = cellSource('bridges', SINDR_FRAME,
    bridgeSolids({ x: ZONE_ORIGINS.sindr.x, y: ZONE_Y.sindr, z: ZONE_ORIGINS.sindr.z }, (x, z) => fromIgnis(x, z) > -2500));
  return [cellSource('town', SINDR_FRAME, townAndFloor), groundSource(height, options.offered), settlementSource(options.offered), quarry, waterworks, bridges, forest];
}
