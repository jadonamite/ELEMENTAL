import { seeded, type WorldBuilder } from './builder.js';
import { CHROMARA_BOUNDS, chromaraAnchor } from '../../../shared/src/world/chromara/chromara.js';
import { COACH_STOPS } from '../../../shared/src/net/coach.js';
import { coachCarriage } from './coach-carriage.js';
import { registrarDesk } from './style-kit.js';

/**
 * Chromara, the Lord's capital, in the city's own metres (shared/src/world/chromara/chromara.json places every
 * anchor). The coach sets down in the yard inside the west wall; the avenue runs east through the West Arch to the
 * Edict plaza and on to the high market. The treasury and the bank face the plaza from the north, the Arena stands
 * in the north-east, and the south avenue runs past the sealed statue of the Allborn to the shut road gate.
 */

const WALL_H = 9;
const WALL_T = 3;

/** Lamp posts along the avenues: an iron post with a lit lantern. */
function lamp(b: WorldBuilder, x: number, z: number): void {
  b.box('blackened_rusted_iron', x, 1.8, z, 0.18, 3.6, 0.18);
  b.box('window', x, 3.75, z, 0.45, 0.5, 0.45);
  b.box('gold_trim', x, 4.08, z, 0.6, 0.12, 0.6);
  b.solid(x, 1.8, z, 0.3, 3.6, 0.3);
  b.light(x, 3.8, z, 0xffc27a, 1.1, 11, 0.12);
}

/** An iron brazier with its fire and light. */
function brazier(b: WorldBuilder, x: number, z: number): void {
  b.cylinder('blackened_rusted_iron', x, 0.55, z, 0.62, 0.38, 1.1, 10);
  b.solid(x, 0.55, z, 1.1, 1.1, 1.1);
  b.fire(x, 1.25, z, 0.9);
  b.light(x, 1.9, z, 0xff9a40, 2.2, 15);
}

function ground(b: WorldBuilder): void {
  const { x0, x1, z0, z1 } = CHROMARA_BOUNDS;
  const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0 + 2 * WALL_T, d = z1 - z0 + 2 * WALL_T;
  b.box('worn_flagstones', cx, -0.05, cz, w, 0.1, d);
  b.solid(cx, -0.5, cz, w + 20, 1, d + 20);
  // The avenues: west to east through the plaza, and south from the plaza to the road gate.
  b.box('pale_stone', 0, 0.015, 0, x1 - x0, 0.03, 10);
  b.box('pale_stone', 0, 0.016, (26 + z1) / 2, 10, 0.03, z1 - 26);
  // The Edict plaza.
  b.cylinder('pale_stone', 0, 0.02, 0, 26, 26, 0.04, 48);
  b.cylinder('basalt_cobblestone', 0, 0.03, 0, 9, 9, 0.04, 32);
}

