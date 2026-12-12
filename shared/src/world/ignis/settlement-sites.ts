import type { BuildingKind, BuildingSite } from './building-sites.js';
import { BUILDING_VARIANTS, footprintsOverlap } from './building-sites.js';
import { LANDMARKS } from './landmarks.js';
import { siteToWorld } from './rock-sites.js';

/**
 * The settlement plans, authored as site lists over their own street plans: Terrace village on its terraced
 * fields and Pinewatch in the pine wood (nation step 2), then March station, Crown Lake, Salt Quay and the East
 * Border Fort, laid out round the works their industries already had. Each street plan starts on the road that
 * arrives at the settlement (`route-plans.ts`: `terrace-arrival`, `forest`), so the village faces its road
 * instead of the shared one-lane cross. Buildings are placed along the lanes; the ground those lanes and pads
 * need is shaped in `settlement-ground.ts` from these same numbers.
 *
 * Conventions are the rock houses': a site's `x`/`z` is the footprint centre, `yaw` is Three's `rotation.y`
 * with local +z on the front, `siteToWorld` is the only place a site is turned, and every site's `landing` is
 * the lane height at its own frontage.
 */

/** A lane vertex with the height the lane holds there, metres ASL. */
export interface LanePoint { x: number; z: number; h: number }
export interface SettlementLane {
  id: string;
  /** Metres of walking surface. */
  width: number;
  points: readonly LanePoint[];
}
/** A levelled field patch: a rectangle about its centre, `w` along local x. */
export interface SettlementField {
  id: string; x: number; z: number; w: number; d: number; yaw: number; level: number;
}
export interface SettlementPlan {
  id: string;
  name: string;
  /** Precinct centre, nation-global metres. */
  x: number; z: number;
  /** Level precinct floor the site pads and lanes are cut to, metres ASL. */
  floor: number;
  industry: 'farming' | 'forestry' | 'fishing' | 'port' | 'station' | 'fort';
  lanes: readonly SettlementLane[];
  /** Narrow earth paths from the lanes out between the fields, at walking grade. */
  fieldPaths: readonly SettlementLane[];
  fields: readonly SettlementField[];
  sites: readonly BuildingSite[];
  /** The repair room, one of `sites`; the settlement's shrine stands beside its front. */
  repair: BuildingSite;
  /** The shrine's centre, nation-global metres. */
  shrine: { x: number; z: number };
  /** Metres from the precinct centre the plan reaches, footprints included. */
  reach: number;
  /**
   * `precinct` when every lane and pad stands on ground the land already holds at that height (the precinct's level
   * floor, or the strand's own ground), so the plan shapes nothing: a pad's join widens with the height it takes
   * up, and next to hills that would pull them down a long way off. Shaped from the plan otherwise.
   */
  ground?: 'precinct';
}

/** Nearest point on a lane: distance and the lane's held height there. Held height is linear along a segment. */
export function laneNear(lane: SettlementLane, x: number, z: number): { distance: number; h: number } {
  let distance = Infinity, h = lane.points[0]!.h;
  for (let i = 1; i < lane.points.length; i++) {
    const a = lane.points[i - 1]!, b = lane.points[i]!;
    const dx = b.x - a.x, dz = b.z - a.z, l2 = dx * dx + dz * dz;
    const t = l2 ? Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / l2)) : 0;
    const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
    if (d < distance) { distance = d; h = a.h + (b.h - a.h) * t; }
  }
  return { distance, h };
}

/** A point and frame at `station` metres along a lane; `nx`/`nz` is the left normal of travel. */
export function laneAt(lane: SettlementLane, station: number): { x: number; z: number; h: number; nx: number; nz: number } {
  let left = Math.max(0, station);
  for (let i = 1; i < lane.points.length; i++) {
    const a = lane.points[i - 1]!, b = lane.points[i]!;
    const dx = b.x - a.x, dz = b.z - a.z, length = Math.hypot(dx, dz);
    if (left <= length || i === lane.points.length - 1) {
      const t = length ? Math.min(1, left / length) : 0;
      const run = length || 1;
      return { x: a.x + dx * t, z: a.z + dz * t, h: a.h + (b.h - a.h) * t, nx: dz / run, nz: -dx / run };
    }
    left -= length;
  }
  const p = lane.points[lane.points.length - 1]!;
  return { x: p.x, z: p.z, h: p.h, nx: 0, nz: 1 };
}

export function laneLength(lane: SettlementLane): number {
  let total = 0;
  for (let i = 1; i < lane.points.length; i++) {
    total += Math.hypot(lane.points[i]!.x - lane.points[i - 1]!.x, lane.points[i]!.z - lane.points[i - 1]!.z);
  }
  return total;
}

/**
 * One site on a lane's side. `setback` is from the lane centre to the front wall; the front faces the lane.
 * `side` +1 is the lane's left of travel, -1 its right.
 */
