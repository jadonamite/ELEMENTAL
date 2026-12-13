import { gradedRoads, worldGround } from './ground.js';
import type { SeaLane } from './sea-traffic.js';

/**
 * Works out the sea lanes (see atlas/sea-traffic.ts) on a coarse grid of the sea: deep water clear of the coasts and
 * of the bridges, split into the bodies of water the bridges wall apart. Round each body a ring of waypoints, joined
 * by the shortest way through its water, pulled straight where the water allows and rounded off. Slow: run by
 * scripts/sea-lanes.ts, which writes atlas/sea-lane-plan.ts.
 */

const CELL = 400, N = 160, ORIGIN = -32000;
const DEEP = -5, BRIDGE_CLEAR = 1;
type Cell = number;

const cx = (c: Cell): number => ORIGIN + ((c % N) + 0.5) * CELL;
const cz = (c: Cell): number => ORIGIN + (Math.floor(c / N) + 0.5) * CELL;
const cellOf = (x: number, z: number): Cell | null => {
  const i = Math.floor((x - ORIGIN) / CELL), j = Math.floor((z - ORIGIN) / CELL);
  return i < 0 || j < 0 || i >= N || j >= N ? null : j * N + i;
};

/** Deep sea at a point, by the ground itself. */
export const deepSea = (x: number, z: number): boolean => { const g = worldGround(x, z); return g.kind === 'sea' && g.y < DEEP; };

function grid(): Uint8Array {
  const deep = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) deep[c] = deepSea(cx(c), cz(c)) ? 1 : 0;
  for (const r of gradedRoads()) for (const s of r.samples) if (s.bridge) {
    const i = Math.floor((s.x - ORIGIN) / CELL), j = Math.floor((s.z - ORIGIN) / CELL);
    for (let di = -BRIDGE_CLEAR - 1; di <= BRIDGE_CLEAR + 1; di++) for (let dj = -BRIDGE_CLEAR - 1; dj <= BRIDGE_CLEAR + 1; dj++) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < N && b < N) deep[b * N + a] = 0;
    }
  }
  // Clear water: deep, with deep water all round it, so a lane keeps off the shore.
  const clear = new Uint8Array(N * N);
  for (let c = 0; c < N * N; c++) {
    if (!deep[c]) continue;
    const i = c % N, j = Math.floor(c / N);
    let ok = true;
    for (let di = -1; di <= 1 && ok; di++) for (let dj = -1; dj <= 1 && ok; dj++) {
      const a = i + di, b = j + dj;
      if (a >= 0 && b >= 0 && a < N && b < N && !deep[b * N + a]) ok = false;
    }
    clear[c] = ok ? 1 : 0;
  }
  return clear;
}

function bodies(clear: Uint8Array): Cell[][] {
  const seen = new Uint8Array(N * N), out: Cell[][] = [];
  for (let k = 0; k < N * N; k++) {
    if (!clear[k] || seen[k]) continue;
    const body: Cell[] = [], stack = [k];
    seen[k] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      body.push(c);
      const i = c % N, j = Math.floor(c / N);
      for (const [a, b] of [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1]] as const) {
        if (a < 0 || b < 0 || a >= N || b >= N) continue;
        const q = b * N + a;
        if (clear[q] && !seen[q]) { seen[q] = 1; stack.push(q); }
      }
    }
    out.push(body);
  }
  return out.sort((a, b) => b.length - a.length);
}

/** The shortest way from a to b through one body's cells (8 ways round each cell). */
function path(inBody: Uint8Array, a: Cell, b: Cell): Cell[] | null {
  const dist = new Float64Array(N * N).fill(Infinity), from = new Int32Array(N * N).fill(-1);
  const open: Array<[number, Cell]> = [[0, a]];
  dist[a] = 0;
  const h = (c: Cell): number => Math.hypot((c % N) - (b % N), Math.floor(c / N) - Math.floor(b / N));
  while (open.length) {
    let best = 0;
    for (let k = 1; k < open.length; k++) if (open[k]![0] < open[best]![0]) best = k;
    const [, c] = open.splice(best, 1)[0]!;
    if (c === b) break;
    const i = c % N, j = Math.floor(c / N);
    for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
      if (!di && !dj) continue;
      const x = i + di, y = j + dj;
      if (x < 0 || y < 0 || x >= N || y >= N) continue;
      const q = y * N + x;
      if (!inBody[q]) continue;
      const nd = dist[c]! + Math.hypot(di, dj);
      if (nd < dist[q]!) { dist[q] = nd; from[q] = c; open.push([nd + h(q), q]); }
    }
  }
  if (from[b]! < 0 && a !== b) return null;
  const out: Cell[] = [];
  for (let c = b; c !== a; c = from[c]!) out.push(c);
  out.push(a);
  return out.reverse();
}

/** Whether a straight run between two points stays on a body's cells. */
function sight(inBody: Uint8Array, ax: number, az: number, bx: number, bz: number): boolean {
  const steps = Math.ceil(Math.hypot(bx - ax, bz - az) / (CELL / 4));
  for (let k = 0; k <= steps; k++) {
    const c = cellOf(ax + ((bx - ax) * k) / steps, az + ((bz - az) * k) / steps);
    if (c === null || !inBody[c]) return false;
  }
  return true;
}

