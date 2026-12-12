import type { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import {
  AWAKENING, BURNED_ACCOUNT_ID, awakeningChance, awakeningRefusal, nextSeasonAt, seasonOf, seasonShrine, awakeningShrineName,
  type AwakeningRefusal,
} from '@elements/shared';
import { withSavepoint } from './satchelService.js';
import { getDatabase, getRising } from '../db.js';
import { recordTransaction } from './ledgerService.js';
import { getCraftSkill } from './forgeService.js';
import { canSpend, requireCoin } from './feeCredit.js';

/** Everything a Hush sees at the shrine before trying: whether it will take them, what it burns, the chance. */
export interface AwakeningTerms {
  season: number;
  shrine: string;
  shrineName: string;
  nextSeasonAt: number;
  burn: number;
  chance: number;
  refusal: AwakeningRefusal | null;
  vakna: boolean;
}

export type AwakeningOutcome =
  | { outcome: 'refused'; reason: AwakeningRefusal; terms: AwakeningTerms }
  | { outcome: 'awakened'; element: string; burned: number }
  | { outcome: 'hush'; burned: number };

/** Everyone risen, and how many of them are Vakna. */
function population(db: DatabaseSync): { all: number; vakna: number } {
  const row = db.prepare('SELECT COUNT(*) AS all_n, SUM(CASE WHEN vakna_at IS NOT NULL THEN 1 ELSE 0 END) AS vakna_n FROM risings').get() as { all_n: number; vakna_n: number | null };
  return { all: row.all_n, vakna: row.vakna_n ?? 0 };
}

/** The shrine's terms for this account standing at `shrineId` (null: at no shrine). */
export function awakeningTerms(accountId: string, shrineId: string | null, db: DatabaseSync = getDatabase(), now = Date.now()): AwakeningTerms {
  const rising = getRising(accountId, db);
  const season = seasonOf(now);
  const shrine = seasonShrine(season);
  const pop = population(db);
  const tried = db.prepare('SELECT 1 FROM awakenings WHERE account_id = ? AND season = ?').get(accountId, season) !== undefined;
  const refusal = rising ? awakeningRefusal({
    role: rising.role, vakna: !!rising.vakna, craftTier: getCraftSkill(accountId, db).tier, shrine: shrineId, seasonShrine: shrine,
    triedThisSeason: tried, purse: canSpend(accountId, db), vaknaCount: pop.vakna, population: pop.all,
  }) : 'not_hush';
  return {
    season, shrine, shrineName: awakeningShrineName(shrine), nextSeasonAt: nextSeasonAt(now), burn: AWAKENING.burn,
    chance: awakeningChance(pop.all), refusal, vakna: !!rising?.vakna,
  };
}

/**
 * A Hush tries to awaken at the season's shrine: the burn is taken whatever comes of it, the try is spent for the
 * season, and the roll (the server's secure random source) decides. Awakened, they keep their nation and gain
 * its element to bend.
 */
export function tryAwakening(
  accountId: string, shrineId: string | null, db: DatabaseSync = getDatabase(), now = Date.now(),
  roll: () => number = () => randomInt(0, 2 ** 47) / 2 ** 47,
): AwakeningOutcome {
  const terms = awakeningTerms(accountId, shrineId, db, now);
  if (terms.refusal) return { outcome: 'refused', reason: terms.refusal, terms };
  const rising = getRising(accountId, db)!;
  // A wallet player short of what they've paid in is asked to pay the burn first, before anything is rolled.
  requireCoin(accountId, AWAKENING.burn, `The shrine asks ${AWAKENING.burn} CHROMA`, db);
  const awakened = roll() < terms.chance;
  // The burn, the spent try and the awakening stand or fall together.
  withSavepoint(db, () => {
    db.prepare('INSERT INTO awakenings (account_id, season, shrine_id, tried_at, awakened) VALUES (?, ?, ?, ?, ?)').run(accountId, terms.season, terms.shrine, now, awakened ? 1 : 0);
    recordTransaction({ from: accountId, to: BURNED_ACCOUNT_ID, amount: AWAKENING.burn, reason: 'awakening_burn', metadata: { season: terms.season, shrine: terms.shrine }, timestamp: now }, db);
    if (awakened) db.prepare('UPDATE risings SET vakna_at = ? WHERE account_id = ?').run(now, accountId);
  });
  if (!awakened) return { outcome: 'hush', burned: AWAKENING.burn };
  return { outcome: 'awakened', element: rising.element ?? 'IGNIS', burned: AWAKENING.burn };
}
