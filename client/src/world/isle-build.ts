import type { IsleSite } from '../../../shared/src/world/atlas/isle-sites.js';
import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Bucket, WorldBuilder } from './builder.js';
import { basket, sack } from './street.js';

/**
 * The wild isles' sites in full (shared/src/world/atlas/isle-sites.ts): a deserters' camp behind its stakes, the burnt
 * stump of a watch post, a wreck on the shore. Each piece stands on the ground under its own foot, since the isles
 * are rough country.
 */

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

/** A site's frame: local (u, v) to world, and the ground there. +v faces the site's yaw. */
function frameOf(site: IsleSite): { at: (u: number, v: number) => [number, number]; ground: (u: number, v: number) => number } {
  const s = Math.sin(site.yaw), c = Math.cos(site.yaw);
  const at = (u: number, v: number): [number, number] => [site.x + u * c + v * s, site.z - u * s + v * c];
  return { at, ground: (u, v) => { const [x, z] = at(u, v); return worldGround(x, z).y; } };
}

export function buildIsleSite(b: WorldBuilder, site: IsleSite): void {
  if (site.kind === 'camp') deserterCamp(b, site);
  else if (site.kind === 'watch') burntWatch(b, site);
  else wreck(b, site);
  b.at(0, 0, 0);
}

/** Stand a piece at local (u, v), turned `turn` from the site's facing, on the ground under it. */
function place(b: WorldBuilder, site: IsleSite, u: number, v: number, turn: number, sink = 0): void {
  const { at, ground } = frameOf(site);
  const [x, z] = at(u, v);
  b.at(x, z, site.yaw + turn, ground(u, v) - sink);
}

const CANVAS: Bucket = 'ash_plaster';

/** An army tent (by default stripped of its marks): two canvas slopes on a ridge pole, a flap thrown back at the door (+z). */
export function tent(b: WorldBuilder, len: number, wide: number, high: number, canvas: Bucket = CANVAS): void {
  const half = wide / 2, slope = Math.hypot(half, high), pitch = Math.atan2(high, half);
  // The ridge runs along z; the slopes fall to either side.
  b.box(canvas, half / 2, high / 2, 0, slope, 0.05, len, { z: -pitch });
  b.box(canvas, -half / 2, high / 2, 0, slope, 0.05, len, { z: pitch });
  b.box('charred_timber_beams', 0, high, 0, 0.1, 0.1, len + 0.6);
  for (const end of [-1, 1]) b.box('charred_timber_beams', 0, high / 2, end * (len / 2 + 0.2), 0.1, high, 0.1);
  // The back gable closed, the front's flap pinned open.
  b.box(canvas, 0, high * 0.35, -len / 2, wide * 0.6, high * 0.7, 0.04);
  b.box(canvas, half * 0.55, high * 0.45, len / 2 + 0.15, half * 0.7, high * 0.8, 0.04, { y: 0.6 });
  b.box('packed_dirt_road', 0, 0.02, 0.4, wide + 1, 0.04, len + 1.6);
  b.ao([-half - 0.5, 0.01, -len / 2 - 0.4], [half + 0.5, 0.01, -len / 2 - 0.4], [0, 0, len + 0.8], 0.45);
  b.solid(0, high * 0.45, 0, wide, high * 0.9, len);
}

