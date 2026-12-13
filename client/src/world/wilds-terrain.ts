import RAPIER from '@dimforge/rapier3d-compat';
import { BufferAttribute, BufferGeometry, Mesh, Vector4, type Material, type MeshStandardMaterial, type Scene } from 'three';
import { CITY_Y, worldGround } from '../../../shared/src/world/atlas/ground.js';
import { nearestAvenue } from '../../../shared/src/world/atlas/city-plan.js';
import { QUAY_WATER } from '../../../shared/src/world/atlas/city-props.js';
import { CHROMARA_CITY } from '../../../shared/src/world/atlas/world.js';
import { onAvenueBridge } from './wilds-bridges.js';
import { slopeBlend } from './landscape.js';
import type { LandMap } from './land-map.js';
import { cellResult, type WildsCellJob, type WildsCellResult } from './wilds-ground.js';

/**
 * The open world's ground, streamed round the walker: a fine ring of cells with solid ground under them, a coarse
 * ring out to the haze, the still water standing in both, and invisible banks at deep water so nobody walks the
 * sea bed. All in world metres, from shared/src/world/atlas/ground.ts.
 */

export const NEAR_SIZE = 256;
const NEAR_STEP = 4;
const NEAR_REACH = 1;
export const MID_SIZE = 1024;
const MID_STEP = 32;
const MID_REACH = 3;
/** Water deeper than this is not walked: a bank stands over it. */
export const WADE_DEPTH = 1.3;
const BANK = 16;

interface Cell { key: string; mesh: Mesh; water: Mesh | null; colliders: RAPIER.Collider[] }

/** The ground's colours from the cells' vertex colours, its grain from the scanned ground and rock. */
export function vertexLand(ground: MeshStandardMaterial, rock: MeshStandardMaterial, hole?: Vector4): MeshStandardMaterial {
  const fake = { uniforms: { tLand: { value: null }, uLandRect: { value: new Vector4() }, uLandOn: { value: 1 } } } as unknown as LandMap;
  const m = slopeBlend(ground, rock, fake);
  m.vertexColors = true;
  const previous = m.onBeforeCompile;
  m.onBeforeCompile = (shader, renderer) => {
    previous.call(m, shader, renderer);
    if (hole) shader.uniforms.uHole = { value: hole };
    shader.fragmentShader = shader.fragmentShader
      .replace('vec4 landTexel = texture2D(tLand, (vTerrPos.xz - uLandRect.xy) * uLandRect.zw);', 'vec4 landTexel = vec4(vColor.rgb, 0.0);')
      .replace('#include <color_fragment>', '')
      // Far off, the grain would fade to flat colour: the open world's hills keep a broad sample of the same soil and
      // rock instead, so a slope a kilometre away still reads as ground and not as paint.
      .replace('grain = mix(grain, vec3(1.0), far * 0.85);', `
        vec3 broad = rockCol;
        #ifdef USE_MAP
          broad = mix(texture2D(map, vTerrPos.xz * 0.0043 + 0.21).rgb * diffuse,
            texture2D(tRock, vTerrPos.xz * 0.0061 + 0.47).rgb * uRockTint, steep);
        #endif
        float broadShade = 0.75 + 0.5 * texture2D(tRock, vTerrPos.xz * 0.0009 + 0.13).g;
        grain = mix(grain, mix(vec3(1.0), broad / 0.11, 0.7) * broadShade, far * 0.85);`)
      // A cutting's bank is rock, but not black: the slope darkens less than in a crater's walls.
      .replace('landTexel.rgb * 0.62 + vec3(0.02), steep * 0.7)', 'landTexel.rgb * 0.72 + vec3(0.03), steep * 0.45)')
      .replace('#include <clipping_planes_fragment>', hole
        ? '#include <clipping_planes_fragment>\nif (vTerrPos.x > uHole.x && vTerrPos.x < uHole.z && vTerrPos.z > uHole.y && vTerrPos.z < uHole.w) discard;'
        : '#include <clipping_planes_fragment>');
    if (hole) shader.fragmentShader = shader.fragmentShader.replace('varying vec3 vTerrPos;', 'varying vec3 vTerrPos;\nuniform vec4 uHole;');
  };
  m.customProgramCacheKey = () => hole ? 'wilds-ground-mid' : 'wilds-ground';
  return m;
}

function geometryOf(r: WildsCellResult): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(r.positions, 3));
  g.setAttribute('normal', new BufferAttribute(r.normals, 3));
  g.setAttribute('uv', new BufferAttribute(r.uv, 2)); g.setAttribute('uv1', g.getAttribute('uv'));
  g.setAttribute('color', new BufferAttribute(r.colors, 3));
  g.setIndex(new BufferAttribute(r.indices, 1));
  g.computeBoundingSphere();
  return g;
}

