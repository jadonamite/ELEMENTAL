import { LANDING_PLAN } from './landing-plan.js';

/**
 * The fishing landings below the hamlets that lie near the sea: worked out in atlas/shore-landings.ts (from the
 * hamlets and the coast) and written down in atlas/landing-plan.ts, so the country and the builders read a plain list.
 *
 * A landing stands at its shore point (x, z), the ground there at `y`, looking out to sea along `yaw` (local +z is
 * seaward); its jetty runs `jetty` metres out from the shore.
 */
export interface ShoreLanding { id: string; hamlet: string; land: 'AQUES' | 'TERRA' | 'AURA' | 'IGNIS'; x: number; z: number; y: number; yaw: number; jetty: number; seed: number }

/** How far round a landing's shore point its gear and boats stand: the country grows nothing there. */
export const LANDING_RADIUS = 34;

export const shoreLandings = (): readonly ShoreLanding[] => LANDING_PLAN;

/** The landings whose shore point lies in a square. */
export function landingsIn(x0: number, z0: number, x1: number, z1: number): ShoreLanding[] {
  return LANDING_PLAN.filter(l => l.x >= x0 && l.x < x1 && l.z >= z0 && l.z < z1);
}

/** Whether a point stands on a landing's ground, `margin` metres round it counted in. */
export function onLanding(x: number, z: number, margin = 0): boolean {
  return LANDING_PLAN.some(l => Math.hypot(l.x - x, l.z - z) < LANDING_RADIUS + margin);
}
