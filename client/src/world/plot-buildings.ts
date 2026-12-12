import type { WorldBuilder } from './builder.js';
import {
  PLOT_SIZE, plotSite, structurePlace, type PlotSite, type StructureKind, type StructureState,
} from '../../../shared/src/economy/land.js';
import { roof } from './roofs.js';
import { brazier, compoundWall, hall, roofedGate, stall } from './style-kit.js';

/**
 * What players raise on their plots, drawn from what the room says stands there (`land_plots`). Each piece comes
 * in three looks: sound, worn (half its condition gone: soot, missing tiles, a split beam, the fire low) and
 * ruined (nothing left working: stumps, fallen roof, rubble). Built from Sindr's pieces: the Great Forge's timber
 * hall and hearth on a smaller terrace, the town's hall for the dojo, the market stall, the town's compound wall
 * and roofed gate, ashlar and iron for the mine head.
 */

/** A building on a plot as the field sees it. */
export interface StructureView {
  id: string;
  kind: StructureKind;
  i: number; j: number; turned: boolean;
  state: StructureState;
  /** A mine's shards waiting to be taken. */
  stock: number;
}

/** A plot as the field sees it: who holds it and what stands on it. */
export interface PlotView {
  id: string;
  held: boolean;
  mark: string | null;
  guild: string | null;
  structures: StructureView[];
  listings: number;
}

/** A stable key for a plot's look: when it changes, the plot is drawn again. */
export function plotKey(p: PlotView): string {
  const parts = p.structures.map((s) => `${s.kind}:${s.i},${s.j},${s.turned ? 1 : 0}:${s.state}:${s.kind === 'mine' ? Math.min(12, s.stock) : 0}`).sort();
  return `${p.held ? (p.guild ? 'g' : 'h') : 'f'}|${p.listings > 0 ? 1 : 0}|${parts.join(';')}`;
}

/**
 * Draws a structure in its own frame: the origin at the centre of its footprint, its front (local +z) toward the
 * road. The frame is turned a quarter, so the field's x run is the piece's depth and its z run the piece's width.
 */
function onSite(b: WorldBuilder, site: PlotSite, s: StructureView, draw: (w: number, d: number) => void): void {
  const at = structurePlace(site, s);
  b.rooted(at.x, at.z, at.yaw, 0, () => draw(at.d, at.w));
}

/** Rubble of a fallen building: blocks and charred beams over a footprint, in the current frame. */
function rubble(b: WorldBuilder, w: number, d: number, rand: () => number, n = 10): void {
  for (let k = 0; k < n; k++) {
    const x = (rand() - 0.5) * (w - 1), z = (rand() - 0.5) * (d - 1);
    if (rand() < 0.5) b.box('ashlar_stone_blocks', x, 0.2, z, 0.5 + rand() * 0.5, 0.4, 0.4 + rand() * 0.4, { y: rand() * 3 });
    else b.box('charred_timber_beams', x, 0.12, z, 0.2, 0.2, 1.4 + rand() * 1.6, { y: rand() * 3, z: (rand() - 0.5) * 0.3 });
  }
  b.box('cooled_lava_crust', 0, 0.01, 0, w - 0.6, 0.02, d - 0.6);
}

/**
 * A plot's forge: the Great Forge cut down to one bay. A basalt terrace under four timber posts and a charcoal
 * tiled roof, the hearth at the back with its stack, an anvil out front, a quench trough and the coal heap.
 */
export function plotForge(b: WorldBuilder, site: PlotSite, s: StructureView, rand: () => number): void {
  onSite(b, site, s, (w, d) => forgeAt(b, s, w, d, rand));
}