function walls(b: WorldBuilder): void {
  const { x0, x1, z0, z1 } = CHROMARA_BOUNDS;
  const run = (x: number, z: number, sx: number, sz: number): void => {
    b.box('ashlar_stone_blocks', x, WALL_H / 2, z, sx, WALL_H, sz);
    b.solid(x, WALL_H / 2, z, sx, WALL_H, sz);
    // Merlons along the top.
    const long = sx > sz;
    const len = long ? sx : sz;
    for (let s = -len / 2 + 1.5; s < len / 2; s += 3.5) {
      b.box('ashlar_stone_blocks', long ? x + s : x, WALL_H + 0.6, long ? z : z + s, long ? 1.6 : sx, 1.2, long ? sz : 1.6);
    }
  };
  const span = x1 - x0 + 2 * WALL_T;
  // North, whole.
  run((x0 + x1) / 2, z0 - WALL_T / 2, span, WALL_T);
  // East, whole.
  run(x1 + WALL_T / 2, (z0 + z1) / 2, WALL_T, z1 - z0);
  // West, broken by the coach road at z = 0, which the coach gate closes behind it.
  const gap = 6;
  run(x0 - WALL_T / 2, (z0 - gap) / 2, WALL_T, -z0 - gap);
  run(x0 - WALL_T / 2, (z1 + gap) / 2, WALL_T, z1 - gap);
  b.at(x0 - WALL_T / 2, 0, 0);
  for (let i = -2; i <= 2; i++) b.box('charred_timber_beams', 0, 2.6, i * 1.15, 0.35, 5.2, 1.0);
  b.box('blackened_rusted_iron', 0, 1.2, 0, 0.45, 0.25, 6);
  b.box('blackened_rusted_iron', 0, 4.0, 0, 0.45, 0.25, 6);
  b.solid(0, WALL_H / 2, 0, WALL_T, WALL_H, gap * 2);
  b.at(0, 0, 0);
  // South, broken by the road gate to the boss grounds (built in `bossGate`).
  run((x0 - WALL_T + -6) / 2, z1 + WALL_T / 2, -6 - (x0 - WALL_T), WALL_T);
  run((x1 + WALL_T + 6) / 2, z1 + WALL_T / 2, x1 + WALL_T - 6, WALL_T);
}

function coachYard(b: WorldBuilder): void {
  const stop = COACH_STOPS.chromara;
  b.box('river_cobbles', stop.x - 2, 0.035, stop.z, 30, 0.07, 24);
  // The coach, standing along the road with its door to the yard.
  coachCarriage(b, stop.x - 4, stop.z - 4.6);
  // Hitching rail and the fare board.
  b.box('blackened_rusted_iron', stop.x + 3, 0.55, stop.z - 8.5, 0.15, 1.1, 0.15);
  b.box('blackened_rusted_iron', stop.x + 3, 1.0, stop.z - 8.5, 4, 0.1, 0.1);
  b.box('charred_timber_beams', stop.x - 8, 1.2, stop.z + 5, 0.2, 2.4, 0.2);
  b.box('paper', stop.x - 8, 2.2, stop.z + 4.88, 1.6, 0.9, 0.04);
  b.solid(stop.x - 8, 1.2, stop.z + 5, 0.4, 2.4, 0.4);
  brazier(b, stop.x + 6, stop.z + 8);
}

function westArch(b: WorldBuilder): void {
  const a = chromaraAnchor('west_arch');
  for (const s of [-1, 1]) {
    b.box('pale_stone', a.x, 5, a.z + s * 7, 3, 10, 3);
    b.solid(a.x, 5, a.z + s * 7, 3, 10, 3);
    b.box('gold_trim', a.x, 10.1, a.z + s * 7, 3.3, 0.2, 3.3);
  }
  b.box('pale_stone', a.x, 11, a.z, 3.4, 2, 17);
  b.box('red_lacquer', a.x - 1.75, 11, a.z, 0.1, 1.2, 9);
  b.box('red_lacquer', a.x + 1.75, 11, a.z, 0.1, 1.2, 9);
}

function edictStone(b: WorldBuilder): void {
  const a = chromaraAnchor('edict_stone');
  b.podium(a.x, a.z, 4.2, 4.2, 0.8);
  b.box('pale_stone', a.x, 0.8 + 4.5, a.z, 1.6, 9, 1.6);
  b.box('gold_trim', a.x, 9.95, a.z, 1.9, 0.3, 1.9);
  b.cylinder('gold_trim', a.x, 10.5, a.z, 0.05, 0.75, 0.9, 4);
  // The Edict itself, set in the stone's faces.
  b.box('red_lacquer', a.x, 4.2, a.z + 0.82, 1.1, 2.6, 0.04);
  b.box('red_lacquer', a.x, 4.2, a.z - 0.82, 1.1, 2.6, 0.04);
  b.box('paper', a.x, 4.2, a.z + 0.85, 0.85, 2.2, 0.02);
  b.solid(a.x, 5.3, a.z, 1.6, 9, 1.6);
  for (let i = 0; i < 4; i++) {
    const t = Math.PI / 4 + (i * Math.PI) / 2;
    brazier(b, a.x + Math.cos(t) * 14, a.z + Math.sin(t) * 14);
  }
}

