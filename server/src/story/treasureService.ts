// Treasure maps (BUILD-LIST 7). A cache is buried at a secret spot in one of IGNIS's dig squares; a map
// is the right to read that spot. Maps come from fallen foes' chests now and then, or are pinned to the
// notice board when a cache rumour opens. A dig is judged where the room has the digger standing, never
// where the browser says, and the first find claims the cache: its loot drops at the digger's feet.
import type { DatabaseSync } from 'node:sqlite';
import { randomInt } from 'node:crypto';
import { DIG_SQUARES, TREASURE, digFinds, digSquare, offsetIn, squareAt, type DigSquare } from '@elements/shared';
import { getDatabase } from '../db.js';

export type Roll = (below: number) => number;
const secureRoll: Roll = (below) => randomInt(below);

interface CacheRow { id: number; square: string; spot_x: number; spot_z: number; buried_at: number; rumour_id: number | null; claimed_by: string | null; claimed_at: number | null }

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
  opts: { source: 'chest' | 'board'; holder?: string; rumourId?: number; now?: number },
  db: DatabaseSync = getDatabase(),
  roll: Roll = secureRoll,
): { cacheId: number; mapId: number; square: DigSquare } | null {
  const now = opts.now ?? Date.now();
  if (opts.source === 'chest') {
    if (!opts.holder || openCaches(db) >= TREASURE.openCaches || heldMaps(opts.holder, db) >= TREASURE.mapsHeld) return null;
  }
  const square = DIG_SQUARES[roll(DIG_SQUARES.length)]!;
  const spot = { x: roll(square.size), z: roll(square.size) };
  const cache = db.prepare('INSERT INTO caches (square, spot_x, spot_z, buried_at, rumour_id) VALUES (?, ?, ?, ?, ?)')
    .run(square.id, spot.x, spot.z, now, opts.rumourId ?? null);
  const cacheId = Number(cache.lastInsertRowid);
  const map = db.prepare('INSERT INTO treasure_maps (cache_id, holder, drawn_at, source) VALUES (?, ?, ?, ?)')
    .run(cacheId, opts.source === 'chest' ? opts.holder! : null, now, opts.source);
  return { cacheId, mapId: Number(map.lastInsertRowid), square };
}

/** A foe's chest was taken: now and then a map was folded inside it. */
export function mapFromChest(accountId: string, now: number, db: DatabaseSync = getDatabase(), rng: () => number = Math.random, roll: Roll = secureRoll) {
  if (rng() >= TREASURE.mapChance) return null;
  return buryCache({ source: 'chest', holder: accountId, now }, db, roll);
}

export interface MapView { id: number; square: string; name: string; near: string; cornerX: number; cornerZ: number; size: number; spot: { x: number; z: number }; drawnAt: number }

/** The unfound maps a player carries, with the spot each marks: the map is the right to read it. */
export function mapsOf(accountId: string, db: DatabaseSync = getDatabase()): MapView[] {
  const rows = db.prepare(`SELECT m.id, m.drawn_at, c.square, c.spot_x, c.spot_z FROM treasure_maps m JOIN caches c ON c.id = m.cache_id
    WHERE m.holder = ? AND c.claimed_by IS NULL ORDER BY m.id`).all(accountId) as { id: number; drawn_at: number; square: string; spot_x: number; spot_z: number }[];
  return rows.flatMap((r) => {
    const s = digSquare(r.square);
    return s ? [{ id: r.id, square: s.id, name: s.name, near: s.near, cornerX: s.cornerX, cornerZ: s.cornerZ, size: s.size, spot: { x: r.spot_x, z: r.spot_z }, drawnAt: r.drawn_at }] : [];
  });
}

/** Takes the oldest map pinned to the notice board, first come. */
export function takePinnedMap(accountId: string, db: DatabaseSync = getDatabase()): MapView {
  if (heldMaps(accountId, db) >= TREASURE.mapsHeld) throw new Error(`You carry ${TREASURE.mapsHeld} maps already. Dig one up first`);
  const row = db.prepare(`SELECT m.id FROM treasure_maps m JOIN caches c ON c.id = m.cache_id
    WHERE m.holder IS NULL AND c.claimed_by IS NULL ORDER BY m.id LIMIT 1`).get() as { id: number } | undefined;
  if (!row) throw new Error('Nothing is pinned to the board');
  const took = db.prepare('UPDATE treasure_maps SET holder = ? WHERE id = ? AND holder IS NULL').run(accountId, row.id);
  if (took.changes !== 1) throw new Error('Someone took it first');
  return mapsOf(accountId, db).find((m) => m.id === row.id)!;
}

export type DigResult =
  | { found: true; cacheId: number; mapId: number; square: DigSquare; at: { x: number; z: number } }
  | { found: false; square: DigSquare | null };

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
  const hit = rows.find((c) => digFinds({ x: c.spot_x, z: c.spot_z }, here));
  if (!hit) return { found: false, square: rows.length ? square : null };
  const claim = db.prepare('UPDATE caches SET claimed_by = ?, claimed_at = ? WHERE id = ? AND claimed_by IS NULL').run(accountId, now, hit.id);
  if (claim.changes !== 1) return { found: false, square };
  return { found: true, cacheId: hit.id, mapId: hit.map_id, square, at: { x: square.cornerX + hit.spot_x + 0.5, z: square.cornerZ + hit.spot_z + 0.5 } };
}
