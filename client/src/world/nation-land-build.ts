import { seeded, type WorldBuilder } from './builder.js';
import { HOME_EXIT } from '../../../shared/src/world/atlas/ground.js';
import { landGround, landHeight, landMask, settlementY, type LandSettlement, type NationLand, type RoadSample } from '../../../shared/src/world/home/nation-lands.js';
import type { Surface } from './materials.js';
import { roof } from './roofs.js';
import { brazier, compoundWall, hall, marketStall, noticeBoard, townHouse, well, withHouseForm, type Rank } from './style-kit.js';
import { lampPost, lanternString, paperLantern, parkedCart, sack } from './street.js';
import { planter } from './walls.js';
import { NATION_SWAP, nationHouseForm } from './nation-style.js';
import { beast, LAND_STOCK, STOCK_SPACING, type Stock } from './livestock.js';

/**
 * What stands on a nation's land, raised into the walled-town builder: bridges where the roads cross water and
 * gorges, every settlement built to its kind from the same kit as the towns (houses, halls, stalls, walls, lamps),
 * waystones and lanterns along the roads, trees and brush over the open ground, the walls of air at the land's edge,
 * and people at work everywhere: keepers, healers, millers, miners, herders, the Lord's soldiers at the forts and on
 * the roads near them, travellers and carters at the waystones (docs/LORE.md, "The nations").
 */

const EAST = Math.PI / 2;

export interface Kit {
  wall: Surface; band: Surface; timber: Surface; cloth: Surface; stone: Surface;
  tile: 'roof_tile_red' | 'roof_tile_charcoal';
  ranks: Rank[];
}

export const KITS: Record<NationLand['nation'], Kit> = {
  AQUES: { wall: 'ashlar_stone_blocks', band: 'indigo_cloth', timber: 'raw_timber', cloth: 'indigo_cloth', stone: 'worn_flagstones', tile: 'roof_tile_charcoal', ranks: ['common', 'merchant', 'common'] },
  TERRA: { wall: 'basalt_rock_face', band: 'terracotta', timber: 'charred_timber_beams', cloth: 'terracotta', stone: 'ashlar_stone_blocks', tile: 'roof_tile_red', ranks: ['common', 'merchant', 'guild'] },
  AURA: { wall: 'pale_stone', band: 'lime_plaster', timber: 'raw_timber', cloth: 'indigo_cloth', stone: 'pale_stone', tile: 'roof_tile_charcoal', ranks: ['common', 'merchant', 'common'] },
};

// --- Bridges ------------------------------------------------------------------------------------------------------

/** A deck over every run of bridge samples on a road: planked or stone by nation, railed, on piers to the ground. */
function bridges(b: WorldBuilder, land: NationLand, kit: Kit): void {
  const g = landGround(land);
  for (const r of land.roads) {
    const line = g.profiles.get(r.id);
    if (!line) continue;
    const w = (r.track ? r.width * 0.75 : r.width) + 0.6;
    if (land.nation === 'AURA') {
      // The heights cross their gorges on rope bridges (docs/LORE.md): one bridge to each run of spans.
      let run: RoadSample[] = [];
      for (let i = 0; i < line.length - 1; i++) {
        const a = line[i]!, c = line[i + 1]!;
        if (a.bridge || c.bridge) { if (!run.length) run.push(a); run.push(c); continue; }
        if (run.length) { ropeBridge(b, land, run, w, kit); run = []; }
      }
      if (run.length) ropeBridge(b, land, run, w, kit);
      continue;
    }
    for (let i = 0; i < line.length - 1; i++) {
      const a = line[i]!, c = line[i + 1]!;
      if (!a.bridge && !c.bridge) continue;
      span(b, land, a, c, w, kit, i);
    }
  }
}

/** Hemp: the ropes and lashings of the heights' bridges. */
const ROPE: Surface = 'ochre_cloth';

/**
 * A rope bridge over a gorge, with no piers down into it. Each end has two anchor posts on stone footings, stayed
 * back to stakes in the ground. Hand ropes sag from the post tops to the middle, with a knee rope under each and
 * hangers down to the deck's edge. The deck is slats laid across two stringers, gaps between them showing the drop.
 * It walks like any other bridge: a solid deck, solid sides.
 */
