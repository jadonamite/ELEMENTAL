import { openRoadAt } from './ground.js';

/** Whether a point is clear of the roads by `margin` metres past their edge. */
export function offRoad(x: number, z: number, margin: number): boolean {
  const road = openRoadAt(x, z);
  return !road || road.distance > road.road.width / 2 + margin;
}
