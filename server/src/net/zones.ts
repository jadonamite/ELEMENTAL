import { CHROMARA_CITY, CHROMARA_SPAWN, CITY_Y, HOLLOW, HOME_TOWNS, LAND_FIELDS, SINDR_SPAWN } from '@elements/shared';
import { nationalRegion } from './coordinates.js';

export type EnemyKind = 'hound' | 'brawler' | 'armed' | 'robber' | 'deserter' | 'bender' | 'boss' | 'rival' | 'serpent';

export interface EnemySpawn {
  id: string;
  kind: EnemyKind;
  x: number;
  z: number;
  /** Full health for this one fighter, where it differs from its kind's. */
  maxHealth?: number;
}

export interface ZoneLayout {
  /** Where a player wakes after falling (y where the ground is not at 0). */
  respawn: { x: number; y?: number; z: number };
  enemies: EnemySpawn[];
}

/** Server-owned enemies per zone. Positions are metres in the zone's own frame. */
export const ZONES: Record<string, ZoneLayout> = {
  sindr: {
    respawn: { x: SINDR_SPAWN.x, z: SINDR_SPAWN.z },
    enemies: [
      { id: 'hound_1', kind: 'hound', x: 128, z: 6 },
      { id: 'villain_1', kind: 'brawler', x: 138, z: -3 },
      { id: 'villain_2', kind: 'armed', x: 140, z: 9 },
    ],
  },
  // The Lord's capital: the Sentries keep its peace, so nothing hunts in its streets.
  chromara: {
    respawn: { x: CHROMARA_SPAWN.x, z: CHROMARA_SPAWN.z },
    enemies: [],
  },
  // The Hollow outside Chromara's south gate: the world boss and the rival guild are put in by the room (zone-boss.ts).
  hollow: {
    respawn: { x: HOLLOW.entry.x, z: HOLLOW.entry.z },
    enemies: [],
  },
  // The Ashfield outside Sindr's East Gate: IGNIS's plots. Quiet ground; the night thieves only take from mines.
  ashfield: {
    respawn: { x: LAND_FIELDS.IGNIS!.entry.x, z: LAND_FIELDS.IGNIS!.entry.z },
    enemies: [],
  },
  // The home towns of AQUES, TERRA and AURA: small walled towns under their own master, quiet in their streets.
  ...Object.fromEntries(Object.values(HOME_TOWNS).map(t => [t.zone, { respawn: { x: t.spawn.x, z: t.spawn.z }, enemies: [] }])),
  // The open world between the built places, in world metres: its road foes come and go (road-encounters.ts).
  // A walker who falls wakes where they last came out onto it; this is only the fallback, outside the Avenue Gate.
  wilds: {
    respawn: { x: CHROMARA_CITY.quarter.x1 + 40, y: CITY_Y, z: 0 },
    enemies: [],
  },
  arena: {
    respawn: { x: 0, z: 0 },
    enemies: [
      { id: 'hound_1', kind: 'hound', x: 0, z: 8 },
    ],
  },
};

export function layoutFor(zone: string): ZoneLayout {
  const local = Object.hasOwn(ZONES, zone) ? ZONES[zone] : undefined;
  if (local) return local;
  const region = nationalRegion(zone);
  if (region) {
    return { respawn: { x: 0, z: 0 }, enemies: [] };
  }
  throw new Error('Unknown zone');
}
