import { SETTLEMENTS, SETTLEMENT_PRECINCTS } from '../ignis/settlements.js';
import { NATIONAL_ROUTES } from '../ignis/routes.js';
import { LANDMARKS } from '../ignis/landmarks.js';
import { WILD_PLACES } from '../ignis/wild.js';
import { LAKE, VOLCANO } from '../ignis/land-form.js';
import { CHROMARA_ANCHORS } from '../chromara/chromara.js';
import { HOME_TOWNS, type HomeZone } from '../home/hometowns.js';
import { NATION_LANDS } from '../home/nation-world.js';
import { DIG_SQUARES } from '../treasure.js';
import { SHRINES } from '../../net/places.js';
import { LAND_FIELDS } from '../../economy/land.js';
import { HOLLOW } from '../../economy/world-boss.js';
import { COACH_STOPS, coachRoutes, type CoachTown } from '../../net/coach.js';
import {
  CHROMARA_CITY, ignisToWorld, lineLength, WILD_ISLES, zoneToWorld, ZONE_ORIGINS,
  type Pt, type WorldNation, type WorldZone,
} from './world.js';
import { HAMLET_PLACES } from './hamlet-places.js';
import { ISLE_PLACES } from './isle-places.js';
import { LANDING_PLAN } from './landing-plan.js';
import { RUIN_PLAN } from './ruin-plan.js';
import { WIND_TOWER_PLAN } from './wind-tower-plan.js';
import { CLIFF_HOUSE_PLAN } from './cliff-house-plan.js';
import { BLOOMERY_PLAN } from './bloomery-plan.js';
import { HERB_GARDEN_PLAN } from './herb-garden-plan.js';
import { QUARRY_PLAN } from './quarry-plan.js';
import { MILL_PLAN } from './mill-plan.js';
import { LEAP_PLAN } from './leap-plan.js';
import { WAYSIDE_PLAN } from './wayside-plan.js';

/**
 * Every place in the world at its world position (world.ts), and every road between them: the roads each zone
 * already has, the city's avenues, and the march roads and far ways that join the zones. Built from the same data
 * the zones are built from, so a place moved in its zone moves on the world map.
 */

export type PlaceKind =
  | 'capital' | 'quarter' | 'ward' | 'town' | 'settlement' | 'fort' | 'harbour' | 'shrine' | 'field' | 'dig'
  | 'wild' | 'camp' | 'boss' | 'landmark' | 'lake' | 'peak' | 'isle' | 'bridge';

export interface WorldPlace {
  id: string;
  name: string;
  kind: PlaceKind;
  nation: WorldNation | 'WILD';
  x: number;
  z: number;
  /** Ground it takes, metres from the centre (a field or a town uses `rect`). */
  radius: number;
  /** Its footprint, world metres, when it is a rectangle. */
  rect?: { x0: number; x1: number; z0: number; z1: number };
  /** The zone the game loads it in, when it is walkable. */
  zone?: WorldZone;
  /** The place it stands inside (a shrine in its precinct, the quarter in the city). */
  within?: string;
  /** How soon the map names it: 1 always, 4 only close in. */
  tier: 1 | 2 | 3 | 4;
}

export type RoadKind = 'avenue' | 'ring' | 'road' | 'track' | 'march' | 'way';

export interface WorldRoad {
  id: string;
  name: string;
  kind: RoadKind;
  nation: WorldNation | 'WILD';
  points: readonly Pt[];
}

const slug = (s: string): string => s.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '');
const square = (x: number, z: number, r: number): { x0: number; x1: number; z0: number; z1: number } => ({ x0: x - r, x1: x + r, z0: z - r, z1: z + r });
const moved = (zone: WorldZone, r: { x0: number; x1: number; z0: number; z1: number }): { x0: number; x1: number; z0: number; z1: number } => {
  const o = ZONE_ORIGINS[zone];
  return { x0: r.x0 + o.x, x1: r.x1 + o.x, z0: r.z0 + o.z, z1: r.z1 + o.z };
};
const centre = (r: { x0: number; x1: number; z0: number; z1: number }): { x: number; z: number } => ({ x: (r.x0 + r.x1) / 2, z: (r.z0 + r.z1) / 2 });
const half = (r: { x0: number; x1: number; z0: number; z1: number }): number => Math.hypot(r.x1 - r.x0, r.z1 - r.z0) / 2;

