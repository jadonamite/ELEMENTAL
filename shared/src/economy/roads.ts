// The road scan. Leaving a gate, a traveller is read only as a band: empty, modest or rich. On chain,
// Roads.sol compares the encrypted carried value with these lines and opens the band alone; off chain
// the server does the same sum. Robbers decide on the band, never the purse.

export const ROAD_BANDS = ['empty', 'modest', 'rich'] as const;
export type RoadBand = (typeof ROAD_BANDS)[number];

/** Carried value at or above which a traveller reads modest, then rich. Matches Roads.sol and the robbers' light and heavy purse lines in balance.json. */
export const ROAD_THRESHOLDS = { modestAt: 50, richAt: 300 } as const;
/** Least seconds between two scans of one traveller. */
export const ROAD_SCAN_GAP_SECONDS = 60;

export function roadBand(carriedValue: number, t: { modestAt: number; richAt: number } = ROAD_THRESHOLDS): RoadBand {
  if (carriedValue >= t.richAt) return 'rich';
  if (carriedValue >= t.modestAt) return 'modest';
  return 'empty';
}

export const roadBandRank = (b: RoadBand): number => ROAD_BANDS.indexOf(b);
export function roadBandOf(code: number): RoadBand {
  const b = ROAD_BANDS[code];
  if (!b) throw new Error(`not a road band: ${code}`);
  return b;
}