function ropeBridge(b: WorldBuilder, land: NationLand, run: RoadSample[], w: number, kit: Kit): void {
  const total = run[run.length - 1]!.d - run[0]!.d || 1;
  const hand = (p: RoadSample): number => { const s = (p.d - run[0]!.d) / total; return 1.85 - 0.8 * 4 * s * (1 - s); };
  for (let i = 0; i < run.length - 1; i++) {
    const a = run[i]!, c = run[i + 1]!;
    const len = Math.hypot(c.x - a.x, c.z - a.z) + 0.2;
    const yaw = Math.atan2(c.x - a.x, c.z - a.z);
    const y = (a.y + c.y) / 2, rise = c.y - a.y, pitch = -Math.atan2(rise, len);
    b.at((a.x + c.x) / 2, (a.z + c.z) / 2, yaw);
    b.solidTilted(0, y - 0.12, 0, w, 0.3, len, pitch);
    for (const side of [-1, 1]) b.solidTilted(side * (w / 2 - 0.1), y + 0.6, 0, 0.2, 1.2, len, pitch);
    // Stringers, then slats across them a hand's width apart.
    for (const side of [-1, 1]) b.box(kit.timber, side * (w / 2 - 0.35), y - 0.2, 0, 0.14, 0.14, len, { x: pitch });
    const slats = Math.max(1, Math.round(len / 0.42));
    for (let k = 0; k < slats; k++) {
      const z = -len / 2 + (k + 0.5) * (len / slats);
      b.box(kit.timber, 0, y + (z / len) * rise - 0.06, z, w - 0.1, 0.07, 0.3);
    }
    // Hand ropes sagging along the run, knee ropes, and a hanger from each at the sample.
    const ha = a.y + hand(a), hc = c.y + hand(c);
    const handPitch = -Math.atan2(hc - ha, len);
    for (const side of [-1, 1]) {
      const x = side * (w / 2 - 0.05);
      b.box(ROPE, x, (ha + hc) / 2, 0, 0.06, 0.06, Math.hypot(len, hc - ha), { x: handPitch });
      b.box(ROPE, x, y + 0.6, 0, 0.04, 0.04, len, { x: pitch });
      b.box(ROPE, x, (a.y + ha) / 2, -len / 2, 0.04, ha - a.y, 0.04);
    }
    b.at(0, 0, 0);
  }
  // The anchor posts at each end, footed in stone on the ground, stayed back to a stake.
  for (const [end, next] of [[run[0]!, run[1]!], [run[run.length - 1]!, run[run.length - 2]!]] as const) {
    const yaw = Math.atan2(end.x - next.x, end.z - next.z);
    b.at(end.x, end.z, yaw);
    const ground = Math.min(end.y, landHeight(land, end.x, end.z)), top = end.y + 2.4;
    for (const side of [-1, 1]) {
      const x = side * (w / 2 + 0.15);
      b.box(kit.stone, x, (ground - 0.3 + end.y + 0.6) / 2, 0, 0.9, end.y - ground + 0.9, 0.9);
      b.cylinder(kit.timber, x, (ground + top) / 2, 0, 0.17, 0.22, top - ground, 8);
      b.solid(x, (ground + top) / 2, 0, 0.5, top - ground, 0.5);
      b.box(kit.timber, x, top + 0.08, 0, 0.5, 0.16, 0.5);
      // A stay down and back to a stake three metres behind the post.
      const stakeY = landHeight(land, end.x + Math.sin(yaw) * 3, end.z + Math.cos(yaw) * 3);
      const drop = top - 0.2 - (stakeY + 0.3), run3 = 3;
      b.box(ROPE, x, (top - 0.2 + stakeY + 0.3) / 2, run3 / 2, 0.05, 0.05, Math.hypot(run3, drop), { x: Math.atan2(drop, run3) });
      b.box(kit.timber, x, stakeY + 0.25, run3, 0.14, 0.7, 0.14);
    }
    b.box(kit.timber, 0, top + 0.05, 0, w + 0.8, 0.18, 0.22);
    b.at(0, 0, 0);
  }
}

function span(b: WorldBuilder, land: NationLand, a: RoadSample, c: RoadSample, w: number, kit: Kit, i: number): void {
  const len = Math.hypot(c.x - a.x, c.z - a.z) + 0.2;
  const yaw = Math.atan2(c.x - a.x, c.z - a.z);
  const y = (a.y + c.y) / 2, pitch = -Math.atan2(c.y - a.y, len);
  const deck: Surface = land.nation === 'TERRA' ? 'ashlar_stone_blocks' : kit.timber;
  b.at((a.x + c.x) / 2, (a.z + c.z) / 2, yaw);
  b.box(deck, 0, y - 0.12, 0, w, 0.3, len, { x: pitch });
  b.solidTilted(0, y - 0.12, 0, w, 0.3, len, pitch);
  for (const side of [-1, 1]) {
    b.box(kit.timber, side * (w / 2 - 0.1), y + 0.95, 0, 0.12, 0.1, len, { x: pitch });
    b.box(kit.timber, side * (w / 2 - 0.1), y + 0.5, 0, 0.08, 0.08, len, { x: pitch });
    b.solidTilted(side * (w / 2 - 0.1), y + 0.6, 0, 0.2, 1.2, len, pitch);
    if (i % 2 === 0) b.box(kit.timber, side * (w / 2 - 0.1), y + 0.45, -len / 2, 0.16, 1.1, 0.16);
  }
  b.at(0, 0, 0);
  // A pier down to the ground every other sample where the deck stands well clear of it.
  const ground = landHeight(land, a.x, a.z);
  if (i % 2 === 0 && a.y - ground > 1.4) {
    const h = a.y - ground + 1;
    b.at(a.x, a.z, yaw);
    if (land.nation === 'TERRA') b.box('ashlar_stone_blocks', 0, ground - 0.5 + h / 2, 0, w * 0.7, h, 1.4);
    else for (const side of [-1, 1]) b.cylinder(kit.timber, side * (w / 2 - 0.4), ground - 0.5 + h / 2, 0, 0.2, 0.24, h, 8);
    b.at(0, 0, 0);
  }
}

// --- Settlements --------------------------------------------------------------------------------------------------

/** Houses round the settlement's heart, fronts in, the way along `yaw` left open as the road in. */
function ring(b: WorldBuilder, kit: Kit, rand: () => number, n: number, radius: number, y: number, opts: { shop?: number; gap?: number } = {}): void {
  const gap = opts.gap ?? 0.5;
  for (let k = 0; k < n; k++) {
    const t = gap + (k + 0.5) * (Math.PI * 2 - 2 * gap) / n;
    const x = Math.sin(t) * radius, z = Math.cos(t) * radius;
    const w = 6 + rand() * 2.2, d = 6 + rand() * 1.4;
    townHouse(b, {
      x, z, y, yaw: t + Math.PI, w, d, floors: rand() < 0.55 ? 2 : 1, rank: kit.ranks[k % kit.ranks.length]!,
      shop: k < (opts.shop ?? 1), awning: k < (opts.shop ?? 1), lantern: true, footing: 1.2, balcony: rand() < 0.4,
      weeds: rand() < 0.6, wares: k >= (opts.shop ?? 1) && rand() < 0.3,
    }, rand);
    b.at(0, 0, 0);
  }
}

/** A paved heart: flags, a well, a lamp or two, people about it. */
function heart(b: WorldBuilder, kit: Kit, rand: () => number, r: number, y: number): void {
  b.at(0, 0, 0, y);
  b.cylinder(kit.stone, 0, 0.02, 0, r, r, 0.06, 32);
  well(b, 0, 0, y);
  lampPost(b, r - 1.5, 0, y, -EAST);
  lampPost(b, -r + 1.5, 0, y, EAST);
  b.at(0, 0, 0);
  b.post('household', 2.4, 1.5, -2.2, y);
  b.post('household', -2, -2.4, 0.6, y);
  void rand;
}

