import { seeded, type WorldBuilder } from './builder.js';
import { COACH_STOPS } from '../../../shared/src/net/coach.js';
import { homeAnchor, type HomeNation, type HomeTown } from '../../../shared/src/world/home/hometowns.js';
import { allbornStones } from './allborn-stones.js';
import { coachCarriage } from './coach-carriage.js';
import type { Surface } from './materials.js';
import { roof } from './roofs.js';
import { withHouseForm, brazier, hall, marketStall, noticeBoard, registrarDesk, townHouse, well, type Rank } from './style-kit.js';
import { clutter, lampPost, lanternString, paperLantern, parkedCart, paveStreet, streetMarket, timberStack, type Strip } from './street.js';
import { bench, planter } from './walls.js';
import { NATION_SWAP, nationHouseForm } from './nation-style.js';
import { crag, cragRow } from './crags.js';

/**
 * The home towns of AQUES, TERRA and AURA, each on its own street plan (shared/src/world/home/hometowns.ts places
 * every street, gate and anchor), built from the same kit as Sindr and Chromara: town-house fronts, curved tiled
 * roofs, patterned paving, lamp posts and lantern strings, the scanned props.
 *
 * Every town gets the same bones from its plan: its streets paved, its walls with a gatehouse at each gate, the
 * arrival, the master's post, the square and notice board, the counting house, the market, the arch and the post
 * coach; then houses fill every street front, two and three deep, with yards between. What makes each its nation's
 * (docs/LORE.md) is built over that:
 *
 * - Keld, AQUES (a river delta of stilt houses and canals, the healers): the tidal basin and pier at the arrival, the
 *   Grand Canal along the south of Quay Street with three bridges, the stilt quarter over the water beyond it, and the
 *   House of Mending by the Mending Gate.
 * - Rauk, TERRA (a canyon fortress cut into ochre cliffs, the richest nation): the north cliff the Depository is cut
 *   into, rock rising over every wall, Anvil Row's open forges from the Basalt Altar to the Forum, the terrace quarter.
 * - Hjall, AURA (high cliffs, wind towers and rope bridges): the great tower over the Gull Court, wind towers round the
 *   town with rope bridges strung between them, the Kite Market's kites, and a low parapet where the town meets the drop.
 */

const WALL_H = 8;
const WALL_T = 3;
const EAST = Math.PI / 2, WEST = -Math.PI / 2;

interface Style {
  wall: Surface; band: Surface; cap: Surface; cloth: Surface; timber: Surface; heart: Surface; ground: Surface;
  tile: 'roof_tile_red' | 'roof_tile_charcoal';
  ranks: Rank[];
  street: Strip[];
  lane: Strip[];
  wet: number;
}

const STYLES: Record<HomeNation, Style> = {
  AQUES: {
    wall: 'ashlar_stone_blocks', band: 'indigo_cloth', cap: 'pale_stone', cloth: 'indigo_cloth', timber: 'raw_timber',
    heart: 'worn_flagstones', ground: 'worn_flagstones', tile: 'roof_tile_charcoal', ranks: ['merchant', 'common', 'merchant', 'guild', 'common'],
    street: [{ w: 1.4, surface: 'river_cobbles' }, { w: 1, surface: 'basalt_cobblestone' }, { w: 5.2, surface: 'worn_flagstones' },
      { w: 1, surface: 'basalt_cobblestone' }, { w: 1.4, surface: 'river_cobbles' }],
    lane: [{ w: 0.8, surface: 'basalt_cobblestone' }, { w: 2.4, surface: 'river_cobbles' }, { w: 0.8, surface: 'basalt_cobblestone' }],
    wet: 0.6,
  },
  TERRA: {
    wall: 'basalt_rock_face', band: 'terracotta', cap: 'ashlar_stone_blocks', cloth: 'terracotta', timber: 'charred_timber_beams',
    heart: 'worn_flagstones', ground: 'ochre_dirt', tile: 'roof_tile_red', ranks: ['common', 'merchant', 'guild', 'merchant', 'noble'],
    street: [{ w: 1.6, surface: 'ochre_dirt' }, { w: 0.9, surface: 'river_cobbles' }, { w: 5, surface: 'worn_flagstones' },
      { w: 0.9, surface: 'river_cobbles' }, { w: 1.6, surface: 'ochre_dirt' }],
    lane: [{ w: 0.8, surface: 'river_cobbles' }, { w: 2.4, surface: 'ochre_dirt' }, { w: 0.8, surface: 'river_cobbles' }],
    wet: 0.15,
  },
  AURA: {
    wall: 'pale_stone', band: 'lime_plaster', cap: 'pale_stone', cloth: 'aura_cloth', timber: 'raw_timber',
    heart: 'limestone_flags', ground: 'limestone_flags', tile: 'roof_tile_charcoal', ranks: ['merchant', 'common', 'guild', 'merchant', 'common', 'noble'],
    street: [{ w: 1.4, surface: 'limestone_flags' }, { w: 0.9, surface: 'river_cobbles' }, { w: 5.4, surface: 'limestone_flags' },
      { w: 0.9, surface: 'river_cobbles' }, { w: 1.4, surface: 'limestone_flags' }],
    lane: [{ w: 0.8, surface: 'river_cobbles' }, { w: 2.4, surface: 'limestone_flags' }, { w: 0.8, surface: 'river_cobbles' }],
    wet: 0.2,
  },
};

// --- The plan's free ground -----------------------------------------------------------------------------------------

interface Rect { x0: number; x1: number; z0: number; z1: number }

/** What is already taken inside the walls: streets, anchors, nation features, houses. Houses fill the rest. */
class Ground {
  private readonly taken: Rect[] = [];
  /** Where the town's floor is cut away to show water below it: canals, basins, the shallows under stilts. */
  readonly holes: Rect[] = [];
  constructor(private readonly inner: Rect) {}

  take(r: Rect, pad = 0): void { this.taken.push({ x0: r.x0 - pad, x1: r.x1 + pad, z0: r.z0 - pad, z1: r.z1 + pad }); }
  takeCircle(x: number, z: number, r: number): void { this.take({ x0: x - r, x1: x + r, z0: z - r, z1: z + r }); }
  free(r: Rect): boolean {
    if (r.x0 < this.inner.x0 || r.x1 > this.inner.x1 || r.z0 < this.inner.z0 || r.z1 > this.inner.z1) return false;
    return !this.taken.some((t) => r.x0 < t.x1 && r.x1 > t.x0 && r.z0 < t.z1 && r.z1 > t.z0);
  }
}

/** A delta canal's levels under the quay: the water's surface and its bed. */
const CANAL = { water: -1.0, bed: -2.1 };

const rect = (x: number, z: number, w: number, d: number): Rect => ({ x0: x - w / 2, x1: x + w / 2, z0: z - d / 2, z1: z + d / 2 });

// --- Bones ----------------------------------------------------------------------------------------------------------

function ground(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0 + 2 * WALL_T, d = z1 - z0 + 2 * WALL_T;
  b.at(0, 0, 0);
  b.solid(cx, -0.5, cz, w, 1, d);
  for (const st of town.streets) {
    const long = st.x1 - st.x0 >= st.z1 - st.z0;
    const width = long ? st.z1 - st.z0 : st.x1 - st.x0;
    const square = Math.min(st.x1 - st.x0, st.z1 - st.z0) > 14;
    if (square) {
      b.box('river_cobbles', (st.x0 + st.x1) / 2, 0.012, (st.z0 + st.z1) / 2, st.x1 - st.x0, 0.03, st.z1 - st.z0);
      b.box(s.heart, (st.x0 + st.x1) / 2, 0.018, (st.z0 + st.z1) / 2, st.x1 - st.x0 - 2, 0.03, st.z1 - st.z0 - 2);
    } else {
      const strips = width >= 8 ? s.street : s.lane;
      const total = strips.reduce((n, p) => n + p.w, 0);
      const scaled = strips.map((p) => ({ ...p, w: (p.w * width) / total }));
      if (long) paveStreet(b, { x0: st.x0, z0: (st.z0 + st.z1) / 2, x1: st.x1, z1: (st.z0 + st.z1) / 2, y: 0.012, strips: scaled, crossEvery: 9, wet: s.wet }, rand);
      else paveStreet(b, { x0: (st.x0 + st.x1) / 2, z0: st.z0, x1: (st.x0 + st.x1) / 2, z1: st.z1, y: 0.014, strips: scaled, crossEvery: 9, wet: s.wet * 0.6 }, rand);
    }
    g.take(st);
  }
  // The square: a ring of cobbles round paving of the town's stone, a well at its heart.
  const sq = homeAnchor(town, 'square');
  const r = sq.reach + 1.5;
  b.cylinder('river_cobbles', sq.x, 0.02, sq.z, r + 0.9, r + 0.9, 0.04, 56);
  b.cylinder(s.heart, sq.x, 0.026, sq.z, r, r, 0.04, 56);
  b.cylinder('basalt_cobblestone', sq.x, 0.032, sq.z, 4.6, 4.6, 0.04, 32);
  well(b, sq.x, sq.z, 0);
  g.takeCircle(sq.x, sq.z, r + 1);
  // The first walk stays open all the way.
  for (let i = 0; i < town.route.length - 1; i++) {
    const a = town.route[i]!, c = town.route[i + 1]!;
    g.take({ x0: Math.min(a.x, c.x) - 3.5, x1: Math.max(a.x, c.x) + 3.5, z0: Math.min(a.z, c.z) - 3.5, z1: Math.max(a.z, c.z) + 3.5 });
  }
}

/** The town's floor, a slab of its ground stone, cut round every hole the plan left for water. */
function floor(b: WorldBuilder, town: HomeTown, s: Style, holes: Rect[]): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const r = { x0: x0 - WALL_T, x1: x1 + WALL_T, z0: z0 - WALL_T, z1: z1 + WALL_T };
  const xs = [...new Set([r.x0, r.x1, ...holes.flatMap((h) => [h.x0, h.x1])])].filter((v) => v >= r.x0 && v <= r.x1).sort((p, q) => p - q);
  const zs = [...new Set([r.z0, r.z1, ...holes.flatMap((h) => [h.z0, h.z1])])].filter((v) => v >= r.z0 && v <= r.z1).sort((p, q) => p - q);
  for (let j = 0; j < zs.length - 1; j++) {
    const za = zs[j]!, zb = zs[j + 1]!;
    let run: number | null = null;
    for (let i = 0; i <= xs.length - 1; i++) {
      const xa = xs[i]!, xb = xs[i + 1];
      const open = xb !== undefined && !holes.some((h) => (xa + xb) / 2 > h.x0 && (xa + xb) / 2 < h.x1 && (za + zb) / 2 > h.z0 && (za + zb) / 2 < h.z1);
      if (open && run === null) run = xa;
      if (!open && run !== null) { b.box(s.ground, (run + xa) / 2, -0.05, (za + zb) / 2, xa - run, 0.1, zb - za); run = null; }
    }
  }
}

