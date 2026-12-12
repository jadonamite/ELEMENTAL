import { Color } from 'three';
import type { HomeNation, HomeTown } from '../../../shared/src/world/home/hometowns.js';
import { buildTownField } from './home-field.js';
import { buildHomeTown } from './home-town-city.js';
import { NATION_LANDS } from '../../../shared/src/world/home/nation-world.js';
import { buildNationLand } from './nation-land-build.js';
import { createLandView } from './nation-land-view.js';
import { createWalledTown, type TownLook } from './walled-town.js';
import type { Zone } from './zone.js';

/**
 * Each home town's light through the day. Varda lies low on the delta under a damp blue haze; Halda's canyon is warm
 * ochre and dusty; Naust stands high in thin, pale, cold air.
 */
const LOOKS: Record<HomeNation, TownLook> = {
  AQUES: {
    daySky: new Color(0xbfd2e0), duskSky: new Color(0xd9a88a), nightSky: new Color(0x7890c0),
    dayGround: new Color(0x6f7f80), nightGround: new Color(0x1a2228),
    dayFog: new Color(0xc6d4dc), duskFog: new Color(0xd8b8a0), nightFog: new Color(0x141c28),
  },
  TERRA: {
    daySky: new Color(0xd8c8b0), duskSky: new Color(0xe8a070), nightSky: new Color(0x8a86b0),
    dayGround: new Color(0xa07850), nightGround: new Color(0x2c1e14),
    dayFog: new Color(0xe0c8a8), duskFog: new Color(0xe8b080), nightFog: new Color(0x1c1820),
  },
  AURA: {
    daySky: new Color(0xdce4ec), duskSky: new Color(0xe8c0a0), nightSky: new Color(0x96a4d0),
    dayGround: new Color(0xb8b4ac), nightGround: new Color(0x262830),
    dayFog: new Color(0xeef0f2), duskFog: new Color(0xecd0b8), nightFog: new Color(0x1a1e2c),
  },
};

/**
 * A nation's home town and the land round it as a place to walk, in the walled-town scene Chromara uses: the town in
 * its walls, the open land beyond the gates with its roads, rivers, settlements and people.
 */
export function createHomeTown(canvas: HTMLCanvasElement, town: HomeTown): Promise<Zone> {
  const land = NATION_LANDS[town.zone];
  return createWalledTown(canvas, {
    build: (b) => {
      buildHomeTown(b, town);
      buildNationLand(b, land);
      buildTownField(b, town);
    },
    plots: true,
    focus: town.spawn,
    look: LOOKS[town.nation],
    land: ({ surface, water }) => createLandView(land, town, surface, water),
  });
}
