import RAPIER from '@dimforge/rapier3d-compat';
import { BatchedMesh, Group, type Vector3, InstancedBufferGeometry, InstancedMesh, Mesh, Points, type Camera, type Material, type LOD } from 'three';
import { LEGACY_SINDR_ORIGIN as ORIGIN } from '../../../shared/src/world/ignis/coordinates.js';
import { groundHeight } from '../../../shared/src/world/ignis/ground.js';
import {
  ROCK_HOUSE_GROUPS,
  rockGroupCells,
  type RockHouseGroup,
} from '../../../shared/src/world/ignis/rock-houses.js';
import { landmarkCells, SETTLEMENT_PRECINCTS, settlementCells, type SettlementPrecinct } from '../../../shared/src/world/ignis/settlements.js';
import type { Landmark } from '../../../shared/src/world/ignis/landmarks.js';
import { shrineOfPrecinct } from '../../../shared/src/net/places.js';
import { BUILDING_VARIANTS, type BuildingSite } from '../../../shared/src/world/ignis/building-sites.js';
import { ROCK_HOUSE_SITES, siteToWorld } from '../../../shared/src/world/ignis/rock-sites.js';
import { SETTLEMENT_SITE_PLANS, type LanePoint, type SettlementPlan } from '../../../shared/src/world/ignis/settlement-sites.js';
import { WorldBuilder, seeded, type Bucket, type Emitter } from './builder.js';
import { buildSettlement, buildSettlementOwner, SETTLEMENT_OWNERS } from './settlement-build.js';
import { createEmbers, createFires } from './effects.js';
import { buildLandmark } from './landmarks.js';
import { buildRockGroupLOD, rockHouse, type RockGroupLOD } from './rock-houses.js';
import { siteAccess } from './site-access.js';
import { townHouse } from './style-kit.js';
import { addShells } from './town-physics.js';

interface Resident {
  group: Group;
  colliders: RAPIER.Collider[];
  builder: WorldBuilder;
  lit: boolean;
  extraBuilders?: WorldBuilder[] | undefined;
  lod?: RockGroupLOD | undefined;
}

type StreamOwner =
  | { kind: 'precinct'; id: string; place: SettlementPrecinct; cells: readonly string[] }
  | { kind: 'rock-group'; id: string; group: RockHouseGroup; cells: readonly string[] }
  | { kind: 'landmark'; id: string; landmark: Landmark; cells: readonly string[] };

/** A settlement's build as planned: where its pieces, lights and chimneys go, in scene coordinates. */
export interface SettlementFarPlan { id: string; pieces: WorldBuilder['pieces']; emitters: readonly Emitter[]; chimneys: readonly Vector3[] }

/** Places a settlement's scanned props (the shrine's brazier) from the zone's shared models. */
export type SettlementProps = (placements: WorldBuilder['props'], into: Group) => Promise<void>;

/** Where a loaded settlement's brazier lights go: the zone's pool of nearest lights. */
export interface SettlementLights { add(emitters: readonly Emitter[]): void; remove(emitters: readonly Emitter[]): void }

/** Inhabited precincts follow the same nation-global cell ownership as near terrain collision. */
export class SettlementStream {
  readonly group = new Group();
  private readonly resident = new Map<string, Resident>();
  private readonly owners: StreamOwner[] = [
    ...SETTLEMENT_PRECINCTS.map(place => ({
      kind: 'precinct' as const,
      id: place.id,
      place,
      cells: settlementCells(place),
    })),
    ...ROCK_HOUSE_GROUPS.filter(g => g.id === 'mine-hamlet').map(group => ({
      kind: 'rock-group' as const,
      id: group.id,
      group,
      cells: rockGroupCells(group),
    })),
    ...SETTLEMENT_PRECINCTS.flatMap(place => place.landmarks).map(landmark => ({
      kind: 'landmark' as const,
      id: landmark.id,
      landmark,
      cells: landmarkCells(landmark),
    })),
  ];
  private lit: ReadonlySet<string> = new Set();

  constructor(
    private readonly world: RAPIER.World,
    private readonly material: (bucket: Bucket) => Material,
    private readonly low: boolean,
    private readonly lights: SettlementLights,
    private readonly props: SettlementProps = async () => {},
  ) {
    this.group.name = 'ignis-settlements';
  }

  /** The shrines the player has lit; a loaded settlement whose shrine changed is rebuilt with its fire. */
  setLit(lit: ReadonlySet<string>): void {
    this.lit = new Set(lit);
    for (const owner of this.owners) {
      if (owner.kind !== 'precinct') continue;
      const content = this.resident.get(owner.place.id);
      if (content && content.lit !== this.shrineLit(owner.place)) {
        this.unload(owner.place.id);
        this.load(owner.place);
      }
    }
  }

  private shrineLit(place: SettlementPrecinct): boolean {
    const shrine = shrineOfPrecinct(place.id);
    return shrine !== undefined && this.lit.has(shrine.id);
  }

  update(cells: ReadonlyMap<string, unknown>): void {
    for (const owner of this.owners) {
      const wanted = owner.cells.some(key => cells.has(key));
      if (wanted && !this.resident.has(owner.id)) {
        if (owner.kind === 'precinct') this.load(owner.place);
        else if (owner.kind === 'landmark') this.loadLandmark(owner.landmark);
        else this.loadRockGroup(owner.group);
      }
      if (!wanted) this.unload(owner.id);
    }
  }

  /** Whether a settlement's near build is in the scene; the far view hides that settlement's far version meanwhile. */
  isLoaded(id: string): boolean { return this.resident.has(id); }

