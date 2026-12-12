import { MeshBasicMaterial, type BufferAttribute, type Mesh } from 'three';
import { homeTownByZone, type HomeZone } from '../../../shared/src/world/home/hometowns.js';
import { NATION_LANDS } from '../../../shared/src/world/home/nation-world.js';
import { WorldBuilder, type Bucket, type PlantKind } from './builder.js';
import { buildTownField } from './home-field.js';
import { buildHomeTown } from './home-town-city.js';
import { buildNationLand } from './nation-land-build.js';
import { buildSettlementOwner, SETTLEMENT_OWNERS } from './settlement-build.js';
import { buildSindr } from './sindr.js';

/**
 * A home town and its land as the open world sees them from outside: the same build the town's own scene makes
 * (its walls, houses, settlements, bridges, waystones and trees), merged per surface in the open world's worker and
 * handed back as plain buffers, in the town's own metres. Nobody walks it (stepping onto that land hands the walker
 * to the town's scene), so it carries no solids or people.
 */

export interface HomeProxyJob { kind: 'home'; zone: HomeZone }
/** One IGNIS town as its own scene builds it, in that scene's metres: Sindr, or a streamed settlement by its id. */
export interface IgnisProxyJob { kind: 'ignis'; id: string }
export interface HomeProxyMesh { bucket: Bucket; attributes: Record<string, { array: Float32Array; itemSize: number }>; index: Uint32Array | null }
export interface HomeProxyResult {
  kind: 'home' | 'ignis'; zone: HomeZone | string;
  meshes: HomeProxyMesh[];
  plants: Array<{ kind: PlantKind; x: number; y: number; z: number; yaw: number; scale: number }>;
}

export function homeProxy(job: HomeProxyJob | IgnisProxyJob): HomeProxyResult {
  const b = new WorldBuilder({ low: true });
  if (job.kind === 'ignis') {
    if (job.id === 'sindr') buildSindr(b);
    else {
      const owner = SETTLEMENT_OWNERS.find(o => o.id === job.id);
      if (owner) buildSettlementOwner(b, owner);
    }
    return proxyResult(job.kind, job.id, b);
  }
  const town = homeTownByZone(job.zone);
  if (town) buildHomeTown(b, town);
  buildNationLand(b, NATION_LANDS[job.zone]);
  if (town) buildTownField(b, town);
  return proxyResult('home', job.zone, b);
}

function proxyResult(kind: 'home' | 'ignis', zone: string, b: WorldBuilder): HomeProxyResult {
  const plain = new MeshBasicMaterial();
  const group = b.build(() => plain);
  const meshes: HomeProxyMesh[] = [];
  for (const child of group.children) {
    const mesh = child as Mesh;
    const g = mesh.geometry;
    const attributes: HomeProxyMesh['attributes'] = {};
    for (const [name, attr] of Object.entries(g.attributes)) {
      const a = attr as BufferAttribute;
      attributes[name] = { array: a.array instanceof Float32Array ? a.array : Float32Array.from(a.array as ArrayLike<number>), itemSize: a.itemSize };
    }
    const index = g.index ? Uint32Array.from(g.index.array as ArrayLike<number>) : null;
    meshes.push({ bucket: mesh.name as Bucket, attributes, index });
  }
  return { kind, zone, meshes, plants: [...b.plants] };
}

/** The buffers a result hands over without copying. */
export function homeProxyTransfer(r: HomeProxyResult): Transferable[] {
  const out = new Set<ArrayBufferLike>();
  for (const m of r.meshes) {
    for (const a of Object.values(m.attributes)) out.add(a.array.buffer);
    if (m.index) out.add(m.index.buffer);
  }
  return [...out] as Transferable[];
}

/** Every IGNIS town as the IGNIS scene plans it for its far view, flattened for the trip out of the worker. */
export interface IgnisPlansJob { kind: 'ignis-plans' }
export interface IgnisPlanBuffers { id: string; buckets: Bucket[]; pieces: Float32Array; emitters: Float32Array; chimneys: Float32Array }
export interface IgnisPlansResult { kind: 'ignis-plans'; plans: IgnisPlanBuffers[] }

/** Sindr first, then every streamed settlement, each by the id the near proxies use. */
export const IGNIS_PROXY_IDS: readonly string[] = ['sindr', ...SETTLEMENT_OWNERS.map(o => o.id)];

/** Floats per planned piece: its 16 matrix elements, then its local box's min and max. */
export const PIECE_FLOATS = 22;

export function ignisPlans(): IgnisPlansResult {
  const plans = IGNIS_PROXY_IDS.map(id => {
    const b = new WorldBuilder({ low: true, plan: true });
    if (id === 'sindr') buildSindr(b);
    else buildSettlementOwner(b, SETTLEMENT_OWNERS.find(o => o.id === id)!);
    const pieces = new Float32Array(b.pieces.length * PIECE_FLOATS);
    b.pieces.forEach((p, i) => {
      pieces.set(p.matrix.elements, i * PIECE_FLOATS);
      pieces.set([p.min.x, p.min.y, p.min.z, p.max.x, p.max.y, p.max.z], i * PIECE_FLOATS + 16);
    });
    return {
      id, buckets: b.pieces.map(p => p.bucket), pieces,
      emitters: Float32Array.from(b.emitters.flatMap(e => [e.position.x, e.position.y, e.position.z])),
      chimneys: Float32Array.from(b.chimneys.flatMap(c => [c.x, c.y, c.z])),
    };
  });
  return { kind: 'ignis-plans', plans };
}

export function ignisPlansTransfer(r: IgnisPlansResult): Transferable[] {
  return r.plans.flatMap(p => [p.pieces.buffer, p.emitters.buffer, p.chimneys.buffer]) as Transferable[];
}