function forgeAt(b: WorldBuilder, s: StructureView, w: number, d: number, rand: () => number): void {
  const hx = w / 2 - 0.5, hz = d / 2 - 0.5;
  b.box('basalt_rock_face', 0, 0.15, 0, w - 0.2, 0.3, d - 0.2);
  b.box('basalt_cobblestone', 0, 0.305, 0, w - 0.8, 0.02, d - 0.8);
  b.solid(0, 0.15, 0, w - 0.2, 0.3, d - 0.2);
  if (s.state === 'ruined') {
    // Post stumps burnt short, the roof down across the terrace, the hearth cracked and cold.
    for (const [x, z] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]] as const) {
      const h = 0.6 + rand() * 1.4;
      b.box('charred_timber_beams', x, 0.3 + h / 2, z, 0.34, h, 0.34, { z: (rand() - 0.5) * 0.2 });
    }
    b.box('roof_tile_charcoal', -0.4, 0.75, 0.4, w * 0.8, 0.12, d * 0.6, { x: 0.35, z: 0.12 });
    b.box('roof_tile_charcoal', 0.8, 0.5, -0.8, w * 0.5, 0.1, d * 0.4, { x: -0.25, y: 0.4 });
    b.box('ashlar_stone_blocks', 0, 0.75, -hz + 0.9, w * 0.55, 0.9, 1.6);
    b.box('cooled_lava_crust', 0, 1.22, -hz + 0.9, w * 0.45, 0.04, 1.1);
    b.box('ashlar_stone_blocks', 0.9, 2.0, -hz + 0.5, 1.4, 3.4, 1.3, { z: 0.08 });
    b.solid(0, 0.75, -hz + 0.9, w * 0.55, 0.9, 1.6);
    rubble(b, w, d, rand, 8);
    b.at(0, 0, 0);
    return;
  }
  const worn = s.state === 'worn';
  const postH = 3.4;
  for (const [x, z] of [[-hx, -hz], [hx, -hz], [-hx, hz], [hx, hz]] as const) {
    b.box('ashlar_stone_blocks', x, 0.5, z, 0.6, 0.4, 0.6);
    b.box('charred_timber_beams', x, 0.7 + postH / 2, z, 0.32, postH, 0.32);
    b.solid(x, 2, z, 0.6, 4, 0.6);
  }
  for (const z of [-hz, hz]) b.box('charred_timber_beams', 0, 0.7 + postH, z, w - 0.4, 0.3, 0.34);
  for (const x of [-hx, hx]) b.box('charred_timber_beams', x, 0.7 + postH, 0, 0.3, 0.3, d - 0.4);
  if (worn) {
    // A split tie beam propped on a raw post, and tiles gone over the anvil.
    b.box('raw_timber', hx - 0.6, 2.2, hz, 0.18, 3.0, 0.18, { z: 0.12 });
    b.box('charred_timber_beams', hx * 0.4, 0.7 + postH - 0.3, hz, w * 0.4, 0.22, 0.26, { z: 0.18 });
  }
  roof(b, { w: w + 0.2, d: d + 0.2, base: 0.7 + postH, pitch: 0.55, overhang: 0.9, curve: 0.16, cornerLift: 0.12, gableRatio: 0.45,
    tile: 'roof_tile_charcoal', trim: false }, rand);
  // The hearth at the back and its stack, the fire in it.
  b.box('ashlar_stone_blocks', 0, 0.85, -hz + 0.9, w * 0.55, 1.1, 1.6);
  b.box(worn ? 'cooled_lava_crust' : 'lava', 0, 1.42, -hz + 0.9, w * 0.45, 0.04, 1.1);
  b.box('ashlar_stone_blocks', 0, 3.6, -hz + 0.45, 1.4, 6.4, 1.2);
  b.box('basalt_rock_face', 0, 6.85, -hz + 0.45, 1.7, 0.2, 1.5);
  b.solid(0, 0.85, -hz + 0.9, w * 0.55, 1.1, 1.6);
  b.solid(0, 3.6, -hz + 0.45, 1.4, 6.4, 1.2);
  b.chimneys.push(b.world(0, 7, -hz + 0.45));
  b.fire(-0.4, 1.42, -hz + 0.9, worn ? 0.5 : 1.0);
  if (!worn) b.fire(0.5, 1.42, -hz + 1.0, 0.8);
  b.light(0, 2.4, -hz + 2, 0xff6a1a, worn ? 14 : 30, 12, 0.35);
  // The anvil out front on its block, the quench trough beside it, the coal heap.
  b.prop('anvil', 0.2, 0.9, 0.3, 1.0, 0.3);
  b.solid(0.2, 0.7, 0.9, 1.0, 0.8, 0.6);
  b.box('charred_timber_beams', -hx + 0.8, 0.62, 0.6, 0.7, 0.6, 1.6);
  b.box('water', -hx + 0.8, 0.9, 0.6, 0.56, 0.02, 1.44);
  b.solid(-hx + 0.8, 0.62, 0.6, 0.7, 0.6, 1.6);
  b.box('basalt_rock_face', hx - 0.8, 0.45, -0.6, 1.0, 0.3, 1.2, { y: 0.4 });
  b.box('cooled_lava_crust', hx - 0.8, 0.62, -0.6, 0.8, 0.12, 0.9, { y: 0.4 });
  if (worn) b.box('sooted_plaster', 0, 1.6, -hz + 0.08, w * 0.6, 1.6, 0.04);
  b.prop('barrel', hx - 0.5, hz - 0.6, rand(), 0.8, 0.3);
  b.ao([-w / 2, 0.31, -d / 2], [w / 2, 0.31, -d / 2], [0, 0, d], 0.35);
  b.at(0, 0, 0);
}

