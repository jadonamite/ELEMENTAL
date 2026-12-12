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
import { buryCache, fadeCaches } from './treasureService.js';
import { requireCoin } from '../economy/feeCredit.js';
import { withSavepoint } from '../economy/satchelService.js';

interface RumourRow {
  id: number; sealed_at: number; opens_by: number; seal: string;
  kind: number; target: number; at: number; salt: string; opened_at: number | null; applied_at: number | null;
  /** 1 when Rumours.sol sealed it: kind, target and at stay -1 until the contract opens it. */
  chain: number;
}

/**
 * Rumours.sol, when it is deployed: it seals each event under encryption and opens it with a proof. Without
 * it the server rolls the event itself and posts a hash of the roll as the seal.
 */
export interface RumourChain {
  seal(id: number): Promise<void>;
  openRumour(id: number): Promise<{ kind: number; target: number; at: number }>;
  /** Whether its time has come, asked of the contract without opening the time itself. */
  isDue?(id: number, round: number): Promise<boolean>;
}
let chain: RumourChain | null = null;
const inFlight = new Map<string, Promise<void>>();
export function useRumourChain(c: RumourChain | null): void { chain = c; openTried.clear(); dueAsked.clear(); }
/** Waits for the chain calls under way (tests, and a clean shutdown). */
export async function rumourChainSettled(): Promise<void> { while (inFlight.size) await Promise.all([...inFlight.values()]); }
const track = (key: string, work: () => Promise<void>): void => {
  if (inFlight.has(key)) return;
  const p = work().catch((e) => { console.log(`[rumours] ${key}: ${e instanceof Error ? e.message : e}`); }).finally(() => inFlight.delete(key));
  inFlight.set(key, p);
};
const OPEN_RETRY_MS = 60_000;
const openTried = new Map<number, number>();
/** How often the director asks the contract whether a sealed rumour's time has come. */
export const DUE_POLL_MS = 5 * 60_000;
const dueAsked = new Map<number, number>();

/** A rumour on chain that would not open long after its time: taken down, freeing its place on the board. */
export const WITHDRAWN = 2;
/** How long past its latest time the director keeps trying to open a rumour on chain. */
export const CHAIN_OPEN_GRACE_MS = 2 * 60 * 60 * 1000;

/** The seal a board shows for a rumour Rumours.sol holds: where to check it. */
export const CHAIN_SEAL = 'Sealed under the board\'s wax';

export type Roll = (below: number) => number;
const secureRoll: Roll = (below) => randomInt(below);

/** The seal posted with a rumour: what the roll was, hashed with a salt that is published when it opens. */
export const rumourSeal = (id: number, kind: number, target: number, at: number, salt: string): string =>
  createHash('sha256').update(`${id}:${kind}:${target}:${at}:${salt}`).digest('hex');

