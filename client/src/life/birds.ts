import {
  BufferAttribute, BufferGeometry, Color, DoubleSide, Euler, InstancedMesh, Matrix4, MeshStandardMaterial, Quaternion, Vector3,
  type Scene,
} from 'three';
import { worldGround, type WalkScene } from '../../../shared/src/world/atlas/ground.js';
import { sceneToWorld } from '../travel/walk.js';

/**
 * Birds over the world, so its sky isn't empty: gulls wheeling over the sea, the straits, the moat and the delta's
 * water, pigeons over Chromara's roofs, crows over the country and IGNIS's ash, and kites hanging alone on AURA's
 * winds. Each square of CELL metres round the walker may hold one flock, worked out from the square alone, so a flock
 * is always where it was. They circle high over the ground and keep off at night.
 */

export type BirdKind = 'gull' | 'pigeon' | 'crow' | 'kite';

export interface Flock {
  kind: BirdKind;
  /** The middle of its circling, in the scene's own metres. */
  x: number;
  z: number;
  /** The ground (or water) under its middle, in the scene's own metres. */
  base: number;
  /** Over that ground. */
  height: number;
  radius: number;
  count: number;
  /** Metres a second round the circle; negative turns the other way. */
  speed: number;
  seed: number;
}

/** The square each flock belongs to. */
export const CELL = 240;
/** The birds drawn at most. */
export const MAX_BIRDS = 72;
/** Past this the night has them roosting. */
const ROOST = 0.62;

const COLOUR: Record<BirdKind, number> = { gull: 0xe9e7e1, pigeon: 0x8b909a, crow: 0x1f1c1b, kite: 0x6d4b33 };
/** One wing's span, metres. */
const SPAN: Record<BirdKind, number> = { gull: 0.75, pigeon: 0.36, crow: 0.5, kite: 0.95 };

function hash(a: number, b: number, salt: number): number {
  let h = Math.imul(a | 0, 0x27d4eb2d) ^ Math.imul(b | 0, 0x165667b1) ^ Math.imul(salt, 0x9e3779b1);
  h = Math.imul(h ^ (h >>> 15), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** What flies over a world point: gulls over water, pigeons in the capital, kites on AURA's heights, crows elsewhere. */
export function birdKindAt(wx: number, wz: number, pick: number): BirdKind {
  const g = worldGround(wx, wz);
  if (g.kind === 'sea' || g.kind === 'moat' || g.kind === 'canal' || (g.water !== null && g.water > g.y - 0.05)) return 'gull';
  if (g.nation === 'CHROMARA') return 'pigeon';
  if (g.nation === 'AURA' && pick < 0.6) return 'kite';
  return 'crow';
}

/** The flock of a square of the scene, or none; the same every time it is asked. */
export function flockAt(scene: WalkScene, ix: number, iz: number): Flock | null {
  const r = (k: number): number => hash(ix, iz, 911 + k);
  if (r(0) > 0.55) return null;
  const x = (ix + 0.2 + r(1) * 0.6) * CELL, z = (iz + 0.2 + r(2) * 0.6) * CELL;
  const w = sceneToWorld(scene, x, 0, z);
  const kind = birdKindAt(w.x, w.z, r(3));
  const g = worldGround(w.x, w.z);
  const base = Math.max(g.y, g.water ?? -Infinity) - w.y;
  const count = kind === 'kite' ? 1 + Math.floor(r(4) * 2) : kind === 'pigeon' ? 6 + Math.floor(r(4) * 7) : 3 + Math.floor(r(4) * 6);
  const radius = kind === 'kite' ? 40 + r(5) * 35 : kind === 'pigeon' ? 14 + r(5) * 14 : 18 + r(5) * 26;
  const height = kind === 'kite' ? 45 + r(6) * 35 : kind === 'pigeon' ? 18 + r(6) * 14 : 24 + r(6) * 30;
  const speed = (kind === 'kite' ? 6 : kind === 'pigeon' ? 9 : 8 + r(7) * 3) * (r(8) < 0.5 ? -1 : 1);
  return { kind, x, z, base, height, radius, count, speed, seed: Math.floor(r(9) * 1e6) };
}

/** Where one bird of a flock is at time t (seconds): its spot, heading, bank and wing beat. */
export function birdPose(f: Flock, n: number, t: number): { x: number; y: number; z: number; yaw: number; bank: number; flap: number } {
  const own = hash(f.seed, n, 7), own2 = hash(f.seed, n, 8);
  const ring = f.radius * (0.7 + own * 0.6);
  const w = f.speed / ring;
  const a = own2 * Math.PI * 2 + w * t;
  const wob = Math.sin(t * 0.37 + own * 9) * 3;
  const x = f.x + Math.cos(a) * ring, z = f.z + Math.sin(a) * ring;
  const y = f.base + f.height + wob + own2 * 6;
  // Moving along the circle: d/dt (cos a, sin a) = w·(−sin a, cos a).
  const vx = -Math.sin(a) * w, vz = Math.cos(a) * w;
  const yaw = Math.atan2(vx, vz);
  const bank = (f.speed > 0 ? -1 : 1) * (f.kind === 'kite' ? 0.25 : 0.4);
  // Beats in bursts between glides; a kite barely moves its wings.
  const gliding = f.kind === 'kite' || Math.sin(t * 0.45 + own * 11) < -0.25;
  const flap = gliding ? 0.12 + Math.sin(t * 1.3 + own * 5) * 0.04 : Math.sin(t * (f.kind === 'pigeon' ? 16 : 10) + own * 6.28) * 0.75;
  return { x, y, z, yaw, bank, flap };
}

function wingGeometry(): BufferGeometry {
  // One wing out along +x from the bird's middle: broad at the root, swept back to the tip; with a sliver of body.
  const p = [0, 0, 0.16, 0, 0, -0.12, 1, 0, -0.2, 0, 0, 0.16, 1, 0, -0.2, 0.55, 0, 0.06, 0, 0.02, 0.34, 0, -0.03, -0.3, 0.07, 0, 0];
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(p), 3));
  g.computeVertexNormals();
  return g;
}

