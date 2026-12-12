import type { Element } from '../../combat/types.js';
import type { SindrAnchor } from '../ignis/sindr.js';

/**
 * The home towns of AQUES, TERRA and AURA: where a player the Drawing sent to one of those nations wakes, trains with
 * their master, keeps their bank and buys from their own merchant, before the post coach takes them to Sindr to
 * register at the Lord's gate. Each is a small walled town in its own metres, laid out on one plan so the server's
 * checks and the browser's hints read the same anchors:
 *
 * the arrival landmark at the west end (where the master stands and a newcomer falls in), the main street east to a
 * square with the notice board and the counting house, the market beyond it, and the arch and the post coach at the
 * east gate. What each town looks like (canals and stilt houses, cliff walls, wind towers) is the browser's.
 */

export type HomeNation = 'AQUES' | 'TERRA' | 'AURA';
export type HomeZone = 'varda' | 'halda' | 'naust';

export interface HomeTown {
  zone: HomeZone;
  nation: HomeNation;
  name: string;
  /** The landmark a newcomer arrives at, as the nation's intro names it. */
  arrivalName: string;
  /** The east arch the first walk ends at, before the post coach. */
  archName: string;
  bounds: { x0: number; x1: number; z0: number; z1: number };
  /** Where a body wakes and where a newcomer falls in: before the arrival landmark, facing up the street. */
  spawn: { x: number; y: number; z: number; facing: number };
  anchors: SindrAnchor[];
}

const EAST = Math.PI / 2;
const BOUNDS = { x0: -66, x1: 66, z0: -44, z1: 44 };

interface Names {
  zone: HomeZone; nation: HomeNation; name: string; arrival: string; arch: string;
  master: string; merchant: string; bank: string; bankName: string; stall: string;
}

/** One plan, three towns: the anchors in town metres. */
function plan(n: Names): HomeTown {
  const anchors: SindrAnchor[] = [
    { id: 'arrival', kind: 'arrival', name: n.arrival, x: -54, y: 0, z: 0, yaw: EAST, reach: 6 },
    { id: 'master_post', kind: 'master_post', name: n.master, x: -40, y: 0, z: 5.5, yaw: -EAST, reach: 3 },
    { id: 'square', kind: 'square', name: `${n.name} square`, x: 0, y: 0, z: 0, yaw: 0, reach: 10 },
    { id: 'notice_board', kind: 'notice_board', name: 'Notice board', x: 7, y: 0, z: -7.5, yaw: 0, reach: 3 },
    {
      id: 'counting_house', kind: 'counting_house', name: n.bankName, x: -12, y: 0, z: -24, yaw: 0, reach: 3,
      door: { x: -12, z: -16.5 }, institution: n.bank,
    },
    { id: 'market', kind: 'market', name: `${n.name} market`, x: 24, y: 0, z: 0, yaw: 0, reach: 12 },
    {
      id: 'stall_home', kind: 'stall', name: n.stall, merchant: n.merchant, x: 22, y: 0, z: 8.5, yaw: Math.PI, reach: 3.6,
      keeper: { x: 22, y: 0, z: 11.3, facing: Math.PI },
    },
    { id: 'east_arch', kind: 'gate', name: n.arch, x: 46, y: 0, z: 0, yaw: EAST, reach: 6 },
    { id: 'coach_stop', kind: 'coach_stop', name: `${n.name} post coach`, x: 56, y: 0, z: 0, yaw: EAST, reach: 6 },
  ];
  return {
    zone: n.zone, nation: n.nation, name: n.name, arrivalName: n.arrival, archName: n.arch, bounds: BOUNDS,
    spawn: { x: -48, y: 0, z: 0, facing: EAST }, anchors,
  };
}

export const HOME_TOWNS: Record<HomeNation, HomeTown> = {
  AQUES: plan({
    zone: 'varda', nation: 'AQUES', name: 'Varda', arrival: 'Tidal Pier', arch: 'Harbor Arch', master: 'Master Lynne',
    merchant: 'merchant_aques', bank: 'ch_aques_delta_1', bankName: 'Aques Grand Stilt Counter', stall: "Varda's canal stall",
  }),
  TERRA: plan({
    zone: 'halda', nation: 'TERRA', name: 'Halda', arrival: 'Basalt Altar', arch: 'High Bastion Gate', master: 'Master Orik',
    merchant: 'merchant_terra', bank: 'ch_terra_canyon_1', bankName: 'Terra Cliff Depository', stall: "Halda's ochre stall",
  }),
  AURA: plan({
    zone: 'naust', nation: 'AURA', name: 'Naust', arrival: 'Wind Terrace', arch: 'Sky Arch', master: 'Master Zephyr',
    merchant: 'merchant_aura', bank: 'ch_aura_spire_1', bankName: 'Aura High Span Counter', stall: "Naust's terrace stall",
  }),
};

export const HOME_ZONES: readonly HomeZone[] = ['varda', 'halda', 'naust'];

export const isHomeZone = (zone: string | null | undefined): zone is HomeZone => HOME_ZONES.includes(zone as HomeZone);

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
