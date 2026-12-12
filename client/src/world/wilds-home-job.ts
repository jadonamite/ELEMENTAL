import { MeshBasicMaterial, type BufferAttribute, type Mesh } from 'three';
import { homeTownByZone, type HomeZone } from '../../../shared/src/world/home/hometowns.js';
import { NATION_LANDS } from '../../../shared/src/world/home/nation-world.js';
import { WorldBuilder, type Bucket, type PlantKind } from './builder.js';
import { buildTownField } from './home-field.js';
import { buildHomeTown } from './home-town-city.js';
import { buildNationLand } from './nation-land-build.js';

/**
 * A home town and its land as the open world sees them from outside: the same build the town's own scene makes
 * (its walls, houses, settlements, bridges, waystones and trees), merged per surface in the open world's worker and
 * handed back as plain buffers, in the town's own metres. Nobody walks it (stepping onto that land hands the walker
 * to the town's scene), so it carries no solids or people.
 */

export interface HomeProxyJob { kind: 'home'; zone: HomeZone }
export interface HomeProxyMesh { bucket: Bucket; attributes: Record<string, { array: Float32Array; itemSize: number }>; index: Uint32Array | null }
export interface HomeProxyResult {
  kind: 'home'; zone: HomeZone;
  meshes: HomeProxyMesh[];
  plants: Array<{ kind: PlantKind; x: number; y: number; z: number; yaw: number; scale: number }>;
}

export function homeProxy(job: HomeProxyJob): HomeProxyResult {
  const town = homeTownByZone(job.zone);
  const b = new WorldBuilder({ low: true });
  if (town) buildHomeTown(b, town);
  buildNationLand(b, NATION_LANDS[job.zone]);
  if (town) buildTownField(b, town);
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
  return { kind: 'home', zone: job.zone, meshes, plants: [...b.plants] };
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
