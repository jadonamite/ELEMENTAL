import { MILL_PLAN } from './mill-plan.js';

/**
 * AURA's tower mills on its open leas (LORE.md: AURA is the nation of the gales, "high cliffs: wind towers"; the Loom
 * of Gales grinds Hjall's corn): a lone mill on a low rise where the gale is steady, its sails turned into it, the
 * miller's house beside it, a fold of sheep, the grain carted in and the meal carted off. Each stands at (x, z), the
 * mill tower's foot, its floor at `y`, its sails looking along `yaw`. Worked out in atlas/mill-sites.ts and written
 * down in atlas/mill-plan.ts.
 */
export interface Mill { id: string; name: string; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a mill's middle its house, fold and yard reach: the country grows nothing there. */
export const MILL_RADIUS = 22;

export const mills = (): readonly Mill[] => MILL_PLAN;

export function millsIn(x0: number, z0: number, x1: number, z1: number): Mill[] {
  return MILL_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a mill's ground, `margin` metres round it counted in. */
export function onMill(x: number, z: number, margin = 0): boolean {
  return MILL_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < MILL_RADIUS + margin);
}