/** The top of the bank over one square of water, or null where it can be waded (or an avenue bridge crosses it). */
function bankTop(x: number, z: number): number | null {
  const g = worldGround(x, z);
  if (g.water === null || g.water - g.y <= WADE_DEPTH) return null;
  // A canal's bank stands above the street, so its edge is a kerb; the avenue bridges cross clear of it.
  if (g.kind === 'canal') {
    if (onAvenueBridge(x, z, 10)) return null;
    // Along the quays the paving and its parapet stand over the first metres of water and hold the walker.
    const r = Math.hypot(x, z), av = nearestAvenue(x, z);
    const onQuay = CHROMARA_CITY.canals.some(c => r > c.r0 && r < c.r1 && (r - c.r0 < QUAY_WATER - 0.6 || c.r1 - r < QUAY_WATER - 0.6)) && av.across >= av.half + 7;
    return onQuay ? null : CITY_Y + 2.5;
  }
  return g.water + 5;
}

/** Runs of deep water across a near cell, merged along z, as solid banks over the water. */
export function deepRuns(x0: number, z0: number, size: number): Array<{ x: number; z0: number; z1: number; top: number }> {
  const runs: Array<{ x: number; z0: number; z1: number; top: number }> = [];
  const n = size / BANK;
  for (let a = 0; a < n; a++) {
    let start = -1, top = -Infinity;
    for (let b = 0; b <= n; b++) {
      const t = b < n ? bankTop(x0 + (a + 0.5) * BANK, z0 + (b + 0.5) * BANK) : null;
      if (t !== null && (start < 0 || Math.abs(t - top) < 0.5)) { if (start < 0) start = b; top = Math.max(top, t); continue; }
      if (start >= 0) runs.push({ x: x0 + (a + 0.5) * BANK, z0: z0 + start * BANK, z1: z0 + b * BANK, top });
      start = t !== null ? b : -1; top = t ?? -Infinity;
    }
  }
  return runs;
}

export class WildsTerrain {
  private near = new Map<string, Cell>();
  private mid = new Map<string, Cell>();
  private queue: Array<{ tier: 'near' | 'mid'; ix: number; iz: number; key: string }> = [];
  private worker: Worker | null = null;
  private busy: string | null = null;
  private readonly hole = new Vector4(1e9, 1e9, -1e9, -1e9);
  private readonly nearMat: MeshStandardMaterial;
  private readonly midMat: MeshStandardMaterial;
  private centre = { ix: NaN, iz: NaN, mx: NaN, mz: NaN };
  private disposed = false;

  constructor(private readonly scene: Scene, private readonly world: RAPIER.World, ground: MeshStandardMaterial,
    rock: MeshStandardMaterial, private readonly water: Material, private readonly low: boolean) {
    this.nearMat = vertexLand(ground, rock);
    this.midMat = vertexLand(ground, rock, this.hole);
    try { this.worker = new Worker(new URL('./wilds-worker.ts', import.meta.url), { type: 'module' }); } catch { this.worker = null; }
    if (this.worker) this.worker.onmessage = (e: MessageEvent<WildsCellResult>) => this.take(e.data);
  }

  /** Whether the walker's own cell has solid ground. */
  ready(x: number, z: number): boolean {
    return this.near.has(`${Math.floor(x / NEAR_SIZE)}:${Math.floor(z / NEAR_SIZE)}`);
  }

  /** Builds the walker's own cells at once, so the first frame stands on ground. */
  prime(x: number, z: number): void {
    this.update(x, z);
    for (const job of [...this.queue]) {
      if (job.tier !== 'near') continue;
      this.queue.splice(this.queue.indexOf(job), 1);
      this.place(cellResult(this.job(job.tier, job.ix, job.iz)), job.tier, job.key);
    }
  }

  private job(tier: 'near' | 'mid', ix: number, iz: number): WildsCellJob {
    return { kind: 'cell', ix, iz, size: tier === 'near' ? NEAR_SIZE : MID_SIZE, step: tier === 'near' ? NEAR_STEP : (this.low ? MID_STEP * 2 : MID_STEP) };
  }

