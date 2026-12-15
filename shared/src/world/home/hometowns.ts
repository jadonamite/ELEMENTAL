import type { Element } from '../../combat/types.js';
import type { SindrAnchor } from '../ignis/sindr.js';

/**
 * The home towns of AQUES, TERRA and AURA: where a player the Drawing sent to one of those nations wakes, trains with
 * their master, signs in with the Lord's registrar at the town's east arch, keeps their bank and buys from their own
 * merchant, before the post coach takes them to Sindr. Each is a walled town in its own metres on its own street plan, at the heart of its
 * nation's land (nation-lands.ts). Every town has the same anchors, so the server's checks and the browser's hints
 * read them alike: the arrival landmark (where the master stands and a newcomer falls in), a square with the notice
 * board and the counting house, the market with the town's own stall, the registrar's desk, and the arch and the
 * post coach at the east gate. What each town looks like is the browser's.
 */

export type HomeNation = 'AQUES' | 'TERRA' | 'AURA';
export type HomeZone = 'keld' | 'rauk' | 'hjall';

export interface HomeTown {
  zone: HomeZone;
  nation: HomeNation;
  name: string;
  /** The landmark a newcomer arrives at, as the nation's intro names it. */
  arrivalName: string;
  /** The east arch, where the town's registrar keeps the book and the post coach waits beyond. */
  archName: string;
  /** Inside the town walls. The nation's land (nation-lands.ts) spreads out round them. */
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** Where a body wakes and where a newcomer falls in: before the arrival landmark, facing up the street. */
  spawn: { x: number; y: number; z: number; facing: number };
  /** Where the post coach sets a rider down, beside the stop, facing into town. */
  alight: { x: number; z: number; facing: number };
  /** The first walk, arrival to coach: open street all the way (the browser's tests walk it). */
  route: ReadonlyArray<{ x: number; z: number }>;
  /** Gaps in the town wall, and the street each opens onto. `side` is the wall it is cut in. */
  gates: ReadonlyArray<{ id: string; name: string; side: 'n' | 's' | 'e' | 'w'; at: number; width: number }>;
  /** The streets townsfolk walk, as rectangles, and where their walk map starts. */
  streets: ReadonlyArray<{ x0: number; x1: number; z0: number; z1: number }>;
  walkSeeds: ReadonlyArray<{ x: number; z: number }>;
  anchors: SindrAnchor[];
}

const EAST = Math.PI / 2;
const NORTH = Math.PI;
/** The yaw that looks from (x, z) toward (tx, tz). */
const toward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(tx - x, tz - z);

/**
 * Keld, AQUES: a canal town on the delta. Quay Street runs west to east from the Tidal Pier to the Harbor Arch and
 * the post coach; the Grand Canal runs parallel to it on the south, bridged three times to the stilt quarter and the
 * House of Mending. The square with its well lies north of the street, the Grand Stilt Counter behind it, the Fish
 * Quay market on the canal bank. Lantern Lane goes north to the North Gate and the Reedmere plots beyond.
 */
