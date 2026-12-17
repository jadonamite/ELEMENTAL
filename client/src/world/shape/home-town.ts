import { homeTownByZone, type HomeTown, type HomeZone } from '../../../../shared/src/world/home/hometowns.js';
import { landGround, underWater, type NationLand } from '../../../../shared/src/world/home/nation-lands.js';
import { NATION_LANDS } from '../../../../shared/src/world/home/nation-world.js';
import { WorldBuilder } from '../builder.js';
import { buildTownField } from '../home-field.js';
import { buildHomeTown } from '../home-town-city.js';
import { buildNationLand } from '../nation-land-build.js';
import { cellSource, safetyFloor } from './sources.js';
import { CELL, solidsOf, type Frame, type HeightField, type Solids } from './solids.js';
import type { ShapeSource } from './stream.js';

/** A home town's scene keeps its own metres: the town's middle at the origin, its land round it. */
export const HOME_FRAME: Frame = { x: 0, z: 0 };

/** The land's height grid as a physics field: the same samples the land's mesh is drawn from. */
export function landField(land: NationLand): HeightField {
  const g = landGround(land);
  const width = g.nx * g.step, depth = g.nz * g.step;
  return { width, depth, cx: g.x0 + width / 2, cz: g.z0 + depth / 2, nx: g.nx, nz: g.nz, heights: g.heights };
}

/** Raises everything that stands in a home town's scene into the builder: the town in its walls, its land, its field. */
export function raiseHomeTown(b: WorldBuilder, town: HomeTown): void {
  buildHomeTown(b, town);
  buildNationLand(b, NATION_LANDS[town.zone]);
  buildTownField(b, town);
}

/** The town, its land and its field as solids alone, as the game server builds them. */
export function homeTownSolids(town: HomeTown): Solids {
  const b = new WorldBuilder({ low: false, solids: true });
  raiseHomeTown(b, town);
  return solidsOf(b);
}

export interface HomeTownShapeOptions {
  /** The town's solids if a drawn build already made them; built solids-only otherwise. */
  town?: Solids;
}

/**
 * Every source of a home town's shape, for one ShapeStream in the browser or on the server: the town's walls, houses
 * and bridges, what stands on its land, the land's ground and the last floor under it all.
 */
export function homeTownShapeSources(zone: HomeZone, options: HomeTownShapeOptions = {}): ShapeSource[] {
  const town = homeTownByZone(zone)!;
  const built = options.town ?? homeTownSolids(town);
  const floor = safetyFloor();
  const all: Solids = { ...built, boxes: [...floor.boxes, ...built.boxes], fields: [landField(NATION_LANDS[zone]), ...built.fields] };
  return [cellSource(`${zone}-town`, HOME_FRAME, all)];
}

/**
 * The still water's surface at a point of a home town's scene, or null on dry land: the delta's channels and the
 * sea round Keld; the town's own floor stands over everything inside its walls.
 */
export function homeWaterAt(zone: HomeZone): (x: number, z: number) => number | null {
  const land = NATION_LANDS[zone], town = homeTownByZone(zone)!, b = town.bounds, m = 4;
  return (x, z) => {
    if (x > b.x0 - m && x < b.x1 + m && z > b.z0 - m && z < b.z1 + m) return null;
    return land.water !== null && underWater(land, x, z) ? land.water : null;
  };
}

/** The cells a home town's scene spans: its land's ground, every metre of it. */
export function homeCells(zone: HomeZone): { x0: number; x1: number; z0: number; z1: number } {
  const g = landGround(NATION_LANDS[zone]);
  return {
    x0: Math.floor(g.x0 / CELL), x1: Math.floor((g.x0 + g.nx * g.step) / CELL),
    z0: Math.floor(g.z0 / CELL), z1: Math.floor((g.z0 + g.nz * g.step) / CELL),
  };
}
