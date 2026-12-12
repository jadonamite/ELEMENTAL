import type { NationLand } from './nation-lands.js';

/**
 * The Pale Heights, AURA (docs/LORE.md: pale white, high cliffs, wind towers and rope bridges; a peaceable people).
 * Naust stands on the southern cliff edge of a high plateau that climbs north to the peaks; two gorges, the Cleft
 * and Vakna's Gash, cut it, and the roads cross them on rope bridges.
 *
 * - Gullwatch, the eyrie on the cliffs to the west, along the Gull Road.
 * - The Loom of Gales, the windmills on the high leas, up the Peak Road from the North Gate.
 * - Skyrest, the high pasture beyond the Loom, and the Hermitage of Thrae above it.
 * - The Lord's Spire, the border fort at the end of the Spire Road east.
 * - The Shrine of the Open Sky on a shoulder of the peaks, where a Hush may awaken.
 * - The Shrieking Scree (gale hounds), the Broken Stair (deserters) and Kestrel Ledge (robbers).
 */
const EAST = Math.PI / 2;

export const AURA_LAND: NationLand = {
  zone: 'naust', nation: 'AURA', name: 'The Pale Heights', relief: 'heights', seed: 3307,
  bounds: { x0: -1500, x1: 1500, z0: -2000, z1: 90 },
  view: 420,
  water: null,
  roadMin: -Infinity,
  flats: [
    { x0: -100, x1: 100, z0: -90, z1: 80 },
    { x0: -40, x1: 40, z0: -248, z1: -96 },
  ],
  settlements: [
    { id: 'gullwatch', name: 'Gullwatch', kind: 'eyrie', x: -1100, z: -60, yaw: EAST, radius: 50 },
    { id: 'loom', name: 'The Loom of Gales', kind: 'windmills', x: 200, z: -800, yaw: Math.PI, radius: 55 },
    { id: 'skyrest', name: 'Skyrest', kind: 'pasture', x: -300, z: -1300, yaw: EAST, radius: 60 },
    { id: 'hermitage', name: 'The Hermitage of Thrae', kind: 'hermitage', x: -900, z: -1700, yaw: EAST, radius: 40 },
    { id: 'spire', name: "The Lord's Spire", kind: 'fort', x: 1250, z: -300, yaw: -EAST, radius: 60 },
    { id: 'opensky_shrine', name: 'Shrine of the Open Sky', kind: 'shrine', x: 700, z: -1500, yaw: Math.PI, radius: 30 },
    { id: 'broken_stair', name: 'The Broken Stair', kind: 'ruin', x: 1100, z: -1000, yaw: Math.PI, radius: 40 },
  ],
  roads: [
    { id: 'gull_road', name: 'The Gull Road', width: 6, points: [[-76, 0], [-130, 0], [-400, -30], [-800, -60], [-1052, -60]] },
    { id: 'peak_road', name: 'The Peak Road', width: 6, points: [[0, -66], [0, -84], [56, -96], [70, -260], [120, -560], [190, -748]] },
    { id: 'skyrest_road', name: 'The Skyrest Road', width: 5, points: [[170, -845], [0, -1050], [-255, -1270]] },
    { id: 'hermit_path', name: "The Hermit's path", width: 4, track: true, points: [[-345, -1325], [-600, -1500], [-865, -1675]] },
    { id: 'shrine_path', name: 'The Open Sky path', width: 4, track: true, points: [[235, -840], [450, -1150], [685, -1472]] },
    { id: 'spire_road', name: 'The Spire Road', width: 7, points: [[76, 0], [130, 0], [400, -30], [800, -150], [1192, -290]] },
    { id: 'stair_track', name: 'The Stair track', width: 4, track: true, points: [[800, -150], [950, -600], [1088, -962]] },
    { id: 'scree_track', name: 'The Scree track', width: 4, track: true, points: [[-1100, -110], [-1080, -500], [-1100, -760]] },
  ],
  cuts: [
    { id: 'cleft', name: 'The Cleft', width: 34, bank: 18, floor: -14,
      points: [[-1900, -520], [-900, -450], [-400, -420], [100, -470], [600, -560], [1900, -700]] },
    { id: 'gash', name: "Vakna's Gash", width: 30, bank: 16, floor: -14,
      points: [[-600, -2400], [-520, -1600], [-560, -1100], [-700, -700], [-650, -200], [-560, 500]] },
  ],
  // Gentle ground round the caches' squares (see NATION_DIG_SQUARES).
  clearings: [
    { x0: -1032, x1: -880, z0: -372, z1: -220 },
    { x0: 288, x1: 440, z0: -402, z1: -250 },
    { x0: -382, x1: -230, z0: -1072, z1: -920 },
  ],
  wilds: [
    { id: 'scree', name: 'The Shrieking Scree', x: -1100, z: -950, radius: 220, creature: 'hounds', houndName: 'Gale hounds' },
    { id: 'broken_stair', name: 'The Broken Stair', x: 1100, z: -1000, radius: 50, creature: 'deserter' },
    { id: 'kestrel', name: 'Kestrel Ledge', x: 600, z: -95, radius: 40, creature: 'robber' },
  ],
};