export interface SiteRequest {
  settlement: string;
  lane: SettlementLane;
  station: number;
  side: 1 | -1;
  setback: number;
  variant: number;
  id: string;
  door?: number;
  kind?: BuildingKind;
}

/** Front-wall setback that keeps a 3.5 m walk between the lane's edge and every doorstep. */
export const LANE_WALK = 3.5;

export function siteOnLane(req: SiteRequest): BuildingSite {
  const variant = BUILDING_VARIANTS[req.variant];
  if (!variant) throw new Error(`no building variant ${req.variant}`);
  const p = laneAt(req.lane, req.station);
  const offset = req.setback + variant.d / 2;
  const ox = p.nx * req.side, oz = p.nz * req.side;
  return {
    id: req.id,
    settlement: req.settlement,
    x: p.x + ox * offset, z: p.z + oz * offset,
    // The front (local +z) looks back at the lane: local +z maps to (-ox, -oz).
    yaw: Math.atan2(-ox, -oz),
    w: variant.w, d: variant.d, floors: variant.floors,
    kind: req.kind ?? variant.kind, variant: req.variant,
    door: req.door ?? 0,
    sill: p.h + 0.3, landing: p.h,
    access: variant.access,
  };
}

/** Sites along one lane side at the given stations. */
function row(settlement: string, lane: SettlementLane, side: 1 | -1, stations: readonly number[],
  plan: { setback: number; variants: readonly number[]; prefix: string },
  overrides: Readonly<Record<number, { variant: number; kind?: BuildingKind; door?: number }>> = {}): BuildingSite[] {
  return stations.map((station, i) => {
    const pick = overrides[i] ?? { variant: plan.variants[i % plan.variants.length]! };
    return siteOnLane({
      settlement, lane, station, side, setback: plan.setback, variant: pick.variant,
      ...(pick.kind === undefined ? {} : { kind: pick.kind }),
      ...(pick.door === undefined ? {} : { door: pick.door }),
      id: `ignis:building:${plan.prefix}:${side > 0 ? 'l' : 'r'}${i}`,
    });
  });
}

const stationRange = (from: number, to: number, step: number): number[] => {
  const stations: number[] = [];
  for (let s = from; s <= to + 1e-9; s += step) stations.push(Math.round(s * 10) / 10);
  return stations;
};

// ---------------------------------------------------------------------------------------------------------------
// Terrace village: the street leaves the arriving road's end heading south-east, with an upper lane into the
// terraced fields and a lower lane along the scarp. 35 buildings, 6 fields, 2 field paths.
// ---------------------------------------------------------------------------------------------------------------

const TERRACE_STREET: SettlementLane = {
  // The arriving road ends on (9200, 10800) coming from (9147, 10842); the street carries on along that bearing,
  // so no site stands inside the road's shoulder and the village opens away from the road.
  id: 'terrace-street', width: 5.5,
  points: [{ x: 9200, z: 10800, h: 240 }, { x: 9340, z: 10690, h: 243 }, { x: 9480, z: 10595, h: 248 }],
};
const TERRACE_UPPER: SettlementLane = {
  // Leaves the street at station 120 and runs north toward the river, ending on the bank above it.
  id: 'terrace-upper-lane', width: 4,
  points: [{ x: 9294, z: 10726, h: 242 }, { x: 9280, z: 10860, h: 237.5 }, { x: 9200, z: 10970, h: 237 }],
};
const TERRACE_LOWER: SettlementLane = {
  // Leaves the street at station 260 and runs east along the scarp.
  id: 'terrace-lower-lane', width: 4,
  points: [{ x: 9408, z: 10644, h: 245.4 }, { x: 9510, z: 10690, h: 240 }, { x: 9620, z: 10710, h: 240 }, { x: 9720, z: 10670, h: 247 }],
};
// The village keeps to the south bank: no lane or path crosses the river until it has a bridge.
const TERRACE_PATH_WEST: SettlementLane = {
  id: 'terrace-west-path', width: 2,
  points: [{ x: 9200, z: 10970, h: 237 }, { x: 9175, z: 10945, h: 237 }, { x: 9150, z: 10925, h: 239 }],
};
const TERRACE_PATH_NORTH: SettlementLane = {
  id: 'terrace-north-path', width: 2,
  points: [{ x: 9200, z: 10970, h: 237 }, { x: 9240, z: 10960, h: 234.7 }, { x: 9262, z: 10952, h: 234 }],
};
const TERRACE_PATH_SOUTH: SettlementLane = {
  id: 'terrace-south-path', width: 2,
  points: [{ x: 9460, z: 10600, h: 247.5 }, { x: 9400, z: 10570, h: 249 }, { x: 9342, z: 10572, h: 249 }],
};
const TERRACE_PATH_EAST: SettlementLane = {
  id: 'terrace-east-path', width: 2,
  points: [{ x: 9720, z: 10670, h: 247 }, { x: 9700, z: 10790, h: 237 }, { x: 9660, z: 10870, h: 232 }, { x: 9610, z: 10930, h: 229 }, { x: 9555, z: 10960, h: 228 }],
};

