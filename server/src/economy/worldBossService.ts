import type { DatabaseSync } from 'node:sqlite';
import { bossMaxHealth, FINAL_BLOW_SHARE, guildPurseAccount, rewardPurse, splitPurse, TREASURY_ACCOUNT_ID, type BossPayout } from '@elements/shared';
import { getDatabase } from '../db.js';
import { getAccountBalance, recordTransaction } from './ledgerService.js';
import { withSavepoint } from './satchelService.js';
import { isChainAccount } from '../zama/store.js';
import { zama } from '../zama/index.js';
import { guildOf } from './guildService.js';

/**
 * The world boss's one health bar and its tally, kept in the database so every copy of the Hollow, every room
 * and every restart sees the same bar. When it falls, the treasury pays by damage done and it returns stronger.
 */

export interface BossBar { generation: number; hp: number; maxHp: number; fellAt: number | null; finalBlow: string | null }

interface RawBoss { generation: number; hp: number; max_hp: number; fell_at: number | null; final_blow: string | null }

const view = (r: RawBoss): BossBar => ({ generation: r.generation, hp: r.hp, maxHp: r.max_hp, fellAt: r.fell_at, finalBlow: r.final_blow });

/** The bar as it stands, made at full health the first time anyone asks. */
export function getBossBar(db: DatabaseSync = getDatabase(), now = Date.now()): BossBar {
  const row = db.prepare('SELECT generation, hp, max_hp, fell_at, final_blow FROM world_boss WHERE id = 1').get() as RawBoss | undefined;
  if (row) return view(row);
  const max = bossMaxHealth(0);
  db.prepare('INSERT INTO world_boss (id, generation, hp, max_hp, fell_at, final_blow, updated_at) VALUES (1, 0, ?, ?, NULL, NULL, ?)').run(max, max, now);
  return { generation: 0, hp: max, maxHp: max, fellAt: null, finalBlow: null };
}

/** What one account has dealt this return. */
export function bossDamageOf(accountId: string, generation: number, db: DatabaseSync = getDatabase()): number {
  const row = db.prepare('SELECT damage FROM world_boss_damage WHERE generation = ? AND account_id = ?').get(generation, accountId) as { damage: number } | undefined;
  return row?.damage ?? 0;
}

/** The tally for one return, biggest first. */
export function bossTally(generation: number, db: DatabaseSync = getDatabase()): Map<string, number> {
  const rows = db.prepare('SELECT account_id, damage FROM world_boss_damage WHERE generation = ? ORDER BY damage DESC').all(generation) as { account_id: string; damage: number }[];
  return new Map(rows.map((r) => [r.account_id, r.damage]));
}

export interface BossFall { generation: number; finalBlow: string; guild: string | null; purse: number; payouts: BossPayout[]; next: BossBar }

export interface BossBlow { bar: BossBar; dealt: number; fall: BossFall | null }

/**
 * A blow the server judged. Chips the shared bar (never below zero) and adds to the account's tally. The blow that
 * empties the bar is the final blow: the treasury pays out, and the boss returns stronger at full health.
 * A blow on a fallen bar (it fell to someone else a moment ago) counts for nothing.
 */
export function strikeBoss(params: { accountId: string; damage: number; now?: number }, db: DatabaseSync = getDatabase()): BossBlow {
  const now = params.now ?? Date.now();
  return withSavepoint(db, () => {
    const bar = getBossBar(db, now);
    const dealt = Math.min(bar.hp, Math.max(0, Math.round(params.damage)));
    if (dealt <= 0 || bar.hp <= 0) return { bar, dealt: 0, fall: null };
    const hp = bar.hp - dealt;
    db.prepare(`INSERT INTO world_boss_damage (generation, account_id, damage) VALUES (?, ?, ?)
      ON CONFLICT(generation, account_id) DO UPDATE SET damage = damage + excluded.damage`).run(bar.generation, params.accountId, dealt);
    if (hp > 0) {
      db.prepare('UPDATE world_boss SET hp = ?, updated_at = ? WHERE id = 1').run(hp, now);
      return { bar: { ...bar, hp }, dealt, fall: null };
    }
    const fall = fell(bar.generation, params.accountId, now, db);
    return { bar: fall.next, dealt, fall };
  });
}

/** It fell: pay the world from the treasury, keep the tally, and stand it up again, stronger. */
function fell(generation: number, finalBlow: string, now: number, db: DatabaseSync): BossFall {
  const purse = rewardPurse(getAccountBalance(TREASURY_ACCOUNT_ID, db));
  const payouts = splitPurse(purse, bossTally(generation, db), finalBlow);
  // A guild races for the final blow together: its member's bonus goes into the guild's purse.
  const guild = guildOf(finalBlow, db);
  const bonus = Math.floor(purse * FINAL_BLOW_SHARE);
  if (guild && bonus > 0 && payouts.some((p) => p.finalBlow)) {
    recordTransaction({ from: TREASURY_ACCOUNT_ID, to: guildPurseAccount(guild.id), amount: bonus, reason: 'boss_reward', refId: `boss:${generation}:guild`,
      metadata: { generation, finalBlow: true, member: finalBlow } }, db);
  }
  for (const p of payouts) {
    if (guild && p.finalBlow) p.amount -= bonus;
    if (p.amount <= 0) continue;
    const ref = `boss:${generation}:${p.account}`;
    if (isChainAccount(p.account, db)) {
      // Coin for a player on chain is paid from the treasury there; the ledger never holds it.
      const service = zama();
      if (service) service.payFromTreasury(p.account, BigInt(p.amount), 'boss_reward', ref).catch((e) => console.log(`[chain] boss reward for ${p.account} failed: ${e}`));
      continue;
    }
    recordTransaction({ from: TREASURY_ACCOUNT_ID, to: p.account, amount: p.amount, reason: 'boss_reward', refId: ref,
      metadata: { generation, damage: p.damage, finalBlow: p.finalBlow } }, db);
  }
  const max = bossMaxHealth(generation + 1);
  db.prepare('UPDATE world_boss SET generation = ?, hp = ?, max_hp = ?, fell_at = ?, final_blow = ?, updated_at = ? WHERE id = 1')
    .run(generation + 1, max, max, now, finalBlow, now);
  return { generation, finalBlow, guild: guild?.name ?? null, purse, payouts, next: { generation: generation + 1, hp: max, maxHp: max, fellAt: now, finalBlow } };
}
