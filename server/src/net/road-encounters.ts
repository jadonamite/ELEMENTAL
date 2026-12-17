import {
  CLEARED_ENCOUNTER_CORPSE_SECONDS,
  landHeight,
  nationEncounterNotice,
  nationEncounters,
  nationEncounterSpawns,
  type NationEncounter,
  type NationLand,
  SERPENT_DEPTH,
  type DayNightConfig,
  type RoadEncounter,
  RoadEncounterDecider,
  serpentSwims,
  groundHeight,
  nightnessAt,
  regionFor,
  toGlobal,
  wildEncounterNotice,
  wildEncounters,
  wildEncounterSpawns,
  type WildEncounter,
} from '@elements/shared';
import { balance } from './balance.js';
import { nationalRegion, networkPosition } from './coordinates.js';
import { ServerEnemy } from './enemies.js';
import { isPersonKind } from './people.js';
import { ServerSerpent } from './serpent.js';
import type { ZoneWorld } from './world.js';

/**
 * Where a room's road encounters are met: IGNIS's roads in a region room, the open world (the march roads, the far
 * ways, the wild isles) in world metres, or a home nation's own land (AQUES's delta, TERRA's canyon, AURA's heights)
 * in its town's metres.
 */
export type EncounterGround = 'ignis' | 'wilds' | NationLand;

/**
 * Manages road encounters dynamically in a room.
 * Encounters fire when a traveller comes within 26m, roll ambush odds,
 * spawn 3 enemies, and clear them after the fight ends.
 */
export class ServerRoadEncounters {
  readonly decider: RoadEncounterDecider;
  private readonly wilds: boolean;
  private readonly land: NationLand | null;
  constructor(ground: EncounterGround = 'ignis') {
    this.wilds = ground === 'wilds';
    this.land = typeof ground === 'object' ? ground : null;
    const land = this.land;
    this.decider = this.wilds
      ? new RoadEncounterDecider(wildEncounters(), (s) => wildEncounterSpawns(s as WildEncounter), (s) => wildEncounterNotice(s as WildEncounter))
      : land
        ? new RoadEncounterDecider(nationEncounters(land), (s) => nationEncounterSpawns(land, s as NationEncounter), (s) => nationEncounterNotice(s as NationEncounter))
        : new RoadEncounterDecider();
  }

  /** Where a serpent of this ground may swim, and its water's surface; IGNIS's own roads have none. */
  private serpentWater(): { swims: (x: number, z: number) => boolean } | null {
    if (this.wilds) return { swims: serpentSwims };
    const land = this.land;
    if (!land || land.water === null) return null;
    const surface = land.water;
    return { swims: (x, z) => landHeight(land, x, z) <= surface - SERPENT_DEPTH };
  }
  readonly activeEnemies = new Set<string>();
  private readonly deadTimers = new Map<string, number>();
  private activeSpot: RoadEncounter | null = null;
  /** Where the last encounter broke, in the room's metres: the open world tells only those near it. */
  lastAt: { x: number; z: number } | null = null;

  update(
    dt: number,
    now: number,
    world: ZoneWorld,
    clockMinute: number,
    dayNight: DayNightConfig = balance.world.dayNight,
    rng: () => number = Math.random,
  ): string[] {
    const notices: string[] = [];

    // Clean up dead enemies after dead timer
    for (const [id, t] of this.deadTimers.entries()) {
      if (now >= t) {
        world.enemies.delete(id);
        this.activeEnemies.delete(id);
        this.deadTimers.delete(id);
      }
    }

    // Check if current active encounter fight has ended
    if (this.activeSpot) {
      const living = [...this.activeEnemies].map(id => world.enemies.get(id)).filter(e => e && e.alive);
      if (living.length === 0) {
        for (const id of this.activeEnemies) {
          if (!this.deadTimers.has(id)) this.deadTimers.set(id, now + CLEARED_ENCOUNTER_CORPSE_SECONDS);
        }
        this.activeSpot = null;
      }
      return notices;
    }

    // A region room's encounters are in world metres, offset by its origin; the open world and a home land keep the
    // room's own.
    const region = this.wilds || this.land ? null : nationalRegion(world.zone);
    if (!region && !this.wilds && !this.land) return notices;

    const nightness = nightnessAt(clockMinute, dayNight);

    for (const player of world.players.values()) {
      if (!player.alive || player.inFight) continue;
      const globalPos = region ? toGlobal({ x: player.x, y: 0, z: player.z }, region.origin) : { x: player.x, y: 0, z: player.z };

      const candidate = this.decider.evaluate(
        now,
        globalPos.x,
        globalPos.z,
        nightness,
        player.inFight,
        null,
        rng,
      );

      if (candidate) {
        if (region) {
          const spotRegion = regionFor({ x: candidate.spot.x, y: groundHeight(candidate.spot.x, candidate.spot.z), z: candidate.spot.z });
          if (spotRegion.id !== world.zone) continue;
        }

        this.activeSpot = candidate.spot;
        notices.push(candidate.notice);
        this.lastAt = { x: player.x, z: player.z };

        for (const spawn of candidate.spawns) {
          // A river serpent rises at its lair in deep water: the open world's, or a home land's river.
          if (spawn.kind === 'serpent') {
            const water = this.serpentWater();
            if (!water) continue;
            const serpent = new ServerSerpent({ id: spawn.id, x: spawn.x, z: spawn.z }, spawn.y, water.swims, rng);
            serpent.target = player.id;
            world.enemies.set(serpent.id, serpent);
            this.activeEnemies.add(serpent.id);
            continue;
          }
          const local = region ? networkPosition(world.zone, spawn) : spawn;
          if (isPersonKind(spawn.kind)) {
            // People join the room's fight, set on the player who walked into them.
            world.person({ id: spawn.id, kind: spawn.kind, x: local.x, y: local.y, z: local.z }).target = player.id;
            this.activeEnemies.add(spawn.id);
            continue;
          }
          const enemy = new ServerEnemy({
            id: spawn.id,
            kind: spawn.kind,
            x: local.x,
            y: local.y,
            z: local.z,
          }, rng);
          enemy.target = player.id;
          world.enemies.set(enemy.id, enemy);
          this.activeEnemies.add(enemy.id);
        }
        break;
      }
    }

    return notices;
  }

  despawn(world: ZoneWorld): void {
    for (const id of this.activeEnemies) {
      world.enemies.delete(id);
    }
    this.activeEnemies.clear();
    this.deadTimers.clear();
    this.activeSpot = null;
  }
}
