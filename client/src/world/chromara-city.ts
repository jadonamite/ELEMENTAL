import { LatheGeometry, Matrix4, TorusGeometry, Vector2 } from 'three';
import { allbornStones } from './allborn-stones.js';
import { seeded, type WorldBuilder } from './builder.js';
import { CHROMARA_ANCHORS, CHROMARA_BOUNDS, chromaraAnchor } from '../../../shared/src/world/chromara/chromara.js';
import { COACH_STOPS } from '../../../shared/src/net/coach.js';
import { coachCarriage } from './coach-carriage.js';
import { roof } from './roofs.js';
import { brazier, compoundWall, hall, marketStall, noticeBoard, registrarDesk, roofedGate, townHouse, well, type Rank } from './style-kit.js';
import { clutter, lampPost, lanternString, paperLantern, parkedCart, paveStreet, timberStack, type Strip } from './street.js';
import { planter } from './walls.js';

/**
 * Chromara, the Lord's capital, in the city's own metres (shared/src/world/chromara/chromara.json places every
 * anchor). The coach sets down in the yard inside the west wall; the avenue runs east through the West Arch to the
 * Edict plaza and on to the high market. The treasury and the bank face the plaza from the north, the Arena stands
 * in the north-east, and the south avenue runs past the sealed statue of the Allborn to the shut road gate.
 *
 * Built from the same kit as Sindr (style-kit, street, roofs, walls): the town-house fronts, the curved tiled
 * roofs, the patterned paving, the lamp posts and lantern strings, the scanned props. The capital is the richer
 * town: noble and guild ranks, lime plaster and red lacquer, cleaner streets, walled residences of the court.
 */

const WALL_H = 9;
const WALL_T = 3;
/** Paving across an avenue, 10 m: cobble edges, cobble bands, flagstones down the middle. */
const AVENUE: Strip[] = [
  { w: 1.6, surface: 'basalt_cobblestone' }, { w: 0.9, surface: 'river_cobbles' }, { w: 5, surface: 'worn_flagstones' },
  { w: 0.9, surface: 'river_cobbles' }, { w: 1.6, surface: 'basalt_cobblestone' },
];
/** House fronts on the west and east avenues stand this far either side of the centre line (z 0). */
const WEST_FRONT = 7.5;
/** House fronts on the south avenue: wide, a processional way to the statue and the road gate. */
const SOUTH_FRONT = 13;
/** Yaw for a front facing +x, and -x. */
const EAST = Math.PI / 2, WEST = -Math.PI / 2;

function ground(b: WorldBuilder, rand: () => number): void {
  const { x0, x1, z0, z1 } = CHROMARA_BOUNDS;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0 + 2 * WALL_T, d = z1 - z0 + 2 * WALL_T;
  b.box('worn_flagstones', cx, -0.05, cz, w, 0.1, d);
  b.solid(cx, -0.5, cz, w + 20, 1, d + 20);
  // The avenues, west and east of the plaza and south from it to the road gate.
  paveStreet(b, { x0, z0: 0, x1: -25, z1: 0, y: 0.012, strips: AVENUE, crossEvery: 10, wet: 0.35 }, rand);
  paveStreet(b, { x0: 25, z0: 0, x1, z1: 0, y: 0.012, strips: AVENUE, crossEvery: 10, wet: 0.35 }, rand);
  paveStreet(b, { x0: 0, z0: 25, x1: 0, z1, y: 0.012, strips: AVENUE, crossEvery: 10, wet: 0.35, keepClear: [[12, 34]] }, rand);
  // The Edict plaza: pale stone, a ring of cobbles, the basalt heart under the stone.
  b.cylinder('pale_stone', 0, 0.02, 0, 26, 26, 0.04, 64);
  b.cylinder('river_cobbles', 0, 0.026, 0, 21.2, 21.2, 0.04, 64);
  b.cylinder('pale_stone', 0, 0.03, 0, 20.2, 20.2, 0.04, 64);
  b.cylinder('basalt_cobblestone', 0, 0.036, 0, 9, 9, 0.04, 40);
  b.cylinder('river_cobbles', 0, 0.04, 0, 7.6, 7.6, 0.04, 40);
  // The statue square on the south avenue.
  b.box('pale_stone', 0, 0.018, 48, 26, 0.03, 22);
  b.box('river_cobbles', 0, 0.022, 48, 18, 0.03, 18);
}

/**
 * A run of the city wall centred (x, z), sx by sz: a basalt footing, ashlar body, a pale stone string course, a
 * red lacquer band, a coping and merlons with pale caps along the walk.
 */
function wallRun(b: WorldBuilder, x: number, z: number, sx: number, sz: number): void {
  const long = sx > sz, len = long ? sx : sz, thick = long ? sz : sx;
  // Local z runs along the wall.
  b.at(x, z, long ? Math.PI / 2 : 0);
  b.box('basalt_rock_face', 0, 0.7, 0, thick + 0.5, 1.4, len);
  b.box('ashlar_stone_blocks', 0, WALL_H / 2, 0, thick, WALL_H, len);
  b.box('pale_stone', 0, 5.6, 0, thick + 0.25, 0.3, len);
  b.box('red_lacquer', 0, WALL_H - 0.45, 0, thick + 0.12, 0.5, len);
  b.box('pale_stone', 0, WALL_H + 0.05, 0, thick + 0.4, 0.12, len);
  for (let s = -len / 2 + 1.5; s < len / 2 - 0.8; s += 3.5) {
    b.box('ashlar_stone_blocks', 0, WALL_H + 0.7, s, thick, 1.2, 1.6);
    b.box('pale_stone', 0, WALL_H + 1.35, s, thick + 0.15, 0.1, 1.75);
  }
  for (const side of [-1, 1]) b.ao([side * (thick / 2 + 0.26), 0.02, -len / 2], [side * (thick / 2 + 0.26), 0.02, len / 2], [side * 1.4, 0, 0], 0.6);
  b.solid(0, WALL_H / 2, 0, thick, WALL_H, len);
  b.at(0, 0, 0);
}