/**
 * A plot's dojo: the town's hall on a low podium, a training ground before it with a striking post and two
 * practice dummies. Worn: boards across a screen, soot under the eaves. Ruined: the podium and broken columns.
 */
export function plotDojo(b: WorldBuilder, site: PlotSite, s: StructureView, rand: () => number): void {
  onSite(b, site, s, (w, d) => dojoAt(b, s, w, d, rand));
}

function dojoAt(b: WorldBuilder, s: StructureView, w: number, d: number, rand: () => number): void {
  if (s.state === 'ruined') {
    b.box('basalt_rock_face', 0, 0.25, -0.6, w - 0.4, 0.5, d - 2);
    b.solid(0, 0.25, -0.6, w - 0.4, 0.5, d - 2);
    for (let c = 0; c < 4; c++) {
      const x = -w / 2 + 1 + c * ((w - 2) / 3), h = 0.5 + rand() * 1.6;
      b.cylinder('red_lacquer', x, 0.5 + h / 2, d / 2 - 1.6, 0.22, 0.24, h, 10);
      b.cylinder('pale_stone', x, 0.55, d / 2 - 1.6, 0.34, 0.38, 0.1, 10);
    }
    b.box('roof_tile_red', 0, 0.8, -0.8, w * 0.7, 0.14, d * 0.5, { x: 0.3, z: -0.1 });
    rubble(b, w - 1, d - 2, rand, 9);
    b.at(0, 0, 0);
    return;
  }
  const hallW = w - 2.4, hallD = d - 4, hz = -0.8;
  hall(b, 0, hz, 0, 0, hallW, hallD, 0.45, rand);
  if (s.state === 'worn') {
    for (let k = 0; k < 3; k++) b.box('raw_timber', -hallW / 4 + k * 0.1, 1.6 + k * 0.5, hz + hallD / 2 - 0.75, hallW * 0.4, 0.18, 0.06, { z: (k - 1) * 0.2 });
    b.box('sooted_plaster', 0, 0.45 + 3.7, hz + hallD / 2 - 0.82, hallW * 0.8, 0.9, 0.02);
    b.box('roof_tile_red', hallW / 2 + 0.8, 0.12, d / 2 - 1.2, 1.2, 0.2, 0.8, { y: 0.5 });
  }
  // The training ground in front: packed earth, a striking post wrapped in cord, two dummies.
  const gz = d / 2 - 0.9;
  b.box('packed_dirt_road', 0, 0.012, gz, w - 0.6, 0.02, 1.6);
  for (const x of [-w / 2 + 1, w / 2 - 1]) {
    b.box('charred_timber_beams', x, 0.9, gz, 0.2, 1.8, 0.2);
    b.box('raw_timber', x, 1.2, gz, 0.9, 0.12, 0.12);
    b.cylinder('indigo_cloth', x, 1.35, gz, 0.2, 0.22, 0.6, 8);
    b.solid(x, 0.9, gz, 0.3, 1.8, 0.3);
  }
  b.cylinder('raw_timber', 0, 0.75, gz, 0.16, 0.18, 1.5, 10);
  for (let k = 0; k < 4; k++) b.cylinder('lime_plaster', 0, 0.6 + k * 0.22, gz, 0.185, 0.185, 0.04, 10);
  b.solid(0, 0.75, gz, 0.36, 1.5, 0.36);
  b.at(0, 0, 0);
}

