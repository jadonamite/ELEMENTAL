import type { NationLand } from './nation-lands.js';

/**
 * The Ochre Reaches, TERRA (docs/LORE.md: an ochre canyon fortress cut into cliffs, the richest nation after
 * Chromara). Halda stands on a canyon floor among layered mesas; the roads run the floors between them.
 *
 * - Dunmar, the ochre mine in the north-west, up the Mine Road off the Saltroad.
 * - The Saltroad Serai, the caravan halt at the western end of the Saltroad.
 * - Stonehollow, the cliff dwellings north-east, off Bastion Way across the Ochre Rift.
 * - The High Granary on its terraces to the south, up the Granary Road past the Ochre Shelf.
 * - The Lord's Bastion, the border fort at the eastern end of Bastion Way.
 * - The Shrine of the Deep Stone in the southern mesas, where a Hush may awaken.
 * - The Dust Wastes (dust hounds), Rattlegulch (robbers) and the Old Kilns (deserters).
 */
const EAST = Math.PI / 2;

export const TERRA_LAND: NationLand = {
  zone: 'halda', nation: 'TERRA', name: 'The Ochre Reaches', relief: 'canyon', seed: 2203,
  bounds: { x0: -1500, x1: 1500, z0: -1100, z1: 1100 },
  view: 420,
  water: null,
  roadMin: -Infinity,
  flats: [
    { x0: -110, x1: 110, z0: -88, z1: 84 },
    { x0: -26, x1: 54, z0: 84, z1: 240 },
  ],
  settlements: [
    { id: 'dunmar', name: 'Dunmar', kind: 'mine', x: -600, z: -650, yaw: Math.PI / 4, radius: 55 },
    { id: 'serai', name: 'Saltroad Serai', kind: 'serai', x: -1050, z: 80, yaw: EAST, radius: 60 },
    { id: 'stonehollow', name: 'Stonehollow', kind: 'cliffs', x: 700, z: 620, yaw: -Math.PI * 0.75, radius: 55 },
    { id: 'granary', name: 'High Granary', kind: 'granary', x: 300, z: 820, yaw: Math.PI, radius: 55 },
    { id: 'bastion', name: "The Lord's Bastion", kind: 'fort', x: 1250, z: -150, yaw: -EAST, radius: 65 },
    { id: 'deepstone_shrine', name: 'Shrine of the Deep Stone', kind: 'shrine', x: -380, z: 640, yaw: EAST, radius: 30 },
    { id: 'kilns', name: 'The Old Kilns', kind: 'ruin', x: -720, z: -330, yaw: EAST, radius: 40 },
    // Where the Gulch track ends: the robbers' camp in the dry wash.
    { id: 'rattlegulch', name: 'Rattlegulch', kind: 'camp', x: -255, z: -785, yaw: 0, radius: 30 },
  ],
  roads: [
    { id: 'saltroad', name: 'The Saltroad', width: 7, points: [[-84, 0], [-130, 0], [-300, -40], [-700, 90], [-995, 82]] },
    { id: 'mine_road', name: 'The Mine Road', width: 6, points: [[-300, -40], [-450, -350], [-565, -605]] },
    { id: 'kiln_track', name: 'The Kiln track', width: 4, track: true, points: [[-450, -350], [-685, -332]] },
    { id: 'gulch_track', name: 'The Gulch track', width: 4, track: true, points: [[-450, -350], [-330, -600], [-262, -760]] },
    { id: 'bastion_way', name: 'Bastion Way', width: 8, points: [[84, 0], [130, 0], [400, 60], [800, 0], [1188, -142]] },
    { id: 'hollow_road', name: 'The Hollow Road', width: 6, points: [[400, 60], [550, 350], [665, 585]] },
    { id: 'waste_track', name: 'The Waste track', width: 4, track: true, points: [[745, 640], [880, 710], [990, 760]] },
    { id: 'granary_road', name: 'The Granary Road', width: 6, points: [[14, 64], [14, 76], [72, 84], [96, 250], [278, 772]] },
    { id: 'shrine_path', name: 'The Deep Stone path', width: 4, track: true, points: [[96, 250], [-120, 420], [-352, 625]] },
  ],
  cuts: [
    { id: 'rift', name: 'The Ochre Rift', width: 26, bank: 8, floor: -10,
      points: [[500, -1500], [560, -400], [600, 0], [520, 500], [600, 1500]] },
  ],
  // The canyon floor widens round the caches' squares (see NATION_DIG_SQUARES).
  clearings: [
    { x0: -1112, x1: -960, z0: 208, z1: 360 },
    { x0: 948, x1: 1100, z0: -312, z1: -160 },
    { x0: 318, x1: 470, z0: 558, z1: 710 },
  ],
  wilds: [
    { id: 'wastes', name: 'The Dust Wastes', x: 1050, z: 780, radius: 230, creature: 'hounds', houndName: 'Dust hounds' },
    { id: 'rattlegulch', name: 'Rattlegulch', x: -255, z: -790, radius: 45, creature: 'robber' },
    { id: 'kilns', name: 'The Old Kilns', x: -720, z: -330, radius: 45, creature: 'deserter' },
  ],
};
