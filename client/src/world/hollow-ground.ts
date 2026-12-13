import { seeded, type WorldBuilder } from './builder.js';
import { HOLLOW } from '../../../shared/src/economy/world-boss.js';
import { brazier } from './style-kit.js';
import { lampPost } from './street.js';

/**
 * The Hollow, the sunken ground beneath Chromara's south road where the Unnamed lies chained. In the arena's own
 * metres: the boss stands at the origin on a basalt dais, the fighting floor is a scorched disc of HOLLOW.floor
 * metres, and beyond its broken rim the ledges fall away to a pit that glows far below. The causeway comes in from
 * the north (-z), from the foot of the cliff where the road from Chromara's gate comes down; the city's south wall
 * and gate towers stand on the cliff above it.
 *
 * Built from Sindr's and Chromara's kit: basalt faces, cooled lava crust, ashlar parapets, iron, the scanned
 * braziers, boulders and burnt trees, Chromara's red lacquer and pale stone on the Lord's banners.
 */

/** The cliff that rings the pit, its face this far from the boss. */
export const CLIFF_RADIUS = 62;
/** How high the cliff top stands over the fighting floor, where Chromara sits. */
export const CLIFF_TOP = 16;
/** The lava far down in the pit, just under the town's safety floor so a fall lands in its glow. */
export const PIT_GLOW_Y = -19.9;
/** The causeway's half width; its parapets stand on this line. */
export const CAUSEWAY_HALF = 4.6;
/** Where the causeway meets the cliff foot (north end). */
export const CAUSEWAY_END = HOLLOW.exit.z - 6;

const TAU = Math.PI * 2;

/** A flat disc of triangles (a fan) at height y, for a round solid floor. */
export function discShell(r: number, y: number, sides: number): { positions: number[]; indices: number[] } {
  const positions = [0, y, 0];
  const indices: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * TAU;
    positions.push(Math.sin(a) * r, y, Math.cos(a) * r);
  }
  // Wound so the face points up.
  for (let i = 0; i < sides; i++) indices.push(0, 1 + i, 1 + ((i + 1) % sides));
  return { positions, indices };
}

function floor(b: WorldBuilder, rand: () => number): void {
  const R = HOLLOW.floor;
  // The drum of rock the floor sits on: a basalt face dropping into the pit, a skirt of crust below it.
  b.cylinder('basalt_rock_face', 0, -3.6, 0, R + 0.4, R - 2.5, 7, 72);
  b.cylinder('cooled_lava_crust', 0, -11, 0, R - 2.5, R - 9, 8, 48);
  b.cylinder('basalt_rock_face', 0, -17, 0, R - 9, R - 15, 5, 36);
  // The floor itself: crust at the edge, a band of basalt setts, scorched ash where they fight, the dais.
  b.cylinder('cooled_lava_crust', 0, -0.05, 0, R, R, 0.1, 96);
  b.cylinder('basalt_cobblestone', 0, 0.006, 0, R - 2.2, R - 2.2, 0.02, 96);
  b.cylinder('ash_cinder_ground', 0, 0.012, 0, R - 4.4, R - 4.4, 0.02, 96);
  b.cylinder('basalt_cobblestone', 0, 0.018, 0, 12.6, 12.6, 0.02, 64);
  b.cylinder('cooled_lava_crust', 0, 0.024, 0, 11.4, 11.4, 0.02, 64);
  // The dais the Unnamed was chained on: three low basalt steps.
  b.cylinder('basalt_rock_face', 0, 0.12, 0, 8.2, 8.4, 0.24, 48);
  b.cylinder('ashlar_stone_blocks', 0, 0.3, 0, 6.6, 6.8, 0.2, 48);
  b.cylinder('basalt_rock_face', 0, 0.46, 0, 5.2, 5.3, 0.16, 40);
  const ground = discShell(R, 0, 96);
  b.solidSurface(ground.positions, ground.indices);
  // Burn scars radiating from the dais, where the chains threw sparks for an age.
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * TAU + rand() * 0.3, len = 6 + rand() * 9, from = 9 + rand() * 3;
    const r = from + len / 2;
    b.box('cooled_lava_crust', Math.sin(a) * r, 0.03, Math.cos(a) * r, 0.5 + rand() * 0.7, 0.02, len, { y: a });
  }
  // Cracks of lava in the floor, cooling.
  for (let i = 0; i < 9; i++) {
    const a = rand() * TAU, r = 14 + rand() * 14;
    b.box('lava', Math.sin(a) * r, 0.035, Math.cos(a) * r, 0.12, 0.02, 1.6 + rand() * 2.4, { y: a + (rand() - 0.5) * 1.2 });
  }
  // The broken rim: ledges of basalt and fallen ashlar around the edge, with gaps where the floor just ends.
  for (let i = 0; i < 40; i++) {
    const a = (i / 40) * TAU;
    // Leave the causeway open, and leave gaps a careless fighter can walk off.
    if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.22) continue;
    if (i % 5 === 2 || rand() < 0.18) continue;
    const r = R - 0.5, h = 0.3 + rand() * 0.6;
    const block = rand() < 0.5 ? 'basalt_rock_face' : 'ashlar_stone_blocks';
    b.box(block, Math.sin(a) * r, h / 2, Math.cos(a) * r, 2.2 + rand() * 1.5, h, 0.9 + rand() * 0.6, { y: a + (rand() - 0.5) * 0.3 });
    if (h > 0.55) b.solid(Math.sin(a) * r, h / 2, Math.cos(a) * r, 2.2, h, 1);
  }
}

