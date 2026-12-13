import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { WindTower } from '../../../shared/src/world/atlas/wind-towers.js';
import { seeded, WorldBuilder, type Bucket } from './builder.js';
import type { Surface } from './materials.js';
import { beast, STOCK_SPACING } from './livestock.js';
import { timberStack } from './street.js';
import { townHouse, withHouseForm } from './style-kit.js';
import { nationHouseForm, nationSwap } from './nation-style.js';

/**
 * One of AURA's high gale towers (shared/src/world/atlas/wind-towers.ts), on a crest of the heights: a tall pale drum on
 * a stepped plinth, banded twice, slit windows lit at night, a timber gallery round its top on brackets and a steep
 * charcoal cap with a streamer flying from its mast. Its four sails turn on an axle out over the gallery, facing along the tower's yaw. Streamer lines run
 * from the gallery down to stakes in the fell, the keeper's hut and woodpile stand at its foot where the ground is
 * highest, and a few of the keeper's sheep graze round it.
 */

/** The drum: its foot and top radius and height over the plinth. */
export const DRUM = { r0: 3.4, r1: 2.6, h: 20 } as const;
const PLINTH = 6.2, GALLERY = 4.3, SAIL = 8.6;
/** The sails' hub: over the gallery and out past its rail, so they turn clear of it. */
const HUB = { y: DRUM.h + 2.4, z: GALLERY + 0.7 } as const;
const ROPE: Surface = 'ochre_cloth';

/** The drum's radius at height h over its foot. */
const drumR = (h: number): number => DRUM.r0 + (DRUM.r1 - DRUM.r0) * (h / DRUM.h);

export function buildWindTower(b: WorldBuilder, t: WindTower): void {
  const swap = nationSwap('AURA');
  withHouseForm(nationHouseForm('AURA'), () => { if (swap) b.restyled(swap, () => tower(b, t)); else tower(b, t); });
}

