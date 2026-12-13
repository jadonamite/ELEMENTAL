import { BoxGeometry, BufferAttribute, BufferGeometry, Matrix4 } from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { WorldBuilder } from './builder.js';
import { LOOKS, worldUv, type Surface } from './materials.js';

/**
 * Rock masses for cliffs, crags and spires: a box subdivided into a lattice, narrowed toward its top, then pushed in
 * and out by noise so its faces break into buttresses, gullies and overhangs. Sandstone takes horizontal strata (a
 * ledge every few metres, the softer beds eaten back); limestone spires take vertical fluting. The surface is a rock
 * scan graded to the nation's stone, so a cliff reads as rock and never as a masonry wall.
 */

export interface CragSpec {
  x: number; z: number;
  /** Footprint and height, metres; the mass stands on y = `y` and is sunk a metre below it. */
  w: number; d: number; h: number;
  y?: number;
  yaw?: number;
  surface: Surface;
  seed: number;
  /** How much narrower the top is than the foot, 0 to 0.9. */
  taper?: number;
  /** Bed height for sandstone ledges, metres; 0 for none. */
  strata?: number;
  /** Vertical fluting, as on limestone spires: ribs round the mass. */
  flutes?: number;
  /** How far the noise pushes the faces, metres (default a sixth of the smaller footprint side). */
  rough?: number;
  /** Lean of the top toward +x in the mass's own frame, metres. */
  lean?: number;
  /** Raise a collider (inset from the drawn rock) so bodies stop at it. */
  solid?: boolean;
}