/** A plot's market stall: the town's covered stall, its goods out while something is listed. */
export function plotStall(b: WorldBuilder, site: PlotSite, s: StructureView, rand: () => number, stocked: boolean): void {
  onSite(b, site, s, () => stallAt(b, s, rand, stocked));
}

function stallAt(b: WorldBuilder, s: StructureView, rand: () => number, stocked: boolean): void {
  if (s.state === 'ruined') {
    for (const [x, z] of [[-1.3, -0.9], [1.3, -0.9], [-1.3, 0.9]] as const) b.box('charred_timber_beams', x, 0.4, z, 0.12, 0.8, 0.12, { z: (rand() - 0.5) * 0.3 });
    b.box('charred_timber_beams', 0.2, 0.2, 0.7, 2.4, 0.4, 0.6, { y: 0.3, z: 0.2 });
    b.box('red_lacquer', -0.3, 0.05, -0.3, 2.2, 0.03, 1.6, { y: -0.4 });
    b.solid(0.2, 0.25, 0.7, 2.4, 0.5, 0.6);
    b.at(0, 0, 0);
    return;
  }
  stall(b, 0, 0, 0, 0, rand);
  if (s.state === 'worn') {
    // The cloth torn and hanging at one corner, a counter board split.
    b.box('red_lacquer', 1.0, 1.9, 0.9, 0.9, 1.0, 0.03, { x: 0.3, z: 0.4 });
    b.box('raw_timber', -0.6, 0.7, 0.92, 0.8, 0.12, 0.04, { z: 0.3 });
  }
  if (!stocked) {
    // Nothing listed: a cloth thrown over the counter.
    b.box('indigo_cloth', 0, 1.0, 0.62, 2.7, 0.06, 0.7);
  }
  b.at(0, 0, 0);
}

/**
 * A plot's shard mine: a timber headframe over a stone shaft collar, its pulley wheel, a rail run out to the
 * spoil heap, and the shards dug and waiting there, glowing (as many as are waiting, up to a dozen).
 */
export function plotMine(b: WorldBuilder, site: PlotSite, s: StructureView, rand: () => number): void {
  onSite(b, site, s, (w, d) => mineAt(b, s, w, d, rand));
}

