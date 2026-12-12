import { seeded, type Bucket, type WorldBuilder } from './builder.js';
import type { Surface } from './materials.js';
import { LAND_FIELDS, PLOT_SIZE, type LandField, type PlotSite } from '../../../shared/src/economy/land.js';
import { brazier, noticeBoard, registrarDesk, roofedGate, well } from './style-kit.js';
import { handCart, lampPost, timberStack } from './street.js';
import { roof } from './roofs.js';

/**
 * The Ashfield, the Lord's field of plots outside Sindr's East Gate, in the field's own metres. The road comes in
 * through the field gate at the south (-z) end and runs straight up the middle; the plots lie in rows either side
 * of it, staked and numbered by the surveyor, each with a path off the road to its gate. The surveyor keeps his
 * table just inside the gate. Low walls of ashlar ring the whole field, burnt trees and boulders stand in its
 * margins, and Sindr's walls and towers stand off to the south beyond the gate.
 *
 * Everything here is fixed. What players raise on their plots is drawn over it by `plot-buildings.ts`.
 *
 * Built from Sindr's kit: ash and cinder ground, the packed road and its basalt setts, ashlar walls with pale
 * copings, the surveyor's desk from the Arena's registrar, the notice board, braziers and lamp posts, the scanned
 * burnt trees, boulders, crates and barrels.
 */

export const ASHFIELD: LandField = LAND_FIELDS.IGNIS!;
/** The road's half width, gravel edge to gravel edge. */
export const ROAD_HALF = 4;
/** Where the field's gate stands across the road. */
export const GATE_Z = ASHFIELD.bounds.z0;
/** The field's boundary wall: its height, and how far outside the bounds it runs. */
const WALL_H = 1.1;

/**
 * What a nation's field is made of. The surveyor lays every field out alike (the Lord's surveyors work to one
 * plan), so only the stone, the banners and what grows in the margins change from nation to nation.
 */
export interface FieldLook {
  /** The band of ground under the walls, and the scars in the earth. */
  crust: Surface;
  /** The road's crown and the plots' paths. */
  setts: Surface;
  /** The field wall's stone, and its coping. */
  wall: Surface; cap: Surface;
  /** The Lord's banners and the plots' number plaques. */
  banner: Surface;
  /** The glow in the stone at the head of the road, and its light. */
  glow: Bucket; light: number;
  /** One thing standing in the margin between the plots and the wall. */
  margin(b: WorldBuilder, x: number, z: number, rand: () => number): void;
}

/** The Ashfield's own look: Sindr's ashlar and red lacquer, cooled crust, burnt trees and a lava stone. */
export const IGNIS_FIELD: FieldLook = {
  crust: 'cooled_lava_crust', setts: 'basalt_cobblestone', wall: 'ashlar_stone_blocks', cap: 'pale_stone', banner: 'red_lacquer',
  glow: 'lava', light: 0xff6a20,
  margin(b, x, z, rand) {
    b.prop('dead_burnt_tree', x, z, rand() * 6.3, 0.9 + rand() * 0.4);
    b.solid(x, 2, z, 0.8, 4, 0.8);
  },
};

/** The plot's road-side edge, in x: where its path meets it and where its gate stands. */
export function plotFront(site: PlotSite): number {
  return site.x + site.face * (PLOT_SIZE / 2);
}

