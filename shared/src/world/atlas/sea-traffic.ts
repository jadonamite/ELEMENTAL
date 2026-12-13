import { SEA_LANE_PLAN } from './sea-lane-plan.js';

/**
 * Ships under sail on the seas between the lands: round each of the four inner straits (walled in by the march roads'
 * bridges, so no mast ever meets a deck) and round the outer sea along the nations' far coasts. Lanes are worked out
 * in atlas/sea-lanes.ts and written down in atlas/sea-lane-plan.ts; where a ship is at any moment follows from the
 * clock alone, so every player sees the same ship in the same place.
 */
export type ShipKind = 'cog' | 'skiff';
export interface SeaLane { id: string; name: string; points: ReadonlyArray<readonly [number, number]>; length: number; ships: number; kind: ShipKind; turn: 1 | -1 }
export interface ShipAt { lane: string; n: number; kind: ShipKind; x: number; z: number; yaw: number }

export const SHIP_SPEED: Record<ShipKind, number> = { cog: 5.5, skiff: 7.5 };

export const seaLanes = (): readonly SeaLane[] => SEA_LANE_PLAN;

/** The point `s` metres round a lane (wrapping), and the heading there. */
export function alongLane(lane: SeaLane, s: number): { x: number; z: number; yaw: number } {
  const L = lane.length, pts = lane.points;
  let d = ((s % L) + L) % L;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i]!, b = pts[(i + 1) % pts.length]!;
    const seg = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (d <= seg || i === pts.length - 1) {
      const t = seg ? Math.min(1, d / seg) : 0;
      const dx = (b[0] - a[0]) * lane.turn, dz = (b[1] - a[1]) * lane.turn;
      return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, yaw: Math.atan2(dx, dz) };
    }
    d -= seg;
  }
  return { x: pts[0]![0], z: pts[0]![1], yaw: 0 };
}

/** Every ship's place at a time, in seconds (the same clock for everyone). */
export function shipsAt(seconds: number): ShipAt[] {
  const out: ShipAt[] = [];
  for (const lane of SEA_LANE_PLAN) {
    for (let n = 0; n < lane.ships; n++) {
      const s = lane.turn * seconds * SHIP_SPEED[lane.kind] + (lane.length * n) / lane.ships;
      out.push({ lane: lane.id, n, kind: lane.kind, ...alongLane(lane, s) });
    }
  }
  return out;
}
