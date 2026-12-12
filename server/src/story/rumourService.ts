// The world director's rumours (BUILD-LIST 7). It seals the next world event before it happens and pins
// it to the notice boards: the roll stays secret, and only its seal (a hash of the roll and a secret salt)
// is posted, so anyone can check afterwards that the event was decided when the board said. A player may
// pay to read it early. At its time it opens for everyone, and the director applies it to the world.
import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, randomInt } from 'node:crypto';
import {
  CARAVANS_CONFIG, RUMOUR_KINDS, RUMOUR_ROLL, RUMOUR_TARGETS, RUMOURS, TREASURY_ACCOUNT_ID,
  pickRange, rumourHolds, rumourKind, rumourOpensBy, rumourTarget, rumourWhen, rumourWords,
  type RumourKind, type RumourNation,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import { getAccountBalance, recordTransaction } from '../economy/ledgerService.js';
import { buryCache } from './treasureService.js';

interface RumourRow {
  id: number; sealed_at: number; opens_by: number; seal: string;
  kind: number; target: number; at: number; salt: string; opened_at: number | null; applied_at: number | null;
}

export type Roll = (below: number) => number;
const secureRoll: Roll = (below) => randomInt(below);

/** The seal posted with a rumour: what the roll was, hashed with a salt that is published when it opens. */
export const rumourSeal = (id: number, kind: number, target: number, at: number, salt: string): string =>
  createHash('sha256').update(`${id}:${kind}:${target}:${at}:${salt}`).digest('hex');

/** Seals the next event. Nobody reads it until it is paid for or opens. */
export function sealRumour(now: number, db: DatabaseSync = getDatabase(), roll: Roll = secureRoll): number {
  const kind = pickRange(RUMOUR_KINDS, roll(RUMOUR_ROLL)).code;
  const target = pickRange(RUMOUR_TARGETS, roll(RUMOUR_ROLL)).code;
  const at = now + (RUMOURS.minDelaySeconds + roll(RUMOURS.windowSeconds)) * 1000;
  const salt = randomBytes(16).toString('hex');
  const id = ((db.prepare('SELECT MAX(id) AS id FROM rumours').get() as { id: number | null }).id ?? 0) + 1;
  db.prepare('INSERT INTO rumours (id, sealed_at, opens_by, seal, kind, target, at, salt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, now, rumourOpensBy(now), rumourSeal(id, kind, target, at, salt), kind, target, at, salt);
  return id;
}

const sealedCount = (db: DatabaseSync): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM rumours WHERE opened_at IS NULL').get() as { n: number }).n;
const lastSealed = (db: DatabaseSync): number =>
  (db.prepare('SELECT MAX(sealed_at) AS t FROM rumours').get() as { t: number | null }).t ?? 0;

/** What a rumour is, by its codes. */
function decode(r: RumourRow): { kind: RumourKind; nation: RumourNation; town: string } {
  const t = rumourTarget(r.target)!;
  return { kind: rumourKind(r.kind)!.id, nation: t.id, town: t.town };
}

/** Puts an opened event into the world: a firestorm or a caravan at a nation's markets, or a cache. */
function apply(r: RumourRow, now: number, db: DatabaseSync): void {
  const { kind, nation } = decode(r);
  if (kind === 'cache') {
    buryCache({ source: 'board', rumourId: r.id, now }, db);
  } else {
    const route = kind === 'firestorm'
      ? CARAVANS_CONFIG.routes.find((x) => x.fromNation === nation || x.toNation === nation)?.id ?? null
      : null;
    db.prepare(`INSERT OR IGNORE INTO world_director_events (id, nation, event_type, closed_route, started_at, expires_at, active)
      VALUES (?, ?, ?, ?, ?, ?, 1)`).run(`rumour_${r.id}`, nation, kind, route, r.at, r.at + RUMOURS.lastsMs);
  }
  db.prepare('UPDATE rumours SET applied_at = ? WHERE id = ?').run(now, r.id);
}

/**
 * The director's beat: seal a new rumour when the boards run short, open those whose time has come, and
 * apply them. Safe to call as often as one likes.
 */
export function tickRumours(now: number = Date.now(), db: DatabaseSync = getDatabase(), roll: Roll = secureRoll): void {
  if (sealedCount(db) < RUMOURS.keepSealed && now - lastSealed(db) >= RUMOURS.everyMs) sealRumour(now, db, roll);
  for (const r of db.prepare('SELECT * FROM rumours WHERE opened_at IS NULL AND at <= ?').all(now) as unknown as RumourRow[]) {
    db.prepare('UPDATE rumours SET opened_at = ? WHERE id = ?').run(now, r.id);
  }
  for (const r of db.prepare('SELECT * FROM rumours WHERE opened_at IS NOT NULL AND applied_at IS NULL').all() as unknown as RumourRow[]) {
    apply(r, now, db);
  }
  // A held event ends on its own; the director clears its flag so the markets settle.
  db.prepare("UPDATE world_director_events SET active = 0 WHERE id LIKE 'rumour_%' AND active = 1 AND expires_at <= ?").run(now);
}

export interface SealedView { id: number; seal: string; sealedAt: number; price: number; read: { words: string; at: number; when: string } | null }
export interface OpenedView { id: number; seal: string; words: string; at: number; when: string; holding: boolean; proof: { kind: number; target: number; at: number; salt: string } }
export interface BoardRumours { sealed: SealedView[]; opened: OpenedView[]; pinnedMaps: number }

/** What a notice board shows this player: the sealed rumours (with what they paid to read) and the latest opened. */
export function boardRumours(accountId: string | null, now: number = Date.now(), db: DatabaseSync = getDatabase()): BoardRumours {
  tickRumours(now, db);
  const read = new Set(accountId
    ? (db.prepare('SELECT rumour_id FROM rumour_reads WHERE account_id = ?').all(accountId) as { rumour_id: number }[]).map((r) => r.rumour_id)
    : []);
  const sealed = (db.prepare('SELECT * FROM rumours WHERE opened_at IS NULL ORDER BY id').all() as unknown as RumourRow[]).map((r): SealedView => {
    const d = decode(r);
    return { id: r.id, seal: r.seal, sealedAt: r.sealed_at, price: RUMOURS.price, read: read.has(r.id) ? { words: rumourWords(d.kind, d.nation), at: r.at, when: rumourWhen(r.at, now) } : null };
  });
  const opened = (db.prepare('SELECT * FROM rumours WHERE opened_at IS NOT NULL ORDER BY id DESC LIMIT ?').all(RUMOURS.boardOpened) as unknown as RumourRow[]).map((r): OpenedView => {
    const d = decode(r);
    return { id: r.id, seal: r.seal, words: rumourWords(d.kind, d.nation), at: r.at, when: rumourWhen(r.at, now), holding: rumourHolds(r.at, now), proof: { kind: r.kind, target: r.target, at: r.at, salt: r.salt } };
  });
  const pinnedMaps = (db.prepare('SELECT COUNT(*) AS n FROM treasure_maps m JOIN caches c ON c.id = m.cache_id WHERE m.holder IS NULL AND c.claimed_by IS NULL').get() as { n: number }).n;
  return { sealed, opened, pinnedMaps };
}

/** Pays the price and reads a sealed rumour early. */
export function buyRumour(accountId: string, rumourId: number, now: number = Date.now(), db: DatabaseSync = getDatabase()): SealedView {
  tickRumours(now, db);
  const r = db.prepare('SELECT * FROM rumours WHERE id = ?').get(rumourId) as unknown as RumourRow | undefined;
  if (!r) throw new Error('No such rumour');
  if (r.opened_at != null) throw new Error('That rumour is already posted for everyone');
  const had = db.prepare('SELECT 1 FROM rumour_reads WHERE rumour_id = ? AND account_id = ?').get(rumourId, accountId);
  if (!had) {
    if (getAccountBalance(accountId, db) < RUMOURS.price) throw new Error(`A rumour costs ${RUMOURS.price} CHROMA, and you carry less`);
    recordTransaction({ id: `rumour:${rumourId}:${accountId}`, from: accountId, to: TREASURY_ACCOUNT_ID, amount: RUMOURS.price, reason: 'rumour_bought', refId: String(rumourId) }, db);
    db.prepare('INSERT INTO rumour_reads (rumour_id, account_id, read_at) VALUES (?, ?, ?)').run(rumourId, accountId, now);
  }
  const d = decode(r);
  return { id: r.id, seal: r.seal, sealedAt: r.sealed_at, price: RUMOURS.price, read: { words: rumourWords(d.kind, d.nation), at: r.at, when: rumourWhen(r.at, now) } };
}

/** A caravan in town lowers that nation's prices while it stays. */
export function activeCaravan(nation: string, now: number, db: DatabaseSync = getDatabase()): boolean {
  return !!db.prepare("SELECT 1 FROM world_director_events WHERE nation = ? AND event_type = 'caravan' AND active = 1 AND started_at <= ? AND expires_at > ? LIMIT 1")
    .get(nation, now, now);
}