/** A run of the field's dry-stone wall from (ax, az) to (bx, bz): ashlar on a basalt footing, a pale coping. */
function fieldWall(b: WorldBuilder, ax: number, az: number, bx: number, bz: number, rand: () => number, look: FieldLook): void {
  const len = Math.hypot(bx - ax, bz - az);
  b.at((ax + bx) / 2, (az + bz) / 2, Math.atan2(bx - ax, bz - az));
  b.box('basalt_rock_face', 0, 0.18, 0, 1.0, 0.36, len);
  b.box(look.wall, 0, 0.36 + (WALL_H - 0.36) / 2, 0, 0.74, WALL_H - 0.36, len);
  b.box(look.cap, 0, WALL_H + 0.05, 0, 0.86, 0.1, len + 0.1);
  // Coping stones gone here and there, and a few fallen beside the wall.
  for (let s = -len / 2 + 2; s < len / 2 - 2; s += 5 + rand() * 6) {
    if (rand() < 0.5) continue;
    b.box(look.wall, 0.9, 0.18, s, 0.6, 0.36, 0.7, { y: rand() * 0.8 });
  }
  b.ao([-0.55, 0.01, -len / 2], [-0.55, 0.01, len / 2], [-0.9, 0, 0], 0.55);
  b.ao([0.55, 0.01, -len / 2], [0.55, 0.01, len / 2], [0.9, 0, 0], 0.55);
  // The solid stands higher than the stone, so no one vaults out of the field.
  b.solid(0, 1.6, 0, 0.86, 3.2, len);
  b.at(0, 0, 0);
}

function ground(b: WorldBuilder, rand: () => number, look: FieldLook): void {
  const { x0, x1, z0, z1 } = ASHFIELD.bounds;
  // Inside the walls the ground is worked: a band of crust under the walls, then turned earth.
  b.box(look.crust, 0, -0.045, (z0 + z1) / 2, x1 - x0 + 4, 0.1, z1 - z0 + 4);
  b.box('dirt_verge', 0, -0.04, (z0 + z1) / 2, x1 - x0 - 1.5, 0.1, z1 - z0 - 1.5);
  // The road: packed earth, basalt setts down its crown, worn flagstone kerbs.
  const len = z1 - z0 + 2, cz = (z0 + z1) / 2;
  b.box('packed_dirt_road', 0, -0.03, cz, ROAD_HALF * 2, 0.1, len);
  b.box(look.setts, 0, -0.025, cz, ROAD_HALF * 2 - 2.6, 0.1, len);
  for (const s of [-1, 1]) b.box('worn_flagstones', s * (ROAD_HALF - 0.2), -0.02, cz, 0.4, 0.1, len);
  // A square at the gate, where the surveyor sits: flagstones out to his table and the well.
  b.box('worn_flagstones', 0, -0.022, z0 + 14, 26, 0.1, 18);
  b.box(look.setts, 0, -0.018, z0 + 14, 10, 0.1, 18);
  // Cart ruts along the road and old scars in the earth.
  for (const s of [-1.4, 1.4]) b.box(look.crust, s, -0.015, cz, 0.3, 0.1, len - 4);
  for (let i = 0; i < 22; i++) {
    const x = (rand() < 0.5 ? -1 : 1) * (26 + rand() * 6), z = z0 + 4 + rand() * (z1 - z0 - 8);
    b.box(look.crust, x, -0.02, z, 1 + rand() * 2, 0.1, 1 + rand() * 3, { y: rand() * 3 });
  }
}

/** The road out of the field gate, `len` metres toward the town, on ground that is otherwise the land's own. */
function roadOut(b: WorldBuilder, len: number, look: FieldLook): void {
  const z0 = ASHFIELD.bounds.z0;
  b.box('packed_dirt_road', 0, -0.03, z0 - len / 2, ROAD_HALF * 2, 0.1, len);
  b.box(look.setts, 0, -0.025, z0 - len / 2, ROAD_HALF * 2 - 2.6, 0.1, len);
}

/** Ash and cinder far round the Ashfield, so it sits in the open land outside Sindr's walls. */
function ashRound(b: WorldBuilder): void {
  b.box('ash_cinder_ground', 0, -0.06, -60, 520, 0.1, 520);
  b.solid(0, -0.25, -60, 520, 0.5, 520);
}

