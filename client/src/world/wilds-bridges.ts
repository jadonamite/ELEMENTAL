import RAPIER from '@dimforge/rapier3d-compat';
import { BufferAttribute, BufferGeometry, Group, Mesh, type Material } from 'three';
import { baseWorldGround, CITY_Y, gradedRoads, type RoadSample } from '../../../shared/src/world/atlas/ground.js';
import { avenueHalf } from '../../../shared/src/world/atlas/city-plan.js';
import { CHROMARA_CITY } from '../../../shared/src/world/atlas/world.js';

/**
 * The world's bridges: the march roads and far ways where they cross water and hollows, on the graded line, and the
 * city's avenues over its three ring canals. Stone decks with parapets on piers, drawn whole and made solid round the
 * walker. A scene in its own frame (Sindr's) passes its origin, and gets the same bridges where they reach it.
 */

export interface BridgeSpan { id: string; width: number; samples: readonly RoadSample[]; city: boolean }

/** The four gates in the city's outer wall, where the grand avenues meet the march roads: east, south, west, north. */
export const CITY_GATES: readonly number[] = [0, Math.PI / 2, Math.PI, -Math.PI / 2];

const DECK = 1.2, PARAPET_H = 1.1, PARAPET_T = 0.5, PIER_EVERY = 48, PIER = 3.2, LEDGE = 0.3, LEDGE_H = 0.35;

/** Every span of bridge in the world: runs of bridged samples on the open roads, and the avenue bridges over the canals. */
export function bridgeSpans(): BridgeSpan[] {
  const spans: BridgeSpan[] = [];
  for (const g of gradedRoads()) {
    let run: RoadSample[] = [];
    const flush = (): void => {
      if (run.length >= 2) spans.push({ id: `${g.road.id}:${spans.length}`, width: g.width + 1, samples: run, city: false });
      run = [];
    };
    for (let i = 0; i < g.samples.length; i++) {
      const s = g.samples[i]!;
      if (s.bridge) {
        // The deck reaches onto the bank a sample each way, so it meets the graded road.
        if (!run.length && i > 0) run.push(g.samples[i - 1]!);
        run.push(s);
      } else if (run.length) { run.push(s); flush(); }
    }
    flush();
  }
  // Over the moat from each of the four gates to the march road's first stone.
  for (const angle of CITY_GATES) {
    const ux = Math.cos(angle), uz = Math.sin(angle), r0 = CHROMARA_CITY.radius - 16, r1 = CHROMARA_CITY.moat + 8;
    const samples: RoadSample[] = [];
    for (let k = 0; k <= 24; k++) { const r = r0 + ((r1 - r0) * k) / 24; samples.push({ x: ux * r, z: uz * r, s: r - r0, y: CITY_Y + 0.35, bridge: true }); }
    spans.push({ id: `moat:${angle.toFixed(2)}`, width: 20, samples, city: true });
  }
  CHROMARA_CITY.avenues.forEach((angle, a) => {
    const ux = Math.cos(angle), uz = Math.sin(angle);
    for (const c of CHROMARA_CITY.canals) {
      const samples: RoadSample[] = [];
      for (let r = c.r0 - 14, k = 0; r <= c.r1 + 14 + 1e-6; r += (c.r1 - c.r0 + 28) / 12, k++) {
        samples.push({ x: ux * r, z: uz * r, s: r - (c.r0 - 14), y: CITY_Y + 0.35, bridge: true });
      }
      spans.push({ id: `avenue:${a}:${c.r0}`, width: avenueHalf(a) * 2 - 6, samples, city: true });
    }
  });
  return spans;
}

/** True where a point lies on the deck of an avenue's canal bridge, so the canal banks leave it be. */
export function onAvenueBridge(x: number, z: number, margin = 2): boolean {
  const r = Math.hypot(x, z);
  if (!CHROMARA_CITY.canals.some(c => r > c.r0 - 20 && r < c.r1 + 20)) return false;
  return CHROMARA_CITY.avenues.some((angle, a) => {
    const along = x * Math.cos(angle) + z * Math.sin(angle), across = -x * Math.sin(angle) + z * Math.cos(angle);
    return along > 0 && Math.abs(across) < avenueHalf(a) + margin;
  });
}