/** A run of the town wall centred (x, z), sx by sz, in the nation's stone; `h` lower for a parapet. */
function wallRun(b: WorldBuilder, s: Style, x: number, z: number, sx: number, sz: number, h = WALL_H): void {
  const long = sx > sz, len = long ? sx : sz, thick = long ? sz : sx;
  if (len < 0.5) return;
  b.at(x, z, long ? Math.PI / 2 : 0);
  b.box('basalt_rock_face', 0, 0.6, 0, thick + 0.5, 1.2, len);
  b.box(s.wall, 0, h / 2, 0, thick, h, len);
  if (h >= 4) b.box(s.band, 0, h - 0.5, 0, thick + 0.12, 0.45, len);
  b.box(s.cap, 0, h + 0.05, 0, thick + 0.4, 0.12, len);
  if (h >= 4) for (let t = -len / 2 + 1.5; t < len / 2 - 0.8; t += 3.4) b.box(s.wall, 0, h + 0.65, t, thick, 1.1, 1.5);
  for (const side of [-1, 1]) b.ao([side * (thick / 2 + 0.26), 0.02, -len / 2], [side * (thick / 2 + 0.26), 0.02, len / 2], [side * 1.4, 0, 0], 0.6);
  b.solid(0, Math.max(h, 2.4) / 2, 0, thick, Math.max(h, 2.4), len);
  b.at(0, 0, 0);
}

/** A tower of the wall at (x, z), under the town's roof. */
function tower(b: WorldBuilder, s: Style, x: number, z: number, rand: () => number, size = 6, height = 11, trim = false): void {
  b.at(x, z, 0);
  b.box('basalt_rock_face', 0, 0.8, 0, size + 0.6, 1.6, size + 0.6);
  b.box(s.wall, 0, height / 2, 0, size, height, size);
  b.box(s.band, 0, height + 0.1, 0, size + 0.2, 0.3, size + 0.2);
  for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) b.box('window', fx * (size / 2 - 0.02), height - 1.4, fz * (size / 2 - 0.02), fx ? 0.04 : 0.8, 1.1, fz ? 0.04 : 0.8);
  roof(b, { w: size + 0.2, d: size + 0.2, base: height + 0.2, pitch: 0.62, overhang: 0.9, curve: 0.22, cornerLift: 0.3, gableRatio: 0.5, tile: s.tile, trim }, rand);
  b.solid(0, height / 2, 0, size, height, size);
  b.at(0, 0, 0);
}

/** The walls, cut at each gate; a gatehouse over every gate; towers at the corners. Hjall's drop side is a parapet. */
function walls(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const sides = { n: { a: x0 - WALL_T, b: x1 + WALL_T }, s: { a: x0 - WALL_T, b: x1 + WALL_T }, w: { a: z0, b: z1 }, e: { a: z0, b: z1 } } as const;
  for (const side of ['n', 's', 'w', 'e'] as const) {
    const gaps = town.gates.filter((q) => q.side === side).map((q) => [q.at - q.width / 2 - 2.2, q.at + q.width / 2 + 2.2] as const).sort((p, q) => p[0] - q[0]);
    let from: number = sides[side].a;
    const parapet = town.nation === 'AURA' && side === 's';
    const run = (a: number, c: number): void => {
      if (c - a < 0.5) return;
      const m = (a + c) / 2, len = c - a;
      if (side === 'n') wallRun(b, s, m, z0 - WALL_T / 2, len, WALL_T, parapet ? 1.1 : WALL_H);
      else if (side === 's') wallRun(b, s, m, z1 + WALL_T / 2, len, WALL_T, parapet ? 1.1 : WALL_H);
      else if (side === 'w') wallRun(b, s, x0 - WALL_T / 2, m, WALL_T, len);
      else wallRun(b, s, x1 + WALL_T / 2, m, WALL_T, len);
    };
    for (const [ga, gb] of gaps) { run(from, ga); from = gb; }
    run(from, sides[side].b);
  }
  for (const gate of town.gates) gatehouse(b, town, s, gate, rand);
  for (const [tx, tz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
    if (town.nation === 'AURA' && tz === z1) continue;
    tower(b, s, tx + (tx === x0 ? -WALL_T / 2 : WALL_T / 2), tz + (tz === z0 ? -WALL_T / 2 : WALL_T / 2), rand, 6, 11, town.nation === 'AURA');
  }
}

/** Twin towers either side of a gate's gap, a roofed span over it, its leaves swung open, the gate's name board. */
function gatehouse(b: WorldBuilder, town: HomeTown, s: Style, gate: HomeTown['gates'][number], rand: () => number): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const [cx, cz, yaw] = gate.side === 'n' ? [gate.at, z0 - WALL_T / 2, 0] : gate.side === 's' ? [gate.at, z1 + WALL_T / 2, Math.PI]
    : gate.side === 'w' ? [x0 - WALL_T / 2, gate.at, WEST] : [x1 + WALL_T / 2, gate.at, EAST];
  const half = gate.width / 2 + 1.1;
  b.at(cx, cz, yaw);
  for (const side of [-1, 1]) {
    b.box('basalt_rock_face', side * (half + 0.6), 0.8, 0, 3.4, 1.6, 4.4);
    b.box(s.wall, side * (half + 0.6), 5.5, 0, 2.6, 11, 4);
    b.box(s.band, side * (half + 0.6), 9.2, 0, 2.7, 0.4, 4.1);
    b.solid(side * (half + 0.6), 5.5, 0, 2.6, 11, 4);
    // The leaves, swung back against the gate's flanks.
    b.box(s.timber, side * (half - 0.5), 2.8, 1.6 + gate.width / 4, 0.3, 5.4, gate.width / 2 - 0.4);
    b.box('blackened_rusted_iron', side * (half - 0.32), 1.4, 1.6 + gate.width / 4, 0.06, 0.25, gate.width / 2 - 0.6);
    b.box('blackened_rusted_iron', side * (half - 0.32), 4.2, 1.6 + gate.width / 4, 0.06, 0.25, gate.width / 2 - 0.6);
  }
  b.box(s.wall, 0, 9.6, 0, half * 2 + 3.6, 2.6, 4);
  b.box(s.band, 0, 8.4, 0, half * 2, 0.3, 4.1);
  b.box('paper', 0, 9.7, 2.03, 3.4, 0.8, 0.03);
  b.box('gold_trim', 0, 9.7, 2.02, 3.6, 0.95, 0.02);
  b.solid(0, 9.6, 0, half * 2 + 3.6, 2.6, 4);
  roof(b, { w: half * 2 + 5, d: 5.4, base: 10.9, pitch: 0.6, overhang: 1.1, curve: 0.24, cornerLift: 0.36, gableRatio: 0.5, tile: s.tile, trim: true }, rand);
  b.at(0, 0, 0);
  b.inside(0, 0, 0, 0, () => {
    b.at(cx, cz, yaw);
    for (const side of [-1, 1]) paperLantern(b, side * (half - 0.4), 7.6, 2.4, 0.3);
    b.post('guard', half - 1.4, 3.6, Math.PI, 0, 'always');
    b.at(0, 0, 0);
  });
}

function arrival(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const a = homeAnchor(town, 'arrival');
  g.takeCircle(a.x, a.z, 9);
  if (town.nation === 'AQUES') {
    // The Tidal Pier: a timber pier from the west wall over the tidal basin, the newcomer's landing at its head.
    const { x0 } = town.bounds;
    const bx = (x0 + a.x + 6) / 2, bw = a.x + 6 - x0;
    for (const side of [-1, 1]) {
      const zc = side * 11, len = 16;
      b.box('fresh_water', bx, CANAL.water, zc, bw - 0.6, 0.02, len - 0.8);
      b.box('river_cobbles', bx, CANAL.bed, zc, bw - 0.6, 0.04, len - 0.8);
      g.holes.push(rect(bx, zc, bw - 0.6, len - 0.8));
      g.take(rect(bx, zc, bw + 1, len + 1.6));
      // Quay walls round the basin, from its bed to the kerb.
      b.box('ashlar_stone_blocks', bx, (CANAL.bed + 0.7) / 2, side * 3.2, bw, 0.7 - CANAL.bed, 0.8);
      b.box('wet', bx, CANAL.water + 0.22, side * 3.2 + side * 0.41, bw, 0.44, 0.02);
      b.box('wet', bx, CANAL.water + 0.22, side * 19.2 - side * 0.41, bw, 0.44, 0.02);
      b.box(s.cap, bx, 0.73, side * 3.2, bw + 0.2, 0.06, 0.95);
      b.box('ashlar_stone_blocks', bx, (CANAL.bed + 0.7) / 2, side * 19.2, bw, 0.7 - CANAL.bed, 0.8);
      b.box('ashlar_stone_blocks', a.x + 6, (CANAL.bed + 0.7) / 2, zc, 0.8, 0.7 - CANAL.bed, len);
      b.solid(bx, CANAL.water - 0.2, zc, bw, 0.4, len);
      b.solid(bx, 0.6, zc, bw + 0.8, 1.2, len + 1.6);
      for (let px = x0 + 2; px < a.x + 5; px += 4) b.cylinder(s.timber, px, (CANAL.bed + 1.3) / 2, side * 3.8, 0.13, 0.15, 1.3 - CANAL.bed, 8);
    }
    b.box(s.timber, bx, 0.12, 0, bw, 0.14, 6.2);
    b.podium(a.x + 2, 0, 5, 6, 0.3);
    for (const z of [-2.6, 2.6]) b.cylinder('blackened_rusted_iron', a.x - 2, 0.45, z, 0.22, 0.28, 0.9, 10);
    // A skiff tied at the pier.
    b.at(a.x - 6, 8, 0.15);
    b.box(s.timber, 0, CANAL.water + 0.1, 0, 1.5, 0.35, 5);
    b.box(s.timber, 0, CANAL.water + 0.3, 0, 1.2, 0.08, 0.2);
    b.at(0, 0, 0);
    b.post('porter', a.x + 3, -2.6, EAST);
  } else if (town.nation === 'TERRA') {
    // The Basalt Altar: a stepped basalt block with an ochre cloth over it and braziers at its corners.
    b.podium(a.x, a.z, 7, 7, 0.6, 3);
    b.box('basalt_rock_face', a.x, 0.6 + 0.8, a.z + 1, 2.6, 1.6, 1.8);
    b.box('terracotta', a.x, 0.6 + 1.62, a.z + 1, 2.8, 0.06, 1.0);
    b.solid(a.x, 1.4, a.z + 1, 2.6, 1.6, 1.8);
    for (const [dx, dz] of [[-2.9, -2.9], [2.9, -2.9], [-2.9, 2.9], [2.9, 2.9]] as const) brazier(b, a.x + dx, a.z + dz, 0.6);
  } else {
    // The Wind Terrace: a raised pale floor at the town's edge, a vane on a mast, open to the sky and the drop.
    b.box('pale_stone', a.x, 0.15, a.z, 16, 0.3, 12);
    b.solid(a.x, 0.15, a.z, 16, 0.3, 12);
    b.box('lime_plaster', a.x, 0.32, a.z - 6, 16, 0.04, 0.4);
    b.cylinder(s.timber, a.x - 6, 4.4, a.z + 3, 0.14, 0.18, 8, 10);
    b.box('indigo_cloth', a.x - 6, 7.2, a.z + 4, 0.04, 1.4, 2.0);
    for (let v = 0; v < 4; v++) b.box('lime_plaster', a.x - 6, 8.4, a.z + 3, 0.5, 3.2, 0.06, { z: (v * Math.PI) / 4 });
  }
  lampPost(b, a.x + (town.nation === 'AQUES' ? 4 : -5), a.z + (town.nation === 'AQUES' ? -6 : -6), 0, 0);
  lampPost(b, a.x + (town.nation === 'AQUES' ? 4 : 5), a.z + (town.nation === 'AQUES' ? 6 : -6), 0, Math.PI);
  void rand;
}

