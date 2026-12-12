import { seeded, type WorldBuilder } from './builder.js';
import { COACH_STOPS } from '../../../shared/src/net/coach.js';
import { homeAnchor, type HomeNation, type HomeTown } from '../../../shared/src/world/home/hometowns.js';
import { coachCarriage } from './coach-carriage.js';
import type { Surface } from './materials.js';
import { roof } from './roofs.js';
import { brazier, hall, marketStall, noticeBoard, townHouse, well, type Rank } from './style-kit.js';
import { clutter, lampPost, lanternString, paperLantern, parkedCart, paveStreet, timberStack, type Strip } from './street.js';
import { planter } from './walls.js';

/**
 * The home towns of AQUES, TERRA and AURA (shared/src/world/home/hometowns.ts places every anchor), built from the
 * same kit as Sindr and Chromara: town-house fronts, curved tiled roofs, patterned paving, lamp posts and lantern
 * strings, the scanned props. All three share one plan: the arrival at the west end, the master's post beside it,
 * the main street east past the square with its notice board and counting house, the market, the east arch and the
 * post coach. What makes each its nation's (docs/LORE.md) is built over the plan:
 *
 * - Varda, AQUES: a river-delta town. A tidal basin and pier at the arrival, a canal along the south side with stilt
 *   houses over the water, indigo cloth and grey stone.
 * - Halda, TERRA: a canyon fortress. Ochre cliffs rise beyond both walls, house fronts are cut into the south cliff
 *   on terraces, the arrival is a basalt altar, the cloth is terracotta.
 * - Naust, AURA: a town on the high cliffs. Pale stone and lime, wind towers with vanes, rope bridges strung
 *   between them, the arrival a railed terrace over the drop.
 */

const WALL_H = 8;
const WALL_T = 3;
const EAST = Math.PI / 2, WEST = -Math.PI / 2;
/** House fronts on the main street stand this far either side of its centre line (z 0). */
const FRONT = 7;

interface Style {
  wall: Surface; band: Surface; cap: Surface; cloth: Surface; timber: Surface;
  tile: 'roof_tile_red' | 'roof_tile_charcoal';
  ranks: Rank[];
  street: Strip[];
}

const STYLES: Record<HomeNation, Style> = {
  AQUES: {
    wall: 'ashlar_stone_blocks', band: 'indigo_cloth', cap: 'pale_stone', cloth: 'indigo_cloth', timber: 'raw_timber',
    tile: 'roof_tile_charcoal', ranks: ['merchant', 'common', 'merchant', 'guild'],
    street: [{ w: 1.4, surface: 'river_cobbles' }, { w: 1, surface: 'basalt_cobblestone' }, { w: 5.2, surface: 'worn_flagstones' },
      { w: 1, surface: 'basalt_cobblestone' }, { w: 1.4, surface: 'river_cobbles' }],
  },
  TERRA: {
    wall: 'basalt_rock_face', band: 'terracotta', cap: 'ashlar_stone_blocks', cloth: 'terracotta', timber: 'charred_timber_beams',
    tile: 'roof_tile_red', ranks: ['common', 'merchant', 'common', 'guild'],
    street: [{ w: 1.6, surface: 'packed_dirt_road' }, { w: 0.9, surface: 'basalt_cobblestone' }, { w: 5, surface: 'ashlar_stone_blocks' },
      { w: 0.9, surface: 'basalt_cobblestone' }, { w: 1.6, surface: 'packed_dirt_road' }],
  },
  AURA: {
    wall: 'pale_stone', band: 'lime_plaster', cap: 'pale_stone', cloth: 'indigo_cloth', timber: 'raw_timber',
    tile: 'roof_tile_charcoal', ranks: ['guild', 'noble', 'guild', 'merchant'],
    street: [{ w: 1.4, surface: 'pale_stone' }, { w: 0.9, surface: 'river_cobbles' }, { w: 5.4, surface: 'pale_stone' },
      { w: 0.9, surface: 'river_cobbles' }, { w: 1.4, surface: 'pale_stone' }],
  },
};

