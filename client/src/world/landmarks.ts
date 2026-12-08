import { LEGACY_SINDR_ORIGIN as ORIGIN } from '../../../shared/src/world/ignis/coordinates.js';
import { groundHeight } from '../../../shared/src/world/ignis/ground.js';
import type { Landmark } from '../../../shared/src/world/ignis/landmarks.js';
import { siteToWorld } from '../../../shared/src/world/ignis/rock-sites.js';
import type { WorldBuilder } from './builder.js';
import { townHouse } from './style-kit.js';

/**
 * A settlement's landmark, built in its own frame (floor at 0, front +z) with footings down to the lowest ground,
 * and its foot path laid on the ground. Lights and chimneys it registers are what the far view draws by night and day.
 */
export function buildLandmark(b: WorldBuilder, l: Landmark, rand: () => number): void {
  const low = lowestUnder(l);
  const footing = Math.max(0.4, l.floor - low + 0.3);
  b.at(l.x - ORIGIN.x, l.z - ORIGIN.z, l.yaw, l.floor - ORIGIN.y);
  switch (l.kind) {
    case 'lookout': lookout(b, l, footing); break;
    case 'headframe': headframe(b, l, footing); break;
    case 'mill': mill(b, l, footing, rand); break;
  }
  footPath(b, l.path);
  b.at(0, 0, 0);
}

function lowestUnder(l: Landmark): number {
  let low = Infinity;
  for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
    const p = siteToWorld(l, -l.w / 2 + (i * l.w) / 8, -l.d / 2 + (j * l.d) / 8);
    low = Math.min(low, groundHeight(p.x, p.z));
  }
  return low;
}

/** A path on the ground: short pitched strips, each following the land between two samples four metres apart. */
function footPath(b: WorldBuilder, path: Landmark['path']): void {
  for (let i = 1; i < path.length; i++) {
    const [ax, az] = path[i - 1]!, [bx, bz] = path[i]!, length = Math.hypot(bx - ax, bz - az);
    const steps = Math.max(1, Math.ceil(length / 4));
    for (let k = 0; k < steps; k++) {
      const x0 = ax + (bx - ax) * k / steps, z0 = az + (bz - az) * k / steps;
      const x1 = ax + (bx - ax) * (k + 1) / steps, z1 = az + (bz - az) * (k + 1) / steps;
      const h0 = groundHeight(x0, z0), h1 = groundHeight(x1, z1), run = length / steps;
      b.at((x0 + x1) / 2 - ORIGIN.x, (z0 + z1) / 2 - ORIGIN.z, Math.atan2(bx - ax, bz - az), (h0 + h1) / 2 - ORIGIN.y + 0.04);
      b.box('packed_dirt_road', 0, 0, 0, 1.8, 0.05, Math.hypot(run, h1 - h0) + 0.6, { x: -Math.atan2(h1 - h0, run) });
    }
  }
}

/** Four legs, girts and X braces on every face from the footing to `top`, `half` metres out from the centre. */
function trestle(b: WorldBuilder, half: number, top: number, footing: number, leg: number, bay: number): void {
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.box('charred_timber_beams', sx * half, (top - footing) / 2, sz * half, leg, top + footing, leg);
    b.solid(sx * half, (top - footing) / 2, sz * half, leg, top + footing, leg);
    b.box('basalt_rock_face', sx * half, -footing / 2, sz * half, leg * 2.4, footing + 0.4, leg * 2.4);
  }
  const brace = Math.atan2(bay, half * 2);
  for (let y = 0; y + bay <= top + 1e-6; y += bay) {
    for (const s of [-1, 1]) {
      b.box('raw_timber', 0, y + bay, s * half, half * 2, leg * 0.6, leg * 0.6);
      b.box('raw_timber', s * half, y + bay, 0, leg * 0.6, leg * 0.6, half * 2);
      const span = Math.hypot(bay, half * 2);
      for (const d of [-1, 1]) {
        b.box('charred_timber_beams', 0, y + bay / 2, s * half, span, leg * 0.45, leg * 0.45, { z: d * brace });
        b.box('charred_timber_beams', s * half, y + bay / 2, 0, leg * 0.45, leg * 0.45, span, { x: d * brace });
      }
    }
  }
}