/** The field's walls round its bounds, the road gate at the south end, and the north end closed. */
function walls(b: WorldBuilder, rand: () => number, look: FieldLook): void {
  const { x0, x1, z0, z1 } = ASHFIELD.bounds;
  const gap = ROAD_HALF + 1.8;
  fieldWall(b, x0, z0, -gap, z0, rand, look);
  fieldWall(b, gap, z0, x1, z0, rand, look);
  fieldWall(b, x0, z0, x0, z1, rand, look);
  fieldWall(b, x1, z0, x1, z1, rand, look);
  fieldWall(b, x0, z1, x1, z1, rand, look);
  // Stone piers at the corners and the gate, each capped.
  for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1], [x1, z1], [-gap, z0], [gap, z0]] as const) {
    b.box(look.wall, x, 0.8, z, 1.3, 1.6, 1.3);
    b.box(look.cap, x, 1.66, z, 1.5, 0.14, 1.5);
    b.solid(x, 0.85, z, 1.3, 1.7, 1.3);
  }
  // The field's gate across the road: a roofed gate of the town's common rank, its leaves open, looking in.
  roofedGate(b, 0, z0, 0, 0, ROAD_HALF * 2 + 1.4, 'common', rand);
  // The Lord's board over the gate, and his banners either side of the road inside it.
  b.box(look.banner, 0, 2.85, z0 + 0.22, 2.4, 0.5, 0.06);
  b.box('gold_trim', 0, 2.85, z0 + 0.26, 2.1, 0.05, 0.02);
  for (const s of [-1, 1]) {
    b.at(s * (ROAD_HALF + 2.6), z0 + 2.4, 0);
    b.box('charred_timber_beams', 0, 2.6, 0, 0.16, 5.2, 0.16);
    b.box(look.banner, 0, 5.05, 0, 1.3, 0.08, 0.08);
    b.box(look.banner, 0, 3.85, 0.05, 1.15, 2.3, 0.03);
    b.box('gold_trim', 0, 2.85, 0.07, 1.15, 0.1, 0.02);
    b.box('basalt_rock_face', 0, 0.25, 0, 0.6, 0.5, 0.6);
    b.solid(0, 1.3, 0, 0.4, 2.6, 0.4);
    b.at(0, 0, 0);
    brazier(b, s * (ROAD_HALF + 1.2), z0 + 1.8, 0);
  }
}

/**
 * The surveyor's post by the gate: the registrar's desk with its register and lamp, facing the road, a board of the
 * field's plots behind it, his chest and his marker stakes, and a well across the square.
 */
function surveyor(b: WorldBuilder, rand: () => number): void {
  const s = ASHFIELD.surveyor;
  // The desk's front looks east across the road, where a buyer stands.
  registrarDesk(b, s.x - 1, s.z, 0, Math.PI / 2);
  // His board: the field drawn on a sheet, the plots marked off.
  b.at(s.x - 3.4, s.z + 2.6, Math.PI / 2);
  for (const sx of [-1, 1]) { b.box('charred_timber_beams', sx * 0.9, 1.1, 0, 0.14, 2.2, 0.14); b.solid(sx * 0.9, 1.1, 0, 0.22, 2.2, 0.22); }
  b.box('charred_timber_beams', 0, 1.45, -0.02, 1.9, 1.3, 0.06);
  b.box('lime_plaster', 0, 1.45, 0.02, 1.6, 1.1, 0.01);
  b.box('packed_dirt_road', 0, 1.45, 0.03, 0.12, 1.0, 0.004);
  for (let r = 0; r < 6; r++) for (const sx of [-1, 1]) {
    b.box(rand() < 0.4 ? 'red_lacquer' : 'charred_timber_beams', sx * 0.36, 1.05 + r * 0.16, 0.034, 0.42, 0.11, 0.004);
  }
  b.box('roof_tile_charcoal', 0, 2.3, 0.05, 2.3, 0.07, 0.7, { x: 0.25 });
  b.at(0, 0, 0);
  // The Lord's notice of the field's terms, by the road.
  noticeBoard(b, s.x + 1.4, s.z - 4.2, 0, Math.PI / 2, rand);
  // A bundle of marker stakes and his strongbox.
  b.at(s.x - 2.2, s.z - 1.8, 0.3);
  for (let i = 0; i < 9; i++) b.box('raw_timber', (rand() - 0.5) * 0.4, 0.55, (rand() - 0.5) * 0.4, 0.06, 1.1, 0.06, { x: (rand() - 0.5) * 0.3, z: (rand() - 0.5) * 0.3 });
  b.box('charred_timber_beams', 0.9, 0.3, 0.2, 0.9, 0.6, 0.6);
  b.box('blackened_rusted_iron', 0.9, 0.62, 0.2, 0.94, 0.05, 0.64);
  b.box('blackened_rusted_iron', 0.9, 0.3, 0.52, 0.12, 0.16, 0.02);
  b.solid(0.9, 0.3, 0.2, 0.9, 0.6, 0.6);
  b.at(0, 0, 0);
  b.prop('crate', s.x - 3.8, s.z - 0.6, 0.4, 0.9);
  b.prop('barrel', s.x - 4.2, s.z + 0.6, 0, 0.9);
  b.solid(s.x - 3.8, 0.45, s.z - 0.6, 0.9, 0.9, 0.9);
  b.solid(s.x - 4.2, 0.45, s.z + 0.6, 0.8, 0.9, 0.8);
  // Across the square: the well, and a cart of the surveyor's posts drawn up by it.
  well(b, 8.5, s.z + 1, 0);
  b.inside(11, s.z - 3.5, -0.4, 0, () => handCart(b, rand));
  timberStack(b, 11.5, s.z + 2.6, 0.2, rand);
}

