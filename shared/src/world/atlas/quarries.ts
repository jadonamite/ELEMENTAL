import { QUARRY_PLAN } from './quarry-plan.js';

/**
 * TERRA's stone quarries (LORE.md: "a canyon fortress cut into ochre cliffs"; TERRA is "the richest nation after
 * Chromara"): where a canyon wall in the open country is good sandstone, the quarrymen cut it back in steps and send
 * the dressed blocks off on sledges and carts to build Halda and the forts. Each stands at (x, z), the foot of the cut,
 * its floor at `y`, looking out from the wall along `yaw`. Worked out in atlas/quarry-sites.ts and written down in
 * atlas/quarry-plan.ts.
 */
export interface Quarry { id: string; name: string; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a quarry's middle its cut, yard and heaps reach: the country grows nothing there. */
export const QUARRY_RADIUS = 22;

export const quarries = (): readonly Quarry[] => QUARRY_PLAN;

export function quarriesIn(x0: number, z0: number, x1: number, z1: number): Quarry[] {
  return QUARRY_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a quarry's ground, `margin` metres round it counted in. */
export function onQuarry(x: number, z: number, margin = 0): boolean {
  return QUARRY_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < QUARRY_RADIUS + margin);
}