const KELD: HomeTown = {
  zone: 'keld', nation: 'AQUES', name: 'Keld', arrivalName: 'Tidal Pier', archName: 'Harbor Arch',
  bounds: { x0: -92, x1: 92, z0: -70, z1: 64 },
  spawn: { x: -74, y: 0, z: 0, facing: EAST },
  alight: { x: 62, z: 0, facing: -EAST },
  route: [{ x: -74, z: 0 }, { x: 78, z: 0 }],
  gates: [
    { id: 'north', name: 'North Gate', side: 'n', at: 22, width: 8 },
    { id: 'east', name: 'Harbor Gate', side: 'e', at: 0, width: 9 },
    { id: 'south', name: 'Mending Gate', side: 's', at: 0, width: 8 },
  ],
  streets: [
    { x0: -72, x1: 74, z0: -4.5, z1: 4.5 }, { x0: -16, x1: 8, z0: -26, z1: -4 }, { x0: 18, x1: 26, z0: -64, z1: -4 },
    { x0: -84, x1: 84, z0: 28, z1: 32 }, { x0: -3, x1: 3, z0: 32, z1: 60 },
  ],
  walkSeeds: [{ x: -4, z: -8 }, { x: -70, z: 0 }, { x: 0, z: 30 }],
  anchors: [
    { id: 'arrival', kind: 'arrival', name: 'Tidal Pier', x: -80, y: 0, z: 0, yaw: EAST, reach: 6 },
    { id: 'master_post', kind: 'master_post', name: 'Master Eir', x: -64, y: 0, z: -6, yaw: -EAST, reach: 3 },
    { id: 'square', kind: 'square', name: 'Keld square', x: -4, y: 0, z: -14, yaw: 0, reach: 12 },
    { id: 'notice_board', kind: 'notice_board', name: 'Notice board', x: 5, y: 0, z: -22, yaw: 0, reach: 3 },
    {
      id: 'counting_house', kind: 'counting_house', name: 'Aques Grand Stilt Counter', x: -4, y: 0, z: -42, yaw: 0, reach: 3,
      door: { x: -4, z: -32 }, institution: 'ch_aques_delta_1',
    },
    { id: 'market', kind: 'market', name: 'Fish Quay', x: 40, y: 0, z: 7, yaw: 0, reach: 14 },
    {
      id: 'stall_home', kind: 'stall', name: "Keld's canal stall", merchant: 'merchant_aques', x: 36, y: 0, z: 6.5, yaw: Math.PI, reach: 3.6,
      keeper: { x: 36, y: 0, z: 9.3, facing: Math.PI },
    },
    {
      id: 'registrar_desk', kind: 'registrar', name: "Registrar's desk at the Harbor Arch", x: 56, y: 0, z: 6, yaw: Math.PI, reach: 3.6,
      seat: { x: 56, y: 0, z: 6.85 }, keeper: { x: 56, y: 0, z: 6.85, facing: Math.PI },
    },
    { id: 'east_arch', kind: 'gate', name: 'Harbor Arch', x: 66, y: 0, z: 0, yaw: EAST, reach: 6 },
    { id: 'coach_stop', kind: 'coach_stop', name: 'Keld post coach', x: 78, y: 0, z: 0, yaw: EAST, reach: 6 },
  ],
};

/**
 * Rauk, TERRA: a fortress town in the canyon. A newcomer wakes at the Basalt Altar inside the South Gate and walks
 * north up Anvil Row to the Forum. The Cliff Depository is cut into the north cliff behind it; the Ochre Market
 * is down Bastion Way to the west, the High Bastion Gate and the post coach to the east. The South Gate opens onto
 * the Ochre Shelf, the field of plots; the West Gate onto the Saltroad.
 */