function mineAt(b: WorldBuilder, s: StructureView, w: number, d: number, rand: () => number): void {
  const cz = -0.6;
  // The shaft collar: an ashlar ring round a dark hole.
  b.cylinder('ashlar_stone_blocks', 0, 0.35, cz, 1.5, 1.6, 0.7, 14);
  b.cylinder('basalt_rock_face', 0, 0.705, cz, 1.05, 1.05, 0.01, 14);
  b.cylinder('pale_stone', 0, 0.72, cz, 1.62, 1.62, 0.06, 14);
  b.solid(0, 0.4, cz, 2.8, 0.8, 2.8);
  // The rails out to the heap.
  for (const sx of [-0.45, 0.45]) b.box('blackened_rusted_iron', sx, 0.04, d / 2 - 1.4, 0.07, 0.07, 2.6);
  for (let k = 0; k < 5; k++) b.box('charred_timber_beams', 0, 0.02, d / 2 - 2.5 + k * 0.55, 1.2, 0.05, 0.16);
  // The spoil heap with the shards on it.
  const hx = w / 2 - 1.1;
  b.box('basalt_rock_face', hx, 0.3, d / 2 - 1.2, 1.6, 0.6, 1.6, { y: 0.5 });
  b.box('cooled_lava_crust', hx, 0.62, d / 2 - 1.2, 1.2, 0.2, 1.2, { y: 0.9 });
  b.solid(hx, 0.4, d / 2 - 1.2, 1.6, 0.8, 1.6);
  const shards = s.state === 'ruined' ? 0 : Math.min(12, s.stock);
  for (let k = 0; k < shards; k++) {
    const a = k * 2.4, r = 0.2 + (k % 4) * 0.12;
    b.box('lava', hx + Math.sin(a) * r, 0.78 + (k % 3) * 0.06, d / 2 - 1.2 + Math.cos(a) * r, 0.08, 0.22 + rand() * 0.1, 0.08, { x: (rand() - 0.5) * 0.6, z: (rand() - 0.5) * 0.6 });
  }
  if (shards > 0) b.light(hx, 1.2, d / 2 - 1.2, 0xff5a1a, 2 + shards * 0.4, 5, 0.2);
  if (s.state === 'ruined') {
    // The headframe down: its legs broken off, the wheel lying by the collar.
    for (const sx of [-1, 1]) b.box('charred_timber_beams', sx * 1.6, 0.8, cz, 0.24, 1.6, 0.24, { z: sx * 0.2 });
    b.box('charred_timber_beams', 0.8, 0.2, cz + 1.8, 0.24, 0.24, 4.2, { y: 0.9 });
    b.cylinder('blackened_rusted_iron', -2, 0.08, cz + 1.4, 0.7, 0.7, 0.08, 14);
    rubble(b, w, d, rand, 6);
    b.at(0, 0, 0);
    return;
  }
  // The headframe: two A-frame legs each side, a head beam, the iron wheel and its rope down the shaft.
  const H = 5.2;
  for (const sx of [-1, 1]) {
    for (const lean of [-1, 1]) b.box('charred_timber_beams', sx * 1.6, H / 2, cz + lean * 0.7, 0.24, H, 0.24, { x: lean * 0.26 });
    b.box('charred_timber_beams', sx * 1.6, 1.4, cz, 0.18, 0.18, 2.6);
    b.solid(sx * 1.6, H / 2, cz, 0.4, H, 0.4);
  }
  b.box('charred_timber_beams', 0, H, cz, 3.6, 0.3, 0.34);
  b.cylinder('blackened_rusted_iron', 0, H + 0.25, cz, 0.62, 0.62, 0.12, 16);
  b.box('blackened_rusted_iron', 0, H + 0.25, cz, 0.08, 0.08, 0.5);
  b.box('raw_timber', 0, H / 2 + 0.3, cz + 0.62, 0.03, H - 0.6, 0.03);
  b.box('raw_timber', 0, H / 2 + 0.3, cz - 0.62, 0.03, H - 0.6, 0.03);
  b.box('roof_tile_charcoal', 0, H + 0.6, cz, 2.2, 0.08, 1.8, { x: 0.15 });
  if (s.state === 'worn') {
    // One leg cracked and lashed, a raw prop under the beam.
    b.box('raw_timber', 1.2, H / 2 - 0.4, cz, 0.16, H - 0.8, 0.16, { z: -0.15 });
    b.box('indigo_cloth', 1.6, 2.2, cz + 0.4, 0.3, 0.3, 0.3);
  }
  // A lantern on the frame, the cart on the rails.
  b.box('window', -1.6, 2.6, cz + 0.2, 0.26, 0.34, 0.26, undefined, { u: 1, v: 1 });
  b.light(-1.6, 2.6, cz + 0.5, 0xffb070, 4, 7, 0.15);
  b.box('blackened_rusted_iron', 0, 0.45, d / 2 - 2.4, 0.9, 0.5, 0.8);
  b.box('basalt_rock_face', 0, 0.75, d / 2 - 2.4, 0.7, 0.2, 0.6);
  for (const sx of [-0.45, 0.45]) for (const sz of [-0.28, 0.28]) b.cylinder('blackened_rusted_iron', sx, 0.14, d / 2 - 2.4 + sz, 0.12, 0.12, 0.06, 10);
  b.solid(0, 0.45, d / 2 - 2.4, 0.9, 0.9, 0.8);
  b.at(0, 0, 0);
}

/**
 * A plot's walls: the town's compound wall round the plot's edge, a roofed gate on the road side. Worn: gaps in the
 * coping, a section fallen. Ruined: the footings only and the gate posts.
 */