function ground(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0 + 2 * WALL_T, d = z1 - z0 + 2 * WALL_T;
  b.at(0, 0, 0);
  b.box(town.nation === 'TERRA' ? 'packed_dirt_road' : 'worn_flagstones', cx, -0.05, cz, w, 0.1, d);
  b.solid(cx, -0.5, cz, w + 20, 1, d + 20);
  // The main street from the arrival to the coach, and the lane north past the counting house.
  paveStreet(b, { x0: -50, z0: 0, x1: 62, z1: 0, y: 0.012, strips: s.street, crossEvery: 9, wet: town.nation === 'AQUES' ? 0.6 : 0.25, keepClear: [[36, 64]] }, rand);
  paveStreet(b, { x0: -12, z0: -5, x1: -12, z1: -15, y: 0.014, strips: s.street.slice(1, 4), wet: 0.2 }, rand);
  // The square: a ring of cobbles round paving of the town's stone, a well at its heart.
  const heart: Surface = town.nation === 'AURA' ? 'pale_stone' : town.nation === 'TERRA' ? 'ashlar_stone_blocks' : 'worn_flagstones';
  b.cylinder('river_cobbles', 0, 0.02, 0, 13.5, 13.5, 0.04, 56);
  b.cylinder(heart, 0, 0.026, 0, 12.6, 12.6, 0.04, 56);
  b.cylinder('basalt_cobblestone', 0, 0.032, 0, 4.6, 4.6, 0.04, 32);
  well(b, 0, 0, 0);
  // The arrival's ground at the street's west end.
  b.box(heart, -54, 0.016, 0, 14, 0.03, 16);
  b.box('river_cobbles', -54, 0.02, 0, 10, 0.03, 12);
}

/** A run of the town wall centred (x, z), sx by sz, in the nation's stone. */
function wallRun(b: WorldBuilder, s: Style, x: number, z: number, sx: number, sz: number): void {
  const long = sx > sz, len = long ? sx : sz, thick = long ? sz : sx;
  b.at(x, z, long ? Math.PI / 2 : 0);
  b.box('basalt_rock_face', 0, 0.6, 0, thick + 0.5, 1.2, len);
  b.box(s.wall, 0, WALL_H / 2, 0, thick, WALL_H, len);
  b.box(s.band, 0, WALL_H - 0.5, 0, thick + 0.12, 0.45, len);
  b.box(s.cap, 0, WALL_H + 0.05, 0, thick + 0.4, 0.12, len);
  for (let t = -len / 2 + 1.5; t < len / 2 - 0.8; t += 3.4) b.box(s.wall, 0, WALL_H + 0.65, t, thick, 1.1, 1.5);
  for (const side of [-1, 1]) b.ao([side * (thick / 2 + 0.26), 0.02, -len / 2], [side * (thick / 2 + 0.26), 0.02, len / 2], [side * 1.4, 0, 0], 0.6);
  b.solid(0, WALL_H / 2, 0, thick, WALL_H, len);
  b.at(0, 0, 0);
}

