/** A point or a direction, metres. Plain data so both the server and the browser can hand them in. */
export interface Vec3 { x: number; y: number; z: number }
/** A point on the ground plane. */
export interface Flat { x: number; z: number }

export const vec = (x = 0, y = 0, z = 0): Vec3 => ({ x, y, z });
export const copy = (v: Vec3): Vec3 => ({ x: v.x, y: v.y, z: v.z });
export const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
/** Flat distance between two points, ignoring height. */
export const flatDistance = (a: Flat, b: Flat): number => Math.hypot(b.x - a.x, b.z - a.z);
/** Bearing from a to b, `atan2(dx, dz)`: 0 faces +z. */
export const bearing = (a: Flat, b: Flat): number => Math.atan2(b.x - a.x, b.z - a.z);
/** A body's chest, where strikes travel to and from. */
export const chest = (feet: Vec3): Vec3 => ({ x: feet.x, y: feet.y + 1.15, z: feet.z });

/** True when `target` lies within `halfAngle` either side of `facing`, seen from `from`. */
export function inFront(from: Flat, facing: number, target: Flat, halfAngle: number): boolean {
  return Math.abs(wrap(bearing(from, target) - facing)) <= halfAngle;
}

/** Unit vector on the ground from `from` toward `to`; +z when they stand on one spot. */
export function awayFrom(from: Flat, to: Flat): Vec3 {
  const x = to.x - from.x, z = to.z - from.z;
  const d = Math.hypot(x, z);
  return d < 1e-2 ? { x: 0, y: 0, z: 1 } : { x: x / d, y: 0, z: z / d };
}
