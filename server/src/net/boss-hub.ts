import type { DatabaseSync } from 'node:sqlite';
import { riseWindow, type RiseWindow } from '@elements/shared';
import { getDatabase } from '../db.js';
import { getBossBar, strikeBoss, type BossBar, type BossBlow, type BossFall } from '../economy/worldBossService.js';

/**
 * What every copy of the Hollow shares in this server: the clock the risings keep, the bar (in the database), how
 * many fight across the world, which copy hosts the rival guild, and the news when it falls.
 */

let clock: () => number = Date.now;
/** Tests pin the clock the risings read. */
export function setBossClock(next: (() => number) | null): void { clock = next ?? Date.now; }
export const bossNow = (): number => clock();

/** Whether it is up: by the hours, or always when ELEMENTS_BOSS_RISEN=always (for trying it out between risings). */
export function bossWindow(now = bossNow()): RiseWindow {
  if (process.env.ELEMENTS_BOSS_RISEN === 'always') return { risen: true, opensAt: now - 3600_000, closesAt: now + 3600_000 };
  return riseWindow(now);
}

/** Up and not yet felled in this rising. Once it falls it sleeps until the next. */
export function bossAwake(bar: BossBar, now = bossNow()): boolean {
  const w = bossWindow(now);
  if (!w.risen) return false;
  if (process.env.ELEMENTS_BOSS_RISEN === 'always') return bar.fellAt === null || now - bar.fellAt >= 60_000;
  return !(bar.fellAt !== null && bar.fellAt >= w.opensAt);
}

export interface HollowLink {
  readonly id: string;
  fighters(): number;
  fallen(fall: BossFall): void;
}

const rooms = new Map<string, HollowLink>();
let rivalHost: string | null = null;

export function openHollow(link: HollowLink): void { rooms.set(link.id, link); }

export function closeHollow(id: string): void {
  rooms.delete(id);
  if (rivalHost === id) rivalHost = null;
}

/** The rival guild fights in one copy at a time; the first copy to ask hosts them until it closes. */
export function claimRivals(id: string): boolean {
  if (rivalHost === null || !rooms.has(rivalHost)) rivalHost = id;
  return rivalHost === id;
}

/** Everyone in every copy of the Hollow. */
export const worldFighters = (): number => [...rooms.values()].reduce((n, r) => n + r.fighters(), 0);
export const hollowCopies = (): number => rooms.size;

/** A judged blow on the bar. When it falls, every copy hears it. */
export function hitBoss(accountId: string, damage: number, db: DatabaseSync = getDatabase()): BossBlow {
  const blow = strikeBoss({ accountId, damage, now: bossNow() }, db);
  if (blow.fall) for (const r of [...rooms.values()]) r.fallen(blow.fall);
  return blow;
}

export const readBar = (db: DatabaseSync = getDatabase()): BossBar => getBossBar(db, bossNow());

/** Accounts coming back up the causeway: Chromara stands them inside its south gate, not at the coach yard. */
const fromHollow = new Set<string>();
export function returnFromHollow(accountId: string): void { fromHollow.add(accountId); }
export function takeReturn(accountId: string): boolean { return fromHollow.delete(accountId); }

/**
 * Who went through Chromara's road gate, and until when they may join the Hollow. Nobody joins it without walking
 * down: the pass outlasts a dropped connection for a while, and is spent when they climb back up.
 */
export const HOLLOW_PASS_MS = 10 * 60_000;
const passes = new Map<string, number>();
export function grantHollowPass(accountId: string, now = bossNow()): void { passes.set(accountId, now + HOLLOW_PASS_MS); }
export function holdsHollowPass(accountId: string, now = bossNow()): boolean { return (passes.get(accountId) ?? -Infinity) >= now; }
export function spendHollowPass(accountId: string): void { passes.delete(accountId); }

/** For tests: forget every room. */
export function resetHollows(): void { rooms.clear(); rivalHost = null; fromHollow.clear(); passes.clear(); }
