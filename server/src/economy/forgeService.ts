import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import {
  CRAFT_TIERS, DEATH_WEAR, forgedItemId, isForgedItem, isQuality, MAX_CRAFT_TIER, mergedPiece, mergeRefusal, nextCraftTier,
  pieceIdOf, pieceName, pieceStats, QUALITY, recipeOf, repairCost, REPAIR_TAX, TREASURY_ACCOUNT_ID, trialReady, atLeast,
  TRIAL_PASS, craftTierName, type ForgedPiece, type ForgeRecipe, type Mender, type Quality,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import { addItems, getItemCount, getSatchel, removeItems, withSavepoint } from './satchelService.js';
import { getAccountBalance, recordTransaction } from './ledgerService.js';

// The forge's books. A crafted piece is one satchel item (forged_<id>) and a row here saying what it is, how
// well it was made, how worn it is and how often it was merged. Owning the item is owning the piece, so a piece
// moves with trades and stays with its owner on a fall like any armour. Only the room decides who may craft
// (a Hush), merge (a Shaper) or where they stand; these functions keep the books straight.

type Role = 'Shaper' | 'Hush';

interface PieceRow { id: string; recipe: string; quality: string; durability: number; max_durability: number; merges: number; maker: string }

const toPiece = (r: PieceRow): ForgedPiece => ({
  id: r.id, recipe: r.recipe, quality: isQuality(r.quality) ? r.quality : 'common', durability: r.durability,
  maxDurability: r.max_durability, merges: r.merges, maker: r.maker,
});

export function getPiece(pieceId: string, db: DatabaseSync = getDatabase()): ForgedPiece | null {
  const row = db.prepare('SELECT * FROM forged_pieces WHERE id = ?').get(pieceId) as PieceRow | undefined;
  return row ? toPiece(row) : null;
}

/** The piece behind a satchel item, but only when this account owns it. */
export function ownedPiece(accountId: string, itemId: string, db: DatabaseSync = getDatabase()): ForgedPiece | null {
  const id = pieceIdOf(itemId);
  if (!id || getItemCount(accountId, itemId, db) <= 0) return null;
  return getPiece(id, db);
}

/** Every crafted piece the account carries, in the shape a forge window draws. */
export function piecesOf(accountId: string, db: DatabaseSync = getDatabase()): Array<ForgedPiece & { item: string; name: string; kind: string; might: number; armour: number; outfit: string | null }> {
  const out = [];
  for (const [itemId, n] of Object.entries(getSatchel(accountId, db))) {
    if (n <= 0 || !isForgedItem(itemId)) continue;
    const piece = getPiece(pieceIdOf(itemId)!, db);
    if (!piece) continue;
    const stats = pieceStats(piece);
    out.push({ ...piece, item: itemId, name: pieceName(piece), kind: recipeOf(piece.recipe)?.kind ?? 'relic', might: stats.might, armour: stats.armour, outfit: stats.outfit });
  }
  return out;
}

export interface CraftSkill { tier: number; xp: number; name: string; next: { tier: number; name: string; xp: number; fee: number } | null; trialReady: boolean }

export function getCraftSkill(accountId: string, db: DatabaseSync = getDatabase()): CraftSkill {
  const row = db.prepare('SELECT tier, xp FROM craft_skill WHERE account_id = ?').get(accountId) as { tier: number; xp: number } | undefined;
  const tier = Math.max(1, Math.min(MAX_CRAFT_TIER, row?.tier ?? 1));
  const xp = row?.xp ?? 0;
  const next = nextCraftTier(tier);
  return { tier, xp, name: craftTierName(tier), next: next ? { tier: next.tier, name: next.name, xp: next.xp, fee: next.fee } : null, trialReady: trialReady(tier, xp) };
}

function saveSkill(accountId: string, tier: number, xp: number, now: number, db: DatabaseSync): void {
  db.prepare(`INSERT INTO craft_skill (account_id, tier, xp, updated_at) VALUES (?, ?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET tier = excluded.tier, xp = excluded.xp, updated_at = excluded.updated_at`).run(accountId, tier, xp, now);
}

const costStacks = (r: ForgeRecipe) => Object.entries(r.cost).map(([itemId, quantity]) => ({ itemId, quantity }));

/**
 * Takes what a piece costs before the hammer falls: the shards and materials, and for a test piece the master
 * smith's fee. Taken up front so walking away from a bad start never pays.
 */
export function beginCraft(
  params: { accountId: string; role: Role; recipeId: string; trial?: boolean; now?: number },
  db: DatabaseSync = getDatabase(),
): { recipe: ForgeRecipe; ref: string; fee: number } {
  if (params.role !== 'Hush') throw new Error('Only the Hush work the forge from raw shards');
  const recipe = recipeOf(params.recipeId);
  if (!recipe) throw new Error('No such piece');
  const skill = getCraftSkill(params.accountId, db);
  if (recipe.tier > skill.tier) throw new Error(`A ${CRAFT_TIERS[recipe.tier - 1]!.name} makes that`);
  const fee = params.trial ? skill.next?.fee ?? 0 : 0;
  if (params.trial && !skill.trialReady) throw new Error(skill.next ? `Forge more first: ${skill.next.xp} craft needed for the test piece` : 'You are already a master smith');
  const now = params.now ?? Date.now();
  const ref = `forge_${randomUUID()}`;
  withSavepoint(db, () => {
    if (fee > 0) {
      if (getAccountBalance(params.accountId, db) < fee) throw new Error(`The master smith asks ${fee} CHROMA for the test`);
      recordTransaction({ from: params.accountId, to: TREASURY_ACCOUNT_ID, amount: fee, reason: 'forge_trial_fee', refId: ref, timestamp: now }, db);
    }
    removeItems({ accountId: params.accountId, to: 'world', stacks: costStacks(recipe), reason: 'forge_craft', refId: ref, now }, db);
  });
  return { recipe, ref, fee };
}

/** The piece the hammer made, in the maker's satchel, with craft learned and a test piece judged. */
export function finishCraft(
  params: { accountId: string; recipeId: string; quality: Quality; ref: string; trial?: boolean; now?: number },
  db: DatabaseSync = getDatabase(),
): { piece: ForgedPiece; item: string; name: string; xp: number; skill: CraftSkill; passed: boolean | null } {
  const recipe = recipeOf(params.recipeId);
  if (!recipe) throw new Error('No such piece');
  const now = params.now ?? Date.now();
  const piece: ForgedPiece = {
    id: randomUUID().replace(/-/g, '').slice(0, 16), recipe: recipe.id, quality: params.quality,
    durability: recipe.durability, maxDurability: recipe.durability, merges: 0, maker: params.accountId,
  };
  const before = getCraftSkill(params.accountId, db);
  const xp = QUALITY[params.quality].xp;
  const passed = params.trial ? atLeast(params.quality, TRIAL_PASS) && before.trialReady : null;
  withSavepoint(db, () => {
    db.prepare('INSERT INTO forged_pieces (id, recipe, quality, durability, max_durability, merges, maker, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(piece.id, piece.recipe, piece.quality, piece.durability, piece.maxDurability, 0, piece.maker, now);
    addItems({ accountId: params.accountId, from: 'world', stacks: [{ itemId: forgedItemId(piece.id), quantity: 1 }], reason: 'forge_craft', refId: params.ref, now }, db);
    saveSkill(params.accountId, passed ? before.tier + 1 : before.tier, before.xp + xp, now, db);
  });
  return { piece, item: forgedItemId(piece.id), name: pieceName(piece), xp, skill: getCraftSkill(params.accountId, db), passed };
}

/** A Shaper folds the second piece into the first: the second is gone, the first is stronger and whole. */
export function mergePieces(
  params: { accountId: string; role: Role; a: string; b: string; now?: number },
  db: DatabaseSync = getDatabase(),
): { piece: ForgedPiece; item: string; name: string } {
  if (params.role !== 'Shaper') throw new Error('Only a Shaper can merge crafted pieces');
  const a = ownedPiece(params.accountId, params.a, db);
  const b = ownedPiece(params.accountId, params.b, db);
  if (!a || !b) throw new Error('You must carry both pieces');
  const refusal = mergeRefusal(a, b);
  if (refusal) throw new Error(refusal);
  const now = params.now ?? Date.now();
  const merged = mergedPiece(a, b);
  withSavepoint(db, () => {
    removeItems({ accountId: params.accountId, to: 'world', stacks: [{ itemId: params.b, quantity: 1 }], reason: 'forge_merge', refId: a.id, now }, db);
    db.prepare('DELETE FROM forged_pieces WHERE id = ?').run(b.id);
    db.prepare('UPDATE forged_pieces SET quality = ?, merges = ?, durability = ? WHERE id = ?').run(merged.quality, merged.merges, merged.durability, a.id);
    db.prepare('DELETE FROM held_relic WHERE item_id = ?').run(params.b);
    db.prepare('DELETE FROM worn_armour WHERE item_id = ?').run(params.b);
  });
  return { piece: merged, item: params.a, name: pieceName(merged) };
}

/**
 * Mends a piece to full. `self`: a Hush mending a piece they carry, paying for coal. `smithy`: anyone, at the
 * town smithy's price. `hush`: a Hush mends someone else's piece and keeps the fee, less the Lord's tax.
 */
export function repairPiece(
  params: { ownerId: string; itemId: string; mender: Mender; hushId?: string; role: Role; now?: number },
  db: DatabaseSync = getDatabase(),
): { piece: ForgedPiece; cost: number; tax: number } {
  const piece = ownedPiece(params.ownerId, params.itemId, db);
  if (!piece) throw new Error('You do not carry that piece');
  if (params.mender === 'self' && params.role !== 'Hush') throw new Error('Only a Hush can mend their own pieces');
  if (params.mender === 'hush' && (!params.hushId || params.hushId === params.ownerId)) throw new Error('No Hush to mend it');
  const cost = repairCost(piece, params.mender);
  if (cost === 0) throw new Error('It needs no mending');
  const now = params.now ?? Date.now();
  const tax = params.mender === 'hush' ? Math.max(cost >= 2 ? 1 : 0, Math.floor(cost * REPAIR_TAX)) : 0;
  withSavepoint(db, () => {
    if (getAccountBalance(params.ownerId, db) < cost) throw new Error(`Mending costs ${cost} CHROMA`);
    if (params.mender === 'hush') {
      recordTransaction({ from: params.ownerId, to: params.hushId!, amount: cost, reason: 'forge_repair', refId: piece.id, timestamp: now }, db);
      if (tax > 0) recordTransaction({ from: params.hushId!, to: TREASURY_ACCOUNT_ID, amount: tax, reason: 'repair_fee', refId: piece.id, metadata: { tax: true }, timestamp: now }, db);
    } else {
      recordTransaction({ from: params.ownerId, to: TREASURY_ACCOUNT_ID, amount: cost, reason: 'repair_fee', refId: piece.id, metadata: { mender: params.mender }, timestamp: now }, db);
    }
    db.prepare('UPDATE forged_pieces SET durability = max_durability WHERE id = ?').run(piece.id);
  });
  return { piece: { ...piece, durability: piece.maxDurability }, cost, tax };
}

/** Takes wear off a piece; returns it as it now stands, or null if it is gone. */
export function wearPiece(pieceId: string, points: number, db: DatabaseSync = getDatabase()): ForgedPiece | null {
  if (points > 0) db.prepare('UPDATE forged_pieces SET durability = MAX(0, durability - ?) WHERE id = ?').run(Math.floor(points), pieceId);
  return getPiece(pieceId, db);
}

// --- What is in hand and on the back ---

/** The relic the account holds, or null when it holds none or no longer carries it. */
export function getHeldRelic(accountId: string, db: DatabaseSync = getDatabase()): string | null {
  const row = db.prepare('SELECT item_id FROM held_relic WHERE account_id = ?').get(accountId) as { item_id: string } | undefined;
  if (!row) return null;
  const piece = ownedPiece(accountId, row.item_id, db);
  return piece && recipeOf(piece.recipe)?.kind === 'relic' ? row.item_id : null;
}

/** Takes up a relic the account carries, or puts it away (null). */
export function holdRelic(params: { accountId: string; itemId: string | null; now?: number }, db: DatabaseSync = getDatabase()): string | null {
  if (params.itemId === null) {
    db.prepare('DELETE FROM held_relic WHERE account_id = ?').run(params.accountId);
    return null;
  }
  const piece = ownedPiece(params.accountId, params.itemId, db);
  if (!piece) throw new Error('You do not carry that piece');
  if (recipeOf(piece.recipe)?.kind !== 'relic') throw new Error('That is not a relic');
  db.prepare(`INSERT INTO held_relic (account_id, item_id, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(account_id) DO UPDATE SET item_id = excluded.item_id, updated_at = excluded.updated_at`).run(params.accountId, params.itemId, params.now ?? Date.now());
  return params.itemId;
}

/** What a held relic adds to every blow that lands: 0.1 is +10%; nothing once it breaks. */
export function relicMight(accountId: string, db: DatabaseSync = getDatabase()): { item: string | null; might: number } {
  const item = getHeldRelic(accountId, db);
  const piece = item ? getPiece(pieceIdOf(item)!, db) : null;
  return { item, might: piece ? pieceStats(piece).might : 0 };
}

/** Forged gear as worn: the outfit it draws and the armour it adds (none once broken). */
export function forgedGearLook(accountId: string, itemId: string, db: DatabaseSync = getDatabase()): { outfit: string; armour: number } | null {
  const piece = ownedPiece(accountId, itemId, db);
  const recipe = piece ? recipeOf(piece.recipe) : null;
  if (!piece || recipe?.kind !== 'gear') return null;
  const stats = pieceStats(piece);
  return { outfit: stats.outfit ?? 'rags', armour: stats.armour };
}

/** A fall wears whatever the fallen held and wore. Returns the pieces as they now stand. */
export function deathWear(accountId: string, worn: string | null, db: DatabaseSync = getDatabase()): ForgedPiece[] {
  const out: ForgedPiece[] = [];
  for (const item of [getHeldRelic(accountId, db), worn]) {
    const id = item ? pieceIdOf(item) : null;
    if (!id || !ownedPiece(accountId, item!, db)) continue;
    const piece = wearPiece(id, DEATH_WEAR, db);
    if (piece) out.push(piece);
  }
  return out;
}