function masterPost(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const m = homeAnchor(town, 'master_post');
  g.takeCircle(m.x, m.z, 6);
  // Where the master stands to meet newcomers: a mat of the town's stone, two braziers and a weapon rack behind.
  b.at(m.x, m.z, m.yaw);
  b.box('pale_stone', 0, 0.03, 0, 4.6, 0.06, 4.6);
  b.at(0, 0, 0);
  const back = (d: number, side: number): [number, number] => [m.x - Math.sin(m.yaw) * d + Math.cos(m.yaw) * side, m.z - Math.cos(m.yaw) * d - Math.sin(m.yaw) * side];
  for (const side of [-2.6, 2.6]) { const [x, z] = back(2.4, side); brazier(b, x, z, 0); }
  const [rx, rz] = back(3.6, 0);
  b.at(rx, rz, m.yaw);
  for (const sx of [-1.2, 1.2]) { b.box(s.timber, sx, 0.9, 0, 0.14, 1.8, 0.14); b.solid(sx, 0.9, 0, 0.2, 1.8, 0.2); }
  for (const y of [0.7, 1.5]) b.box(s.timber, 0, y, 0, 2.6, 0.1, 0.1);
  for (let i = -3; i <= 3; i++) b.box('blackened_rusted_iron', i * 0.32, 1.1, 0.06, 0.05, 1.6, 0.05, { z: 0.12 });
  b.at(0, 0, 0);
  const [px, pz] = back(1.5, 4.4);
  planter(b, px, 0, pz, 0.45, rand);
}

function countingHouse(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const a = homeAnchor(town, 'counting_house');
  const cz = a.door!.z - 7.5;
  hall(b, a.x, cz, 0, 0, 12, 8, 0.8, rand);
  b.box('gold_trim', a.x, 0.8 + 3.7, cz + 3.23, 3.2, 0.75, 0.03);
  b.box('paper', a.x, 0.8 + 3.7, cz + 3.26, 3.0, 0.6, 0.03);
  b.box(s.band, a.x, 0.8 + 4.25, cz + 3.24, 12.1, 0.2, 0.04);
  lampPost(b, a.x - 5, a.door!.z - 0.6, 0, 0);
  lampPost(b, a.x + 5, a.door!.z - 0.6, 0, 0);
  b.post('guard', a.x - 3.2, a.door!.z + 0.6, 0, 0, 'always');
  g.take({ x0: a.x - 9, x1: a.x + 9, z0: cz - 7, z1: a.door!.z + 4 });
}

function market(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const m = homeAnchor(town, 'market');
  const st = homeAnchor(town, 'stall_home');
  const z = st.keeper!.z + 0.2;
  g.takeCircle(m.x, m.z, m.reach);
  b.box('river_cobbles', m.x, 0.016, m.z, m.reach * 1.7, 0.03, m.reach * 1.5);
  // The town's own merchant: the stall that trades, its keeper on the anchor's keeper spot.
  marketStall(b, st.keeper!.x, z, 0, Math.PI, rand, s.cloth);
  b.at(st.keeper!.x, z, Math.PI);
  b.box('gold_trim', 0, 2.62, 2.04, 5.2, 0.06, 0.03);
  b.at(0, 0, 0);
  // Two rows of stalls facing each other across the market, keepers behind, buyers between.
  const rows: Array<[number, number]> = [[st.keeper!.z + 0.2, Math.PI], [st.keeper!.z - 7.2, 0]];
  for (const [rz, yaw] of rows) {
    for (let dx = -m.reach + 3; dx <= m.reach - 3; dx += 6.2) {
      const x = m.x + dx;
      if (Math.abs(x - st.keeper!.x) < 5.5 && rz === rows[0]![0]) continue;
      marketStall(b, x, rz, 0, yaw, rand, rand() < 0.5 ? s.cloth : 'indigo_cloth');
      b.post('keeper', x, rz + (yaw === 0 ? -1.4 : 1.4), yaw, 0);
    }
  }
  for (let dx = -m.reach + 4; dx <= m.reach - 4; dx += 8) lanternString(b, [m.x + dx, 5.0, rows[1]![0]], [m.x + dx + 3, 5.0, rows[0]![0]], 6);
  timberStack(b, m.x + m.reach - 2, m.z - m.reach + 3, 0, rand);
  parkedCart(b, m.x - m.reach + 3, m.z + m.reach - 3, 0, 0.3, rand);
  b.post('porter', m.x - m.reach + 5, m.z, EAST, 0);
  b.post('porter', m.x + m.reach - 5, m.z + 1.5, WEST, 0);
}

function arch(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const a = homeAnchor(town, 'east_arch');
  g.take(rect(a.x, a.z, 8, 22));
  b.at(a.x, a.z, 0);
  for (const side of [-1, 1]) {
    b.box('basalt_rock_face', 0, 0.6, side * 6.5, 3.4, 1.2, 3.4);
    b.box(s.wall, 0, 4.6, side * 6.5, 2.8, 8.2, 2.8);
    b.box(s.band, 0, 3, side * 6.5, 2.86, 0.45, 2.86);
    b.solid(0, 4.5, side * 6.5, 3.4, 9, 3.4);
  }
  b.box(s.wall, 0, 9.4, 0, 3.2, 1.8, 15.8);
  b.box(s.band, 0, 8.4, 0, 2.8, 0.3, 10.4);
  for (const sx of [-1, 1]) b.box('paper', sx * 1.62, 9.4, 0, 0.04, 0.9, 4.2);
  roof(b, { w: 4.8, d: 17.6, base: 10.3, pitch: 0.6, overhang: 1.2, curve: 0.24, cornerLift: 0.36, gableRatio: 0.5, tile: s.tile, trim: true }, rand);
  b.at(0, 0, 0);
  for (const z of [-3.2, 0, 3.2]) paperLantern(b, a.x, 7.4, a.z + z, 0.3);
  b.post('guard', a.x - 3, a.z - 4.8, WEST, 0, 'always');
  b.post('guard', a.x - 3, a.z + 4.8, WEST, 0, 'always');
}

/**
 * The Lord's registrar at the east arch: the same desk as at Sindr's West Gate, on the street's north edge, facing
 * the newcomer walking up from their master. A lamp beside it and a guard of the arch watch over the book.
 */
function registrar(b: WorldBuilder, town: HomeTown, g: Ground): void {
  const d = homeAnchor(town, 'registrar_desk');
  g.take(rect(d.x, d.z + 1.4, 5, 5.4));
  registrarDesk(b, d.x, d.z, d.y, d.yaw);
  lampPost(b, d.x + 2.1, d.z - 1.3, 0, Math.PI);
  b.post('guard', d.x - 2.2, d.z - 0.6, Math.PI, 0, 'always');
}

function coach(b: WorldBuilder, town: HomeTown, rand: () => number, g: Ground): void {
  const stop = COACH_STOPS[town.zone];
  g.take(rect(stop.x, stop.z, 24, 24));
  b.box('river_cobbles', stop.x, 0.035, stop.z, 18, 0.07, 20);
  coachCarriage(b, stop.x + 1, stop.z - 4.6);
  // A coachman's shelter, the fare board and a brazier.
  b.at(stop.x + 3, stop.z + 7.5, Math.PI);
  for (const sx of [-2.4, 2.4]) { b.box('charred_timber_beams', sx, 1.4, -0.9, 0.18, 2.8, 0.18); b.solid(sx, 1.4, -0.9, 0.25, 2.8, 0.25); }
  b.box('ashlar_stone_blocks', 0, 1.2, 0.9, 5.2, 2.4, 0.4);
  b.box('charred_timber_beams', 0, 0.45, 0, 4.4, 0.12, 0.6);
  b.solid(0, 1.2, 0.9, 5.2, 2.4, 0.4);
  roof(b, { w: 5.6, d: 2.6, base: 2.8, pitch: 0.5, overhang: 0.6, curve: 0.18, cornerLift: 0.12, gableRatio: 0.45, tile: 'roof_tile_charcoal', trim: false }, rand);
  b.at(0, 0, 0);
  noticeBoard(b, stop.x - 6, stop.z + 6, 0, Math.PI, rand);
  brazier(b, stop.x - 4, stop.z - 8, 0);
  lampPost(b, stop.x - 8, stop.z - 6.4, 0, 0);
  lampPost(b, stop.x - 8, stop.z + 6.4, 0, Math.PI);
  b.post('porter', stop.x - 3, stop.z + 4, Math.PI, 0);
}