function walls(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const { x0, x1, z0, z1 } = town.bounds;
  const span = x1 - x0 + 2 * WALL_T;
  wallRun(b, s, (x0 + x1) / 2, z0 - WALL_T / 2, span, WALL_T);
  wallRun(b, s, (x0 + x1) / 2, z1 + WALL_T / 2, span, WALL_T);
  wallRun(b, s, x0 - WALL_T / 2, (z0 + z1) / 2, WALL_T, z1 - z0);
  wallRun(b, s, x1 + WALL_T / 2, (z0 + z1) / 2, WALL_T, z1 - z0);
  // The coach road's gate in the east wall, its leaves shut behind the coach.
  b.at(x1 + WALL_T / 2, 0, 0);
  for (let i = -2; i <= 2; i++) b.box(s.timber, -WALL_T / 2 - 0.05, 2.6, i * 1.15, 0.3, 5.2, 1.0);
  for (const y of [1.2, 4.0]) b.box('blackened_rusted_iron', -WALL_T / 2 - 0.15, y, 0, 0.12, 0.25, 6);
  b.at(0, 0, 0);
  // Corner towers under the town's roofs.
  for (const [tx, tz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1]] as const) {
    const ox = tx + (tx === x0 ? -WALL_T / 2 : WALL_T / 2), oz = tz + (tz === z0 ? -WALL_T / 2 : WALL_T / 2);
    b.at(ox, oz, 0);
    b.box('basalt_rock_face', 0, 0.8, 0, 6.6, 1.6, 6.6);
    b.box(s.wall, 0, 5.5, 0, 6, 11, 6);
    b.box(s.band, 0, 11.1, 0, 6.2, 0.3, 6.2);
    for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) b.box('window', fx * 2.98, 9.6, fz * 2.98, fx ? 0.04 : 0.8, 1.1, fz ? 0.04 : 0.8);
    roof(b, { w: 6.2, d: 6.2, base: 11.2, pitch: 0.62, overhang: 0.9, curve: 0.22, cornerLift: 0.3, gableRatio: 0.5, tile: s.tile, trim: town.nation === 'AURA' }, rand);
    b.solid(0, 5.5, 0, 6, 11, 6);
    b.at(0, 0, 0);
  }
}

/** A row of town houses along the main street, fronts on z = ±FRONT, from x xa to xb. */
function streetRow(b: WorldBuilder, s: Style, side: -1 | 1, xa: number, xb: number, rand: () => number): void {
  let x = xa, i = 0;
  while (x < xb - 5) {
    const w = 6.2 + rand() * 2.6;
    if (x + w > xb) break;
    const d = 6.5 + rand() * 1.5;
    townHouse(b, {
      x: x + w / 2, z: side * (FRONT + d / 2), y: 0, yaw: side < 0 ? 0 : Math.PI, w, d,
      floors: rand() < 0.8 ? 2 : 1, rank: s.ranks[i % s.ranks.length]!, shop: rand() < 0.5, balcony: rand() < 0.5,
      sign: rand() < 0.6 ? 2 + Math.floor(rand() * 2) : 0, awning: rand() < 0.5, lantern: true, footing: 0.6, wares: rand() < 0.3,
    }, rand);
    b.at(0, 0, 0);
    if (i % 3 === 1) clutter(b, x + w / 2 + (rand() < 0.5 ? -1 : 1) * (w / 2 - 1.1), side * (FRONT - 0.6), 0, side < 0 ? 0 : Math.PI, rand);
    x += w + 0.3; i++;
  }
}

/** A row of houses along a north-south lane at x, fronts facing it from `side`, from z za to zb. */
function laneRow(b: WorldBuilder, s: Style, x: number, side: -1 | 1, za: number, zb: number, rand: () => number): void {
  let z = za, i = 0;
  while (z < zb - 5) {
    const w = 6.4 + rand() * 2.4;
    if (z + w > zb) break;
    const d = 7;
    townHouse(b, {
      x: x + side * (3.5 + d / 2), z: z + w / 2, y: 0, yaw: side < 0 ? EAST : WEST, w, d,
      floors: rand() < 0.7 ? 2 : 1, rank: s.ranks[(i + 1) % s.ranks.length]!, shop: rand() < 0.25, balcony: rand() < 0.5,
      lantern: true, footing: 0.6, weeds: rand() < 0.4,
    }, rand);
    b.at(0, 0, 0);
    z += w + 0.3; i++;
  }
}