/**
 * One field per terrace band, each rectangle inside a band the land already holds flat, so a field levels what
 * is there instead of raising a mound: every `level` is a multiple of `TERRACE_STEP` and within 0.15 m of the
 * ground under the whole rectangle. Neighbouring bands stand 3 m apart, so a bank between fields is one step.
 */
const TERRACE_FIELDS: readonly SettlementField[] = [
  { id: 'terrace-field-upper', x: 9284, z: 10944, w: 44, d: 26, yaw: 0.7, level: 234 },
  { id: 'terrace-field-west', x: 9132, z: 10904, w: 44, d: 26, yaw: 0.7, level: 240 },
  { id: 'terrace-field-east', x: 9490, z: 10990, w: 44, d: 26, yaw: 0.7, level: 228 },
  { id: 'terrace-field-south', x: 9316, z: 10574, w: 44, d: 26, yaw: 0.2, level: 249 },
  { id: 'terrace-field-lower', x: 9556, z: 10856, w: 56, d: 32, yaw: 0, level: 231 },
  { id: 'terrace-field-far', x: 9654, z: 10934, w: 44, d: 26, yaw: -0.2, level: 228 },
];

const TERRACE_SETTLEMENT = 'ignis:settlement:terrace-village';
/** Street houses stand 9 m off the centreline: past the road's margin and clear of its shoulder. */
const STREET_SETBACK = 9;
const TERRACE_SITES: readonly BuildingSite[] = [
  ...row(TERRACE_SETTLEMENT, TERRACE_STREET, 1, stationRange(30, 340, 25.83), {
    setback: STREET_SETBACK, variants: [0, 1, 3, 0, 2], prefix: 'terrace-street',
  }, {
    5: { variant: 5, kind: 'shop', door: 1.6 },
  }),
  // The right side leaves the lower lane's junction (station 260) open.
  ...row(TERRACE_SETTLEMENT, TERRACE_STREET, -1, [...stationRange(36, 236, 25), 290, 315, 340], {
    setback: STREET_SETBACK, variants: [1, 0, 2, 4, 0], prefix: 'terrace-street',
  }, {
    2: { variant: 5, kind: 'shop', door: -1.4 },
    6: { variant: 9, kind: 'landmark' },
  }),
  ...row(TERRACE_SETTLEMENT, TERRACE_UPPER, 1, [40, 80, 120, 160, 200, 240], {
    setback: LANE_WALK + 2, variants: [0, 2, 1, 0, 3], prefix: 'terrace-upper',
  }, {
    5: { variant: 6, kind: 'works' },
  }),
  ...row(TERRACE_SETTLEMENT, TERRACE_LOWER, 1, [90, 150, 210, 270], {
    setback: LANE_WALK + 2, variants: [0, 1, 0], prefix: 'terrace-lower',
  }),
];

// ---------------------------------------------------------------------------------------------------------------
// Pinewatch: the street leaves the forest road's end heading south, the saw lane runs east with the mill and the
// timber yard, and cottages line the west lane. 25 buildings, two of them works.
// ---------------------------------------------------------------------------------------------------------------

const PINEWATCH_STREET: SettlementLane = {
  // The forest road ends on (4500, 5500) coming from (4521, 5554); the street carries on along that bearing.
  id: 'pinewatch-street', width: 5.5,
  points: [{ x: 4500, z: 5500, h: 634 }, { x: 4430, z: 5320, h: 629.5 }, { x: 4370, z: 5140, h: 626 }],
};
const PINEWATCH_SAW: SettlementLane = {
  id: 'pinewatch-saw-lane', width: 4,
  points: [{ x: 4471, z: 5425, h: 632.1 }, { x: 4580, z: 5420, h: 633 }, { x: 4690, z: 5400, h: 633.5 }, { x: 4800, z: 5380, h: 634 }],
};
const PINEWATCH_WEST: SettlementLane = {
  id: 'pinewatch-west-lane', width: 4,
  points: [{ x: 4409, z: 5257, h: 628.3 }, { x: 4300, z: 5270, h: 628 }, { x: 4190, z: 5290, h: 629 }, { x: 4090, z: 5310, h: 630 }],
};
const PINEWATCH_SPUR: SettlementLane = {
  id: 'pinewatch-south-spur', width: 3.5,
  points: [{ x: 4384, z: 5181, h: 626.8 }, { x: 4280, z: 5200, h: 627 }, { x: 4180, z: 5220, h: 628 }],
};

