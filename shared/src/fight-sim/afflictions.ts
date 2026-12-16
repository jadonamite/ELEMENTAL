/**
 * What a player's move does to a robber beyond damage: pulls, slows, pushes, stuns and launches. The browser's
 * client/src/element-moves.ts, kept number for number, on plain vectors so the server can run it.
 */
import balance from '../../balance.json' with { type: 'json' };
import type { Element, FinishKind } from '../combat/types.js';
import { awayFrom, type Flat, type Vec3 } from './vec.js';

export interface Affliction {
  slowScale?: number;
  slowSeconds?: number;
  stunSeconds?: number;
  /** A push (m/s); its height part throws upward. */
  shove?: Vec3;
  /** Thrown off its feet. */
  launch?: boolean;
  parried?: boolean;
}

type Spec = Record<string, number | string | boolean | undefined>;
const elements = balance.combat.elements as unknown as Record<Element, Record<string, Spec>>;
const scaled = (v: Vec3, k: number, up?: number): Vec3 => ({ x: v.x * k, y: up ?? v.y * k, z: v.z * k });

/** How wide in front of the player a bending move reaches, in radians either side. */
export function bendArc(move: string): number {
  if (move === 'ultimate') return Math.PI;
  if (move === 'ground_pound') return 1.6;
  if (move === 'bend_palm' || move === 'shard_spark') return 0.6;
  return 1.2;
}

/** The effect a bending move has on a robber it hit, or null for plain damage. */
export function afflictionFor(element: Element, move: string, hero: Flat, target: Flat, strength = 1): Affliction | null {
  const bendKey = move.startsWith('leg_light') ? 'bend_palm' : move === 'leg_heavy_1' ? 'bend_sweep' : move;
  const spec = elements[element]?.[bendKey] ?? elements[element]?.[move];
  if (!spec) return null;
  const away = awayFrom(hero, target);
  const n = (key: string): number => Number(spec[key] ?? 0) * strength;
  switch (`${element}:${bendKey}`) {
    case 'AQUES:bend_palm': return { shove: scaled(away, -n('pull') * 3) };
    case 'AQUES:bend_palm_2': return { slowScale: 0.55, slowSeconds: 1.4 * strength };
    case 'AQUES:bend_palm_3': return { slowScale: 0.55, slowSeconds: 1.4 * strength, shove: scaled(away, 3.5) };
    case 'AQUES:bend_palm_4': return { stunSeconds: 0.5 * strength, shove: scaled(away, 6, 1) };
    case 'TERRA:bend_palm_2': return { stunSeconds: 0.4 * strength };
    case 'TERRA:bend_palm_3': return { stunSeconds: 0.5 * strength, shove: scaled(away, 2) };
    case 'TERRA:bend_palm_4': return { stunSeconds: 0.8 * strength, shove: scaled(away, 1.5, 3), launch: true };
    case 'AURA:bend_palm': return { shove: scaled(away, 2) };
    case 'AURA:bend_palm_2': return { shove: scaled(away, 2.5) };
    case 'AURA:bend_palm_3': return { shove: scaled(away, 3.5) };
    case 'AURA:bend_palm_4': return { shove: scaled(away, 6, 1.5), launch: true };
    case 'AQUES:bend_sweep': return { slowScale: 1 - Number(spec.slow), slowSeconds: n('slowSeconds'), shove: scaled(away, 3) };
    case 'AQUES:ground_pound': return { slowScale: 1 - Number(spec.slow), slowSeconds: n('slowSeconds'), stunSeconds: 0.4 * strength };
    case 'AQUES:ultimate': return { shove: scaled(away, 6, 2.5), launch: true };
    case 'TERRA:bend_palm': return { stunSeconds: 0.35 * strength };
    case 'TERRA:bend_sweep': return { stunSeconds: 0.6 * strength, shove: { x: 0, y: 2.5, z: 0 }, launch: true };
    case 'TERRA:ground_pound': return { shove: scaled(away, 5) };
    case 'TERRA:dash_strike': return { shove: scaled(away, 8, 2), launch: true };
    case 'TERRA:ultimate': return { stunSeconds: n('stunSeconds'), shove: { x: 0, y: 3, z: 0 }, launch: true };
    case 'AURA:bend_sweep': return { shove: scaled(away, n('push') * 2.2) };
    case 'AURA:uppercut': return { shove: { x: 0, y: 6, z: 0 }, launch: true };
    case 'AURA:ground_pound': return { stunSeconds: n('overSeconds') };
    case 'AURA:ultimate': return { shove: scaled(away, 7, 1.5), launch: true };
    default: return null;
  }
}

/** What the last blow of a weapon chain does to the body: thrown back, knocked off its feet, or thrown up. */
export function finishAffliction(kind: FinishKind, hero: Flat, target: Flat): Affliction {
  const away = awayFrom(hero, target);
  switch (kind) {
    case 'knockback': return { shove: scaled(away, 6, 1.2), stunSeconds: 0.6 };
    case 'knockdown': return { shove: scaled(away, 3.5, 2.2), launch: true, stunSeconds: 1.0 };
    case 'launch': return { shove: scaled(away, 1.2, 6.5), launch: true, stunSeconds: 0.5 };
  }
}

/** What a burst does on top of its move: ice shatters and holds, fire catches, stone and wind throw the foe up. */
export function burstAffliction(element: Element, hero: Flat, target: Flat): Affliction {
  const away = awayFrom(hero, target);
  switch (element) {
    case 'AQUES': return { stunSeconds: 1.2, slowScale: 0.4, slowSeconds: 3, shove: scaled(away, 2) };
    case 'IGNIS': return { stunSeconds: 0.6, shove: scaled(away, 5, 1.5), launch: true };
    case 'TERRA': return { stunSeconds: 0.8, shove: scaled(away, 1, 8), launch: true };
    case 'AURA': return { stunSeconds: 0.8, shove: scaled(away, 0.5, 9.5), launch: true };
  }
}