function masterPost(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const m = homeAnchor(town, 'master_post');
  // Where the master stands to meet newcomers: a mat of the town's stone, two braziers and a weapon rack behind.
  b.box('pale_stone', m.x, 0.03, m.z, 4.6, 0.06, 4.6);
  brazier(b, m.x - 2.6, m.z + 2.6, 0);
  brazier(b, m.x + 2.6, m.z + 2.6, 0);
  b.at(m.x, m.z + 3.6, 0);
  for (const sx of [-1.2, 1.2]) { b.box(s.timber, sx, 0.9, 0, 0.14, 1.8, 0.14); b.solid(sx, 0.9, 0, 0.2, 1.8, 0.2); }
  for (const y of [0.7, 1.5]) b.box(s.timber, 0, y, 0, 2.6, 0.1, 0.1);
  for (let i = -3; i <= 3; i++) b.box('blackened_rusted_iron', i * 0.32, 1.1, 0.06, 0.05, 1.6, 0.05, { z: 0.12 });
  b.at(0, 0, 0);
  planter(b, m.x - 4.5, 0, m.z - 2, 0.45, rand);
}

function countingHouse(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const a = homeAnchor(town, 'counting_house');
  const cz = a.door!.z - 7.5;
  hall(b, a.x, cz, 0, 0, 12, 8, 0.8, rand);
  b.box('gold_trim', a.x, 0.8 + 3.7, cz + 3.23, 3.2, 0.75, 0.03);
  b.box('paper', a.x, 0.8 + 3.7, cz + 3.26, 3.0, 0.6, 0.03);
  b.box(s.band, a.x, 0.8 + 4.25, cz + 3.24, 12.1, 0.2, 0.04);
  lampPost(b, a.x - 5, a.door!.z - 0.6, 0, 0);
  lampPost(b, a.x + 5, a.door!.z - 0.6, 0, 0);
}

function market(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const st = homeAnchor(town, 'stall_home');
  const z = st.keeper!.z + 0.2;
  // The town's own merchant: the stall that trades, its keeper on the anchor's keeper spot.
  marketStall(b, st.keeper!.x, z, 0, Math.PI, rand, s.cloth);
  b.at(st.keeper!.x, z, Math.PI);
  b.box('gold_trim', 0, 2.62, 2.04, 5.2, 0.06, 0.03);
  b.at(0, 0, 0);
  for (const x of [32]) marketStall(b, x, z, 0, Math.PI, rand, s.cloth);
  for (const x of [18, 30]) marketStall(b, x, -9.6, 0, 0, rand, s.cloth);
  lanternString(b, [16, 5.0, -7.4], [24, 5.0, 8.4], 6);
  lanternString(b, [28, 5.0, -7.4], [34, 5.0, 8.4], 6);
  timberStack(b, 38, -10, 0, rand);
  parkedCart(b, 37, 11, 0, 0.3, rand);
}

function eastArch(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const a = homeAnchor(town, 'east_arch');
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
}

function coach(b: WorldBuilder, town: HomeTown, rand: () => number): void {
  const stop = COACH_STOPS[town.zone];
  b.box('river_cobbles', stop.x, 0.035, stop.z, 18, 0.07, 20);
  coachCarriage(b, stop.x + 1, stop.z - 4.6);
  // A coachman's shelter by the wall, the fare board and a brazier.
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
}

function people(b: WorldBuilder, town: HomeTown): void {
  b.at(0, 0, 0);
  // Porters by the coach and the market, a guard at each end of the street, households at their doors.
  const stop = COACH_STOPS[town.zone];
  b.post('porter', stop.x - 3, stop.z + 4, Math.PI, 0);
  b.post('porter', 36, -6.4, 0, 0);
  b.post('guard', homeAnchor(town, 'east_arch').x - 3, -4.8, WEST, 0, 'always');
  b.post('guard', homeAnchor(town, 'east_arch').x - 3, 4.8, WEST, 0, 'always');
  b.post('household', -8, -6.4, Math.PI, 0, 'always');
  b.post('household', 4, 9.5, 0, 0);
}

// --- What makes each town its nation's ------------------------------------------------------------------------