/** A grand front: plinth, columns either side of the door, lit windows, a lacquered roof with gold trim. */
function hall(b: WorldBuilder, cx: number, frontZ: number, w: number, d: number, h: number, columns: number): void {
  const cz = frontZ - d / 2;
  b.box('pale_stone', cx, h / 2, cz, w, h, d);
  b.solid(cx, h / 2, cz, w, h, d);
  b.box('red_lacquer', cx, h + 0.6, cz, w + 2, 1.2, d + 2);
  b.box('gold_trim', cx, h + 0.05, cz, w + 2.1, 0.2, d + 2.1);
  b.box('roof_tile_red', cx, h + 1.8, cz, w - 2, 1.2, d - 2);
  // The door, then columns from the door outward on the front.
  b.box('red_lacquer', cx, 2.6, frontZ + 0.1, 3.6, 5.2, 0.3);
  b.box('gold_trim', cx, 5.4, frontZ + 0.15, 4.2, 0.3, 0.3);
  const step = (w / 2 - 3) / columns;
  for (let i = 1; i <= columns; i++) {
    for (const s of [-1, 1]) {
      const x = cx + s * (2.2 + i * step);
      b.at(x, frontZ + 1.4, 0);
      b.column(0, 0, h - 1, 0.45, { mat: 'pale_stone', baseMat: 'ashlar_stone_blocks', solid: true });
      b.at(0, 0, 0);
      b.window(x - s * step / 2, h * 0.62, frontZ + 0.01, 1.0, 1.6, 1);
    }
  }
  b.box('pale_stone', cx, h - 0.4, frontZ + 1.4, w, 0.8, 1.6);
}

function treasury(b: WorldBuilder): void {
  const a = chromaraAnchor('treasury');
  const front = a.door!.z - 1.5;
  hall(b, a.x, front, 32, 18, 14, 3);
  // The Lord's mark over the door.
  b.cylinder('gold_trim', a.x, 11.5, front + 0.3, 1.4, 1.4, 0.2, 20);
}

function bank(b: WorldBuilder): void {
  const a = chromaraAnchor('counting_house');
  const front = a.door!.z - 1.5;
  hall(b, a.x, front, 15, 10, 8, 1);
  b.box('paper', a.x, 6.6, front + 0.2, 3.0, 0.7, 0.04);
}

function noticeBoard(b: WorldBuilder): void {
  const a = chromaraAnchor('notice_board');
  for (const s of [-1, 1]) b.box('charred_timber_beams', a.x + s * 1.3, 1.25, a.z, 0.18, 2.5, 0.18);
  b.box('charred_timber_beams', a.x, 1.7, a.z, 2.8, 1.5, 0.12);
  b.box('paper', a.x - 0.6, 1.8, a.z + 0.07, 0.7, 0.9, 0.02);
  b.box('paper', a.x + 0.5, 1.6, a.z + 0.07, 0.8, 0.6, 0.02);
  b.box('roof_tile_charcoal', a.x, 2.6, a.z, 3.2, 0.15, 0.6);
  b.solid(a.x, 1.25, a.z, 2.8, 2.5, 0.4);
}