// --- Places -------------------------------------------------------------------------------------------------------

const HOME_ZONE_LIST = Object.keys(NATION_LANDS) as HomeZone[];

function chromaraPlaces(): WorldPlace[] {
  const quarter = moved('chromara', CHROMARA_CITY.quarter);
  const out: WorldPlace[] = [
    { id: 'chromara', name: 'Chromara', kind: 'capital', nation: 'CHROMARA', x: 0, z: 0, radius: CHROMARA_CITY.radius, tier: 1 },
    { id: 'chromara:quarter', name: 'The Edict Quarter', kind: 'quarter', nation: 'CHROMARA', ...centre(quarter), radius: half(quarter), rect: quarter, zone: 'chromara', within: 'chromara', tier: 2 },
  ];
  // The wards, named on the map halfway across each ring, on the north-east diagonal.
  let inner = 0;
  for (const ward of [...CHROMARA_CITY.canals.map(c => ({ name: c.ward, r0: inner, r1: c.r0, next: c.r1 })), { name: CHROMARA_CITY.outerWard, r0: CHROMARA_CITY.canals.at(-1)!.r1, r1: CHROMARA_CITY.radius, next: 0 }]) {
    const r = (ward.r0 + ward.r1) / 2, a = -Math.PI / 4 - 0.22;
    if (ward.name !== 'The Edict Ward') out.push({ id: `chromara:${slug(ward.name)}`, name: ward.name, kind: 'ward', nation: 'CHROMARA', x: Math.cos(a) * r, z: Math.sin(a) * r, radius: (ward.r1 - ward.r0) / 2, within: 'chromara', tier: 2 });
    inner = ward.next;
  }
  // The quarter's own places, as its anchors stand.
  for (const id of ['edict_stone', 'treasury', 'market', 'arena', 'allborn_statue', 'coach_yard']) {
    const a = CHROMARA_ANCHORS.find(q => q.id === id)!;
    out.push({ id: `chromara:${id}`, name: a.name ?? id, kind: 'landmark', nation: 'CHROMARA', ...zoneToWorld('chromara', a.x, a.z), radius: 8, zone: 'chromara', within: 'chromara:quarter', tier: 4 });
  }
  const hollow = zoneToWorld('hollow', HOLLOW.boss.x, HOLLOW.boss.z);
  out.push({ id: 'hollow', name: 'The Hollow', kind: 'boss', nation: 'CHROMARA', ...hollow, radius: HOLLOW.floor + 20, rect: square(hollow.x, hollow.z, HOLLOW.floor + 20), zone: 'hollow', within: 'chromara', tier: 3 });
  // The four bridges over the moat, where the grand avenues leave the city.
  const bridges = ['East Bridge', 'South Bridge', 'West Bridge', 'North Bridge'];
  CHROMARA_CITY.avenues.slice(0, 4).forEach((a, i) => {
    const r = (CHROMARA_CITY.radius + CHROMARA_CITY.moat) / 2;
    out.push({ id: `chromara:${slug(bridges[i]!)}`, name: bridges[i]!, kind: 'bridge', nation: 'CHROMARA', x: Math.round(Math.cos(a) * r), z: Math.round(Math.sin(a) * r), radius: 40, within: 'chromara', tier: 3 });
  });
  return out;
}