/** Seals the next event. Nobody reads it until it is paid for or opens. */
export function sealRumour(now: number, db: DatabaseSync = getDatabase(), roll: Roll = secureRoll): number {
  const id = ((db.prepare('SELECT MAX(id) AS id FROM rumours').get() as { id: number | null }).id ?? 0) + 1;
  const rollOffChain = (): { kind: number; target: number; at: number; salt: string; seal: string } => {
    const kind = pickRange(RUMOUR_KINDS, roll(RUMOUR_ROLL)).code;
    const target = pickRange(RUMOUR_TARGETS, roll(RUMOUR_ROLL)).code;
    const at = now + (RUMOURS.minDelaySeconds + roll(RUMOURS.windowSeconds)) * 1000;
    const salt = randomBytes(16).toString('hex');
    return { kind, target, at, salt, seal: rumourSeal(id, kind, target, at, salt) };
  };
  if (chain) {
    const sealer = chain;
    db.prepare('INSERT INTO rumours (id, sealed_at, opens_by, seal, kind, target, at, salt, chain) VALUES (?, ?, ?, ?, -1, -1, -1, \'\', 1)')
      .run(id, now, rumourOpensBy(now), CHAIN_SEAL);
    // If the chain will not take it, the director rolls it here instead, so the board never runs dry.
    track(`seal:${id}`, () => sealer.seal(id).catch((e) => {
      const r = rollOffChain();
      db.prepare('UPDATE rumours SET kind = ?, target = ?, at = ?, salt = ?, seal = ?, chain = 0 WHERE id = ? AND chain = 1')
        .run(r.kind, r.target, r.at, r.salt, r.seal, id);
      throw e;
    }));
    return id;
  }
  const r = rollOffChain();
  db.prepare('INSERT INTO rumours (id, sealed_at, opens_by, seal, kind, target, at, salt) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
    .run(id, now, rumourOpensBy(now), r.seal, r.kind, r.target, r.at, r.salt);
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

/** Asks the contract to open a sealed rumour, and applies it. Safe to call again: opening is asked once. */
async function openOnChain(opener: RumourChain, r: RumourRow, now: number, db: DatabaseSync): Promise<void> {
  const o = await opener.openRumour(r.id).catch((e: unknown) => {
    // Sealing may never have reached the chain (a restart mid-seal): past the grace it comes down.
    if (now > r.opens_by + CHAIN_OPEN_GRACE_MS) {
      db.prepare('UPDATE rumours SET chain = ?, opened_at = ?, applied_at = ? WHERE id = ? AND opened_at IS NULL').run(WITHDRAWN, now, now, r.id);
    }
    throw e;
  });
  if (!rumourKind(o.kind) || !rumourTarget(o.target)) throw new Error(`rumour ${r.id} opened outside the table`);
  db.prepare('UPDATE rumours SET kind = ?, target = ?, at = ?, opened_at = ? WHERE id = ? AND opened_at IS NULL').run(o.kind, o.target, o.at, Math.max(now, Date.now()), r.id);
  const opened = db.prepare('SELECT * FROM rumours WHERE id = ?').get(r.id) as unknown as RumourRow;
  if (opened.applied_at == null) apply(opened, Math.max(now, Date.now()), db);
}

/**
 * The director's beat: seal a new rumour when the boards run short, open those whose time has come, and
 * apply them. Safe to call as often as one likes.
 */
export function tickRumours(now: number = Date.now(), db: DatabaseSync = getDatabase(), roll: Roll = secureRoll): void {
  fadeCaches(now, db);
  if (sealedCount(db) < RUMOURS.keepSealed && now - lastSealed(db) >= RUMOURS.everyMs) sealRumour(now, db, roll);
  for (const r of db.prepare('SELECT * FROM rumours WHERE opened_at IS NULL AND chain = 0 AND at <= ?').all(now) as unknown as RumourRow[]) {
    db.prepare('UPDATE rumours SET opened_at = ? WHERE id = ?').run(now, r.id);
  }
  // One sealed on chain opens at its time: from the earliest it can fall, the director asks the contract every
  // few minutes whether it is due (only yes or no opens), and opens it on yes. At the latest it can fall it
  // opens whatever the answer, so a contract that never answers can't hold it back.
  if (chain) {
    const opener = chain;
    const earliest = now - RUMOURS.minDelaySeconds * 1000;
    for (const r of db.prepare('SELECT * FROM rumours WHERE opened_at IS NULL AND chain = 1 AND sealed_at <= ? AND opens_by > ?').all(earliest, now) as unknown as RumourRow[]) {
      if (!opener.isDue || now - (dueAsked.get(r.id) ?? -Infinity) < DUE_POLL_MS) continue;
      dueAsked.set(r.id, now);
      const ask = opener.isDue.bind(opener);
      track(`due:${r.id}`, async () => {
        if (await ask(r.id, Math.floor(now / DUE_POLL_MS))) await openOnChain(opener, r, now, db);
      });
    }
    for (const r of db.prepare('SELECT * FROM rumours WHERE opened_at IS NULL AND chain = 1 AND opens_by <= ?').all(now) as unknown as RumourRow[]) {
      // A refused open is tried again a minute later, not on every read of the board.
      if (now - (openTried.get(r.id) ?? -Infinity) < OPEN_RETRY_MS) continue;
      openTried.set(r.id, now);
      track(`open:${r.id}`, () => openOnChain(opener, r, now, db));
    }
  }
  for (const r of db.prepare('SELECT * FROM rumours WHERE opened_at IS NOT NULL AND applied_at IS NULL').all() as unknown as RumourRow[]) {
    apply(r, now, db);
  }
  // A held event ends on its own; the director clears its flag so the markets settle.
  db.prepare("UPDATE world_director_events SET active = 0 WHERE id LIKE 'rumour_%' AND active = 1 AND expires_at <= ?").run(now);
}

export interface SealedView { id: number; seal: string; sealedAt: number; price: number; read: { words: string; at: number; when: string } | null; onChain?: boolean }
export interface OpenedView { id: number; seal: string; sealedAt: number; words: string; at: number; when: string; holding: boolean; proof: { kind: number; target: number; at: number; salt: string }; onChain?: boolean }
export interface BoardRumours { sealed: SealedView[]; opened: OpenedView[]; pinnedMaps: number }

/** What a notice board shows this player: the sealed rumours (with what they paid to read) and the latest opened. */
export function boardRumours(accountId: string | null, now: number = Date.now(), db: DatabaseSync = getDatabase()): BoardRumours {
  tickRumours(now, db);
  const read = new Set(accountId
    ? (db.prepare('SELECT rumour_id FROM rumour_reads WHERE account_id = ?').all(accountId) as { rumour_id: number }[]).map((r) => r.rumour_id)
    : []);
  const sealed = (db.prepare('SELECT * FROM rumours WHERE opened_at IS NULL ORDER BY id').all() as unknown as RumourRow[]).map((r): SealedView => {
    // The server cannot read one the contract holds: a buyer's browser decrypts it.
    if (r.chain) return { id: r.id, seal: r.seal, sealedAt: r.sealed_at, price: RUMOURS.price, read: null, onChain: true };
    const d = decode(r);
    return { id: r.id, seal: r.seal, sealedAt: r.sealed_at, price: RUMOURS.price, read: read.has(r.id) ? { words: rumourWords(d.kind, d.nation), at: r.at, when: rumourWhen(r.at, now) } : null };
  });
  const opened = (db.prepare(`SELECT * FROM rumours WHERE opened_at IS NOT NULL AND chain != ${WITHDRAWN} ORDER BY id DESC LIMIT ?`).all(RUMOURS.boardOpened) as unknown as RumourRow[]).map((r): OpenedView => {
    const d = decode(r);
    return { id: r.id, seal: r.seal, sealedAt: r.sealed_at, words: rumourWords(d.kind, d.nation), at: r.at, when: rumourWhen(r.at, now), holding: rumourHolds(r.at, now), proof: { kind: r.kind, target: r.target, at: r.at, salt: r.salt }, ...(r.chain ? { onChain: true } : {}) };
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
  if (r.chain) throw new Error('The board takes this one from your kept purse, not from your hand');
  const had = db.prepare('SELECT 1 FROM rumour_reads WHERE rumour_id = ? AND account_id = ?').get(rumourId, accountId);
  if (!had) {
    requireCoin(accountId, RUMOURS.price, `A rumour costs ${RUMOURS.price} CHROMA, and you carry less`, db);
    withSavepoint(db, () => {
      recordTransaction({ id: `rumour:${rumourId}:${accountId}`, from: accountId, to: TREASURY_ACCOUNT_ID, amount: RUMOURS.price, reason: 'rumour_bought', refId: String(rumourId) }, db);
      db.prepare('INSERT INTO rumour_reads (rumour_id, account_id, read_at) VALUES (?, ?, ?)').run(rumourId, accountId, now);
    });
  }
  const d = decode(r);
  return { id: r.id, seal: r.seal, sealedAt: r.sealed_at, price: RUMOURS.price, read: { words: rumourWords(d.kind, d.nation), at: r.at, when: rumourWhen(r.at, now) } };
}

/** A caravan in town lowers that nation's prices while it stays. */
export function activeCaravan(nation: string, now: number, db: DatabaseSync = getDatabase()): boolean {
  return !!db.prepare("SELECT 1 FROM world_director_events WHERE nation = ? AND event_type = 'caravan' AND active = 1 AND started_at <= ? AND expires_at > ? LIMIT 1")
    .get(nation, now, now);
}