export class Geo {
  pos: number[] = []; nor: number[] = []; uv: number[] = []; idx: number[] = [];
  constructor(private readonly tile: number) {}
  /** A flat quad a-b-c-d (counter-clockwise seen from its front), with its normal and world-scaled UVs (u along, v across). */
  quad(p: number[][], n: number[], u0: number, u1: number, v0: number, v1: number): void {
    const base = this.pos.length / 3, t = this.tile;
    for (const q of p) this.pos.push(q[0]!, q[1]!, q[2]!);
    for (let i = 0; i < 4; i++) this.nor.push(n[0]!, n[1]!, n[2]!);
    this.uv.push(u0 / t, v0 / t, u1 / t, v0 / t, u1 / t, v1 / t, u0 / t, v1 / t);
    // Wound so the triangles face along the given normal, whichever way the corners were listed.
    const [a, b, c] = [p[0]!, p[1]!, p[2]!];
    const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!], e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
    const cross = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
    if (cross[0]! * n[0]! + cross[1]! * n[1]! + cross[2]! * n[2]! >= 0) this.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    else this.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
  }
  box(x: number, y: number, z: number, sx: number, sy: number, sz: number): void {
    const hx = sx / 2, hy = sy / 2, hz = sz / 2;
    const P = (a: number, b: number, c: number): number[] => [x + a * hx, y + b * hy, z + c * hz];
    this.quad([P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], [0, 1, 0], 0, sx, 0, sz);
    this.quad([P(-1, -1, 1), P(1, -1, 1), P(1, 1, 1), P(-1, 1, 1)].reverse(), [0, 0, 1], 0, sx, 0, sy);
    this.quad([P(1, -1, -1), P(-1, -1, -1), P(-1, 1, -1), P(1, 1, -1)].reverse(), [0, 0, -1], 0, sx, 0, sy);
    this.quad([P(1, -1, 1), P(1, -1, -1), P(1, 1, -1), P(1, 1, 1)].reverse(), [1, 0, 0], 0, sz, 0, sy);
    this.quad([P(-1, -1, -1), P(-1, -1, 1), P(-1, 1, 1), P(-1, 1, -1)].reverse(), [-1, 0, 0], 0, sz, 0, sy);
  }
  /**
   * A box turned to a heading: `along` (unit x, z) is its local z, across its local x. Half sizes hx across, hy, hz
   * along. The bottom is left open, since it stands in water or ground.
   */
  turnedBox(x: number, y: number, z: number, along: number[], hx: number, hy: number, hz: number): void {
    const [fx, fz] = [along[0]!, along[1]!], [rx, rz] = [fz, -fx];
    const P = (a: number, b: number, c: number): number[] => [x + rx * a * hx + fx * c * hz, y + b * hy, z + rz * a * hx + fz * c * hz];
    this.quad([P(-1, 1, -1), P(1, 1, -1), P(1, 1, 1), P(-1, 1, 1)], [0, 1, 0], 0, hx * 2, 0, hz * 2);
    for (const [c, n] of [[1, [fx, 0, fz]], [-1, [-fx, 0, -fz]]] as const) {
      this.quad([P(-1, -1, c), P(1, -1, c), P(1, 1, c), P(-1, 1, c)], [...n], 0, hx * 2, 0, hy * 2);
    }
    for (const [a, n] of [[1, [rx, 0, rz]], [-1, [-rx, 0, -rz]]] as const) {
      this.quad([P(a, -1, -1), P(a, -1, 1), P(a, 1, 1), P(a, 1, -1)], [...n], 0, hz * 2, 0, hy * 2);
    }
  }
  /** A pointed cutwater on the `side` face of a turned pier: a wedge of the pier's thickness, `reach` out, top sloped. */
  cutwater(x: number, z: number, y0: number, y1: number, along: number[], hx: number, hz: number, side: number, reach: number): void {
    const [fx, fz] = [along[0]!, along[1]!], [rx, rz] = [fz * side, -fx * side];
    const at = (a: number, c: number, y: number): number[] => [x + rx * a + fx * c, y, z + rz * a + fz * c];
    const tipTop = y1 - reach * 0.6;
    for (const c of [-1, 1]) {
      const n = [rx * hz + fx * c * reach, 0, rz * hz + fz * c * reach], l = Math.hypot(n[0]!, n[2]!) || 1;
      this.quad([at(hx, c * hz, y0), at(hx + reach, 0, y0), at(hx + reach, 0, tipTop), at(hx, c * hz, y1)], [n[0]! / l, 0, n[2]! / l], 0, reach, 0, y1 - y0);
    }
    // The sloped cap of the wedge, shedding water.
    this.quad([at(hx, -hz, y1), at(hx, hz, y1), at(hx + reach, 0, tipTop), at(hx + reach, 0, tipTop)], [rx * 0.5, 0.86, rz * 0.5], 0, hz * 2, 0, reach);
  }
  geometry(): BufferGeometry {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(this.pos), 3));
    g.setAttribute('normal', new BufferAttribute(new Float32Array(this.nor), 3));
    g.setAttribute('uv', new BufferAttribute(new Float32Array(this.uv), 2)); g.setAttribute('uv1', g.getAttribute('uv'));
    g.setIndex(this.pos.length / 3 > 65535 ? new BufferAttribute(new Uint32Array(this.idx), 1) : new BufferAttribute(new Uint16Array(this.idx), 1));
    g.computeBoundingSphere();
    return g;
  }
}