export interface SkyBirds {
  update(dt: number, at: { x: number; y: number; z: number }, night: number): void;
  shown(): number;
  dispose(): void;
}

export function createSkyBirds(scene: Scene, walk: WalkScene): SkyBirds {
  const geometry = wingGeometry();
  const material = new MeshStandardMaterial({ side: DoubleSide, roughness: 0.95, metalness: 0 });
  const wings = [new InstancedMesh(geometry, material, MAX_BIRDS), new InstancedMesh(geometry, material, MAX_BIRDS)];
  for (const m of wings) { m.name = 'birds'; m.frustumCulled = false; m.count = 0; scene.add(m); }
  const flocks = new Map<string, Flock | null>();
  let t = 0, shownCount = 0, cellX = NaN, cellZ = NaN, active: Flock[] = [];
  const m = new Matrix4(), q = new Quaternion(), e = new Euler(0, 0, 0, 'YZX'), pos = new Vector3(), scale = new Vector3(), colour = new Color();
  return {
    update(dt, at, night) {
      t += dt;
      const ix = Math.floor(at.x / CELL), iz = Math.floor(at.z / CELL);
      if (ix !== cellX || iz !== cellZ) {
        cellX = ix; cellZ = iz; active = [];
        for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
          const key = `${ix + a}:${iz + b}`;
          if (!flocks.has(key)) flocks.set(key, flockAt(walk, ix + a, iz + b));
          const f = flocks.get(key);
          if (f) active.push(f);
        }
        if (flocks.size > 400) flocks.clear();
      }
      let n = 0;
      if (night < ROOST) {
        for (const f of active) for (let k = 0; k < f.count && n < MAX_BIRDS; k++, n++) {
          const p = birdPose(f, k, t);
          colour.setHex(COLOUR[f.kind]);
          const s = SPAN[f.kind];
          for (const side of [0, 1] as const) {
            e.set(0, p.yaw, p.bank + (side === 0 ? p.flap : -p.flap));
            q.setFromEuler(e);
            m.compose(pos.set(p.x, Math.max(p.y, at.y + 14), p.z), q, scale.set(side === 0 ? s : -s, s, s));
            wings[side]!.setMatrixAt(n, m);
            wings[side]!.setColorAt(n, colour);
          }
        }
      }
      shownCount = n;
      for (const w of wings) {
        w.count = n;
        w.instanceMatrix.needsUpdate = true;
        if (w.instanceColor) w.instanceColor.needsUpdate = true;
      }
    },
    shown: () => shownCount,
    dispose() {
      for (const w of wings) { scene.remove(w); w.dispose(); }
      geometry.dispose();
      material.dispose();
    },
  };
}