function harbour(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  heart(b, kit, rand, 9, y);
  ring(b, kit, rand, 10, 22, y, { shop: 3 });
  // The quay and a long pier out behind the houses, boats moored along it, nets and fish crates, a crew at work.
  b.at(0, -38, 0, y);
  b.box('ashlar_stone_blocks', 0, -0.2, 0, 40, 0.6, 6);
  b.solid(0, -0.2, 0, 40, 0.6, 6);
  b.box(kit.timber, 0, 0.12, -20, 5, 0.2, 36);
  b.solid(0, 0.02, -20, 5, 0.3, 36);
  for (let z = -3; z > -38; z -= 4) for (const sx of [-2.3, 2.3]) b.cylinder(kit.timber, sx, -0.9, z, 0.16, 0.18, 2.4, 8);
  for (let k = 0; k < 5; k++) {
    const side = k % 2 ? 1 : -1, z = -8 - k * 6;
    b.inside(side * 4.6, z, 0.08 * side, -0.4, () => {
      b.box(kit.timber, 0, 0, 0, 1.8, 0.5, 6);
      b.box(kit.timber, 0, 0.3, 0, 1.4, 0.1, 0.3);
      if (k % 2 === 0) { b.cylinder(kit.timber, 0, 2.2, 0.6, 0.07, 0.09, 4.2, 6); b.box(kit.cloth, 0, 2.6, 1.2, 0.04, 2.6, 1.6); }
    });
    b.post('crew', side * 1.4, z + 1.2, side * EAST);
  }
  for (const x of [-14, -7, 7, 14]) { b.box('charred_timber_beams', x, 0.5, 1.6, 1.2, 0.9, 0.9); b.solid(x, 0.5, 1.6, 1.2, 0.9, 0.9); }
  b.post('porter', -10, 0.6, Math.PI);
  b.post('porter', 10, 0.4, Math.PI);
  b.post('keeper', 0, 2.6, Math.PI);
  b.at(0, 0, 0);
}

function village(b: WorldBuilder, kit: Kit, rand: () => number, y: number, s: LandSettlement): void {
  heart(b, kit, rand, 8, y);
  ring(b, kit, rand, 9, 20, y, { shop: 2 });
  ring(b, kit, rand, 12, 34, y, { shop: 0, gap: 0.35 });
  marketStall(b, 5, 6, y, -2.3, rand, kit.cloth);
  b.at(0, 0, 0);
  b.post('keeper', 5.9, 7.1, 0.8, y);
  noticeBoard(b, -6, 7, y, 2.4, rand);
  b.at(0, 0, 0);
  for (let k = 0; k < 6; k++) b.plant(rand() < 0.5 ? 'maple' : 'ginkgo', Math.sin(k * 1.1) * 44, Math.cos(k * 1.1) * 44, 0.9 + rand() * 0.4, y);
  // The delta's villages stand on posts over the reeds: a boardwalk ring round the houses.
  if (s.id === 'reedholm') {
    b.cylinder(kit.timber, 0, y + 0.15, 0, 27.5, 27.5, 0.12, 48, true);
  }
}

function mill(b: WorldBuilder, kit: Kit, rand: () => number, y: number, land: NationLand): void {
  heart(b, kit, rand, 7, y);
  // The mill house, big, its wheel turning in the race beside it; sacks stacked at the door; the millers.
  hall(b, 0, -16, y, 0, 14, 10, 0.6, rand);
  b.at(0, 0, 0);
  b.inside(9.5, -16, EAST, y, () => {
    b.cylinder(kit.timber, 0, 3, 0, 3.2, 3.2, 1.0, 20);
    for (let k = 0; k < 12; k++) b.box(kit.timber, 0, 3, 0, 0.9, 6.6, 0.12, { x: (k * Math.PI) / 12 });
    b.solid(0, 3, 0, 1.2, 6.6, 6.6);
  });
  for (let k = 0; k < 6; k++) sack(b, -4 + k * 0.6, -9.6, y, rand);
  b.at(0, 0, 0);
  b.post('smith', -2, -9.4, 0, y);
  b.post('porter', 3, -8, 0.4, y);
  b.post('porter', -6, -6, 0.9, y);
  parkedCart(b, 6, -6, y, 0.4, rand);
  ring(b, kit, rand, 5, 22, y, { shop: 1 });
  void land;
}

function infirmary(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // The healers' house: a hall with two wings round a herb court, beds in the shade, healers among them.
  b.at(0, 0, 0, y);
  b.box(kit.stone, 0, 0.03, -4, 30, 0.06, 22);
  b.at(0, 0, 0);
  hall(b, 0, -16, y, 0, 16, 10, 0.8, rand);
  b.box(kit.cloth, 0, y + 4.6, -10.6, 3, 0.9, 0.04);
  b.at(0, 0, 0);
  townHouse(b, { x: -14, z: -2, y, yaw: EAST, w: 12, d: 7, floors: 2, rank: 'merchant', lantern: true, balcony: true, footing: 1 }, rand);
  b.at(0, 0, 0);
  townHouse(b, { x: 14, z: -2, y, yaw: -EAST, w: 12, d: 7, floors: 2, rank: 'merchant', lantern: true, balcony: true, footing: 1 }, rand);
  b.at(0, 0, 0);
  for (const [x, z] of [[-5, -4], [5, -4], [-5, 4], [5, 4], [0, 0]] as const) planter(b, x, y, z, 0.8, rand);
  // Cots under awnings along the court, patients on them, healers going between.
  for (let k = 0; k < 4; k++) {
    const x = -7 + k * 4.6;
    b.at(x, -8.5, 0, y);
    b.box(kit.timber, 0, 0.35, 0, 0.9, 0.12, 2);
    b.box('lime_plaster', 0, 0.45, 0, 0.85, 0.08, 1.9);
    for (const sx of [-0.4, 0.4]) for (const sz of [-0.9, 0.9]) b.box(kit.timber, sx, 0.15, sz, 0.06, 0.3, 0.06);
    b.solid(0, 0.3, 0, 0.9, 0.6, 2);
    b.at(0, 0, 0);
    b.post('household', x + 0.9, -8.5, -EAST, y);
  }
  for (const [x, z, f] of [[-3, -6, 0], [3, -5, Math.PI], [-8, 2, EAST], [8, 2, -EAST], [0, 6, Math.PI]] as const) b.post('keeper', x, z, f, y);
  paperLantern(b, -9, y + 2.6, -7.5, 0.26);
  paperLantern(b, 9, y + 2.6, -7.5, 0.26);
  lampPost(b, -4, 10, y, Math.PI);
  lampPost(b, 4, 10, y, Math.PI);
}