/** A loop of points round a body of water, `share` of the way out from its middle in each direction. */
function loopRound(body: Cell[], centre: { x: number; z: number }, spokes: number, share: number, reach: number): Array<[number, number]> | null {
  const inBody = new Uint8Array(N * N);
  for (const c of body) inBody[c] = 1;
  const ways: Cell[] = [];
  for (let k = 0; k < spokes; k++) {
    const a0 = (k / spokes) * Math.PI * 2, half = Math.PI / spokes;
    const inSector = body.filter(c => {
      const dx = cx(c) - centre.x, dz = cz(c) - centre.z, d = Math.hypot(dx, dz);
      if (d > reach) return false;
      let da = Math.atan2(dz, dx) - a0;
      da = Math.atan2(Math.sin(da), Math.cos(da));
      return Math.abs(da) <= half;
    }).sort((p, q) => Math.hypot(cx(p) - centre.x, cz(p) - centre.z) - Math.hypot(cx(q) - centre.x, cz(q) - centre.z));
    if (!inSector.length) continue;
    ways.push(inSector[Math.floor((inSector.length - 1) * share)]!);
  }
  if (ways.length < 4) return null;
  let cells: Cell[] = [];
  for (let k = 0; k < ways.length; k++) {
    const leg = path(inBody, ways[k]!, ways[(k + 1) % ways.length]!);
    if (!leg) return null;
    cells.push(...leg.slice(0, -1));
  }
  // Pull the way straight where the water allows.
  const pts: Array<[number, number]> = [];
  let i = 0;
  while (i < cells.length) {
    pts.push([cx(cells[i]!), cz(cells[i]!)]);
    let j = Math.min(cells.length - 1, i + 1);
    const most = i + Math.max(3, Math.floor(cells.length / 10));
    while (j + 1 < cells.length && j + 1 <= most && sight(inBody, cx(cells[i]!), cz(cells[i]!), cx(cells[j + 1]!), cz(cells[j + 1]!))) j++;
    if (j === i) break;
    i = j === cells.length - 1 ? cells.length : j;
  }
  // Round the corners off (twice), keeping every new run in the water.
  let loop = pts;
  for (let pass = 0; pass < 2; pass++) {
    const next: Array<[number, number]> = [];
    for (let k = 0; k < loop.length; k++) {
      const a = loop[k]!, b = loop[(k + 1) % loop.length]!;
      next.push([a[0] * 0.75 + b[0] * 0.25, a[1] * 0.75 + b[1] * 0.25], [a[0] * 0.25 + b[0] * 0.75, a[1] * 0.25 + b[1] * 0.75]);
    }
    if (next.every((p, k) => { const q = next[(k + 1) % next.length]!; return sight(inBody, p[0], p[1], q[0], q[1]); })) loop = next;
  }
  if (loop.length < 6) return null;
  return loop.map(([x, z]) => [Math.round(x), Math.round(z)]);
}

const loopLength = (pts: ReadonlyArray<readonly [number, number]>): number => {
  let L = 0;
  for (let k = 0; k < pts.length; k++) { const a = pts[k]!, b = pts[(k + 1) % pts.length]!; L += Math.hypot(b[0] - a[0], b[1] - a[1]); }
  return L;
};

const STRAIT_NAMES: Record<string, string> = { NE: 'The North-East Strait', SE: 'The South-East Strait', SW: 'The South-West Strait', NW: 'The North-West Strait' };

/** Every lane. */
export function planLanes(): SeaLane[] {
  const clear = grid();
  const all = bodies(clear).filter(b => b.length > 120);
  const out: SeaLane[] = [];
  const outer = all[0]!;
  for (const [n, share] of [[0, 0.06], [1, 0.5]] as const) {
    const pts = loopRound(outer, { x: 0, z: 0 }, 28, share, 36000);
    if (!pts) continue;
    const length = Math.round(loopLength(pts));
    out.push({ id: `lane:outer:${n}`, name: n ? 'The Far Sea Lane' : 'The Coast Lane', points: pts, length, ships: Math.max(2, Math.round(length / (n ? 22000 : 16000))), kind: 'cog', turn: n ? -1 : 1 });
  }
  for (const body of all.slice(1)) {
    const mx = body.reduce((s, c) => s + cx(c), 0) / body.length, mz = body.reduce((s, c) => s + cz(c), 0) / body.length;
    const strait = `${mz < 0 ? 'N' : 'S'}${mx < 0 ? 'W' : 'E'}`;
    const pts = loopRound(body, { x: mx, z: mz }, 14, 0.5, 20000);
    if (!pts) continue;
    const length = Math.round(loopLength(pts));
    out.push({ id: `lane:${strait.toLowerCase()}`, name: STRAIT_NAMES[strait]!, points: pts, length, ships: Math.max(1, Math.min(3, Math.round(length / 9000))), kind: 'skiff', turn: out.length % 2 ? 1 : -1 });
  }
  return out;
}
