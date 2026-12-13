import type { Surface } from './materials.js';
import type { WorldBuilder } from './builder.js';

/**
 * The farms' stock, built from the same pieces as everything else: AURA's sheep on its walled grazing, goats in
 * TERRA's canyons and on IGNIS's heights, the delta's water buffalo in the paddies and at the steadings. Each stands
 * at (x, z) on ground y, facing yaw, either grazing with its head down or looking up; each is solid where it stands.
 *
 * The builder's frame is moved to the beast and set back to the world when it is done.
 */

export type Stock = 'sheep' | 'goat' | 'buffalo';

/** Which stock each land keeps at its steadings. */
export const LAND_STOCK: Record<'AQUES' | 'TERRA' | 'AURA' | 'IGNIS', Stock> = { AQUES: 'buffalo', TERRA: 'goat', AURA: 'sheep', IGNIS: 'goat' };

/** How far apart two beasts of a kind stand at the least, middle to middle. */
export const STOCK_SPACING: Record<Stock, number> = { sheep: 1.5, goat: 1.3, buffalo: 3.2 };

const DARK: Surface = 'charred_timber_beams';
const COATS: Surface[] = ['charred_timber_beams', 'sail_cloth', 'lime_plaster', 'terracotta', 'ash_plaster', 'blackened_rusted_iron', 'pale_stone'];
const OWN_COATS = Object.fromEntries(COATS.map(c => [c, c])) as Partial<Record<Surface, Surface>>;

export function beast(b: WorldBuilder, kind: Stock, x: number, z: number, yaw: number, y: number, rand: () => number): void {
  const grazing = rand() < 0.6;
  b.at(x, z, yaw, y);
  // A beast keeps its own coat whatever the nation's houses round it are swapped to.
  b.restyled(OWN_COATS, () => {
    if (kind === 'sheep') sheep(b, grazing, rand);
    else if (kind === 'goat') goat(b, grazing, rand);
    else buffalo(b, grazing, rand);
  });
  b.at(0, 0, 0);
}

/** Four legs at (±u, ±v), each `h` tall from the ground. */
function legs(b: WorldBuilder, surface: Surface, u: number, v: number, h: number, t: number): void {
  for (const [su, sv] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) b.box(surface, su * u, h / 2, sv * v, t, h, t);
}

function sheep(b: WorldBuilder, grazing: boolean, rand: () => number): void {
  // One in eight is a black sheep.
  const wool: Surface = rand() < 0.125 ? DARK : 'sail_cloth';
  legs(b, DARK, 0.17, 0.3, 0.46, 0.09);
  b.box(wool, 0, 0.74, 0, 0.64, 0.56, 1.04);
  b.box(wool, 0, 1.03, -0.04, 0.5, 0.1, 0.82);
  b.box(wool, 0, 0.74, 0.5, 0.52, 0.46, 0.14);
  b.box(wool, 0, 0.8, -0.56, 0.16, 0.22, 0.1, { x: 0.3 });
  const [hy, hz, pitch] = grazing ? [0.4, 0.66, 1.05] : [0.98, 0.7, 0.35];
  b.box(DARK, 0, hy, hz, 0.24, 0.26, 0.4, { x: pitch });
  b.box(wool, 0, hy + 0.13 * Math.cos(pitch), hz - 0.12 * Math.cos(pitch), 0.27, 0.12, 0.2, { x: pitch });
  for (const s of [-1, 1]) b.box(DARK, s * 0.17, hy + 0.06, hz - 0.06, 0.14, 0.04, 0.07, { z: s * 0.35 });
  b.solid(0, 0.6, 0.05, 0.66, 1.2, 1.3);
}

