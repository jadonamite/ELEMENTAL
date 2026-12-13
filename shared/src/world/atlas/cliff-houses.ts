import { CLIFF_HOUSE_PLAN } from './cliff-house-plan.js';

/**
 * TERRA's cliff houses (LORE.md: "a canyon fortress cut into ochre cliffs"): dwellings cut into the foot of a canyon
 * wall in the open country, a second row set back on the first one's roofs and reached by ladders, the canyon floor
 * in front their yard. They stand where the mesas break off, the steep land the farms leave empty. Worked out in
 * atlas/cliff-house-sites.ts and written down in atlas/cliff-house-plan.ts. Each stands at (x, z), the foot of its
 * cliff, its yard's floor at `y`, looking out from the cliff along `yaw`; `fronts` dwellings wide.
 */
export interface CliffHouses { id: string; name: string; x: number; y: number; z: number; yaw: number; fronts: number; seed: number }

/** How far round a cliff house's middle its fronts and yard reach: the country grows nothing there. */
export const CLIFF_HOUSE_RADIUS = 26;

export const cliffHouses = (): readonly CliffHouses[] => CLIFF_HOUSE_PLAN;

export function cliffHousesIn(x0: number, z0: number, x1: number, z1: number): CliffHouses[] {
  return CLIFF_HOUSE_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a cliff house's ground, `margin` metres round it counted in. */
export function onCliffHouses(x: number, z: number, margin = 0): boolean {
  return CLIFF_HOUSE_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < CLIFF_HOUSE_RADIUS + margin);
}
