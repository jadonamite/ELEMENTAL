import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { groundColour, mapSample } from '../../../shared/src/world/atlas/paint.js';
import { tileGeometry } from './terrain-grid.js';

/**
 * The open world's ground, worked out away from the frame: one cell of streamed ground (heights for the mesh and the
 * physics, the ground's colours, the still water standing on it), or the whole world once at a coarse step for the far
 * view. Everything comes from shared/src/world/atlas, so the ground, the map and the zones agree.
 */

export interface WildsCellJob { kind: 'cell'; ix: number; iz: number; size: number; step: number }
export interface WildsFarJob { kind: 'far'; x0: number; z0: number; step: number; n: number }
export interface WildsCellResult {
  kind: 'cell'; ix: number; iz: number; step: number;
  heights: Float32Array; positions: Float32Array; normals: Float32Array; uv: Float32Array; colors: Float32Array;
  indices: Uint32Array; water: { positions: Float32Array; indices: Uint32Array } | null; cpuMs: number;
}
export interface WildsFarResult { kind: 'far'; positions: Float32Array; normals: Float32Array; colors: Float32Array; indices: Uint32Array; cpuMs: number }

const linear = (c: number): number => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };

/** Heights and water at every grid point of a square, `n` steps a side, from (x0, z0). */
function sampleGrid(x0: number, z0: number, step: number, n: number): { heights: Float32Array; water: Float32Array } {
  const heights = new Float32Array((n + 1) ** 2), water = new Float32Array((n + 1) ** 2);
  for (let ix = 0; ix <= n; ix++) for (let iz = 0; iz <= n; iz++) {
    const g = worldGround(x0 + ix * step, z0 + iz * step), i = ix * (n + 1) + iz;
    heights[i] = g.y; water[i] = g.water ?? -Infinity;
  }
  return { heights, water };
}

export function cellResult(job: WildsCellJob): WildsCellResult {
  const start = performance.now();
  const { ix, iz, size, step } = job, n = Math.round(size / step);
  const x0 = ix * size, z0 = iz * size, cx = x0 + size / 2, cz = z0 + size / 2;
  const { heights, water } = sampleGrid(x0, z0, step, n);
  const height = (x: number, z: number): number => worldGround(x, z).y;
  const g = tileGeometry({ width: size, depth: size, cx, cz, nx: n, nz: n, heights }, Math.max(4, step), height);
  const positions = g.getAttribute('position').array as Float32Array;
  const count = positions.length / 3, colors = new Float32Array(count * 3);
  const row = n + 1;
  for (let v = 0; v < count; v++) {
    const x = positions[v * 3]! + cx, z = positions[v * 3 + 2]! + cz;
    // The slope, which IGNIS's land types read, from the grid.
    const gx = Math.min(n, Math.max(0, Math.round((x - x0) / step))), gz = Math.min(n, Math.max(0, Math.round((z - z0) / step)));
    const h = (a: number, b: number): number => heights[Math.min(n, Math.max(0, a)) * row + Math.min(n, Math.max(0, b))]!;
    const slope = Math.hypot(h(gx + 1, gz) - h(gx - 1, gz), h(gx, gz + 1) - h(gx, gz - 1)) / (4 * step);
    const c = groundColour(x, z, slope);
    colors[v * 3] = linear(c[0]); colors[v * 3 + 1] = linear(c[1]); colors[v * 3 + 2] = linear(c[2]);
  }
  // Still water above the sea's level: canals, meres, rivers, lakes. The sea itself is one sheet over the world.
  const wp: number[] = [], wi: number[] = [];
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const ws = [water[a * row + b]!, water[(a + 1) * row + b]!, water[a * row + b + 1]!, water[(a + 1) * row + b + 1]!];
    const level = Math.max(...ws);
    if (!(level > 0.5)) continue;
    const base = wp.length / 3, xa = a * step - size / 2, za = b * step - size / 2;
    wp.push(xa, level, za, xa + step, level, za, xa, level, za + step, xa + step, level, za + step);
    wi.push(base, base + 2, base + 1, base + 1, base + 2, base + 3);
  }
  const result: WildsCellResult = {
    kind: 'cell', ix, iz, step, heights, positions, normals: g.getAttribute('normal').array as Float32Array,
    uv: g.getAttribute('uv').array as Float32Array, colors, indices: Uint32Array.from(g.index!.array as ArrayLike<number>),
    water: wi.length ? { positions: new Float32Array(wp), indices: new Uint32Array(wi) } : null, cpuMs: performance.now() - start,
  };
  g.dispose();
  return result;
}

export function farResult(job: WildsFarJob): WildsFarResult {
  const start = performance.now();
  const { x0, z0, step, n } = job, row = n + 1;
  const positions = new Float32Array(row * row * 3), colors = new Float32Array(row * row * 3), normals = new Float32Array(row * row * 3);
  const heights = new Float32Array(row * row);
  for (let ix = 0; ix <= n; ix++) for (let iz = 0; iz <= n; iz++) {
    const x = x0 + ix * step, z = z0 + iz * step, i = ix * row + iz;
    const s = mapSample(x, z);
    // The far ground stands where the near ground does; water is drawn at its own level by the sea sheet.
    const y = s.water === 2 ? Math.min(-2, worldGround(x, z).y) : worldGround(x, z).y;
    heights[i] = y;
    positions.set([x, y, z], i * 3);
    colors.set([linear(s.rgb[0]), linear(s.rgb[1]), linear(s.rgb[2])], i * 3);
  }
  for (let ix = 0; ix <= n; ix++) for (let iz = 0; iz <= n; iz++) {
    const h = (a: number, b: number): number => heights[Math.min(n, Math.max(0, a)) * row + Math.min(n, Math.max(0, b))]!;
    const dx = (h(ix + 1, iz) - h(ix - 1, iz)) / (2 * step), dz = (h(ix, iz + 1) - h(ix, iz - 1)) / (2 * step), l = Math.hypot(dx, 1, dz);
    normals.set([-dx / l, 1 / l, -dz / l], (ix * row + iz) * 3);
  }
  const indices = new Uint32Array(n * n * 6);
  let k = 0;
  for (let a = 0; a < n; a++) for (let b = 0; b < n; b++) {
    const i = a * row + b;
    indices[k++] = i; indices[k++] = i + 1; indices[k++] = i + row; indices[k++] = i + 1; indices[k++] = i + row + 1; indices[k++] = i + row;
  }
  return { kind: 'far', positions, normals, colors, indices, cpuMs: performance.now() - start };
}
