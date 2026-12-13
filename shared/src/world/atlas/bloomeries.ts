import { BLOOMERY_PLAN } from './bloomery-plan.js';

/**
 * IGNIS's bloomeries (LORE.md: a volcanic forge nation): the iron burners out in its open country, where the ore lies
 * near the surface and the woods give charcoal. A clay shaft furnace glowing at its mouth, charcoal clamps smoking
 * under their turf, heaps of ore and slag, a shed over the anvil and the people who work it. Worked out in
 * atlas/bloomery-sites.ts and written down in atlas/bloomery-plan.ts. Each stands at (x, z) on level ground at `y`,
 * its furnace's mouth looking along `yaw`.
 */
export interface Bloomery { id: string; name: string; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a bloomery's middle its works reach: the country grows nothing there. */
export const BLOOMERY_RADIUS = 18;

export const bloomeries = (): readonly Bloomery[] => BLOOMERY_PLAN;

export function bloomeriesIn(x0: number, z0: number, x1: number, z1: number): Bloomery[] {
  return BLOOMERY_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a bloomery's ground, `margin` metres round it counted in. */
export function onBloomery(x: number, z: number, margin = 0): boolean {
  return BLOOMERY_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < BLOOMERY_RADIUS + margin);
}