/** Broken pillars of the old hall that stood here, at the floor's edge, and their fallen drums. */
function ruins(b: WorldBuilder, rand: () => number): void {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU + Math.PI / 8;
    const r = HOLLOW.floor - 4;
    const x = Math.sin(a) * r, z = Math.cos(a) * r;
    // The north pair flanks the causeway's head and is whole; the rest are broken off at different heights.
    const whole = Math.cos(a) < -0.85;
    const h = whole ? 11 : 3 + rand() * 6;
    b.cylinder('basalt_rock_face', x, 0.4, z, 1.9, 2.0, 0.8, 10);
    b.cylinder('ashlar_stone_blocks', x, 0.8 + h / 2, z, 1.35, 1.5, h, 12);
    if (whole) {
      b.cylinder('pale_stone', x, h + 1.0, z, 1.8, 1.5, 0.5, 12);
      b.cylinder('red_lacquer', x, h - 0.6, z, 1.42, 1.42, 0.45, 12);
      b.cylinder('gold_trim', x, h - 0.6, z, 1.44, 1.44, 0.08, 12);
    } else {
      // A jagged top: a few shards of the drum standing proud.
      for (let s = 0; s < 3; s++) {
        const sa = rand() * TAU;
        b.box('ashlar_stone_blocks', x + Math.sin(sa) * 0.6, 0.8 + h + 0.3, z + Math.cos(sa) * 0.6, 0.7, 0.6 + rand() * 0.8, 0.6, { y: sa, z: (rand() - 0.5) * 0.4 });
      }
      // Its fallen drums lie beside it.
      const fa = a + (rand() - 0.5) * 1.4, fr = 2.6 + rand() * 1.5;
      b.inside(x + Math.sin(fa) * fr, z + Math.cos(fa) * fr, fa, 0, () => {
        b.box('ashlar_stone_blocks', 0, 0.75, 0, 1.5, 1.5, 1.6, { z: 0.2 });
        b.solid(0, 0.75, 0, 1.5, 1.5, 1.6);
      });
    }
    b.solid(x, 0.8 + h / 2, z, 2.6, h + 1.6, 2.6);
    b.ao([x - 2, 0.03, z - 2], [x + 2, 0.03, z - 2], [0, 0, 4], 0.4);
  }
  // Boulders and burnt trees on the ledges, and rubble by the pillars.
  for (let i = 0; i < 7; i++) {
    const a = rand() * TAU, r = HOLLOW.floor - 2 - rand() * 3;
    if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.4) continue;
    b.prop(rand() < 0.5 ? 'boulder_large' : 'rock_cluster_b', Math.sin(a) * r, Math.cos(a) * r, rand() * TAU, 0.8 + rand() * 0.5);
  }
  for (const a of [0.9, 2.3, 3.9, 5.1]) b.prop('dead_burnt_tree', Math.sin(a) * (HOLLOW.floor - 1.5), Math.cos(a) * (HOLLOW.floor - 1.5), a * 3, 1.1);
}

