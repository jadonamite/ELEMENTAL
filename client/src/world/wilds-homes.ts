import { BufferAttribute, BufferGeometry, Group, Matrix4, Mesh, Vector3, type FogExp2, type Material, type Scene } from 'three';
import { LEGACY_SINDR_ORIGIN as ORIGIN } from '../../../shared/src/world/ignis/coordinates.js';
import { HOME_BASE } from '../../../shared/src/world/atlas/ground.js';
import { IGNIS_OFFSET, ZONE_ORIGINS } from '../../../shared/src/world/atlas/world.js';
import { HOME_ZONES, type HomeZone } from '../../../shared/src/world/home/hometowns.js';
import { NATION_LANDS } from '../../../shared/src/world/home/nation-world.js';
import { FILMS, SHADOW_CASTERS, type Bucket, type Glow } from './builder.js';
import { farSettlements, type FarSettlements } from './far-settlements.js';
import { SETTLEMENT_OWNERS, settlementOwnerCentre } from './settlement-build.js';
import type { SettlementFarPlan } from './settlements.js';
import { createPlants } from './trees.js';
import { homeProxy, ignisPlans, PIECE_FLOATS, type HomeProxyResult, type IgnisPlansResult } from './wilds-home-job.js';

/**
 * The towns the open world hands over to their own scenes, as it sees them from outside, each exactly where its own
 * scene stands it and worked out in a worker of its own so the walk never stalls:
 * - the three home towns and their lands (Varda on the delta, Halda in its canyon, Naust on the heights), raised
 *   whole when the walker comes within sight and dropped again when they leave it;
 * - IGNIS's towns (Sindr and every settlement the IGNIS scene streams): from afar as that scene's own far view draws
 *   them, their walls, roofs and towers in their surfaces' colours, windows lit at night and chimneys smoking; and
 *   built whole, as their own scene builds them, when the walker comes near one.
 */

/** Raised within this many metres of a land's edge, dropped past LEAVE. */
const SIGHT = 2600, LEAVE = 3400;
/** A few centimetres proud of the open world's ground, so the two never flicker through each other. */
const LIFT = 0.04;

/** IGNIS towns are built whole within NEAR metres of their middle and dropped past FAR_LEAVE; their far view is
 * raised once the walker is within FAR_SIGHT of any of them. */
const NEAR = 1800, NEAR_LEAVE = 2400, FAR_SIGHT = 9000;

/** Where the IGNIS scene's metres sit in the world: its origin, moved with the nation. */
export const IGNIS_SCENE_IN_WORLD = { x: ORIGIN.x + IGNIS_OFFSET.x, y: ORIGIN.y, z: ORIGIN.z + IGNIS_OFFSET.z } as const;

/** Each IGNIS town's middle in world metres, by the id its proxy and far plan use. Sindr's is its high street's. */
export const IGNIS_TOWNS: ReadonlyArray<{ id: string; x: number; z: number }> = [
  { id: 'sindr', x: IGNIS_SCENE_IN_WORLD.x + 140, z: IGNIS_SCENE_IN_WORLD.z },
  ...SETTLEMENT_OWNERS.map(o => { const c = settlementOwnerCentre(o); return { id: o.id, x: c.x + IGNIS_OFFSET.x, z: c.z + IGNIS_OFFSET.z }; }),
];

/** The far plans out of the worker, as the far view takes them. */
export function farPlansOf(r: IgnisPlansResult): SettlementFarPlan[] {
  return r.plans.map(p => ({
    id: p.id,
    pieces: p.buckets.map((bucket, i) => {
      const o = i * PIECE_FLOATS;
      return {
        bucket, matrix: new Matrix4().fromArray(p.pieces, o),
        min: new Vector3(p.pieces[o + 16], p.pieces[o + 17], p.pieces[o + 18]),
        max: new Vector3(p.pieces[o + 19], p.pieces[o + 20], p.pieces[o + 21]),
      };
    }),
    emitters: Array.from({ length: p.emitters.length / 3 }, (_, i) => ({
      position: new Vector3(p.emitters[i * 3], p.emitters[i * 3 + 1], p.emitters[i * 3 + 2]), color: 0xffb062, intensity: 1, range: 1, flicker: 0,
    })),
    chimneys: Array.from({ length: p.chimneys.length / 3 }, (_, i) => new Vector3(p.chimneys[i * 3], p.chimneys[i * 3 + 1], p.chimneys[i * 3 + 2])),
  }));
}

/** How far a world point is from a home land's ground, metres; 0 on it. */
export function homeLandDistance(zone: HomeZone, x: number, z: number): number {
  const o = ZONE_ORIGINS[zone], b = NATION_LANDS[zone].bounds;
  const dx = Math.max(b.x0 - (x - o.x), 0, (x - o.x) - b.x1), dz = Math.max(b.z0 - (z - o.z), 0, (z - o.z) - b.z1);
  return Math.hypot(dx, dz);
}

export interface HomeProxies { update(x: number, z: number): void; dispose(): void }