const PINEWATCH_SETTLEMENT = 'ignis:settlement:pinewatch';
const PINEWATCH_SITES: readonly BuildingSite[] = [
  ...row(PINEWATCH_SETTLEMENT, PINEWATCH_STREET, 1, stationRange(32, 375, 42.875), {
    setback: STREET_SETBACK, variants: [0, 1, 2, 0, 3], prefix: 'pinewatch-street',
  }, {
    4: { variant: 5, kind: 'shop', door: 1.5 },
  }),
  ...row(PINEWATCH_SETTLEMENT, PINEWATCH_STREET, -1, stationRange(40, 378, 48.285), {
    setback: STREET_SETBACK, variants: [0, 2, 1, 0], prefix: 'pinewatch-street',
  }),
  ...row(PINEWATCH_SETTLEMENT, PINEWATCH_SAW, -1, [30, 120, 210, 275], {
    setback: LANE_WALK + 4, variants: [0], prefix: 'pinewatch-saw',
  }, {
    1: { variant: 7, kind: 'works' },
    2: { variant: 8, kind: 'works' },
  }),
  ...row(PINEWATCH_SETTLEMENT, PINEWATCH_WEST, -1, [50, 110, 170, 230], {
    setback: LANE_WALK + 2, variants: [0, 1, 0], prefix: 'pinewatch-west',
  }),
];

const REPAIR_VARIANT = BUILDING_VARIANTS.findIndex(v => v.name === 'repair room');

function repairRoom(settlement: string, lane: SettlementLane, station: number, side: 1 | -1): BuildingSite {
  return siteOnLane({ settlement, lane, station, side, setback: LANE_WALK + 2, variant: REPAIR_VARIANT, kind: 'works',
    id: `ignis:building:${settlement.split(':').pop()}:repair` });
}

/** The shrine's square pad, wide enough for its 3 m stone ring. */
export const SHRINE_PAD = 6;
/** Metres between the shrine's pad and any footprint: both pads' two-metre aprons and the 2 m gap between them,
 * so the ring's pad never shares flat ground with a house standing at another height. */
const SHRINE_CLEAR = 6;

/**
 * A settlement's shrine stands off one side of the repair room, level with its front: the first spot, nearest
 * first and either side, whose pad clears every other footprint by `SHRINE_CLEAR`.
 */
function shrineBeside(repair: BuildingSite, sites: readonly BuildingSite[]): { x: number; z: number } {
  for (const off of [5, 8, 11, 14]) {
    for (const side of [1, -1] as const) {
      const p = siteToWorld(repair, side * (repair.w / 2 + off), repair.d / 2 - 2);
      const pad = { x: p.x, z: p.z, yaw: repair.yaw, w: SHRINE_PAD, d: SHRINE_PAD };
      if (sites.every(site => site.id === repair.id || !footprintsOverlap(pad, site, SHRINE_CLEAR))) return { x: p.x, z: p.z };
    }
  }
  throw new Error(`no clear shrine spot beside ${repair.id}`);
}

const TERRACE_REPAIR = repairRoom(TERRACE_SETTLEMENT, TERRACE_UPPER, 65, -1);
const PINEWATCH_REPAIR = repairRoom(PINEWATCH_SETTLEMENT, PINEWATCH_STREET, 55, -1);

/** Metres from `centre` that a plan's built shapes reach, half diagonals and field corners included. */
function planReach(centre: { x: number; z: number }, lanes: readonly SettlementLane[], paths: readonly SettlementLane[],
  fields: readonly SettlementField[], sites: readonly BuildingSite[]): number {
  let reach = 0;
  const far = (x: number, z: number, extra: number): void => {
    reach = Math.max(reach, Math.hypot(x - centre.x, z - centre.z) + extra);
  };
  for (const lane of [...lanes, ...paths]) for (const p of lane.points) far(p.x, p.z, lane.width / 2);
  for (const f of fields) far(f.x, f.z, Math.hypot(f.w, f.d) / 2);
  for (const s of sites) far(s.x, s.z, Math.hypot(s.w, s.d) / 2);
  return Math.ceil(reach + 2);
}

export const TERRACE_VILLAGE: SettlementPlan = {
  id: 'ignis:settlement:terrace-village', name: 'Terrace village',
  x: 9200, z: 10800, floor: 240, industry: 'farming',
  lanes: [TERRACE_STREET, TERRACE_UPPER, TERRACE_LOWER],
  fieldPaths: [TERRACE_PATH_WEST, TERRACE_PATH_NORTH, TERRACE_PATH_SOUTH, TERRACE_PATH_EAST],
  fields: TERRACE_FIELDS, sites: [...TERRACE_SITES, TERRACE_REPAIR],
  repair: TERRACE_REPAIR, shrine: shrineBeside(TERRACE_REPAIR, TERRACE_SITES),
  reach: planReach({ x: 9200, z: 10800 }, [TERRACE_STREET, TERRACE_UPPER, TERRACE_LOWER],
    [TERRACE_PATH_WEST, TERRACE_PATH_NORTH, TERRACE_PATH_SOUTH, TERRACE_PATH_EAST], TERRACE_FIELDS, [...TERRACE_SITES, TERRACE_REPAIR]),
};

