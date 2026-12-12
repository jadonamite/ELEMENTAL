import type RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type WebGLRenderer } from 'three';
import {
  LEGACY_SINDR_ORIGIN,
  NATIONAL_ENCOUNTERS,
  RoadEncounterDecider,
  landHeight,
  nationEncounterNotice,
  nationEncounterSpawns,
  nationEncounters,
  SERPENT_DEPTH,
  type NationEncounter,
  type NationLand,
  type RoadEncounter,
} from '@elements/shared';
import { CombatSpace } from '../attacks/space.js';
import { wildEncounterNotice, wildEncounters, wildEncounterSpawns, type WildEncounter } from '../../../shared/src/world/atlas/wild-encounters.js';
import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { VillainKind } from '../enemy.js';
import type { Fight } from '../fight.js';
import { HOUND_LOOKS, loadHoundTemplate, type HoundTemplate } from '../monsters/hound.js';
import { loaders } from '../assets/loaders.js';

export { NATIONAL_ENCOUNTERS, type RoadEncounter };

/** Where encounters are met: IGNIS's national roads (the default), or a home nation's own land in its town's metres. */
export interface EncounterLand {
  decider: RoadEncounterDecider;
  /** Added to the hero's position to get the decider's coordinates. */
  origin: { x: number; y: number; z: number };
  look: HoundTemplate['look'];
  /** For a land with water: its surface and where a serpent can swim. */
  water: { y: number; swim: (x: number, z: number) => boolean } | null;
  houndName: string;
  /** Lands whose beasts differ spot by spot (the open world): each spot's element, and its water. */
  lookOf?(spot: RoadEncounter): HoundTemplate['look'];
  waterOf?(spot: RoadEncounter): EncounterLand['water'];
}

export const IGNIS_ENCOUNTERS = (): EncounterLand => ({
  decider: new RoadEncounterDecider(), origin: LEGACY_SINDR_ORIGIN, look: undefined, water: null, houndName: 'Ember hounds',
});

/** A home nation's land: its hounds or serpents, robbers and deserters, met in the town's own metres. */
export function homeEncounters(land: NationLand): EncounterLand {
  const spots = nationEncounters(land);
  const water = land.water;
  return {
    decider: new RoadEncounterDecider(spots, (s) => nationEncounterSpawns(land, s as NationEncounter), (s) => nationEncounterNotice(s as NationEncounter)),
    origin: { x: 0, y: 0, z: 0 },
    look: HOUND_LOOKS[land.nation],
    water: water === null ? null : { y: water, swim: (x, z) => landHeight(land, x, z) <= water - SERPENT_DEPTH },
    houndName: 'Hounds',
  };
}

export class NationalEncounterManager {
  private readonly decider: RoadEncounterDecider;
  private readonly space: CombatSpace;
  private elapsed = 0;
  private disposed = false;
  private template: HoundTemplate | null = null;
  private loading: Promise<void> | null = null;
  private loadFailed = false;

  constructor(private readonly fight: Fight, world: RAPIER.World, private readonly renderer: WebGLRenderer,
    private readonly enabled: boolean, private readonly ambush: string | null,
    private readonly notice: (message: string) => void,
    private readonly land: EncounterLand = IGNIS_ENCOUNTERS()) {
    this.space = new CombatSpace(world);
    this.decider = land.decider;
  }

  update(delta: number, hero: Vector3, nightness: number): void {
    if (!this.enabled || this.disposed || this.ambush === 'off') return;
    this.elapsed += delta;
    const ORIGIN = this.land.origin;
    const x = hero.x + ORIGIN.x, z = hero.z + ORIGIN.z;
    const inFight = !this.fight.heroAlive || this.fight.livingCount > 0;

    const candidate = this.decider.evaluate(
      this.elapsed,
      x,
      z,
      nightness,
      inFight,
      this.ambush,
    );
    if (!candidate) return;

    if (candidate.spot.kind === 'hounds' && !this.template) {
      this.loadTemplate();
      return;
    }
    if (candidate.spot.kind === 'serpent') {
      const spawn = candidate.spawns[0];
      const water = this.land.waterOf?.(candidate.spot) ?? this.land.water;
      if (!spawn || !water) return;
      this.fight.spawnRiverSerpent({ x: spawn.x - ORIGIN.x, y: water.y, z: spawn.z - ORIGIN.z }, water.y,
        (px, pz) => water.swim(px + ORIGIN.x, pz + ORIGIN.z));
      this.notice(candidate.notice);
      return;
    }
    // Robbers and deserters wait for the villain bodies, which arrive after play starts.
    if (candidate.spot.kind !== 'hounds' && !this.fight.villainsReady) return;

    const spawns: Vector3[] = [];
    for (const s of candidate.spawns) {
      const y = s.y - ORIGIN.y;
      const floor = this.space.floor(s.x - ORIGIN.x, y + 2, s.z - ORIGIN.z, 5);
      // Wait for terrain physics residency before attempting this encounter.
      if (floor === null || Math.abs(floor - y) > 1) return;
      spawns.push(new Vector3(s.x - ORIGIN.x, floor, s.z - ORIGIN.z));
    }
    if (spawns.length < 2) return;

    if (candidate.spot.kind === 'hounds') {
      const look = this.land.lookOf?.(candidate.spot);
      this.fight.spawnHounds(look ? { ...this.template!, look } : this.template!, spawns[0]!);
    } else {
      const kind: VillainKind = candidate.spot.kind as 'robber' | 'deserter';
      for (const point of spawns) this.fight.spawnVillain(point, kind);
    }
    this.notice(candidate.notice);
  }

  private loadTemplate(): void {
    if (this.loading || this.loadFailed) return;
    this.loading = loadHoundTemplate(loaders(this.renderer)).then(template => {
      if (this.disposed) this.releaseTemplate(template);
      else this.template = { ...template, ...(this.land.look ? { look: this.land.look } : {}) };
    }).catch(() => {
      this.loadFailed = true;
      if (!this.disposed) this.notice(`${this.land.houndName} could not be loaded.`);
    }).finally(() => { this.loading = null; });
  }

  private releaseTemplate(template: HoundTemplate): void {
    template.model.traverse(node => {
      if (!('isMesh' in node) || !node.isMesh) return;
      const mesh = node as import('three').Mesh;
      mesh.geometry.dispose();
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      materials.forEach(material => material.dispose());
    });
  }

  dispose(): void {
    this.disposed = true;
    this.decider.reset();
    if (this.template) this.releaseTemplate(this.template);
    this.template = null;
  }
}

/** The open world, in world metres: each road's and isle's own beasts, robbers and deserters (see wild-encounters). */
export function wildsEncounters(): EncounterLand {
  return {
    decider: new RoadEncounterDecider(wildEncounters(), (s) => wildEncounterSpawns(s as WildEncounter), (s) => wildEncounterNotice(s as WildEncounter)),
    origin: { x: 0, y: 0, z: 0 },
    look: undefined,
    water: null,
    houndName: 'Hounds',
    lookOf: (spot) => HOUND_LOOKS[(spot as WildEncounter).look],
    waterOf: (spot) => {
      const lair = (spot as WildEncounter).lair;
      return lair ? { y: lair.y, swim: (x, z) => { const g = worldGround(x, z); return g.water !== null && g.water - g.y >= SERPENT_DEPTH; } } : null;
    },
  };
}