/** Four iron anchors around the dais, each with a ring the boss's chains were fixed to. */
function anchors(b: WorldBuilder): void {
  for (let i = 0; i < 4; i++) {
    const a = (i / 4) * TAU + Math.PI / 4;
    const r = 10.5;
    b.at(Math.sin(a) * r, Math.cos(a) * r, a);
    b.box('basalt_rock_face', 0, 0.6, 0, 2.6, 1.2, 2.6);
    b.box('ashlar_stone_blocks', 0, 1.55, 0, 2, 0.7, 2);
    b.box('blackened_rusted_iron', 0, 2.3, 0, 0.5, 1.2, 0.5);
    // The ring, upright and facing the dais.
    for (let s = 0; s < 10; s++) {
      const t = (s / 10) * TAU;
      b.box('blackened_rusted_iron', 0, 3.2 + Math.cos(t) * 0.55, Math.sin(t) * 0.55, 0.16, 0.36, 0.16, { x: t });
    }
    // The broken end of the chain, lying on the floor toward the dais.
    for (let s = 0; s < 6; s++) b.box('blackened_rusted_iron', 0, 0.12, -1.6 - s * 0.55, s % 2 ? 0.12 : 0.34, s % 2 ? 0.34 : 0.12, 0.5);
    b.solid(0, 1.3, 0, 2.6, 2.6, 2.6);
    b.at(0, 0, 0);
  }
}

/**
 * What is left of the Lord's soldiers who fought it here: spears driven into the ash, red shields, helmets, swords,
 * a fallen standard, and heaps of rubble from the hall. All low and loose, so nothing snags a fighter.
 */
