import { worldGround } from './ground.js';
import { SERPENT_DEPTH } from '../home/nation-world.js';

/**
 * The river serpent of AQUES (docs/LORE.md: "river serpents near AQUES"), as both the browser and the game server
 * play it: it lies alone in deep water off a path and never leaves it, rears and strikes when someone comes close,
 * lashes with its tail when they are closer still, then lies stunned with its gills open, which is when it can be hurt.
 */
export type SerpentState = 'lurk' | 'rise' | 'strike' | 'lash-windup' | 'lash' | 'recover' | 'sink' | 'death';

export const SERPENT_TUNING = {
  maxHealth: 380,
  /** How far from its lair it ever swims. */
  range: 26,
  /** It rears when its head is this near the quarry. */
  riseReach: 7.5,
  /** It lashes instead when the quarry is this near. */
  lashReach: 3.6,
  strikeReach: 6.2,
  strikeDamage: 32,
  lashDamage: 22,
  swimSpeed: 3.2,
  riseSeconds: 1.0,
  strikeSeconds: 0.38,
  lashWindupSeconds: 0.8,
  lashSeconds: 0.5,
  recoverSeconds: 2.6,
  sinkSeconds: 0.6,
  /** The body a blade meets, metres. */
  radius: 0.95,
} as const;

/** Whether its head is out of the water, so a blow meets it properly. */
export const serpentExposed = (state: SerpentState): boolean =>
  state === 'recover' || state === 'rise' || state === 'strike' || state === 'lash-windup' || state === 'lash';

/**
 * What a blow does to a serpent: TERRA's stone hurts it most, AQUES's own element barely; under the water it takes
 * little harm, its reared head more, and its open gills while it lies stunned most of all (`nearGills`).
 */
export function serpentScale(opts: { element?: string | undefined; state: SerpentState; nearGills: boolean }): { scale: number; weak: boolean } {
  const element = opts.element === 'TERRA' ? 1.4 : opts.element === 'AQUES' ? 0.3 : opts.element === 'IGNIS' ? 0.7 : 1;
  const weak = opts.state === 'recover' && opts.nearGills;
  return { scale: element * (weak ? 2.5 : serpentExposed(opts.state) ? 0.7 : 0.3), weak };
}

/** Whether the open world's water at (x, z), in world metres, is deep enough for a serpent to swim in. */
export function serpentSwims(x: number, z: number): boolean {
  const g = worldGround(x, z);
  return g.water !== null && g.water - g.y >= SERPENT_DEPTH;
}