function deserterCamp(b: WorldBuilder, site: IsleSite): void {
  const rand = rng(site.seed);
  const R = 19, GAP = 0.34;
  // The stakes: a ring of sharpened logs leaning out a little, a gap toward the road.
  for (let a = GAP; a < Math.PI * 2 - GAP; a += 0.5 / R) {
    const u = Math.sin(a) * R, v = Math.cos(a) * R, h = 2.5 + rand() * 0.8;
    place(b, site, u, v, a, 0.3);
    b.cylinder('charred_timber_beams', 0, h / 2, 0, 0.12, 0.15, h, 6);
    b.cylinder('raw_timber', 0, h + 0.25, 0, 0.01, 0.12, 0.5, 6);
  }
  // Walls to the stakes, a block every two metres, and a binding rail round the inside.
  for (let a = GAP; a < Math.PI * 2 - GAP - 0.05; a += 2 / R) {
    // Turned by its bearing, the block's local x runs along the ring.
    place(b, site, Math.sin(a + 1 / R) * R, Math.cos(a + 1 / R) * R, a + 1 / R, 0.3);
    b.solid(0, 1.6, 0, 2.1, 3.2, 0.4);
    b.box('raw_timber', 0, 1.6, -0.2, 2.1, 0.12, 0.08);
  }
  // The gate: two tall posts, a cross beam, and a torn banner with its seal cut away.
  for (const side of [-1, 1]) {
    const a = side * GAP;
    place(b, site, Math.sin(a) * R, Math.cos(a) * R, 0, 0.3);
    b.cylinder('charred_timber_beams', 0, 2.1, 0, 0.18, 0.2, 4.2, 8);
    b.solid(0, 2.1, 0, 0.4, 4.2, 0.4);
  }
  place(b, site, 0, R * Math.cos(GAP), 0, 0.3);
  b.box('charred_timber_beams', 0, 4.0, 0, R * Math.sin(GAP) * 2 + 0.6, 0.2, 0.2);
  b.box('indigo_cloth', -1.2, 3.2, 0.12, 1.4, 1.5, 0.03);
  b.box('indigo_cloth', 1.0, 3.4, 0.12, 0.9, 1.1, 0.03, { z: 0.12 });

  // Tents round the fire, doors toward it, the gate side left open.
  const tents = 5;
  for (let i = 0; i < tents; i++) {
    // Spread round the back and sides; the gate's bearing is 0.
    const a = 0.95 + (i * (Math.PI * 2 - 1.9)) / (tents - 1);
    const r = 11 + rand() * 1.5, u = Math.sin(a) * r, v = Math.cos(a) * r;
    place(b, site, u, v, a + Math.PI, 0.05);
    tent(b, 4 + rand() * 1.2, 3 + rand() * 0.6, 2 + rand() * 0.4);
    // Loot and kit at the door.
    if (rand() < 0.7) sack(b, 1.8, 2.8, 0, rand);
    if (rand() < 0.5) basket(b, -1.7, 2.6, 0, rand);
  }

  // The cook fire: a ring of stones, crossed logs, live coals, a spit on two forks.
  place(b, site, 0, 0, 0);
  b.box('packed_dirt_road', 0, 0.02, 0, 7, 0.04, 7);
  for (let k = 0; k < 9; k++) {
    const a = (k / 9) * Math.PI * 2;
    b.cylinder('basalt_rock_face', Math.sin(a) * 0.95, 0.12, Math.cos(a) * 0.95, 0.18, 0.24, 0.24, 6);
  }
  for (let k = 0; k < 4; k++) b.box('charred_timber_beams', 0, 0.16, 0, 1.3, 0.13, 0.13, { y: (k * Math.PI) / 4 });
  b.box('forge', 0, 0.12, 0, 0.9, 0.1, 0.9);
  for (const side of [-1, 1]) b.box('charred_timber_beams', side * 1.1, 0.65, 0, 0.08, 1.3, 0.08);
  b.box('blackened_rusted_iron', 0, 1.25, 0, 2.4, 0.05, 0.05);
  b.solid(0, 0.3, 0, 2.2, 0.6, 2.2);
  // Logs to sit on round it.
  for (const a of [0.5, 2.2, 4.1]) {
    place(b, site, Math.sin(a) * 3.2, Math.cos(a) * 3.2, a + Math.PI / 2);
    b.box('raw_timber', 0, 0.22, 0, 2.2, 0.4, 0.42);
    b.solid(0, 0.22, 0, 2.2, 0.44, 0.44);
  }

  // A weapon rack of spears and the shields the deserters kept.
  place(b, site, 7.5, -4, -Math.PI / 2);
  for (const side of [-1, 1]) b.box('charred_timber_beams', side * 1.2, 0.8, 0, 0.12, 1.6, 0.12);
  b.box('charred_timber_beams', 0, 1.4, 0, 2.6, 0.08, 0.1);
  for (let k = 0; k < 5; k++) {
    b.box('raw_timber', -1 + k * 0.5, 1.2, 0.15, 0.05, 2.4, 0.05, { x: -0.18 });
    b.box('blackened_rusted_iron', -1 + k * 0.5, 2.45, 0.37, 0.07, 0.3, 0.02, { x: -0.18 });
  }
  b.cylinder('blackened_rusted_iron', -0.6, 0.45, -0.25, 0.42, 0.42, 0.05, 12);
  b.solid(0, 0.8, 0, 2.6, 1.6, 0.6);

  // A lookout on stilts at the back of the ring, looking over the stakes.
  place(b, site, 0, -R + 3.2, 0);
  const top = 4.2;
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
    b.box('charred_timber_beams', su * 1.1, top / 2, sv * 1.1, 0.18, top, 0.18);
    b.solid(su * 1.1, top / 2, sv * 1.1, 0.22, top, 0.22);
  }
  b.box('raw_timber', 0, top, 0, 2.8, 0.15, 2.8);
  b.solid(0, top, 0, 2.8, 0.15, 2.8);
  for (const sv of [-1, 1]) b.box('raw_timber', 0, top + 0.6, sv * 1.35, 2.8, 0.08, 0.08);
  b.box('raw_timber', -1.35, top + 0.6, 0, 0.08, 0.08, 2.8);
  // Its ladder, on the camp side.
  for (const su of [-0.3, 0.3]) b.box('raw_timber', su, top / 2, 1.9, 0.07, top + 0.4, 0.07, { x: -0.18 });
  for (let k = 0.4; k < top; k += 0.45) b.box('raw_timber', 0, k, 1.9 - k * 0.18, 0.66, 0.05, 0.05);

  // Stores: crates and kegs against the stakes.
  for (let k = 0; k < 6; k++) {
    const a = Math.PI * (0.55 + rand() * 0.9) * (rand() < 0.5 ? 1 : -1), r = R - 1.6;
    place(b, site, Math.sin(a) * r, Math.cos(a) * r, a);
    if (rand() < 0.5) {
      const s = 0.7 + rand() * 0.4;
      b.box('raw_timber', 0, s / 2, 0, s, s, s);
      b.solid(0, s / 2, 0, s, s, s);
    } else {
      b.cylinder('charred_timber_beams', 0, 0.45, 0, 0.36, 0.32, 0.9, 10);
      b.solid(0, 0.45, 0, 0.7, 0.9, 0.7);
    }
  }
}