/** Pinewatch's fire lookout: a timber trestle, a walled cabin with a gallery, a hipped roof and a beacon at night. */
function lookout(b: WorldBuilder, l: Landmark, footing: number): void {
  const cabin = l.height - 5, half = 2.6;
  trestle(b, half, cabin, footing, 0.45, cabin / 4);
  // Ladder up the front face to the gallery.
  for (const s of [-0.35, 0.35]) b.box('raw_timber', s, cabin / 2, half + 0.3, 0.1, cabin, 0.1);
  for (let y = 0.4; y < cabin; y += 0.4) b.box('raw_timber', 0, y, half + 0.3, 0.7, 0.06, 0.06);
  // Gallery floor, rail and cabin.
  b.box('raw_timber', 0, cabin, 0, l.w, 0.3, l.d); b.solid(0, cabin, 0, l.w, 0.3, l.d);
  for (const s of [-1, 1]) {
    b.box('charred_timber_beams', 0, cabin + 1, s * l.d / 2, l.w, 0.12, 0.12);
    b.box('charred_timber_beams', s * l.w / 2, cabin + 1, 0, 0.12, 0.12, l.d);
  }
  b.box('ash_plaster', 0, cabin + 1.6, 0, 4.4, 3, 4.4); b.solid(0, cabin + 1.6, 0, 4.4, 3, 4.4);
  for (const face of [0, 1, 2, 3]) b.inside(0, 0, face * Math.PI / 2, 0, () => b.box('window', 0, cabin + 2, 2.22, 3, 1, 0.05));
  b.inside(0, 0, Math.PI / 4, 0, () => b.cylinder('roof_tile_charcoal', 0, cabin + 4.1, 0, 0.15, 4.4, 2, 4));
  // The watch fire burns in an iron basket on the roof's peak.
  b.box('blackened_rusted_iron', 0, l.height - 0.6, 0, 0.9, 0.5, 0.9);
  b.fire(0, l.height - 0.2, 0, 0.9);
  b.light(0, l.height + 0.3, 0, 0xff8a3a, 2.2, 24, 0.3);
  // The charcoal burners work the forest edge behind the lookout; their clamps smoke all day.
  for (const x of [-4.5, 4.5]) {
    const p = siteToWorld(l, x, -10.5), y = groundHeight(p.x, p.z) - l.floor;
    b.cylinder('cooled_lava_crust', x, y + 0.8, -10.5, 1.3, 3.6, 1.8, 12);
    b.solid(x, y + 0.8, -10.5, 5.5, 1.6, 5.5);
    b.chimneys.push(b.world(x, y + 1.8, -10.5));
  }
}