export const PINEWATCH: SettlementPlan = {
  id: 'ignis:settlement:pinewatch', name: 'Pinewatch',
  x: 4500, z: 5500, floor: 634, industry: 'forestry',
  lanes: [PINEWATCH_STREET, PINEWATCH_SAW, PINEWATCH_WEST, PINEWATCH_SPUR],
  fieldPaths: [], fields: [], sites: [...PINEWATCH_SITES, PINEWATCH_REPAIR],
  repair: PINEWATCH_REPAIR, shrine: shrineBeside(PINEWATCH_REPAIR, PINEWATCH_SITES),
  reach: planReach({ x: 4500, z: 5500 }, [PINEWATCH_STREET, PINEWATCH_SAW, PINEWATCH_WEST, PINEWATCH_SPUR], [], [], [...PINEWATCH_SITES, PINEWATCH_REPAIR]),
};

/** Sites along one lane side at surveyed stations, each with its own variant (`tools`: placed by the one building
 * check against the shipped ground, every road's margin, the works' ground and the river's banks). */
function stationRow(settlement: string, lane: SettlementLane, side: 1 | -1, setback: number, prefix: string,
  stations: readonly number[], variants: readonly number[]): BuildingSite[] {
  return stations.map((station, i) => siteOnLane({
    settlement, lane, station, side, setback, variant: variants[i]!,
    id: `ignis:building:${prefix}:${side > 0 ? 'l' : 'r'}${i}`,
  }));
}

// ---------------------------------------------------------------------------------------------------------------
// March station: the caravan stop on the ash road. The street leaves the road north-east, a back lane runs north-
// west behind it, a yard lane runs east, and cottages line a lane west of the road; the caravan yard, its bays and
// troughs keep the south.
// ---------------------------------------------------------------------------------------------------------------

const MARCH_STATION_SETTLEMENT = 'ignis:settlement:march-station';
const MARCH_STATION_STREET: SettlementLane = {
  id: 'march-street', width: 5.5,
  points: [{ x: 8406, z: 14494, h: 143 }, { x: 8440, z: 14460, h: 143 }, { x: 8472, z: 14428, h: 143 }],
};
const MARCH_STATION_NORTH_LANE: SettlementLane = {
  id: 'march-north-lane', width: 4,
  points: [{ x: 8430, z: 14470, h: 143 }, { x: 8390, z: 14438, h: 143 }, { x: 8352, z: 14414, h: 143 }],
};
const MARCH_STATION_YARD_LANE: SettlementLane = {
  id: 'march-yard-lane', width: 4,
  points: [{ x: 8430, z: 14470, h: 143 }, { x: 8470, z: 14492, h: 143 }, { x: 8500, z: 14506, h: 143 }],
};
const MARCH_STATION_WEST_LANE: SettlementLane = {
  id: 'march-west-lane', width: 4,
  points: [{ x: 8386, z: 14514, h: 143 }, { x: 8345, z: 14530, h: 143 }, { x: 8305, z: 14530, h: 143 }],
};
const MARCH_STATION_REPAIR = repairRoom(MARCH_STATION_SETTLEMENT, MARCH_STATION_STREET, 12, 1);
const MARCH_STATION_SITES: readonly BuildingSite[] = [
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_STREET, -1, 9, 'march-street-1',
    [10, 24, 47.5, 60.9, 74.9], [5, 0, 3, 1, 2]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_STREET, 1, 9, 'march-street-2',
    [41, 54.5, 69.5, 83.5], [0, 2, 1, 5]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_NORTH_LANE, 1, 5.5, 'march-north-lane-3',
    [25, 37.5, 52.5, 65.9, 79.4], [0, 1, 3, 0, 2]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_NORTH_LANE, -1, 5.5, 'march-north-lane-4',
    [25, 39, 51.5, 66.5, 79], [1, 0, 2, 0, 1]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_YARD_LANE, 1, 5.5, 'march-yard-lane-5',
    [29, 41.5, 55.9, 69.9], [0, 3, 1, 0]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_YARD_LANE, -1, 5.5, 'march-yard-lane-6',
    [24, 39, 51.5, 65.5], [2, 0, 1, 2]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_WEST_LANE, 1, 5.5, 'march-west-lane-7',
    [54, 66.5], [0, 1]),
  ...stationRow(MARCH_STATION_SETTLEMENT, MARCH_STATION_WEST_LANE, -1, 5.5, 'march-west-lane-8',
    [10, 24, 36.5, 54.9, 68.9], [1, 0, 3, 1, 0]),
];
export const MARCH_STATION: SettlementPlan = {
  id: MARCH_STATION_SETTLEMENT, name: 'March station', x: 8400, z: 14500, floor: 143, industry: 'station',
  lanes: [MARCH_STATION_STREET, MARCH_STATION_NORTH_LANE, MARCH_STATION_YARD_LANE, MARCH_STATION_WEST_LANE], fieldPaths: [], fields: [], sites: [...MARCH_STATION_SITES, MARCH_STATION_REPAIR],
  repair: MARCH_STATION_REPAIR, shrine: shrineBeside(MARCH_STATION_REPAIR, MARCH_STATION_SITES),
  ground: 'precinct',
  reach: planReach({ x: 8400, z: 14500 }, [MARCH_STATION_STREET, MARCH_STATION_NORTH_LANE, MARCH_STATION_YARD_LANE, MARCH_STATION_WEST_LANE], [], [], [...MARCH_STATION_SITES, MARCH_STATION_REPAIR]),
};