function ignisPlaces(): WorldPlace[] {
  const out: WorldPlace[] = [];
  const precinctOf = new Map<string, string>();
  for (const pin of SETTLEMENTS) {
    const x = pin.x + pin.dx, z = pin.z + pin.dz, w = ignisToWorld(x, z);
    const id = `ignis:${slug(pin.name)}`;
    const kind: PlaceKind = pin.name === 'Sindr' ? 'town' : pin.name === 'East Border Fort' ? 'fort' : pin.name === 'Salt Quay' ? 'harbour' : 'settlement';
    const radius = pin.name === 'East Border Fort' ? 150 : pin.radius;
    out.push({ id, name: pin.name, kind, nation: 'IGNIS', ...w, radius, rect: square(w.x, w.z, radius), zone: 'sindr', tier: kind === 'town' ? 1 : 2 });
    const precinct = SETTLEMENT_PRECINCTS.find(p => p.name === pin.name);
    if (precinct) precinctOf.set(precinct.id, id);
  }
  for (const s of SHRINES) {
    const within = s.precinct ? precinctOf.get(s.precinct) : 'ignis:sindr';
    out.push({ id: `ignis:${s.id}`, name: s.name, kind: 'shrine', nation: 'IGNIS', ...ignisToWorld(s.x, s.z), radius: 6, zone: 'sindr', ...(within ? { within } : {}), tier: 4 });
  }
  for (const l of LANDMARKS) {
    out.push({ id: l.id, name: l.name, kind: 'landmark', nation: 'IGNIS', ...ignisToWorld(l.x, l.z), radius: Math.hypot(l.w, l.d) / 2, zone: 'sindr', tier: 4 });
  }
  const wildNames: Record<string, string> = { barrens: 'The Slag Barrens', gorge: 'The Fort Gorge', hollow: "The Outlaws' Hollow" };
  for (const p of WILD_PLACES) {
    const w = ignisToWorld((p.x + p.x2) / 2, (p.z + p.z2) / 2);
    out.push({
      id: `ignis:${p.id}`, name: wildNames[p.id]!, kind: p.id === 'hollow' ? 'camp' : 'wild', nation: 'IGNIS', ...w,
      radius: p.radius + Math.hypot(p.x2 - p.x, p.z2 - p.z) / 2, zone: 'sindr', ...(p.id === 'gorge' ? { within: 'ignis:east_border_fort' } : {}), tier: 3,
    });
  }
  out.push({ id: 'ignis:volcano', name: 'The Forge Mountain', kind: 'peak', nation: 'IGNIS', ...ignisToWorld(VOLCANO.x, VOLCANO.z), radius: 300, tier: 2 });
  out.push({ id: 'ignis:crown_lake_water', name: 'Crown Lake', kind: 'lake', nation: 'IGNIS', ...ignisToWorld(LAKE.x, LAKE.z), radius: LAKE.rx, within: 'ignis:crown_lake', tier: 4 });
  const ash = LAND_FIELDS.IGNIS!;
  const field = moved('ashfield', ash.bounds);
  out.push({ id: 'ashfield', name: ash.name, kind: 'field', nation: 'IGNIS', ...centre(field), radius: half(field), rect: field, zone: 'ashfield', tier: 3 });
  return out;
}

function homePlaces(zone: HomeZone): WorldPlace[] {
  const land = NATION_LANDS[zone], nation = land.nation, town = HOME_TOWNS[nation];
  const at = (x: number, z: number): { x: number; z: number } => zoneToWorld(zone, x, z);
  const walls = moved(zone, town.bounds);
  const out: WorldPlace[] = [
    { id: `${zone}`, name: town.name, kind: 'town', nation, ...centre(walls), radius: half(walls), rect: walls, zone, tier: 1 },
  ];
  for (const s of land.settlements) {
    const kind: PlaceKind = s.kind === 'fort' ? 'fort' : s.kind === 'harbour' ? 'harbour' : s.kind === 'shrine' ? 'shrine' : s.kind === 'camp' ? 'camp' : 'settlement';
    const w = at(s.x, s.z);
    out.push({ id: `${zone}:${s.id}`, name: s.name, kind, nation, ...w, radius: s.radius, rect: square(w.x, w.z, s.radius), zone, tier: kind === 'camp' || kind === 'shrine' ? 3 : 2 });
  }
  for (const w of land.wilds) {
    if (land.settlements.some(s => s.id === w.id)) continue;
    out.push({ id: `${zone}:wild:${w.id}`, name: w.name, kind: 'wild', nation, ...at(w.x, w.z), radius: w.radius, zone, tier: 3 });
  }
  const field = Object.values(LAND_FIELDS).find(f => f!.zone === zone)!;
  const fieldRect = moved(zone, field.bounds);
  out.push({ id: `${zone}:field`, name: field.name, kind: 'field', nation, ...centre(fieldRect), radius: half(fieldRect), rect: fieldRect, zone, tier: 3 });
  return out;
}