/** A square watch tower on the wall: stone below, a plastered guard room with lit windows, a two-tier red roof. */
function tower(b: WorldBuilder, x: number, z: number, rand: () => number): void {
  b.at(x, z, 0);
  const W = 7, H = 12;
  b.box('basalt_rock_face', 0, 0.8, 0, W + 0.6, 1.6, W + 0.6);
  b.box('ashlar_stone_blocks', 0, H / 2, 0, W, H, W);
  b.box('lime_plaster', 0, H + 1.6, 0, W - 0.8, 3.2, W - 0.8);
  b.box('red_lacquer', 0, H + 0.1, 0, W + 0.2, 0.3, W + 0.2);
  b.box('red_lacquer', 0, H + 3.1, 0, W - 0.6, 0.25, W - 0.6);
  for (const [fx, fz] of [[0, 1], [0, -1], [1, 0], [-1, 0]] as const) {
    for (const o of [-1.4, 1.4]) {
      const wx = fx ? fx * (W / 2 - 0.39) : o, wz = fz ? fz * (W / 2 - 0.39) : o;
      b.box('window', wx, H + 1.7, wz, fx ? 0.04 : 0.7, 1.0, fz ? 0.04 : 0.7);
    }
  }
  roof(b, { w: W - 0.6, d: W - 0.6, base: H + 3.2, pitch: 0.62, overhang: 1.0, curve: 0.22, cornerLift: 0.32, gableRatio: 0.5,
    tiers: 2, tile: 'roof_tile_red', trim: true }, rand);
  b.solid(0, H / 2 + 1, 0, W, H + 2, W);
  b.at(0, 0, 0);
}

function walls(b: WorldBuilder, rand: () => number): void {
  const { x0, x1, z0, z1 } = CHROMARA_BOUNDS;
  const span = x1 - x0 + 2 * WALL_T;
  // North, whole.
  wallRun(b, (x0 + x1) / 2, z0 - WALL_T / 2, span, WALL_T);
  // East, broken at z = 0 by the Avenue Gate, where the east avenue runs on out through the wards to the city's
  // East Gate and the march road to IGNIS. It stands open: the Edict keeps the Quarter, not a door.
  const avenue = 10;
  wallRun(b, x1 + WALL_T / 2, (z0 - avenue) / 2, WALL_T, -z0 - avenue);
  wallRun(b, x1 + WALL_T / 2, (z1 + avenue) / 2, WALL_T, z1 - avenue);
  avenueGate(b, x1 + WALL_T / 2, avenue);
  // West, broken by the coach road at z = 0, which the coach gate closes behind it.
  const gap = 6;
  wallRun(b, x0 - WALL_T / 2, (z0 - gap) / 2, WALL_T, -z0 - gap);
  wallRun(b, x0 - WALL_T / 2, (z1 + gap) / 2, WALL_T, z1 - gap);
  b.at(x0 - WALL_T / 2, 0, 0);
  for (let i = -2; i <= 2; i++) b.box('charred_timber_beams', 0, 2.6, i * 1.15, 0.35, 5.2, 1.0);
  for (const y of [1.2, 4.0]) b.box('blackened_rusted_iron', 0, y, 0, 0.45, 0.25, 6);
  for (let i = -2; i <= 2; i++) for (const y of [1.2, 4.0]) b.cylinder('blackened_rusted_iron', 0.3, y, i * 1.15, 0.08, 0.08, 0.06, 8);
  b.box('ashlar_stone_blocks', 0, 7.2, 0, WALL_T, 3.6, gap * 2);
  b.box('red_lacquer', WALL_T / 2 + 0.03, 6.4, 0, 0.06, 1.0, 3.6);
  b.box('gold_trim', WALL_T / 2 + 0.07, 6.4, 0, 0.03, 0.08, 3.0);
  b.solid(0, WALL_H / 2, 0, WALL_T, WALL_H, gap * 2);
  b.at(0, 0, 0);
  // South, broken by the road gate to the boss grounds (built in `bossGate`).
  wallRun(b, (x0 - WALL_T + -6) / 2, z1 + WALL_T / 2, -6 - (x0 - WALL_T), WALL_T);
  wallRun(b, (x1 + WALL_T + 6) / 2, z1 + WALL_T / 2, x1 + WALL_T - 6, WALL_T);
  // Watch towers at the corners, either side of the coach gate and along the long walls.
  const out = (v: number, lo: number, hi: number): number => v + (v === lo ? -WALL_T / 2 : v === hi ? WALL_T / 2 : 0);
  for (const [tx, tz] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [x0, -11], [x0, 11], [x1, -13], [x1, 13], [0, z0], [-56, z0], [56, z0], [x1, 40], [x0, 60]] as const) {
    tower(b, out(tx, x0, x1), out(tz, z0, z1), rand);
  }
}

/**
 * The Avenue Gate: an open arch through the east wall at z = 0, `gap` wide. Its lintel carries the lacquer band and the
 * Edict's gold rule; iron-shod jambs either side, a lamp on each, and the avenue's paving running on under it.
 */
function avenueGate(b: WorldBuilder, x: number, gap: number): void {
  b.at(x, 0, 0);
  // Jambs: basalt plinths, ashlar faces turned into the opening.
  for (const s of [-1, 1]) {
    b.box('basalt_rock_face', 0, 0.6, s * (gap / 2 + 0.2), WALL_T + 0.8, 1.2, 0.4);
    b.box('ashlar_stone_blocks', 0, 3.6, s * (gap / 2 + 0.25), WALL_T + 0.4, 7.2, 0.5);
    b.box('blackened_rusted_iron', 0, 3.2, s * (gap / 2 + 0.02), WALL_T + 0.5, 0.18, 0.06);
    b.solid(0, 3.6, s * (gap / 2 + 0.25), WALL_T + 0.4, 7.2, 0.5);
    for (const f of [-1, 1]) {
      b.box('blackened_rusted_iron', f * (WALL_T / 2 + 0.35), 4.6, s * (gap / 2 + 0.9), 0.12, 0.6, 0.12);
      b.box('window', f * (WALL_T / 2 + 0.42), 4.15, s * (gap / 2 + 0.9), 0.32, 0.42, 0.32);
    }
  }
  // The lintel and its bands, both faces.
  b.box('ashlar_stone_blocks', 0, 8.1, 0, WALL_T + 0.6, 1.8, gap + 1.6);
  b.box('pale_stone', 0, 9.15, 0, WALL_T + 0.9, 0.3, gap + 2.2);
  for (const f of [-1, 1]) {
    b.box('red_lacquer', f * (WALL_T / 2 + 0.33), 7.9, 0, 0.06, 0.9, gap - 0.4);
    b.box('gold_trim', f * (WALL_T / 2 + 0.37), 7.9, 0, 0.03, 0.08, gap - 1.2);
  }
  b.solid(0, 8.1, 0, WALL_T + 0.6, 1.8, gap + 1.6);
  // The avenue's paving under the arch and out onto the wards' street.
  b.box('basalt_cobblestone', 4, 0.03, 0, WALL_T + 14, 0.06, gap - 0.6);
  b.box('pale_stone', 4, 0.035, -gap / 2 + 0.3, WALL_T + 14, 0.07, 0.5);
  b.box('pale_stone', 4, 0.035, gap / 2 - 0.3, WALL_T + 14, 0.07, 0.5);
  b.at(0, 0, 0);
}