function hash(x: number, y: number, z: number, seed: number): number {
  let h = (x * 374761393 + y * 668265263 + z * 2147483647 + seed * 144665) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

function noise3(x: number, y: number, z: number, seed: number): number {
  const xi = Math.floor(x), yi = Math.floor(y), zi = Math.floor(z);
  const xf = x - xi, yf = y - yi, zf = z - zi;
  const s = (t: number): number => t * t * (3 - 2 * t);
  const u = s(xf), v = s(yf), w = s(zf);
  const l = (a: number, b: number, t: number): number => a + (b - a) * t;
  const c = (dx: number, dy: number, dz: number): number => hash(xi + dx, yi + dy, zi + dz, seed);
  return l(l(l(c(0, 0, 0), c(1, 0, 0), u), l(c(0, 1, 0), c(1, 1, 0), u), v),
    l(l(c(0, 0, 1), c(1, 0, 1), u), l(c(0, 1, 1), c(1, 1, 1), u), v), w) * 2 - 1;
}

const fbm = (x: number, y: number, z: number, seed: number): number =>
  noise3(x, y, z, seed) * 0.6 + noise3(x * 2.1, y * 2.1, z * 2.1, seed + 1) * 0.28 + noise3(x * 4.3, y * 4.3, z * 4.3, seed + 2) * 0.12;

/** Raises one rock mass into the builder, in world metres (the builder's frame is reset to the root). */
export function crag(b: WorldBuilder, c: CragSpec): void {
  const y0 = c.y ?? 0, sink = 1;
  const H = c.h + sink;
  const seg = (len: number): number => Math.max(2, Math.min(28, Math.round(len / 1.6)));
  let g: BufferGeometry = new BoxGeometry(c.w, H, c.d, seg(c.w), seg(H), seg(c.d));
  g.deleteAttribute('normal');
  g.deleteAttribute('uv');
  g = mergeVertices(g);
  const pos = g.getAttribute('position');
  const taper = c.taper ?? 0.3, rough = c.rough ?? Math.min(c.w, c.d) / 6, strata = c.strata ?? 0, lean = c.lean ?? 0;
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const t = (py + H / 2) / H;
    // Outward direction across the footprint (the top keeps its own up).
    const nx = px / (c.w / 2), nz = pz / (c.d / 2);
    const top = t > 0.999;
    let k = 1 - taper * t * t;
    const n = fbm(px * 0.11, py * 0.07, pz * 0.11, c.seed);
    let push = n * rough;
    if (strata > 0) {
      // A soft bed at the bottom of every band is eaten back; the hard cap above it overhangs a little.
      const band = (py + c.seed * 1.7) / strata;
      const f = band - Math.floor(band);
      push += (f < 0.22 ? -0.55 : f > 0.9 ? 0.18 : 0) * rough;
    }
    if (c.flutes) {
      const ang = Math.atan2(pz / c.d, px / c.w);
      push += Math.cos(ang * c.flutes + n * 2) * rough * 0.45;
    }
    k = Math.max(0.08, k + (push / Math.max(1, Math.min(c.w, c.d) / 2)) * (top ? 0.4 : 1));
    const x = px * k + lean * t * t, z = pz * k;
    let y = py + y0 + H / 2 - sink;
    if (top) y += (fbm(px * 0.18, 9.1, pz * 0.18, c.seed + 5) * 0.5 + 0.1) * Math.min(c.h * 0.25, rough * 3) * (1 - Math.abs(nx) * Math.abs(nz));
    pos.setXYZ(i, x, y - (y0 + H / 2 - sink), z);
  }
  g.computeVertexNormals();
  // Shading by height: beds alternating a little lighter and darker, dark streaks of weathering down the faces, and
  // the foot darkened where dust and shade gather.
  const shade = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i++) {
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    const t = (py + H / 2) / H;
    let k = 1;
    if (strata > 0) k *= 1 + 0.13 * Math.sin(((py + c.seed) / strata) * Math.PI * 2 + fbm(px * 0.05, 0, pz * 0.05, c.seed + 9) * 2);
    k *= 1 - 0.22 * Math.max(0, fbm(px * 0.35, py * 0.02, pz * 0.35, c.seed + 11));
    k *= 0.62 + 0.38 * Math.min(1, t * H / 4);
    const warm = 1 + 0.06 * fbm(px * 0.04, py * 0.04, pz * 0.04, c.seed + 13);
    shade[i * 3] = k * warm; shade[i * 3 + 1] = k; shade[i * 3 + 2] = k / warm;
  }
  g.setAttribute('color', new BufferAttribute(shade, 3));
  // The scan laid on at the rock's own scale, turned and shifted per crag so neighbouring masses never line up.
  g = worldUv(g.toNonIndexed(), LOOKS[c.surface].tile);
  const uv = g.getAttribute('uv');
  const turn = c.seed * 2.39996, cu = Math.cos(turn), su = Math.sin(turn), du = (c.seed * 0.618) % 1, dv = (c.seed * 0.414) % 1;
  for (let i = 0; i < uv.count; i++) {
    const u = uv.getX(i), v = uv.getY(i);
    uv.setXY(i, u * cu - v * su + du, u * su + v * cu + dv);
  }
  const m = new Matrix4().makeRotationY(c.yaw ?? 0).setPosition(c.x, y0 + H / 2 - sink, c.z);
  b.at(0, 0, 0);
  b.add(c.surface, g, m, { u: 1, v: 1 });
  if (c.solid !== false) {
    // The collider stands inside the drawn faces, so nothing floats in front of the rock.
    const kk = 1 - (taper * 0.5);
    b.at(c.x, c.z, c.yaw ?? 0);
    b.solid(lean * 0.3, y0 + c.h / 2, 0, c.w * kk * 0.9, c.h, c.d * kk * 0.9);
    b.at(0, 0, 0);
  }
}

/** A run of crags along a line from (ax, az) to (cx, cz), each a little different, overlapping into one face. */
export function cragRow(b: WorldBuilder, from: [number, number], to: [number, number], spec: Omit<CragSpec, 'x' | 'z' | 'w' | 'seed' | 'h'> & {
  w: [number, number]; h: (t: number, k: number) => number; seed: number; skip?: (x: number, z: number) => boolean;
}, rand: () => number): void {
  const [ax, az] = from, [cx, cz] = to;
  const len = Math.hypot(cx - ax, cz - az), yaw = Math.atan2(cz - az, cx - ax);
  let s = 0, k = 0;
  while (s < len) {
    const w = spec.w[0] + rand() * (spec.w[1] - spec.w[0]);
    const t = (s + w / 2) / len;
    const x = ax + (cx - ax) * t, z = az + (cz - az) * t;
    if (!spec.skip?.(x, z)) {
      crag(b, { ...spec, x, z, w: w * 1.25, h: spec.h(t, k), yaw: -yaw + (rand() - 0.5) * 0.3, seed: spec.seed + k * 13,
        lean: (rand() - 0.5) * (spec.lean ?? 0) });
    }
    s += w * 0.85;
    k++;
  }
}
