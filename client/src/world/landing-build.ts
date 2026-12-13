import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { ShoreLanding } from '../../../shared/src/world/atlas/landings.js';
import type { Surface } from './materials.js';
import { seeded, type WorldBuilder } from './builder.js';
import { lampPost, sack } from './street.js';
import { boat } from './wilds-city.js';

/**
 * A hamlet's fishing landing on the shore below it (shared/src/world/atlas/landings.ts): a plank jetty on piles out
 * to water deep enough for the boats, a ramp up to it from the beach and a T-head at its end, boats tied alongside and
 * drawn up on the shore, a boathouse, net racks and a fish-drying rack, barrels and sacks, a lamp at the land end, and
 * fisherfolk at work. Built in its land's timber and roofs; the shore point's frame looks out to sea along +z.
 */

const TIMBER: Record<ShoreLanding['land'], Surface> = { AQUES: 'raw_timber', TERRA: 'charred_timber_beams', AURA: 'raw_timber', IGNIS: 'charred_timber_beams' };
const ROOF: Record<ShoreLanding['land'], Surface> = { AQUES: 'roof_tile_charcoal', TERRA: 'roof_tile_red', AURA: 'roof_tile_charcoal', IGNIS: 'roof_tile_red' };
const WALL: Record<ShoreLanding['land'], Surface> = { AQUES: 'raw_timber', TERRA: 'ashlar_stone_blocks', AURA: 'pale_stone', IGNIS: 'basalt_rock_face' };
/** The jetty's deck, above the sea at 0. */
const DECK_ABOVE_SEA = 1.3, WIDTH = 2.6;

