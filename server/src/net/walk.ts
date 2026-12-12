import type { DatabaseSync } from 'node:sqlite';
import {
  IGNIS_OFFSET, isHomeZone, walkSceneAt, WORLD_BOUNDS, worldPointToZone, zonePointToWorld,
  type Point3, type WalkScene,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import { nationalRegion, persistentPosition } from './coordinates.js';

/**
 * Walking between places online. The world is one map; each built place (IGNIS, split into its region rooms, the
 * Edict Quarter, a home town's land) and the open world between them (the 'wilds' room, in world metres) is its own
 * room. A walker who steps over the edge of one is let go by its room and joins the next at the same world point.
 */

export const WILDS = 'wilds';

/** The walk scene a room's ground belongs to, or null for rooms nobody walks out of (the Hollow, a field, the arena). */
export function sceneOfRoom(zone: string): WalkScene | null {
  if (zone === WILDS) return 'wilds';
  if (zone === 'sindr' || nationalRegion(zone)) return 'sindr';
  if (zone === 'chromara' || isHomeZone(zone)) return zone as WalkScene;
  return null;
}

/** A point in a room's own metres as a world point. */
export function roomToWorld(zone: string, p: Point3): Point3 | null {
  if (zone === WILDS) return { x: p.x, y: p.y, z: p.z };
  if (nationalRegion(zone)) {
    const g = persistentPosition(zone, p);
    return { x: g.x + IGNIS_OFFSET.x, y: g.y, z: g.z + IGNIS_OFFSET.z };
  }
  if (zone === 'sindr' || zone === 'chromara' || isHomeZone(zone)) return zonePointToWorld(zone as 'sindr', p.x, p.y, p.z);
  return null;
}

/** A world point in IGNIS's nation-global metres, as its region rooms keep it. */
export function worldToIgnis(p: Point3): Point3 {
  return { x: p.x - IGNIS_OFFSET.x, y: p.y, z: p.z - IGNIS_OFFSET.z };
}

/** A world point in a town scene's metres (Chromara's Quarter or a home town). */
export function worldToTown(zone: 'chromara' | 'varda' | 'halda' | 'naust', p: Point3): Point3 {
  return worldPointToZone(zone, p.x, p.y, p.z);
}

/** Inside the open world's map. */
export function withinWorld(p: Point3): boolean {
  return [p.x, p.y, p.z].every(Number.isFinite) && p.x >= WORLD_BOUNDS.x0 && p.x <= WORLD_BOUNDS.x1
    && p.z >= WORLD_BOUNDS.z0 && p.z <= WORLD_BOUNDS.z1 && p.y > -200 && p.y < 3000;
}

export interface WalkState {
  alive: boolean;
  inFight: boolean;
  guest: boolean;
  /** Signed in at Sindr's gate (mission 1 done): only a registered traveller leaves on foot, as by coach. */
  registered: boolean;
  /** Hunters watch the roads out of IGNIS until the invitation's fight is done (mission 2). */
  huntersWatching: boolean;
}

/**
 * Whether a walker standing at world point `at`, in the room for scene `from`, may step on into the scene they have
 * crossed into. The scene is worked out here from where the server has them, never taken from the browser.
 */
export function walkCheck(from: WalkScene, at: Point3, asked: unknown, s: WalkState): { ok: true; to: WalkScene } | { ok: false; error: string } {
  const to = walkSceneAt(at.x, at.z, from);
  if (to === from) return { ok: false, error: 'Walk on to the edge first' };
  if (typeof asked === 'string' && asked !== to) return { ok: false, error: 'That is not the way you are walking' };
  if (s.guest) return { ok: false, error: 'Sign in to walk the roads between the nations' };
  if (!s.alive) return { ok: false, error: 'You cannot travel now' };
  if (s.inFight) return { ok: false, error: 'Finish your fight first' };
  if (!s.registered) return { ok: false, error: 'Sign in at the gate before you leave on foot' };
  if (from === 'sindr' && s.huntersWatching) return { ok: false, error: 'Hunters are watching the roads out. Deal with them first.' };
  return { ok: true, to };
}

// --- Passes: a walker on their way between two rooms ------------------------------------------------------------------

interface WalkPass { zone: string; at: Point3; facing: number; expires: number }
const passes = new Map<string, WalkPass>();
const PASS_MS = 120_000;

/** Lets the next room for `zone` take this account and stand them at world point `at`. */
export function grantWalk(accountId: string, zone: string, at: Point3, facing: number, now = Date.now()): void {
  passes.set(accountId, { zone, at: { ...at }, facing, expires: now + PASS_MS });
}
/** True when the account is on its way into `zone` on foot. */
export function holdsWalk(accountId: string, zone: string, now = Date.now()): boolean {
  const pass = passes.get(accountId);
  return !!pass && pass.zone === zone && pass.expires > now;
}
/** Takes the pass on arrival: where to stand them, in world metres. */
export function takeWalk(accountId: string, zone: string, now = Date.now()): { at: Point3; facing: number } | null {
  const pass = passes.get(accountId);
  if (!pass || pass.zone !== zone || pass.expires <= now) return null;
  passes.delete(accountId);
  return { at: pass.at, facing: pass.facing };
}

// --- Out in the open world: where to resume -------------------------------------------------------------------------

export interface WildsResume { x: number; y: number; z: number; facing: number }

/** Where in the open world this account is, if that is where they are. */
export function wildsResumeOf(accountId: string, db: DatabaseSync = getDatabase()): WildsResume | null {
  const row = db.prepare('SELECT x, y, z, facing FROM walk_resume WHERE account_id = ?').get(accountId) as WildsResume | undefined;
  return row ? { x: row.x, y: row.y, z: row.z, facing: row.facing } : null;
}
export function setWildsResume(accountId: string, at: Point3, facing: number, db: DatabaseSync = getDatabase(), now = Date.now()): void {
  db.prepare('INSERT OR REPLACE INTO walk_resume (account_id, x, y, z, facing, at) VALUES (?, ?, ?, ?, ?, ?)').run(accountId, at.x, at.y, at.z, facing, now);
}
export function clearWildsResume(accountId: string, db: DatabaseSync = getDatabase()): void {
  db.prepare('DELETE FROM walk_resume WHERE account_id = ?').run(accountId);
}