/** The stump of an old watch post: a round stone tower burnt out and broken, its fallen stones and beams round it. */
function burntWatch(b: WorldBuilder, site: IsleSite): void {
  const rand = rng(site.seed);
  const { ground } = frameOf(site);
  // Founded on the lowest ground under its ring, so no side floats.
  let low = Infinity;
  for (let k = 0; k < 12; k++) { const a = (k / 12) * Math.PI * 2; low = Math.min(low, ground(Math.sin(a) * 5, Math.cos(a) * 5)); }
  const g0 = ground(0, 0), base = low - 0.4;
  const R = 4.6, segs = 22, course = 0.55;
  for (let k = 0; k < segs; k++) {
    const a = (k / segs) * Math.PI * 2;
    // The doorway faces the site's yaw; the rest stands to a broken edge.
    if (Math.abs(Math.atan2(Math.sin(a), Math.cos(a))) < 0.2) continue;
    const u = Math.sin(a) * R, v = Math.cos(a) * R;
    // Each stretch of wall on its own frame, its x along the ring, heights measured from the ground under it.
    place(b, site, u, v, a);
    const here = ground(u, v), y0 = base - here, top = g0 + 1.5 + Math.abs(Math.sin(a * 1.7 + site.seed)) * 6 * (0.6 + rand() * 0.4) - here;
    for (let y = y0; y < top; y += course) {
      const h = Math.min(course, top - y);
      b.box('ashlar_stone_blocks', 0, y + h / 2, 0, 1.38, h - 0.02, 0.9);
    }
    b.box('cooled_lava_crust', 0, top - 0.2, 0, 1.3, 0.06, 0.85);
    b.solid(0, (y0 + top) / 2, 0, 1.38, top - y0, 0.9);
  }
  // Inside: the burnt floor and the charred joists that fell through it.
  place(b, site, 0, 0, 0);
  b.cylinder('ash_cinder_ground', 0, 0.05, 0, R - 0.5, R - 0.5, 0.1, 20);
  for (let k = 0; k < 4; k++) b.box('charred_timber_beams', (rand() - 0.5) * 3, 0.35 + k * 0.12, (rand() - 0.5) * 3, 0.3, 0.25, 5.5, { y: rand() * 3, x: (rand() - 0.5) * 0.4 });
  // A cold beacon cage on a stone plinth beside it.
  place(b, site, 7, 2, 0);
  b.box('ashlar_stone_blocks', 0, 0.6, 0, 1.4, 1.2, 1.4);
  b.box('blackened_rusted_iron', 0, 1.6, 0, 1.0, 0.06, 1.0);
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box('blackened_rusted_iron', su * 0.45, 1.95, sv * 0.45, 0.05, 0.7, 0.05);
  b.box('charred_timber_beams', 0, 1.75, 0, 0.7, 0.25, 0.7);
  b.solid(0, 1.1, 0, 1.4, 2.2, 1.4);
  // Fallen stones round its foot.
  for (let k = 0; k < 14; k++) {
    const a = rand() * Math.PI * 2, r = R + 1 + rand() * 5;
    place(b, site, Math.sin(a) * r, Math.cos(a) * r, rand() * 3);
    b.box('ashlar_stone_blocks', 0, 0.2, 0, 1.2, 0.5, 0.8, { x: (rand() - 0.5) * 0.5, z: (rand() - 0.5) * 0.5 });
  }
}