function digPlaces(): WorldPlace[] {
  return DIG_SQUARES.map(s => {
    const zone = (s.zone ?? null) as HomeZone | null;
    const c = { x: s.cornerX + s.size / 2, z: s.cornerZ + s.size / 2 };
    const w = zone ? zoneToWorld(zone, c.x, c.z) : ignisToWorld(c.x, c.z);
    const nation: WorldNation = zone ? NATION_LANDS[zone].nation : 'IGNIS';
    return { id: `dig:${s.id}`, name: s.name, kind: 'dig' as const, nation, ...w, radius: s.size / 2, rect: square(w.x, w.z, s.size / 2), ...(zone ? { zone } : { zone: 'sindr' as const }), tier: 4 as const };
  });
}

function islePlaces(): WorldPlace[] {
  return [
    ...WILD_ISLES.map(i => ({ id: `isle:${i.id}`, name: i.name, kind: 'isle' as const, nation: 'WILD' as const, x: i.x, z: i.z, radius: Math.min(i.rx, i.rz) * 0.7, tier: 3 as const })),
    // The deserters' camps, the burnt watch posts and the wrecks on them (atlas/isle-sites.ts, from its baked list).
    ...ISLE_PLACES.map(p => ({ id: p.id, name: p.name, kind: p.kind === 'camp' ? 'camp' as const : 'landmark' as const, nation: 'WILD' as const, x: p.x, z: p.z, radius: 26, tier: 3 as const })),
  ];
}

/** The hamlets by the roads out in each nation's country (atlas/country.ts), from their baked list. */
function hamletPlaces(): WorldPlace[] {
  return HAMLET_PLACES.map(h => ({ id: h.id, name: h.name, kind: 'settlement' as const, nation: h.land, x: h.x, z: h.z, radius: 34, tier: 3 as const }));
}

/** The ruins from before the Edict out in the country and on the isles (atlas/ruins.ts). */
function ruinPlaces(): WorldPlace[] {
  return RUIN_PLAN.map(r => ({ id: r.id, name: r.name, kind: 'landmark' as const, nation: r.land, x: Math.round(r.x), z: Math.round(r.z), radius: 26, tier: 3 as const }));
}

/** AURA's high wind towers on the crests of the heights (atlas/wind-towers.ts). */
function windTowerPlaces(): WorldPlace[] {
  return WIND_TOWER_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'AURA' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 20, tier: 3 as const }));
}

/** TERRA's cliff houses cut into the canyon walls out in the country (atlas/cliff-houses.ts). */
function cliffHousePlaces(): WorldPlace[] {
  return CLIFF_HOUSE_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'TERRA' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 26, tier: 3 as const }));
}

/** IGNIS's bloomeries, its iron burners out in the open country (atlas/bloomeries.ts). */
function bloomeryPlaces(): WorldPlace[] {
  return BLOOMERY_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'IGNIS' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 20, tier: 3 as const }));
}

/** AQUES's herb gardens, where its healers grow their herbs out in the delta (atlas/herb-gardens.ts). */
function herbGardenPlaces(): WorldPlace[] {
  return HERB_GARDEN_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'AQUES' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 22, tier: 3 as const }));
}

/** TERRA's quarries cut into the canyon walls out in the country (atlas/quarries.ts). */
function quarryPlaces(): WorldPlace[] {
  return QUARRY_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'TERRA' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 22, tier: 3 as const }));
}

/** AURA's lone mills on the low rises of its open leas (atlas/mills.ts). */
function millPlaces(): WorldPlace[] {
  return MILL_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'AURA' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 22, tier: 3 as const }));
}

/** AURA's glider leaps on the brinks of its heights (atlas/leaps.ts). */
function leapPlaces(): WorldPlace[] {
  return LEAP_PLAN.map(t => ({ id: t.id, name: t.name, kind: 'landmark' as const, nation: 'AURA' as const, x: Math.round(t.x), z: Math.round(t.z), radius: 20, tier: 3 as const }));
}