/** Varda: the tidal basin and pier at the arrival, the south canal with its stilt houses, mooring posts, nets. */
function varda(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const { x0, x1 } = town.bounds;
  // The tidal basin inside the west wall: dark water behind a stone kerb, the pier running out over it.
  const bx = x0 + 4, bw = 8, bd = 28;
  b.box('basalt_cobblestone', bx, 0.02, 0, bw, 0.03, bd);
  b.box('water', bx, 0.05, 0, bw - 0.4, 0.02, bd - 0.4);
  for (const [z0k, z1k] of [[-bd / 2, -1.9], [1.9, bd / 2]] as const) {
    const zc = (z0k + z1k) / 2, len = z1k - z0k;
    b.box('ashlar_stone_blocks', bx + bw / 2, 0.35, zc, 0.8, 0.7, len);
    b.box(s.cap, bx + bw / 2, 0.73, zc, 0.95, 0.06, len);
    // The water itself is kept off: the kerb and the basin are one solid the hero stops at.
    b.solid(bx, 0.6, zc, bw + 0.8, 1.2, len);
  }
  for (const side of [-1, 1]) b.box('ashlar_stone_blocks', bx, 0.35, side * (bd / 2 + 0.4), bw + 0.8, 0.7, 0.8);
  b.at(x0 + 6, 0, 0);
  b.box(s.timber, 0, 0.25, 0, 9, 0.14, 3.4);
  b.solid(0, 0.16, 0, 9, 0.32, 3.4);
  for (const px of [-4, -1.4, 1.2, 3.8]) for (const pz of [-1.6, 1.6]) {
    b.cylinder(s.timber, px, 0.75, pz, 0.12, 0.14, 1.1, 8);
    b.cylinder('charred_timber_beams', px, 1.32, pz, 0.15, 0.15, 0.06, 8);
  }
  b.at(0, 0, 0);
  // The south canal, kerbed and railed, from the basin to the market's end.
  const cz = 21, half = 4;
  b.box('basalt_cobblestone', (x0 + 2 + 40) / 2, 0.03, cz, 40 - x0 - 2, 0.04, half * 2 + 2);
  b.box('water', (x0 + 2 + 40) / 2, 0.08, cz, 40 - x0 - 2, 0.02, half * 2);
  for (const side of [-1, 1]) {
    const kz = cz + side * (half + 0.4);
    b.box('ashlar_stone_blocks', (x0 + 2 + 40) / 2, 0.35, kz, 40 - x0 - 2, 0.7, 0.8);
    b.box(s.cap, (x0 + 2 + 40) / 2, 0.73, kz, 40 - x0 - 1.8, 0.06, 0.95);
    b.solid((x0 + 2 + 40) / 2, 0.8, kz, 40 - x0 - 2, 1.6, 0.8);
  }
  b.solid((x0 + 2 + 40) / 2, 0.4, cz, 40 - x0 - 2, 0.8, half * 2);
  // Stilt houses over the canal's south half: fronts to the water, posts down into it.
  let x = x0 + 12;
  while (x < 34) {
    const w = 6.4 + rand() * 2;
    const d = 7, hz = cz + half + d / 2 - 2.5;
    b.at(x + w / 2, hz, 0);
    for (const px of [-w / 2 + 0.4, 0, w / 2 - 0.4]) b.cylinder(s.timber, px, 0.6, -d / 2 + 0.4, 0.14, 0.16, 1.6, 8);
    b.at(0, 0, 0);
    townHouse(b, { x: x + w / 2, z: hz, y: 1.2, yaw: Math.PI, w, d, floors: rand() < 0.6 ? 2 : 1, rank: rand() < 0.5 ? 'merchant' : 'common',
      balcony: rand() < 0.6, lantern: true, footing: 1.4, awning: rand() < 0.4 }, rand);
    b.at(0, 0, 0);
    x += w + 1.2;
  }
  // Mooring posts and drying nets along the north kerb; a skiff tied up in the water.
  for (let px = x0 + 14; px < 38; px += 7) {
    b.cylinder(s.timber, px, 0.95, cz - half - 0.4, 0.13, 0.15, 0.9, 8);
    b.box('indigo_cloth', px + 3.5, 1.6, cz - half - 1.4, 2.6, 1.4, 0.03);
    for (const dx of [2.2, 4.8]) b.cylinder(s.timber, px + dx, 1.1, cz - half - 1.4, 0.05, 0.05, 2.2, 6);
  }
  b.at(-14, cz, 0.1);
  b.box(s.timber, 0, 0.22, 0, 5, 0.3, 1.5);
  b.box(s.timber, 0, 0.42, 0, 4.4, 0.12, 0.2);
  b.at(0, 0, 0);
  // The north lane's houses, and canal lamps.
  laneRow(b, s, -40, 1, -40, -12, rand);
  laneRow(b, s, 30, -1, -40, -16, rand);
  // The east quarter by the arch: houses facing the coach road, north and south of it.
  laneRow(b, s, 52, -1, -40, -12, rand);
  laneRow(b, s, 52, -1, 14, 37, rand);
  for (let px = -44; px <= 30; px += 12) lampPost(b, px, cz - half - 1.2, 0, Math.PI);
  void x1;
}

