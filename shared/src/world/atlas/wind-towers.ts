import { WIND_TOWER_PLAN } from './wind-tower-plan.js';

/**
 * AURA's high wind towers (LORE.md: "high cliffs: wind towers and rope bridges"): a tall pale tower on a crest of the
 * heights, its sails turned to the gale (its people call it a gale tower, the old word being banished), a gallery round its top, a keeper's hut at its foot. They stand on the high
 * ground the farms leave empty, where the land is too steep to plough. Worked out in atlas/high-towers.ts and written
 * down in atlas/wind-tower-plan.ts. Each stands at (x, z), its floor at `y`, its sails facing along `yaw`.
 */
export interface WindTower { id: string; name: string; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a tower's middle its plinth, hut and stays reach: the country grows nothing there. */
export const WIND_TOWER_RADIUS = 16;

export const windTowers = (): readonly WindTower[] => WIND_TOWER_PLAN;

export function windTowersIn(x0: number, z0: number, x1: number, z1: number): WindTower[] {
  return WIND_TOWER_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a tower's ground, `margin` metres round it counted in. */
export function onWindTower(x: number, z: number, margin = 0): boolean {
  return WIND_TOWER_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < WIND_TOWER_RADIUS + margin);
}
