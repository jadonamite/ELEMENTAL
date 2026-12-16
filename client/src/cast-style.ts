import type { Element } from '../../shared/src/index.js';

export type Hand = 'hand_r' | 'hand_l' | 'both';

/** One press of an element's bending chain. */
export interface CastPress {
  /** Seconds a pour runs (pour styles only); the arm holds out while it does. */
  seconds?: number;
  /** 'cast' pours from the hand the clip casts with. */
  hand?: Hand | 'cast';
  /** Bolts thrown at once, fanned across `fanDegrees`. */
  count?: number;
  /** Metres around where a bolt lands that it also hits. */
  area?: number;
}

/** How an element fights with its bending: it pours a stream, or throws bolts. */
export interface CastStyle {
  kind: 'pour' | 'bolt';
  /** Metres a second the stream front or bolt travels. */
  speed: number;
  /** Longest stream in metres (pours); the move's own reach caps it, and sets a bolt's. */
  reach?: number;
  /** Bolt and stream size against the press's own. */
  size: number;
  fanDegrees: number;
  presses: Readonly<Record<number, CastPress>>;
}

/**
 * IGNIS pours fire in aggressive bursts. AQUES pours a stream that pulls, slows and shoves (control).
 * TERRA throws slow, heavy stones that break over an area. AURA looses fast gusts with the longest reach,
 * fanned on the later presses.
 */
export const CAST_STYLE: Readonly<Record<Element, CastStyle>> = {
  IGNIS: {
    kind: 'pour', speed: 20, reach: 6, size: 1, fanDegrees: 0,
    presses: { 1: { seconds: 0.45, hand: 'cast' }, 2: { seconds: 0.45, hand: 'cast' }, 3: { seconds: 0.7, hand: 'both' }, 4: { seconds: 1.4, hand: 'both' } },
  },
  AQUES: {
    kind: 'pour', speed: 15, reach: 7, size: 0.9, fanDegrees: 0,
    presses: { 1: { seconds: 0.4, hand: 'cast' }, 2: { seconds: 0.4, hand: 'cast' }, 3: { seconds: 0.6, hand: 'both' }, 4: { seconds: 1.0, hand: 'both' } },
  },
  TERRA: {
    kind: 'bolt', speed: 13, size: 1.3, fanDegrees: 0,
    presses: { 1: { area: 1.2 }, 2: { area: 1.4 }, 3: { area: 2 }, 4: { area: 3 } },
  },
  AURA: {
    kind: 'bolt', speed: 32, size: 0.8, fanDegrees: 14,
    presses: { 1: { count: 1 }, 2: { count: 2 }, 3: { count: 3 }, 4: { count: 5 } },
  },
};

export const castStyleOf = (element: Element): CastStyle => CAST_STYLE[element] ?? CAST_STYLE.IGNIS;

/** The press's settings, falling back to the first press. */
export const castPress = (style: CastStyle, press: number): CastPress => style.presses[press] ?? style.presses[1] ?? {};

/** Directions of a fan of `count` bolts about yaw 0, in radians, spread evenly across `degrees`. */
export function fanYaws(count: number, degrees: number): number[] {
  if (count <= 1) return [0];
  const span = (degrees * Math.PI) / 180;
  return Array.from({ length: count }, (_, i) => -span / 2 + (span * i) / (count - 1));
}