export interface BridgeSolid { x: number; y: number; z: number; hx: number; hy: number; hz: number; q: { x: number; y: number; z: number; w: number } }

/** A segment's solid pieces: the deck and both parapets, turned to its heading and slope. */
function segmentSolids(a: RoadSample, b: RoadSample, width: number): BridgeSolid[] {
  const dx = b.x - a.x, dz = b.z - a.z, dy = b.y - a.y, flat = Math.hypot(dx, dz), len = Math.hypot(flat, dy);
  const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, flat);
  // Yaw about y, then pitch about the local x axis.
  const cy = Math.cos(yaw / 2), sy = Math.sin(yaw / 2), cp = Math.cos(pitch / 2), sp = Math.sin(pitch / 2);
  const q = { x: cy * sp, y: sy * cp, z: -sy * sp, w: cy * cp };
  const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2, my = (a.y + b.y) / 2;
  const rx = Math.cos(yaw), rz = -Math.sin(yaw);
  const out: BridgeSolid[] = [{ x: mx, y: my - DECK / 2, z: mz, hx: width / 2, hy: DECK / 2, hz: len / 2 + 0.3, q }];
  for (const side of [-1, 1]) {
    const off = side * (width / 2 + PARAPET_T / 2);
    out.push({ x: mx + rx * off, y: my + PARAPET_H / 2, z: mz + rz * off, hx: PARAPET_T / 2, hy: PARAPET_H / 2, hz: len / 2 + 0.3, q });
  }
  return out;
}

export interface Bridges {
  group: Group;
  /** Makes the bridges near a point solid (in the scene's own frame). */
  update(x: number, z: number): void;
  dispose(): void;
}

/**
 * Draws and makes solid every bridge, in a scene whose origin stands at `frame` in world metres. `keep` limits the
 * spans to those with a sample it keeps (world metres): Sindr's scene takes only the ones off its own coast.
 */
