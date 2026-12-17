import {
  CLEARED_ENCOUNTER_CORPSE_SECONDS,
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
 * Manages national road encounters dynamically in a region room.
 * Encounters fire when a traveller comes within 26m, roll ambush odds,
 * spawn 3 enemies, and clear them after the fight ends.
 */
export class ServerRoadEncounters {
  readonly decider: RoadEncounterDecider;
  /**
   * IGNIS's roads in a region room by default. `wilds` runs the open world's encounters instead (the march roads,
   * the far ways, the wild isles), whose room keeps world metres.
   */
  constructor(private readonly wilds = false) {
    this.decider = wilds
      ? new RoadEncounterDecider(wildEncounters(), (s) => wildEncounterSpawns(s as WildEncounter), (s) => wildEncounterNotice(s as WildEncounter))
      : new RoadEncounterDecider();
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

    const region = this.wilds ? null : nationalRegion(world.zone);
    if (!region && !this.wilds) return notices;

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
          // A river serpent rises at its lair in the open world's waters; IGNIS's own roads have none.
          if (spawn.kind === 'serpent') {
            if (!this.wilds) continue;
            const serpent = new ServerSerpent({ id: spawn.id, x: spawn.x, z: spawn.z }, spawn.y, serpentSwims, rng);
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
