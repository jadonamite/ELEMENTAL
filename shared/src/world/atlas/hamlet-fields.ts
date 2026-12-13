import { hamlets, offRoad, type Hamlet } from './country.js';
import { walkSceneAt, worldGround, zoneOwned } from './ground.js';
import { wildEncounters } from './wild-encounters.js';
import { worldLand } from './world.js';
import type { FieldCrop, HamletField } from './fields.js';

/**
 * Works out the farmed fields behind every hamlet: rows of rectangles back from the green, turned with the hamlet,
 * each a size of its land's own (the delta's paddies, TERRA's narrow terraced plots, AURA's wide walled grazing),
 * some left fallow, none on a road, in deep water, on a steep side, in a home land's own ground, near another hamlet,
 * where the road's foes lie in wait, or over another field. Takes a few seconds (it works the hamlets out first), so
 * scripts/hamlet-fields.ts writes the result to atlas/field-plan.ts and everything else reads that.
 */

const SIZE: Record<HamletField['land'], readonly [number, number]> = { AQUES: [34, 24], TERRA: [28, 20], AURA: [42, 32], IGNIS: [30, 22] };
/** How far the most a field's ground may rise across it, by crop. */
const RISE: Record<FieldCrop, number> = { paddy: 1.2, grain: 4, roots: 4, vines: 5.5, pasture: 7, ash: 4.5 };
const GAP = 4, BACK = 52, ROWS = 3, COLUMNS = 2;
/** AURA's snow: no field above it. */
const SNOW = 1200;

function hash(a: number, b: number, c = 0): number {
  let v = Math.imul(a | 0, 374761393) ^ Math.imul(b | 0, 668265263) ^ Math.imul(c | 0, 2246822519);
  v = Math.imul(v ^ (v >>> 13), 1274126177);
  return ((v ^ (v >>> 16)) >>> 0) / 4294967296;
}

function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const corners = (f: Pick<HamletField, 'x' | 'z' | 'yaw' | 'w' | 'd'>, grow: number): Array<[number, number]> => {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw), hw = f.w / 2 + grow, hd = f.d / 2 + grow;
  return [[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]].map(([u, v]) => [f.x + u! * c + v! * s, f.z - u! * s + v! * c]);
};

/** Whether two turned rectangles (grown by `gap` metres) overlap: the separating-axis test on both sets of sides. */
export function fieldsOverlap(a: Pick<HamletField, 'x' | 'z' | 'yaw' | 'w' | 'd'>, b: Pick<HamletField, 'x' | 'z' | 'yaw' | 'w' | 'd'>, gap = 0): boolean {
  const pa = corners(a, gap / 2), pb = corners(b, gap / 2);
  for (const yaw of [a.yaw, b.yaw]) for (const [ax, az] of [[Math.cos(yaw), -Math.sin(yaw)], [Math.sin(yaw), Math.cos(yaw)]] as const) {
    const proj = (ps: Array<[number, number]>): [number, number] => {
      let lo = Infinity, hi = -Infinity;
      for (const [x, z] of ps) { const d = x * ax + z * az; lo = Math.min(lo, d); hi = Math.max(hi, d); }
      return [lo, hi];
    };
    const [a0, a1] = proj(pa), [b0, b1] = proj(pb);
    if (a1 < b0 || b1 < a0) return false;
  }
  return true;
}

/** The ground across a field if it can be farmed: its lowest and highest points and whether shallow water stands on it. */
function farmable(f: Pick<HamletField, 'x' | 'z' | 'yaw' | 'w' | 'd' | 'land'>, all: readonly Hamlet[]): { low: number; high: number; wet: boolean } | null {
  const c = Math.cos(f.yaw), s = Math.sin(f.yaw);
  let low = Infinity, high = -Infinity, wet = false;
  const nu = 6, nv = 5;
  for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
    const u = (i / nu - 0.5) * (f.w + 4), v = (j / nv - 0.5) * (f.d + 4);
    const x = f.x + u * c + v * s, z = f.z - u * s + v * c;
    if (!offRoad(x, z, 4) || zoneOwned(x, z) || walkSceneAt(x, z) !== 'wilds') return null;
    if (worldLand(x, z).nation !== f.land) return null;
    if (all.some(h => Math.hypot(h.x - x, h.z - z) < h.radius + 14)) return null;
    const g = worldGround(x, z);
    if (g.nation === null || g.kind === 'sea' || g.kind === 'city' || g.kind === 'wall' || g.kind === 'moat' || g.kind === 'canal') return null;
    if (g.y > SNOW) return null;
    if (g.water !== null && g.water > g.y - 0.1) {
      if (f.land !== 'AQUES' || g.water - g.y > 0.9) return null;
      wet = true;
      high = Math.max(high, g.water);
    }
    low = Math.min(low, g.y); high = Math.max(high, g.y);
  }
  return { low, high, wet };
}

function cropOf(land: HamletField['land'], r: () => number, flat: boolean, wet: boolean): FieldCrop {
  const p = r();
  switch (land) {
    case 'AQUES': return wet || (flat && p < 0.55) ? 'paddy' : p < 0.8 ? 'grain' : 'roots';
    case 'TERRA': return p < 0.4 ? 'vines' : p < 0.75 ? 'grain' : 'roots';
    case 'AURA': return p < 0.55 ? 'pasture' : 'grain';
    case 'IGNIS': return p < 0.5 ? 'ash' : 'roots';
  }
}

/** Every hamlet's fields. Worked out afresh each call; read atlas/field-plan.ts instead. */
export function planFields(): HamletField[] {
  const all = hamlets();
  const foes = wildEncounters();
  const out: HamletField[] = [];
  for (const h of all) {
    const r = rng(Math.floor(hash(Math.round(h.x), Math.round(h.z), 313) * 4294967296));
    const yaw = h.facing + (r() - 0.5) * 0.3;
    const [W, D] = SIZE[h.land];
    let n = 0;
    for (let row = 0; row < ROWS; row++) for (let col = -COLUMNS; col <= COLUMNS; col++) {
      const fallow = r() < 0.18;
      const w = Math.round(W * (0.85 + r() * 0.3) * 2) / 2, d = Math.round(D * (0.85 + r() * 0.3) * 2) / 2;
      const pick = r(), seed = Math.floor(r() * 1e9);
      if (fallow) continue;
      // Back from the green, in rows; each row a little askew of the one before, like fields cleared one after another.
      const u = col * (W + GAP) + (row % 2 ? (W + GAP) / 4 : 0), v = -(BACK + D / 2 + row * (D + GAP));
      const c = Math.cos(yaw), s = Math.sin(yaw);
      const field = { x: h.x + u * c + v * s, z: h.z - u * s + v * c, yaw, w, d, land: h.land };
      if (foes.some(e => Math.hypot(e.x - field.x, e.z - field.z) < 180)) continue;
      if (out.some(o => Math.hypot(o.x - field.x, o.z - field.z) < 120 && fieldsOverlap(o, field, GAP))) continue;
      const ground = farmable(field, all);
      if (!ground) continue;
      const rise = ground.high - ground.low;
      const crop = cropOf(h.land, () => pick, rise <= RISE.paddy, ground.wet);
      if (rise > RISE[crop] || (ground.wet && crop !== 'paddy')) continue;
      out.push({
        id: `${h.id}:field:${n++}`, hamlet: h.id, land: h.land, crop,
        x: Math.round(field.x * 100) / 100, z: Math.round(field.z * 100) / 100, yaw: Math.round(yaw * 1e4) / 1e4, w, d, seed,
      });
    }
  }
  return out;
}