// --- Houses on every street front -------------------------------------------------------------------------------

/**
 * Houses along both fronts of every street, the first row facing it, then rows behind facing the same way across a
 * narrow alley, until the ground runs out. Shops on the main streets, homes behind, a forge or two where the nation
 * works metal.
 */
function fronts(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground, forges: Rect[]): void {
  const streets = [...town.streets].sort((p, q) => Math.max(q.x1 - q.x0, q.z1 - q.z0) - Math.max(p.x1 - p.x0, p.z1 - p.z0));
  let n = 0;
  // Every street's front row first, so a long street's back rows never take a cross street's frontage.
  for (let row = 0; row < 6; row++) for (const st of streets) {
    const long = st.x1 - st.x0 >= st.z1 - st.z0;
    const main = Math.min(st.x1 - st.x0, st.z1 - st.z0) >= 8;
    for (const side of [-1, 1] as const) {
      {
        const from = long ? st.x0 : st.z0, to = long ? st.x1 : st.z1;
        let t = from + 0.4;
        while (t < to - 5) {
          const w = 6.2 + rand() * 2.6, d = row === 0 ? 6.5 + rand() * 1.5 : 6 + rand();
          const back = 0.3 + row * 9.4;
          // Centre and footprint: across the street edge on `side`, `back` metres off it.
          const edge = long ? (side < 0 ? st.z0 : st.z1) : (side < 0 ? st.x0 : st.x1);
          const off = edge + side * (back + d / 2);
          const cx = long ? t + w / 2 : off, cz = long ? off : t + w / 2;
          const foot = long ? rect(cx, cz, w + 0.3, d + 0.3) : rect(cx, cz, d + 0.3, w + 0.3);
          if (!g.free(foot)) { t += 2.2; continue; }
          g.take(foot);
          const yaw = long ? (side < 0 ? 0 : Math.PI) : (side < 0 ? EAST : WEST);
          const forge = row === 0 && forges.some((f) => cx > f.x0 && cx < f.x1 && cz > f.z0 && cz < f.z1);
          const shop = row === 0 && main && !forge && rand() < 0.55;
          townHouse(b, {
            x: cx, z: cz, y: 0, yaw, w, d,
            floors: rand() < (row === 0 ? 0.8 : 0.55) ? 2 : 1, rank: s.ranks[(n + row) % s.ranks.length]!,
            shop, balcony: rand() < 0.5, sign: shop && rand() < 0.7 ? 2 + Math.floor(rand() * 2) : 0, awning: shop && rand() < 0.6,
            lantern: row === 0 || rand() < 0.4, footing: 0.6, wares: row === 0 && !shop && !forge && rand() < 0.3, weeds: row > 0 && rand() < 0.5,
            ...(forge ? { room: { x: 0, w: Math.min(4.4, w - 1.6), d: 3.6, kind: 'forge' as const } } : {}),
          }, rand);
          b.at(0, 0, 0);
          // The kit puts the keeper, smith or householder at each front; street clutter against every fourth.
          if (row === 0 && n % 4 === 1) clutter(b, long ? cx + (w / 2 - 1.1) : edge - side * 0.6, long ? edge - side * 0.6 : cz + (w / 2 - 1.1), 0, yaw, rand);
          n++;
          t += w + 0.3;
        }
      }
    }
  }
}

/**
 * The main street's own trade, as Cinder Row has: stalls under awnings along both kerbs, goods hung and stacked, a
 * lantern at each. They stop short of every landmark on the street (arrival, master, market, registrar, arch, coach),
 * of the streets and canals that open off it, and of the turn the first walk takes onto it; its middle stays open.
 */
function mainStreet(b: WorldBuilder, town: HomeTown): void {
  const main = town.streets[0]!;
  const zc = (main.z0 + main.z1) / 2;
  const north: Array<[number, number]> = [], south: Array<[number, number]> = [];
  const both = (a: number, c: number): void => { north.push([a, c]); south.push([a, c]); };
  for (const a of town.anchors) {
    if (a.kind === 'notice_board') continue;
    if (Math.abs(a.z - zc) < 4.5 + a.reach + 2) both(a.x - a.reach - 3, a.x + a.reach + 3);
  }
  // Where another street opens off the main one, on the side it opens.
  for (const st of town.streets.slice(1)) {
    if (st.x0 > main.x1 || st.x1 < main.x0) continue;
    if (st.z1 >= main.z0 - 0.6 && st.z0 < main.z0) north.push([st.x0 - 1.5, st.x1 + 1.5]);
    if (st.z0 <= main.z1 + 0.6 && st.z1 > main.z1) south.push([st.x0 - 1.5, st.x1 + 1.5]);
  }
  // The first walk's turn onto the street, and the gates through the side walls at either end.
  for (const p of town.route) if (Math.abs(p.z - zc) > 4.5) both(p.x - 6, p.x + 6);
  // Keld's West Cut passes under the street on a bridge.
  if (town.nation === 'AQUES') both(-46, -34);
  const xa = Math.max(main.x0, town.bounds.x0 + 16), xb = Math.min(main.x1, town.bounds.x1 - 16);
  // Trees take their kerb first, a stall's width each, and the stalls fill the rest.
  const trees = streetTrees(town, xa, xb, side => (side < 0 ? north : south));
  for (const t of trees) (t.side < 0 ? north : south).push([t.x - 1, t.x + 1]);
  // Hjall hangs AURA's own pale linen over its stalls, edged in sky blue; the others keep the market's dyed cloths.
  if (town.nation === 'AURA') streetMarket(b, xa, xb, 0, north, south, undefined, ['aura_cloth', 'aura_cloth', 'sky_cloth'], 'sky_cloth');
  else streetMarket(b, xa, xb, 0, north, south);
  const s = STYLES[town.nation];
  let seed = town.nation === 'AQUES' ? 41 : town.nation === 'TERRA' ? 43 : 47;
  const rand = (): number => ((seed = seed * 16807 % 2147483647) / 2147483647);
  for (const t of trees) {
    b.at(0, 0, 0);
    b.cylinder(s.cap, t.x, 0.2, t.z, TREE_PIT, TREE_PIT + 0.05, 0.4, 16);
    b.cylinder(town.nation === 'TERRA' ? 'ochre_dirt' : 'moss', t.x, 0.41, t.z, TREE_PIT - 0.14, TREE_PIT - 0.14, 0.03, 16);
    b.solid(t.x, 0.25, t.z, TREE_PIT * 2, 0.5, TREE_PIT * 2);
    b.plant('ginkgo', t.x, t.z, 0.72 + rand() * 0.12, 0.4, rand() * 6.3);
    if (rand() < 0.6) b.plant('weed', t.x + (rand() - 0.5) * 0.8, t.z + (rand() - 0.5) * 0.8, 0.8, 0.43);
  }
}

const TREE_PIT = 0.75;

/**
 * Street trees down the main street, as Cinder Row has: ginkgos in kerbed pits, staggered side to side, each standing
 * in one stall's place on the kerb, so the market runs in short stretches between trees. The street keeps its 9 m; a
 * tree never takes kerb a side street, gate, turn of the first walk, lamp or lantern string uses, so the walk down the
 * middle (and the route from the arrival to the coach) stays open. Ginkgos, because their crowns sit high and narrow:
 * over the awnings and lanterns, and not into the house fronts either side.
 */
export function streetTrees(town: HomeTown, xa: number, xb: number,
  stallGaps: (side: -1 | 1) => ReadonlyArray<[number, number]>): Array<{ x: number; z: number; side: -1 | 1 }> {
  const main = town.streets[0]!;
  const zc = (main.z0 + main.z1) / 2, off = (main.z1 - main.z0) / 2 - 1.6;
  // A pit is a metre and a half of kerb, not a stall's five, so it keeps clear of less than the stalls do: a landmark
  // only on its own side of the street, and only its own reach plus a step; the ends (arrival, arch, coach) and every
  // opening off the street (side streets, the first walk's turn, Keld's cut) on both.
  const north: Array<[number, number]> = [], south: Array<[number, number]> = [];
  const both = (a: number, c: number): void => { north.push([a, c]); south.push([a, c]); };
  for (const an of town.anchors) {
    if (an.kind === 'notice_board' || Math.abs(an.z - zc) >= 4.5 + an.reach + 2) continue;
    const end = an.kind === 'arrival' || an.kind === 'gate' || an.kind === 'coach_stop';
    const r = an.reach + (end ? 3 : 1.5);
    if (end || Math.abs(an.z - zc) < 1) both(an.x - r, an.x + r);
    else (an.z < zc ? north : south).push([an.x - r, an.x + r]);
  }
  for (const st of town.streets.slice(1)) {
    if (st.x0 > main.x1 || st.x1 < main.x0) continue;
    if (st.z1 >= main.z0 - 0.6 && st.z0 < main.z0) north.push([st.x0 - 1.5, st.x1 + 1.5]);
    if (st.z0 <= main.z1 + 0.6 && st.z1 > main.z1) south.push([st.x0 - 1.5, st.x1 + 1.5]);
  }
  for (const p of town.route) if (Math.abs(p.z - zc) > 4.5) both(p.x - 6, p.x + 6);
  if (town.nation === 'AQUES') both(-47, -33);
  // Lamps and lantern strings exactly where lamps() puts them on this street.
  const lamp: Array<{ x: number; side: -1 | 1 }> = [], strings: number[] = [];
  for (let t = 6, k = 0; t < main.x1 - main.x0 - 4; t += 13, k++) {
    lamp.push({ x: main.x0 + t, side: k % 2 === 0 ? -1 : 1 });
    if (k % 2 === 1) strings.push(main.x0 + t + 4);
  }
  const out: Array<{ x: number; z: number; side: -1 | 1 }> = [];
  const fits = (x: number, side: -1 | 1): boolean => {
    if (x < xa + 5 || x > xb - 5) return false;
    if ((side < 0 ? north : south).some(([a, c]) => x + TREE_PIT + 0.6 > a && x - TREE_PIT - 0.6 < c)) return false;
    if (lamp.some(p => p.side === side && Math.abs(p.x - x) < 2.2)) return false;
    if (strings.some(sx => Math.abs(sx - x) < 3.2)) return false;
    return !out.some(p => Math.abs(p.x - x) < (p.side === side ? 12 : 5));
  };
  // Where stalls stand, a tree takes a stall's slot (streetMarket's 6.2 m pitch) so it displaces exactly one: every
  // fourth slot on each side, the two sides half a run apart. Where the kerb has no stalls, it may stand between slots.
  const slots = Math.floor((xb - 2 - (xa + 3)) / 6.2) + 1;
  for (let n = 1; n < slots; n++) {
    const side: -1 | 1 | 0 = n % 4 === 1 ? -1 : n % 4 === 3 ? 1 : 0;
    if (!side) continue;
    for (const m of [n, n + 0.5, n - 0.5, n + 1, n - 1]) {
      const x = xa + 3 + m * 6.2;
      const between = m % 1 !== 0;
      // Off a slot, the stalls either side would both go: only where the kerb has none anyway.
      if (between && !stallGaps(side).some(([a, c]) => x - 3.1 + 2.5 > a && x - 3.1 - 2.5 < c)) continue;
      if (between && !stallGaps(side).some(([a, c]) => x + 3.1 + 2.5 > a && x + 3.1 - 2.5 < c)) continue;
      if (fits(x, side)) { out.push({ x, z: zc + side * off, side }); break; }
    }
  }
  // Then any bare stretch of kerb the stalls left (across from a landmark, along a canal) gets its trees too.
  for (let x = xa + 5; x <= xb - 5; x += 3.1) {
    for (const side of [-1, 1] as const) {
      const bare = stallGaps(side).some(([a, c]) => x - 2.6 >= a && x + 2.6 <= c);
      if (bare && fits(x, side)) out.push({ x, z: zc + side * off, side });
    }
  }
  return out.sort((p, q) => p.x - q.x);
}