// ---------------------------------------------------------------------------------------------------------------
// Crown Lake: the fishing village on the lake's east bank. The street runs east from the road's end toward the
// slope, the shore lane runs north-west along the lake, and a lane runs south past the net shelters; the landing
// and the drying frames keep the west bank.
// ---------------------------------------------------------------------------------------------------------------

const CROWN_LAKE_SETTLEMENT = 'ignis:settlement:crown-lake';
const CROWN_LAKE_STREET: SettlementLane = {
  id: 'crown-lake-street', width: 5.5,
  points: [{ x: 8566, z: 3998, h: 821.5 }, { x: 8610, z: 3988, h: 821.5 }, { x: 8650, z: 3978, h: 821.5 }],
};
const CROWN_LAKE_SHORE_LANE: SettlementLane = {
  id: 'crown-lake-shore-lane', width: 4,
  points: [{ x: 8548, z: 3972, h: 821.5 }, { x: 8500, z: 3938, h: 821.5 }, { x: 8460, z: 3922, h: 821.5 }],
};
const CROWN_LAKE_YARD_LANE: SettlementLane = {
  id: 'crown-lake-yard-lane', width: 4,
  points: [{ x: 8582, z: 4012, h: 821.5 }, { x: 8615, z: 4055, h: 821.5 }, { x: 8622, z: 4092, h: 821.5 }],
};
const CROWN_LAKE_REPAIR = repairRoom(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_STREET, 12, 1);
const CROWN_LAKE_SITES: readonly BuildingSite[] = [
  ...stationRow(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_STREET, -1, 9, 'crown-lake-street-1',
    [22, 36, 48.5, 61.9, 75.9], [5, 0, 3, 1, 2]),
  ...stationRow(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_STREET, 1, 9, 'crown-lake-street-2',
    [39, 52.5, 67.5], [0, 2, 1]),
  ...stationRow(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_SHORE_LANE, 1, 5.5, 'crown-lake-shore-lane-3',
    [13, 25.5, 39.5, 52.9, 69.4], [0, 1, 3, 0, 2]),
  ...stationRow(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_SHORE_LANE, -1, 5.5, 'crown-lake-shore-lane-4',
    [49, 63], [1, 0]),
  ...stationRow(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_YARD_LANE, 1, 5.5, 'crown-lake-yard-lane-5',
    [15, 27.5, 40.9, 54.9, 67.4], [0, 3, 1, 0, 3]),
  ...stationRow(CROWN_LAKE_SETTLEMENT, CROWN_LAKE_YARD_LANE, -1, 5.5, 'crown-lake-yard-lane-6',
    [20, 70], [2, 0]),
];
export const CROWN_LAKE: SettlementPlan = {
  id: CROWN_LAKE_SETTLEMENT, name: 'Crown Lake', x: 8560, z: 4000, floor: 821.5, industry: 'fishing',
  lanes: [CROWN_LAKE_STREET, CROWN_LAKE_SHORE_LANE, CROWN_LAKE_YARD_LANE], fieldPaths: [], fields: [], sites: [...CROWN_LAKE_SITES, CROWN_LAKE_REPAIR],
  repair: CROWN_LAKE_REPAIR, shrine: shrineBeside(CROWN_LAKE_REPAIR, CROWN_LAKE_SITES),
  ground: 'precinct',
  reach: planReach({ x: 8560, z: 4000 }, [CROWN_LAKE_STREET, CROWN_LAKE_SHORE_LANE, CROWN_LAKE_YARD_LANE], [], [], [...CROWN_LAKE_SITES, CROWN_LAKE_REPAIR]),
};

// ---------------------------------------------------------------------------------------------------------------
// Salt Quay: the port at the river mouth. The street runs west between the salt pans and the yard, a beach lane
// turns south to the strand, and a lane runs south down the yard's west side and east along the shore; the quay,
// the pans and the basalt steps keep their ground.
// ---------------------------------------------------------------------------------------------------------------