/** The fishing landings on the shore below the hamlets near the sea (atlas/landings.ts), named for their hamlet. */
function landingPlaces(): WorldPlace[] {
  return LANDING_PLAN.flatMap(l => {
    const hamlet = HAMLET_PLACES.find(h => h.id === l.hamlet);
    return hamlet ? [{ id: l.id, name: `${hamlet.name} Landing`, kind: 'landmark' as const, nation: l.land, x: Math.round(l.x), z: Math.round(l.z), radius: 34, tier: 4 as const }] : [];
  });
}

/** The nations' border watches where the open roads come ashore (atlas/wayside.ts), from the baked wayside plan. */
function watchPlaces(): WorldPlace[] {
  return WAYSIDE_PLAN.flatMap(w => w.kind === 'watch' && w.name && w.land !== 'WILD'
    ? [{ id: w.id, name: w.name, kind: 'fort' as const, nation: w.land, x: Math.round(w.x), z: Math.round(w.z), radius: 24, tier: 3 as const }] : []);
}

export const WORLD_PLACES: readonly WorldPlace[] = [
  ...chromaraPlaces(), ...ignisPlaces(), ...HOME_ZONE_LIST.flatMap(homePlaces), ...digPlaces(), ...islePlaces(), ...hamletPlaces(), ...landingPlaces(), ...ruinPlaces(),
  ...watchPlaces(), ...windTowerPlaces(), ...cliffHousePlaces(), ...bloomeryPlaces(), ...herbGardenPlaces(), ...quarryPlaces(), ...millPlaces(), ...leapPlaces(),
];

export const worldPlace = (id: string): WorldPlace | undefined => WORLD_PLACES.find(p => p.id === id);

// --- Roads --------------------------------------------------------------------------------------------------------

/** A road thinned to a point every `step` metres or so (and its ends kept). */
function thin(points: ReadonlyArray<{ x: number; z: number }>, step: number): Pt[] {
  const out: Pt[] = [];
  let last: { x: number; z: number } | null = null;
  points.forEach((p, i) => {
    if (last && i < points.length - 1 && Math.hypot(p.x - last.x, p.z - last.z) < step) return;
    out.push([Math.round(p.x), Math.round(p.z)]);
    last = p;
  });
  return out;
}

function ring(r: number, n = 128): Pt[] {
  const out: Pt[] = [];
  for (let k = 0; k <= n; k++) { const a = (k / n) * Math.PI * 2; out.push([Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r)]); }
  return out;
}

function chromaraRoads(): WorldRoad[] {
  const q = CHROMARA_CITY.quarter;
  const names = ['The East Avenue', 'The South Avenue', 'The West Avenue', 'The North Avenue'];
  const gates: Pt[] = [[q.x1, 0], [0, q.z1], [q.x0, 0], [0, q.z0]];
  const out: WorldRoad[] = CHROMARA_CITY.avenues.slice(0, 4).map((a, i) => ({
    id: `chromara:${slug(names[i]!)}`, name: names[i]!, kind: 'avenue' as const, nation: 'CHROMARA' as const,
    points: [gates[i]!, [Math.round(Math.cos(a) * CHROMARA_CITY.moat), Math.round(Math.sin(a) * CHROMARA_CITY.moat)] as const],
  }));
  const first = CHROMARA_CITY.canals[0].r1 + 70;
  CHROMARA_CITY.avenues.slice(4).forEach((a, i) => out.push({
    id: `chromara:diagonal_${i}`, name: 'A ward avenue', kind: 'avenue', nation: 'CHROMARA',
    points: [[Math.round(Math.cos(a) * first), Math.round(Math.sin(a) * first)], [Math.round(Math.cos(a) * (CHROMARA_CITY.radius - 100)), Math.round(Math.sin(a) * (CHROMARA_CITY.radius - 100))]],
  }));
  const rings = [...CHROMARA_CITY.canals.map(c => c.r1 + 70), CHROMARA_CITY.radius - 100];
  const ringNames = ['The Edict Ring', 'The Guild Way', 'The Market Way', 'The Wall Road'];
  rings.forEach((r, i) => out.push({ id: `chromara:ring_${i}`, name: ringNames[i]!, kind: 'ring', nation: 'CHROMARA', points: ring(r) }));
  return out;
}

