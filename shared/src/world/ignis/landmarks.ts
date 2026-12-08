/**
 * The landmarks that let the capital find its settlements. Seen from Brandr's Keep, houses 3 to 9 km away are a pixel
 * or two, so each settlement that the land hides is marked by one tall working structure it would build anyway, stood
 * where the land shows it to the capital: its silhouette by day, its smoke over the ridge, its fire at night.
 *
 * A landmark belongs to a settlement but is its own site with its own content cells, because the spot that shows it
 * can be far outside the precinct (Pinewatch's lookout stands on the shelf lip, Crown Lake's mill on the outlet).
 * Footprints turn with `siteToWorld`, as every other site does. A foot path joins it to the settlement's road or lane and lies on the ground as it is.
 */

export type LandmarkKind = 'lookout' | 'headframe' | 'mill';

export interface Landmark {
  id: string;
  name: string;
  /** The owning settlement's precinct id. */
  settlement: string;
  kind: LandmarkKind;
  /** Footprint centre, nation-global metres; `yaw` is Three's `rotation.y`, local +z the front. */
  x: number; z: number; yaw: number;
  /** Footprint along local x and z, metres. */
  w: number; d: number;
  /** The working floor, metres ASL. Footings go down to the lowest ground under the footprint. */
  floor: number;
  /** From the floor to the top of the structure, metres: what the capital has to see. */
  height: number;
  /** Foot path from the road or lane to the front, nation-global metres; it lies on the ground. */
  path: readonly (readonly [number, number])[];
  /** Metres round the footprint the landmark's content (path excluded) reaches. */
  reach: number;
}

/**
 * Pinewatch's fire lookout. The village's shelf lip, 550 m toward the capital, is the ridge that hides the village;
 * the lookout stands on that lip beside the forest road, watching the pine wood under the volcano, so the whole
 * tower is in the capital's view.
 */
export const PINEWATCH_LOOKOUT: Landmark = {
  id: 'ignis:landmark:pinewatch-lookout', name: 'Pinewatch fire lookout',
  settlement: 'ignis:settlement:pinewatch', kind: 'lookout',
  x: 4815, z: 5975, yaw: Math.atan2(4825 - 4815, 5954 - 5975), w: 7, d: 7,
  floor: 643.2, height: 24,
  path: [[4825, 5954], [4817, 5971]],
  reach: 14,
};

/**
 * Cinderpit's headframe over the shaft, north of the village lane. The rim of the mine pad stands 18 m over the
 * line from the capital to its ground, so the frame is built to 28 m and its top ten metres show.
 */
export const CINDERPIT_HEADFRAME: Landmark = {
  id: 'ignis:landmark:cinderpit-headframe', name: 'Cinderpit headframe',
  settlement: 'ignis:settlement:cinderpit', kind: 'headframe',
  x: 10524, z: 7068, yaw: 0, w: 13, d: 13,
  floor: 740, height: 28,
  path: [],
  reach: 12,
};

/**
 * Crown Lake's mill on the east bank of the outlet, at the lip where the river falls 70 m. The lake's own lip hides
 * the village from the capital; the outlet's falls face the capital, so the mill, its wheel and its smoke stand in
 * full view. The path keeps to the south shore from the village lane, so it never crosses the river.
 */
export const CROWN_LAKE_MILL: Landmark = {
  id: 'ignis:landmark:crown-lake-mill', name: 'Crown Lake mill',
  settlement: 'ignis:settlement:crown-lake', kind: 'mill',
  x: 7930, z: 4660, yaw: Math.PI / 2, w: 12, d: 9,
  floor: 816.6, height: 14,
  path: [[8560, 4080], [8460, 4110], [8380, 4420], [8180, 4580], [7980, 4656], [7937, 4660]],
  reach: 14,
};

export const LANDMARKS: readonly Landmark[] = [PINEWATCH_LOOKOUT, CINDERPIT_HEADFRAME, CROWN_LAKE_MILL];
