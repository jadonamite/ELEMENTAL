import type { DatabaseSync } from 'node:sqlite';
import { CLIMB, climbStanding, masterFor, nextFeeMultiplier, trainingFee, type ClimbRefusal, type ClimbStanding } from '@elements/shared';
import { getDatabase, getRising } from '../db.js';
import { chainCredit, getAccountBalance, recordTransaction } from './ledgerService.js';
import { withSavepoint } from './satchelService.js';
import { isChainAccount } from '../zama/store.js';

/** What a fighter's master says about the climb to their next tier, and what it costs today. */
export interface ClimbTerms extends ClimbStanding {
  master: string | null;
  fee: number;
  /** The fee was paid for `next`; the trial waits. */
  paid: boolean;
  /** The fee is higher than when this fighter last asked. */
  feeRose: boolean;
  purse: number;
  /** Fighters training under this master now (taken on within the last two weeks). */
  students: number;
  /** Whether this fighter is one of them. */
  student: boolean;
}

export type EnrolOutcome =
  | { outcome: 'accepted'; fee: number; next: number }
  | { outcome: 'refused'; reason: ClimbRefusal; fee: number; /** A wallet player short of credit: pay this from the wallet, then ask again. */ pay?: number };

const WEEK_MS = CLIMB.feeWeekHours * 60 * 60 * 1000;
const weekOf = (now: number): number => Math.floor(now / WEEK_MS);
/** A student who has neither paid nor fought a trial for this long has left the master's yard. */
export const STUDENT_LAPSE_MS = 2 * WEEK_MS;

/** The fighters a master has taken on and who still train (seen within the lapse), newest first. */
export function studentsOf(masterId: string, db: DatabaseSync = getDatabase(), now = Date.now()): Array<{ accountId: string; tierSought: number; since: number }> {
  const rows = db.prepare('SELECT account_id, tier_sought, enrolled_at FROM master_students WHERE master_id = ? AND last_at > ? ORDER BY last_at DESC')
    .all(masterId, now - STUDENT_LAPSE_MS) as Array<{ account_id: string; tier_sought: number; enrolled_at: number }>;
  return rows.map((r) => ({ accountId: r.account_id, tierSought: r.tier_sought, since: r.enrolled_at }));
}

/** Takes a fighter on as a master's student, or keeps them on: the yard remembers when they were last seen. */
function keepStudent(masterId: string, accountId: string, tierSought: number, db: DatabaseSync, now: number): void {
  db.prepare(`INSERT INTO master_students (master_id, account_id, tier_sought, enrolled_at, last_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(master_id, account_id) DO UPDATE SET tier_sought = excluded.tier_sought, last_at = excluded.last_at,
      enrolled_at = CASE WHEN master_students.last_at <= ? THEN excluded.enrolled_at ELSE master_students.enrolled_at END`)
    .run(masterId, accountId, tierSought, now, now, now - STUDENT_LAPSE_MS);
}

/** A master's fee multiplier, moved for every week that has turned since it was last read. */
function masterMultiplier(masterId: string, db: DatabaseSync, now: number): number {
  const week = weekOf(now);
  const row = db.prepare('SELECT multiplier, week, climbs_this, climbs_last FROM master_fees WHERE master_id = ?').get(masterId) as
    { multiplier: number; week: number; climbs_this: number; climbs_last: number } | undefined;
  if (!row) {
    db.prepare('INSERT INTO master_fees (master_id, multiplier, week) VALUES (?, 1, ?)').run(masterId, week);
    return 1;
  }
  if (row.week >= week) return row.multiplier;
  let { multiplier, climbs_this: last, climbs_last: before } = row;
  for (let w = row.week; w < week; w++) {
    multiplier = nextFeeMultiplier(multiplier, last, before);
    before = last;
    last = 0;
  }
  db.prepare('UPDATE master_fees SET multiplier = ?, week = ?, climbs_this = 0, climbs_last = ? WHERE master_id = ?').run(multiplier, week, before, masterId);
  return multiplier;
}

function climbRow(accountId: string, db: DatabaseSync): { wins: number; paid_for: number | null; fee_seen: number | null } {
  db.prepare('INSERT OR IGNORE INTO tier_climb (account_id) VALUES (?)').run(accountId);
  return db.prepare('SELECT wins, paid_for, fee_seen FROM tier_climb WHERE account_id = ?').get(accountId) as
    { wins: number; paid_for: number | null; fee_seen: number | null };
}