/** Lamps along every street, a lantern string across the main ones. */
function lamps(b: WorldBuilder, town: HomeTown, g: Ground): void {
  void g;
  for (const st of town.streets) {
    const long = st.x1 - st.x0 >= st.z1 - st.z0;
    const len = long ? st.x1 - st.x0 : st.z1 - st.z0;
    if (Math.min(st.x1 - st.x0, st.z1 - st.z0) > 14) continue;
    for (let t = 6, k = 0; t < len - 4; t += 13, k++) {
      const side = k % 2 === 0 ? -1 : 1;
      if (long) lampPost(b, st.x0 + t, side < 0 ? st.z0 + 0.7 : st.z1 - 0.7, 0, side < 0 ? 0 : Math.PI);
      else lampPost(b, side < 0 ? st.x0 + 0.7 : st.x1 - 0.7, st.z0 + t, 0, side < 0 ? EAST : WEST);
      if (Math.min(st.x1 - st.x0, st.z1 - st.z0) >= 8 && k % 2 === 1) {
        if (long) lanternString(b, [st.x0 + t + 3, 6.2, st.z0 - 0.5], [st.x0 + t + 5, 6.0, st.z1 + 0.5], 6);
        else lanternString(b, [st.x0 - 0.5, 6.2, st.z0 + t + 3], [st.x1 + 0.5, 6.0, st.z0 + t + 5], 6);
      }
    }
  }
}

/** Every patch of ground no house took becomes a yard: a tree, planters, a woodpile, a cart. */
function yards(b: WorldBuilder, town: HomeTown, rand: () => number, g: Ground): void {
  const { x0, x1, z0, z1 } = town.bounds;
  for (let x = x0 + 5; x < x1 - 4; x += 9) {
    for (let z = z0 + 5; z < z1 - 4; z += 9) {
      const r = rect(x, z, 6, 6);
      if (!g.free(r)) continue;
      g.take(r);
      const pick = rand();
      if (town.nation === 'AURA' && pick < 0.4) { b.plant('fern', x, z, 1 + rand() * 0.4); b.plant('weed', x + 1.5, z - 1, 1); continue; }
      if (pick < 0.45) b.plant(rand() < 0.5 ? 'ginkgo' : 'maple', x, z, 0.8 + rand() * 0.5);
      else if (pick < 0.65) planter(b, x, 0, z, 0.5, rand);
      else if (pick < 0.8) timberStack(b, x, z, rand() * Math.PI, rand);
      else parkedCart(b, x, z, 0, rand() * Math.PI, rand);
      if (rand() < 0.5) b.plant('weed', x + (rand() - 0.5) * 4, z + (rand() - 0.5) * 4, 1);
    }
  }
}

// --- What makes each town its nation's ----------------------------------------------------------------------------

/** Keld: the Grand Canal with its bridges, the stilt quarter over the water beyond it, the House of Mending. */
function keld(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const { x0, x1 } = town.bounds;
  const cz = 21, half = 3.6;
  // The Grand Canal, wall to wall, with three free-standing bridges between Quay Street and the stilt quarter.
  canalRun(b, s, g, rand, town, 'x', cz, x0 - WALL_T, x1 + WALL_T, half, [-44, 0, 48]);
  // The stilt quarter: houses on posts over the shallows south of the Quay Street, between the street and the wall.
  for (let x = x0 + 6; x < x1 - 8;) {
    const w = 6.4 + rand() * 2, d = 7;
    for (const hz of [40.5, 52.5]) {
      const foot = rect(x + w / 2, hz, w + 1.2, d + 4);
      if (!g.free(foot)) continue;
      g.take(foot);
      b.box('fresh_water', x + w / 2, CANAL.water, hz, w + 1.2, 0.02, d + 4);
      b.box('river_cobbles', x + w / 2, CANAL.bed, hz, w + 1.2, 0.04, d + 4);
      // Its pool walled round to the bed, a tide line along the walls.
      for (const sz of [-1, 1]) b.box('ashlar_stone_blocks', x + w / 2, (CANAL.bed - 0.05) / 2, hz + sz * ((d + 4) / 2 + 0.2), w + 1.6, -CANAL.bed - 0.05, 0.4);
      for (const sx of [-1, 1]) b.box('ashlar_stone_blocks', x + w / 2 + sx * ((w + 1.2) / 2 + 0.2), (CANAL.bed - 0.05) / 2, hz, 0.4, -CANAL.bed - 0.05, d + 4.8);
      b.solid(x + w / 2, CANAL.water - 0.2, hz, w + 1.2, 0.4, d + 4);
      g.holes.push(rect(x + w / 2, hz, w + 1.2, d + 4));
      b.at(x + w / 2, hz, 0);
      for (const px of [-w / 2 + 0.4, 0, w / 2 - 0.4]) for (const pz of [-d / 2 + 0.4, d / 2 - 0.4]) b.cylinder(s.timber, px, (CANAL.bed + 1.0) / 2, pz, 0.14, 0.16, 1.0 - CANAL.bed, 8);
      // A boardwalk along the front, over the water.
      b.box(s.timber, 0, 0.95, -d / 2 - 1, w, 0.12, 2);
      b.solid(0, 0.95, -d / 2 - 1, w, 0.12, 2);
      for (const px of [-w / 2 + 0.3, w / 2 - 0.3]) b.cylinder(s.timber, px, (CANAL.bed + 1.0) / 2, -d / 2 - 1.8, 0.1, 0.12, 1.0 - CANAL.bed, 8);
      b.at(0, 0, 0);
      townHouse(b, { x: x + w / 2, z: hz, y: 1.0, yaw: Math.PI, w, d, floors: rand() < 0.6 ? 2 : 1, rank: rand() < 0.5 ? 'merchant' : 'common',
        balcony: rand() < 0.6, lantern: true, footing: 1.4, awning: rand() < 0.3, weeds: rand() < 0.3 }, rand);
      b.at(0, 0, 0);
      if (rand() < 0.4) b.post('household', x + w / 2, hz - d / 2 - 0.9, Math.PI, 1.0);
    }
    x += w + 1.4;
  }
  // More water through the delta town: a canal under the north wall, and the West Cut joining it to the Grand Canal.
  canalRun(b, s, g, rand, town, 'x', -62, x0 - WALL_T, x1 + WALL_T, 3);
  canalRun(b, s, g, rand, town, 'z', -40, -57, cz - half - 1.6, 2.8);
  // The House of Mending: the healers' hall by the Mending Gate, its courtyard of herb beds and a healer at the door.
  const hx = 18, hz = 46;
  g.take(rect(hx, hz, 20, 20));
  hall(b, hx, hz, 0, WEST, 12, 9, 0.6, rand);
  b.box('indigo_cloth', hx - 5.2, 4.6, hz, 0.04, 0.9, 6);
  for (const [px, pz] of [[hx - 8, hz - 7], [hx - 8, hz + 7]] as const) planter(b, px, 0, pz, 0.6, rand);
  b.post('keeper', hx - 7.5, hz, WEST, 0);
  b.post('household', hx - 9, hz + 3, WEST, 0);
  b.post('household', hx - 9, hz - 3.5, Math.PI, 0);
}

/**
 * A straight canal of the delta town, kerbed and capped with water low between the kerbs, along x (at z = `at`) or
 * along z (at x = `at`) from `from` to `to`; a humped stone bridge carries every street that crosses it, and the kerb
 * a body stops at breaks only where a bridge lands. Moorings and tied skiffs along it.
 */
