import { CHROMARA_ANCHORS } from '../world/chromara/chromara.js';
import { PLACE_SLACK } from './places.js';

/**
 * The Lord's coach between Sindr and Chromara. It stands on the road just out of Sindr's East Gate, boarded from inside
 * the gate, and in Chromara's coach yard; a rider pays the fare to the Lord's treasury and steps down at the other end. Positions are each town's
 * own metres (Sindr's legacy axis, Chromara's city axis). The server and an offline browser judge a boarding
 * with the same `coachBoarding`.
 */

export type CoachTown = 'sindr' | 'chromara';

export interface CoachStop {
  town: CoachTown;
  name: string;
  /** Where the coach stands; a rider boards within `COACH_REACH` of it. */
  x: number; z: number;
  /** Where a rider steps down, and which way they face. */
  alight: { x: number; z: number; facing: number };
}

const yard = CHROMARA_ANCHORS.find(a => a.kind === 'coach_stop');
if (!yard) throw new Error('Chromara needs a coach stop anchor');

export const COACH_STOPS: Record<CoachTown, CoachStop> = {
  // The stop is inside the East Gate on Cinder Row, clear of the gate watch's line at x = 225; the coach itself
  // stands on the road just beyond it.
  sindr: { town: 'sindr', name: "Sindr's East Gate", x: 220, z: 0, alight: { x: 217, z: 0, facing: -Math.PI / 2 } },
  chromara: { town: 'chromara', name: 'Chromara coach yard', x: yard.x, z: yard.z, alight: { x: yard.x + 6, z: yard.z, facing: Math.PI / 2 } },
};

/** Metres from the coach at which a rider can board. */
export const COACH_REACH = 6;
/** CHROMA a ride costs, paid to the Lord's treasury. */
export const COACH_FARE = 4;

export const otherTown = (town: CoachTown): CoachTown => (town === 'sindr' ? 'chromara' : 'sindr');

export const atCoach = (town: CoachTown, x: number, z: number, slack = PLACE_SLACK): boolean =>
  Math.hypot(COACH_STOPS[town].x - x, COACH_STOPS[town].z - z) <= COACH_REACH + slack;

export interface CoachRider {
  alive: boolean;
  inFight: boolean;
  bounty: boolean;
  /** CHROMA the rider holds. */
  coin: number;
  guest: boolean;
}

/** Whether a rider standing at (x, z) in `town` may take the coach to the other town, and to where. */
export function coachBoarding(
  town: CoachTown, x: number, z: number, rider: CoachRider, fare = COACH_FARE,
): { ok: true; to: CoachTown; fare: number; stop: CoachStop } | { ok: false; error: string } {
  if (rider.guest) return { ok: false, error: 'Sign in to ride the coach' };
  if (!rider.alive) return { ok: false, error: 'You cannot travel now' };
  if (!atCoach(town, x, z)) return { ok: false, error: 'Stand by the coach to board' };
  if (rider.inFight) return { ok: false, error: 'The coachman will not wait while you fight' };
  if (rider.bounty) return { ok: false, error: 'The coachman will not carry someone the watch is hunting' };
  if (rider.coin < fare) return { ok: false, error: `The fare is ${fare} CHROMA` };
  const to = otherTown(town);
  return { ok: true, to, fare, stop: COACH_STOPS[to] };
}