/** The Lord's fort: a walled square with corner towers, a gate toward the road, barracks, the garrison in uniform. */
function fort(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  const h = 26;
  for (const [x0, z0, x1, z1] of [[-h, -h, h, -h], [h, -h, h, h], [-h, -h, -h, h], [-h, h, -4, h], [4, h, h, h]] as const) compoundWall(b, x0, z0, x1, z1, y, 6, 'common');
  b.at(0, 0, 0);
  for (const [x, z] of [[-h, -h], [h, -h], [-h, h], [h, h]] as const) {
    b.at(x, z, 0, y);
    b.box('basalt_rock_face', 0, 5, 0, 6, 10, 6);
    b.box('blackened_rusted_iron', 0, 10.2, 0, 6.4, 0.4, 6.4);
    b.solid(0, 5, 0, 6, 10, 6);
    roof(b, { w: 6.6, d: 6.6, base: 10.4, pitch: 0.6, overhang: 0.6, curve: 0.2, cornerLift: 0.2, gableRatio: 0.5, tile: 'roof_tile_charcoal', trim: false }, rand);
    b.at(0, 0, 0);
  }
  hall(b, 0, -12, y, 0, 18, 9, 0.6, rand);
  b.at(0, 0, 0);
  // The ear seal over the gate, the Lord's banners, braziers, a weapon rack and the parade ground.
  b.at(0, h, 0, y);
  b.box('gold_trim', 0, 7.2, 0.2, 1.6, 1.6, 0.06);
  for (const sx of [-3.2, 3.2]) { b.box('red_lacquer', sx, 5, 0.3, 1.1, 3.2, 0.04); b.box('basalt_rock_face', sx, 3.5, 0, 1.4, 7, 1.4); b.solid(sx, 3.5, 0, 1.4, 7, 1.4); }
  b.at(0, 0, 0);
  for (const [x, z] of [[-6, 10], [6, 10], [-10, -4], [10, -4]] as const) brazier(b, x, z, y);
  b.at(0, 0, 0);
  for (const [x, z, f] of [[-2.5, h + 1.5, 0], [2.5, h + 1.5, 0], [0, 4, 0], [-8, 2, Math.PI / 4], [8, 2, -Math.PI / 4], [-4, -6, Math.PI],
    [4, -6, Math.PI], [-18, 14, EAST], [18, 14, -EAST], [0, 16, 0]] as const) b.post('sentry', x, z, f, y, 'always');
  for (const x of [-14, -10, 10, 14]) { b.box('charred_timber_beams', x, y + 0.4, 18, 1.0, 0.8, 1.0); b.solid(x, y + 0.4, 18, 1, 0.8, 1); }
}

function shrine(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // A ring of standing pillars round an open floor (the shrine itself stands at the centre), braziers at the
  // four quarters, a keeper and pilgrims.
  b.at(0, 0, 0, y);
  b.cylinder(kit.stone, 0, 0.04, 0, 13, 13, 0.08, 40);
  b.cylinder('basalt_cobblestone', 0, 0.06, 0, 13.6, 13.6, 0.05, 40);
  for (let k = 0; k < 10; k++) {
    const t = (k / 10) * Math.PI * 2;
    b.column(Math.sin(t) * 11, Math.cos(t) * 11, 3.6 + rand() * 1.2, 0.34, { mat: kit.stone, baseMat: 'ashlar_stone_blocks' });
  }
  b.at(0, 0, 0);
  for (const [x, z] of [[0, 15], [0, -15], [15, 0], [-15, 0]] as const) brazier(b, x, z, y);
  b.at(0, 0, 0);
  b.post('keeper', 3, 13.5, Math.PI, y);
  b.post('household', -6, 14, Math.PI - 0.4, y);
  b.post('household', 7, -13, 0.3, y);
  townHouse(b, { x: 0, z: 22, y, yaw: Math.PI, w: 7, d: 6, floors: 1, rank: 'common', lantern: true, footing: 1.2 }, rand);
  b.at(0, 0, 0);
}

function ruin(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // Broken walls of something from before the Edict, fallen pillars, a sunken stair; nobody lives here.
  for (let k = 0; k < 14; k++) {
    const t = rand() * Math.PI * 2, r = 6 + rand() * 22, len = 3 + rand() * 7, hgt = 0.6 + rand() * 3.4;
    b.at(Math.sin(t) * r, Math.cos(t) * r, rand() * Math.PI, y);
    b.box(rand() < 0.5 ? kit.wall : 'basalt_rock_face', 0, hgt / 2 - 0.3, 0, 0.9, hgt, len, { x: (rand() - 0.5) * 0.12 });
    b.solid(0, hgt / 2 - 0.3, 0, 0.9, hgt, len);
  }
  for (let k = 0; k < 6; k++) {
    b.at((rand() - 0.5) * 30, (rand() - 0.5) * 30, rand() * Math.PI, y);
    b.cylinder(kit.stone, 0, 0.3, 0, 0.4, 0.4, 0.6, 10);
    b.box(kit.stone, 0, 0.3, 1.8, 0.7, 0.7, 3.4);
    b.solid(0, 0.3, 1.8, 0.7, 0.7, 3.4);
  }
  b.at(0, 0, 0, y);
  b.box('basalt_rock_face', 0, -0.6, 0, 6, 1.2, 6);
  b.box('ash_cinder_ground', 0, 0.02, 0, 3, 0.04, 3);
  b.at(0, 0, 0);
  for (let k = 0; k < 10; k++) b.plant('weed', (rand() - 0.5) * 40, (rand() - 0.5) * 40, 1.2, y);
}