function canalRun(b: WorldBuilder, s: Style, g: Ground, rand: () => number, town: HomeTown, axis: 'x' | 'z', at: number, from: number, to: number, half: number,
  bridgesAt: number[] = []): void {
  const len = to - from, mid = (from + to) / 2;
  const box = (u0: number, u1: number, v0: number, v1: number): Rect => axis === 'x'
    ? { x0: u0, x1: u1, z0: at + v0, z1: at + v1 } : { x0: at + v0, x1: at + v1, z0: u0, z1: u1 };
  const water = box(from, to, -half, half);
  g.take(box(from, to, -half - 1.2, half + 1.2));
  g.holes.push(water);
  // The streets it crosses, each by its middle along the canal.
  const crossings = town.streets.filter((st) => st.x0 < water.x1 && st.x1 > water.x0 && st.z0 < water.z1 && st.z1 > water.z0)
    .map((st) => axis === 'x' ? { c: (st.x0 + st.x1) / 2, w: st.x1 - st.x0 } : { c: (st.z0 + st.z1) / 2, w: st.z1 - st.z0 })
    .filter((q) => q.w < len * 0.6)
    .concat(bridgesAt.map((c) => ({ c, w: 3.6 })));
  // Local frame: u runs along the canal, v across it.
  b.at(axis === 'x' ? mid : at, axis === 'x' ? at : mid, axis === 'x' ? 0 : -Math.PI / 2);
  // The water stands a metre under the quay, over a bed of river stones; a floor just under the surface keeps a body
  // that slips over the kerb from dropping through.
  b.box('fresh_water', 0, CANAL.water, 0, len, 0.02, half * 2);
  b.box('river_cobbles', 0, CANAL.bed, 0, len, 0.1, half * 2);
  b.solid(0, CANAL.water - 0.2, 0, len, 0.4, half * 2);
  for (const side of [-1, 1]) {
    const kv = side * (half + 0.4);
    // The quay wall from the bed to the kerb, a dark tide band and moss at the waterline, weeds in its joints.
    b.box('ashlar_stone_blocks', 0, (CANAL.bed + 0.5) / 2, kv, len, 0.5 - CANAL.bed, 0.8);
    b.box('wet', 0, CANAL.water + 0.22, kv - side * 0.41, len, 0.44, 0.02);
    for (let u = -len / 2 + 1; u < len / 2 - 1; u += 1.4 + rand() * 2.4) {
      if (rand() < 0.6) b.box('moss', u, CANAL.water + 0.1 + rand() * 0.18, kv - side * 0.42, 0.8 + rand() * 1.8, 0.2 + rand() * 0.3, 0.03);
      if (rand() < 0.12) b.plant(rand() < 0.5 ? 'fern' : 'weed', u, kv - side * 0.2, 0.4 + rand() * 0.3, CANAL.water + 0.3, rand() * 6);
    }
    b.box(s.cap, 0, 0.53, kv, len, 0.06, 0.95);
    let u = -len / 2;
    for (const q of [...crossings.map((c) => ({ a: c.c - mid - c.w / 2 - 0.6, c: c.c - mid + c.w / 2 + 0.6 })), { a: len / 2, c: len / 2 }].sort((p, r) => p.a - r.a)) {
      const a = u, c = Math.min(len / 2, q.a);
      if (c - a > 0.5) { b.box(s.cap, (a + c) / 2, 0.75, kv, c - a, 0.4, 0.5); b.solid((a + c) / 2, 0.8, kv, c - a, 1.6, 0.8); }
      u = Math.max(u, q.c);
    }
  }
  for (const q of crossings) {
    const u = q.c - mid, w = q.w + 1;
    b.box('ashlar_stone_blocks', u, 0.1, 0, w, 0.2, half * 2 + 2.6);
    b.box(s.heart, u, 0.21, 0, w - 0.8, 0.03, half * 2 + 2.6);
    // The arch's spandrels: a stone face down to the water either side, the water running through under the deck.
    for (const sv of [-1, 1]) b.box('ashlar_stone_blocks', u, (CANAL.water - 0.4) / 2, sv * (half - 0.5), w - 0.6, -CANAL.water + 0.2, 1.0);
    b.box('ashlar_stone_blocks', u, -0.25, 0, w - 0.6, 0.5, half * 2 - 1.6);
    b.solid(u, 0.1, 0, w - 0.8, 0.2, half * 2 + 2.6);
    for (const su of [-1, 1]) { b.box(s.cap, u + su * (w / 2 - 0.2), 0.95, 0, 0.35, 0.9, half * 2 + 2.6); b.solid(u + su * (w / 2 - 0.2), 0.95, 0, 0.35, 1.2, half * 2 + 2.6); }
    paperLantern(b, u - w / 2, 1.7, -half - 0.6, 0.26);
    paperLantern(b, u + w / 2, 1.7, half + 0.6, 0.26);
  }
  for (let u = -len / 2 + 6; u < len / 2 - 5; u += 9 + rand() * 4) {
    if (crossings.some((q) => Math.abs(q.c - mid - u) < q.w / 2 + 4)) continue;
    b.cylinder(s.timber, u, 0.95, -half - 0.5, 0.12, 0.14, 0.9, 8);
    if (rand() < 0.5) {
      b.inside(u + 2.2, (rand() - 0.5) * (half - 1), 0.08 * (rand() - 0.5), 0, () => {
        b.box(s.timber, 0, CANAL.water + 0.1, 0, 4.2, 0.32, 1.3);
        b.box(s.timber, 0, CANAL.water + 0.29, 0, 0.2, 0.08, 1.0);
      });
    }
  }
  b.at(0, 0, 0);
}

/** Rauk: rock over every wall, the north cliff the Depository is cut into, Anvil Row's forges, the terrace quarter. */
function rauk(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const { x0, x1, z0, z1 } = town.bounds;
  // The north cliff, sheer behind the Depository: sandstone in beds, its soft layers eaten back into ledges.
  cragRow(b, [x0 - 30, z0 - WALL_T - 13], [x1 + 30, z0 - WALL_T - 13], {
    d: 24, w: [11, 16], h: (t, k) => 40 + 16 * Math.sin(t * 7.3 + 1) ** 2 + (k % 3) * 4, surface: 'ochre_rock', seed: 401,
    strata: 3.4, taper: 0.22, rough: 2.6, lean: 3,
  }, rand);
  // Ragged rock beyond the south, east and west walls, lower, with gaps where the gates open onto the roads.
  const gapAt = (side: 'n' | 's' | 'e' | 'w', t: number): boolean => town.gates.some((q) => q.side === side && Math.abs(q.at - t) < q.width / 2 + 9);
  const low = { d: 14, w: [9, 13] as [number, number], surface: 'ochre_rock' as const, strata: 2.8, taper: 0.3, rough: 2.2, lean: 2 };
  cragRow(b, [x0 - 14, z1 + WALL_T + 8.5], [x1 + 14, z1 + WALL_T + 8.5], { ...low, seed: 433, h: (t, k) => 16 + 10 * Math.sin(t * 9) ** 2 + (k % 2) * 4, skip: (x) => gapAt('s', x) }, rand);
  cragRow(b, [x0 - WALL_T - 8.5, z0], [x0 - WALL_T - 8.5, z1], { ...low, seed: 457, h: (t) => 30 - 14 * t, skip: (_x, z) => gapAt('w', z) }, rand);
  cragRow(b, [x1 + WALL_T + 8.5, z0], [x1 + WALL_T + 8.5, z1], { ...low, seed: 479, h: (t) => 30 - 14 * t, skip: (_x, z) => gapAt('e', z) }, rand);
  // The Depository's rock face: a carved frontage in the cliff behind the hall, lit windows, ochre banners.
  const ch = homeAnchor(town, 'counting_house');
  b.box('ashlar_stone_blocks', ch.x, 9, z0 + 0.5, 30, 18, 1);
  for (let k = -2; k <= 2; k++) {
    b.box('window', ch.x + k * 5.5, 11, z0 + 1.02, 1.4, 2.2, 0.04);
    b.box('terracotta', ch.x + k * 5.5, 15.5, z0 + 1.04, 1.6, 4, 0.04);
  }
  // Anvil Row's front rooms are forges (see fronts); the Forum keeps its old masters' obelisks: hewn sandstone on
  // stepped basalt plinths, a band of gold where each master's name is cut.
  const sq = homeAnchor(town, 'square');
  for (const [dx, dz] of [[-10, -10], [10, -10], [-10, 10], [10, 10]] as const) {
    b.at(sq.x + dx, sq.z + dz, Math.PI / 4);
    b.box('basalt_rock_face', 0, 0.3, 0, 2.6, 0.6, 2.6);
    b.box('ochre_stone', 0, 0.85, 0, 2.0, 0.5, 2.0);
    b.cylinder('ochre_stone', 0, 3.6, 0, 0.42, 0.72, 5.0, 4);
    b.cylinder('ochre_stone', 0, 6.45, 0, 0.0, 0.48, 0.7, 4);
    b.cylinder('gold_trim', 0, 2.3, 0, 0.66, 0.67, 0.18, 4);
    b.ao([-1.3, 0.01, -1.3], [1.3, 0.01, -1.3], [0, 0, 2.6], 0.4);
    b.solid(0, 3, 0, 2.2, 6, 2.2);
    b.at(0, 0, 0);
  }
  b.post('guard', 0, -36.5, 0, 0, 'always');
}

