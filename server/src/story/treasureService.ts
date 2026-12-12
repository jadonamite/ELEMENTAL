// Treasure maps (BUILD-LIST 7). A cache is buried at a secret spot in one of IGNIS's dig squares; a map
// is the right to read that spot. Maps come from fallen foes' chests now and then, or are pinned to the
// notice board when a cache rumour opens. A dig is judged where the room has the digger standing, never
// where the browser says, and the first find claims the cache: its loot drops at the digger's feet.
import type { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { DIG_SQUARES, TREASURE, digFinds, digSquare, offsetIn, squareAt, type DigSquare } from '@elements/shared';
import { getDatabase } from '../db.js';
import { recordTransaction, getAccountBalance } from '../economy/ledgerService.js';
import { getMerchant, saveMerchant } from '../economy/merchantService.js';
import { requireCoin } from '../economy/feeCredit.js';
import { withSavepoint } from '../economy/satchelService.js';

export type Roll = (below: number) => number;
const secureRoll: Roll = (below) => randomInt(below);

interface CacheRow { id: number; square: string; spot_x: number; spot_z: number; buried_at: number; rumour_id: number | null; claimed_by: string | null; claimed_at: number | null; chain: number }

/** Where a cache's spot lives: in the ledger, or sealed on Maps.sol (being buried, then ready to dig). */
export const LEDGER = 0;
export const BURYING = 1;
export const SEALED = 2;

/** What the treasure service needs from Maps.sol. */
export interface MapChain {
  canHold(accountId: string): boolean;
  bury(cacheId: number, square: DigSquare): Promise<void>;
  drawMap(mapId: number, cacheId: number, accountId: string): Promise<void>;
  dig(cacheId: number, accountId: string, x: number, z: number, key: string): Promise<{ found: boolean; claimed: boolean }>;
  /** The wallet a sealed map is handed to, when this player has one. */
  walletOf?(accountId: string): string | null;
  /** True when Maps.sol has map `mapId` in this player's wallet. */
  holderIs?(mapId: number, accountId: string): Promise<boolean>;
  /** Who Maps.sol has holding map `mapId`: the account bound to that wallet, or `wallet:<address>` for one no player has. */
  holderOf?(mapId: number): Promise<string>;
}

let chain: MapChain | null = null;
const inFlight = new Set<Promise<unknown>>();
const track = <T>(p: Promise<T>): Promise<T> => {
  inFlight.add(p);
  void p.finally(() => inFlight.delete(p)).catch(() => {});
  return p;
};

/**
 * From here on, caches for players with a wallet are buried and dug on Maps.sol. A burial cut off by a
 * restart goes back to the ledger, whose spot was kept until the contract had sealed its own.
 */
export function useMapChain(c: MapChain | null, db?: DatabaseSync): void {
  chain = c;
  if (c) (db ?? getDatabase()).prepare('UPDATE caches SET chain = ? WHERE chain = ?').run(LEDGER, BURYING);
}

/** Waits for every burial still going out to the chain (tests and shutdown). */
export async function mapChainSettled(): Promise<void> {
  while (inFlight.size) await Promise.allSettled([...inFlight]);
}

/**
 * Seals a cache's spot on chain for `holder`: the server forgets its own roll. If the chain refuses,
 * the cache goes back to the ledger with `fallback` as its spot, so the map still works.
 */
function sealOnChain(cacheId: number, mapId: number, holder: string, square: DigSquare, fallback: { x: number; z: number }, db: DatabaseSync): void {
  const c = chain!;
  // The ledger's spot is kept (and never shown) until the contract has sealed its own; then it goes.
  db.prepare('UPDATE caches SET spot_x = ?, spot_z = ?, chain = ? WHERE id = ?').run(fallback.x, fallback.z, BURYING, cacheId);
  void track((async () => {
    await c.bury(cacheId, square);
    await c.drawMap(mapId, cacheId, holder);
    db.prepare('UPDATE caches SET spot_x = -1, spot_z = -1, chain = ? WHERE id = ? AND chain = ?').run(SEALED, cacheId, BURYING);
  })().catch(() => {
    db.prepare('UPDATE caches SET chain = ? WHERE id = ? AND chain = ?').run(LEDGER, cacheId, BURYING);
  }));
}

const openCaches = (db: DatabaseSync): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM caches WHERE claimed_by IS NULL').get() as { n: number }).n;
const heldMaps = (accountId: string, db: DatabaseSync): number =>
  (db.prepare('SELECT COUNT(*) AS n FROM treasure_maps m JOIN caches c ON c.id = m.cache_id WHERE m.holder = ? AND c.claimed_by IS NULL').get(accountId) as { n: number }).n;

/**
 * Buries a cache and draws its map: for a player (from a chest) or pinned to the board (from a cache
 * rumour). A chest gives no map when the world already holds its share of caches, or the player carries
 * all the maps they may.
 */
export function buryCache(
  opts: { source: 'chest' | 'board' | 'keeper'; holder?: string; rumourId?: number; now?: number },
  db: DatabaseSync = getDatabase(),
  roll: Roll = secureRoll,
): { cacheId: number; mapId: number; square: DigSquare } | null {
  const now = opts.now ?? Date.now();
  if (opts.source !== 'board') {
    if (!opts.holder || openCaches(db) >= TREASURE.openCaches || heldMaps(opts.holder, db) >= TREASURE.mapsHeld) return null;
  }
  const square = DIG_SQUARES[roll(DIG_SQUARES.length)]!;
  const spot = { x: roll(square.size), z: roll(square.size) };
  const cache = db.prepare('INSERT INTO caches (square, spot_x, spot_z, buried_at, rumour_id) VALUES (?, ?, ?, ?, ?)')
    .run(square.id, spot.x, spot.z, now, opts.rumourId ?? null);
  const cacheId = Number(cache.lastInsertRowid);
  const map = db.prepare('INSERT INTO treasure_maps (cache_id, holder, drawn_at, source) VALUES (?, ?, ?, ?)')
    .run(cacheId, opts.source === 'board' ? null : opts.holder!, now, opts.source);
  const mapId = Number(map.lastInsertRowid);
  // A board map is rolled here and sealed when someone with a wallet takes it.
  if (opts.source !== 'board' && chain?.canHold(opts.holder!)) sealOnChain(cacheId, mapId, opts.holder!, square, spot, db);
  return { cacheId, mapId, square };
}

/** Who a cache that washed out is marked as claimed by: no account, so nobody can dig it or be paid for it. */
export const FADED = 'faded:';

/**
 * Takes down board maps nobody took in a day and washes out caches nobody dug in two weeks, so idle maps
 * don't hold the world's share of caches (TREASURE.openCaches) for ever. A cache still being sealed on
 * chain waits for its burial to finish.
 */
export function fadeCaches(now: number = Date.now(), db: DatabaseSync = getDatabase()): number {
  const pinned = db.prepare(`UPDATE caches SET claimed_by = ?, claimed_at = ? WHERE claimed_by IS NULL AND chain != ? AND buried_at <= ?
    AND id IN (SELECT cache_id FROM treasure_maps WHERE holder IS NULL)`).run(FADED, now, BURYING, now - TREASURE.pinnedForMs);
  const held = db.prepare('UPDATE caches SET claimed_by = ?, claimed_at = ? WHERE claimed_by IS NULL AND chain != ? AND buried_at <= ?')
    .run(FADED, now, BURYING, now - TREASURE.heldForMs);
  return Number(pinned.changes) + Number(held.changes);
}

/** When this player may next buy a surveyor's map, or 0 if they may now. */
export function nextMapSale(accountId: string, now: number, db: DatabaseSync = getDatabase()): number {
  const last = db.prepare("SELECT MAX(drawn_at) AS at FROM treasure_maps WHERE holder = ? AND source = 'keeper'").get(accountId) as { at: number | null };
  return last.at !== null && now - last.at < TREASURE.mapsSoldEveryMs ? last.at + TREASURE.mapsSoldEveryMs : 0;
}

/**
 * Buys a surveyor's map at the map seller's stall: the keeper's purse takes the price, and a cache is
 * buried for the buyer. One a day, and only while the world has room for another cache.
 */
export function buyMap(accountId: string, now: number = Date.now(), db: DatabaseSync = getDatabase(), roll: Roll = secureRoll): MapView {
  const keeper = getMerchant(TREASURE.mapSeller, db);
  if (!keeper || keeper.status !== 'open') throw new Error('The stall is shut');
  if (nextMapSale(accountId, now, db)) throw new Error('Dari has drawn you a map today already. Come back tomorrow');
  if (heldMaps(accountId, db) >= TREASURE.mapsHeld) throw new Error(`You carry ${TREASURE.mapsHeld} maps already. Dig one up first`);
  if (openCaches(db) >= TREASURE.openCaches) throw new Error('Dari has no new ground to draw. Every cache Dari knows of is spoken for');
  requireCoin(accountId, TREASURE.mapPrice, `A surveyor's map costs ${TREASURE.mapPrice} CHROMA`, db);
  // Paid first, so a map is only ever drawn (and perhaps sealed on chain) once the coin has moved.
  // In one savepoint: if the cache can't be buried, the coin goes back and nothing is lost.
  const out = withSavepoint(db, () => {
    recordTransaction({ id: `map:${accountId}:${now}`, from: accountId, to: keeper.id, amount: TREASURE.mapPrice, reason: 'map_bought', refId: TREASURE.mapSeller, timestamp: now }, db);
    keeper.balance += TREASURE.mapPrice;
    saveMerchant(keeper, db);
    return buryCache({ source: 'keeper', holder: accountId, now }, db, roll)!;
  });
  return mapsOf(accountId, db).find((m) => m.id === out.mapId)!;
}

/** A foe's chest was taken: now and then a map was folded inside it. */
export function mapFromChest(accountId: string, now: number, db: DatabaseSync = getDatabase(), rng: () => number = Math.random, roll: Roll = secureRoll) {
  if (rng() >= TREASURE.mapChance) return null;
  return buryCache({ source: 'chest', holder: accountId, now }, db, roll);
}

/**
 * `spot` is null for a map on chain: its holder's wallet reads it in the browser from cache `cacheId`
 * (`pending` while the contract is still burying it).
 */
export interface MapView {
  id: number; cacheId: number; square: string; name: string; near: string; cornerX: number; cornerZ: number; size: number;
  spot: { x: number; z: number } | null; onChain: boolean; pending: boolean; drawnAt: number;
  /** When the mark washes out if nobody has dug the cache up. */
  fadesAt: number;
}

/** The unfound maps a player carries, with the spot each marks: the map is the right to read it. */
export function mapsOf(accountId: string, db: DatabaseSync = getDatabase()): MapView[] {
  const rows = db.prepare(`SELECT m.id, m.cache_id, m.drawn_at, c.square, c.spot_x, c.spot_z, c.chain, c.buried_at FROM treasure_maps m JOIN caches c ON c.id = m.cache_id
    WHERE m.holder = ? AND c.claimed_by IS NULL ORDER BY m.id`).all(accountId) as { id: number; cache_id: number; drawn_at: number; square: string; spot_x: number; spot_z: number; chain: number; buried_at: number }[];
  return rows.flatMap((r) => {
    const s = digSquare(r.square);
    if (!s) return [];
    const onChain = r.chain !== LEDGER;
    return [{
      id: r.id, cacheId: r.cache_id, square: s.id, name: s.name, near: s.near, cornerX: s.cornerX, cornerZ: s.cornerZ, size: s.size,
      spot: onChain ? null : { x: r.spot_x, z: r.spot_z }, onChain, pending: r.chain === BURYING, drawnAt: r.drawn_at,
      fadesAt: r.buried_at + TREASURE.heldForMs,
    }];
  });
}

/** True when this player carries a map to cache `cacheId` that is still to be found. */
export function holdsMap(accountId: string, cacheId: number, db: DatabaseSync = getDatabase()): boolean {
  return !!db.prepare('SELECT 1 FROM treasure_maps m JOIN caches c ON c.id = m.cache_id WHERE m.holder = ? AND m.cache_id = ? AND c.claimed_by IS NULL').get(accountId, cacheId);
}

/** Takes the oldest map pinned to the notice board, first come. */
export function takePinnedMap(accountId: string, db: DatabaseSync = getDatabase()): MapView {
  if (heldMaps(accountId, db) >= TREASURE.mapsHeld) throw new Error(`You carry ${TREASURE.mapsHeld} maps already. Dig one up first`);
  const row = db.prepare(`SELECT m.id, c.id AS cache_id, c.square, c.spot_x, c.spot_z, c.chain FROM treasure_maps m JOIN caches c ON c.id = m.cache_id
    WHERE m.holder IS NULL AND c.claimed_by IS NULL ORDER BY m.id LIMIT 1`).get() as { id: number; cache_id: number; square: string; spot_x: number; spot_z: number; chain: number } | undefined;
  if (!row) throw new Error('Nothing is pinned to the board');
  const took = db.prepare('UPDATE treasure_maps SET holder = ? WHERE id = ? AND holder IS NULL').run(accountId, row.id);
  if (took.changes !== 1) throw new Error('Someone took it first');
  const square = digSquare(row.square);
  if (square && row.chain === LEDGER && chain?.canHold(accountId)) sealOnChain(row.cache_id, row.id, accountId, square, { x: row.spot_x, z: row.spot_z }, db);
  return mapsOf(accountId, db).find((m) => m.id === row.id)!;
}

interface HeldRow { id: number; cache_id: number; square: string; spot_x: number; spot_z: number; chain: number }

/** The map `mapId` as `accountId` carries it, unfound; the error says why it can't be handed on. */
function mapToHand(accountId: string, mapId: number, db: DatabaseSync): HeldRow & { name: string } {
  const row = db.prepare(`SELECT m.id, m.cache_id, c.square, c.spot_x, c.spot_z, c.chain FROM treasure_maps m JOIN caches c ON c.id = m.cache_id
    WHERE m.id = ? AND m.holder = ? AND c.claimed_by IS NULL`).get(mapId, accountId) as HeldRow | undefined;
  if (!row) throw new Error('You no longer carry that map');
  return { ...row, name: digSquare(row.square)?.name ?? 'a map' };
}

/**
 * Hands a map to another player, who may then read its mark (BUILD-LIST 7). A ledger map changes hands
 * here. A map sealed on Maps.sol can only be handed on by its holder's own wallet: `sign` says to whom,
 * and confirmHandedMap follows the contract once that is done. The giver loses the mark either way.
 */
export function handMap(from: string, mapId: number, to: string, db: DatabaseSync = getDatabase()): { name: string; sign?: { mapId: number; to: string } } {
  if (from === to) throw new Error('That map is yours already');
  const row = mapToHand(from, mapId, db);
  if (heldMaps(to, db) >= TREASURE.mapsHeld) throw new Error(`They carry ${TREASURE.mapsHeld} maps already`);
  if (row.chain === BURYING) throw new Error('The ink is still drying on that map. Hand it on in a moment');
  if (row.chain === SEALED) {
    const wallet = chain?.walletOf?.(to) ?? null;
    if (!wallet) throw new Error('That map is under wax. Only a traveller whose purse is awake can take it');
    return { name: row.name, sign: { mapId: row.id, to: wallet } };
  }
  const moved = db.prepare('UPDATE treasure_maps SET holder = ? WHERE id = ? AND holder = ?').run(to, row.id, from);
  if (moved.changes !== 1) throw new Error('You no longer carry that map');
  // As at the board: a ledger map in the hands of a player with a wallet is sealed for them.
  const square = digSquare(row.square);
  if (square && chain?.canHold(to)) sealOnChain(row.cache_id, row.id, to, square, { x: row.spot_x, z: row.spot_z }, db);
  return { name: row.name };
}

/** After the giver's wallet handed a sealed map on: the ledger follows once Maps.sol shows the new holder. */
export async function confirmHandedMap(from: string, mapId: number, to: string, db: DatabaseSync = getDatabase(), tries = 5, waitMs = 2000): Promise<{ name: string }> {
  const row = mapToHand(from, mapId, db);
  if (row.chain !== SEALED) throw new Error('That map was never under wax');
  const c = chain;
  if (!c?.holderIs) throw new Error('The map has not changed hands yet');
  // The node the server reads may be a block behind the one that mined the hand-over: ask a few times.
  for (let i = 1; !(await c.holderIs(mapId, to)); i++) {
    if (i >= tries) throw new Error('The map has not changed hands yet');
    await new Promise((r) => setTimeout(r, waitMs));
  }
  const moved = db.prepare('UPDATE treasure_maps SET holder = ? WHERE id = ? AND holder = ?').run(to, mapId, from);
  if (moved.changes !== 1) throw new Error('You no longer carry that map');
  return { name: row.name };
}

/** `sealed` lists the digger's caches on chain in this square: only Maps.sol can judge those digs. */
export type DigResult =
  | { found: true; cacheId: number; mapId: number; square: DigSquare; at: { x: number; z: number } }
  | { found: false; square: DigSquare | null; sealed?: number[]; here?: { x: number; z: number } };

/**
 * A dig where the room has the player standing (nation-global). Only a map the digger holds counts:
 * a cache nobody showed them is not theirs to stumble on. The first find claims it.
 */
export function dig(accountId: string, at: { x: number; z: number }, now: number = Date.now(), db: DatabaseSync = getDatabase()): DigResult {
  const square = squareAt(at.x, at.z);
  if (!square) return { found: false, square: null };
  const here = offsetIn(square, at.x, at.z);
  const rows = db.prepare(`SELECT c.*, m.id AS map_id FROM treasure_maps m JOIN caches c ON c.id = m.cache_id
    WHERE m.holder = ? AND c.claimed_by IS NULL AND c.square = ?`).all(accountId, square.id) as unknown as (CacheRow & { map_id: number })[];
  const hit = rows.find((c) => c.chain === LEDGER && digFinds({ x: c.spot_x, z: c.spot_z }, here));
  const sealed = rows.filter((c) => c.chain === SEALED).map((c) => c.id);
  if (!hit) return { found: false, square: rows.length ? square : null, ...(sealed.length && chain ? { sealed, here } : {}) };
  const claim = db.prepare('UPDATE caches SET claimed_by = ?, claimed_at = ? WHERE id = ? AND claimed_by IS NULL').run(accountId, now, hit.id);
  if (claim.changes !== 1) return { found: false, square };
  return { found: true, cacheId: hit.id, mapId: hit.map_id, square, at: { x: square.cornerX + hit.spot_x + 0.5, z: square.cornerZ + hit.spot_z + 0.5 } };
}

export type ChainDig = { found: true; cacheId: number; mapId: number; square: DigSquare } | { found: false; square: DigSquare };

/**
 * Asks Maps.sol about a dig at `here` for each sealed cache the digger holds in the square. The first
 * proven find claims the cache (its chest goes to the digger's wallet on chain); the ledger follows.
 */
export async function digOnChain(accountId: string, square: DigSquare, cacheIds: number[], here: { x: number; z: number }, now: number = Date.now(), db: DatabaseSync = getDatabase()): Promise<ChainDig> {
  const c = chain;
  if (!c) return { found: false, square };
  for (const cacheId of cacheIds) {
    // The chain decides who holds a sealed map: one the digger's wallet handed elsewhere is no longer theirs to dig
    // with, and the ledger moves it to match.
    if (c.holderOf) {
      const map = db.prepare('SELECT id FROM treasure_maps WHERE cache_id = ? AND holder = ?').get(cacheId, accountId) as { id: number } | undefined;
      if (map) {
        const holder = await c.holderOf(map.id);
        if (holder !== accountId) {
          db.prepare('UPDATE treasure_maps SET holder = ? WHERE id = ? AND holder = ?').run(holder, map.id, accountId);
          continue;
        }
      }
    }
    const verdict = await track(c.dig(cacheId, accountId, here.x, here.z, `${cacheId}:${accountId}:${now}`));
    if (!verdict.found) continue;
    if (verdict.claimed) {
      db.prepare('UPDATE caches SET claimed_by = ?, claimed_at = ? WHERE id = ? AND claimed_by IS NULL').run(accountId, now, cacheId);
      const map = db.prepare('SELECT id FROM treasure_maps WHERE cache_id = ? AND holder = ?').get(cacheId, accountId) as { id: number } | undefined;
      return { found: true, cacheId, mapId: map?.id ?? 0, square };
    }
    // Someone proved a find first: the cache is gone.
    db.prepare("UPDATE caches SET claimed_by = COALESCE(claimed_by, 'chain'), claimed_at = COALESCE(claimed_at, ?) WHERE id = ?").run(now, cacheId);
  }
  return { found: false, square };
}
