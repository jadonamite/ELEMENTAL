import type { NationLand } from './nation-lands.js';

/**
 * The Azure Delta, AQUES (docs/LORE.md: an azure river delta of canals and stilt houses, a nation of healers). Varda
 * stands at its heart between two rivers: the Azure to the west and the Tilt to the east, joined in the south by the
 * Reed Cut, and the land falls to tidal flats and the sea beyond Saltmere.
 *
 * - Saltmere, the harbour on the coast, down the Salt Road from Varda's Mending Gate.
 * - Reedholm, a stilt village over the western reeds, across the Azure.
 * - Weir Station, the mill on the Tilt, up the Mill Road from the North Gate.
 * - Mereside Infirmary, the healers' house in the east, on the coach road.
 * - The Lord's Tidewatch, the border fort on the eastern marches.
 * - The Shrine of the Still Pool in the northern meres, where a Hush may awaken.
 * - River serpents in the Azure Deeps and the Tilt Reach, deserters in the Sunken Barrows, robbers in the Reed Thickets
 *   and at Tilt Ford.
 */
const EAST = Math.PI / 2;

export const AQUES_LAND: NationLand = {
  zone: 'varda', nation: 'AQUES', name: 'The Azure Delta', relief: 'delta', seed: 1301,
  bounds: { x0: -1500, x1: 1500, z0: -1100, z1: 1100 },
  view: 420,
  water: -0.35,
  roadMin: 0.7,
  flats: [
    { x0: -118, x1: 118, z0: -94, z1: 88 },
    { x0: -18, x1: 62, z0: -252, z1: -98 },
  ],
  settlements: [
    { id: 'saltmere', name: 'Saltmere', kind: 'harbour', x: 300, z: 830, yaw: Math.PI, radius: 70 },
    { id: 'reedholm', name: 'Reedholm', kind: 'village', x: -900, z: 200, yaw: EAST, radius: 60 },
    { id: 'weir', name: 'Weir Station', kind: 'mill', x: 400, z: -640, yaw: -EAST, radius: 45 },
    { id: 'infirmary', name: 'Mereside Infirmary', kind: 'infirmary', x: 960, z: -250, yaw: -EAST, radius: 55 },
    { id: 'tidewatch', name: "The Lord's Tidewatch", kind: 'fort', x: 1300, z: 450, yaw: -EAST, radius: 60 },
    { id: 'stillpool_shrine', name: 'Shrine of the Still Pool', kind: 'shrine', x: -650, z: -620, yaw: EAST, radius: 30 },
    { id: 'barrows', name: 'The Sunken Barrows', kind: 'ruin', x: 950, z: 720, yaw: -EAST, radius: 40 },
    // Where the Fen track gives out: a robbers' hide on a dry hump in the reeds.
    { id: 'fen_hide', name: 'The Fen Hide', kind: 'camp', x: -1085, z: -300, yaw: 0, radius: 30 },
  ],
  roads: [
    { id: 'salt_road', name: 'The Salt Road', width: 7, points: [[0, 64], [0, 110], [60, 200], [160, 420], [230, 620], [290, 790]] },
    { id: 'reed_road', name: 'The Reed Road', width: 6, points: [[0, 110], [-120, 150], [-420, 170], [-700, 190], [-860, 200]] },
    { id: 'mill_road', name: 'The Mill Road', width: 6, points: [[22, -70], [22, -88], [-34, -98], [-62, -160], [-80, -400], [120, -560], [370, -635]] },
    { id: 'shrine_path', name: 'The Still Pool path', width: 4, track: true, points: [[-80, -400], [-300, -500], [-520, -600], [-630, -615]] },
    { id: 'east_road', name: 'The Infirmary Road', width: 7, points: [[92, 0], [160, 0], [420, -60], [700, -200], [915, -245]] },
    { id: 'march_road', name: 'The March Road', width: 6, points: [[420, -60], [700, 110], [1000, 300], [1250, 440]] },
    { id: 'barrow_track', name: 'The Barrow track', width: 4, track: true, points: [[340, 815], [600, 760], [915, 725]] },
    { id: 'fen_track', name: 'The Fen track', width: 4, track: true, points: [[-870, 190], [-1000, 0], [-1080, -280]] },
  ],
  cuts: [
    { id: 'azure', name: 'The Azure', width: 46, bank: 14, floor: -1.7,
      points: [[-380, -1500], [-300, -1000], [-210, -600], [-235, -250], [-205, 0], [-240, 300], [-150, 600], [-90, 1000], [-60, 1500]] },
    { id: 'tilt', name: 'The Tilt', width: 36, bank: 12, floor: -1.6,
      points: [[620, -1500], [520, -900], [475, -600], [560, -250], [700, 150], [900, 500], [1080, 850], [1150, 1500]] },
    { id: 'reed_cut', name: 'The Reed Cut', width: 22, bank: 10, floor: -1.4,
      points: [[-150, 600], [100, 560], [380, 520], [640, 470], [880, 480]] },
  ],
  wilds: [
    // docs/LORE.md names the delta's beasts: river serpents. They keep to the deep channels where paths meet the water.
    { id: 'azure_deeps', name: 'The Azure Deeps', x: -240, z: -560, radius: 220, creature: 'serpent' },
    { id: 'tilt_reach', name: 'The Tilt Reach', x: 600, z: -40, radius: 160, creature: 'serpent' },
    { id: 'barrows', name: 'The Sunken Barrows', x: 950, z: 720, radius: 60, creature: 'deserter' },
    { id: 'thickets', name: 'The Reed Thickets', x: -560, z: 178, radius: 40, creature: 'robber' },
    { id: 'tilt_ford', name: 'Tilt Ford', x: 760, z: -175, radius: 40, creature: 'robber' },
    { id: 'fen_hide', name: 'The Fen Hide', x: -1085, z: -300, radius: 40, creature: 'robber' },
  ],
};
