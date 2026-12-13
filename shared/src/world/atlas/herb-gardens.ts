import { HERB_GARDEN_PLAN } from './herb-garden-plan.js';

/**
 * AQUES's herb gardens (LORE.md: the healers): where its healers grow their herbs out in the open delta. A healer's
 * house on stilts with its drying loft, raised beds of herbs behind a wattle fence, a stone-edged soaking pool, racks
 * of drying bundles, beehives, and the healer and gardeners at work. Worked out in
 * atlas/herb-garden-sites.ts and written down in atlas/herb-garden-plan.ts. Each stands at (x, z) on level ground at `y`,
 * its house's door looking along `yaw`.
 */
export interface HerbGarden { id: string; name: string; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a herb garden's middle its beds reach: the country grows nothing there. */
export const HERB_GARDEN_RADIUS = 20;

export const herbGardens = (): readonly HerbGarden[] => HERB_GARDEN_PLAN;

export function herbGardensIn(x0: number, z0: number, x1: number, z1: number): HerbGarden[] {
  return HERB_GARDEN_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a herb garden's ground, `margin` metres round it counted in. */
export function onHerbGarden(x: number, z: number, margin = 0): boolean {
  return HERB_GARDEN_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < HERB_GARDEN_RADIUS + margin);
}