const RAUK: HomeTown = {
  zone: 'rauk', nation: 'TERRA', name: 'Rauk', arrivalName: 'Basalt Altar', archName: 'High Bastion Gate',
  bounds: { x0: -84, x1: 84, z0: -62, z1: 58 },
  spawn: { x: 0, y: 0, z: 40, facing: NORTH },
  alight: { x: 50, z: 0, facing: -EAST },
  route: [{ x: 0, z: 40 }, { x: 0, z: 17 }, { x: 17, z: 0 }, { x: 68, z: 0 }],
  gates: [
    { id: 'south', name: 'Shelf Gate', side: 's', at: 14, width: 8 },
    { id: 'east', name: 'High Bastion Gate', side: 'e', at: 0, width: 9 },
    { id: 'west', name: 'Saltroad Gate', side: 'w', at: 0, width: 8 },
  ],
  streets: [
    { x0: -78, x1: 72, z0: -4.5, z1: 4.5 }, { x0: -4.5, x1: 4.5, z0: 4, z1: 44 }, { x0: -12, x1: 12, z0: -12, z1: 12 },
    { x0: -50, x1: -28, z0: -8, z1: 14 }, { x0: 10, x1: 18, z0: 26, z1: 56 },
  ],
  walkSeeds: [{ x: 0, z: 8 }, { x: 0, z: 36 }, { x: -40, z: 0 }],
  anchors: [
    { id: 'arrival', kind: 'arrival', name: 'Basalt Altar', x: 0, y: 0, z: 48, yaw: NORTH, reach: 6 },
    { id: 'master_post', kind: 'master_post', name: 'Master Hroth', x: 16, y: 0, z: 38, yaw: toward(16, 38, 0, 46), reach: 3 },
    { id: 'square', kind: 'square', name: 'The Forum', x: 0, y: 0, z: 0, yaw: 0, reach: 12 },
    { id: 'notice_board', kind: 'notice_board', name: 'Notice board', x: 8, y: 0, z: -7.5, yaw: 0, reach: 3 },
    {
      id: 'counting_house', kind: 'counting_house', name: 'Terra Cliff Depository', x: 0, y: 0, z: -48, yaw: 0, reach: 3,
      door: { x: 0, z: -38 }, institution: 'ch_terra_canyon_1',
    },
    { id: 'market', kind: 'market', name: 'Ochre Market', x: -40, y: 0, z: 4, yaw: 0, reach: 14 },
    {
      id: 'stall_home', kind: 'stall', name: "Rauk's ochre stall", merchant: 'merchant_terra', x: -38, y: 0, z: 6.5, yaw: Math.PI, reach: 3.6,
      keeper: { x: -38, y: 0, z: 9.3, facing: Math.PI },
    },
    {
      id: 'registrar_desk', kind: 'registrar', name: "Registrar's desk at the High Bastion Gate", x: 40, y: 0, z: 6, yaw: Math.PI, reach: 3.6,
      seat: { x: 40, y: 0, z: 6.85 }, keeper: { x: 40, y: 0, z: 6.85, facing: Math.PI },
    },
    { id: 'east_arch', kind: 'gate', name: 'High Bastion Gate', x: 54, y: 0, z: 0, yaw: EAST, reach: 6 },
    { id: 'coach_stop', kind: 'coach_stop', name: 'Rauk post coach', x: 68, y: 0, z: 0, yaw: EAST, reach: 6 },
  ],
};

/**
 * Hjall, AURA: a town on the edge of the high cliffs. The Wind Terrace hangs over the drop at its south edge; from
 * it a newcomer walks north to the Gull Court under the great tower. The High Span Counter stands west of the court,
 * the Kite Market north-east of it, the Sky Arch and the post coach east. The North Gate opens onto the High Leas
 * plots and the road up to the peaks; the West Gate onto the cliff road to Gullwatch.
 */
const HJALL: HomeTown = {
  zone: 'hjall', nation: 'AURA', name: 'Hjall', arrivalName: 'Wind Terrace', archName: 'Sky Arch',
  bounds: { x0: -76, x1: 76, z0: -66, z1: 56 },
  spawn: { x: 0, y: 0, z: 38, facing: NORTH },
  alight: { x: 50, z: 0, facing: -EAST },
  route: [{ x: 0, z: 38 }, { x: 0, z: 17 }, { x: 17, z: 0 }, { x: 66, z: 0 }],
  gates: [
    { id: 'north', name: 'Peak Gate', side: 'n', at: 0, width: 8 },
    { id: 'east', name: 'Sky Gate', side: 'e', at: 0, width: 9 },
    { id: 'west', name: 'Gull Gate', side: 'w', at: 0, width: 8 },
  ],
  streets: [
    { x0: -70, x1: 70, z0: -4.5, z1: 4.5 }, { x0: -4.5, x1: 4.5, z0: -60, z1: 44 }, { x0: -13, x1: 13, z0: -13, z1: 13 },
    { x0: 22, x1: 42, z0: -36, z1: -16 }, { x0: -42, x1: -26, z0: -26, z1: -4 },
  ],
  walkSeeds: [{ x: 0, z: 8 }, { x: 0, z: 34 }, { x: 0, z: -40 }],
  anchors: [
    { id: 'arrival', kind: 'arrival', name: 'Wind Terrace', x: 0, y: 0, z: 46, yaw: NORTH, reach: 6 },
    { id: 'master_post', kind: 'master_post', name: 'Master Svali', x: -16, y: 0, z: 36, yaw: toward(-16, 36, 0, 44), reach: 3 },
    { id: 'square', kind: 'square', name: 'The Gull Court', x: 0, y: 0, z: 0, yaw: 0, reach: 12 },
    { id: 'notice_board', kind: 'notice_board', name: 'Notice board', x: 9, y: 0, z: -8, yaw: 0, reach: 3 },
    {
      id: 'counting_house', kind: 'counting_house', name: 'Aura High Span Counter', x: -34, y: 0, z: -40, yaw: 0, reach: 3,
      door: { x: -34, z: -30 }, institution: 'ch_aura_spire_1',
    },
    { id: 'market', kind: 'market', name: 'Kite Market', x: 32, y: 0, z: -28, yaw: 0, reach: 12 },
    {
      id: 'stall_home', kind: 'stall', name: "Hjall's terrace stall", merchant: 'merchant_aura', x: 30, y: 0, z: -22.5, yaw: Math.PI, reach: 3.6,
      keeper: { x: 30, y: 0, z: -19.7, facing: Math.PI },
    },
    {
      id: 'registrar_desk', kind: 'registrar', name: "Registrar's desk at the Sky Arch", x: 44, y: 0, z: 6, yaw: Math.PI, reach: 3.6,
      seat: { x: 44, y: 0, z: 6.85 }, keeper: { x: 44, y: 0, z: 6.85, facing: Math.PI },
    },
    { id: 'east_arch', kind: 'gate', name: 'Sky Arch', x: 54, y: 0, z: 0, yaw: EAST, reach: 6 },
    { id: 'coach_stop', kind: 'coach_stop', name: 'Hjall post coach', x: 66, y: 0, z: 0, yaw: EAST, reach: 6 },
  ],
};

