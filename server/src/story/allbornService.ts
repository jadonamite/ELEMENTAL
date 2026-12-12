import type { DatabaseSync } from 'node:sqlite';
import { allbornRecord } from '@elements/shared';
import { getDatabase } from '../db.js';

/** The records of the Allborn this account has read. */
export function allbornFound(accountId: string, db: DatabaseSync = getDatabase()): string[] {
  return (db.prepare('SELECT record_id FROM allborn_found WHERE account_id = ? ORDER BY found_at').all(accountId) as Array<{ record_id: string }>)
    .map((r) => r.record_id).filter((id) => allbornRecord(id));
}

/** Keeps that the account read a record; reading one twice changes nothing. Unknown records are refused. */
export function readAllborn(accountId: string, recordId: string, db: DatabaseSync = getDatabase(), now = Date.now()): string[] {
  if (!allbornRecord(recordId)) throw new Error('No such record');
  db.prepare('INSERT OR IGNORE INTO allborn_found (account_id, record_id, found_at) VALUES (?, ?, ?)').run(accountId, recordId, now);
  return allbornFound(accountId, db);
}