export function createBridges(world: RAPIER.World, deck: Material, stone: Material, frame = { x: 0, y: 0, z: 0 },
  keep?: (x: number, z: number) => boolean, tiles = { deck: 7, stone: 3.2 }): Bridges {
  const spans = bridgeSpans().filter(s => !keep || s.samples.some(p => keep(p.x, p.z)));
  const top = new Geo(tiles.deck), sides = new Geo(tiles.stone);
  const solids: BridgeSolid[] = [];
  const local = (p: RoadSample): RoadSample => ({ ...p, x: p.x - frame.x, y: p.y - frame.y, z: p.z - frame.z });
  for (const span of spans) {
    const pts = span.samples.map(local), w = span.width;
    // Each sample's sideways direction, from the line either side of it.
    const right = pts.map((p, i) => {
      const a = pts[Math.max(0, i - 1)]!, b = pts[Math.min(pts.length - 1, i + 1)]!;
      const l = Math.hypot(b.x - a.x, b.z - a.z) || 1;
      return [(b.z - a.z) / l, -(b.x - a.x) / l];
    });
    let lastPier = -Infinity;
    const piers: Array<{ s: number; bed: number }> = [];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1]!, b = pts[i]!, ra = right[i - 1]!, rb = right[i]!;
      const edge = (p: RoadSample, r: number[], off: number, dy = 0): number[] => [p.x + r[0]! * off, p.y + dy, p.z + r[1]! * off];
      const h = w / 2;
      // The deck, its two faces, and the parapets along both edges.
      top.quad([edge(a, ra, -h), edge(a, ra, h), edge(b, rb, h), edge(b, rb, -h)], [0, 1, 0], a.s, b.s, -h, h);
      for (const side of [-1, 1]) {
        const o = side * h, n = [ra[0]! * side, 0, ra[1]! * side];
        const face = [edge(a, ra, o, -DECK), edge(b, rb, o, -DECK), edge(b, rb, o), edge(a, ra, o)];
        sides.quad(side > 0 ? face : face.slice().reverse(), n, a.s, b.s, 0, DECK);
        const po = o + side * PARAPET_T, pin = o;
        const outer = [edge(a, ra, po, -DECK), edge(b, rb, po, -DECK), edge(b, rb, po, PARAPET_H), edge(a, ra, po, PARAPET_H)];
        sides.quad(side > 0 ? outer : outer.slice().reverse(), n, a.s, b.s, 0, PARAPET_H + DECK);
        const inner = [edge(a, ra, pin, 0), edge(b, rb, pin, 0), edge(b, rb, pin, PARAPET_H), edge(a, ra, pin, PARAPET_H)];
        sides.quad(side > 0 ? inner.slice().reverse() : inner, [-n[0]!, 0, -n[2]!], a.s, b.s, 0, PARAPET_H);
        const cap = [edge(a, ra, pin, PARAPET_H), edge(b, rb, pin, PARAPET_H), edge(b, rb, po, PARAPET_H), edge(a, ra, po, PARAPET_H)];
        sides.quad(side > 0 ? cap.slice().reverse() : cap, [0, 1, 0], a.s, b.s, 0, PARAPET_T);
      }
      // The underside.
      top.quad([edge(a, ra, h, -DECK), edge(a, ra, -h, -DECK), edge(b, rb, -h, -DECK), edge(b, rb, h, -DECK)], [0, -1, 0], a.s, b.s, -h, h);
      // A string course: a ledge standing out under each parapet, the line that reads a deck as built stone.
      for (const side of [-1, 1]) {
        const o = side * (h + PARAPET_T), out = o + side * LEDGE;
        const lo = [edge(a, ra, out, -LEDGE_H), edge(b, rb, out, -LEDGE_H), edge(b, rb, out, 0), edge(a, ra, out, 0)];
        sides.quad(side > 0 ? lo : lo.slice().reverse(), [ra[0]! * side, 0, ra[1]! * side], a.s, b.s, 0, LEDGE_H);
        const shelf = [edge(a, ra, o, 0), edge(b, rb, o, 0), edge(b, rb, out, 0), edge(a, ra, out, 0)];
        sides.quad(side > 0 ? shelf.slice().reverse() : shelf, [0, 1, 0], a.s, b.s, 0, LEDGE);
      }
      // A pier down to the bed every so often: turned to the road, as wide as the deck, with a cutwater either side
      // and a pilaster standing over it on both parapets.
      if (b.s - lastPier >= (span.city ? 30 : PIER_EVERY) && i < pts.length - 1) {
        const bed = baseWorldGround(b.x + frame.x, b.z + frame.z).y - frame.y;
        const height = b.y - DECK - bed;
        if (height > 2) {
          const along = [-rb[1]!, rb[0]!];
          const half = h + PARAPET_T, top = b.y - DECK;
          sides.turnedBox(b.x, (bed - 1 + top) / 2, b.z, along, half + 0.2, (top - bed + 1) / 2, PIER / 2);
          for (const side of [-1, 1]) {
            sides.cutwater(b.x, b.z, bed - 1, Math.min(top - 0.6, bed + Math.max(3, height * 0.55)), along, half + 0.2, PIER / 2, side, PIER * 0.9);
            const px = b.x + rb[0]! * side * (h + PARAPET_T / 2), pz = b.z + rb[1]! * side * (h + PARAPET_T / 2);
            sides.turnedBox(px, b.y + (PARAPET_H + 0.5) / 2 - DECK / 2, pz, along, PARAPET_T / 2 + 0.35, (PARAPET_H + 0.5 + DECK) / 2, 0.75);
          }
          lastPier = b.s;
          piers.push({ s: b.s, bed });
        }
      }
      solids.push(...segmentSolids(a, b, w));
    }
    // Arches between the piers: the soffit curving down to each pier and the spandrel walls over it on both faces.
    for (let k = 1; k < piers.length; k++) arch(sides, pts, right, piers[k - 1]!, piers[k]!, w / 2 + PARAPET_T);
  }
  const group = new Group();
  group.name = 'bridges';
  const deckMesh = new Mesh(top.geometry(), deck), stoneMesh = new Mesh(sides.geometry(), stone);
  for (const m of [deckMesh, stoneMesh]) { m.receiveShadow = true; m.castShadow = false; m.frustumCulled = false; group.add(m); }

  const stream = solidStream(world, solids);
  return {
    group,
    update: (x, z) => stream.update(x, z),
    dispose() {
      stream.dispose();
      deckMesh.geometry.dispose(); stoneMesh.geometry.dispose();
    },
  };
}