export const HOME_TOWNS: Record<HomeNation, HomeTown> = { AQUES: KELD, TERRA: RAUK, AURA: HJALL };

export const HOME_ZONES: readonly HomeZone[] = ['keld', 'rauk', 'hjall'];

export const isHomeZone = (zone: string | null | undefined): zone is HomeZone => HOME_ZONES.includes(zone as HomeZone);

/** The home towns' zone ids before they took their lore names; stored rows and old clients may still send them. */
export const RENAMED_ZONES: Readonly<Record<string, HomeZone>> = { varda: 'keld', halda: 'rauk', naust: 'hjall' };

/** A zone id with any old home-town name turned into the current one. */
export const currentZone = (zone: string): string => (Object.hasOwn(RENAMED_ZONES, zone) ? RENAMED_ZONES[zone]! : zone);

/** The home town of a nation, or null for IGNIS (Sindr) and CHROMARA. */
export function homeTownOf(nation: Element | string | null | undefined): HomeTown | null {
  return nation && Object.hasOwn(HOME_TOWNS, nation) ? HOME_TOWNS[nation as HomeNation] : null;
}

export function homeTownByZone(zone: string): HomeTown | null {
  return Object.values(HOME_TOWNS).find(t => t.zone === zone) ?? null;
}

export function homeAnchor(town: HomeTown, id: string): SindrAnchor {
  const a = town.anchors.find(x => x.id === id);
  if (!a) throw new Error(`${town.name} has no anchor ${id}`);
  return a;
}

/** True when (x, z) is inside a home town's walls. */
export const inHomeTown = (town: HomeTown, x: number, z: number): boolean =>
  x >= town.bounds.x0 && x <= town.bounds.x1 && z >= town.bounds.z0 && z <= town.bounds.z1;

/**
 * A home town's registrar: the Lord's clerk at a desk on the main street before the east arch, who signs in the
 * newcomers their master has trained, as the registrar at Sindr's West Gate does for IGNIS. `gate` is where a
 * traveller stands to speak with them (in front of the desk, the way the registrar faces); the server checks a
 * sign-in and the first pouch against it, and a returning newcomer resumes there.
 */
export function homeRegistrar(town: HomeTown): { desk: SindrAnchor; gate: { x: number; y: number; z: number }; registrar: { x: number; y: number; z: number; facing: number } } {
  const desk = homeAnchor(town, 'registrar_desk');
  return {
    desk,
    gate: { x: desk.x + Math.sin(desk.yaw) * 1.25, y: desk.y, z: desk.z + Math.cos(desk.yaw) * 1.25 },
    registrar: { ...desk.keeper! },
  };
}
