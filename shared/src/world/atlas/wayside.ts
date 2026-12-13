import { WAYSIDE_PLAN } from './wayside-plan.js';

/**
 * Stops along the open roads where no hamlet stands, so a long march is never bare for long: a wayside shelter (a
 * roofed bench, a trough and a hitching rail, where carters rest the beasts) or a travellers' camp (a cart drawn off
 * the road, a fire ring and bedrolls, two people taking their ease). Worked out in atlas/wayside-stops.ts from the
 * graded roads and written down in atlas/wayside-plan.ts; each stands set back off the road on firm, level ground,
 * never near a hamlet, a field, a landing, the road foes, the city or a zone's own ground, facing the road along `yaw`
 * (local +z).
 */
export type WaysideKind = 'shelter' | 'camp';
export interface WaysideStop { id: string; kind: WaysideKind; x: number; y: number; z: number; yaw: number; land: 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'WILD'; seed: number }

/** How far round a stop's middle its things stand: the country grows nothing there. */
export const WAYSIDE_CLEAR = 11;

export const waysideStops = (): readonly WaysideStop[] => WAYSIDE_PLAN;

/** The stops in a square. */
export function waysideIn(x0: number, z0: number, x1: number, z1: number): WaysideStop[] {
  return WAYSIDE_PLAN.filter(w => w.x >= x0 && w.x < x1 && w.z >= z0 && w.z < z1);
}

/** Whether a point lies on a stop's ground, `margin` metres round it counted in. */
export function onWayside(x: number, z: number, margin = 0): boolean {
  return WAYSIDE_PLAN.some(w => Math.hypot(w.x - x, w.z - z) < WAYSIDE_CLEAR + margin);
}