function tower(b: WorldBuilder, t: WindTower): void {
  const rand = seeded(t.seed);
  const F = t.y + 0.4;
  // Which way the ground is highest round the plinth: the door, the steps and the hut look that way.
  let low = Infinity, best = -Infinity, door = 0;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, y = worldGround(t.x + Math.sin(a) * (PLINTH + 1), t.z + Math.cos(a) * (PLINTH + 1)).y;
    low = Math.min(low, y);
    if (y > best) { best = y; door = a; }
  }
  low = Math.min(low, worldGround(t.x, t.z).y) - 0.6;

  // --- The plinth, two steps of pale stone down to the lowest ground. ---
  b.at(t.x, t.z, door, 0);
  b.cylinder('pale_stone', 0, (low + F - 0.4) / 2, 0, PLINTH + 0.8, PLINTH + 1.1, F - 0.4 - low, 8);
  b.cylinder('pale_stone', 0, F - 0.2, 0, PLINTH, PLINTH + 0.2, 0.4, 8);
  b.solid(0, (low + F) / 2, 0, 10.6, F - low, 10.6);
  b.at(t.x, t.z, door + Math.PI / 4, 0);
  b.solid(0, (low + F) / 2, 0, 10.6, F - low, 10.6);
  b.at(t.x, t.z, door, 0);
  // Steps up from the high side to the door.
  for (let k = 0; k < 4; k++) {
    const z = PLINTH + 1.4 + k * 0.45, top = F - 0.2 - k * 0.22;
    const under = worldGround(t.x + Math.sin(door) * z, t.z + Math.cos(door) * z).y - 0.4;
    if (top < under + 0.2) break;
    b.box('pale_stone', 0, (top + under) / 2, z, 2.6, top - under, 0.5);
    b.solid(0, (top + under) / 2, z, 2.6, top - under, 0.5);
  }

  // --- The drum, banded, with its door and slit windows. ---
  b.cylinder('pale_stone', 0, F + DRUM.h / 2, 0, DRUM.r1, DRUM.r0, DRUM.h, 14);
  b.solid(0, F + DRUM.h / 2, 0, DRUM.r0 * 1.45, DRUM.h, DRUM.r0 * 1.45);
  for (const h of [0.35, 7, 14]) b.cylinder('lime_plaster', 0, F + h, 0, drumR(h) + 0.12, drumR(h) + 0.14, 0.32, 14);
  b.box('raw_timber', 0, F + 1.25, drumR(1.2) - 0.02, 1.3, 2.5, 0.12);
  b.box('lime_plaster', 0, F + 2.6, drumR(2.6) + 0.02, 1.7, 0.22, 0.2);
  b.box('window', 0, F + 3.1, drumR(3.1) + 0.04, 0.5, 0.36, 0.06);
  for (const [h, a] of [[5, 2.1], [9.5, -1.4], [12, 0.6], [16.5, 3.0]] as const) {
    const r = drumR(h) - 0.02;
    b.box('window', Math.sin(a) * r, F + h, Math.cos(a) * r, 0.36, 1.1, 0.1, { y: a });
  }

  // --- The gallery on its brackets, railed. ---
  const G = F + DRUM.h;
  b.cylinder('raw_timber', 0, G + 0.12, 0, GALLERY, GALLERY, 0.24, 16);
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * Math.PI * 2 + 0.2, r = drumR(DRUM.h - 1.4) + 0.6;
    b.box('raw_timber', Math.sin(a) * r, G - 0.8, Math.cos(a) * r, 0.16, 1.9, 0.16, { y: a, x: 0.6 });
  }
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2, r = GALLERY - 0.12;
    b.box('raw_timber', Math.sin(a) * r, G + 0.75, Math.cos(a) * r, 0.1, 1.05, 0.1);
    const a2 = a + Math.PI / 16, chord = 2 * r * Math.sin(Math.PI / 16);
    b.box('raw_timber', Math.sin(a2) * r * Math.cos(Math.PI / 16), G + 1.25, Math.cos(a2) * r * Math.cos(Math.PI / 16), chord + 0.06, 0.08, 0.08, { y: a2 + Math.PI / 2 });
  }

  // --- The cap: a short drum, the steep charcoal roof and its mast. ---
  b.cylinder('lime_plaster', 0, G + 1.6, 0, DRUM.r1 - 0.2, DRUM.r1 - 0.1, 3, 14);
  b.cylinder('roof_tile_charcoal', 0, G + 5.4, 0, 0.15, DRUM.r1 + 0.7, 4.6, 14);
  b.cylinder('raw_timber', 0, G + 9, 0, 0.05, 0.07, 2.8, 6);
  b.at(t.x, t.z, t.yaw, 0);
  // The streamer flies away from the sails, downwind.
  b.box('sail_cloth', 0, G + 9.9, -1.6, 0.04, 0.35, 3.1, { x: -0.25 });

  // --- The sails, on a hub over the front, two with their cloth set, two bare. ---
  const hubY = F + HUB.y, hubZ = HUB.z;
  // The axle runs out of the cap over the gallery's rail.
  b.box('raw_timber', 0, hubY, (DRUM.r1 + hubZ) / 2 - 0.2, 0.36, 0.36, hubZ - DRUM.r1 + 0.6);
  b.cylinder('raw_timber', 0, hubY, hubZ + 0.25, 0.45, 0.45, 0.5, 8);
  const turn = rand() * Math.PI / 2;
  for (let v = 0; v < 4; v++) {
    const th = turn + (v * Math.PI) / 2, sx = Math.sin(th), sy = Math.cos(th);
    b.box('raw_timber', sx * SAIL / 2, hubY + sy * SAIL / 2, hubZ + 0.35, 0.24, SAIL, 0.14, { z: -th });
    // The lattice the cloth is laced to, and the cloth itself on the sails that are set.
    for (let k = 1; k <= 4; k++) {
      const r = 1.2 + k * 1.75;
      b.box('raw_timber', sx * r + sy * 0.75, hubY + sy * r - sx * 0.75, hubZ + 0.38, 1.6, 0.07, 0.07, { z: -th });
    }
    if (v % 2 === 0) b.box('sail_cloth', sx * (SAIL / 2 + 0.5) + sy * 0.75, hubY + sy * (SAIL / 2 + 0.5) - sx * 0.75, hubZ + 0.42, 1.5, SAIL - 1.4, 0.04, { z: -th });
  }

  // --- Streamer lines from the gallery down to stakes on the fell, little flags along them. ---
  for (let k = 0; k < 4; k++) {
    const a = door + Math.PI / 4 + (k * Math.PI) / 2;
    const top = { x: Math.sin(a) * (GALLERY - 0.1), y: G + 1.2, z: Math.cos(a) * (GALLERY - 0.1) };
    const R = 14 + rand() * 2;
    const sx = t.x + Math.sin(a) * R, sz = t.z + Math.cos(a) * R, sy = worldGround(sx, sz).y + 0.6;
    b.at(t.x, t.z, a, 0);
    const run = R - (GALLERY - 0.1), drop = top.y - sy, len = Math.hypot(run, drop), pitch = Math.atan2(drop, run);
    b.box(ROPE, 0, (top.y + sy) / 2, (GALLERY - 0.1 + R) / 2, 0.04, 0.04, len, { x: pitch });
    b.box('raw_timber', 0, sy - 0.2, R, 0.14, 1.0, 0.14);
    for (let f = 1; f <= 6; f++) {
      const s = f / 7, fz = GALLERY - 0.1 + run * s, fy = top.y - drop * s;
      const cloth: Bucket = (f + k) % 2 ? 'sail_cloth' : 'indigo_cloth';
      b.box(cloth, 0, fy - 0.28, fz, 0.03, 0.5, 0.36);
    }
  }
  b.at(0, 0, 0);

  // --- The keeper's hut and woodpile on the high side, the keeper at the door. ---
  const side = door + (rand() < 0.5 ? 1 : -1) * (Math.PI / 2);
  const hx = t.x + Math.sin(side) * 11.5, hz = t.z + Math.cos(side) * 11.5;
  const hutYaw = Math.atan2(t.x - hx, t.z - hz);
  let hutHigh = -Infinity;
  for (const [u, v] of [[-2.6, -2.4], [2.6, -2.4], [-2.6, 2.4], [2.6, 2.4], [0, 0]] as const) {
    const c = Math.cos(hutYaw), s = Math.sin(hutYaw);
    hutHigh = Math.max(hutHigh, worldGround(hx + u * c + v * s, hz - u * s + v * c).y);
  }
  townHouse(b, { x: hx, z: hz, y: hutHigh, yaw: hutYaw, w: 5, d: 4.5, floors: 1, rank: 'common', lantern: true, footing: 3, weeds: true }, rand);
  b.at(0, 0, 0);
  const toward = side > door ? -0.5 : 0.5, wx = t.x + Math.sin(side + toward) * 9, wz = t.z + Math.cos(side + toward) * 9;
  b.at(0, 0, 0, worldGround(wx, wz).y);
  timberStack(b, wx, wz, side, rand);
  b.at(0, 0, 0);
  b.post('keeper', t.x + Math.sin(door) * (PLINTH + 0.4), t.z + Math.cos(door) * (PLINTH + 0.4), door, F - 0.4);

  // --- The keeper's sheep, grazing the fell below the tower where it is gentle enough. ---
  const placed: Array<[number, number]> = [];
  const n = 3 + Math.floor(rand() * 4);
  for (let tries = 0; placed.length < n && tries < n * 12; tries++) {
    const a = door + Math.PI + (rand() - 0.5) * 2.4, r = 19 + rand() * 9;
    const x = t.x + Math.sin(a) * r, z = t.z + Math.cos(a) * r, g = worldGround(x, z);
    if (g.water !== null || Math.abs(worldGround(x + 1.5, z).y - g.y) > 0.9 || Math.abs(worldGround(x, z + 1.5).y - g.y) > 0.9) continue;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING.sheep + 0.5)) continue;
    placed.push([x, z]);
    beast(b, 'sheep', x, z, rand() * Math.PI * 2, g.y, rand);
  }
}