/** Halda: ochre cliffs beyond the walls, house fronts cut into the south cliff on terraces, the basalt altar. */
function halda(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const { x0, x1, z0, z1 } = town.bounds;
  // The canyon walls: ragged masses of rock rising beyond the north and south walls.
  for (const [side, edge] of [[-1, z0], [1, z1]] as const) {
    for (let x = x0 - 12; x < x1 + 12; x += 9) {
      const h = 22 + rand() * 18, d = 10 + rand() * 6, w = 9 + rand() * 4;
      const z = edge + side * (WALL_T + d / 2 + rand() * 2);
      b.box(rand() < 0.7 ? 'basalt_rock_face' : 'ashlar_stone_blocks', x, h / 2, z, w, h, d, { y: (rand() - 0.5) * 0.3 });
      b.box('terracotta', x, h * (0.3 + rand() * 0.4), z - side * (d / 2 - 0.1), w * 0.98, 0.7 + rand() * 1.2, 0.3);
    }
  }
  // The south terrace: a stone shelf the cliff houses stand on, its stair down to the street.
  b.at(-6, 30, Math.PI);
  b.podium(0, 0, 88, 14, 1.4, 6);
  b.at(0, 0, 0);
  b.box('terracotta', -6, 1.42, 23.2, 88, 0.08, 0.3);
  // Fronts cut into the south cliff above the terrace: dark doorways, lit windows, balconies hung on the rock.
  b.box('basalt_rock_face', -6, 9, 40, 92, 18, 8);
  b.solid(-6, 9, 40, 92, 18, 8);
  for (let x = -46; x <= 34; x += 8) {
    const y = 1.4;
    b.box('charred_timber_beams', x, y + 1.3, 35.9, 1.5, 2.6, 0.1);
    b.box('window', x - 2.2, y + 1.8, 35.95, 1.0, 1.1, 0.04);
    b.box('window', x + 2.2, y + 1.8, 35.95, 1.0, 1.1, 0.04);
    if (rand() < 0.6) {
      b.box('window', x, y + 6.4, 35.95, 1.4, 1.2, 0.04);
      b.box(s.timber, x, y + 5.3, 35.2, 4.4, 0.16, 1.6);
      b.box(s.timber, x, y + 5.9, 34.45, 4.4, 1.0, 0.08);
    }
    b.box('terracotta', x, y + 3.2, 35.7, 3.4, 0.5, 0.6);
  }
  // Houses along the terrace front, facing the street, and in the north lane.
  for (let x = -44, i = 0; x < 30; x += 9.5, i++) {
    townHouse(b, { x, z: 28.5, y: 1.4, yaw: Math.PI, w: 7.2, d: 6, floors: i % 3 === 0 ? 2 : 1, rank: i % 2 ? 'common' : 'merchant',
      lantern: true, footing: 0.4, weeds: true, awning: i % 2 === 0 }, rand);
    b.at(0, 0, 0);
  }
  laneRow(b, s, -40, 1, -40, -12, rand);
  laneRow(b, s, 30, -1, -40, -16, rand);
  // The east quarter by the arch: houses facing the coach road, north and south of it.
  laneRow(b, s, 52, -1, -40, -12, rand);
  laneRow(b, s, 52, -1, 14, 37, rand);
  void x1;
}