/** Hjall: the great tower over the Gull Court, wind towers round the town with rope bridges, the Kite Market's kites. */
function hjall(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number, g: Ground): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const windTower = (tx: number, tz: number, h: number, r: number): void => {
    g.take(rect(tx, tz, r * 2 + 3, r * 2 + 3));
    b.at(tx, tz, 0);
    b.box('ashlar_stone_blocks', 0, 0.6, 0, r * 2 + 1.2, 1.2, r * 2 + 1.2);
    b.cylinder('pale_stone', 0, h / 2, 0, r * 0.8, r, h, 12);
    b.cylinder('lime_plaster', 0, h + 1.2, 0, r * 1.2, r * 1.2, 2.4, 12);
    b.cylinder('window', 0, h + 1.2, 0, r * 1.22, r * 1.22, 0.9, 12, true);
    b.cylinder('roof_tile_charcoal', 0, h + 3.2, 0, 0.2, r * 1.5, 1.8, 12);
    b.cylinder(s.timber, 0, h + 1.4, r * 1.3, 0.16, 0.16, 0.8, 8);
    for (let v = 0; v < 4; v++) b.box('lime_plaster', 0, h + 1.4, r * 1.3 + 0.4, 0.5, r * 2.8, 0.06, { z: (v * Math.PI) / 4 });
    b.solid(0, h / 2, 0, r * 1.7, h, r * 1.7);
    b.at(0, 0, 0);
    b.light(tx, h + 1.2, tz, 0xfff0d0, 2.2, 18, 0.1);
  };
  // The great tower north-west of the court.
  windTower(-20, -20, 30, 3.4);
  const towers: Array<[number, number]> = [[x0 + 10, z0 + 12], [x0 + 10, 30], [-50, -48], [50, -50], [x1 - 12, 28], [20, 30], [-30, 22]];
  for (const [tx, tz] of towers) windTower(tx, tz, 14 + rand() * 6, 1.8);
  // Rope bridges strung high between the towers.
  const span = (a: [number, number], c: [number, number], y: number): void => {
    const [ax, az] = a, [cx, cz] = c;
    const len = Math.hypot(cx - ax, cz - az), yaw = Math.atan2(cx - ax, cz - az);
    b.at((ax + cx) / 2, (az + cz) / 2, yaw);
    const n = Math.floor(len / 0.7);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) - 0.5, sag = 1.8 * (1 - 4 * t * t);
      b.box(s.timber, 0, y - sag, t * (len - 4), 1.4, 0.08, 0.5);
    }
    for (const sx of [-0.75, 0.75]) b.box('charred_timber_beams', sx, y + 0.8, 0, 0.04, 0.04, len - 4);
    b.at(0, 0, 0);
  };
  span([-20, -20], towers[2]!, 14);
  span([-20, -20], towers[6]!, 14);
  span(towers[6]!, towers[5]!, 13);
  span(towers[0]!, towers[2]!, 13);
  span(towers[3]!, towers[4]!, 13);
  span(towers[1]!, towers[6]!, 13);
  // The High Town: the north quarters climb toward the crags in walled stone terraces, houses on their upper steps.
  highTerraces(b, town, s, g, rand);
  // The Kite Market: kites on long poles over the stalls, cloth tails streaming.
  const m = homeAnchor(town, 'market');
  for (let k = 0; k < 6; k++) {
    const kx = m.x - 9 + k * 3.6, kz = m.z - 8 + (k % 2) * 3;
    b.cylinder(s.timber, kx, 4.5, kz, 0.06, 0.08, 9, 6);
    b.at(kx, kz, 0.4 * k);
    b.box(k % 2 ? 'indigo_cloth' : 'lime_plaster', 0, 9.2, 0, 1.4, 1.4, 0.04, { z: Math.PI / 4 });
    b.box(k % 3 ? 'terracotta' : 'indigo_cloth', 0, 7.9, 0, 0.12, 1.6, 0.03);
    b.at(0, 0, 0);
  }
  // The heights behind: pale crags climbing beyond the north and side walls toward the peaks, split where the Peak,
  // Sky and Gull Gates let the roads out; south, past the parapet, the land drops sheer (the brink, nation-lands.ts).
  const gapAt = (side: 'n' | 'e' | 'w', t: number): boolean => town.gates.some((q) => q.side === side && Math.abs(q.at - t) < q.width / 2 + 9);
  // Limestone: grey-white spires, fluted by the rain and leaning with the wind, in two ranks so the skyline breaks
  // into needles and not a wall.
  const spire = { surface: 'pale_rock' as const, taper: 0.62, strata: 5.5, rough: 2.4, flutes: 7, lean: 5 };
  cragRow(b, [x0 - 22, z0 - WALL_T - 10], [x1 + 22, z0 - WALL_T - 10], {
    ...spire, d: 16, w: [10, 15], seed: 611, h: (t, k) => 34 + 28 * Math.abs(Math.sin(t * 11 + 0.5)) + (k % 3) * 8, skip: (x) => gapAt('n', x),
  }, rand);
  cragRow(b, [x0 - 30, z0 - WALL_T - 30], [x1 + 30, z0 - WALL_T - 30], {
    ...spire, d: 18, w: [12, 17], seed: 643, h: (t, k) => 52 + 30 * Math.abs(Math.sin(t * 7 + 2)) + (k % 2) * 10, solid: false,
    skip: (x) => Math.sin(x * 0.19) > 0.1,
  }, rand);
  for (const [side, wx] of [['w', x0 - WALL_T - 7], ['e', x1 + WALL_T + 7]] as const) {
    cragRow(b, [wx, z0], [wx, z1 - 14], {
      ...spire, d: 12, w: [9, 13], seed: side === 'w' ? 677 : 701, h: (t, k) => 40 - 28 * t + (k % 3) * 5, skip: (_x, z) => gapAt(side, z),
    }, rand);
  }
  // Over the parapet at the south edge: nothing but sky; a rail runs inside it.
  for (let x = x0 + 4; x < x1 - 4; x += 2) b.box('pale_stone', x, 1.7, z1 + WALL_T / 2, 0.24, 1.2, 0.24);
  b.box('lime_plaster', (x0 + x1) / 2, 2.35, z1 + WALL_T / 2, x1 - x0 - 6, 0.14, 0.36);
}

/**
 * Hjall's High Town: in the north quarters (toward the peaks) the ground steps up in stone terraces. Each is a ledge
 * three metres up, reached by a stair from the lane below and railed along its edge, with a second step behind it
 * a further 2.6 m up, where a row of houses looks out over the roofs to the south. Laid on ground nothing else has
 * taken, before the street fronts fill the rest.
 */
function highTerraces(b: WorldBuilder, town: HomeTown, s: Style, g: Ground, rand: () => number): void {
  const { x0, x1, z0 } = town.bounds;
  const W = 19, D = 14, STAIR = 5.2, LEDGE = 3.0, UPPER = 2.6, RISE = 0.25, TREAD = 0.42;
  let built = 0;
  const flight = (cx: number, top: number, from: number, rise: number, width: number, zEdge: number): void => {
    // Steps down toward +z from an edge at zEdge: the first step just under the top.
    const steps = Math.round(rise / RISE);
    for (let i = 1; i < steps; i++) {
      const top = from + rise - i * RISE, z = zEdge + (i - 0.5) * TREAD;
      b.box('pale_stone', cx, (top + from) / 2, z, width, top - from, TREAD);
      b.solid(cx, (top + from) / 2, z, width, top - from, TREAD);
    }
    // Cheek walls either side, stepping down with the flight.
    for (const sx of [-1, 1]) for (let i = 1; i < steps; i += 2) {
      const h = rise - (i - 1) * RISE;
      b.box('ashlar_stone_blocks', cx + sx * (width / 2 + 0.2), from + h / 2, zEdge + i * TREAD, 0.4, h, TREAD * 2);
    }
    void top;
  };
  for (let z = z0 + 4; z + D + STAIR < -6 && built < 6; z += 2) {
    for (let x = x0 + 3; x + W < x1 - 3 && built < 6; x += 2) {
      const pad = { x0: x - 1.5, x1: x + W + 1.5, z0: z - 1, z1: z + D + STAIR + 2 };
      if (!g.free(pad)) continue;
      g.take(pad);
      built++;
      const cx = x + W / 2, cz = z + D / 2;
      // The lower ledge, full size; the upper step on its back half.
      const upD = D * 0.55, upZ = z + upD / 2;
      b.box('ashlar_stone_blocks', cx, LEDGE / 2 - 0.3, cz, W, LEDGE + 0.6, D);
      b.box(s.cap, cx, LEDGE + 0.04, cz, W + 0.3, 0.08, D + 0.3);
      b.solid(cx, LEDGE / 2, cz, W, LEDGE, D);
      b.box('ashlar_stone_blocks', cx, LEDGE + UPPER / 2 - 0.2, upZ, W, UPPER + 0.4, upD);
      b.box(s.cap, cx, LEDGE + UPPER + 0.04, upZ, W + 0.3, 0.08, upD + 0.3);
      b.solid(cx, LEDGE + UPPER / 2, upZ, W, UPPER, upD);
      // Buttresses down the retaining wall's face.
      for (let bx = x + 2; bx < x + W - 1; bx += 5.5) b.box('basalt_rock_face', bx, LEDGE / 2 - 0.3, z + D + 0.25, 0.9, LEDGE + 0.6, 0.5);
      // The stair up from the lane, off-centre, and a short one from the ledge to the upper step at the other end.
      const sx = x + W * (rand() < 0.5 ? 0.3 : 0.7);
      flight(sx, LEDGE, 0, LEDGE, 2.6, z + D);
      const ux = sx < cx ? x + W - 3 : x + 3;
      flight(ux, LEDGE + UPPER, LEDGE, UPPER, 2.0, z + upD);
      // A rail along the ledge's edge, open where the stair arrives.
      for (let rx = x + 0.4; rx < x + W - 0.2; rx += 1.6) {
        if (Math.abs(rx - sx) < 1.8) continue;
        b.box(s.cap, rx, LEDGE + 0.55, z + D - 0.15, 0.18, 1.1, 0.18);
        b.solid(rx, LEDGE + 0.55, z + D - 0.15, 0.3, 1.1, 0.3);
      }
      for (const [a, c] of [[x + 0.3, sx - 1.5], [sx + 1.5, x + W - 0.3]] as const) {
        if (c - a > 0.5) b.box('raw_timber', (a + c) / 2, LEDGE + 1.05, z + D - 0.15, c - a, 0.1, 0.12);
      }
      // Planters and a bench along the ledge.
      for (let px = x + 2.5; px < x + W - 2; px += 6.5) if (Math.abs(px - sx) > 3 && Math.abs(px - ux) > 2.5) planter(b, px, LEDGE, z + upD + 1.6, 0.5, rand);
      // The houses on the upper step, looking south over the town.
      let hx = x + 0.4;
      while (hx < x + W - 6) {
        const w = Math.min(6.4 + rand() * 1.8, x + W - 0.4 - hx);
        if (w < 5.6) break;
        if (Math.abs(hx + w / 2 - ux) < w / 2 + 1.4) { hx = ux + 1.6; continue; }
        townHouse(b, {
          x: hx + w / 2, z: upZ - 0.3, y: LEDGE + UPPER, yaw: 0, w, d: upD - 1.6,
          floors: rand() < 0.6 ? 2 : 1, rank: s.ranks[built % s.ranks.length]!, balcony: rand() < 0.7, lantern: true, footing: 0.6,
        }, rand);
        b.at(0, 0, 0);
        if (rand() < 0.5) b.post('household', hx + w / 2, upZ + upD / 2 - 0.4, 0, LEDGE + UPPER);
        hx += w + 0.4;
      }
    }
  }
}

