import { SETTLEMENTS } from './pins.js';

/**
 * Where the capital looks out from: the top tier of Brandr's Keep on Sindr's summit crag (SINDR-CITY-PLAN: keep
 * at local x 178, z -182, y 30 on LEGACY_SINDR_ORIGIN), a standing eye 18 m over the keep's floor.
 */
export const CAPITAL_EYE = { x: 7053, z: 8818, y: 430 } as const;
/** Ground in a sight valley stays this far under the line, so trees on its floor do not close it. */
export const SIGHT_MARGIN = 24;
/** Full depth within this many metres of the line; back to the untouched land at `SIGHT_EDGE`. */
const SIGHT_CORE = 160;
const SIGHT_EDGE = 700;
/** The valley starts clear of the capital's own pad. */
const SIGHT_START: readonly [number, number] = [350, 800];
/**
 * It is gone by the edge of the land a settlement's floor blends from, and its floor climbs to that head at this
 * grade at most, so a deep cut ends in a long rise instead of a wall.
 */
const HEAD_GRADE = 0.3;
/** The line aims this far over a settlement's ground: the roofs, not the doorsteps. */
const ROOF = 8;
/** A cut never takes land below this much over its river's water, nor below the beach. */
const RIVER_BANK = 2;

export interface SightLine { name: string; x: number; z: number; length: number }

/** One line per settlement from the capital's eye to the built precinct. */
export const SIGHT_LINES: readonly SightLine[] = SETTLEMENTS.filter(p => p.name !== 'Sindr').map(p => {
  const x = p.x + p.dx, z = p.z + p.dz;
  return { name: p.name, x, z, length: Math.hypot(x - CAPITAL_EYE.x, z - CAPITAL_EYE.z) };
});

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t);
};
/** The smaller of two heights, the crease rounded over `k` metres. */
const smoothMin = (a: number, b: number, k: number): number => Math.min(a, b) - k / 4 * Math.max(0, 1 - Math.abs(a - b) / k) ** 2;

/**
 * The capital sees its nation. Along the line from Sindr's upper town to every settlement the land is held under
 * the line by `SIGHT_MARGIN`, so ridges and the trees on them never stand between the capital and a settlement's
 * roofs. The hold eases out sideways and at both ends, so each line reads as a valley opening from the city.
 * `target(line)` is the land at that settlement before any sight valley, so the line aims at real roofs; `reach(line)`
 * is how far that settlement reshapes the land round it, where its valley must already be gone.
 * `floor` is the lowest the land may go here (its river or beach); `open` (0..1) is how far the land here may be cut.
 */
export function sightValley(x: number, z: number, h: number, floor: number, target: (line: SightLine) => number, reach: (line: SightLine) => number, open = 1): number {
  if (open <= 0) return h;
  for (const line of SIGHT_LINES) {
    const dx = line.x - CAPITAL_EYE.x, dz = line.z - CAPITAL_EYE.z;
    const along = ((x - CAPITAL_EYE.x) * dx + (z - CAPITAL_EYE.z) * dz) / line.length;
    const stop = line.length - reach(line);
    if (along <= SIGHT_START[0] || along >= stop) continue;
    const side = Math.abs((x - CAPITAL_EYE.x) * dz - (z - CAPITAL_EYE.z) * dx) / line.length;
    if (side >= SIGHT_EDGE) continue;
    const weight = open * smooth(SIGHT_EDGE, SIGHT_CORE, side) * smooth(SIGHT_START[0], SIGHT_START[1], along);
    if (weight <= 0) continue;
    const t = along / line.length, roof = target(line) + ROOF;
    const cap = Math.max(floor, CAPITAL_EYE.y + (roof - CAPITAL_EYE.y) * t - SIGHT_MARGIN);
    const cut = (h - smoothMin(h, cap, 40)) * weight;
    h -= smoothMin(cut, HEAD_GRADE * (stop - along), 8);
  }
  return h;
}

export { RIVER_BANK };