function fallen(b: WorldBuilder, rand: () => number): void {
  const pillars = Array.from({ length: 8 }, (_, i) => {
    const a = (i / 8) * TAU + Math.PI / 8, r = HOLLOW.floor - 4;
    return [Math.sin(a) * r, Math.cos(a) * r] as const;
  });
  const anchorsAt = Array.from({ length: 4 }, (_, i) => {
    const a = (i / 4) * TAU + Math.PI / 4;
    return [Math.sin(a) * 10.5, Math.cos(a) * 10.5] as const;
  });
  // A free spot on the floor: off the causeway's line, clear of the pillars, the anchors and the dais.
  const spot = (rMin: number, rMax: number): [number, number] => {
    for (let tries = 0; tries < 40; tries++) {
      const a = rand() * TAU, r = rMin + rand() * (rMax - rMin);
      if (Math.abs(Math.atan2(Math.sin(a - Math.PI), Math.cos(a - Math.PI))) < 0.32) continue;
      const x = Math.sin(a) * r, z = Math.cos(a) * r;
      if (pillars.some(([px, pz]) => Math.hypot(x - px, z - pz) < 4.2)) continue;
      if (anchorsAt.some(([px, pz]) => Math.hypot(x - px, z - pz) < 3.4)) continue;
      return [x, z];
    }
    return [0, 20];
  };
  const place = (x: number, z: number, yaw: number, build: () => void): void => { b.at(x, z, yaw); build(); b.at(0, 0, 0); };

  // Spears driven into the floor at a lean, some snapped short.
  for (let i = 0; i < 22; i++) {
    const [x, z] = spot(12, 30);
    const snapped = rand() < 0.35, len = snapped ? 0.7 + rand() * 0.6 : 1.8 + rand() * 0.7;
    const lean = 0.15 + rand() * 0.45;
    place(x, z, rand() * TAU, () => {
      const cy = Math.cos(lean) * len / 2 - 0.15, cz = Math.sin(lean) * len / 2;
      b.box('charred_timber_beams', 0, cy, cz, 0.06, len, 0.06, { x: lean });
      if (!snapped) {
        const ty = Math.cos(lean) * (len - 0.15), tz = Math.sin(lean) * (len - 0.15);
        b.box('blackened_rusted_iron', 0, ty + Math.cos(lean) * 0.18, tz + Math.sin(lean) * 0.18, 0.11, 0.36, 0.025, { x: lean });
      }
    });
  }
  // Shields: round ones fallen flat, tall ones leaning on whatever they hit.
  for (let i = 0; i < 12; i++) {
    const [x, z] = spot(13, 30);
    if (i % 2 === 0) {
      b.cylinder('red_lacquer', x, 0.05, z, 0.52, 0.55, 0.06, 18);
      b.cylinder('gold_trim', x, 0.09, z, 0.12, 0.14, 0.05, 10);
    } else {
      const tilt = 0.9 + rand() * 0.5;
      place(x, z, rand() * TAU, () => {
        b.box('red_lacquer', 0, Math.cos(tilt) * 0.5 + 0.04, Math.sin(tilt) * 0.5, 0.66, 1.0, 0.06, { x: tilt });
        b.box('gold_trim', 0, Math.cos(tilt) * 0.5 + 0.04 + Math.sin(tilt) * 0.035, Math.sin(tilt) * 0.5 - Math.cos(tilt) * 0.035, 0.1, 1.0, 0.012, { x: tilt });
      });
    }
  }
  // Helmets, dented and rusted, with the nose guard the Lord's men wear.
  for (let i = 0; i < 12; i++) {
    const [x, z] = spot(12, 30);
    place(x, z, rand() * TAU, () => {
      b.cylinder('blackened_rusted_iron', 0, 0.13, 0, 0.1, 0.2, 0.22, 10);
      b.cylinder('blackened_rusted_iron', 0, 0.03, 0, 0.23, 0.23, 0.04, 12);
      b.box('blackened_rusted_iron', 0, 0.1, 0.2, 0.04, 0.16, 0.025, { x: -0.2 });
    });
  }
  // Swords lying where they dropped.
  for (let i = 0; i < 10; i++) {
    const [x, z] = spot(12, 29);
    place(x, z, rand() * TAU, () => {
      b.box('blackened_rusted_iron', 0, 0.02, 0.15, 0.07, 0.018, 0.9);
      b.box('gold_trim', 0, 0.035, -0.32, 0.26, 0.04, 0.05);
      b.box('charred_timber_beams', 0, 0.035, -0.45, 0.045, 0.045, 0.2);
    });
  }
  // Two of the Lord's standards, fallen across the floor, their red cloth in the ash.
  for (let i = 0; i < 2; i++) {
    const [x, z] = spot(16, 26);
    place(x, z, rand() * TAU, () => {
      b.box('charred_timber_beams', 0, 0.06, 0, 0.1, 0.1, 4.4);
      b.box('gold_trim', 0, 0.07, 2.25, 0.16, 0.16, 0.18);
      b.box('red_lacquer', 0.75, 0.025, 1.4, 1.4, 0.02, 1.6, { y: 0.08, z: 0.04 });
      b.box('gold_trim', 0.75, 0.04, 0.62, 1.4, 0.012, 0.06, { y: 0.08 });
    });
  }
  // Heaps of rubble from the hall, low enough to step over.
  for (let i = 0; i < 7; i++) {
    const [x, z] = spot(15, 29);
    place(x, z, rand() * TAU, () => {
      const n = 5 + Math.floor(rand() * 4);
      for (let s = 0; s < n; s++) {
        const sa = rand() * TAU, sr = rand() * 1.1, w = 0.35 + rand() * 0.5;
        const block = rand() < 0.6 ? 'ashlar_stone_blocks' : 'basalt_rock_face';
        b.box(block, Math.sin(sa) * sr, w * 0.3, Math.cos(sa) * sr, w, w * 0.6, w * (0.7 + rand() * 0.6),
          { y: rand() * TAU, x: (rand() - 0.5) * 0.4, z: (rand() - 0.5) * 0.4 });
      }
    });
    b.ao([x - 1.5, 0.03, z - 1.5], [x + 1.5, 0.03, z - 1.5], [0, 0, 3], 0.3);
  }
}