/** A fight this account won (the killing blow): one more toward the next tier. */
export function recordWin(accountId: string, db: DatabaseSync = getDatabase()): void {
  if (!getRising(accountId, db)) return;
  climbRow(accountId, db);
  db.prepare('UPDATE tier_climb SET wins = wins + 1 WHERE account_id = ?').run(accountId);
}

/** The fighter's standing on the climb and the master's terms; remembers the fee seen, to tell next time if it rose. */
export function climbTerms(accountId: string, db: DatabaseSync = getDatabase(), now = Date.now()): ClimbTerms {
  const rising = getRising(accountId, db);
  const tier = rising?.tier ?? CLIMB.startTier;
  const row = climbRow(accountId, db);
  const standing = climbStanding(tier, row.wins);
  // A Vakna climbs the fighting tiers too, with their nation's master, beside their craft tiers.
  const master = rising ? masterFor(rising.vakna ? 'Shaper' : rising.role, rising.element) : null;
  const fee = master && standing.next ? trainingFee(standing.next, masterMultiplier(master, db, now)) : 0;
  const feeRose = row.fee_seen !== null && fee > row.fee_seen;
  if (master && standing.next) db.prepare('UPDATE tier_climb SET fee_seen = ? WHERE account_id = ?').run(fee, accountId);
  const students = master ? studentsOf(master, db, now) : [];
  return {
    ...standing, master, fee, paid: standing.next !== null && row.paid_for === standing.next, feeRose, purse: getAccountBalance(accountId, db),
    students: students.length, student: students.some((st) => st.accountId === accountId),
  };
}

/**
 * Asks the master to take the fighter on for the next tier: qualified and able to pay, the fee goes to the master.
 * The fee is only taken where the trial it pays for can be recorded (`trialsRecorded`).
 */
export function enrol(accountId: string, trialsRecorded: boolean, db: DatabaseSync = getDatabase(), now = Date.now()): EnrolOutcome {
  const t = climbTerms(accountId, db, now);
  if (!t.master) return { outcome: 'refused', reason: 'no_master', fee: 0 };
  if (!trialsRecorded) return { outcome: 'refused', reason: 'no_trials', fee: t.fee };
  if (t.next === null) return { outcome: 'refused', reason: 'top', fee: 0 };
  if (t.paid) return { outcome: 'accepted', fee: 0, next: t.next };
  if (!t.qualified) return { outcome: 'refused', reason: 'not_qualified', fee: t.fee };
  // A wallet player's coin is in the wallet: the fee comes from what they have paid the treasury, topped up first.
  if (isChainAccount(accountId, db)) {
    const credit = chainCredit(accountId, db);
    if (credit < t.fee) return { outcome: 'refused', reason: 'short', fee: t.fee, pay: t.fee - Math.max(0, credit) };
  } else if (t.purse < t.fee) return { outcome: 'refused', reason: 'short', fee: t.fee };
  const { master, next, fee } = t;
  withSavepoint(db, () => {
    if (fee > 0) recordTransaction({ from: accountId, to: master, amount: fee, reason: 'training_tithe', metadata: { tier: next } }, db);
    db.prepare('UPDATE tier_climb SET paid_for = ? WHERE account_id = ?').run(next, accountId);
    keepStudent(master, accountId, next, db, now);
  });
  return { outcome: 'accepted', fee, next };
}

/** The fighter won the trial they paid for: the tier rises for good, wins start again, the master counts a climb. */
export function trialWon(accountId: string, db: DatabaseSync = getDatabase(), now = Date.now()): { tier: number } {
  const t = climbTerms(accountId, db, now);
  if (!t.master || t.next === null || !t.paid) throw new Error('No trial was paid for');
  db.prepare('UPDATE risings SET tier = ? WHERE account_id = ?').run(t.next, accountId);
  db.prepare('UPDATE tier_climb SET wins = 0, paid_for = NULL WHERE account_id = ?').run(accountId);
  masterMultiplier(t.master, db, now);
  db.prepare('UPDATE master_fees SET climbs_this = climbs_this + 1 WHERE master_id = ?').run(t.master);
  // A student who reached the top has nothing left to learn here; the rest stay on for the next tier.
  if (t.next >= 7) db.prepare('DELETE FROM master_students WHERE master_id = ? AND account_id = ?').run(t.master, accountId);
  else keepStudent(t.master, accountId, t.next + 1, db, now);
  return { tier: t.next };
}