/**
 * The square as a place people use, as Sindr's yards are: trees in kerbed pits round its edge with benches under them,
 * lamps, townsfolk sitting and standing, and the nation's own heart. Keld keeps a healers' spring, a basin of clean
 * water round the well with herb beds; Rauk raises ochre banners and a ring of braziers among its old masters'
 * statues; Hjall's Gull Court is a compass rose in its paving under masts whose pennants show the wind. Nothing
 * stands on the first walk, the notice board or the statues.
 */
function square(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const sq = homeAnchor(town, 'square');
  const board = homeAnchor(town, 'notice_board');
  const R = sq.reach - 1.2;
  const onRoute = (x: number, z: number): boolean => town.route.some((p, i) => {
    const q = town.route[i + 1];
    if (!q) return false;
    const dx = q.x - p.x, dz = q.z - p.z, l2 = dx * dx + dz * dz || 1;
    const t = Math.max(0, Math.min(1, ((x - p.x) * dx + (z - p.z) * dz) / l2));
    return Math.hypot(x - (p.x + dx * t), z - (p.z + dz * t)) < 4.2;
  });
  const statues = town.nation === 'TERRA' ? [[-10, -10], [10, -10], [-10, 10], [10, 10]] : [];
  const clear = (x: number, z: number, r: number): boolean => !onRoute(x, z) && Math.hypot(x - board.x, z - board.z) > r + 2.5
    && statues.every(([dx, dz]) => Math.hypot(x - sq.x - dx!, z - sq.z - dz!) > r + 1.5);
  const tree: 'maple' | 'ginkgo' = town.nation === 'AQUES' ? 'maple' : 'ginkgo';
  for (let k = 0; k < 8; k++) {
    const a = (k + 0.5) * (Math.PI / 4), x = sq.x + Math.sin(a) * R, z = sq.z + Math.cos(a) * R;
    if (!clear(x, z, 2.2)) continue;
    // A pit kerbed in the town's stone, the tree in it, a bench under it facing the heart of the square.
    b.cylinder(s.cap, x, 0.16, z, 1.25, 1.3, 0.32, 14);
    b.cylinder(town.nation === 'AQUES' ? 'moss' : 'packed_dirt_road', x, 0.33, z, 1.05, 1.05, 0.02, 14);
    b.solid(x, 0.2, z, 2.4, 0.4, 2.4);
    b.plant(tree, x, z, (town.nation === 'AURA' ? 0.7 : 0.9) + rand() * 0.35, 0.3);
    const inward = Math.atan2(sq.x - x, sq.z - z);
    const bx = x + Math.sin(inward) * 2.1, bz = z + Math.cos(inward) * 2.1;
    bench(b, bx, 0, bz, inward + Math.PI);
    if (rand() < 0.6) b.post('household', bx, bz, inward, 0);
  }
  for (let k = 0; k < 4; k++) {
    const a = k * (Math.PI / 2) + 0.2, x = sq.x + Math.sin(a) * (R + 1.6), z = sq.z + Math.cos(a) * (R + 1.6);
    if (clear(x, z, 0.6)) lampPost(b, x, z, 0, a + Math.PI);
  }
  if (town.nation === 'AQUES') {
    // The healers' spring: a low round basin of clean water about the well, its rim wide enough to sit on.
    // The rim is open walls and a ring of cap stones, so nothing lids the water.
    b.cylinder('ashlar_stone_blocks', sq.x, 0.3, sq.z, 3.9, 4.0, 0.6, 32, true);
    b.cylinder('ashlar_stone_blocks', sq.x, 0.3, sq.z, 3.5, 3.5, 0.6, 32, true);
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      b.at(sq.x + Math.sin(a) * 3.72, sq.z + Math.cos(a) * 3.72, a);
      b.box(s.cap, 0, 0.63, 0, 1.0, 0.08, 0.56);
    }
    b.at(0, 0, 0);
    b.cylinder('fresh_water', sq.x, 0.5, sq.z, 3.45, 3.45, 0.04, 32);
    b.cylinder('river_cobbles', sq.x, 0.12, sq.z, 3.45, 3.45, 0.02, 32);
    b.solid(sq.x, 0.4, sq.z, 7.6, 0.8, 7.6);
    for (let k = 0; k < 6; k++) {
      const a = k * (Math.PI / 3), x = sq.x + Math.sin(a) * 5.6, z = sq.z + Math.cos(a) * 5.6;
      if (clear(x, z, 0.8)) planter(b, x, 0, z, 0.55, rand);
    }
    b.post('keeper', sq.x + 4.6, sq.z, -Math.PI / 2, 0);
  } else if (town.nation === 'TERRA') {
    // Ochre banners on tall poles between the statues, a brazier at every pole's foot.
    for (const [dx, dz] of [[0, -11], [-11, 0], [11, 0], [0, 11]] as const) {
      const x = sq.x + dx, z = sq.z + dz;
      if (!clear(x, z, 0.8)) continue;
      b.cylinder(s.timber, x, 4.5, z, 0.09, 0.12, 9, 8);
      b.at(x, z, Math.atan2(-dx, -dz));
      b.box('ochre_cloth', 0, 6.4, 0.5, 1.4, 4.2, 0.04);
      b.box('gold_trim', 0, 8.55, 0.5, 1.6, 0.08, 0.08);
      b.at(0, 0, 0);
      brazier(b, x + Math.sign(dz || 1) * 1.4, z - Math.sign(dx || 1) * 1.4, 0);
    }
  } else {
    // The compass rose: eight dark bands from the well out to the court's rim, the four winds longer.
    for (let k = 0; k < 8; k++) {
      const a = k * (Math.PI / 4), long = k % 2 === 0 ? R - 0.5 : R * 0.6;
      b.at(sq.x, sq.z, a);
      b.box('river_cobbles', 0, 0.036, 2.4 + long / 2 - 1.2, k % 2 === 0 ? 0.7 : 0.45, 0.02, long - 2.4);
      b.at(0, 0, 0);
    }
    b.cylinder('basalt_cobblestone', sq.x, 0.037, sq.z, R * 0.42, R * 0.42, 0.02, 40);
    b.cylinder(s.heart, sq.x, 0.039, sq.z, R * 0.42 - 0.5, R * 0.42 - 0.5, 0.02, 40);
    // Masts round the rose, their long pennants out on the wind (it blows off the peaks, toward the drop).
    for (let k = 0; k < 6; k++) {
      const a = (k + 0.5) * (Math.PI / 3), x = sq.x + Math.sin(a) * (R - 3.2), z = sq.z + Math.cos(a) * (R - 3.2);
      if (!clear(x, z, 0.8)) continue;
      b.cylinder(s.timber, x, 5.5, z, 0.08, 0.12, 11, 8);
      b.cylinder('pale_stone', x, 0.3, z, 0.45, 0.55, 0.6, 10);
      b.solid(x, 1.5, z, 0.6, 3, 0.6);
      // Three long streamers of AURA linen, the middle one sky blue, each forked at its tail and heavy enough to read
      // from the street below.
      for (let p = 0; p < 3; p++) {
        const cloth: Surface = p === 1 ? 'sky_cloth' : 'aura_cloth', len = 3.8 - p * 0.6, y = 10.25 - p * 0.85;
        b.box(cloth, x, y, z + 0.1 + len / 2, 0.06, 0.72, len, { x: 0.08 * (p - 1) });
        for (const f of [-1, 1]) b.box(cloth, x, y + f * 0.2, z + 0.1 + len + 0.45, 0.05, 0.28, 0.9, { x: 0.08 * (p - 1) - f * 0.12 });
      }
    }
  }
}

/** Builds the whole home town into `b`, in its nation's own stone, paint and tiles (nation-style.ts). */
export function buildHomeTown(b: WorldBuilder, town: HomeTown): void {
  b.restyled(NATION_SWAP[town.nation], () => withHouseForm(nationHouseForm(town.nation), () => buildTown(b, town)));
}

function buildTown(b: WorldBuilder, town: HomeTown): void {
  const s = STYLES[town.nation];
  const rand = seeded(town.nation === 'AQUES' ? 23 : town.nation === 'TERRA' ? 29 : 31);
  const { x0, x1, z0, z1 } = town.bounds;
  const g = new Ground({ x0: x0 + 0.6, x1: x1 - 0.6, z0: z0 + 0.6, z1: z1 - 0.6 });
  // Gates keep a clear way in.
  for (const q of town.gates) {
    const w = q.width + 6;
    if (q.side === 'n') g.take({ x0: q.at - w / 2, x1: q.at + w / 2, z0: z0 - 2, z1: z0 + 14 });
    if (q.side === 's') g.take({ x0: q.at - w / 2, x1: q.at + w / 2, z0: z1 - 14, z1: z1 + 2 });
    if (q.side === 'w') g.take({ x0: x0 - 2, x1: x0 + 14, z0: q.at - w / 2, z1: q.at + w / 2 });
    if (q.side === 'e') g.take({ x0: x1 - 14, x1: x1 + 2, z0: q.at - w / 2, z1: q.at + w / 2 });
  }
  ground(b, town, s, rand, g);
  walls(b, town, s, rand);
  arrival(b, town, s, rand, g);
  masterPost(b, town, s, rand, g);
  const board = homeAnchor(town, 'notice_board');
  noticeBoard(b, board.x, board.z, 0, 0, rand);
  g.takeCircle(board.x, board.z, 3.5);
  countingHouse(b, town, s, rand, g);
  market(b, town, s, rand, g);
  square(b, town, s, rand);
  arch(b, town, s, rand, g);
  registrar(b, town, g);
  coach(b, town, rand, g);
  const forges: Rect[] = [];
  if (town.nation === 'AQUES') keld(b, town, s, rand, g);
  else if (town.nation === 'TERRA') { rauk(b, town, s, rand, g); forges.push({ x0: -12, x1: 12, z0: 12, z1: 44 }); }
  else hjall(b, town, s, rand, g);
  mainStreet(b, town);
  fronts(b, town, s, rand, g, forges);
  lamps(b, town, g);
  yards(b, town, rand, g);
  // This nation's record of the Allborn, at the square's edge (placed last, on ground the plan above leaves open).
  allbornStones(b, town.zone);
  b.at(0, 0, 0);
  floor(b, town, s, g.holes);
}