/** Naust: wind towers with vanes, rope bridges between them, the town's edge over the drop, pale stone. */
function naust(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const { x0, x1, z0, z1 } = town.bounds;
  // The cliff the town stands on falls away beyond the walls: pale rock skirts going down.
  for (const [side, edge] of [[-1, z0], [1, z1]] as const) {
    for (let x = x0 - 10; x < x1 + 10; x += 10) b.box('pale_stone', x, -14, edge + side * (WALL_T + 5), 10.5, 28, 8 + rand() * 4, { y: (rand() - 0.5) * 0.2 });
  }
  for (const x of [x0 - WALL_T - 5, x1 + WALL_T + 5]) b.box('pale_stone', x, -14, (z0 + z1) / 2, 8, 28, z1 - z0 + 16);
  // Wind towers: slender pale shafts, a lime lantern room, four vanes on the windward side.
  const towers: Array<[number, number]> = [[-48, -24], [-48, 24], [12, 26], [46, -26], [46, 26]];
  for (const [tx, tz] of towers) {
    b.at(tx, tz, 0);
    b.box('ashlar_stone_blocks', 0, 0.6, 0, 4.2, 1.2, 4.2);
    b.cylinder('pale_stone', 0, 8, 0, 1.4, 1.8, 16, 12);
    b.cylinder('lime_plaster', 0, 17.2, 0, 2.2, 2.2, 2.4, 12);
    b.cylinder('window', 0, 17.2, 0, 2.24, 2.24, 0.9, 12, true);
    b.cylinder('roof_tile_charcoal', 0, 19.2, 0, 0.2, 2.8, 1.8, 12);
    b.cylinder(s.timber, 0, 17.4, 2.5, 0.16, 0.16, 0.8, 8);
    for (let v = 0; v < 4; v++) b.box('lime_plaster', 0, 17.4, 2.9, 0.5, 5.2, 0.06, { z: (v * Math.PI) / 4 });
    b.solid(0, 8, 0, 3, 16, 3);
    b.at(0, 0, 0);
  }
  // Rope bridges strung high between the towers on each side of the street.
  const span = (a: [number, number], c: [number, number]): void => {
    const [ax, az] = a, [cx, cz] = c;
    const len = Math.hypot(cx - ax, cz - az), yaw = Math.atan2(cx - ax, cz - az);
    b.at((ax + cx) / 2, (az + cz) / 2, yaw);
    const n = Math.floor(len / 0.7);
    for (let i = 0; i < n; i++) {
      const t = i / (n - 1) - 0.5, sag = 1.6 * (1 - 4 * t * t);
      b.box(s.timber, 0, 15 - sag, t * (len - 4), 1.4, 0.08, 0.5);
    }
    for (const sx of [-0.75, 0.75]) b.box('charred_timber_beams', sx, 15.8, 0, 0.04, 0.04, len - 4);
    b.at(0, 0, 0);
  };
  span(towers[0]!, towers[3]!);
  span(towers[1]!, towers[2]!);
  span(towers[2]!, towers[4]!);
  // The Wind Terrace's rail over the drop at the west end, and the lane houses.
  b.at(x0 + 3, 0, 0);
  for (let z = -10; z <= 10; z += 2) { b.box('pale_stone', 0, 0.55, z, 0.3, 1.1, 0.3); }
  b.box('lime_plaster', 0, 1.15, 0, 0.4, 0.14, 21);
  b.solid(0, 0.8, 0, 0.5, 1.6, 21);
  b.at(0, 0, 0);
  laneRow(b, s, -40, 1, -40, -12, rand);
  laneRow(b, s, 30, -1, -40, -16, rand);
  // The south quarter: houses on either side of a lane under the tower at its middle.
  laneRow(b, s, -40, 1, 17, 40, rand);
  laneRow(b, s, 30, -1, 16, 40, rand);
  for (let x = -26; x <= 30; x += 14) lanternString(b, [x, 6.4, -FRONT], [x + 3, 6.2, FRONT], 6);
}