/** A market stall facing the avenue: counter on the street side, awning, crates behind. `dir` +1 faces -z. */
function stall(b: WorldBuilder, x: number, counterZ: number, dir: 1 | -1, cloth: 'indigo_cloth' | 'red_lacquer'): void {
  const back = counterZ + dir * 2.6;
  b.box('raw_timber', x, 0.55, counterZ, 4, 1.1, 0.8);
  b.solid(x, 0.55, counterZ, 4, 1.1, 0.8);
  b.box('raw_timber', x, 1.2, back, 4.4, 2.4, 0.4);
  b.solid(x, 1.2, back, 4.4, 2.4, 0.4);
  for (const s of [-1, 1]) {
    b.box('charred_timber_beams', x + s * 2.1, 1.5, counterZ, 0.14, 3, 0.14);
    b.box('charred_timber_beams', x + s * 2.1, 1.7, back, 0.14, 3.4, 0.14);
  }
  b.box(cloth, x, 3.2, (counterZ + back) / 2, 4.6, 0.08, 3.4, { x: dir * 0.18 });
  b.box('raw_timber', x - 1, 1.2, counterZ + dir * 0.05, 0.5, 0.2, 0.4);
  b.box('terracotta', x + 0.8, 1.25, counterZ, 0.5, 0.3, 0.4);
  b.browseAt(x, counterZ - dir * 1.4, dir > 0 ? 0 : Math.PI);
}

function market(b: WorldBuilder): void {
  const s = chromaraAnchor('stall_chromara');
  // The Lord's own stall: the one that trades. The player stands at the anchor; the counter is just behind it.
  stall(b, s.x, s.z + 1.6, 1, 'red_lacquer');
  b.box('gold_trim', s.x, 3.35, s.z + 1.6, 4.6, 0.12, 0.12);
  b.post('keeper', s.keeper!.x, s.keeper!.z, s.keeper!.facing);
  for (const x of [58, 70]) stall(b, x, s.z + 1.6, 1, 'indigo_cloth');
  for (const x of [40, 52, 66]) stall(b, x, -(s.z + 1.6), -1, x === 52 ? 'red_lacquer' : 'indigo_cloth');
  lamp(b, 76, 7); lamp(b, 76, -7);
}

function arena(b: WorldBuilder): void {
  const a = chromaraAnchor('arena');
  const cx = a.door!.x + 12, cz = a.z, r = 11, n = 22;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * Math.PI * 2;
    // The west mouth faces the door anchor.
    if (Math.abs(Math.atan2(Math.sin(t - Math.PI), Math.cos(t - Math.PI))) < 0.32) continue;
    const x = cx + Math.cos(t) * r, z = cz + Math.sin(t) * r;
    b.at(x, z, -t + Math.PI / 2);
    b.box('ashlar_stone_blocks', 0, 3.5, 0, 3.4, 7, 2);
    b.solid(0, 3.5, 0, 3.4, 7, 2);
    if (i % 3 === 0) b.box('red_lacquer', 0, 5.2, -1.05, 1.2, 2.6, 0.05);
  }
  b.at(0, 0, 0);
  // Shut until the Lord calls the games: an iron grate across the mouth.
  for (let i = -3; i <= 3; i++) b.box('blackened_rusted_iron', a.door!.x + 1, 2.4, cz + i * 0.75, 0.16, 4.8, 0.16);
  b.box('blackened_rusted_iron', a.door!.x + 1, 4.7, cz, 0.2, 0.2, 5);
  b.solid(a.door!.x + 1, 3, cz, 0.6, 6, 6);
  // The Arena registrar's desk before the grate, where invitations are shown and the book is kept.
  const desk = chromaraAnchor('arena_desk');
  registrarDesk(b, desk.x, desk.z, desk.y, desk.yaw);
}