export function plotWalls(b: WorldBuilder, site: PlotSite, s: StructureView, rand: () => number): void {
  const half = PLOT_SIZE / 2 - 0.4, x0 = site.x - half, x1 = site.x + half, z0 = site.z - half, z1 = site.z + half;
  const gateX = site.face > 0 ? x1 : x0, backX = site.face > 0 ? x0 : x1, gap = 1.9;
  const h = 2.1;
  const runs: Array<[number, number, number, number]> = [
    [backX, z0, backX, z1], [x0, z0, x1, z0], [x0, z1, x1, z1],
    [gateX, z0, gateX, site.z - gap], [gateX, site.z + gap, gateX, z1],
  ];
  if (s.state === 'ruined') {
    for (const [ax, az, bx, bz] of runs) {
      const len = Math.hypot(bx - ax, bz - az);
      b.at((ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az));
      for (let t = -len / 2 + 0.6; t < len / 2 - 0.4; t += 1.4 + rand() * 1.4) {
        const piece = 0.8 + rand() * 1.4, ph = 0.3 + rand() * 0.7;
        b.box('basalt_rock_face', 0, ph / 2, t, 0.66, ph, piece);
      }
      b.at(0, 0, 0);
    }
    for (const sz of [-1, 1]) b.box('pale_stone', gateX, 0.25, site.z + sz * 1.6, 0.7, 0.5, 0.7);
    return;
  }
  const worn = s.state === 'worn';
  for (const [k, [ax, az, bx, bz]] of runs.entries()) {
    if (worn && k === 1) {
      // A breach in the south run, its stones heaped where they fell.
      const mid = (ax + bx) / 2;
      compoundWall(b, ax, az, mid - 1.6, bz, 0, h, 'common');
      compoundWall(b, mid + 1.6, az, bx, bz, 0, h, 'common');
      for (let r = 0; r < 6; r++) b.box('ashlar_stone_blocks', mid + (rand() - 0.5) * 2.6, 0.2, az + (rand() - 0.5) * 1.4, 0.6, 0.4, 0.45, { y: rand() * 3 });
      continue;
    }
    compoundWall(b, ax, az, bx, bz, 0, worn && k === 0 ? h - 0.5 : h, 'common');
  }
  roofedGate(b, gateX, site.z, 0, site.face > 0 ? Math.PI / 2 : -Math.PI / 2, gap * 2 - 0.4, 'common', rand);
  if (worn) b.box('sooted_plaster', gateX - site.face * 0.27, 1.2, site.z - 3.5, 0.02, 1.2, 2.4);
}

/**
 * The plot's own marks over the surveyor's stakes. Held: a banner pole at the gate, red for a holder, indigo for a
 * guild, with a brazier lit by the path. Free: the surveyor's white tag on the number post's stake.
 */
export function plotMarks(b: WorldBuilder, site: PlotSite, p: PlotView, rand: () => number): void {
  const front = site.x + site.face * (PLOT_SIZE / 2);
  const walled = p.structures.some((s) => s.kind === 'walls' && s.state !== 'ruined');
  if (!p.held) {
    b.at(front, site.z - 2.2, site.face > 0 ? Math.PI / 2 : -Math.PI / 2);
    b.box('lime_plaster', 0, 1.05, 0.12, 0.34, 0.24, 0.02, { z: 0.08 });
    b.box('raw_timber', 0, 0.85, 0.12, 0.02, 0.2, 0.02);
    b.at(0, 0, 0);
    return;
  }
  // The banner just inside the gate's north side.
  const bx = front - site.face * (walled ? 1.4 : 0.6), bz = site.z + 2.6;
  b.at(bx, bz, site.face > 0 ? Math.PI / 2 : -Math.PI / 2);
  const cloth = p.guild ? 'indigo_cloth' : 'red_lacquer';
  b.box('basalt_rock_face', 0, 0.2, 0, 0.5, 0.4, 0.5);
  b.box('charred_timber_beams', 0, 2.4, 0, 0.14, 4.8, 0.14);
  b.box('charred_timber_beams', 0, 4.7, 0.3, 0.06, 0.06, 0.9);
  b.box(cloth, 0, 3.7, 0.55, 0.03, 1.9, 0.62);
  b.box('gold_trim', 0, 2.8, 0.55, 0.035, 0.08, 0.6);
  b.solid(0, 1.2, 0, 0.3, 2.4, 0.3);
  b.at(0, 0, 0);
  if (!walled) brazier(b, front - site.face * 0.7, site.z - 3.4, 0);
  void rand;
}

