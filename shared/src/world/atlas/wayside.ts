import { WAYSIDE_PLAN } from './wayside-plan.js';

/**
 * Stops along the open roads where no hamlet stands, so a long march is never bare for long: a wayside shelter (a
 * roofed bench, a trough and a hitching rail, where carters rest the beasts) or a travellers' camp (a cart drawn off
 * the road, a fire ring and bedrolls, two people taking their ease). Worked out in atlas/wayside-stops.ts from the
 * graded roads and written down in atlas/wayside-plan.ts. Where a road comes ashore into a nation (off a bridge over the
 * straits, or out of the wild isles), the nation keeps a border watch instead (docs/LORE.md: the nations are at war
 * from the start, with hostile borders): a stone watchtower in its colours, a raised barrier and its guards. Each
 * stands set back off the road on firm, level ground, never near a hamlet, a field, a landing, the road foes, the city
 * or a zone's own ground, facing the road along `yaw` (local +z).
 */
export type WaysideKind = 'shelter' | 'camp' | 'watch';
export interface WaysideStop {
  id: string; kind: WaysideKind; x: number; y: number; z: number; yaw: number; land: 'IGNIS' | 'AQUES' | 'TERRA' | 'AURA' | 'WILD'; seed: number;
  /** A border watch's name, shown as the walker reaches it. */
  name?: string;
}

/** How far round a stop's middle its things stand: the country grows nothing there. */
export const WAYSIDE_CLEAR = 11;
/** A border watch's ground reaches out to its barrier and flags at the road's edge. */
export const WATCH_CLEAR = 19;
/** How far round this stop's middle its things stand. */
export const stopClear = (w: WaysideStop): number => (w.kind === 'watch' ? WATCH_CLEAR : WAYSIDE_CLEAR);

export const waysideStops = (): readonly WaysideStop[] => WAYSIDE_PLAN;

/** The stops in a square. */
export function waysideIn(x0: number, z0: number, x1: number, z1: number): WaysideStop[] {
  return WAYSIDE_PLAN.filter(w => w.x >= x0 && w.x < x1 && w.z >= z0 && w.z < z1);
}

/** Whether a point lies on a stop's ground, `margin` metres round it counted in. */
export function onWayside(x: number, z: number, margin = 0): boolean {
  return WAYSIDE_PLAN.some(w => Math.hypot(w.x - x, w.z - z) < stopClear(w) + margin);
}