  update(x: number, z: number): void {
    if (this.disposed) return;
    const ix = Math.floor(x / NEAR_SIZE), iz = Math.floor(z / NEAR_SIZE), mx = Math.floor(x / MID_SIZE), mz = Math.floor(z / MID_SIZE);
    if (ix !== this.centre.ix || iz !== this.centre.iz || mx !== this.centre.mx || mz !== this.centre.mz) {
      this.centre = { ix, iz, mx, mz };
      const wantNear = new Set<string>(), wantMid = new Set<string>();
      const jobs: typeof this.queue = [];
      for (let a = -NEAR_REACH; a <= NEAR_REACH; a++) for (let b = -NEAR_REACH; b <= NEAR_REACH; b++) {
        const key = `${ix + a}:${iz + b}`; wantNear.add(key);
        if (!this.near.has(key)) jobs.push({ tier: 'near', ix: ix + a, iz: iz + b, key });
      }
      for (let a = -MID_REACH; a <= MID_REACH; a++) for (let b = -MID_REACH; b <= MID_REACH; b++) {
        const key = `${mx + a}:${mz + b}`; wantMid.add(key);
        if (!this.mid.has(key)) jobs.push({ tier: 'mid', ix: mx + a, iz: mz + b, key });
      }
      for (const [key, cell] of this.near) if (!wantNear.has(key)) { this.drop(cell); this.near.delete(key); }
      for (const [key, cell] of this.mid) if (!wantMid.has(key)) { this.drop(cell); this.mid.delete(key); }
      const dist = (j: (typeof jobs)[number]): number => {
        const s = j.tier === 'near' ? NEAR_SIZE : MID_SIZE;
        return Math.hypot((j.ix + 0.5) * s - x, (j.iz + 0.5) * s - z) + (j.tier === 'near' ? 0 : 400);
      };
      this.queue = jobs.sort((p, q) => dist(p) - dist(q));
      // The coarse ground is cut away over the fine ring, so the two never fight.
      this.hole.set((ix - NEAR_REACH) * NEAR_SIZE + 2, (iz - NEAR_REACH) * NEAR_SIZE + 2, (ix + NEAR_REACH + 1) * NEAR_SIZE - 2, (iz + NEAR_REACH + 1) * NEAR_SIZE - 2);
    }
    this.pump();
  }

  private pump(): void {
    if (this.busy || !this.queue.length) return;
    const next = this.queue.shift()!;
    if (!this.worker) { this.place(cellResult(this.job(next.tier, next.ix, next.iz)), next.tier, next.key); return; }
    this.busy = `${next.tier}|${next.key}`;
    this.worker.postMessage(this.job(next.tier, next.ix, next.iz));
  }

  private take(r: WildsCellResult): void {
    const [tier, key] = (this.busy ?? '|').split('|') as ['near' | 'mid', string];
    this.busy = null;
    if (this.disposed) return;
    const wanted = tier === 'near'
      ? Math.abs(r.ix - this.centre.ix) <= NEAR_REACH && Math.abs(r.iz - this.centre.iz) <= NEAR_REACH
      : Math.abs(r.ix - this.centre.mx) <= MID_REACH && Math.abs(r.iz - this.centre.mz) <= MID_REACH;
    if (wanted && !(tier === 'near' ? this.near : this.mid).has(key)) this.place(r, tier, key);
    this.pump();
  }

  private place(r: WildsCellResult, tier: 'near' | 'mid', key: string): void {
    const size = tier === 'near' ? NEAR_SIZE : MID_SIZE, n = Math.round(size / r.step);
    const cx = (r.ix + 0.5) * size, cz = (r.iz + 0.5) * size;
    const mesh = new Mesh(geometryOf(r), tier === 'near' ? this.nearMat : this.midMat);
    mesh.position.set(cx, 0, cz); mesh.receiveShadow = true; mesh.name = `wilds:${tier}:${key}`;
    this.scene.add(mesh);
    let water: Mesh | null = null;
    if (r.water) {
      const g = new BufferGeometry();
      g.setAttribute('position', new BufferAttribute(r.water.positions, 3));
      const normals = new Float32Array(r.water.positions.length);
      for (let i = 1; i < normals.length; i += 3) normals[i] = 1;
      g.setAttribute('normal', new BufferAttribute(normals, 3));
      g.setIndex(new BufferAttribute(r.water.indices, 1)); g.computeBoundingSphere();
      water = new Mesh(g, this.water);
      water.position.set(cx, tier === 'near' ? 0 : -0.05, cz); water.receiveShadow = true;
      this.scene.add(water);
    }
    const colliders: RAPIER.Collider[] = [];
    if (tier === 'near') {
      colliders.push(this.world.createCollider(RAPIER.ColliderDesc.heightfield(n, n, r.heights, { x: size, y: 1, z: size }).setTranslation(cx, 0, cz)));
      for (const run of deepRuns(r.ix * size, r.iz * size, size)) {
        colliders.push(this.world.createCollider(RAPIER.ColliderDesc.cuboid(BANK / 2, 3, (run.z1 - run.z0) / 2)
          .setTranslation(run.x, run.top - 3, (run.z0 + run.z1) / 2)));
      }
    }
    (tier === 'near' ? this.near : this.mid).set(key, { key, mesh, water, colliders });
  }

  private drop(cell: Cell): void {
    cell.mesh.removeFromParent(); cell.mesh.geometry.dispose();
    if (cell.water) { cell.water.removeFromParent(); cell.water.geometry.dispose(); }
    for (const c of cell.colliders) this.world.removeCollider(c, false);
  }

  dispose(): void {
    this.disposed = true;
    this.worker?.terminate();
    for (const cell of [...this.near.values(), ...this.mid.values()]) this.drop(cell);
    this.near.clear(); this.mid.clear();
    this.nearMat.dispose(); this.midMat.dispose();
  }
}