function ignisRoads(): WorldRoad[] {
  const names: Record<string, string> = {
    mine: 'The Mine Road', fort: 'The Fort Road', lake: 'The Lake Road', forest: 'The Pinewatch Road', port: 'The Port Road',
    'terrace-arrival': 'The Terrace lane', ash: 'The March Road', north: 'The North Road', barrens: 'The Barrens Road',
    'volcano-approach': 'The Summit trail',
  };
  const roads: WorldRoad[] = NATIONAL_ROUTES.map(r => ({
    id: `ignis:${r.id}`, name: names[r.id] ?? r.id, kind: r.kind === 'foot' ? 'track' as const : 'road' as const, nation: 'IGNIS' as const,
    points: thin(r.points.map(p => ignisToWorld(p.x, p.z)), 120),
  }));
  // The field road: out of Sindr's East Gate to the Ashfield's gate.
  const gate = zoneToWorld('sindr', 220, 0), entry = zoneToWorld('ashfield', LAND_FIELDS.IGNIS!.exit.x, LAND_FIELDS.IGNIS!.exit.z);
  roads.push({ id: 'ignis:field_road', name: 'The Field Road', kind: 'track', nation: 'IGNIS', points: [[Math.round(gate.x), Math.round(gate.z)], [Math.round(entry.x), Math.round(entry.z)]] });
  return roads;
}

function homeRoads(zone: HomeZone): WorldRoad[] {
  const land = NATION_LANDS[zone];
  return land.roads.map(r => ({
    id: `${zone}:${r.id}`, name: r.name, kind: r.track ? 'track' as const : 'road' as const, nation: land.nation,
    points: r.points.map(([x, z]) => { const w = zoneToWorld(zone, x, z); return [w.x, w.z] as const; }),
  }));
}

/** Where a zone's road ends, in world metres (for the roads that join zones). */
const endOf = (zone: HomeZone, road: string): Pt => {
  const p = NATION_LANDS[zone].roads.find(r => r.id === road)!.points.at(-1)!;
  const w = zoneToWorld(zone, p[0], p[1]);
  return [w.x, w.z];
};
const ignisEnd = (route: string, end: 'first' | 'last'): Pt => {
  const r = NATIONAL_ROUTES.find(q => q.id === route)!, p = end === 'first' ? r.points[0]! : r.points.at(-1)!;
  const w = ignisToWorld(p.x, p.z);
  return [Math.round(w.x), Math.round(w.z)];
};

/**
 * The roads between zones. The march roads run from each bridge over the moat to the nation's border fort (in AURA,
 * up the cliffs to the Lord's Spire; in AQUES, down the delta to Weir Station). The far ways run between the
 * nations across the wild isles, bridge to causeway: the lawless roads the deserters keep.
 */
