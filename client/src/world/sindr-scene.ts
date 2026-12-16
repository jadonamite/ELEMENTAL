import { WorldBuilder } from './builder.js';
import { buildBarrens } from './barrens.js';
import { coachCarriage } from './coach-carriage.js';
import { buildFort } from './fort.js';
import { buildGorge } from './gorge.js';
import { buildRoofTestRow } from './roof-test.js';
import { surfaceAt } from './landscape.js';
import type { Levels } from './levels.js';
import { buildSindr, sindrGround } from './sindr.js';
import { buildStyleStreet, type StreetStyle } from './style-streets.js';
import { buildTerraceTest, terraceTestAreas } from './terrace-test.js';
import { buildWildLands } from './wild-lands.js';
import type { Collider, Shell } from './builder.js';

/** Trial builds a review can add to the town; the game itself builds none of them. */
export interface SindrTrials { legacyEast?: boolean; roofTest?: boolean; terraceTest?: boolean; style?: StreetStyle | null }

/** Everything built into the Sindr scene: the town, the Lord's coach at the East Gate, the lands east of it, and any trial builds. */
export function buildSindrScene(b: WorldBuilder, trials: SindrTrials = {}): void {
  buildSindr(b);
  coachCarriage(b, 235, -5.2);
  if (trials.legacyEast) { buildGorge(b); buildBarrens(b); buildFort(b); } else buildWildLands(b);
  if (trials.roofTest) buildRoofTestRow(b);
  if (trials.terraceTest) buildTerraceTest(b);
  if (trials.style) buildStyleStreet(trials.style, b);
}

/** What bodies stop at in the Sindr scene, built by the same plans the drawn town uses, with no drawn pieces. */
export function sindrSceneSolids(trials: SindrTrials = {}): { colliders: Collider[]; shells: Shell[] } {
  const b = new WorldBuilder({ low: false, solids: true });
  buildSindrScene(b, trials);
  return { colliders: b.colliders, shells: b.shells };
}

/**
 * The scene's ground height: the nation's land, shaped to the town's built ground (terraces, flights, the keep road)
 * and any trial street's, which are collected on a scratch build first.
 */
export function sindrSceneGround(trials: SindrTrials = {}): { built: Levels; height(x: number, z: number): number } {
  const scratch = (): WorldBuilder => new WorldBuilder({ low: false, solids: true });
  const areas = [...buildSindr(scratch()), ...(trials.terraceTest ? terraceTestAreas() : []),
    ...(trials.style ? buildStyleStreet(trials.style, scratch()) : [])];
  const built = sindrGround(areas, trials.legacyEast);
  return { built, height: (x, z) => surfaceAt(x, z, built) };
}