function coachYard(b: WorldBuilder, rand: () => number): void {
  const stop = COACH_STOPS.chromara;
  b.box('river_cobbles', stop.x - 2, 0.035, stop.z, 30, 0.07, 24);
  b.box('basalt_cobblestone', stop.x - 2, 0.04, stop.z - 12.4, 30, 0.07, 0.8);
  b.box('basalt_cobblestone', stop.x - 2, 0.04, stop.z + 12.4, 30, 0.07, 0.8);
  // The coach, standing along the road with its door to the yard.
  coachCarriage(b, stop.x - 4, stop.z - 4.6);
  // The coach house along the north side: open bays under a charcoal roof.
  const shed = { x: stop.x - 2, z: stop.z - 18.5, w: 24, d: 7 };
  b.at(shed.x, shed.z, 0);
  b.box('ashlar_stone_blocks', 0, 2.2, -shed.d / 2 + 0.3, shed.w, 4.4, 0.6);
  for (const sx of [-1, 1]) b.box('ashlar_stone_blocks', sx * (shed.w / 2 - 0.3), 2.2, 0, 0.6, 4.4, shed.d);
  for (let i = -3; i <= 3; i++) {
    b.box('charred_timber_beams', i * 3.8, 2.2, shed.d / 2 - 0.3, 0.3, 4.4, 0.3);
    b.solid(i * 3.8, 2.2, shed.d / 2 - 0.3, 0.4, 4.4, 0.4);
  }
  b.box('charred_timber_beams', 0, 4.45, shed.d / 2 - 0.3, shed.w, 0.3, 0.3);
  b.ao([-shed.w / 2, 0.02, shed.d / 2 - 0.5], [shed.w / 2, 0.02, shed.d / 2 - 0.5], [0, 0, -shed.d + 0.8], 0.7);
  roof(b, { w: shed.w + 0.4, d: shed.d + 0.4, base: 4.6, pitch: 0.5, overhang: 1.1, curve: 0.18, cornerLift: 0.14, gableRatio: 0.45,
    tile: 'roof_tile_charcoal', trim: false }, rand);
  b.solid(0, 2.2, -shed.d / 2 + 0.3, shed.w, 4.4, 0.6);
  for (const sx of [-1, 1]) b.solid(sx * (shed.w / 2 - 0.3), 2.2, 0, 0.6, 4.4, shed.d);
  b.at(0, 0, 0);
  // Hay, feed and the coachmen's stores along the shed front; a hand cart left by the yard gate.
  clutter(b, shed.x - 8, shed.z + shed.d / 2 + 0.9, 0, 0, rand);
  clutter(b, shed.x + 6, shed.z + shed.d / 2 + 0.9, 0, 0, rand);
  timberStack(b, shed.x + 10.5, shed.z + shed.d / 2 + 1, 0, rand);
  parkedCart(b, stop.x - 12, stop.z + 9, 0, 0.4, rand);
  // Hitching rail by the yard's mouth.
  b.at(stop.x + 3, stop.z - 8.5, 0);
  for (const sx of [-2, 0, 2]) { b.box('charred_timber_beams', sx, 0.55, 0, 0.16, 1.1, 0.16); b.solid(sx, 0.55, 0, 0.25, 1.1, 0.25); }
  b.box('charred_timber_beams', 0, 1.05, 0, 4.3, 0.12, 0.12);
  b.at(0, 0, 0);
  // The fare board, a well for the horses, a brazier the coachmen warm their hands at, lamps at the yard's mouth.
  noticeBoard(b, stop.x - 8, stop.z + 5.5, 0, Math.PI, rand);
  well(b, stop.x - 13, stop.z - 7, 0);
  brazier(b, stop.x + 6, stop.z + 8, 0);
  lampPost(b, stop.x + 9, stop.z - 6.5, 0, 0);
  lampPost(b, stop.x + 9, stop.z + 6.5, 0, Math.PI);
}

function westArch(b: WorldBuilder, rand: () => number): void {
  const a = chromaraAnchor('west_arch');
  b.at(a.x, a.z, 0);
  for (const s of [-1, 1]) {
    b.box('basalt_rock_face', 0, 0.6, s * 7, 3.8, 1.2, 3.8);
    b.box('pale_stone', 0, 5.4, s * 7, 3, 9.6, 3);
    b.box('red_lacquer', 0, 3.2, s * 7, 3.06, 0.5, 3.06);
    b.box('gold_trim', 0, 3.5, s * 7, 3.1, 0.1, 3.1);
    b.solid(0, 5, s * 7, 3.8, 10, 3.8);
  }
  b.box('pale_stone', 0, 11, 0, 3.4, 2, 17);
  for (const sx of [-1, 1]) {
    b.box('red_lacquer', sx * 1.75, 11, 0, 0.1, 1.2, 9);
    b.box('gold_trim', sx * 1.82, 11, 0, 0.04, 0.08, 8);
  }
  b.box('red_lacquer', 0, 9.9, 0, 3.0, 0.3, 11);
  roof(b, { w: 5.2, d: 19, base: 12, pitch: 0.6, overhang: 1.3, curve: 0.24, cornerLift: 0.4, gableRatio: 0.5,
    tile: 'roof_tile_red', trim: true }, rand);
  b.at(0, 0, 0);
  // Lanterns hung under the lintel, over the road.
  for (const z of [-3.5, 0, 3.5]) paperLantern(b, a.x, 8.6, a.z + z, 0.32);
}

