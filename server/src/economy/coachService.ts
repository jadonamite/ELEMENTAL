// The Lord's coach between Sindr and Chromara. A ride costs a fare paid to the treasury. A rider set down in
// Chromara lives there until they ride back: every return visit resumes in the city. A rider set down in the old
// Sindr room is placed at its coach stop on their next join; in the nation the region they resume in does that.
import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import type { CoachTown } from '@elements/shared';
import { getDatabase } from '../db.js';
import { isChainAccount } from '../zama/store.js';
import { chargeTown } from './feeCredit.js';
import { getAccountBalance } from './ledgerService.js';
import { withSavepoint } from './satchelService.js';

export interface Residence {
  /** 'chromara': lives in the capital. 'sindr': arriving at Sindr's coach stop on the next join of the old town. */
  town: CoachTown;
  /** The zone they rode from, so a ride back can return them there. */
  fromZone: string;
  at: number;
}

export function residenceOf(accountId: string, db: DatabaseSync = getDatabase()): Residence | null {
  const row = db.prepare('SELECT town, from_zone AS fromZone, at FROM coach_residence WHERE account_id = ?').get(accountId) as Residence | undefined;
  return row ? { town: row.town, fromZone: row.fromZone, at: row.at } : null;
}

export function settle(accountId: string, town: CoachTown, fromZone: string, db: DatabaseSync = getDatabase(), now = Date.now()): void {
  db.prepare('INSERT OR REPLACE INTO coach_residence (account_id, town, from_zone, at) VALUES (?, ?, ?, ?)').run(accountId, town, fromZone, now);
}

export function unsettle(accountId: string, db: DatabaseSync = getDatabase()): void {
  db.prepare('DELETE FROM coach_residence WHERE account_id = ?').run(accountId);
}

/** Takes the fare to the treasury and records the ride. Throws when the rider cannot pay. */
export function payFare(accountId: string, from: CoachTown, to: CoachTown, fare: number, db: DatabaseSync = getDatabase(), now = Date.now()): void {
  if (!isChainAccount(accountId, db) && getAccountBalance(accountId, db) < fare) throw new Error(`The fare is ${fare} CHROMA`);
  withSavepoint(db, () => {
    chargeTown({ accountId, amount: fare, reason: 'coach_fare', refId: `${from}->${to}`, short: `The fare is ${fare} CHROMA`, now }, db);
    db.prepare('INSERT INTO coach_rides (id, account_id, from_town, to_town, fare, at) VALUES (?, ?, ?, ?, ?, ?)').run(randomUUID(), accountId, from, to, fare, now);
  });
}

/** Riders on their way to a home town by coach, so the town's room stands them at its post coach rather than its arrival. */
const coachArrivals = new Map<string, string>();
export function markCoachArrival(accountId: string, zone: string): void { coachArrivals.set(accountId, zone); }
export function takeCoachArrival(accountId: string, zone: string): boolean {
  if (coachArrivals.get(accountId) !== zone) return false;
  coachArrivals.delete(accountId);
  return true;
}

/**
 * Where an account's page should open: the capital or a home town they live in, or null for Sindr and the nation.
 * A home-town newcomer is placed there by the page (the Drawing sends them), and the room makes it their residence.
 */
export function townOf(accountId: string, db: DatabaseSync = getDatabase()): string | null {
  const town = residenceOf(accountId, db)?.town;
  return town && town !== 'sindr' ? town : null;
}

/** True once the account has taken the post coach out of this town: a newcomer who has left home comes back by coach. */
export function leftByCoach(accountId: string, town: string, db: DatabaseSync = getDatabase()): boolean {
  return !!db.prepare('SELECT 1 FROM coach_rides WHERE account_id = ? AND from_town = ? LIMIT 1').get(accountId, town);
}