function goat(b: WorldBuilder, grazing: boolean, rand: () => number): void {
  const r = rand();
  const coat: Surface = r < 0.4 ? 'lime_plaster' : r < 0.75 ? 'terracotta' : DARK;
  const horn: Surface = 'blackened_rusted_iron';
  legs(b, coat === DARK ? DARK : 'charred_timber_beams', 0.13, 0.28, 0.5, 0.07);
  b.box(coat, 0, 0.72, 0, 0.42, 0.44, 0.88);
  b.box(coat, 0, 0.9, 0.36, 0.2, 0.34, 0.2, { x: grazing ? 1.2 : -0.35 });
  b.box(coat, 0, 0.96, -0.46, 0.08, 0.18, 0.06, { x: -0.5 });
  const [hy, hz, pitch] = grazing ? [0.4, 0.6, 1.1] : [1.12, 0.52, 0.55];
  b.box(coat, 0, hy, hz, 0.2, 0.22, 0.34, { x: pitch });
  // Horns swept back off the brow, and the beard under the chin.
  const brow = grazing ? [hy + 0.08, hz - 0.18] : [hy + 0.16, hz - 0.07];
  for (const s of [-1, 1]) b.box(horn, s * 0.06, brow[0]! + 0.08, brow[1]! - 0.1, 0.045, 0.045, 0.3, { x: grazing ? 0.2 : -0.9, y: s * 0.15 });
  b.box(coat === 'lime_plaster' ? 'ash_plaster' : coat, 0, hy - 0.16, hz + (grazing ? 0.08 : 0.05), 0.06, 0.14, 0.05, { x: pitch - 0.6 });
  for (const s of [-1, 1]) b.box(coat, s * 0.14, hy + 0.04, hz - 0.08, 0.12, 0.035, 0.06, { z: s * 0.5 });
  b.solid(0, 0.65, 0.05, 0.5, 1.3, 1.2);
}

/** A draught ox's body for a cart, head up, without its legs (the cart swings those itself); its hide's surface. */
export function oxBody(b: WorldBuilder, rand: () => number): Surface {
  let hide: Surface = DARK;
  b.restyled(OWN_COATS, () => { hide = buffalo(b, false, rand, false); });
  return hide;
}

function buffalo(b: WorldBuilder, grazing: boolean, rand: () => number, withLegs = true): Surface {
  const hide: Surface = rand() < 0.7 ? DARK : 'blackened_rusted_iron';
  if (withLegs) legs(b, hide, 0.32, 0.68, 1.0, 0.18);
  b.box(hide, 0, 1.2, 0, 0.98, 0.9, 1.95);
  b.box(hide, 0, 1.05, 0.05, 0.86, 0.5, 1.7);
  b.box(hide, 0, 1.58, 0.55, 0.84, 0.28, 0.7);
  b.box(hide, 0, 1.15, -1.0, 0.07, 0.75, 0.07, { x: 0.12 });
  const [hy, hz, pitch] = grazing ? [0.6, 1.25, 1.0] : [1.25, 1.22, 0.45];
  b.box(hide, 0, (hy + 1.2) / 2, (hz + 0.85) / 2, 0.5, 0.48, 0.45, { x: grazing ? 0.9 : 0.2 });
  b.box(hide, 0, hy, hz, 0.42, 0.46, 0.62, { x: pitch });
  // The delta's swept horns: out from the poll, back and up.
  const pollY = hy + (grazing ? 0.1 : 0.25), pollZ = hz - (grazing ? 0.26 : 0.18);
  for (const s of [-1, 1]) {
    b.box('pale_stone', s * 0.34, pollY, pollZ, 0.5, 0.09, 0.1, { y: s * 0.35, z: s * 0.25 });
    b.box('pale_stone', s * 0.6, pollY + 0.12, pollZ - 0.2, 0.08, 0.08, 0.36, { x: -0.6 });
    b.box(hide, s * 0.26, hy + 0.1, hz - 0.2, 0.2, 0.06, 0.1, { z: s * 0.4 });
  }
  if (withLegs) b.solid(0, 0.95, 0.15, 1.05, 1.9, 2.6);
  return hide;
}