function edictStone(b: WorldBuilder): void {
  const a = chromaraAnchor('edict_stone');
  b.podium(a.x, a.z, 4.2, 4.2, 0.8);
  b.box('pale_stone', a.x, 0.8 + 4.5, a.z, 1.6, 9, 1.6);
  b.box('gold_trim', a.x, 9.95, a.z, 1.9, 0.3, 1.9);
  b.cylinder('gold_trim', a.x, 10.5, a.z, 0.05, 0.75, 0.9, 4);
  b.box('ashlar_stone_blocks', a.x, 1.2, a.z, 2.0, 0.8, 2.0);
  // The Edict itself, set in the stone's faces.
  for (const s of [-1, 1]) {
    b.box('red_lacquer', a.x, 4.2, a.z + s * 0.82, 1.1, 2.6, 0.04);
    b.box('paper', a.x, 4.2, a.z + s * 0.85, 0.85, 2.2, 0.02);
    b.box('gold_trim', a.x, 5.56, a.z + s * 0.84, 1.2, 0.08, 0.03);
  }
  b.solid(a.x, 5.3, a.z, 1.6, 9, 1.6);
  for (let i = 0; i < 4; i++) {
    const t = Math.PI / 4 + (i * Math.PI) / 2;
    brazier(b, a.x + Math.cos(t) * 14, a.z + Math.sin(t) * 14, 0);
  }
}

/** A tree in a stone ring, as the capital keeps its trees. */
function treePit(b: WorldBuilder, x: number, z: number, kind: 'ginkgo' | 'maple', rand: () => number): void {
  b.at(0, 0, 0);
  b.cylinder('ashlar_stone_blocks', x, 0.22, z, 1.15, 1.2, 0.44, 16);
  b.cylinder('moss', x, 0.42, z, 0.98, 0.98, 0.04, 16);
  b.solid(x, 0.25, z, 2.3, 0.5, 2.3);
  b.plant(kind, x, z, 0.9 + rand() * 0.25, 0.42, rand() * 6);
}

/** A lacquered pole with two lanterns on a cross arm along the frame's x. */
function lanternPole(b: WorldBuilder, x: number, z: number, yaw: number): void {
  b.at(x, z, yaw);
  b.box('pale_stone', 0, 0.2, 0, 0.6, 0.4, 0.6);
  b.cylinder('red_lacquer', 0, 2.8, 0, 0.1, 0.12, 5.2, 10);
  b.box('red_lacquer', 0, 5.0, 0, 2.2, 0.12, 0.12);
  b.box('gold_trim', 0, 5.45, 0, 0.18, 0.18, 0.18);
  b.solid(0, 2.6, 0, 0.5, 5.2, 0.5);
  b.at(0, 0, 0);
  const c = Math.cos(yaw), sn = Math.sin(yaw);
  for (const s of [-0.95, 0.95]) paperLantern(b, x + s * c, 4.5, z - s * sn, 0.24);
}

function plaza(b: WorldBuilder, rand: () => number): void {
  // Trees to the south-west and north-east, clear of the ways to the market, the board and the statue.
  treePit(b, -16, 15, 'ginkgo', rand);
  treePit(b, -21, 7, 'maple', rand);
  treePit(b, 21, -12, 'ginkgo', rand);
  treePit(b, 17, 17, 'maple', rand);
  // Lantern poles where the avenues meet the plaza.
  for (const [x, z, yaw] of [[-24, -7, 0], [-24, 7, 0], [24, -7, 0], [24, 7.2, 0], [7, 24, EAST], [-7, 24, EAST]] as const) lanternPole(b, x, z, yaw);
  // Planters either side of the treasury's stair.
  for (const x of [-12, -7, 7, 12]) planter(b, x, 0, -35.2, 0.42, rand);
}

function treasury(b: WorldBuilder, rand: () => number): void {
  const a = chromaraAnchor('treasury');
  const cz = a.door!.z - 10.5;
  hall(b, a.x, cz, 0, 0, 28, 14, 1.2, rand, 2);
  // The Lord's mark over the door, a gold lozenge on the lacquer.
  b.box('red_lacquer', a.x, 1.2 + 3.5, cz + 6.22, 1.6, 1.6, 0.05, { x: 0, y: 0, z: Math.PI / 4 });
  b.box('gold_trim', a.x, 1.2 + 3.5, cz + 6.26, 1.1, 1.1, 0.04, { x: 0, y: 0, z: Math.PI / 4 });
  // The clerks' wings either side, smaller halls on lower podiums.
  hall(b, a.x - 22, cz - 3, 0, 0, 8, 6, 0.6, rand);
  hall(b, a.x + 22, cz - 3, 0, 0, 8, 6, 0.6, rand);
  brazier(b, a.x - 5, a.door!.z + 1.2, 0);
  brazier(b, a.x + 5, a.door!.z + 1.2, 0);
}

function bank(b: WorldBuilder, rand: () => number): void {
  const a = chromaraAnchor('counting_house');
  const cz = a.door!.z - 7.5;
  hall(b, a.x, cz, 0, 0, 12, 8, 0.8, rand);
  // The counting house's board over the door.
  b.box('gold_trim', a.x, 0.8 + 3.7, cz + 3.23, 3.2, 0.75, 0.03);
  b.box('paper', a.x, 0.8 + 3.7, cz + 3.26, 3.0, 0.6, 0.03);
  lampPost(b, a.x - 5, a.door!.z - 0.6, 0, 0);
  lampPost(b, a.x + 5, a.door!.z - 0.6, 0, 0);
}

