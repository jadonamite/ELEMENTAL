import { RUIN_PLAN } from './ruin-plan.js';

/**
 * Ruins from before the Edict, out in each nation's country and on the wild isles (LORE.md, section 14): a broken
 * court of columns and walls, the old names of the elements still carved into its stones, and a stair going down
 * into the ground, choked with fallen stone. Worked out in atlas/old-ruins.ts and written down in atlas/ruin-plan.ts.
 * Each stands at (x, z), its court's floor at `y`, its stair at the far end of the court along `yaw` (local -z).
 */
export interface OldRuin { id: string; name: string; land: 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'WILD'; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a ruin's middle its stones lie: the country grows nothing there. */
export const RUIN_RADIUS = 22;

export const oldRuins = (): readonly OldRuin[] => RUIN_PLAN;

export function ruinsIn(x0: number, z0: number, x1: number, z1: number): OldRuin[] {
  return RUIN_PLAN.filter(r => r.x >= x0 && r.x < x1 && r.z >= z0 && r.z < z1);
}

/** Whether a point lies on a ruin's ground, `margin` metres round it counted in. */
export function onRuin(x: number, z: number, margin = 0): boolean {
  return RUIN_PLAN.some(r => Math.hypot(r.x - x, r.z - z) < RUIN_RADIUS + margin);
}