function allborn(b: WorldBuilder): void {
  const a = chromaraAnchor('allborn_statue');
  b.podium(a.x, a.z, 8, 8, 1.4);
  b.cylinder('pale_stone', a.x, 1.4 + 2.6, a.z, 0.9, 1.5, 5.2, 16);
  b.box('pale_stone', a.x, 6.8, a.z, 3.2, 0.9, 1.2);
  b.cylinder('pale_stone', a.x, 7.8, a.z, 0.5, 0.55, 1.1, 12);
  // Sealed: shrouded and chained.
  b.box('indigo_cloth', a.x, 6.0, a.z, 3.4, 3.2, 1.6);
  for (const s of [-1, 1]) b.box('blackened_rusted_iron', a.x, 4.2, a.z, 0.12, 6.4, 2.0, { z: s * 0.6 });
  b.box('blackened_rusted_iron', a.x, 3.3, a.z, 3.2, 0.12, 3.2);
  // An iron fence with no gate.
  for (const [dx, dz, sx, sz] of [[0, -6.5, 13, 0.2], [0, 6.5, 13, 0.2], [-6.5, 0, 0.2, 13], [6.5, 0, 0.2, 13]] as const) {
    b.box('blackened_rusted_iron', a.x + dx, 1.15, a.z + dz, sx, 0.1, sz);
    b.solid(a.x + dx, 0.7, a.z + dz, sx + 0.2, 1.4, sz + 0.2);
  }
  for (let t = -6.5; t <= 6.5; t += 1) {
    for (const [px, pz] of [[t, -6.5], [t, 6.5], [-6.5, t], [6.5, t]] as const) {
      b.box('blackened_rusted_iron', a.x + px, 0.7, a.z + pz, 0.08, 1.4, 0.08);
    }
  }
}

function bossGate(b: WorldBuilder): void {
  const { z1 } = CHROMARA_BOUNDS;
  const z = z1 + WALL_T / 2;
  for (const s of [-1, 1]) {
    b.box('ashlar_stone_blocks', s * 8.5, 7, z, 5, 14, 5);
    b.solid(s * 8.5, 7, z, 5, 14, 5);
    b.box('roof_tile_charcoal', s * 8.5, 14.8, z, 6, 1.6, 6);
  }
  b.box('ashlar_stone_blocks', 0, 11.5, z, 12, 5, 4);
  b.box('red_lacquer', 0, 11, z - 2.05, 8, 1.6, 0.1);
  // The portcullis is down: the boss grounds are closed for now.
  for (let i = -4; i <= 4; i++) b.box('blackened_rusted_iron', i * 0.75, 4.5, z, 0.18, 9, 0.18);
  for (const y of [2, 5, 8]) b.box('blackened_rusted_iron', 0, y, z, 6.4, 0.18, 0.18);
  b.solid(0, 6, z, 12, 12, 3);
  brazier(b, -5, z1 - 6);
  brazier(b, 5, z1 - 6);
}

function streets(b: WorldBuilder): void {
  const rand = seeded(17);
  for (const x of [-64, -52, -40]) {
    b.house({ x, z: -14, yaw: 0, w: 10, d: 8, floors: 2, stone: true }, rand);
    b.house({ x, z: 14, yaw: Math.PI, w: 10, d: 8, floors: 2, stone: true }, rand);
  }
  for (const z of [70, 86, 100]) {
    b.house({ x: -15, z, yaw: Math.PI / 2, w: 10, d: 8, floors: 2, stone: true }, rand);
    b.house({ x: 15, z, yaw: -Math.PI / 2, w: 10, d: 8, floors: 2, stone: true }, rand);
  }
  b.at(0, 0, 0);
  for (let x = -60; x <= 30; x += 15) { if (Math.abs(x) > 28) { lamp(b, x, 6.5); lamp(b, x, -6.5); } }
  for (let z = 30; z <= 104; z += 16) { lamp(b, -6.5, z); lamp(b, 6.5, z); }
}

/** Builds the whole city into `b`. */
export function buildChromara(b: WorldBuilder): void {
  b.at(0, 0, 0);
  ground(b);
  walls(b);
  coachYard(b);
  westArch(b);
  edictStone(b);
  treasury(b);
  bank(b);
  noticeBoard(b);
  market(b);
  arena(b);
  allborn(b);
  bossGate(b);
  streets(b);
  b.at(0, 0, 0);
}
