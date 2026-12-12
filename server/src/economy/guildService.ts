import type { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { GUILD, guildName, guildPurseAccount, TREASURY_ACCOUNT_ID } from '@elements/shared';
import { getDatabase } from '../db.js';
import { withSavepoint } from './satchelService.js';
import { getAccountBalance, recordTransaction } from './ledgerService.js';

// Guilds lite (GAME-DESIGN, "Building and establishing"): a name in the Lord's registry, up to eight members, a
// pooled purse on the ledger and at most one plot. The founder speaks for the guild: spends its purse, buys and
// builds on its plot and can send a member away. Guild halls, politics and territory wars come later.

export interface Guild { id: string; name: string; founder: string; members: string[]; purse: number; createdAt: number }

interface GuildRow { id: string; name: string; founder: string; created_at: number }

/** Under the Edict a traveller's name is never written down; the registry knows them by a mark. */
export const markOf = (accountId: string): string => createHash('sha256').update(accountId).digest('hex').slice(0, 4).toUpperCase();

function load(row: GuildRow | undefined, db: DatabaseSync): Guild | null {
  if (!row) return null;
  const members = (db.prepare('SELECT account_id FROM guild_members WHERE guild_id = ? ORDER BY joined_at, account_id').all(row.id) as Array<{ account_id: string }>)
    .map((m) => m.account_id);
  return { id: row.id, name: row.name, founder: row.founder, members, purse: getAccountBalance(guildPurseAccount(row.id), db), createdAt: row.created_at };
}

export function getGuild(guildId: string, db: DatabaseSync = getDatabase()): Guild | null {
  return load(db.prepare('SELECT * FROM guilds WHERE id = ?').get(guildId) as GuildRow | undefined, db);
}

/** The guild an account belongs to, or null. */
export function guildIdOf(accountId: string, db: DatabaseSync = getDatabase()): string | null {
  const row = db.prepare('SELECT guild_id FROM guild_members WHERE account_id = ?').get(accountId) as { guild_id: string } | undefined;
  return row?.guild_id ?? null;
}

export function guildOf(accountId: string, db: DatabaseSync = getDatabase()): Guild | null {
  const id = guildIdOf(accountId, db);
  return id ? getGuild(id, db) : null;
}

/** Founds a guild: the fee goes to the Lord's registry and the founder is its first member. */
export function foundGuild(params: { accountId: string; name: unknown; now?: number }, db: DatabaseSync = getDatabase()): Guild {
  const named = guildName(params.name);
  if (!named.ok) throw new Error(named.error);
  if (guildIdOf(params.accountId, db)) throw new Error('Leave your guild before founding another');
  if (db.prepare('SELECT 1 FROM guilds WHERE name = ? COLLATE NOCASE').get(named.name)) throw new Error('A guild of that name is already in the registry');
  const now = params.now ?? Date.now();
  const id = randomUUID().replace(/-/g, '').slice(0, 12);
  withSavepoint(db, () => {
    if (getAccountBalance(params.accountId, db) < GUILD.foundingFee) throw new Error(`The registry asks ${GUILD.foundingFee} CHROMA to found a guild`);
    recordTransaction({ from: params.accountId, to: TREASURY_ACCOUNT_ID, amount: GUILD.foundingFee, reason: 'guild_founding', refId: id, timestamp: now }, db);
    db.prepare('INSERT INTO guilds (id, name, founder, created_at) VALUES (?, ?, ?, ?)').run(id, named.name, params.accountId, now);
    db.prepare('INSERT INTO guild_members (account_id, guild_id, joined_at) VALUES (?, ?, ?)').run(params.accountId, id, now);
  });
  return getGuild(id, db)!;
}

/** Puts an account into a guild that invited it. */
export function joinGuild(params: { accountId: string; guildId: string; now?: number }, db: DatabaseSync = getDatabase()): Guild {
  const guild = getGuild(params.guildId, db);
  if (!guild) throw new Error('That guild is gone from the registry');
  if (guildIdOf(params.accountId, db)) throw new Error('You already belong to a guild');
  if (guild.members.length >= GUILD.maxMembers) throw new Error(`A guild holds at most ${GUILD.maxMembers}`);
  db.prepare('INSERT INTO guild_members (account_id, guild_id, joined_at) VALUES (?, ?, ?)').run(params.accountId, guild.id, params.now ?? Date.now());
  return getGuild(guild.id, db)!;
}

export interface LeaveOutcome { guild: Guild | null; dissolved: boolean; founder: string | null }

/**
 * A member leaves (or is sent away). A founder who leaves hands the guild to the longest-standing member. The last
 * member to go dissolves it: they take what is left in the purse, and its plot becomes theirs.
 */
export function leaveGuild(params: { accountId: string; now?: number }, db: DatabaseSync = getDatabase()): LeaveOutcome {
  const guild = guildOf(params.accountId, db);
  if (!guild) throw new Error('You belong to no guild');
  const now = params.now ?? Date.now();
  return withSavepoint(db, () => {
    db.prepare('DELETE FROM guild_members WHERE account_id = ?').run(params.accountId);
    const rest = guild.members.filter((m) => m !== params.accountId);
    if (rest.length === 0) {
      if (guild.purse > 0) {
        recordTransaction({ from: guildPurseAccount(guild.id), to: params.accountId, amount: guild.purse, reason: 'guild_withdrawal', refId: guild.id, metadata: { dissolved: true }, timestamp: now }, db);
      }
      db.prepare('UPDATE plots SET guild = NULL, owner = ?, updated_at = ? WHERE guild = ?').run(params.accountId, now, guild.id);
      db.prepare('DELETE FROM guilds WHERE id = ?').run(guild.id);
      return { guild: null, dissolved: true, founder: null };
    }
    const founder = guild.founder === params.accountId ? rest[0]! : guild.founder;
    if (founder !== guild.founder) db.prepare('UPDATE guilds SET founder = ? WHERE id = ?').run(founder, guild.id);
    return { guild: getGuild(guild.id, db), dissolved: false, founder };
  });
}

/** The founder sends a member away. */
export function dismissMember(params: { founder: string; member: string; now?: number }, db: DatabaseSync = getDatabase()): Guild {
  const guild = guildOf(params.founder, db);
  if (!guild || guild.founder !== params.founder) throw new Error('Only the founder can send a member away');
  if (params.member === params.founder) throw new Error('Leave the guild instead');
  if (!guild.members.includes(params.member)) throw new Error('They are not of your guild');
  db.prepare('DELETE FROM guild_members WHERE account_id = ?').run(params.member);
  return getGuild(guild.id, db)!;
}

/** Any member puts coin into the guild's purse. */
export function depositToGuild(params: { accountId: string; amount: number; now?: number }, db: DatabaseSync = getDatabase()): Guild {
  const guild = guildOf(params.accountId, db);
  if (!guild) throw new Error('You belong to no guild');
  const amount = Math.floor(params.amount);
  if (!(amount > 0)) throw new Error('Name an amount');
  if (getAccountBalance(params.accountId, db) < amount) throw new Error(`You carry less than ${amount} CHROMA`);
  recordTransaction({ from: params.accountId, to: guildPurseAccount(guild.id), amount, reason: 'guild_deposit', refId: guild.id, timestamp: params.now ?? Date.now() }, db);
  return getGuild(guild.id, db)!;
}

/** Only the founder draws on the guild's purse. */
export function withdrawFromGuild(params: { accountId: string; amount: number; now?: number }, db: DatabaseSync = getDatabase()): Guild {
  const guild = guildOf(params.accountId, db);
  if (!guild) throw new Error('You belong to no guild');
  if (guild.founder !== params.accountId) throw new Error("Only the founder draws on the guild's purse");
  const amount = Math.floor(params.amount);
  if (!(amount > 0)) throw new Error('Name an amount');
  if (guild.purse < amount) throw new Error(`The guild's purse holds ${guild.purse} CHROMA`);
  recordTransaction({ from: guildPurseAccount(guild.id), to: params.accountId, amount, reason: 'guild_withdrawal', refId: guild.id, timestamp: params.now ?? Date.now() }, db);
  return getGuild(guild.id, db)!;
}