export function buildLanding(b: WorldBuilder, l: ShoreLanding): void {
  const rand = seeded(l.seed);
  const c = Math.cos(l.yaw), s = Math.sin(l.yaw);
  const world = (u: number, v: number): { x: number; z: number } => ({ x: l.x + u * c + v * s, z: l.z - u * s + v * c });
  const groundAt = (u: number, v: number): number => { const p = world(u, v); return worldGround(p.x, p.z).y; };
  const timber = TIMBER[l.land];
  const frame = (): void => { b.at(l.x, l.z, l.yaw, 0); };
  frame();

  // --- The jetty: a ramp from the beach, the deck on piles, a T-head at the end. ---
  const start = -3, end = l.jetty;
  // The deck stands clear of the sea and of the beach where it leaves the land.
  const DECK = Math.max(DECK_ABOVE_SEA, groundAt(0, start) + 0.3);
  const foot = -12, footY = groundAt(0, foot) + 0.08, rise = DECK - footY, run = start - foot;
  const pitch = -Math.atan2(rise, run), slope = Math.hypot(run, rise);
  b.box(timber, 0, (footY + DECK) / 2 - 0.12, (foot + start) / 2, WIDTH, 0.24, slope, { x: pitch });
  b.solidTilted(0, (footY + DECK) / 2 - 0.12, (foot + start) / 2, WIDTH, 0.24, slope, pitch);
  b.box(timber, 0, DECK - 0.12, (start + end) / 2, WIDTH, 0.24, end - start);
  b.solid(0, DECK - 0.12, (start + end) / 2, WIDTH, 0.24, end - start);
  for (const side of [-1, 1]) b.box('charred_timber_beams', side * (WIDTH / 2 + 0.08), DECK - 0.3, (start + end) / 2, 0.16, 0.3, end - start);
  b.box(timber, 0, DECK - 0.12, end + 2, 8, 0.24, 4);
  b.solid(0, DECK - 0.12, end + 2, 8, 0.24, 4);
  for (let v = start; v <= end + 4; v += 4) {
    const half = v > end ? 4 : WIDTH / 2 + 0.1;
    for (const side of [-1, 1]) {
      const u = side * half, floor = Math.min(groundAt(u, v), DECK - 1), tall = DECK + (rand() < 0.25 ? 0.7 : 0.05) - floor;
      b.cylinder('charred_timber_beams', u, floor + tall / 2, v, 0.15, 0.19, tall, 8);
    }
  }
  // A low rail along the T-head's far edge, bollards for the ropes.
  b.box(timber, 0, DECK + 0.5, end + 3.9, 8, 0.1, 0.1);
  for (const u of [-3.5, 0, 3.5]) b.cylinder('charred_timber_beams', u, DECK + 0.25, end + 3.9, 0.08, 0.1, 0.5, 6);
  b.solid(0, DECK + 0.5, end + 3.9, 8, 1, 0.2);

  // --- Boats: tied alongside the jetty, and drawn up on the beach. ---
  const boats: Array<[number, number, number, boolean]> = [[-(WIDTH / 2 + 1.9), end - 6, 10, true], [WIDTH / 2 + 1.3, end - 4 - rand() * 8, 6.5, false]];
  if (end > 30) boats.push([WIDTH / 2 + 1.3, end - 22, 6, false]);
  for (const [u, v, L, sail] of boats) {
    const p = world(u, v);
    boat(b, p.x, p.z, l.yaw + (rand() - 0.5) * 0.08, 0, L, rand, sail);
  }
  for (const side of [-1, 1]) {
    if (rand() < 0.3) continue;
    const u = side * (7 + rand() * 4), v = -4 - rand() * 4, p = world(u, v);
    boat(b, p.x, p.z, l.yaw + Math.PI + (rand() - 0.5) * 0.6, groundAt(u, v) + 0.22, 5.5 + rand(), rand);
  }

  // --- Ashore: the boathouse, net racks, a drying rack, barrels and sacks, a lamp. ---
  frame();
  const hu = -11, hv = -20, hy = groundAt(hu, hv);
  const wall = WALL[l.land];
  b.box(wall, hu, hy + 1.2, hv, 5, 2.8, 6);
  b.solid(hu, hy + 1.2, hv, 5, 2.8, 6);
  for (const side of [-1, 1]) b.box(ROOF[l.land], hu + side * 1.35, hy + 3.1, hv, 3.1, 0.14, 6.6, { z: -side * 0.6 });
  b.box('charred_timber_beams', hu, hy + 1.1, hv + 3.02, 2.6, 2.2, 0.08);
  b.box(timber, hu, hy + 2.6, hv + 3.05, 5.1, 0.2, 0.12);
  for (const [nu, nv] of [[6, -16], [10, -19]] as const) {
    const ny = groundAt(nu, nv);
    for (const side of [-1, 1]) b.cylinder(timber, nu + side * 1.8, ny + 1.1, nv, 0.06, 0.08, 2.3, 6);
    b.box(timber, nu, ny + 2.2, nv, 3.8, 0.08, 0.08);
    b.box('indigo_cloth', nu, ny + 1.4, nv, 3.4, 1.5, 0.04, { x: 0.06 });
    b.solid(nu, ny + 1.1, nv, 3.8, 2.2, 0.3);
  }
  const ru = -4, rv = -22, ry = groundAt(ru, rv);
  for (const side of [-1, 1]) for (const end2 of [-1, 1]) b.cylinder(timber, ru + side * 1.5, ry + 0.75, rv + end2 * 0.6, 0.05, 0.06, 1.5, 6);
  for (const h of [0.9, 1.3]) {
    b.box(timber, ru, ry + h, rv, 3.2, 0.05, 1.3);
    for (let k = -1.2; k <= 1.2; k += 0.4) b.box('pale_stone', ru + k, ry + h + 0.05, rv + (rand() - 0.5) * 0.3, 0.12, 0.04, 0.5);
  }
  for (let k = 0; k < 4; k++) {
    const u = 3 + (k % 2) * 0.9, v = -9 - Math.floor(k / 2) * 0.9;
    b.cylinder('charred_timber_beams', u, groundAt(u, v) + 0.45, v, 0.34, 0.3, 0.9, 10);
  }
  b.at(0, 0, 0);
  for (let k = 0; k < 3; k++) {
    const p = world(-3.5 - k * 0.7, -10);
    sack(b, p.x, p.z, worldGround(p.x, p.z).y, rand);
  }
  const lamp = world(WIDTH / 2 + 1, foot - 1.5);
  lampPost(b, lamp.x, lamp.z, worldGround(lamp.x, lamp.z).y, l.yaw);
  b.at(0, 0, 0);

  // --- Fisherfolk: one at the jetty's end, one at the nets, one by the boathouse. ---
  frame();
  b.post('crew', 2.4, end + 2.5, 0, DECK);
  b.post('crew', 8, -17.5, Math.PI, groundAt(8, -17.5));
  b.post('porter', hu + 3.5, hv + 2, Math.PI / 2, groundAt(hu + 3.5, hv + 2));
  b.at(0, 0, 0);
}
