import { CHROMARA_ANCHORS } from '../world/chromara/chromara.js';
import { HOME_TOWNS, HOME_ZONES, isHomeZone, type HomeZone } from '../world/home/hometowns.js';
import { PLACE_SLACK } from './places.js';

/**
 * The Lord's coach between Sindr and Chromara. It stands on the road just out of Sindr's East Gate, boarded from inside
 * the gate, and in Chromara's coach yard; a rider pays the fare to the Lord's treasury and steps down at the other end. Positions are each town's
 * own metres (Sindr's legacy axis, Chromara's city axis). The server and an offline browser judge a boarding
 * with the same `coachBoarding`.
 */

/** Sindr, the capital, and the three home towns, each with its post coach to Sindr. */
export type CoachTown = 'sindr' | 'chromara' | HomeZone;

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
  // The post coaches stand outside each home town's east arch; a rider steps down inside it, facing up the street.
  ...Object.fromEntries(Object.values(HOME_TOWNS).map(t => {
    const stop = t.anchors.find(a => a.kind === 'coach_stop')!;
    return [t.zone, { town: t.zone, name: `${t.name}'s post coach`, x: stop.x, z: stop.z, alight: { x: stop.x - 14, z: 0, facing: -Math.PI / 2 } }];
  })) as Record<HomeZone, CoachStop>,
};

/** Where a coach from each town goes: from Sindr's East Gate to the capital or a home town; from anywhere else back to Sindr. */
export function coachRoutes(town: CoachTown): CoachTown[] {
  return town === 'sindr' ? ['chromara', ...HOME_ZONES] : ['sindr'];
}

/** A town's name as a rider reads it. */
export function coachTownName(town: CoachTown): string {
  if (town === 'sindr') return 'Sindr';
  if (town === 'chromara') return 'Chromara';
  return Object.values(HOME_TOWNS).find(t => t.zone === town)!.name;
}

/** Metres from the coach at which a rider can board. */
export const COACH_REACH = 6;
/** CHROMA a ride costs, paid to the Lord's treasury. */
export const COACH_FARE = 4;

/** The coach's usual way from a town: Sindr to the capital, anywhere else to Sindr. */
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
  /** Not yet signed in at Sindr's gate: a home town's post coach carries such a newcomer to Sindr for nothing. */
  newcomer?: boolean;
}

/** Whether a rider standing at (x, z) in `town` may take the coach to the other town, and to where. */
export function coachBoarding(
  town: CoachTown, x: number, z: number, rider: CoachRider, fare = COACH_FARE, to: CoachTown = otherTown(town),
): { ok: true; to: CoachTown; fare: number; stop: CoachStop } | { ok: false; error: string } {
  if (!coachRoutes(town).includes(to)) return { ok: false, error: `No coach runs from ${coachTownName(town)} to ${coachTownName(to)}` };
  // The post coach from home is how a newcomer reaches Sindr's gate at all: it asks no fare and no sign-in of them.
  const freeRide = !!rider.newcomer && isHomeZone(town) && to === 'sindr';
  if (freeRide) fare = 0;
  if (rider.guest && !freeRide) return { ok: false, error: 'Sign in to ride the coach' };
  if (!rider.alive) return { ok: false, error: 'You cannot travel now' };
  if (!atCoach(town, x, z)) return { ok: false, error: 'Stand by the coach to board' };
  if (rider.inFight) return { ok: false, error: 'The coachman will not wait while you fight' };
  if (rider.bounty) return { ok: false, error: 'The coachman will not carry someone the watch is hunting' };
  if (rider.coin < fare) return { ok: false, error: `The fare is ${fare} CHROMA` };
  return { ok: true, to, fare, stop: COACH_STOPS[to] };
}