/** The causeway: a stone bridge over the pit from the cliff foot to the floor, parapets and the Lord's barricades. */
function causeway(b: WorldBuilder, rand: () => number): void {
  const z0 = CAUSEWAY_END, z1 = -HOLLOW.floor + 1, len = z1 - z0, cz = (z0 + z1) / 2;
  const W = CAUSEWAY_HALF * 2;
  b.box('ashlar_stone_blocks', 0, -1.2, cz, W + 0.4, 2.4, len);
  b.box('worn_flagstones', 0, -0.04, cz, W - 0.4, 0.1, len);
  b.box('basalt_cobblestone', 0, -0.035, cz, W - 3.4, 0.1, len);
  b.solid(0, -0.5, cz, W, 1, len);
  // Arches under the deck, down into the dark.
  for (let z = z0 + 3; z < z1 - 2; z += 7) {
    b.box('ashlar_stone_blocks', 0, -7, z, W - 1, 10, 2.2);
    b.box('basalt_rock_face', 0, -12.5, z, W - 0.4, 2, 3);
  }
  // Parapets with pale copings; gaps every so often where the stone has fallen in.
  for (const side of [-1, 1]) {
    for (let z = z0 + 1.5; z < z1 - 1; z += 3) {
      if (rand() < 0.15) continue;
      b.box('ashlar_stone_blocks', side * CAUSEWAY_HALF, 0.45, z + 1.1, 0.5, 0.9, 2.6);
      b.box('pale_stone', side * CAUSEWAY_HALF, 0.95, z + 1.1, 0.62, 0.1, 2.7);
    }
    b.solid(side * CAUSEWAY_HALF, 0.6, cz, 0.5, 1.2, len);
    // Lamp posts along the parapet, arms over the deck.
    for (const z of [z0 + 4, (z0 + z1) / 2]) lampPost(b, side * (CAUSEWAY_HALF - 0.7), z, 0, side < 0 ? Math.PI / 2 : -Math.PI / 2);
  }
  // The head of the causeway on the floor: two braziers.
  brazier(b, -3.2, z1 + 1.5, 0);
  brazier(b, 3.2, z1 + 1.5, 0);
  // The Lord's barricades half across the deck: timber frames and crates, stacked by the Sentries who keep the road.
  for (const [x, z, yaw] of [[-2.6, -47.5, 0.15], [2.4, -40.5, -0.2]] as const) {
    b.at(x, z, yaw);
    for (const s of [-1, 1]) {
      b.box('charred_timber_beams', s * 0.9, 0.7, 0, 0.16, 1.4, 1.9, { z: s * 0.5 });
    }
    b.box('charred_timber_beams', 0, 0.95, 0, 2.4, 0.14, 0.14);
    b.box('charred_timber_beams', 0, 0.5, 0, 2.2, 0.12, 0.12);
    b.solid(0, 0.7, 0, 2.4, 1.4, 0.8);
    b.at(0, 0, 0);
  }
  b.prop('crate', -3.4, -43, 0.4, 1);
  b.prop('barrel', -3.5, -42, 0, 1);
  b.prop('crate', 3.4, -49.5, 1.1, 1);
}

/**
 * The cliff round the pit and the cliff foot where the road comes down: a stair cut in the rock up to the road,
 * Chromara's wall and its gate towers above, and the pit's lava far below.
 */
