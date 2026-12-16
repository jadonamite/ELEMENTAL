/**
 * How a robber answers a blow it took: how hard it is knocked and which way, whether it flies, and which reaction it
 * plays. The numbers are the browser's (client/src/enemy.ts `hurt` and `reactionTo`), kept as they were.
 */

/** Where a blow met the body, from the robber's own view. */
export type Side = 'left' | 'right' | 'front';
export type Height = 'head' | 'body' | 'legs';
/** How heavy a blow was, for the browser's sound and shake. */
export type Weight = 'light' | 'chain_heavy' | 'heavy' | 'launch';

export interface Strike { side?: Side | undefined; height?: Height | undefined }

/** The flying-death clip runs its own 0.87 s flight; played faster it lands with the physics. */
export const FLIGHT_CLIP_SPEED = 1.8;

export interface Answer {
  /** Speed of the knock away from the attacker (m/s) and upward (m/s). */
  away: number;
  up: number;
  /** Thrown off its feet into the air. */
  flying: boolean;
  weight: Weight;
  /** The reaction clip and its speed (for a death, the falling clip). */
  clip: string;
  speed: number;
  /** A reaction clip from the reactions set (it starts on the very frame, so it blends in fast). */
  reaction: boolean;
  /** Knocked down: it gets up again once the reaction ends. */
  knockdown: boolean;
  side: Side;
  height: Height;
}

/**
 * The answer to one blow. `has` says which clips the robber's model carries (from the timing table); `fatal` when
 * the blow kills; `strike` the side and height where it landed. `roll` (0 to 1) picks a death that is not forced.
 */
export function answerBlow(move: string, lit: boolean, fatal: boolean, strike: Strike, has: (clip: string) => boolean, roll: number): Answer {
  const uppercut = move === 'uppercut';
  const groundPound = move === 'ground_pound';
  const dash = move === 'dash_strike' || move === 'dash';
  // A chain's last press throws the foe; the presses before it only stagger, so the chain stays in reach.
  const heavy = move === 'heavy_4' || move === 'light_5' || uppercut || groundPound || dash;
  const chainHeavy = move.startsWith('heavy') && !heavy;
  const flyingDeath = has('death_flying');
  const flinch = has('hit_react') ? 'hit_react' : 'hit';
  let away: number, up = 0, flying = false, clip = flinch, speed = 1.35;
  let weight: Weight = 'light';
  const flight = (fallback: number): void => { clip = flyingDeath ? 'death_flying' : has('stagger_big') ? 'stagger_big' : flinch; speed = flyingDeath ? FLIGHT_CLIP_SPEED : fallback; };
  if (uppercut) { away = lit ? 4.5 : 3; up = lit ? 5.5 : 4.5; flying = true; flight(1); weight = 'launch'; }
  else if (groundPound) { away = lit ? 9 : 7; up = lit ? 4 : 3; flying = true; flight(1); weight = 'launch'; }
  else if (dash) { away = lit ? 11 : 8.5; up = lit ? 3.5 : 2; flying = true; flight(1.1); weight = 'launch'; }
  else if (heavy) {
    away = lit ? 7.5 : 5.5; up = lit ? 2 : 0.8; flying = lit; weight = 'heavy';
    clip = lit && flyingDeath ? 'death_flying' : has('stagger_big') ? 'stagger_big' : flinch;
    speed = clip === 'death_flying' ? FLIGHT_CLIP_SPEED : 1.15;
  } else if (chainHeavy) {
    away = lit ? 3.6 : 3; weight = 'chain_heavy';
    if (has('stagger_big')) clip = 'stagger_big';
    speed = 1.15;
  } else { away = lit ? 4 : 2.8; speed = 1.4; }
  if (fatal && (heavy || flying)) { away *= 1.25; up = Math.max(up, 2.5); flying = true; }

  const side: Side = strike.side ?? 'front';
  const height: Height = strike.height ?? 'body';
  let reaction = false, knockdown = false;
  if (!flying) {
    const s = side === 'left' ? 'l' : side === 'right' ? 'r' : 'f';
    const mid = move === 'light_3' || move === 'light_4';
    const pick: [string, number] = heavy ? ['react_knockdown', 1.25]
      : chainHeavy ? [`react_heavy_${s}`, 1.35]
      : height === 'legs' ? ['react_legs', 1.3]
      : height === 'head' ? [mid ? `react_mid_${s}` : `react_head_${s}`, mid ? 1.15 : 1.25]
      : [`react_body_${s}`, mid ? 1.1 : 1.3];
    if (has(pick[0])) { clip = pick[0]; speed = pick[1]; reaction = true; knockdown = pick[0] === 'react_knockdown'; }
  }
  if (fatal) {
    clip = flyingDeath && (heavy || flying || roll < 0.65) ? 'death_flying' : 'death';
    speed = clip === 'death_flying' ? FLIGHT_CLIP_SPEED : 1;
    reaction = false;
    knockdown = false;
  }
  return { away, up, flying, weight, clip, speed, reaction, knockdown, side, height };
}

/** The side of the body a contact point is on, from the robber's view, facing `facing` with its feet at `feet`. */
export function sideOf(feet: { x: number; z: number }, facing: number, at?: { x: number; z: number }): Side {
  if (!at) return 'front';
  const left = (at.x - feet.x) * Math.cos(facing) - (at.z - feet.z) * Math.sin(facing);
  return left > 0.15 ? 'left' : left < -0.15 ? 'right' : 'front';
}

/** Head, body or legs, by how high above the feet a contact point is. */
export function heightOf(feetY: number, at?: { y: number }): Height {
  if (!at) return 'body';
  const up = at.y - feetY;
  return up > 1.42 ? 'head' : up < 0.72 ? 'legs' : 'body';
}
