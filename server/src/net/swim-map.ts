/**
 * A river serpent's own walk map: the deep water round its lair, in cells, so it swims round a bend, a sandbar or an
 * island to reach whoever stands on its banks instead of stopping where the straight line first meets land. Water is
 * shut to the robbers' walk map, so a serpent keeps this one of its own.
 */

/** Cell size, metres. */
const CELL = 1;
/** Seconds a way is kept before it is found again. */
const KEEP = 0.5;
/** A goal moved this far since its way was found needs a new way at once. */
const GOAL_MOVED = 2;
/** A corner this near counts as reached. */
const CORNER = 0.8;
/** Steps a straight swim is checked at, metres. */
const LOOK_STEP = 0.5;
/** Water a cell needs round its centre, each way, so a way keeps off the bank and a turning body does not run aground. */
const MARGIN = 0.75;

type Point = { x: number; z: number };

export class SwimMap {
  private readonly reach: number;
  private readonly side: number;
  private readonly wet: Uint8Array;
  private way: { corners: Point[]; until: number; goal: Point } | null = null;
  private clock = 0;

  /** The water within `range` of the lair where `swims` says a serpent can swim. */
  constructor(private readonly lair: Point, private readonly range: number, private readonly swims: (x: number, z: number) => boolean) {
    this.reach = Math.ceil(range / CELL) + 1;
    this.side = this.reach * 2 + 1;
    this.wet = new Uint8Array(this.side * this.side);
    for (let j = 0; j < this.side; j++) for (let i = 0; i < this.side; i++) {
      const c = this.centre(i, j);
      if (Math.hypot(c.x - lair.x, c.z - lair.z) > range) continue;
      const open = swims(c.x, c.z) && swims(c.x + MARGIN, c.z) && swims(c.x - MARGIN, c.z) && swims(c.x, c.z + MARGIN) && swims(c.x, c.z - MARGIN);
      if (open) this.wet[j * this.side + i] = 1;
    }
  }

  /** Cells of open water in the map (for tests). */
  get size(): number { let n = 0; for (const w of this.wet) n += w; return n; }

  /** The corners of the way it is following, if any (for tests). */
  get corners(): readonly Point[] { return this.way?.corners ?? []; }

  /**
   * Where to swim next from `at` toward `goal`: the next corner of the way through the water to the reachable spot
   * nearest the goal. Returns `at` itself when it already lies as near as the water lets it.
   */
  toward(at: Point, goal: Point, dt: number): Point {
    this.clock += dt;
    const moved = this.way ? Math.hypot(this.way.goal.x - goal.x, this.way.goal.z - goal.z) : Infinity;
    const ahead = this.way?.corners[0];
    if (!this.way || this.clock >= this.way.until || moved > GOAL_MOVED || (ahead && !this.openLine(at, ahead))) {
      this.way = { corners: this.find(at, goal), until: this.clock + KEEP, goal: { ...goal } };
    }
    const corners = this.way.corners;
    while (corners.length > 1 && Math.hypot(corners[0]!.x - at.x, corners[0]!.z - at.z) < CORNER) corners.shift();
    return corners[0] ?? at;
  }

  /** The corners from `at` to the reachable water nearest `goal`, the last being that spot (or the goal, when wet). */
  private find(at: Point, goal: Point): Point[] {
    const start = this.nearestWet(at);
    if (start < 0) return [];
    const parent = new Int32Array(this.side * this.side).fill(-2);
    parent[start] = -1;
    const queue = [start];
    let best = start, bestD = this.distance(start, goal);
    for (let q = 0; q < queue.length; q++) {
      const c = queue[q]!, i = c % this.side, j = (c - i) / this.side;
      for (let dj = -1; dj <= 1; dj++) for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (ni < 0 || nj < 0 || ni >= this.side || nj >= this.side) continue;
        const n = nj * this.side + ni;
        if (!this.wet[n] || parent[n] !== -2) continue;
        // A diagonal step needs both cells beside it wet, so no way cuts a corner of the bank.
        if (di && dj && (!this.wet[j * this.side + ni] || !this.wet[nj * this.side + i])) continue;
        parent[n] = c;
        queue.push(n);
        const d = this.distance(n, goal);
        if (d < bestD - 1e-6) { best = n; bestD = d; }
      }
    }
    const cells: Point[] = [];
    for (let c = best; c >= 0; c = parent[c]!) cells.push(this.centreOf(c));
    cells.reverse();
    // The end spot: the goal itself where it lies in open water, else the nearest wet cell's centre.
    const end = this.wetAt(goal.x, goal.z) && this.openLine(cells.at(-1)!, goal) ? { ...goal } : cells.at(-1)!;
    cells[cells.length - 1] = end;
    // Pull the string: from each corner, go straight to the farthest cell still in open water.
    const corners: Point[] = [];
    let from: Point = at, k = 0;
    while (k < cells.length) {
      let far = k;
      for (let m = cells.length - 1; m > k; m--) if (this.openLine(from, cells[m]!)) { far = m; break; }
      corners.push(cells[far]!);
      from = cells[far]!;
      k = far + 1;
    }
    return corners;
  }

  /** Forgets the way, so the next call finds one from where it really is (its last swim was refused). */
  lost(): void { this.way = null; }

  /** Whether a straight swim from a to b keeps to the open water of the map (off the banks, in range). */
  private openLine(a: Point, b: Point): boolean {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    const steps = Math.max(1, Math.ceil(d / LOOK_STEP));
    for (let s = 1; s < steps; s++) {
      if (!this.wetAt(a.x + ((b.x - a.x) * s) / steps, a.z + ((b.z - a.z) * s) / steps)) return false;
    }
    return true;
  }

  /** Whether the cell holding (x, z) is open water. */
  private wetAt(x: number, z: number): boolean {
    const i = Math.round((x - this.lair.x) / CELL) + this.reach, j = Math.round((z - this.lair.z) / CELL) + this.reach;
    return i >= 0 && j >= 0 && i < this.side && j < this.side && this.wet[j * this.side + i] === 1;
  }

  private nearestWet(at: Point): number {
    const i0 = Math.round((at.x - this.lair.x) / CELL) + this.reach, j0 = Math.round((at.z - this.lair.z) / CELL) + this.reach;
    let best = -1, bestD = Infinity;
    for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = i0 - 2; i <= i0 + 2; i++) {
      if (i < 0 || j < 0 || i >= this.side || j >= this.side || !this.wet[j * this.side + i]) continue;
      const c = this.centre(i, j), d = Math.hypot(c.x - at.x, c.z - at.z);
      if (d < bestD) { best = j * this.side + i; bestD = d; }
    }
    return best;
  }

  private distance(c: number, goal: Point): number { const p = this.centreOf(c); return Math.hypot(p.x - goal.x, p.z - goal.z); }
  private centreOf(c: number): Point { const i = c % this.side; return this.centre(i, (c - i) / this.side); }
  private centre(i: number, j: number): Point { return { x: this.lair.x + (i - this.reach) * CELL, z: this.lair.z + (j - this.reach) * CELL }; }
}
