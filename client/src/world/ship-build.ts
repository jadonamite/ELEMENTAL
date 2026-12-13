import type { ShipKind } from '../../../shared/src/world/atlas/sea-traffic.js';
import type { WorldBuilder } from './builder.js';

/**
 * The ships that sail the seas between the lands, built once at the origin (waterline at y 0, bow along +z) and
 * moved as a whole: a two-masted cog, a trader of the outer sea, with a raised stern, square sails and a bowsprit;
 * and a single-masted skiff that works the inner straits.
 */

/** A thin spar or line from one point to another, in the current frame. */
function line(b: WorldBuilder, bucket: 'charred_timber_beams' | 'raw_timber', a: [number, number, number], c: [number, number, number], t: number): void {
  const dx = c[0] - a[0], dy = c[1] - a[1], dz = c[2] - a[2], len = Math.hypot(dx, dy, dz);
  const yaw = Math.atan2(dx, dz), pitch = -Math.atan2(dy, Math.hypot(dx, dz));
  b.box(bucket, (a[0] + c[0]) / 2, (a[1] + c[1]) / 2, (a[2] + c[2]) / 2, t, t, len, { x: pitch, y: yaw });
}

function hull(b: WorldBuilder, L: number, W: number, H: number): void {
  // The body, narrowing toward the bow in steps, the bulwarks above the deck.
  const body = L * 0.7;
  b.box('charred_timber_beams', 0, H / 2 - 0.9, -L * 0.08, W, H, body);
  for (let k = 0; k < 3; k++) {
    const w = W * (0.78 - k * 0.22), l = L * 0.09;
    b.box('charred_timber_beams', 0, H / 2 - 0.9 + k * 0.12, -L * 0.08 + body / 2 + l * (k + 0.5), w, H - k * 0.3, l);
  }
  b.box('raw_timber', 0, H - 0.9 + 0.02, -L * 0.08, W - 0.5, 0.08, body - 0.6);
  for (const side of [-1, 1]) {
    b.box('raw_timber', side * (W / 2 - 0.1), H - 0.5, -L * 0.04, 0.2, 0.8, body + L * 0.12);
    b.box('red_lacquer', side * (W / 2 + 0.01), H - 1.3, -L * 0.06, 0.04, 0.35, body);
  }
}

export function buildShip(b: WorldBuilder, kind: ShipKind): void {
  b.at(0, 0, 0, 0);
  if (kind === 'cog') {
    const L = 24, W = 6.6, H = 3.6, deck = H - 0.9;
    hull(b, L, W, H);
    // The stern castle and its lantern, the forecastle.
    b.box('charred_timber_beams', 0, deck + 1.3, -L * 0.36, W - 0.2, 2.6, 5);
    b.box('raw_timber', 0, deck + 2.65, -L * 0.36, W, 0.12, 5.2);
    b.box('gold_trim', 0, deck + 2.95, -L * 0.36 - 2.7, 0.4, 0.6, 0.4);
    b.box('charred_timber_beams', 0, deck + 0.7, L * 0.3, W * 0.6, 1.4, 3);
    line(b, 'charred_timber_beams', [0, deck + 0.8, L * 0.36], [0, deck + 3.4, L * 0.36 + 7], 0.3);
    // Two masts, yards and square sails filled with wind, a pennant at the top.
    for (const [z, h, w] of [[1, 17, 10], [L * 0.24, 13, 8]] as const) {
      b.cylinder('charred_timber_beams', 0, deck + h / 2, z, 0.22, 0.32, h, 8);
      for (const [y, s] of [[deck + h - 1.4, 0.75], [deck + h * 0.55, 1]] as const) {
        b.box('charred_timber_beams', 0, y, z + 0.4, w * s, 0.22, 0.22);
        const tall = h * 0.36 * s;
        b.box('lime_plaster', 0, y - tall / 2, z + 0.75, w * s - 0.6, tall, 0.12, { x: 0.12 });
        b.box('lime_plaster', 0, y - tall / 2, z + 0.95, w * s * 0.7, tall * 0.8, 0.12, { x: 0.12 });
      }
      b.box('indigo_cloth', 0, deck + h * 0.55 - h * 0.18, z + 0.84, w - 0.7, 0.8, 0.14, { x: 0.12 });
      b.box('red_lacquer', 0.9, deck + h + 0.2, z, 1.8, 0.4, 0.04);
    }
    // Stays from the mast tops to bow and stern.
    line(b, 'charred_timber_beams', [0, deck + 17, 1], [0, deck + 3.2, L * 0.36 + 6.5], 0.06);
    line(b, 'charred_timber_beams', [0, deck + 17, 1], [0, deck + 2.6, -L * 0.36 - 2.4], 0.06);
    for (const side of [-1, 1]) line(b, 'charred_timber_beams', [0, deck + 15, 1], [side * (W / 2), deck + 0.4, 0], 0.05);
    // Barrels and a boat lashed on deck.
    for (let k = 0; k < 4; k++) b.cylinder('charred_timber_beams', (k % 2 ? 1 : -1) * 1.6, deck + 0.45, -3 + Math.floor(k / 2) * 1, 0.38, 0.34, 0.9, 8);
    b.box('raw_timber', 0, deck + 0.35, 5, 1.8, 0.5, 4.2);
  } else {
    const L = 11, W = 3.2, H = 1.9, deck = H - 0.9;
    hull(b, L, W, H);
    b.cylinder('charred_timber_beams', 0, deck + 4.5, L * 0.08, 0.12, 0.16, 9, 6);
    // A lateen sail on a long yard, slanted fore and aft.
    line(b, 'raw_timber', [0, deck + 1.4, L * 0.42], [0, deck + 9.6, -L * 0.3], 0.14);
    b.box('indigo_cloth', 0.15, deck + 5, L * 0.05, 0.1, 6.4, 6.2, { x: -0.62 });
    b.box('lime_plaster', 0.22, deck + 4.6, L * 0.0, 0.08, 4.4, 4.6, { x: -0.62 });
    b.box('raw_timber', 0, deck + 0.2, -L * 0.22, 1.2, 0.4, 1.4);
  }
  b.at(0, 0, 0);
}
