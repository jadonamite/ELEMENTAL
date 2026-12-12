import { FORGE_PLACES, type ForgePlace } from '../../../shared/src/economy/forge.js';

// The anvil's rhythm as the player sees it. The server times every strike and grades the piece; this only
// draws the beats coming in and says how a strike felt, so the hand learns the timing.

/** Seconds of beats shown ahead of the strike line. */
export const TRACK_AHEAD = 2.4;
/** Seconds a passed beat stays on the track behind the line. */
export const TRACK_BEHIND = 0.5;
/** Where the strike line sits across the track, 0 (left) to 1 (right). */
export const STRIKE_LINE = 0.18;

export interface TrackBeat {
  index: number;
  /** 0..1 across the track. */
  x: number;
  state: 'coming' | 'struck' | 'missed';
}

/** Where each beat sits on the track `elapsed` seconds after the schedule arrived. */
export function trackBeats(beats: readonly number[], elapsed: number, struck: ReadonlySet<number>): TrackBeat[] {
  const out: TrackBeat[] = [];
  beats.forEach((b, index) => {
    const ahead = b - elapsed;
    if (ahead > TRACK_AHEAD || ahead < -TRACK_BEHIND) return;
    const x = ahead >= 0 ? STRIKE_LINE + (ahead / TRACK_AHEAD) * (1 - STRIKE_LINE) : STRIKE_LINE + (ahead / TRACK_BEHIND) * STRIKE_LINE;
    const state = struck.has(index) ? 'struck' : ahead < -0.25 ? 'missed' : 'coming';
    out.push({ index, x, state });
  });
  return out;
}

export type StrikeWord = 'On the beat' | 'Close' | 'Early' | 'Late' | 'Wild';

/**
 * How a strike at `elapsed` felt against the nearest beat not yet struck. Marks that beat struck when it found one.
 * Words only: the quality is the server's.
 */
export function feelStrike(beats: readonly number[], elapsed: number, struck: Set<number>): { word: StrikeWord; index: number | null; error: number } {
  let best = -1;
  let bestErr = Infinity;
  beats.forEach((b, i) => {
    if (struck.has(i)) return;
    const err = elapsed - b;
    if (Math.abs(err) < Math.abs(bestErr)) { bestErr = err; best = i; }
  });
  if (best < 0 || Math.abs(bestErr) > 0.4) return { word: 'Wild', index: null, error: bestErr };
  struck.add(best);
  const a = Math.abs(bestErr);
  const word: StrikeWord = a <= 0.06 ? 'On the beat' : a <= 0.13 ? 'Close' : bestErr < 0 ? 'Early' : 'Late';
  return { word, index: best, error: bestErr };
}

/** Seconds after the schedule's arrival when the anvil stops listening. */
export function anvilCloses(beats: readonly number[]): number {
  return (beats[beats.length - 1] ?? 0) + 1.0;
}

/** The forge a point in this town stands at, a little inside the reach the server uses so the offer never lies. */
export function forgeHere(town: string, p: { x: number; y: number; z: number }): ForgePlace | null {
  return FORGE_PLACES.find((f) => f.town === town && Math.hypot(p.x - f.x, p.z - f.z) <= f.reach - 0.5 && Math.abs(p.y - f.y) <= 4) ?? null;
}
