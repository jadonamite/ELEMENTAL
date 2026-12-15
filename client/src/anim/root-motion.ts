/**
 * Root motion: how far a clip carries the body, forward and to the side, frame by frame (metres on the
 * 0.918 m clip rig). The clip itself holds the body over its feet; the game moves the body by this track,
 * so a foot the clip plants stays planted.
 */
export interface RootTrack {
  readonly fps: number; readonly forward: readonly number[]; readonly side: readonly number[];
  /** Seconds into the clip its blow lands (the striking hand's fastest moment). */
  readonly hit?: number;
  /** Bearing (radians) of where a weapon blow lands at its hit, off the body's facing; the body turns by it to meet the foe. */
  readonly aim?: number;
  /** How far from where the blow began its weapon lands at the hit (metres); the body closes to it before striking. */
  readonly reach?: number;
  /** Which side of the foe a weapon blow comes into (from the foe's view), from the blade's sweep at the hit. */
  readonly hitSide?: 'left' | 'right' | 'front';
  /** How high the blow lands on a standing foe. */
  readonly hitHeight?: 'head' | 'body' | 'legs';
  /** Clip seconds a chained blow starts at: where its pose best meets the blow before it as that one is cut short. */
  readonly enterAt?: number;
  /** Clip seconds this blow hands over to the next one of its chain, when chained. */
  readonly exitAt?: number;
}
export type RootMotion = ReadonlyMap<string, RootTrack>;

/** Where the track's root stands `t` seconds in, from its start. */
export function rootAt(track: RootTrack, t: number): { forward: number; side: number } {
  const last = track.forward.length - 1;
  const f = Math.min(last, Math.max(0, t * track.fps));
  const i = Math.min(last - 1, Math.floor(f));
  if (i < 0) return { forward: track.forward[0] ?? 0, side: track.side[0] ?? 0 };
  const k = f - i;
  return {
    forward: track.forward[i]! + (track.forward[i + 1]! - track.forward[i]!) * k,
    side: track.side[i]! + (track.side[i + 1]! - track.side[i]!) * k,
  };
}

/** The root's velocity (m/s) between clip times `from` and `to`, scaled to the body's size. */
export function rootVelocity(track: RootTrack, from: number, to: number, scale: number): { forward: number; side: number } {
  const dt = to - from;
  if (dt <= 0) return { forward: 0, side: 0 };
  const a = rootAt(track, from), b = rootAt(track, to);
  return { forward: (b.forward - a.forward) / dt * scale, side: (b.side - a.side) / dt * scale };
}