/** The deck's line at distance `s` along a span: its point and sideways direction. */
function deckAt(pts: readonly RoadSample[], right: readonly number[][], s: number): { x: number; y: number; z: number; r: number[] } {
  let i = 1;
  while (i < pts.length - 1 && pts[i]!.s < s) i++;
  const a = pts[i - 1]!, b = pts[i]!, t = b.s > a.s ? Math.min(1, Math.max(0, (s - a.s) / (b.s - a.s))) : 0;
  const ra = right[i - 1]!, rb = right[i]!, rx = ra[0]! + (rb[0]! - ra[0]!) * t, rz = ra[1]! + (rb[1]! - ra[1]!) * t, l = Math.hypot(rx, rz) || 1;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, r: [rx / l, rz / l] };
}

/** One arch between two piers: its rise kept clear of the bed under both. */
function arch(g: Geo, pts: readonly RoadSample[], right: readonly number[][], p0: { s: number; bed: number }, p1: { s: number; bed: number }, half: number): void {
  const span = p1.s - p0.s - PIER;
  if (span < 8 || span > 80) return;
  const s0 = p0.s + PIER / 2, s1 = p1.s - PIER / 2;
  const clear = Math.min(deckAt(pts, right, s0).y - DECK - p0.bed, deckAt(pts, right, s1).y - DECK - p1.bed) - 1.5;
  const rise = Math.min(span * 0.42, clear);
  if (rise < 2) return;
  const N = 12;
  const ring = Array.from({ length: N + 1 }, (_, j) => {
    const t = j / N, d = deckAt(pts, right, s0 + (s1 - s0) * t), under = d.y - DECK;
    return { d, under, soffit: under - rise * (1 - Math.sin(Math.PI * t)), s: s0 + (s1 - s0) * t };
  });
  const at = (q: (typeof ring)[number], off: number, y: number): number[] => [q.d.x + q.d.r[0]! * off, y, q.d.z + q.d.r[1]! * off];
  for (let j = 1; j <= N; j++) {
    const a = ring[j - 1]!, b = ring[j]!;
    // The soffit, seen from below.
    g.quad([at(a, half, a.soffit), at(a, -half, a.soffit), at(b, -half, b.soffit), at(b, half, b.soffit)], [0, -1, 0], a.s, b.s, -half, half);
    // The spandrels, from the soffit up to the deck's underside, on both faces.
    for (const side of [-1, 1]) {
      const o = side * half, n = [a.d.r[0]! * side, 0, a.d.r[1]! * side];
      const face = [at(a, o, a.soffit), at(b, o, b.soffit), at(b, o, b.under), at(a, o, a.under)];
      g.quad(side > 0 ? face : face.slice().reverse(), n, a.s, b.s, a.soffit, a.under);
    }
  }
}

/** Solid boxes made real only round the walker: those in the 5x5 cells of 256 m about them. */
export function solidStream(world: RAPIER.World, list: readonly BridgeSolid[]): { update(x: number, z: number): void; dispose(): void } {
  const CELL = 256, cells = new Map<string, BridgeSolid[]>();
  for (const solid of list) {
    const key = `${Math.floor(solid.x / CELL)}:${Math.floor(solid.z / CELL)}`;
    (cells.get(key) ?? cells.set(key, []).get(key)!).push(solid);
  }
  const live = new Map<string, RAPIER.Collider[]>();
  let at = '';
  return {
    update(x, z) {
      const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL), key = `${cx}:${cz}`;
      if (key === at) return;
      at = key;
      const want = new Set<string>();
      for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) want.add(`${cx + a}:${cz + b}`);
      for (const [k, colliders] of live) if (!want.has(k)) { for (const c of colliders) world.removeCollider(c, false); live.delete(k); }
      for (const k of want) {
        if (live.has(k) || !cells.has(k)) continue;
        live.set(k, cells.get(k)!.map(s => world.createCollider(RAPIER.ColliderDesc.cuboid(s.hx, s.hy, s.hz)
          .setTranslation(s.x, s.y, s.z).setRotation(s.q))));
      }
    },
    dispose() {
      for (const colliders of live.values()) for (const c of colliders) world.removeCollider(c, false);
      live.clear();
    },
  };
}
