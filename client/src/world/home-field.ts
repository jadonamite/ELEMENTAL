import { LAND_FIELDS } from '../../../shared/src/economy/land.js';
import type { HomeNation, HomeTown } from '../../../shared/src/world/home/hometowns.js';
import { buildHomeField, type FieldLook } from './ashfield-ground.js';
import type { WorldBuilder } from './builder.js';

/** A tree in a field's margin, with a trunk to walk round. */
const tree = (kind: 'ginkgo' | 'maple' | 'weed' | 'fern', size: number) => (b: WorldBuilder, x: number, z: number, rand: () => number): void => {
  b.plant(kind, x, z, size * (0.85 + rand() * 0.4), 0, rand() * 6.3);
  if (kind === 'ginkgo' || kind === 'maple') b.solid(x, 2, z, 0.7, 4, 0.7);
};

/**
 * Each home field in its nation's own stone and cloth: the Reedmere in river stone and indigo with willows by the
 * walls, the Ochre Shelf in canyon rock and terracotta with dry scrub, the High Leas in pale stone with wind-bent maples.
 */
const FIELD_LOOKS: Record<HomeNation, FieldLook> = {
  AQUES: { crust: 'river_cobbles', setts: 'river_cobbles', wall: 'ashlar_stone_blocks', cap: 'pale_stone', banner: 'indigo_cloth', glow: 'fresh_water', light: 0x5ab4ff, margin: tree('ginkgo', 1) },
  TERRA: { crust: 'packed_dirt_road', setts: 'basalt_cobblestone', wall: 'basalt_rock_face', cap: 'ashlar_stone_blocks', banner: 'terracotta', glow: 'forge', light: 0xff8a3a, margin: tree('weed', 1.6) },
  AURA: { crust: 'pale_stone', setts: 'river_cobbles', wall: 'pale_stone', cap: 'pale_stone', banner: 'indigo_cloth', glow: 'window', light: 0xdfe8ff, margin: tree('maple', 0.8) },
};

/** The home field's people: the surveyor at his desk, and hands staking and clearing among the plots. */
function fieldPeople(b: WorldBuilder, town: HomeTown): void {
  const field = LAND_FIELDS[town.nation]!;
  const dir = field.entry.facing === 0 ? 1 : -1;
  const s = field.surveyor;
  // At his desk, looking across the road (the desk faces local +x, turned with the field).
  b.post('keeper', s.x - dir * 1.8, s.z, dir > 0 ? Math.PI / 2 : -Math.PI / 2, 0.03, 'day');
  for (const [i, p] of field.plots.entries()) {
    if (i % 3 !== 1) continue;
    b.post('crew', p.x + p.face * 1.5, p.z + 1.2, p.face > 0 ? -Math.PI / 2 : Math.PI / 2, 0.03, 'day');
  }
}

/** A home town's field of plots out on its land, in the nation's look, with its people. */
export function buildTownField(b: WorldBuilder, town: HomeTown): void {
  buildHomeField(b, LAND_FIELDS[town.nation]!, FIELD_LOOKS[town.nation], 61 + town.name.length);
  fieldPeople(b, town);
}