export function createHomeProxies(scene: Scene, material: (bucket: Bucket) => Material, low: boolean): HomeProxies {
  /** Raised proxies by key: a home zone, or `ignis:` and an IGNIS town's id. */
  const raised = new Map<string, Group | 'asked'>();
  let far: FarSettlements | null = null;
  let farAsked = false;
  let worker: Worker | null = null;
  const place = (r: HomeProxyResult): void => {
    const key = r.kind === 'ignis' ? `ignis:${r.zone}` : r.zone;
    if (raised.get(key) !== 'asked') return;
    const at = r.kind === 'ignis'
      ? { x: IGNIS_SCENE_IN_WORLD.x, y: IGNIS_SCENE_IN_WORLD.y + LIFT, z: IGNIS_SCENE_IN_WORLD.z }
      : { x: ZONE_ORIGINS[r.zone as HomeZone].x, y: HOME_BASE[r.zone as HomeZone] + LIFT, z: ZONE_ORIGINS[r.zone as HomeZone].z };
    const group = new Group();
    group.name = `home-proxy:${key}`;
    const built = new Group();
    built.position.set(at.x, at.y, at.z);
    for (const m of r.meshes) {
      const g = new BufferGeometry();
      for (const [name, a] of Object.entries(m.attributes)) g.setAttribute(name, new BufferAttribute(a.array, a.itemSize));
      if (m.index) g.setIndex(new BufferAttribute(m.index, 1));
      g.computeBoundingSphere();
      const mesh = new Mesh(g, material(m.bucket));
      mesh.name = m.bucket;
      mesh.castShadow = !low && SHADOW_CASTERS.has(m.bucket);
      mesh.receiveShadow = m.bucket !== 'ao';
      if (FILMS.includes(m.bucket as Glow) || m.bucket === 'dirt_verge') mesh.renderOrder = 1;
      built.add(mesh);
    }
    group.add(built);
    if (r.plants.length) {
      const plants = r.plants.map(p => ({ ...p, x: p.x + at.x, y: p.y + at.y, z: p.z + at.z }));
      group.add(createPlants(plants, material('charred_timber_beams'), low));
    }
    scene.add(group);
    raised.set(key, group);
  };
  const placeFar = (r: IgnisPlansResult): void => {
    if (!farAsked || far) return;
    far = farSettlements(farPlansOf(r), scene.fog as FogExp2, low);
    far.group.position.set(IGNIS_SCENE_IN_WORLD.x, IGNIS_SCENE_IN_WORLD.y, IGNIS_SCENE_IN_WORLD.z);
    scene.add(far.group);
  };
  const post = (job: { kind: 'home'; zone: HomeZone } | { kind: 'ignis'; id: string } | { kind: 'ignis-plans' }): void => {
    if (!worker) {
      try { worker = new Worker(new URL('./wilds-worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
      if (worker) worker.onmessage = (e: MessageEvent<HomeProxyResult | IgnisPlansResult>) => {
        if (e.data.kind === 'ignis-plans') placeFar(e.data); else place(e.data);
      };
    }
    if (worker) worker.postMessage(job);
    else if (job.kind === 'ignis-plans') placeFar(ignisPlans());
    else place(homeProxy(job));
  };
  const drop = (key: string): void => {
    const g = raised.get(key);
    raised.delete(key);
    if (!g || g === 'asked') return;
    g.removeFromParent();
    const bark = material('charred_timber_beams');
    g.traverse(o => {
      const m = o as Mesh;
      if (!m.isMesh) return;
      m.geometry.dispose();
      // The plants' leaves are made for them; the town's surfaces and the bark are the scene's shared ones.
      const mat = m.material as Material & { map?: { dispose(): void } | null };
      if (mat.name === '' && mat !== bark && (o as Mesh & { isInstancedMesh?: boolean }).isInstancedMesh) { mat.map?.dispose(); mat.dispose(); }
    });
  };
  const built = (key: string): boolean => { const g = raised.get(key); return !!g && g !== 'asked'; };
  return {
    update(x, z) {
      for (const zone of HOME_ZONES) {
        const d = homeLandDistance(zone, x, z);
        if (d < SIGHT && !raised.has(zone)) { raised.set(zone, 'asked'); post({ kind: 'home', zone }); }
        else if (d > LEAVE && raised.has(zone)) drop(zone);
      }
      let nearest = Infinity;
      for (const town of IGNIS_TOWNS) {
        const d = Math.hypot(town.x - x, town.z - z), key = `ignis:${town.id}`;
        nearest = Math.min(nearest, d);
        if (d < NEAR && !raised.has(key)) { raised.set(key, 'asked'); post({ kind: 'ignis', id: town.id }); }
        else if (d > NEAR_LEAVE && raised.has(key)) drop(key);
      }
      if (!farAsked && nearest < FAR_SIGHT) { farAsked = true; post({ kind: 'ignis-plans' }); }
      // A town built whole hides its far version, so the two never draw together.
      far?.update(id => built(`ignis:${id}`));
    },
    dispose() {
      for (const key of [...raised.keys()]) drop(key);
      far?.dispose();
      worker?.terminate();
    },
  };
}
