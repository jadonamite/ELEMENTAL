import { LEAP_PLAN } from './leap-plan.js';

/**
 * AURA's glider leaps (LORE.md: AURA, "high cliffs: wind towers and rope bridges", favours "an air glider"): on the
 * brinks of its heights, where the ground falls sheer away, a timber launch deck run out over the drop on struts,
 * pale streamers on tall poles to read the gale, a rack of gliders, the keeper's hut, and the gliders' folk waiting
 * their turn. Each stands at (x, z), the deck's root on the brink, its floor at `y`, the deck running out over the drop
 * along `yaw`. Worked out in atlas/leap-sites.ts and written down in atlas/leap-plan.ts.
 */
export interface Leap { id: string; name: string; x: number; y: number; z: number; yaw: number; seed: number }

/** How far round a leap's root its hut, rack and poles reach: the country grows nothing there. */
export const LEAP_RADIUS = 20;

export const leaps = (): readonly Leap[] => LEAP_PLAN;

export function leapsIn(x0: number, z0: number, x1: number, z1: number): Leap[] {
  return LEAP_PLAN.filter(t => t.x >= x0 && t.x < x1 && t.z >= z0 && t.z < z1);
}

/** Whether a point lies on a leap's ground, `margin` metres round it counted in. */
export function onLeap(x: number, z: number, margin = 0): boolean {
  return LEAP_PLAN.some(t => Math.hypot(t.x - x, t.z - z) < LEAP_RADIUS + margin);
}