function market(b: WorldBuilder, rand: () => number): void {
  const s = chromaraAnchor('stall_chromara');
  const z = s.keeper!.z + 0.2;
  // The Lord's own stall: the one that trades. Its keeper post lands on the anchor's keeper spot, and its browse
  // spots sit where the player stands to buy.
  marketStall(b, s.keeper!.x, z, 0, Math.PI, rand, 'red_lacquer');
  b.at(s.keeper!.x, z, Math.PI);
  b.box('gold_trim', 0, 2.62, 2.04, 5.2, 0.06, 0.03);
  b.box('gold_trim', 0, 3.2, -1.3, 1.2, 0.5, 0.06);
  b.at(0, 0, 0);
  // The other traders along both sides of the avenue.
  for (const x of [34, 58, 70]) marketStall(b, x, z, 0, Math.PI, rand);
  for (const x of [40, 52, 64]) marketStall(b, x, -10.5, 0, 0, rand);
  // Lanterns strung over the market from pole to pole, between the stalls.
  for (const [nx, sx] of [[46, 40], [58, 52], [70, 64]] as const) {
    lanternPole(b, nx, -7.2, 0);
    lanternPole(b, sx, 9.6, 0);
    lanternString(b, [nx - 0.95, 5.0, -7.2], [sx + 0.95, 5.0, 9.6], 6);
  }
  // Shops behind the stalls: merchant houses on both sides.
  shopRow(b, 37, 78, -13.4, 5.5, 'north', 'merchant', rand);
  shopRow(b, 31, 78, 15.4, 7, 'south', 'merchant', rand);
}

/** A row of town houses from x xa to xb with their fronts on the line `front`, facing the avenue on the given side. */
function shopRow(b: WorldBuilder, xa: number, xb: number, front: number, d: number, side: 'north' | 'south', rank: Rank, rand: () => number): void {
  let x = xa;
  while (x < xb - 5) {
    const w = 6.4 + rand() * 2.8;
    if (x + w > xb) break;
    const cx = x + w / 2;
    townHouse(b, {
      x: cx, z: side === 'north' ? front - d / 2 : front + d / 2, y: 0, yaw: side === 'north' ? 0 : Math.PI, w, d,
      floors: 2, rank, shop: rand() < 0.75, balcony: rand() < 0.6, sign: rand() < 0.7 ? 2 + Math.floor(rand() * 3) : 0,
      awning: rand() < 0.6, lantern: true, footing: 0.6,
    }, rand);
    b.at(0, 0, 0);
    x += w + 0.25;
  }
}

/** A row of houses along the south avenue, fronts facing it, from z za to zb. */
function avenueRow(b: WorldBuilder, side: -1 | 1, za: number, zb: number, rank: Rank, rand: () => number): void {
  let z = za;
  const d = 8;
  let i = 0;
  while (z < zb - 5) {
    const w = 7 + rand() * 3;
    if (z + w > zb) break;
    const cz = z + w / 2;
    townHouse(b, {
      x: side * (SOUTH_FRONT + d / 2), z: cz, y: 0, yaw: side < 0 ? EAST : WEST, w, d,
      floors: rand() < 0.85 ? 2 : 1, rank, shop: rand() < 0.35, balcony: rand() < 0.65,
      sign: rand() < 0.5 ? 2 + Math.floor(rand() * 2) : 0, awning: rand() < 0.3, lantern: true, footing: 0.6,
    }, rand);
    b.at(0, 0, 0);
    // A heap of goods by every other door, against the wall and clear of the avenue.
    if (i % 2 === 1) clutter(b, side * (SOUTH_FRONT - 0.6), cz + (rand() < 0.5 ? -1 : 1) * (w / 2 - 1.2), 0, side < 0 ? EAST : WEST, rand);
    z += w + 0.3;
    i++;
  }
}

/** Paving across a lane, 6 m: cobble edges and bands, flagstones in the middle, as Sindr's lanes. */
const LANE: Strip[] = [
  { w: 1, surface: 'basalt_cobblestone' }, { w: 0.6, surface: 'river_cobbles' }, { w: 2.8, surface: 'worn_flagstones' },
  { w: 0.6, surface: 'river_cobbles' }, { w: 1, surface: 'basalt_cobblestone' },
];

/**
 * A row of houses along a street that runs east, fronts facing it, from x xa to xb. `cz` is the street's centre
 * line and `front` how far either side of it the fronts stand; `side` -1 is the north side.
 */
function rowX(b: WorldBuilder, o: { side: -1 | 1; xa: number; xb: number; cz?: number; front?: number; d?: number; ranks?: Rank[] },
  rand: () => number): void {
  const { side, xa, xb, cz = 0, front = WEST_FRONT, d = 8, ranks = ['guild', 'noble', 'guild'] } = o;
  let x = xa;
  let i = 0;
  while (x < xb - 5) {
    const w = 7 + rand() * 3;
    if (x + w > xb) break;
    const cx = x + w / 2;
    const rank: Rank = ranks[i % ranks.length] ?? 'guild';
    townHouse(b, {
      x: cx, z: cz + side * (front + d / 2), y: 0, yaw: side < 0 ? 0 : Math.PI, w, d,
      floors: rank === 'common' && rand() < 0.4 ? 1 : 2, rank, shop: rank !== 'noble' && rand() < 0.5, balcony: rand() < 0.7,
      sign: rand() < 0.5 ? 2 + Math.floor(rand() * 3) : 0, awning: rand() < 0.4, lantern: true, footing: 0.6,
      wares: rank !== 'noble' && rand() < 0.25,
    }, rand);
    b.at(0, 0, 0);
    if (i % 2 === 0) clutter(b, cx + (rand() < 0.5 ? -1 : 1) * (w / 2 - 1.2), cz + side * (front - 0.6), 0, side < 0 ? 0 : Math.PI, rand);
    x += w + 0.3;
    i++;
  }
}

/** A lane running east at z `cz` from xa to xb: paving, house rows either side, a lamp and lanterns across. */
function lane(b: WorldBuilder, cz: number, xa: number, xb: number, ranks: Rank[], rand: () => number, sides: Array<-1 | 1> = [-1, 1]): void {
  const first = sides[0] ?? -1;
  paveStreet(b, { x0: xa - 2, z0: cz, x1: xb + 2, z1: cz, y: 0.012, strips: LANE, crossEvery: 8, wet: 0.5 }, rand);
  for (const side of sides) rowX(b, { side, xa, xb, cz, front: 4, d: 7, ranks }, rand);
  for (let x = xa + 6; x < xb - 3; x += 14) {
    lampPost(b, x, cz + first * 3.4, 0, first < 0 ? 0 : Math.PI);
    if (sides.length === 2) lanternString(b, [x + 4, 5.2, cz - 4], [x + 5, 5.0, cz + 4], 4);
  }
}