const SALT_QUAY_SETTLEMENT = 'ignis:settlement:salt-quay';
const SALT_QUAY_STREET: SettlementLane = {
  id: 'salt-quay-street', width: 5.5,
  points: [{ x: 14126, z: 15006, h: 3 }, { x: 14096, z: 15032, h: 3 }, { x: 14040, z: 15040, h: 3 }, { x: 14018, z: 15062, h: 2.6 }],
};
const SALT_QUAY_BEACH_LANE: SettlementLane = {
  id: 'salt-quay-beach-lane', width: 4,
  points: [{ x: 14040, z: 15040, h: 3 }, { x: 14034, z: 15095, h: 2.3 }, { x: 14046, z: 15125, h: 1.4 }],
};
const SALT_QUAY_SOUTH_LANE: SettlementLane = {
  id: 'salt-quay-south-lane', width: 4,
  points: [{ x: 14068, z: 15038, h: 3 }, { x: 14068, z: 15095, h: 3 }, { x: 14100, z: 15112, h: 2.9 }, { x: 14160, z: 15118, h: 2.8 }],
};
const SALT_QUAY_REPAIR = repairRoom(SALT_QUAY_SETTLEMENT, SALT_QUAY_STREET, 12, 1);
const SALT_QUAY_SITES: readonly BuildingSite[] = [
  ...stationRow(SALT_QUAY_SETTLEMENT, SALT_QUAY_STREET, -1, 9, 'salt-quay-street-1',
    [11, 88, 100.5, 113.9], [5, 0, 3, 1]),
  ...stationRow(SALT_QUAY_SETTLEMENT, SALT_QUAY_STREET, 1, 9, 'salt-quay-street-2',
    [79], [0]),
  ...stationRow(SALT_QUAY_SETTLEMENT, SALT_QUAY_BEACH_LANE, 1, 5.5, 'salt-quay-beach-lane-3',
    [54], [0]),
  ...stationRow(SALT_QUAY_SETTLEMENT, SALT_QUAY_BEACH_LANE, -1, 5.5, 'salt-quay-beach-lane-4',
    [41], [1]),
  ...stationRow(SALT_QUAY_SETTLEMENT, SALT_QUAY_SOUTH_LANE, 1, 5.5, 'salt-quay-south-lane-5',
    [49, 75.5, 88.9, 106.9, 119.4, 146.8], [0, 3, 1, 0, 3, 1]),
  ...stationRow(SALT_QUAY_SETTLEMENT, SALT_QUAY_SOUTH_LANE, -1, 5.5, 'salt-quay-south-lane-6',
    [26, 41, 53.5, 67.5, 82.5, 95, 109, 124, 136.5], [2, 0, 1, 2, 0, 1, 2, 0, 1]),
];
export const SALT_QUAY: SettlementPlan = {
  id: SALT_QUAY_SETTLEMENT, name: 'Salt Quay', x: 14130, z: 15000, floor: 3, industry: 'port',
  lanes: [SALT_QUAY_STREET, SALT_QUAY_BEACH_LANE, SALT_QUAY_SOUTH_LANE], fieldPaths: [], fields: [], sites: [...SALT_QUAY_SITES, SALT_QUAY_REPAIR],
  repair: SALT_QUAY_REPAIR, shrine: shrineBeside(SALT_QUAY_REPAIR, SALT_QUAY_SITES),
  ground: 'precinct',
  reach: planReach({ x: 14130, z: 15000 }, [SALT_QUAY_STREET, SALT_QUAY_BEACH_LANE, SALT_QUAY_SOUTH_LANE], [], [], [...SALT_QUAY_SITES, SALT_QUAY_REPAIR]),
};

// ---------------------------------------------------------------------------------------------------------------
// East Border Fort: the garrison inside the western gate. Barrack rows line the street east of the inspection lane
// and the lane north behind the wall, with the supply court's lane to the south-east; the gate, its towers and the
// drill ground keep the west.
// ---------------------------------------------------------------------------------------------------------------

