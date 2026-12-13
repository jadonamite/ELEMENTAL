import type { Surface } from './materials.js';
import type { HouseForm } from './style-kit.js';

/**
 * Each nation's own materials over the shared house kit (docs/LORE.md), so a street of the same house plans reads as
 * that nation and not as Sindr: the kit's ash plaster, charred timber, red lacquer and dark tiles are IGNIS's.
 *
 * - AQUES (Keld, the river delta, the healers): white lime-washed walls, pale weathered timber, indigo trim and doors,
 *   grey river slate on the roofs.
 * - TERRA (Rauk, the canyon, the richest): sand-washed plaster over footings of the cliffs' own ochre sandstone, red clay tiles, ochre-red trim,
 *   dark timber kept, ochre canvas over the stalls; its nobles in pale cut stone.
 * - AURA (Hjall, the heights and winds): pale stone and white plaster against the sky, pale timber, blue-grey slate
 *   roofs, indigo cloth for trim and pale sailcloth over the stalls.
 */
export type StyledNation = 'AQUES' | 'TERRA' | 'AURA';

export const NATION_SWAP: Record<StyledNation, Partial<Record<Surface, Surface>>> = {
  AQUES: {
    ash_plaster: 'lime_plaster', sooted_plaster: 'lime_plaster',
    charred_timber_beams: 'raw_timber', red_lacquer: 'indigo_cloth',
    roof_tile_red: 'roof_slates', roof_tile_charcoal: 'roof_slates',
  },
  TERRA: {
    ash_plaster: 'sand_plaster', sooted_plaster: 'sand_plaster', ashlar_stone_blocks: 'ochre_stone', lime_plaster: 'pale_stone',
    basalt_rock_face: 'ochre_rock', packed_dirt_road: 'ochre_dirt',
    red_lacquer: 'terracotta', roof_tile_charcoal: 'roof_tile_red', indigo_cloth: 'ochre_cloth',
  },
  AURA: {
    ash_plaster: 'lime_plaster', sooted_plaster: 'lime_plaster', ashlar_stone_blocks: 'pale_stone', basalt_rock_face: 'pale_rock',
    charred_timber_beams: 'raw_timber', red_lacquer: 'indigo_cloth', indigo_cloth: 'sail_cloth',
    roof_tile_red: 'roof_slates', roof_tile_charcoal: 'roof_slates',
  },
};

/** The swap for a land's houses, or none for IGNIS and the wild isles (they keep the kit as it is). */
/** How each nation roofs its houses (style-kit.ts): IGNIS keeps the curved tile roofs. */
export function nationHouseForm(nation: string | undefined): HouseForm {
  return nation === 'AQUES' ? 'delta' : nation === 'TERRA' ? 'canyon' : nation === 'AURA' ? 'cliff' : 'tile';
}

export function nationSwap(nation: string | undefined): Partial<Record<Surface, Surface>> | null {
  return nation === 'AQUES' || nation === 'TERRA' || nation === 'AURA' ? NATION_SWAP[nation] : null;
}