function worldRoads(): WorldRoad[] {
  const m = CHROMARA_CITY.moat;
  return [
    { id: 'world:east_march', name: 'The East March Road', kind: 'march', nation: 'IGNIS', points: [[m, 0], [14300, 60], [15400, -40], ignisEnd('fort', 'first')] },
    { id: 'world:west_march', name: 'The West March Road', kind: 'march', nation: 'TERRA', points: [[-m, 0], [-13900, -60], [-15200, 40], endOf('halda', 'bastion_way')] },
    { id: 'world:cliff_road', name: 'The Cliff Road', kind: 'march', nation: 'AURA', points: [[0, -m], [380, -13650], [700, -14600], [900, -15400], endOf('naust', 'spire_road')] },
    {
      id: 'world:delta_road', name: 'The Delta Road', kind: 'march', nation: 'AQUES',
      points: [[0, m], [-200, 15400], [-60, 18200], [220, 21000], [320, 23200], [360, 24600], endOf('varda', 'mill_road')],
    },
    {
      id: 'world:ashen_way', name: 'The Ashen Way', kind: 'way', nation: 'WILD',
      // Down off IGNIS's heights in switchbacks across the face of the escarpment to the plateau, then to the shore.
      points: [ignisEnd('north', 'last'), [22300, -8900], [20600, -8950], [21900, -9450], [20600, -9750], [20800, -10500], [21000, -11300], [21000, -12900], [18600, -15400], [16400, -15700], [14600, -15600], [13600, -17200],
        [13000, -18800], [11200, -18600], [7600, -18200], [3600, -17600], endOf('naust', 'stair_track')],
    },
    {
      id: 'world:tide_way', name: 'The Tide Way', kind: 'way', nation: 'WILD',
      // Round the east of the coast ridge, along the low shore, and out over the strait.
      points: [ignisEnd('ash', 'last'), [24500, 9300], [24300, 10400], [22600, 10800], [20400, 12600], [19400, 13200], [17200, 14400], [15200, 15600], [12400, 18400], [10600, 19800],
        [6800, 21000], [4200, 23600], [2400, 25600], endOf('varda', 'march_road')],
    },
    {
      id: 'world:silt_way', name: 'The Silt Way', kind: 'way', nation: 'WILD',
      points: [endOf('varda', 'fen_track'), [-3600, 24800], [-7000, 22400], [-9800, 20200], [-11400, 19400], [-13000, 17400], [-14400, 15600],
        [-16000, 11000], [-15700, 8400], [-15600, 4000], endOf('halda', 'granary_road')],
    },
    {
      id: 'world:gale_way', name: 'The Gale Way', kind: 'way', nation: 'WILD',
      points: [endOf('halda', 'mine_road'), [-16800, -3500], [-16600, -8000], [-15800, -11000], [-14600, -15400], [-13200, -17400], [-11600, -19400],
        [-10400, -17600], [-8000, -16800], [-4800, -15600], endOf('naust', 'gull_road')],
    },
  ];
}

export const WORLD_ROADS: readonly WorldRoad[] = [
  ...chromaraRoads(), ...ignisRoads(), ...HOME_ZONE_LIST.flatMap(homeRoads), ...worldRoads(),
];

// --- The road network ---------------------------------------------------------------------------------------------

/** Roads meet where an end comes this close to another road's line. */
export const ROAD_JOIN = 200;
/** A town's or the city quarter's streets join every road that starts this far past its walls. */
export const HUB_REACH = 260;

export interface RoadGraph {
  nodes: Array<{ x: number; z: number }>;
  edges: Array<Array<{ to: number; d: number }>>;
  /** Each road's node indices, in order. */
  roadNodes: Map<string, number[]>;
}

let graph: RoadGraph | null = null;

/** The road network: every road cut into pieces of at most 150 m, joined at their meetings and through the towns. */
export function roadGraph(): RoadGraph {
  if (graph) return graph;
  const nodes: Array<{ x: number; z: number }> = [], edges: Array<Array<{ to: number; d: number }>> = [];
  const roadNodes = new Map<string, number[]>();
  const add = (x: number, z: number): number => { nodes.push({ x, z }); edges.push([]); return nodes.length - 1; };
  const link = (a: number, b: number): void => {
    const d = Math.hypot(nodes[a]!.x - nodes[b]!.x, nodes[a]!.z - nodes[b]!.z);
    edges[a]!.push({ to: b, d }); edges[b]!.push({ to: a, d });
  };
  for (const road of WORLD_ROADS) {
    const ids: number[] = [];
    for (let i = 0; i < road.points.length; i++) {
      const [x, z] = road.points[i]!;
      if (i > 0) {
        const [px, pz] = road.points[i - 1]!, n = Math.ceil(Math.hypot(x - px, z - pz) / 150);
        for (let k = 1; k < n; k++) { ids.push(add(px + ((x - px) * k) / n, pz + ((z - pz) * k) / n)); link(ids.at(-2)!, ids.at(-1)!); }
      }
      ids.push(add(x, z));
      if (ids.length > 1) link(ids.at(-2)!, ids.at(-1)!);
    }
    roadNodes.set(road.id, ids);
  }
  const roadOf: number[] = [];
  for (const [id, ids] of roadNodes) for (const n of ids) roadOf[n] = WORLD_ROADS.findIndex(r => r.id === id);
  // A road's ends join the nearest piece of any other road within reach.
  for (const ids of roadNodes.values()) {
    for (const end of [ids[0]!, ids.at(-1)!]) {
      let best = -1, near = ROAD_JOIN;
      nodes.forEach((p, i) => {
        if (roadOf[i] === roadOf[end]) return;
        const d = Math.hypot(p.x - nodes[end]!.x, p.z - nodes[end]!.z);
        if (d < near) { near = d; best = i; }
      });
      if (best >= 0) link(end, best);
    }
  }
  // Towns and the city quarter: their streets join every road that starts at their gates.
  for (const hub of WORLD_PLACES.filter(p => p.kind === 'town' || p.kind === 'quarter')) {
    const h = add(hub.x, hub.z);
    for (const ids of roadNodes.values()) {
      for (const end of [ids[0]!, ids.at(-1)!]) {
        if (Math.hypot(nodes[end]!.x - hub.x, nodes[end]!.z - hub.z) <= hub.radius + HUB_REACH) link(h, end);
      }
    }
  }
  graph = { nodes, edges, roadNodes };
  return graph;
}