function mine(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // A rock face with the mine's mouth in it, timbered; ore carts on rails; spoil heaps; miners and carters.
  b.at(0, -18, 0, y);
  b.box('basalt_rock_face', 0, 7, -6, 40, 16, 12);
  b.solid(0, 7, -6, 40, 16, 12);
  b.box('ash_cinder_ground', 0, 2, 0.05, 4.4, 4, 0.1);
  for (const sx of [-2.4, 2.4]) { b.box(kit.timber, sx, 2.1, 0.3, 0.35, 4.2, 0.35); b.solid(sx, 2.1, 0.3, 0.4, 4.2, 0.4); }
  b.box(kit.timber, 0, 4.3, 0.3, 5.6, 0.4, 0.4);
  for (const sx of [-0.6, 0.6]) b.box('blackened_rusted_iron', sx, 0.05, 10, 0.08, 0.06, 20);
  b.at(0, 0, 0);
  for (const z of [-8, -4]) parkedCart(b, 0, z, y, 0, rand);
  for (const [x, z] of [[-12, -10], [12, -12]] as const) b.cylinder('basalt_cobblestone', x, y + 1.2, z, 1.2, 5, 2.4, 10);
  b.post('smith', -1.8, -16, Math.PI, y);
  b.post('smith', 2, -14, Math.PI, y);
  b.post('porter', 2, -5, 0, y);
  b.post('porter', -4, -2, 0.6, y);
  heart(b, kit, rand, 7, y);
  ring(b, kit, rand, 6, 20, y, { shop: 1, gap: 1.1 });
}

function serai(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // A walled caravan yard: rooms round the walls, stalls in the court, carts and pack loads, traders and porters.
  const h = 22;
  for (const [x0, z0, x1, z1] of [[-h, -h, h, -h], [-h, -h, -h, h], [h, -h, h, h], [-h, h, -4, h], [4, h, h, h]] as const) compoundWall(b, x0, z0, x1, z1, y, 4.5, 'merchant');
  b.at(0, 0, 0);
  for (let k = 0; k < 5; k++) {
    townHouse(b, { x: -14 + k * 7, z: -h + 4.5, y, yaw: 0, w: 6.4, d: 6, floors: 1, rank: 'merchant', shop: k % 2 === 0, awning: true, lantern: true, footing: 1 }, rand);
    b.at(0, 0, 0);
  }
  for (let k = 0; k < 4; k++) { marketStall(b, -9 + k * 6, 2, y, Math.PI, rand, kit.cloth); b.at(0, 0, 0); b.post('keeper', -9 + k * 6, 3.4, Math.PI, y); }
  well(b, 0, 10, y);
  b.at(0, 0, 0);
  for (const [x, z, f] of [[-14, 12, 0.4], [14, 12, -0.4], [-6, 14, 0], [6, 8, 2.8]] as const) b.post('porter', x, z, f, y);
  parkedCart(b, -16, 6, y, 0.3, rand);
  parkedCart(b, 16, 4, y, -0.3, rand);
  b.at(0, 0, 0);
  lanternString(b, [-h + 1, y + 4, 0], [h - 1, y + 4, 0], 10);
}

function cliffs(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // Houses cut into a cliff: a rock wall behind, fronts set into it in two tiers with a stair between.
  b.at(0, -20, 0, y);
  b.box('basalt_rock_face', 0, 12, -8, 60, 26, 16);
  b.solid(0, 12, -8, 60, 26, 16);
  b.at(0, 0, 0);
  for (let k = 0; k < 6; k++) {
    townHouse(b, { x: -20 + k * 8, z: -16, y, yaw: 0, w: 7, d: 7, floors: 2, rank: kit.ranks[k % 3]!, shop: k === 2, lantern: true, footing: 1, balcony: k % 2 === 0 }, rand);
    b.at(0, 0, 0);
  }
  b.at(0, -20, 0, y);
  b.box(kit.stone, 0, 6, 1.4, 48, 0.4, 3);
  b.solid(0, 6, 1.4, 48, 0.4, 3);
  b.at(0, 0, 0);
  for (let k = 0; k < 5; k++) {
    b.at(-16 + k * 8, -21, 0, y + 6.2);
    b.box(kit.wall, 0, 1.6, 0, 6, 3.2, 0.3);
    b.box('window', 0, 1.8, 0.17, 1, 1.1, 0.03);
    b.box(kit.timber, -1.8, 1.1, 0.18, 1, 2.2, 0.03);
    b.at(0, 0, 0);
  }
  heart(b, kit, rand, 7, y);
  ring(b, kit, rand, 4, 18, y, { shop: 1, gap: 2.2 });
}

function granary(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  for (const [x, z] of [[-12, -10], [12, -10]] as const) { hall(b, x, z, y, 0, 12, 8, 0.8, rand); b.at(0, 0, 0); }
  for (let k = 0; k < 14; k++) sack(b, -6 + (k % 7) * 0.7, -2 + Math.floor(k / 7) * 0.7, y, rand);
  b.at(0, 0, 0);
  for (const [x, z, f] of [[-4, 0, 0.4], [4, -1, -0.4], [0, 4, Math.PI]] as const) b.post('porter', x, z, f, y);
  b.post('keeper', 0, -4, 0, y);
  parkedCart(b, 7, 3, y, 0.5, rand);
  heart(b, kit, rand, 6, y + 0);
  ring(b, kit, rand, 6, 24, y, { shop: 1, gap: 1.0 });
}

