import { IGNIS } from './coordinates.js';
import { LAKE, shapedLand } from './land-form.js';
import { CINDERPIT_CONTENT_REACH } from './rock-sites.js';
import type { BuildingKind, BuildingSite } from './building-sites.js';
import { planFor } from './settlement-sites.js';
import { LANDMARKS, type Landmark } from './landmarks.js';

export { SETTLEMENTS } from './pins.js';
import { precinctFloor, precinctRadius, SETTLEMENTS } from './pins.js';

/** A dwelling as the settlement builder consumes it: an offset from the precinct centre, facing its lane. */
export interface SettlementHouse {
  x: number; z: number; yaw: number; w: number; d: number;
  /** Set when the precinct's authored plan owns the building: its kind, storeys, kit variant and door. */
  kind?: BuildingKind;
  floors?: 1 | 2;
  variant?: number;
  door?: number;
  /** The site id in `SETTLEMENT_SITES`, for the client to pass to `checkBuildingSite`. */
  site?: string;
}
export interface SettlementPrecinct {
  id: string; name: string; x: number; z: number; height: number;
  radius: number; shoulder: number; houses: readonly SettlementHouse[];
  anchor: { readonly x: number; readonly z: number };
  contentReach: number;
  /** The shrine's centre, metres from the precinct centre, and the height it stands at, metres ASL. */
  shrine: { readonly x: number; readonly z: number; readonly y: number };
  industry: 'mine' | 'forestry' | 'fishing' | 'farming' | 'port' | 'station' | 'fort';
  /**
   * Every building of an authored plan (dwellings, shops, works and landmarks), in nation-global metres.
   * Empty for the settlements whose houses are still the shared count. Terrace village and Pinewatch are planned.
   */
  sites: readonly BuildingSite[];
  /** The tall working structures that show this settlement to the capital, each standing where the land lets it. */
  landmarks: readonly Landmark[];
}

/** Where an unplanned settlement's shrine stands: east of the lane's south end, beside the repair room's approach. */
export const SETTLEMENT_SHRINE = { x: 13, z: -60 } as const;

/** Building offsets are metres from the dry precinct centre; fronts open toward the central lane. */
function homes(count: number): SettlementHouse[] {
  return Array.from({ length: count }, (_, i) => ({
    x: (i % 2 === 0 ? -1 : 1) * 22,
    z: -40 + Math.floor(i / 2) * 19,
    yaw: i % 2 === 0 ? Math.PI / 2 : -Math.PI / 2,
    w: 10, d: 9,
  }));
}

function precinct(name: typeof SETTLEMENTS[number]['name'], industry: SettlementPrecinct['industry'], count: number): SettlementPrecinct {
  const anchor = SETTLEMENTS.find(p => p.name === name)!, x = anchor.x + anchor.dx, z = anchor.z + anchor.dz;
  const plan = planFor(name);
  const radius = precinctRadius(anchor);
  const { height, shoulder } = precinctFloor(anchor, (px, pz) => shapedLand(px, pz).height, plan?.floor, LAKE.height);
  const id = `ignis:settlement:${name.toLowerCase().replaceAll(' ', '-')}`;
  return { ...anchor, anchor: { x: anchor.x, z: anchor.z }, x, z, height, id, radius, shoulder,
    landmarks: LANDMARKS.filter(l => l.settlement === id),
    // A plan laid out round its industry's works reaches as far as either does (the quay runs out to deep water).
    contentReach: Math.max(plan?.reach ?? 0, plan && plan.ground !== 'precinct' ? 0
      : name === 'Cinderpit' ? CINDERPIT_CONTENT_REACH
      : industry === 'fishing' ? 160 : industry === 'fort' ? 150 : industry === 'port' ? 290 : 110),
    // Cinderpit's eight plain houses are replaced by the rim rock houses, which the rock-house group owns;
    // a planned precinct's houses are its authored dwelling sites, in the plan's own frame.
    industry,
    shrine: plan ? { x: plan.shrine.x - x, z: plan.shrine.z - z, y: plan.repair.landing } : { ...SETTLEMENT_SHRINE, y: height },
    sites: plan ? plan.sites : [],
    houses: plan ? plan.sites
      .filter(site => site.kind === 'house' || site.kind === 'shop')
      .map(site => ({
        x: site.x - x, z: site.z - z, yaw: site.yaw, w: site.w, d: site.d,
        kind: site.kind, floors: site.floors, variant: site.variant, door: site.door, site: site.id,
      }))
      : name === 'Cinderpit' ? [] : homes(count) };
}
export const SETTLEMENT_PRECINCTS: readonly SettlementPrecinct[] = [
  precinct('Cinderpit', 'mine', 8), precinct('Pinewatch', 'forestry', 6),
  // Atlas water pins locate the lake/outlet, so dry buildings stand on the adjoining bank.
  precinct('Crown Lake', 'fishing', 4),
  precinct('Terrace village', 'farming', 6),
  precinct('Salt Quay', 'port', 6),
  precinct('March station', 'station', 4),
  // The gate faces the national edge; its inspection yard stands inside the boundary.
  precinct('East Border Fort', 'fort', 4),
];

/** Dry working precincts keep their surveyed floors after broad valley shaping. */
export function settlementGround(x: number, z: number, height: number): number {
  for (const place of SETTLEMENT_PRECINCTS) {
    const distance = Math.hypot(x - place.x, z - place.z);
    if (distance >= place.radius + place.shoulder) continue;
    const t = Math.max(0, Math.min(1, (distance - place.radius) / place.shoulder));
    height = place.height + (height - place.height) * t * t * (3 - 2 * t);
  }
  return height;
}

/** The cells a landmark's content stands in: its footprint and reach, and every cell its path crosses. */
export function landmarkCells(l: Landmark): readonly string[] {
  const keys = new Set<string>(), cell = (x: number, z: number): void => { keys.add(`${Math.floor(x / IGNIS.cellSize)}:${Math.floor(z / IGNIS.cellSize)}`); };
  const reach = Math.hypot(l.w, l.d) / 2 + l.reach;
  for (let x = l.x - reach; x <= l.x + reach + 1e-9; x += Math.min(reach, IGNIS.cellSize / 2)) {
    for (let z = l.z - reach; z <= l.z + reach + 1e-9; z += Math.min(reach, IGNIS.cellSize / 2)) cell(x, z);
  }
  for (let i = 1; i < l.path.length; i++) {
    const [ax, az] = l.path[i - 1]!, [bx, bz] = l.path[i]!, steps = Math.ceil(Math.hypot(bx - ax, bz - az) / 32);
    for (let k = 0; k <= steps; k++) cell(ax + (bx - ax) * k / steps, az + (bz - az) * k / steps);
  }
  return [...keys];
}

/** Includes the whole precinct, so adjacent terrain cells retain one shared content owner. */
export function settlementCells(place: SettlementPrecinct): readonly string[] {
  const keys: string[] = [], reach = place.contentReach;
  for (let x = Math.floor((place.x - reach) / IGNIS.cellSize); x <= Math.floor((place.x + reach) / IGNIS.cellSize); x++) {
    for (let z = Math.floor((place.z - reach) / IGNIS.cellSize); z <= Math.floor((place.z + reach) / IGNIS.cellSize); z++) keys.push(`${x}:${z}`);
  }
  return keys;
}