/** The road node nearest a point, and how far it is. */
export function nearestRoad(x: number, z: number): { node: number; distance: number } {
  const g = roadGraph();
  let node = 0, distance = Infinity;
  g.nodes.forEach((p, i) => {
    const d = Math.hypot(p.x - x, p.z - z);
    if (d < distance) { distance = d; node = i; }
  });
  return { node, distance };
}

/** The shortest way by road between two world points, as a line, and its length in metres; null if none. */
export function routeBetween(a: { x: number; z: number }, b: { x: number; z: number }): { points: Pt[]; length: number } | null {
  const g = roadGraph();
  const from = nearestRoad(a.x, a.z).node, to = nearestRoad(b.x, b.z).node;
  const dist = new Float64Array(g.nodes.length).fill(Infinity), prev = new Int32Array(g.nodes.length).fill(-1);
  const done = new Uint8Array(g.nodes.length);
  dist[from] = 0;
  // A plain binary heap of [distance, node].
  const heap: Array<[number, number]> = [[0, from]];
  const push = (item: [number, number]): void => {
    heap.push(item);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p]![0] <= heap[i]![0]) break; [heap[p], heap[i]] = [heap[i]!, heap[p]!]; i = p; }
  };
  const pop = (): [number, number] => {
    const top = heap[0]!, last = heap.pop()!;
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l]![0] < heap[m]![0]) m = l;
        if (r < heap.length && heap[r]![0] < heap[m]![0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i]!, heap[m]!]; i = m;
      }
    }
    return top;
  };
  while (heap.length) {
    const [d, n] = pop();
    if (done[n]) continue;
    done[n] = 1;
    if (n === to) break;
    for (const e of g.edges[n]!) {
      const nd = d + e.d;
      if (nd < dist[e.to]!) { dist[e.to] = nd; prev[e.to] = n; push([nd, e.to]); }
    }
  }
  if (!Number.isFinite(dist[to]!)) return null;
  const points: Pt[] = [];
  for (let n = to; n >= 0; n = prev[n]!) points.unshift([Math.round(g.nodes[n]!.x), Math.round(g.nodes[n]!.z)]);
  return { points, length: lineLength(points) };
}

// --- The coaches --------------------------------------------------------------------------------------------------

/** Where each coach stands, in world metres. */
export function coachStopWorld(town: CoachTown): { x: number; z: number } {
  const s = COACH_STOPS[town];
  return zoneToWorld(town, s.x, s.z);
}

/** The road a coach takes between two towns, as a line, and its length: the shortest way by road. */
export function coachRoad(from: CoachTown, to: CoachTown): { points: Pt[]; length: number } | null {
  return routeBetween(coachStopWorld(from), coachStopWorld(to));
}

/** Every coach line that runs (each pair once), with its road. */
export function coachLines(): Array<{ from: CoachTown; to: CoachTown; road: { points: Pt[]; length: number } }> {
  const out: Array<{ from: CoachTown; to: CoachTown; road: { points: Pt[]; length: number } }> = [];
  const towns = Object.keys(COACH_STOPS) as CoachTown[];
  for (const from of towns) {
    for (const to of coachRoutes(from)) {
      if (out.some(l => l.from === to && l.to === from)) continue;
      const road = coachRoad(from, to);
      if (road) out.push({ from, to, road });
    }
  }
  return out;
}