function eyrie(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // A tall watch tower with a gallery, platforms for the gulls' keepers, cottages round its foot.
  b.at(0, 0, 0, y);
  b.cylinder(kit.wall, 0, 9, 0, 3.4, 4.2, 18, 14);
  b.cylinder('lime_plaster', 0, 18.6, 0, 5.4, 5.4, 0.4, 14);
  b.cylinder('roof_tile_charcoal', 0, 21, 0, 0.3, 5, 3.2, 14);
  b.solid(0, 9, 0, 7, 18, 7);
  b.at(0, 0, 0);
  b.light(0, y + 19.5, 0, 0xfff0d0, 3, 24, 0.1);
  b.post('keeper', 0, 6, 0, y);
  heart(b, kit, rand, 6, y);
  ring(b, kit, rand, 7, 18, y, { shop: 1 });
}

function windmills(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  for (let k = 0; k < 4; k++) {
    const t = (k / 4) * Math.PI * 2 + 0.4, x = Math.sin(t) * 26, z = Math.cos(t) * 26;
    b.at(x, z, t + Math.PI, y);
    b.cylinder(kit.wall, 0, 5, 0, 2.2, 3.2, 10, 12);
    b.cylinder('roof_tile_charcoal', 0, 11, 0, 0.3, 2.8, 2, 12);
    b.solid(0, 5, 0, 5, 10, 5);
    for (let v = 0; v < 4; v++) b.box('lime_plaster', 0, 9, 3.4, 1.2, 12, 0.08, { z: (v * Math.PI) / 2 + rand() * 0.3 });
    b.at(0, 0, 0);
    b.post('smith', x * 0.86, z * 0.86, t + Math.PI, y);
  }
  for (let k = 0; k < 8; k++) sack(b, -3 + k * 0.7, 6, y, rand);
  b.at(0, 0, 0);
  heart(b, kit, rand, 7, y);
  ring(b, kit, rand, 5, 15, y, { shop: 1, gap: 0.9 });
}

function pasture(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  // Fenced folds on the high grass, a shepherds' row, herders at the gates.
  for (const [cx, cz] of [[-24, -10], [24, -10], [0, -32]] as const) {
    for (let k = 0; k < 20; k++) {
      const t = (k / 20) * Math.PI * 2;
      b.at(cx + Math.sin(t) * 10, cz + Math.cos(t) * 10, t, y);
      b.box(kit.timber, 0, 0.6, 0, 0.12, 1.2, 0.12);
      b.box(kit.timber, 0, 0.9, 1.6, 0.06, 0.08, 3.2);
      b.solid(0, 0.6, 1.6, 0.2, 1.2, 3.2);
    }
    b.at(0, 0, 0);
    b.post('porter', cx, cz + 11, Math.PI, y);
  }
  heart(b, kit, rand, 6, y);
  ring(b, kit, rand, 6, 14, y, { shop: 1, gap: 0.8 });
  // A flock in every fold, kept a pace inside the fence.
  const own = seeded(Math.round(rand() * 1e6) ^ 0x5eed);
  for (const [cx, cz] of [[-24, -10], [24, -10], [0, -32]] as const) {
    const placed: Array<[number, number]> = [];
    const n = 6 + Math.floor(own() * 4);
    for (let tries = 0; placed.length < n && tries < n * 20; tries++) {
      const t = own() * Math.PI * 2, r = Math.sqrt(own()) * 7.5, x = cx + Math.sin(t) * r, z = cz + Math.cos(t) * r;
      if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING.sheep)) continue;
      placed.push([x, z]);
      beast(b, 'sheep', x, z, own() * Math.PI * 2, y, own);
    }
  }
}

/**
 * The land's stock grazing out on a settlement's level ground between its houses and its edge: `count` beasts
 * between `r0` and `r1` metres from its heart, kept off the roads that cross it. Settlement-local, like the rest.
 */
export function settlementStock(b: WorldBuilder, land: NationLand, s: LandSettlement, y: number, count: number, r0: number, r1: number): Array<[number, number]> {
  const kind: Stock = LAND_STOCK[land.nation];
  const own = seeded(Math.round(Math.abs(s.x * 3 + s.z * 5)) ^ 0x57c4);
  const c = Math.cos(s.yaw), sn = Math.sin(s.yaw);
  const placed: Array<[number, number]> = [];
  // They keep to one side of the settlement, a herd rather than a scatter.
  const side = own() * Math.PI * 2;
  for (let tries = 0; placed.length < count && tries < count * 30; tries++) {
    const t = side + (own() - 0.5) * 2.2, r = r0 + own() * (r1 - r0);
    const x = Math.sin(t) * r, z = Math.cos(t) * r;
    const wx = s.x + x * c + z * sn, wz = s.z - x * sn + z * c;
    if (landMask(land, 'road', wx, wz) > 0.01) continue;
    if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < STOCK_SPACING[kind] + 0.6)) continue;
    placed.push([x, z]);
    beast(b, kind, x, z, own() * Math.PI * 2, y, own);
  }
  return placed;
}

/** Which settlements keep stock about them, how many and where (metres from the heart). */
const STOCKED: Partial<Record<LandSettlement['kind'], readonly [number, number, number]>> = {
  village: [4, 47, 56], mill: [3, 31, 41], serai: [5, 36, 54], granary: [6, 33, 51], windmills: [7, 34, 51], eyrie: [5, 27, 46],
};

function hermitage(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  townHouse(b, { x: 0, z: -4, y, yaw: 0, w: 7, d: 6, floors: 1, rank: 'common', lantern: true, footing: 1.4, weeds: true }, rand);
  b.at(0, 0, 0);
  for (const [x, z] of [[-6, 4], [6, 4], [0, 8]] as const) planter(b, x, y, z, 0.7, rand);
  b.post('household', 1.5, 1.2, 0, y);
  brazier(b, 4, 2, y);
  b.at(0, 0, 0, y);
  for (let k = 0; k < 7; k++) b.column(Math.sin(k) * 14, Math.cos(k) * 14, 1.4, 0.3, { mat: kit.stone, baseMat: 'ashlar_stone_blocks' });
  b.at(0, 0, 0);
}