/** Draws one plot's buildings and marks into a builder of its own, in field metres. */
export function drawPlot(b: WorldBuilder, p: PlotView, rand: () => number): void {
  const site = plotSite(p.id);
  if (!site) return;
  plotMarks(b, site, p, rand);
  for (const s of p.structures) {
    if (s.kind === 'forge') plotForge(b, site, s, rand);
    else if (s.kind === 'dojo') plotDojo(b, site, s, rand);
    else if (s.kind === 'stall') plotStall(b, site, s, rand, p.listings > 0);
    else if (s.kind === 'mine') plotMine(b, site, s, rand);
    else if (s.kind === 'walls') plotWalls(b, site, s, rand);
  }
  b.at(0, 0, 0);
}

/** Every plot of a field standing free, as the field looks before anyone has bought. */
export function freePlotViews(field: { plots: readonly { id: string }[] }): PlotView[] {
  return field.plots.map((p) => ({ id: p.id, held: false, mark: null, guild: null, structures: [], listings: 0 }));
}

/**
 * A field already settled, for looking at offline (`?plots=sample`, used by the screenshot script): every kind of
 * building in each of its three looks, a guild's plot, a held plot with nothing built yet, and some still free.
 */
export function samplePlots(field: { plots: readonly { id: string }[] }): PlotView[] {
  const s = (kind: StructureKind, i: number, j: number, turned: boolean, state: StructureState, stock = 0): StructureView =>
    ({ id: `${kind}_${i}_${j}`, kind, i, j, turned, state, stock });
  const looks: Array<Omit<PlotView, 'id'>> = [
    { held: true, mark: 'Veyra of the Embers', guild: null, listings: 2, structures: [s('forge', 4, 0, false, 'sound'), s('stall', 4, 4, false, 'sound'), s('walls', 0, 0, false, 'sound')] },
    { held: true, mark: 'Orrin', guild: 'Ember Oath', listings: 0, structures: [s('dojo', 0, 0, false, 'sound'), s('stall', 0, 4, false, 'sound')] },
    { held: true, mark: 'Kessa', guild: null, listings: 0, structures: [s('mine', 2, 2, false, 'sound', 9), s('walls', 0, 0, false, 'sound')] },
    { held: true, mark: 'Tamsin', guild: null, listings: 1, structures: [s('forge', 0, 0, false, 'worn'), s('dojo', 3, 3, true, 'worn'), s('walls', 0, 0, false, 'worn')] },
    { held: true, mark: 'Brannoch', guild: null, listings: 0, structures: [s('mine', 1, 1, false, 'ruined'), s('walls', 0, 0, false, 'ruined')] },
    { held: true, mark: 'Iselde', guild: 'Ember Oath', listings: 3, structures: [s('stall', 2, 2, false, 'sound'), s('stall', 4, 2, false, 'worn')] },
    { held: false, mark: null, guild: null, listings: 0, structures: [] },
    { held: true, mark: 'Dorrin', guild: null, listings: 0, structures: [] },
    { held: true, mark: 'Halvard', guild: null, listings: 0, structures: [s('dojo', 2, 3, false, 'sound'), s('mine', 0, 0, false, 'worn', 4)] },
    { held: false, mark: null, guild: null, listings: 0, structures: [] },
    { held: true, mark: 'Ruel', guild: null, listings: 0, structures: [s('forge', 3, 3, false, 'ruined'), s('stall', 0, 0, false, 'worn')] },
    { held: false, mark: null, guild: null, listings: 0, structures: [] },
  ];
  return field.plots.map((p, n) => ({ id: p.id, ...looks[n % looks.length]! }));
}