function cliff(b: WorldBuilder, rand: () => number): void {
  const R = CLIFF_RADIUS;
  // The cliff face as a ring of leaning basalt slabs from the pit to the top.
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * TAU;
    // The road's stair comes down the cliff here.
    if (Math.abs(a - Math.PI) < 0.05) continue;
    const w = (TAU * R) / 56 + 1.5;
    const top = CLIFF_TOP + (rand() - 0.5) * 3, bottom = PIT_GLOW_Y - 1;
    const h = top - bottom;
    b.box('basalt_rock_face', Math.sin(a) * (R + 2), bottom + h / 2, Math.cos(a) * (R + 2), w, h, 4 + rand() * 2, { y: a, x: (rand() - 0.5) * 0.12 });
    // Ledges of crust stepping out of the face.
    if (rand() < 0.6) {
      const ly = PIT_GLOW_Y + 4 + rand() * (CLIFF_TOP - PIT_GLOW_Y - 8);
      b.box('cooled_lava_crust', Math.sin(a) * (R - 0.5), ly, Math.cos(a) * (R - 0.5), w * 0.7, 0.8, 2.4, { y: a });
    }
  }
  // The top of the cliff: a ring of ash ground running back to the city.
  for (let i = 0; i < 56; i++) {
    const a = (i / 56) * TAU, mid = R + 32;
    b.box('ash_cinder_ground', Math.sin(a) * mid, CLIFF_TOP - 0.2, Math.cos(a) * mid, (TAU * mid) / 56 + 2, 0.4, 58, { y: a });
  }
  // The pit's floor: a lake of lava, and heat in the haze above it.
  b.cylinder('lava', 0, PIT_GLOW_Y, 0, R, R, 0.1, 64);
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * TAU;
    b.light(Math.sin(a) * 46, PIT_GLOW_Y + 6, Math.cos(a) * 46, 0xff5a1a, 30, 36, 0.35);
  }
  // The cliff foot under the road: a landing at the causeway's end, a stair up the rock to the road.
  b.box('basalt_rock_face', 0, -2, CAUSEWAY_END - 3.5, 14, 4, 7);
  b.box('worn_flagstones', 0, 0.02, CAUSEWAY_END - 3.5, 11, 0.06, 7);
  b.solid(0, -0.5, CAUSEWAY_END - 3.5, 14, 1, 7);
  // The road's stair: steps cut up the cliff, shut off by a ward-gate of iron where the Sentries keep it.
  const stairZ = CAUSEWAY_END - 7;
  for (let s = 0; s < 22; s++) {
    const y = 0.35 + s * 0.72, z = stairZ - s * 0.9;
    b.box('ashlar_stone_blocks', 0, y - 0.35, z - 0.45, 6, 0.72, 0.95);
  }
  b.box('basalt_rock_face', -5.5, CLIFF_TOP / 2, stairZ - 10, 5, CLIFF_TOP, 22);
  b.box('basalt_rock_face', 5.5, CLIFF_TOP / 2, stairZ - 10, 5, CLIFF_TOP, 22);
  // The ward-gate at the stair's foot: the way up opens only to the road's own call, so it stands solid here.
  b.at(0, stairZ + 0.6, 0);
  for (const s of [-1, 1]) {
    b.box('ashlar_stone_blocks', s * 3.4, 2.4, 0, 1.2, 4.8, 1.2);
    b.box('pale_stone', s * 3.4, 4.9, 0, 1.4, 0.2, 1.4);
  }
  b.box('ashlar_stone_blocks', 0, 5.3, 0, 8, 1, 1.2);
  b.box('red_lacquer', 0, 5.3, 0.62, 5, 0.6, 0.06);
  b.box('gold_trim', 0, 5.3, 0.66, 4.4, 0.06, 0.02);
  for (let i = -3; i <= 3; i++) b.box('blackened_rusted_iron', i * 0.8, 2.4, 0, 0.12, 4.8, 0.12);
  for (const y of [1.2, 3.4]) b.box('blackened_rusted_iron', 0, y, 0, 5.6, 0.12, 0.12);
  b.solid(0, 2.5, 0, 8, 5, 1.2);
  b.at(0, 0, 0);
  // Banners of the Lord on the landing: red lacquered poles, red cloth with a gold band.
  for (const s of [-1, 1]) {
    b.at(s * 5.5, CAUSEWAY_END - 2.2, 0);
    b.box('charred_timber_beams', 0, 3, 0, 0.18, 6, 0.18);
    b.box('red_lacquer', 0, 5.9, 0, 1.6, 0.1, 0.1);
    b.box('red_lacquer', 0, 4.4, 0.06, 1.4, 2.8, 0.04);
    b.box('gold_trim', 0, 3.2, 0.09, 1.4, 0.12, 0.02);
    b.box('basalt_rock_face', 0, 0.3, 0, 0.7, 0.6, 0.7);
    b.solid(0, 1.5, 0, 0.5, 3, 0.5);
    b.at(0, 0, 0);
    brazier(b, s * 4.4, CAUSEWAY_END - 5.4, 0);
  }
}