/** Cinderpit's headframe: a braced timber trestle over the shaft, the loading deck, sheave wheels and the winding house. */
function headframe(b: WorldBuilder, l: Landmark, footing: number): void {
  const half = 6, deck = 9.5, top = l.height - 2.5;
  trestle(b, half, top, footing, 0.65, (top - deck) / 3);
  // Loading deck over an open aisle, and the rope down the shaft.
  b.box('charred_timber_beams', 0, deck, 0, l.w, 0.8, l.d); b.solid(0, deck, 0, l.w, 0.8, l.d);
  b.box('blackened_rusted_iron', 0, (deck + top) / 2, 0, 0.08, top - deck + 3, 0.08);
  // Sheave wheels in the head, their rims standing above the frame.
  b.box('charred_timber_beams', 0, top, 0, l.w, 0.7, 2); b.solid(0, top, 0, l.w, 0.7, 2);
  for (const x of [-2.2, 2.2]) {
    for (let k = 0; k < 10; k++) {
      const a = (k / 10) * Math.PI * 2;
      b.box('blackened_rusted_iron', x, top + 1.3 + Math.sin(a) * 1.6, Math.cos(a) * 1.6, 0.25, 1.05, 0.25, { x: -a });
    }
    b.box('blackened_rusted_iron', x, top + 1.3, 0, 0.2, 3.1, 0.15);
  }
  // Backing rock face of the shaft yard.
  b.box('basalt_rock_face', 0, 1, half + 3, 15, 2, 1); b.solid(0, 1, half + 3, 15, 2, 1);
  // Winding house beside the frame, its stack carrying the engine's smoke.
  b.box('ashlar_stone_blocks', half + 6, 2.5, -2, 6, 5, 7); b.solid(half + 6, 2.5, -2, 6, 5, 7);
  b.box('roof_tile_charcoal', half + 6, 5.3, -2, 7, 0.6, 8);
  b.box('ashlar_stone_blocks', half + 8, 8, -4.5, 1.4, 16, 1.4); b.solid(half + 8, 8, -4.5, 1.4, 16, 1.4);
  b.box('basalt_rock_face', half + 8, 16.1, -4.5, 1.7, 0.3, 1.7);
  b.chimneys.push(b.world(half + 8, 16.4, -4.5));
  b.box('forge', half + 3, 1.2, -2, 0.05, 1.2, 1.6);
  b.light(0, top + 3.2, 0, 0xff5a2a, 1.6, 20, 0.15);
}

/** Crown Lake's mill: a two-storey kit house on a stone undercroft, its wheel turning in the race behind it. */
function mill(b: WorldBuilder, l: Landmark, footing: number, rand: () => number): void {
  const frame = b.world(0, 0, 0);
  townHouse(b, { x: frame.x, z: frame.z, y: frame.y - 0.45, yaw: l.yaw, w: l.w, d: l.d, floors: 2, rank: 'common',
    door: -2, footing, lantern: true, weeds: true }, rand);
  b.at(l.x - ORIGIN.x, l.z - ORIGIN.z, l.yaw, l.floor - ORIGIN.y);
  // An overshot wheel beside the back wall, turning with the river (local x), its axle into the wall.
  const r = 3.6, wx = 1.5, wz = -l.d / 2 - 1.3, wy = r - 0.7;
  for (let k = 0; k < 16; k++) {
    const a = (k / 16) * Math.PI * 2;
    b.box('raw_timber', wx + Math.cos(a) * r, wy + Math.sin(a) * r, wz, 0.22, 1.45, 1.4, { z: a });
  }
  for (let k = 0; k < 4; k++) b.box('charred_timber_beams', wx, wy, wz, r * 2, 0.2, 0.2, { z: k * Math.PI / 4 });
  b.box('blackened_rusted_iron', wx, wy, wz + 0.9, 0.3, 0.3, 2);
  b.solid(wx, wy, wz, r * 2, r * 2, 1.6);
  // The flume brings lake water from upstream onto the top of the wheel; the race carries it off to the river.
  b.box('raw_timber', wx + 6, wy + r + 0.5, wz, 12, 0.5, 1.5);
  for (const x of [wx + 4, wx + 9]) b.box('charred_timber_beams', x, (wy + r) / 2, wz, 0.25, wy + r + 1, 0.25);
  for (const s of [-1, 1]) b.box('ashlar_stone_blocks', wx, -0.4, wz + s * 1.2, r * 2 + 2, 1.2, 0.5);
  b.box('fresh_water', wx, -0.75, wz, r * 2 + 2, 0.05, 1.9);
  // The kiln-house stack smokes from the grain drier.
  b.box('ashlar_stone_blocks', -l.w / 2 + 1, 6, -l.d / 2 + 1, 1.2, 12, 1.2);
  b.chimneys.push(b.world(-l.w / 2 + 1, 12.3, -l.d / 2 + 1));
  b.light(-2, 2.2, l.d / 2 + 0.6, 0xffa050, 1.2, 10, 0.2);
}