/**
 * Each plot as the surveyor staked it: corner stones, stakes and a cord along its edges, a cleared path from the
 * road to its gate, and its number on a post at the gate. What the owner raises on it is drawn over this.
 */
function plots(b: WorldBuilder, rand: () => number, look: FieldLook): void {
  const half = PLOT_SIZE / 2;
  for (const [n, site] of ASHFIELD.plots.entries()) {
    b.at(0, 0, 0);
    // The plot's ground: turned earth darker than the field's, with a crust border.
    b.box('packed_dirt_road', site.x, -0.035, site.z, PLOT_SIZE - 0.6, 0.1, PLOT_SIZE - 0.6);
    // Corner stones.
    for (const [dx, dz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
      const x = site.x + dx * (half - 0.3), z = site.z + dz * (half - 0.3);
      b.box('ashlar_stone_blocks', x, 0.22, z, 0.45, 0.44, 0.45, { y: rand() * 0.3 });
      b.box('pale_stone', x, 0.47, z, 0.5, 0.06, 0.5);
      b.solid(x, 0.25, z, 0.45, 0.5, 0.45);
    }
    // Stakes every two metres along the edges, a cord between them low to the ground.
    for (const side of [-1, 1]) {
      for (let t = -half + 2; t <= half - 2; t += 2) {
        b.box('raw_timber', site.x + side * (half - 0.3), 0.32, site.z + t, 0.06, 0.64, 0.06);
        b.box('raw_timber', site.x + t, 0.32, site.z + side * (half - 0.3), 0.06, 0.64, 0.06);
      }
      b.box('lime_plaster', site.x + side * (half - 0.3), 0.5, site.z, 0.015, 0.015, PLOT_SIZE - 0.6);
      b.box('lime_plaster', site.x, 0.5, site.z + side * (half - 0.3), PLOT_SIZE - 0.6, 0.015, 0.015);
    }
    // The path from the road to the plot's gate, setts with a kerb.
    const front = plotFront(site), from = site.face * ROAD_HALF;
    const px = (front + from) / 2, plen = Math.abs(front - from);
    b.box(look.setts, px, -0.02, site.z, plen + 0.4, 0.1, 2.4);
    for (const s of [-1, 1]) b.box('worn_flagstones', px, -0.015, site.z + s * 1.3, plen + 0.4, 0.1, 0.3);
    // The number post at the gate's south side: a timber post, a red lacquer plaque, the number in pale strokes.
    const postZ = site.z - 2.2;
    b.at(front, postZ, site.face > 0 ? Math.PI / 2 : -Math.PI / 2);
    b.box('basalt_rock_face', 0, 0.2, 0, 0.5, 0.4, 0.5);
    b.box('charred_timber_beams', 0, 1.0, 0, 0.16, 2.0, 0.16);
    b.box(look.banner, 0, 1.55, 0.11, 0.5, 0.62, 0.05);
    b.box('gold_trim', 0, 1.88, 0.14, 0.44, 0.04, 0.02);
    // Its number as tally strokes: one long stroke per five, short ones for the rest.
    const num = n + 1;
    const fives = Math.floor(num / 5), ones = num % 5;
    let col = 0;
    for (let f = 0; f < fives; f++, col++) b.box('pale_stone', -0.16 + col * 0.1, 1.55, 0.14, 0.04, 0.46, 0.01);
    for (let o = 0; o < ones; o++, col++) b.box('pale_stone', -0.16 + col * 0.1, 1.45, 0.14, 0.03, 0.24, 0.01);
    b.solid(0, 1.0, 0, 0.3, 2.0, 0.3);
    b.at(0, 0, 0);
  }
}

/** The road's lights: braziers on the square, lamp posts up the road between the plot rows. */
function lights(b: WorldBuilder, look: FieldLook): void {
  const { z1 } = ASHFIELD.bounds;
  const rows = [...new Set(ASHFIELD.plots.map((p) => p.z))];
  for (const [i, z] of rows.entries()) {
    // Between each row and the next, on alternate sides, so the road is never dark for long.
    const at = z + 10;
    if (at > z1 - 4) continue;
    const side = i % 2 ? 1 : -1;
    lampPost(b, side * (ROAD_HALF + 0.9), at, 0, side > 0 ? -Math.PI / 2 : Math.PI / 2);
  }
  // The surveyor's court is lit at both ends, where the road meets it.
  const s0 = ASHFIELD.surveyor;
  for (const dz of [-5, 5]) brazier(b, s0.x + 3, s0.z + dz, 0);
  // At the head of the road, the north wall: two braziers and a shrine stone where the road ends.
  for (const s of [-1, 1]) brazier(b, s * 3.2, z1 - 3, 0);
  b.at(0, z1 - 2.2, 0);
  b.box('basalt_rock_face', 0, 0.3, 0, 2.6, 0.6, 1.4);
  b.box('ashlar_stone_blocks', 0, 1.3, 0, 1.4, 1.4, 0.7);
  b.box('pale_stone', 0, 2.05, 0, 1.7, 0.14, 0.9);
  b.box(look.glow, 0, 1.4, 0.36, 0.5, 0.5, 0.02);
  b.light(0, 1.6, 0.9, look.light, 4, 6, 0.3);
  b.solid(0, 1, 0, 2.6, 2, 1.4);
  b.at(0, 0, 0);
}

/** The margins between the plots and the walls: burnt trees, boulders, timber the plot-holders cut. */
function margins(b: WorldBuilder, rand: () => number, look: FieldLook): void {
  const { x0, x1, z0, z1 } = ASHFIELD.bounds;
  for (let z = z0 + 8; z < z1 - 4; z += 9 + rand() * 6) {
    for (const s of [-1, 1]) {
      const edge = s < 0 ? x0 : x1;
      const x = edge - s * (2.6 + rand() * 4);
      const pick = rand();
      if (pick < 0.45) {
        look.margin(b, x, z, rand);
      } else if (pick < 0.75) {
        b.prop(rand() < 0.5 ? 'boulder_large' : 'rock_cluster_b', x, z, rand() * 6.3, 0.7 + rand() * 0.5);
        b.solid(x, 0.6, z, 1.8, 1.2, 1.8);
      }
    }
  }
  // Between the rows, close to the road, a few left-behind crates and a timber stack.
  for (const z of [-32, 8, 48]) timberStack(b, (z % 16 === 0 ? 1 : -1) * 6.2, z, 0, rand);
}

/** Sindr off to the south beyond the gate: its east wall, the gate towers and the Great Forge's stack over the roofs. */
function sindrBeyond(b: WorldBuilder, rand: () => number): void {
  const z = ASHFIELD.bounds.z0 - 130;
  b.box('basalt_rock_face', 0, 1, z, 260, 2, 6);
  b.box('ashlar_stone_blocks', 0, 5.5, z, 250, 9, 4);
  b.box('pale_stone', 0, 10.1, z, 250.4, 0.3, 4.4);
  for (let x = -122; x <= 122; x += 3.4) b.box('ashlar_stone_blocks', x, 10.9, z, 1.6, 1.3, 4);
  for (const x of [-90, -45, 45, 90]) {
    b.at(x, z, 0);
    b.box('ashlar_stone_blocks', 0, 7, 0, 8, 14, 8);
    b.box('sooted_plaster', 0, 15.5, 0, 7, 3, 7);
    b.box('window', 0, 15.5, 3.51, 0.8, 1.1, 0.04);
    b.at(0, 0, 0);
    b.inside(x, z, 0, 16.8, () => roof(b, { w: 9, d: 9, base: 0, pitch: 0.6, overhang: 1, curve: 0.2, cornerLift: 0.25, gableRatio: 0.45, tile: 'roof_tile_charcoal', trim: false }, rand));
  }
  // The gate the road goes in by, between two taller towers.
  for (const s of [-1, 1]) {
    b.at(s * 8, z, 0);
    b.box('ashlar_stone_blocks', 0, 9, 0, 7, 18, 7);
    b.box('red_lacquer', 0, 17.5, 0, 7.4, 0.4, 7.4);
    b.at(0, 0, 0);
    b.inside(s * 8, z, 0, 18.5, () => roof(b, { w: 8.5, d: 8.5, base: 0, pitch: 0.62, overhang: 1.1, curve: 0.22, cornerLift: 0.3, gableRatio: 0.45, tile: 'roof_tile_red', trim: true }, rand));
  }
  // Roofs of the town behind the wall, and the Great Forge's stack with its smoke.
  for (let i = 0; i < 14; i++) {
    const x = -100 + i * 15 + rand() * 6, zz = z - 12 - rand() * 30;
    b.box(rand() < 0.5 ? 'roof_tile_charcoal' : 'roof_tile_red', x, 12 + rand() * 4, zz, 9 + rand() * 4, 2, 7 + rand() * 3, { y: rand() * 0.4 });
  }
  b.box('ashlar_stone_blocks', 30, 16, z - 30, 4, 32, 4);
  b.chimneys.push(b.world(30, 33, z - 30));
}

export function buildAshfield(b: WorldBuilder): void {
  const rand = seeded(53);
  b.at(0, 0, 0);
  ashRound(b);
  ground(b, rand, IGNIS_FIELD);
  roadOut(b, 120, IGNIS_FIELD);
  walls(b, rand, IGNIS_FIELD);
  surveyor(b, rand);
  plots(b, rand, IGNIS_FIELD);
  lights(b, IGNIS_FIELD);
  margins(b, rand, IGNIS_FIELD);
  sindrBeyond(b, rand);
  b.at(0, 0, 0);
}

/**
 * A home town's field of plots, laid out as the Ashfield is, where its `LandField` puts it out on the town's land:
 * the field's own metres turned to face the town gate (a field north of its town is the Ashfield turned round).
 * The road runs on from the field gate to the town gate. Laid a hair above the land's level pad.
 */
export function buildHomeField(b: WorldBuilder, field: LandField, look: FieldLook, seed: number): void {
  const rand = seeded(seed);
  // The field's metres to the town's: x = gateX + dir * lx, z = gateZ + dir * (lz + 72) (see `fieldAt`).
  const dir = field.entry.facing === 0 ? 1 : -1;
  const p = field.plots[0]!, q = ASHFIELD.plots[0]!;
  const ox = p.x - dir * q.x, oz = p.z - dir * q.z;
  b.rooted(ox, oz, dir > 0 ? 0 : Math.PI, 0.03, () => {
    ground(b, rand, look);
    // The town gate stands 34 metres from the field gate.
    roadOut(b, 36, look);
    walls(b, rand, look);
    surveyor(b, rand);
    plots(b, rand, look);
    lights(b, look);
    margins(b, rand, look);
  });
}