const BORDER_FORT_SETTLEMENT = 'ignis:settlement:east-border-fort';
const BORDER_FORT_STREET: SettlementLane = {
  id: 'border-fort-street', width: 5.5,
  points: [{ x: 2168, z: 8990, h: 356 }, { x: 2220, z: 8970, h: 356 }, { x: 2290, z: 8968, h: 356 }],
};
const BORDER_FORT_NORTH_LANE: SettlementLane = {
  id: 'border-fort-north-lane', width: 4,
  points: [{ x: 2168, z: 8990, h: 356 }, { x: 2130, z: 8955, h: 356 }, { x: 2094, z: 8930, h: 356 }],
};
const BORDER_FORT_COURT_LANE: SettlementLane = {
  id: 'border-fort-court-lane', width: 4,
  points: [{ x: 2220, z: 9018, h: 356 }, { x: 2270, z: 9040, h: 356 }, { x: 2296, z: 9080, h: 356 }],
};
const BORDER_FORT_REPAIR = repairRoom(BORDER_FORT_SETTLEMENT, BORDER_FORT_STREET, 12, 1);
const BORDER_FORT_SITES: readonly BuildingSite[] = [
  ...stationRow(BORDER_FORT_SETTLEMENT, BORDER_FORT_STREET, -1, 9, 'border-fort-street-1',
    [24, 38, 52, 70.5, 84.5, 98.5, 112.5], [1, 1, 0, 5, 1, 1, 1]),
  ...stationRow(BORDER_FORT_SETTLEMENT, BORDER_FORT_STREET, 1, 9, 'border-fort-street-2',
    [40, 54, 69, 83, 97, 109.5], [1, 2, 1, 1, 0, 1]),
  ...stationRow(BORDER_FORT_SETTLEMENT, BORDER_FORT_NORTH_LANE, 1, 5.5, 'border-fort-north-lane-3',
    [23, 37, 51, 66, 80], [1, 1, 1, 1, 1]),
  ...stationRow(BORDER_FORT_SETTLEMENT, BORDER_FORT_NORTH_LANE, -1, 5.5, 'border-fort-north-lane-4',
    [21, 35, 49, 63, 77], [1, 1, 1, 1, 1]),
  ...stationRow(BORDER_FORT_SETTLEMENT, BORDER_FORT_COURT_LANE, 1, 5.5, 'border-fort-court-lane-5',
    [28, 42, 54.5], [1, 0, 1]),
  ...stationRow(BORDER_FORT_SETTLEMENT, BORDER_FORT_COURT_LANE, -1, 5.5, 'border-fort-court-lane-6',
    [10, 22.5, 36.5, 49, 70], [0, 1, 0, 1, 0]),
];
export const BORDER_FORT: SettlementPlan = {
  id: BORDER_FORT_SETTLEMENT, name: 'East Border Fort', x: 2160, z: 9000, floor: 356, industry: 'fort',
  lanes: [BORDER_FORT_STREET, BORDER_FORT_NORTH_LANE, BORDER_FORT_COURT_LANE], fieldPaths: [], fields: [], sites: [...BORDER_FORT_SITES, BORDER_FORT_REPAIR],
  repair: BORDER_FORT_REPAIR, shrine: shrineBeside(BORDER_FORT_REPAIR, BORDER_FORT_SITES),
  ground: 'precinct',
  reach: planReach({ x: 2160, z: 9000 }, [BORDER_FORT_STREET, BORDER_FORT_NORTH_LANE, BORDER_FORT_COURT_LANE], [], [], [...BORDER_FORT_SITES, BORDER_FORT_REPAIR]),
};

export const SETTLEMENT_SITE_PLANS: readonly SettlementPlan[] = [TERRACE_VILLAGE, PINEWATCH, MARCH_STATION, CROWN_LAKE, SALT_QUAY, BORDER_FORT];

export function planFor(name: string): SettlementPlan | undefined {
  return SETTLEMENT_SITE_PLANS.find(plan => plan.name === name);
}

/** Every authored site in the nation, for the shared check and for clearance tests. */
export const SETTLEMENT_SITES: readonly BuildingSite[] =
  SETTLEMENT_SITE_PLANS.flatMap(plan => plan.sites);

/**
 * The one clearance test for trees, ground cover and props near these settlements: clear of every footprint,
 * the shrine's pad, every lane and field path, and (unless `fields` is false, for the crop itself) every field,
 * by `margin` metres; and clear of every landmark (its footprint widened by its own reach) and its foot path.
 */
export function settlementSiteClear(x: number, z: number, margin = 0, fields = true): boolean {
  for (const l of LANDMARKS) {
    const c = Math.cos(l.yaw), s = Math.sin(l.yaw), dx = x - l.x, dz = z - l.z;
    const lx = dx * c - dz * s, lz = dx * s + dz * c;
    if (Math.abs(lx) <= l.w / 2 + l.reach + margin && Math.abs(lz) <= l.d / 2 + l.reach + margin) return false;
    for (let i = 1; i < l.path.length; i++) {
      const [ax, az] = l.path[i - 1]!, [bx, bz] = l.path[i]!;
      const ex = bx - ax, ez = bz - az, t = Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / (ex * ex + ez * ez)));
      if (Math.hypot(x - ax - ex * t, z - az - ez * t) <= 1 + margin) return false;
    }
  }
  for (const plan of SETTLEMENT_SITE_PLANS) {
    if (Math.abs(x - plan.x) > plan.reach + margin + 1 || Math.abs(z - plan.z) > plan.reach + margin + 1) continue;
    for (const site of plan.sites) {
      const c = Math.cos(site.yaw), s = Math.sin(site.yaw), dx = x - site.x, dz = z - site.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= site.w / 2 + margin + 1e-9 && Math.abs(lz) <= site.d / 2 + margin + 1e-9) return false;
    }
    for (const lane of [...plan.lanes, ...plan.fieldPaths]) {
      if (laneNear(lane, x, z).distance <= lane.width / 2 + margin + 1e-9) return false;
    }
    if (Math.max(Math.abs(x - plan.shrine.x), Math.abs(z - plan.shrine.z)) <= SHRINE_PAD / 2 + margin) return false;
    if (fields) for (const field of plan.fields) {
      const c = Math.cos(field.yaw), s = Math.sin(field.yaw), dx = x - field.x, dz = z - field.z;
      const lx = dx * c - dz * s, lz = dx * s + dz * c;
      if (Math.abs(lx) <= field.w / 2 + margin && Math.abs(lz) <= field.d / 2 + margin) return false;
    }
  }
  return true;
}