/**
 * A walled residence of the Lord's court: a compound wall with a roofed gate, a hall inside facing the gate, and
 * trees in the court. `gateSide` +1 puts the gate in the compound's +z wall, -1 in its -z wall.
 */
function residence(b: WorldBuilder, x0: number, z0: number, x1: number, z1: number, gateSide: 1 | -1, rand: () => number): void {
  const gx = (x0 + x1) / 2, gz = gateSide > 0 ? z1 : z0, back = gateSide > 0 ? z0 : z1, gap = 3.4;
  compoundWall(b, x0, z0, x0, z1, 0, 3.2, 'noble');
  compoundWall(b, x1, z0, x1, z1, 0, 3.2, 'noble');
  compoundWall(b, x0, back, x1, back, 0, 3.2, 'noble');
  compoundWall(b, x0, gz, gx - gap / 2 - 0.3, gz, 0, 3.2, 'noble');
  compoundWall(b, gx + gap / 2 + 0.3, gz, x1, gz, 0, 3.2, 'noble');
  roofedGate(b, gx, gz, 0, gateSide > 0 ? 0 : Math.PI, gap, 'noble', rand);
  const w = Math.min(16, x1 - x0 - 8), d = Math.min(10, z1 - z0 - 14);
  hall(b, gx, (z0 + z1) / 2 - gateSide * 3, 0, gateSide > 0 ? 0 : Math.PI, w, d, 0.7, rand);
  const tz = gz - gateSide * 3.6;
  treePit(b, x0 + 3.6, tz, 'maple', rand);
  treePit(b, x1 - 3.6, tz, 'ginkgo', rand);
  brazier(b, gx - 3.2, gz - gateSide * 1.6, 0);
}

function arena(b: WorldBuilder, rand: () => number): void {
  const a = chromaraAnchor('arena');
  const cx = a.door!.x + 12, cz = a.z, r = 11, n = 22;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    // The west mouth faces the door anchor.
    if (Math.abs(Math.atan2(Math.sin(t - Math.PI), Math.cos(t - Math.PI))) < 0.32) continue;
    const x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
    b.at(x, z, -t + Math.PI / 2);
    // Local -z faces outward: a pier on a basalt foot, an arched bay, the upper gallery and its cornice.
    b.box('basalt_rock_face', 0, 0.4, 0, 3.6, 0.8, 2.3);
    b.box('ashlar_stone_blocks', 0, 3.5, 0, 3.4, 7, 2);
    b.box('charred_timber_beams', 0, 2.0, -1.0, 1.5, 3.2, 0.05);
    b.box('pale_stone', 0, 3.75, -1.04, 1.9, 0.35, 0.05);
    b.box('pale_stone', 0, 7.1, 0, 3.5, 0.25, 2.2);
    b.box('lime_plaster', 0, 8.6, 0.25, 3.4, 2.8, 1.5);
    b.box('window', 0, 8.6, -0.51, 0.9, 1.2, 0.04);
    b.box('red_lacquer', 0, 10.05, 0.25, 3.5, 0.2, 1.6);
    b.box('gold_trim', 0, 10.2, 0.25, 3.5, 0.06, 1.62);
    if (i % 3 === 0) b.box('red_lacquer', 0, 5.2, -1.05, 1.2, 2.6, 0.05);
    b.solid(0, 3.5, 0, 3.4, 7, 2);
    b.at(0, 0, 0);
  }
  // Banners on tall poles round the rim.
  for (let i = 1; i < n; i += 4) {
    const t = (i / n) * Math.PI * 2;
    const x = cx + Math.cos(t) * (r + 0.4), z = cz + Math.sin(t) * (r + 0.4);
    b.cylinder('charred_timber_beams', x, 11.8, z, 0.08, 0.08, 3.6, 6);
    b.box('red_lacquer', x, 12.4, z, 0.04, 1.6, 0.9, { x: 0, y: -t, z: 0 });
  }
  // The mouth: a gatehouse on two pylons with a red roof, the grate down until the Lord calls the games.
  const mx = a.door!.x + 1;
  b.at(mx, cz, 0);
  for (const s of [-1, 1]) {
    b.box('basalt_rock_face', 0, 0.5, s * 3.9, 3.2, 1.0, 2.4);
    b.box('ashlar_stone_blocks', 0, 4.5, s * 3.9, 2.8, 9, 2.2);
    b.box('gold_trim', 0, 9.05, s * 3.9, 3.0, 0.1, 2.4);
    b.solid(0, 4.5, s * 3.9, 3.2, 9, 2.4);
  }
  b.box('ashlar_stone_blocks', 0, 8.2, 0, 2.8, 1.8, 10);
  b.box('red_lacquer', -1.45, 8.2, 0, 0.06, 1.0, 5.4);
  b.box('gold_trim', -1.49, 8.2, 0, 0.03, 0.06, 4.6);
  roof(b, { w: 4.2, d: 11.6, base: 9.1, pitch: 0.6, overhang: 1.1, curve: 0.24, cornerLift: 0.36, gableRatio: 0.5,
    tile: 'roof_tile_red', trim: true }, rand);
  b.at(0, 0, 0);
  for (let i = -3; i <= 3; i++) b.box('blackened_rusted_iron', mx, 2.4, cz + i * 0.75, 0.16, 4.8, 0.16);
  for (const y of [1.2, 3.0, 4.7]) b.box('blackened_rusted_iron', mx, y, cz, 0.2, 0.2, 5);
  b.solid(mx, 3, cz, 0.6, 6, 6);
  paperLantern(b, mx - 1.6, 6.6, cz - 2.2, 0.28);
  paperLantern(b, mx - 1.6, 6.6, cz + 2.2, 0.28);
  brazier(b, mx - 2.5, cz - 5.5, 0);
  brazier(b, mx - 2.5, cz + 5.5, 0);
  // The Arena registrar's desk before the grate, where invitations are shown and the book is kept.
  const desk = chromaraAnchor('arena_desk');
  registrarDesk(b, desk.x, desk.z, desk.y, desk.yaw);
}