/**
 * A robbers' camp where a track gives out: ridge tents round a fire with a spit, bedrolls, a stolen cart and its
 * plunder in sacks and crates, and a ring of sharpened stakes on the side away from the track. Its robbers come as
 * the wild place's foes, not as people at posts.
 */
function camp(b: WorldBuilder, kit: Kit, rand: () => number, y: number): void {
  const slope = Math.atan2(1.7, 1.5), panel = Math.hypot(1.5, 1.7);
  for (let k = 0; k < 5; k++) {
    const t = (k / 5) * Math.PI * 2 + 0.3;
    b.at(Math.sin(t) * 8.5, Math.cos(t) * 8.5, t, y);
    // A ridge tent: two cloth panels on a ridge pole between two uprights, its mouth to the fire.
    for (const side of [-1, 1]) b.box(kit.cloth, side * 0.75, 0.85, 0, panel, 0.05, 3.4, { z: -side * slope });
    b.box(kit.timber, 0, 1.72, 0, 0.08, 0.08, 3.8);
    for (const e of [-1.8, 1.8]) b.box(kit.timber, 0, 0.86, e, 0.08, 1.72, 0.08);
    b.box('dirt_verge', 0, 0.02, 0.2, 1.1, 0.04, 2.2);
    b.box(kit.cloth, 0.3, 0.08, 0.4, 0.7, 0.12, 1.8);
    b.solid(0, 0.85, 0, 3, 1.7, 3.6);
    b.at(0, 0, 0);
  }
  // The fire, ringed with stones, a spit over it on forked posts, logs round it to sit on.
  b.at(0, 0, 0, y);
  for (let k = 0; k < 9; k++) { const t = (k / 9) * Math.PI * 2; b.box('basalt_rock_face', Math.sin(t) * 1.1, 0.12, Math.cos(t) * 1.1, 0.4, 0.24, 0.35, { y: t }); }
  b.fire(0, 0.15, 0, 0.8);
  b.light(0, 0.9, 0, 0xff8a3a, 3, 12, 0.5);
  for (const sx of [-1, 1]) b.box(kit.timber, sx * 1.4, 0.7, 0, 0.08, 1.4, 0.08);
  b.box('blackened_rusted_iron', 0, 1.3, 0, 3, 0.04, 0.04);
  for (let k = 0; k < 4; k++) {
    const t = (k / 4) * Math.PI * 2 + 0.6;
    b.box('charred_timber_beams', Math.sin(t) * 3.2, 0.22, Math.cos(t) * 3.2, 1.8, 0.4, 0.4, { y: t + Math.PI / 2 });
    b.solid(Math.sin(t) * 3.2, 0.22, Math.cos(t) * 3.2, 0.5, 0.44, 0.5);
  }
  b.at(0, 0, 0);
  // The plunder: a cart off the road, sacks and crates by it, a barrel broached.
  parkedCart(b, -5, -14, y, 0.4, rand);
  for (let k = 0; k < 4; k++) sack(b, -2.6 + rand() * 1.6, -15.5 + rand() * 2, y, rand);
  b.prop('crate', 2.6, -14, 0.3, 0.9, y);
  b.prop('crate', 3.2, -12.8, 1.1, 0.8, y);
  b.prop('barrel', 4.2, -14.4, 0, 0.9, y);
  b.solid(3, 0.45 + y, -13.6, 2, 0.9, 2.4);
  // Sharpened stakes leaning out, on the far side from where the track comes in.
  for (let t = 0.7; t < Math.PI * 2 - 0.7; t += 0.22) {
    const r = 15 + rand() * 0.6;
    b.at(Math.sin(t) * r, Math.cos(t) * r, t, y);
    b.box(kit.timber, 0, 1.1, 0, 0.14, 2.3, 0.14, { x: 0.35 });
    b.at(0, 0, 0);
  }
  b.at(0, 0, 0);
}

function settlement(b: WorldBuilder, land: NationLand, s: LandSettlement, kit: Kit): void {
  const y = settlementY(land, s.id);
  const rand = seeded(Math.round(Math.abs(s.x * 7 + s.z * 13)) + land.seed);
  b.rooted(s.x, s.z, s.yaw, 0, () => {
    switch (s.kind) {
      case 'harbour': harbour(b, kit, rand, y); break;
      case 'village': village(b, kit, rand, y, s); break;
      case 'mill': mill(b, kit, rand, y, land); break;
      case 'infirmary': infirmary(b, kit, rand, y); break;
      case 'fort': fort(b, kit, rand, y); break;
      case 'shrine': shrine(b, kit, rand, y); break;
      case 'ruin': ruin(b, kit, rand, y); break;
      case 'mine': mine(b, kit, rand, y); break;
      case 'serai': serai(b, kit, rand, y); break;
      case 'cliffs': cliffs(b, kit, rand, y); break;
      case 'granary': granary(b, kit, rand, y); break;
      case 'eyrie': eyrie(b, kit, rand, y); break;
      case 'windmills': windmills(b, kit, rand, y); break;
      case 'pasture': pasture(b, kit, rand, y); break;
      case 'hermitage': hermitage(b, kit, rand, y); break;
      case 'camp': camp(b, kit, rand, y); break;
    }
    const stock = STOCKED[s.kind];
    if (stock) settlementStock(b, land, s, y, ...stock);
  });
  b.at(0, 0, 0);
}

// --- Roads, brush, edges -----------------------------------------------------------------------------------------

/**
 * A waystone with a lantern every few hundred metres of made road; travellers and carters resting at some, the
 * Lord's patrols at the ones near a fort.
 */