function arrival(b: WorldBuilder, town: HomeTown, s: Style, rand: () => number): void {
  const a = homeAnchor(town, 'arrival');
  if (town.nation === 'AQUES') {
    // The Tidal Pier's head: a stone landing with bollards, where the tide brought the newcomer in.
    b.podium(a.x, a.z + 9, 6, 3, 0.5);
    for (const z of [-4, 4]) b.cylinder('blackened_rusted_iron', a.x + 3, 0.45, a.z + z, 0.22, 0.28, 0.9, 10);
  } else if (town.nation === 'TERRA') {
    // The Basalt Altar: a stepped basalt block with an ochre cloth over it and braziers at its corners.
    b.podium(a.x, a.z, 6, 6, 0.6, 3);
    b.box('basalt_rock_face', a.x, 0.6 + 0.8, a.z, 2.6, 1.6, 1.8);
    b.box('terracotta', a.x, 0.6 + 1.62, a.z, 2.8, 0.06, 1.0);
    b.solid(a.x, 1.4, a.z, 2.6, 1.6, 1.8);
    for (const [dx, dz] of [[-2.6, -2.6], [2.6, -2.6], [-2.6, 2.6], [2.6, 2.6]] as const) brazier(b, a.x + dx, a.z + dz, 0.6);
  } else {
    // The Wind Terrace: a raised pale floor with a vane on a mast, open to the sky.
    b.box('pale_stone', a.x, 0.15, a.z, 10, 0.3, 14);
    b.box('pale_stone', a.x + 5.4, 0.08, a.z, 0.8, 0.16, 6);
    b.solid(a.x + 5.4, 0.08, a.z, 0.8, 0.16, 6);
    b.solid(a.x, 0.15, a.z, 10, 0.3, 14);
    b.cylinder(s.timber, a.x - 3, 4.4, a.z - 5, 0.14, 0.18, 8, 10);
    b.box('indigo_cloth', a.x - 3, 7.2, a.z - 4, 0.04, 1.4, 2.0);
  }
  lampPost(b, a.x + 4, a.z - 6, 0, 0);
  lampPost(b, a.x + 4, a.z + 6, 0, Math.PI);
  void rand;
}

/** Builds the whole home town into `b`. */
export function buildHomeTown(b: WorldBuilder, town: HomeTown): void {
  const s = STYLES[town.nation];
  const rand = seeded(town.nation === 'AQUES' ? 23 : town.nation === 'TERRA' ? 29 : 31);
  ground(b, town, s, rand);
  walls(b, town, s, rand);
  arrival(b, town, s, rand);
  masterPost(b, town, s, rand);
  const board = homeAnchor(town, 'notice_board');
  noticeBoard(b, board.x, board.z, 0, 0, rand);
  countingHouse(b, town, s, rand);
  market(b, town, s, rand);
  eastArch(b, town, s, rand);
  coach(b, town, rand);
  // The main street's houses between the arrival and the square, and between the market and the arch.
  streetRow(b, s, -1, -34, -19, rand);
  streetRow(b, s, 1, -34, -14, rand);
  streetRow(b, s, -1, 37, 43, rand);
  for (let x = -32; x <= -16; x += 8) { lampPost(b, x, -FRONT + 0.8, 0, 0); lampPost(b, x + 4, FRONT - 0.8, 0, Math.PI); }
  if (town.nation === 'AQUES') varda(b, town, s, rand);
  else if (town.nation === 'TERRA') halda(b, town, s, rand);
  else naust(b, town, s, rand);
  people(b, town);
  b.at(0, 0, 0);
}