function allborn(b: WorldBuilder): void {
  const a = chromaraAnchor('allborn_statue');
  b.podium(a.x, a.z, 8, 8, 1.4);
  b.box('basalt_rock_face', a.x, 0.2, a.z, 8.6, 0.4, 8.6);
  // A plinth of pale stone, and on it the Allborn standing shrouded: a hooded figure under one great indigo cloth,
  // its folds falling to the hem, bound twice in iron chain. Sealed by the Lord; nobody has seen the face.
  b.box('pale_stone', a.x, 1.4 + 0.55, a.z, 3.8, 1.1, 3.0);
  b.box('ashlar_stone_blocks', a.x, 1.4 + 1.18, a.z, 4.1, 0.16, 3.3);
  const foot = 2.56;
  // The figure's outline from the hem up (radius, height above the plinth): robe, knees, waist, shoulders, neck, hood.
  const outline: [number, number][] = [[0, 0], [1.42, 0], [1.38, 0.35], [1.12, 1.8], [1.0, 3.1], [1.04, 3.9], [1.3, 4.9],
    [1.34, 5.25], [1.1, 5.55], [0.52, 5.75], [0.6, 6.05], [0.66, 6.45], [0.56, 6.85], [0.3, 7.12], [0, 7.2]];
  const shroud = new LatheGeometry(outline.map(([r, y]) => new Vector2(r, y)), 40);
  // Folds: the cloth ripples round the body, deepest at the hem where it pools, flat over the shoulders and hood.
  const pos = shroud.attributes.position!;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    const r = Math.hypot(x, z);
    if (r < 1e-3) continue;
    const ang = Math.atan2(z, x);
    const fall = Math.max(0, 1 - y / 5.0);
    const k = 1 + (0.035 + 0.075 * fall) * Math.sin(ang * 9 + y * 0.35) + 0.03 * fall * Math.sin(ang * 23);
    pos.setXYZ(i, x * k, y, z * k * 0.68);
  }
  shroud.computeVertexNormals();
  b.add('indigo_cloth', shroud, new Matrix4().makeTranslation(a.x, foot, a.z));
  // Chains: one round the knees, one crossing the breast over the arms.
  const chain = (y: number, r: number, tilt: number): void => {
    const ring = new TorusGeometry(r, 0.07, 6, 40);
    ring.rotateX(Math.PI / 2); ring.rotateZ(tilt); ring.scale(1, 1, 0.7);
    b.add('blackened_rusted_iron', ring, new Matrix4().makeTranslation(a.x, foot + y, a.z));
  };
  chain(1.9, 1.17, 0.08); chain(4.35, 1.2, -0.22); chain(4.15, 1.2, 0.24);
  // The chains run down to rings in the plinth.
  for (const s of [-1, 1]) {
    b.box('blackened_rusted_iron', a.x + s * 1.55, foot - 0.5 + 1.0, a.z, 0.06, 2.1, 0.06, { x: 0, y: 0, z: s * 0.12 });
    b.cylinder('blackened_rusted_iron', a.x + s * 1.65, foot - 0.45, a.z + 0.9, 0.16, 0.16, 0.06, 10);
  }
  b.solid(a.x, 1.4 + 0.55, a.z, 3.8, 1.1, 3.0);
  b.solid(a.x, foot + 3.6, a.z, 2.4, 7.2, 1.8);
  // An iron fence with no gate, on a stone kerb, its posts tipped with gold.
  for (const [dx, dz, sx, sz] of [[0, -6.5, 13, 0.2], [0, 6.5, 13, 0.2], [-6.5, 0, 0.2, 13], [6.5, 0, 0.2, 13]] as const) {
    b.box('pale_stone', a.x + dx, 0.12, a.z + dz, sx + 0.4, 0.24, sz + 0.4);
    b.box('blackened_rusted_iron', a.x + dx, 1.15, a.z + dz, sx, 0.1, sz);
    b.box('blackened_rusted_iron', a.x + dx, 0.45, a.z + dz, sx, 0.08, sz);
    b.solid(a.x + dx, 0.7, a.z + dz, sx + 0.2, 1.4, sz + 0.2);
  }
  for (let t = -6.5; t <= 6.5; t += 1) {
    for (const [px, pz] of [[t, -6.5], [t, 6.5], [-6.5, t], [6.5, t]] as const) {
      b.box('blackened_rusted_iron', a.x + px, 0.7, a.z + pz, 0.08, 1.4, 0.08);
      b.cylinder('gold_trim', a.x + px, 1.45, a.z + pz, 0.0, 0.06, 0.16, 4);
    }
  }
  brazier(b, a.x - 9, a.z - 8, 0);
  brazier(b, a.x - 9, a.z + 8, 0);
}

