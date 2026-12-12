import { BufferAttribute, BufferGeometry, Group, Mesh, type Material, type Scene } from 'three';
import { HOME_BASE } from '../../../shared/src/world/atlas/ground.js';
import { ZONE_ORIGINS } from '../../../shared/src/world/atlas/world.js';
import { HOME_ZONES, type HomeZone } from '../../../shared/src/world/home/hometowns.js';
import { NATION_LANDS } from '../../../shared/src/world/home/nation-world.js';
import { FILMS, SHADOW_CASTERS, type Bucket, type Glow } from './builder.js';
import { createPlants } from './trees.js';
import { homeProxy, type HomeProxyResult } from './wilds-home-job.js';

/**
 * The three home towns and their lands as the open world sees them, raised when the walker comes within sight and
 * dropped again when they leave it: Varda on the delta, Halda in its canyon, Naust on the heights, each exactly where
 * its own scene stands it, worked out in a worker of its own so the walk never stalls.
 */

/** Raised within this many metres of a land's edge, dropped past LEAVE. */
const SIGHT = 2600, LEAVE = 3400;
/** A few centimetres proud of the open world's ground, so the two never flicker through each other. */
const LIFT = 0.04;

/** How far a world point is from a home land's ground, metres; 0 on it. */
export function homeLandDistance(zone: HomeZone, x: number, z: number): number {
  const o = ZONE_ORIGINS[zone], b = NATION_LANDS[zone].bounds;
  const dx = Math.max(b.x0 - (x - o.x), 0, (x - o.x) - b.x1), dz = Math.max(b.z0 - (z - o.z), 0, (z - o.z) - b.z1);
  return Math.hypot(dx, dz);
}

export interface HomeProxies { update(x: number, z: number): void; dispose(): void }

export function createHomeProxies(scene: Scene, material: (bucket: Bucket) => Material, low: boolean): HomeProxies {
  const raised = new Map<HomeZone, Group | 'asked'>();
  let worker: Worker | null = null;
  const place = (r: HomeProxyResult): void => {
    if (raised.get(r.zone) !== 'asked') return;
    const o = ZONE_ORIGINS[r.zone], y = HOME_BASE[r.zone] + LIFT;
    const group = new Group();
    group.name = `home-proxy:${r.zone}`;
    const built = new Group();
    built.position.set(o.x, y, o.z);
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
    const plants = r.plants.map(p => ({ ...p, x: p.x + o.x, y: p.y + y, z: p.z + o.z }));
    group.add(createPlants(plants, material('charred_timber_beams'), low));
    scene.add(group);
    raised.set(r.zone, group);
  };
  const ask = (zone: HomeZone): void => {
    raised.set(zone, 'asked');
    if (!worker) {
      try { worker = new Worker(new URL('./wilds-worker.ts', import.meta.url), { type: 'module' }); } catch { worker = null; }
      if (worker) worker.onmessage = (e: MessageEvent<HomeProxyResult>) => place(e.data);
    }
    if (worker) worker.postMessage({ kind: 'home', zone });
    else place(homeProxy({ kind: 'home', zone }));
  };
  const drop = (zone: HomeZone): void => {
    const g = raised.get(zone);
    raised.delete(zone);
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
  return {
    update(x, z) {
      for (const zone of HOME_ZONES) {
        const d = homeLandDistance(zone, x, z);
        if (d < SIGHT && !raised.has(zone)) ask(zone);
        else if (d > LEAVE && raised.has(zone)) drop(zone);
      }
    },
    dispose() {
      for (const zone of [...raised.keys()]) drop(zone);
      worker?.terminate();
    },
  };
}
