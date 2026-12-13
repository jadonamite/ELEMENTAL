import type { Surface } from './materials.js';
import type { HouseForm } from './style-kit.js';

/**
 * Each nation's own materials over the shared house kit (docs/LORE.md), so a street of the same house plans reads as
 * that nation and not as Sindr: the kit's ash plaster, charred timber, red lacquer and dark tiles are IGNIS's.
 *
 * - AQUES (Varda, the river delta, the healers): white lime-washed walls, pale weathered timber, indigo trim and doors,
 *   grey river slate on the roofs.
 * - TERRA (Halda, the canyon, the richest): walls of the cliffs' own ochre sandstone, red clay tiles, ochre-red trim,
 *   dark timber kept, ochre canvas over the stalls; its nobles in pale cut stone.
 * - AURA (Naust, the heights and winds): pale stone and white plaster against the sky, pale timber, blue-grey slate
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
    ash_plaster: 'ochre_stone', sooted_plaster: 'ochre_stone', ashlar_stone_blocks: 'ochre_stone', lime_plaster: 'pale_stone',
    red_lacquer: 'terracotta', roof_tile_charcoal: 'roof_tile_red', indigo_cloth: 'ochre_cloth',
  },
  AURA: {
    ash_plaster: 'lime_plaster', sooted_plaster: 'lime_plaster', ashlar_stone_blocks: 'pale_stone',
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