/** A trading hull run up on the beach and left: keel, ribs, what planking still holds, the mast fallen beside it. */
function wreck(b: WorldBuilder, site: IsleSite): void {
  const rand = rng(site.seed);
  place(b, site, 0, 0, 0, 0.8);
  const L = 20, stations = 11;
  b.box('charred_timber_beams', 0, 0.2, 0, 0.5, 0.5, L);
  b.box('charred_timber_beams', 0, 2.4, L / 2 + 0.6, 0.4, 4.6, 0.4, { x: 0.35 });
  b.solid(0, 0.3, 0, 0.6, 0.6, L);
  // The ribs: each side a curve from the keel up and out to the gunwale, tallest amidships.
  const ribPoints = (t: number): Array<[number, number]> => {
    const w = 3.4 * Math.pow(Math.sin(Math.PI * (0.06 + 0.88 * t)), 0.6);
    return [[0, 0.2], [w * 0.75, 0.8], [w, 2.0], [w * 0.94, 3.1]];
  };
  for (let i = 0; i < stations; i++) {
    const t = i / (stations - 1), z = -L / 2 + 1 + t * (L - 2);
    const pts = ribPoints(t);
    for (const side of [-1, 1]) {
      // Some ribs broken off short on the seaward side.
      const keep = side > 0 && rand() < 0.35 ? 2 : 3;
      for (let k = 0; k < keep; k++) {
        const [x0, y0] = pts[k]!, [x1, y1] = pts[k + 1]!;
        const dx = (x1 - x0) * side, dy = y1 - y0, len = Math.hypot(dx, dy);
        b.box('charred_timber_beams', ((x0 + x1) / 2) * side, (y0 + y1) / 2, z, 0.22, len + 0.1, 0.26, { z: Math.atan2(-dx, dy) });
      }
    }
  }
  // Planking left on the landward side's lower strakes, in runs with gaps.
  for (let strake = 0; strake < 3; strake++) {
    for (let i = 0; i < stations - 1; i++) {
      if (rand() < 0.3) continue;
      const t = (i + 0.5) / (stations - 1), z = -L / 2 + 1 + t * (L - 2);
      const pts = ribPoints(t), [x0, y0] = pts[strake === 2 ? 1 : 0]!, [x1, y1] = pts[strake === 2 ? 2 : 1]!;
      const f = strake === 1 ? 0.5 : strake === 0 ? 0.25 : 0.5;
      const x = -(x0 + (x1 - x0) * f) - 0.12, y = y0 + (y1 - y0) * f;
      b.box('raw_timber', x, y, z, 0.08, 0.45, (L - 2) / (stations - 1) + 0.05, { z: Math.atan2(x1 - x0, y1 - y0) });
    }
  }
  // Walls for the hull: the two sides, low enough to climb in over.
  for (const side of [-1, 1]) b.solid(side * 2.9, 1.2, 0, 0.6, 2.4, L * 0.8);
  // The mast, fallen across the sand, and its torn sail.
  place(b, site, 4.5, -2, 1.25, 0.1);
  b.box('charred_timber_beams', 0, 0.3, 0, 0.5, 0.5, 14);
  b.solid(0, 0.3, 0, 0.55, 0.6, 14);
  b.box(CANVAS, 1.8, 0.08, -2, 3.2, 0.04, 6, { y: 0.2, z: 0.05 });
  // Driftwood and spilled cargo on the sand.
  for (let k = 0; k < 7; k++) {
    const a = rand() * Math.PI * 2, r = 6 + rand() * 9;
    place(b, site, Math.sin(a) * r, Math.cos(a) * r, rand() * 6);
    if (k < 3) b.box('raw_timber', 0, 0.3, 0, 0.8, 0.6, 0.8, { z: (rand() - 0.5) * 0.6 });
    else b.box('charred_timber_beams', 0, 0.1, 0, 0.18, 0.18, 2 + rand() * 3);
  }
}