/**
 * Every gale tower as it reads from afar, for the open world's far view: the drum, its cap and its sails as plain
 * shapes, each a hand's breadth inside the near build so the two never fight where both are drawn.
 */
export function buildFarWindTowers(b: WorldBuilder, towers: readonly WindTower[]): void {
  for (const t of towers) {
    const F = t.y + 0.4, G = F + DRUM.h;
    b.at(t.x, t.z, t.yaw, 0);
    b.cylinder('pale_stone', 0, F + DRUM.h / 2, 0, DRUM.r1 - 0.12, DRUM.r0 - 0.12, DRUM.h, 10);
    b.cylinder('raw_timber', 0, G + 0.12, 0, GALLERY - 0.15, GALLERY - 0.15, 0.2, 10);
    b.cylinder('roof_tile_charcoal', 0, G + 5.3, 0, 0.1, DRUM.r1 + 0.55, 4.5, 10);
    const hubY = F + HUB.y, hubZ = HUB.z;
    // The same turn as the near sails (the first draw from the tower's seed), a little behind them.
    const turn = seeded(t.seed)() * Math.PI / 2;
    for (let v = 0; v < 2; v++) b.box('lime_plaster', 0, hubY, hubZ + 0.2, 1.2, SAIL * 2 - 0.6, 0.05, { z: -(turn + (v * Math.PI) / 2) });
  }
  b.at(0, 0, 0);
}