  /**
   * Every streamed settlement as the near build would place it, without geometry: the far view draws these plans,
   * so a settlement looks the same from afar as up close and follows every change to its build by itself.
   */
  plans(): SettlementFarPlan[] {
    return SETTLEMENT_OWNERS.map(owner => {
      const b = new WorldBuilder({ low: this.low, plan: true });
      buildSettlementOwner(b, owner);
      return { id: owner.id, pieces: b.pieces, emitters: b.emitters, chimneys: b.chimneys };
    });
  }

  updateCamera(camera: Camera): void {
    for (const res of this.resident.values()) {
      if (res.lod) res.lod.update(camera);
    }
  }

  private load(place: SettlementPrecinct): void {
    const builder = new WorldBuilder({ low: this.low });
    const lit = this.shrineLit(place);
    let cinderpitLod: RockGroupLOD | null = null;
    let cinderpitRockBuilder: WorldBuilder | null = null;

    if (place.id === 'ignis:settlement:cinderpit') {
      const cinderpitGroup = ROCK_HOUSE_GROUPS.find(g => g.id === 'cinderpit');
      if (cinderpitGroup) {
        const built = buildRockGroupLOD(cinderpitGroup, this.low, this.material);
        cinderpitLod = built.lod;
        cinderpitRockBuilder = built.builder0;
      }
    }

    buildSettlement(builder, place, lit);
    const group = builder.build(this.material);
    group.name = place.id;

    if (cinderpitLod && cinderpitRockBuilder) {
      group.add(cinderpitLod);
      builder.colliders.push(...cinderpitRockBuilder.colliders);
      builder.emitters.push(...cinderpitRockBuilder.emitters);
      builder.shells.push(...cinderpitRockBuilder.shells);
    }

    this.install(place.id, builder, group, lit, cinderpitRockBuilder ? [cinderpitRockBuilder] : undefined, cinderpitLod ?? undefined);
  }

  /** A landmark stands alone in its own cells, built like a settlement. */
  private loadLandmark(landmark: Landmark): void {
    const builder = new WorldBuilder({ low: this.low });
    buildLandmark(builder, landmark, seeded(landmark.x + landmark.z));
    const group = builder.build(this.material);
    group.name = landmark.id;
    this.install(landmark.id, builder, group, false);
  }

  /** Fires, lights, props and colliders of a built settlement or landmark, then it joins the scene and the residents. */
  private install(id: string, builder: WorldBuilder, group: Group, lit: boolean, extraBuilders?: WorldBuilder[], lod?: RockGroupLOD): void {
    if (builder.fires.length) group.add(createFires(builder.fires), createEmbers(builder.embers, this.low ? 6 : 14));
    this.lights.add(builder.emitters);
    // Prop models are shared with the town, so they sit apart and are never disposed with the settlement.
    const props = new Group();
    props.name = 'props';
    group.add(props);
    void this.props(builder.props, props);
    const colliders = builder.colliders.map(c => this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z)
        .setRotation(c.q ?? { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }),
    ));
    colliders.push(...addShells(this.world, builder.shells));
    this.group.add(group);
    this.resident.set(id, { group, colliders, builder, lit, extraBuilders, lod });
  }

  private loadRockGroup(group: RockHouseGroup): void {
    const { lod, builder0 } = buildRockGroupLOD(group, this.low, this.material);
    const container = new Group();
    container.name = group.id;
    container.add(lod);
    this.lights.add(builder0.emitters);
    const colliders = builder0.colliders.map(c => this.world.createCollider(
      RAPIER.ColliderDesc.cuboid(c.hx, c.hy, c.hz).setTranslation(c.x, c.y, c.z)
        .setRotation(c.q ?? { x: 0, y: Math.sin(c.yaw / 2), z: 0, w: Math.cos(c.yaw / 2) }),
    ));
    colliders.push(...addShells(this.world, builder0.shells));
    this.group.add(container);
    this.resident.set(group.id, {
      group: container,
      colliders,
      builder: builder0,
      lit: false,
      lod,
    });
  }

  private unload(id: string): void {
    const content = this.resident.get(id);
    if (!content) return;
    for (const collider of content.colliders) this.world.removeCollider(collider, false);
    this.lights.remove(content.builder.emitters);
    if (content.extraBuilders) {
      for (const b of content.extraBuilders) this.lights.remove(b.emitters);
    }
    content.group.removeFromParent();
    const props = content.group.getObjectByName('props');
    // Release each instance buffer; the shared model geometry stays for the next load.
    props?.traverse(object => { if (object instanceof InstancedMesh) object.dispose(); });
    props?.removeFromParent();
    content.group.traverse(object => {
      if (object instanceof BatchedMesh) {
        if ((object as unknown as { _matricesTexture?: unknown })._matricesTexture) object.dispose();
      } else if (object instanceof Mesh || object instanceof Points) {
        object.geometry.dispose();
      }
      // Fire and ember materials are the settlement's own; surfaces belong to the zone's shared library.
      if ((object instanceof Mesh && object.geometry instanceof InstancedBufferGeometry) || object instanceof Points) (object.material as Material).dispose();
    });
    content.lod?.dispose();
    // Materials belong to the zone's shared surface library.
    this.resident.delete(id);
  }

  surfaceAt(x: number, y: number, z: number) {
    for (const content of this.resident.values()) {
      const surface = content.builder.treads.at(x, y, z);
      if (surface) return surface;
      if (content.extraBuilders) {
        for (const b of content.extraBuilders) {
          const s = b.treads.at(x, y, z);
          if (s) return s;
        }
      }
    }
    return undefined;
  }

  get places(): readonly string[] { return [...this.resident.keys()]; }
  dispose(): void { for (const id of [...this.resident.keys()]) this.unload(id); this.group.removeFromParent(); }
}

