import type { WorldBuilder } from './builder.js';
import { ALLBORN_RECORDS, type AllbornRecord } from '../../../shared/src/story/allborn.js';

/**
 * The records of the Allborn as things in the street: a carved stele, a bronze plaque on a plinth, or a broken
 * stretch of old wall with letters scratched low down. Each faces the way a reader stands to it, and the reader's
 * spot in front stays open.
 */
export function allbornStone(b: WorldBuilder, r: AllbornRecord): void {
  b.at(r.x, r.z, r.facing, r.y);
  if (r.kind === 'carving') {
    // A basalt stele on a footing, its face cut with lines of pale letters and a sooted flame mark at the top.
    b.box('basalt_rock_face', 0, 0.12, 0, 1.3, 0.24, 0.8);
    b.box('ashlar_stone_blocks', 0, 1.05, 0, 0.9, 1.7, 0.34);
    b.box('pale_stone', 0, 1.96, 0, 1.0, 0.12, 0.42);
    for (let k = 0; k < 6; k++) b.box('pale_stone', 0, 0.55 + k * 0.17, 0.175, 0.62 - (k % 2) * 0.12, 0.035, 0.012);
    b.box('charred_timber_beams', 0, 1.72, 0.176, 0.22, 0.22, 0.012);
    b.solid(0, 1, 0, 1.0, 2, 0.5);
  } else if (r.kind === 'plaque') {
    // A bronze plate on a squared plinth, with a lamp bracket over it so it can be read at night.
    b.box('basalt_rock_face', 0, 0.1, 0, 1.1, 0.2, 0.7);
    b.box('ashlar_stone_blocks', 0, 0.75, 0, 0.8, 1.1, 0.5);
    b.box('pale_stone', 0, 1.35, 0, 0.9, 0.1, 0.6);
    b.box('gold_trim', 0, 0.85, 0.26, 0.6, 0.48, 0.03);
    for (let k = 0; k < 4; k++) b.box('charred_timber_beams', 0, 0.98 - k * 0.09, 0.278, 0.44 - (k === 3 ? 0.16 : 0), 0.02, 0.008);
    b.box('charred_timber_beams', 0, 1.65, 0.05, 0.06, 0.5, 0.06);
    b.box('charred_timber_beams', 0, 1.88, 0.22, 0.06, 0.06, 0.4);
    b.box('lava', 0, 1.76, 0.4, 0.12, 0.16, 0.12);
    b.light(0, 1.76, 0.5, 0xffb060, 3, 5, 0.2);
    b.solid(0, 0.7, 0, 0.9, 1.4, 0.6);
  } else {
    // A broken length of old wall, rough at both ends, scratched low down where a passer-by would not look.
    b.box('basalt_rock_face', 0, 0.12, 0, 1.9, 0.24, 0.7);
    b.box('ashlar_stone_blocks', -0.1, 0.7, 0, 1.7, 0.96, 0.5);
    b.box('ashlar_stone_blocks', 0.45, 1.3, 0, 0.7, 0.3, 0.5, { z: 0.08 });
    b.box('ashlar_stone_blocks', 1.05, 0.2, 0.5, 0.4, 0.3, 0.35, { y: 0.6 });
    for (let k = 0; k < 3; k++) b.box('pale_stone', -0.2 + k * 0.05, 0.42 + k * 0.1, 0.256, 0.7 - k * 0.15, 0.025, 0.01, { z: (k - 1) * 0.06 });
    b.solid(0, 0.7, 0, 1.8, 1.4, 0.55);
  }
  b.at(0, 0, 0);
}

/** Every record in a town, built into its builder. */
export function allbornStones(b: WorldBuilder, town: AllbornRecord['town']): void {
  for (const r of ALLBORN_RECORDS) if (r.town === town) allbornStone(b, r);
}