function waystones(b: WorldBuilder, land: NationLand, kit: Kit): void {
  const g = landGround(land);
  const forts = land.settlements.filter((s) => s.kind === 'fort');
  const rand = seeded(land.seed + 77);
  let n = 0;
  for (const r of land.roads) {
    const line = g.profiles.get(r.id);
    if (!line) continue;
    for (let i = 20; i < line.length - 20; i += 55) {
      const s = line[i]!, a = line[i - 1]!, c = line[i + 1]!;
      if (s.bridge || a.bridge || c.bridge) continue;
      const yaw = Math.atan2(c.x - a.x, c.z - a.z);
      const off = (r.track ? r.width * 0.375 : r.width / 2) + 1.4;
      const side = n % 2 ? 1 : -1;
      const x = s.x + Math.cos(yaw) * off * side, z = s.z - Math.sin(yaw) * off * side;
      const y = landHeight(land, x, z);
      b.at(x, z, yaw, y);
      b.box(kit.stone, 0, 0.7, 0, 0.5, 1.6, 0.3);
      b.box('basalt_rock_face', 0, -0.1, 0, 0.9, 0.4, 0.6);
      b.solid(0, 0.7, 0, 0.5, 1.6, 0.3);
      if (!r.track) { b.cylinder(kit.timber, 0.9, 1.3, 0, 0.06, 0.08, 2.6, 6); paperLantern(b, 0.9, 2.4, 0.4, 0.22); }
      b.at(0, 0, 0);
      const nearFort = forts.some((f) => Math.hypot(f.x - s.x, f.z - s.z) < 420);
      if (nearFort && n % 2 === 0) {
        b.post('sentry', x + Math.cos(yaw) * 1.6 * side, z - Math.sin(yaw) * 1.6 * side, yaw + Math.PI / 2 * side, y, 'always');
        b.post('sentry', x + Math.cos(yaw) * 1.6 * side + Math.sin(yaw) * 1.4, z - Math.sin(yaw) * 1.6 * side + Math.cos(yaw) * 1.4, yaw, y, 'always');
      } else if (n % 3 === 0) {
        b.post('porter', x + Math.sin(yaw) * 1.2, z + Math.cos(yaw) * 1.2, yaw + Math.PI / 2 * side, y);
        if (!r.track && rand() < 0.6) { parkedCart(b, x + Math.sin(yaw) * 4, z + Math.cos(yaw) * 4, y, yaw, rand); b.at(0, 0, 0); }
      }
      n++;
    }
  }
}

/** Trees, brush and reeds over the open ground, never on roads, water, pads or settlements. */
function brush(b: WorldBuilder, land: NationLand): void {
  const g = landGround(land);
  const rand = seeded(land.seed + 5);
  const water = land.water ?? -Infinity;
  const { x0, x1, z0, z1 } = land.bounds;
  const trees: Array<'maple' | 'ginkgo'> = land.nation === 'AURA' ? ['ginkgo'] : ['maple', 'ginkgo'];
  const tries = land.nation === 'TERRA' ? 2600 : 4200;
  for (let k = 0; k < tries; k++) {
    const x = x0 + rand() * (x1 - x0), z = z0 + rand() * (z1 - z0);
    const ix = Math.round((x - g.x0) / g.step), iz = Math.round((z - g.z0) / g.step), i = iz + ix * (g.nz + 1);
    if (g.road[i]! > 0.05 || g.pad[i]! > 0.05 || g.cut[i]! > 0.2) continue;
    if (land.settlements.some((s) => Math.hypot(s.x - x, s.z - z) < s.radius + 6)) continue;
    const y = g.heights[i]!;
    if (y < water + 0.15) {
      if (land.nation === 'AQUES' && y > water - 0.6) b.plant('weed', x, z, 1.4 + rand(), water);
      continue;
    }
    const left = g.heights[iz + Math.max(0, ix - 1) * (g.nz + 1)]!, right = g.heights[iz + Math.min(g.nx, ix + 1) * (g.nz + 1)]!;
    if (Math.abs(right - left) / (2 * g.step) > 0.5) continue;
    const pick = rand();
    if (pick < (land.nation === 'TERRA' ? 0.12 : 0.3)) b.plant(trees[Math.floor(rand() * trees.length)]!, x, z, 0.8 + rand() * 0.6, landHeight(land, x, z) - 0.05);
    else if (pick < 0.6) b.plant('weed', x, z, 0.9 + rand() * 0.8, landHeight(land, x, z));
    else if (land.nation !== 'TERRA') b.plant('fern', x, z, 0.8 + rand() * 0.6, landHeight(land, x, z));
  }
}

/**
 * The walls of air round the land, a little way out past where a walker is handed on to the open world (HOME_EXIT),
 * so they only ever stop a body that the hand-over missed; the drawn land runs on under them.
 */
function edges(b: WorldBuilder, land: NationLand): void {
  const out = Math.min(HOME_EXIT + 70, land.view * 0.3);
  const x0 = land.bounds.x0 - out, x1 = land.bounds.x1 + out, z0 = land.bounds.z0 - out, z1 = land.bounds.z1 + out, h = 400, t = 4;
  b.at(0, 0, 0);
  b.solid((x0 + x1) / 2, 0, z0 - t / 2, x1 - x0 + 2 * t, h, t);
  b.solid((x0 + x1) / 2, 0, z1 + t / 2, x1 - x0 + 2 * t, h, t);
  b.solid(x0 - t / 2, 0, (z0 + z1) / 2, t, h, z1 - z0);
  b.solid(x1 + t / 2, 0, (z0 + z1) / 2, t, h, z1 - z0);
}

/** Raises everything that stands on the land into `b`. */
export function buildNationLand(b: WorldBuilder, land: NationLand): void {
  const kit = KITS[land.nation];
  const first = b.posts.length;
  bridges(b, land, kit);
  b.restyled(NATION_SWAP[land.nation], () => withHouseForm(nationHouseForm(land.nation), () => { for (const s of land.settlements) settlement(b, land, s, kit); }));
  waystones(b, land, kit);
  brush(b, land);
  edges(b, land);
  b.at(0, 0, 0);
  // Out on the land people keep their posts round the clock: the town's walk map, which takes people home at night,
  // covers only the town.
  for (const post of b.posts.slice(first)) (post as { hours: string }).hours = 'always';
}