function bossGate(b: WorldBuilder, rand: () => number): void {
  const { z1 } = CHROMARA_BOUNDS;
  const z = z1 + WALL_T / 2;
  for (const s of [-1, 1]) {
    b.at(s * 8.5, z, 0);
    b.box('basalt_rock_face', 0, 0.8, 0, 5.8, 1.6, 5.8);
    b.box('ashlar_stone_blocks', 0, 7, 0, 5, 14, 5);
    b.box('lime_plaster', 0, 15.2, 0, 4.4, 2.4, 4.4);
    b.box('red_lacquer', 0, 14.05, 0, 5.2, 0.3, 5.2);
    b.box('window', 0, 15.3, -2.21, 0.8, 1.0, 0.04);
    roof(b, { w: 4.8, d: 4.8, base: 16.4, pitch: 0.62, overhang: 1.0, curve: 0.22, cornerLift: 0.34, gableRatio: 0.5,
      tiers: 2, tile: 'roof_tile_charcoal', trim: false }, rand);
    b.solid(0, 7, 0, 5, 14, 5);
    b.at(0, 0, 0);
  }
  b.box('ashlar_stone_blocks', 0, 11.5, z, 12, 5, 4);
  b.box('red_lacquer', 0, 11, z - 2.05, 8, 1.6, 0.1);
  b.box('gold_trim', 0, 11, z - 2.11, 7.2, 0.1, 0.03);
  // The portcullis hangs in the arch (see `portcullis`, raised in play while the Unnamed is up); its groove:
  for (const s of [-1, 1]) b.box('blackened_rusted_iron', s * 3.35, 4.6, z, 0.3, 9.2, 0.4);
  // Beyond the arch the road runs on a few paces to the head of the stair down to the Hollow. The Sentries'
  // chain closes it there; the road itself takes a fighter on down.
  const out = z + WALL_T / 2;
  b.box('packed_dirt_road', 0, 0.02, out + 6, 7, 0.04, 12);
  b.box('basalt_cobblestone', 0, 0.015, out + 6, 9, 0.03, 12);
  b.solid(0, -0.5, out + 7, 14, 1, 16);
  for (const s of [-1, 1]) {
    b.box('ashlar_stone_blocks', s * 4.8, 0.5, out + 6, 0.6, 1, 12);
    b.box('pale_stone', s * 4.8, 1.04, out + 6, 0.72, 0.08, 12.1);
    b.solid(s * 4.8, 1, out + 6, 0.6, 2, 12);
  }
  // The stair falling away into the haze, and the drop on either side of it.
  for (let i = 0; i < 12; i++) b.box('ashlar_stone_blocks', 0, -0.36 - i * 0.72, out + 12.45 + i * 0.9, 6.4, 0.72, 0.95);
  // The chain: two iron posts and a sagging chain between them, across the head of the stair.
  for (const s of [-1, 1]) {
    b.box('blackened_rusted_iron', s * 3.1, 0.6, out + 10.5, 0.26, 1.2, 0.26);
    b.box('blackened_rusted_iron', s * 3.1, 1.25, out + 10.5, 0.38, 0.1, 0.38);
  }
  for (let i = 0; i < 12; i++) {
    const t = (i + 0.5) / 12, x = -3 + t * 6, y = 1.05 - Math.sin(t * Math.PI) * 0.35;
    b.box('blackened_rusted_iron', x, y, out + 10.5, 0.5, i % 2 ? 0.07 : 0.16, i % 2 ? 0.16 : 0.07);
  }
  b.solid(0, 1, out + 10.6, 7, 2, 0.4);
  brazier(b, -5, z1 - 6, 0);
  brazier(b, 5, z1 - 6, 0);
}

/** Where Chromara's road-gate portcullis hangs: its centre when down, and its size. */
export const PORTCULLIS = { x: 0, z: CHROMARA_BOUNDS.z1 + WALL_T / 2, w: 12, h: 9, lift: 8.6 } as const;

function streets(b: WorldBuilder, rand: () => number): void {
  // The west avenue, arch to plaza: guild and noble houses.
  rowX(b, { side: -1, xa: -66, xb: -27 }, rand);
  rowX(b, { side: 1, xa: -66, xb: -27 }, rand);
  // The east avenue beyond the market, to the east wall.
  rowX(b, { side: -1, xa: 81, xb: 107 }, rand);
  rowX(b, { side: 1, xa: 81, xb: 107 }, rand);
  // Lanes off the statue square, east and west, and behind the Arena: merchants and craftsmen.
  lane(b, 40, 23, 72, ['merchant', 'common', 'merchant'], rand);
  lane(b, 40, -58, -23, ['merchant', 'guild', 'common'], rand);
  lane(b, -51, 44, 107, ['guild', 'merchant'], rand, [-1]);
  // The south avenue: rows broken by the statue square.
  avenueRow(b, -1, 27, 37, 'guild', rand);
  avenueRow(b, 1, 27, 37, 'guild', rand);
  avenueRow(b, -1, 59, 106, 'noble', rand);
  avenueRow(b, 1, 59, 106, 'guild', rand);
  // Walled residences of the Lord's court behind the avenues.
  residence(b, -104, -64, -72, -30, 1, rand);
  residence(b, -64, -64, -32, -24, 1, rand);
  residence(b, -104, 24, -60, 64, -1, rand);
  residence(b, -54, 70, -24, 110, -1, rand);
  residence(b, 26, 64, 66, 104, -1, rand);
  residence(b, 72, 30, 106, 70, -1, rand);
  // Lamp posts with their arms over the avenues; lanterns strung across from eave to eave.
  for (let x = -64; x <= -30; x += 12) { lampPost(b, x, -6.2, 0, 0); lampPost(b, x + 6, 6.2, 0, Math.PI); }
  for (const x of [-58, -46, -34]) lanternString(b, [x, 5.6, -WEST_FRONT], [x + 2, 5.4, WEST_FRONT], 5);
  for (let x = 84; x <= 104; x += 10) { lampPost(b, x, -6.2, 0, 0); lampPost(b, x + 5, 6.2, 0, Math.PI); }
  for (const x of [88, 100]) lanternString(b, [x, 5.6, -WEST_FRONT], [x + 2, 5.4, WEST_FRONT], 5);
  for (let z = 30; z <= 102; z += 14) { if (z > 38 && z < 58) continue; lampPost(b, -11, z, 0, EAST); lampPost(b, 11, z + 7, 0, WEST); }
  for (const z of [66, 82, 98]) lanternString(b, [-SOUTH_FRONT, 6.2, z], [SOUTH_FRONT, 6.0, z + 2], 7);
  for (const z of [64, 78, 92]) { treePit(b, -9.5, z, 'ginkgo', rand); treePit(b, 9.5, z + 7, 'maple', rand); }
}

/**
 * The Lord's Sentries at their posts (the manifest's sentry posts), facing as the manifest has them. A post that
 * would stand inside a solid (the arch's pylon) is moved a step to its open side.
 */
function sentries(b: WorldBuilder): void {
  b.at(0, 0, 0);
  for (const a of CHROMARA_ANCHORS.filter(k => k.kind === 'sentry_post')) {
    const x = a.id === 'sentry_arch' ? a.x + 2.8 : a.x;
    b.post('sentry', x, a.z, a.yaw ?? 0, a.y ?? 0, 'always');
  }
}

/** Builds the whole city into `b`. */
export function buildChromara(b: WorldBuilder): void {
  const rand = seeded(17);
  b.at(0, 0, 0);
  ground(b, rand);
  walls(b, rand);
  coachYard(b, rand);
  westArch(b, rand);
  edictStone(b);
  plaza(b, rand);
  treasury(b, rand);
  bank(b, rand);
  const board = chromaraAnchor('notice_board');
  noticeBoard(b, board.x, board.z, 0, 0, rand);
  market(b, rand);
  arena(b, rand);
  allborn(b);
  allbornStones(b, 'chromara');
  bossGate(b, rand);
  streets(b, rand);
  sentries(b);
  b.at(0, 0, 0);
}