/** Chromara's south wall and its road-gate towers, seen up on the cliff to the north. */
function cityAbove(b: WorldBuilder, rand: () => number): void {
  const z = -CLIFF_RADIUS - 26, y = CLIFF_TOP;
  b.box('basalt_rock_face', 0, y + 0.7, z, 240, 1.4, 4);
  b.box('ashlar_stone_blocks', 0, y + 4.5, z, 230, 9, 3);
  b.box('pale_stone', 0, y + 5.6, z, 230.3, 0.3, 3.3);
  b.box('red_lacquer', 0, y + 8.55, z, 230.2, 0.5, 3.1);
  for (let x = -112; x <= 112; x += 3.5) b.box('ashlar_stone_blocks', x, y + 9.7, z, 1.6, 1.2, 3);
  for (const s of [-1, 1]) {
    b.at(s * 8.5, z, 0, y);
    b.box('ashlar_stone_blocks', 0, 7, 0, 5, 14, 5);
    b.box('lime_plaster', 0, 15.2, 0, 4.4, 2.4, 4.4);
    b.box('red_lacquer', 0, 14.05, 0, 5.2, 0.3, 5.2);
    b.box('window', 0, 15.3, 2.21, 0.8, 1.0, 0.04);
    b.box('roof_tile_charcoal', 0, 17.1, 0, 6.4, 1.4, 6.4, { y: Math.PI / 4 });
    b.at(0, 0, 0);
  }
  for (const x of [-60, -30, 30, 60]) {
    b.at(x, z, 0, y);
    b.box('ashlar_stone_blocks', 0, 6, 0, 7, 12, 7);
    b.box('lime_plaster', 0, 13.6, 0, 6.2, 3.2, 6.2);
    for (const o of [-1.4, 1.4]) b.box('window', o, 13.7, 3.11, 0.7, 1.0, 0.04);
    b.box('roof_tile_red', 0, 16, 0, 8.5, 1.6, 8.5, { y: Math.PI / 4 });
    b.at(0, 0, 0);
  }
  // The road between the gate and the cliff edge, and the top of the stair.
  b.box('packed_dirt_road', 0, y + 0.02, (z - CLIFF_RADIUS) / 2, 8, 0.06, 30);
  for (const x of [-4.5, 4.5]) brazier(b, x, -CLIFF_RADIUS - 3, y);
  void rand;
}

export function buildHollow(b: WorldBuilder): void {
  const rand = seeded(41);
  b.at(0, 0, 0);
  floor(b, rand);
  ruins(b, rand);
  anchors(b);
  fallen(b, rand);
  causeway(b, rand);
  cliff(b, rand);
  cityAbove(b, rand);
  // Braziers ringing the floor, between the pillars.
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * TAU;
    if (Math.cos(a) < -0.9) continue;
    const r = HOLLOW.floor - 7;
    brazier(b, Math.sin(a) * r, Math.cos(a) * r, 0);
  }
  b.at(0, 0, 0);
}
