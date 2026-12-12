import type { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import {
  dailyBill, DOJO, fieldOfPlot, guildPurseAccount, LAND, LAND_FIELDS, placementRefusal, plotDay, plotPrice, plotPurseAccount,
  repairCostOf, shardOf, STALL, STRUCTURES, structureState, TREASURY_ACCOUNT_ID, worksPlot,
  type Element, type LandField, type Structure, type StructureKind,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import { addItems, getItemCount, removeItems, withSavepoint } from './satchelService.js';
import { getAccountBalance, recordTransaction } from './ledgerService.js';
import { getGuild, guildIdOf } from './guildService.js';
import { recordWin } from './climbService.js';
import { requireCoin } from './feeCredit.js';

// The land's books. A plot row exists only while someone holds the plot; its structures, a stall's listings and
// the dojo's training log hang off it. Coin moves on the ledger: a personal plot spends from its own purse
// (plot_<id>), a guild's plot from the guild's purse. Items listed at a stall leave the owner's satchel for the
// stall and come back when unlisted, or go to the buyer.

export interface Plot {
  id: string;
  /** Who bought it; for a guild's plot, the founder who bought it on the guild's behalf. */
  owner: string;
  guild: string | null;
  price: number;
  unpaidDays: number;
  dojoFee: number;
  boughtAt: number;
  structures: Structure[];
}

interface PlotRow { id: string; owner: string; guild: string | null; price: number; unpaid_days: number; dojo_fee: number; bought_at: number }
interface StructureRow { id: string; plot_id: string; kind: string; i: number; j: number; turned: number; condition: number; stock: number; seq: number }
export interface Listing { id: string; plot: string; item: string; quantity: number; price: number }

const toStructure = (r: StructureRow): Structure => ({
  id: r.id, kind: r.kind as StructureKind, i: r.i, j: r.j, turned: r.turned === 1, condition: r.condition, stock: r.stock,
});

function structuresOf(plotId: string, db: DatabaseSync): Structure[] {
  return (db.prepare('SELECT * FROM plot_structures WHERE plot_id = ? ORDER BY seq').all(plotId) as unknown as StructureRow[]).map(toStructure);
}

const toPlot = (r: PlotRow, db: DatabaseSync): Plot => ({
  id: r.id, owner: r.owner, guild: r.guild, price: r.price, unpaidDays: r.unpaid_days, dojoFee: r.dojo_fee, boughtAt: r.bought_at,
  structures: structuresOf(r.id, db),
});

export function getPlot(plotId: string, db: DatabaseSync = getDatabase()): Plot | null {
  const row = db.prepare('SELECT * FROM plots WHERE id = ?').get(plotId) as PlotRow | undefined;
  return row ? toPlot(row, db) : null;
}

/** Every held plot in a field. */
export function plotsIn(field: LandField, db: DatabaseSync = getDatabase()): Plot[] {
  const ids = new Set(field.plots.map((p) => p.id));
  return (db.prepare('SELECT * FROM plots').all() as unknown as PlotRow[]).filter((r) => ids.has(r.id)).map((r) => toPlot(r, db));
}

/** The plots an account works: its own, then its guild's. */
export function plotsOf(accountId: string, db: DatabaseSync = getDatabase()): Plot[] {
  const guild = guildIdOf(accountId, db);
  const rows = [
    ...db.prepare('SELECT * FROM plots WHERE owner = ? AND guild IS NULL ORDER BY bought_at').all(accountId),
    guild ? db.prepare('SELECT * FROM plots WHERE guild = ?').get(guild) : undefined,
  ].filter(Boolean) as unknown as PlotRow[];
  return rows.map((r) => toPlot(r, db));
}

/** The account a plot spends from and is paid into. */
export const purseOf = (plot: Pick<Plot, 'id' | 'guild'>): string => (plot.guild ? guildPurseAccount(plot.guild) : plotPurseAccount(plot.id));

export const plotPurse = (plot: Pick<Plot, 'id' | 'guild'>, db: DatabaseSync = getDatabase()): number => getAccountBalance(purseOf(plot), db);

/** Whether the account works this plot's buildings as its own. */
export function works(plot: Pick<Plot, 'owner' | 'guild'>, accountId: string, db: DatabaseSync = getDatabase()): boolean {
  return worksPlot(plot, accountId, guildIdOf(accountId, db));
}

/** Whether the account may spend and build on the plot: its owner, or its guild's founder. */
export function manages(plot: Pick<Plot, 'owner' | 'guild'>, accountId: string, db: DatabaseSync = getDatabase()): boolean {
  if (plot.guild) return getGuild(plot.guild, db)?.founder === accountId;
  return plot.owner === accountId;
}

function managed(plotId: string, accountId: string, db: DatabaseSync): Plot {
  const plot = getPlot(plotId, db);
  if (!plot) throw new Error('Nobody holds that plot');
  if (!manages(plot, accountId, db)) throw new Error(plot.guild ? "Only the guild's founder builds on its plot" : 'That plot is not yours');
  return plot;
}

/** What this buyer would pay for a plot in the field now. */
export function priceFor(field: LandField, nation: Element | null, db: DatabaseSync = getDatabase()): number {
  return plotPrice(field, plotsIn(field, db).length, nation);
}

/** Buys a free plot from the Lord's surveyor, for the buyer or (by its founder) for their guild. */
export function buyPlot(
  params: { accountId: string; nation: Element | null; plotId: string; forGuild?: boolean; now?: number },
  db: DatabaseSync = getDatabase(),
): Plot {
  const field = fieldOfPlot(params.plotId);
  if (!field) throw new Error('No such plot');
  if (getPlot(params.plotId, db)) throw new Error('That plot is already held');
  const guildId = guildIdOf(params.accountId, db);
  if (params.forGuild) {
    const guild = guildId ? getGuild(guildId, db) : null;
    if (!guild) throw new Error('You belong to no guild');
    if (guild.founder !== params.accountId) throw new Error('Only the founder buys land for the guild');
  }
  if (params.forGuild ? db.prepare('SELECT 1 FROM plots WHERE guild = ?').get(guildId) : db.prepare('SELECT 1 FROM plots WHERE owner = ? AND guild IS NULL').get(params.accountId)) {
    throw new Error(params.forGuild ? 'Your guild already holds a plot' : 'You already hold a plot');
  }
  const price = priceFor(field, params.nation, db);
  const payer = params.forGuild ? guildPurseAccount(guildId!) : params.accountId;
  const now = params.now ?? Date.now();
  withSavepoint(db, () => {
    if (params.forGuild) { if (getAccountBalance(payer, db) < price) throw new Error(`The surveyor asks ${price} CHROMA from the guild's purse`); }
    else requireCoin(payer, price, `The surveyor asks ${price} CHROMA`, db);
    recordTransaction({ from: payer, to: TREASURY_ACCOUNT_ID, amount: price, reason: 'plot_purchase', refId: params.plotId, timestamp: now }, db);
    db.prepare('INSERT INTO plots (id, owner, guild, price, unpaid_days, dojo_fee, bought_at, updated_at) VALUES (?, ?, ?, ?, 0, ?, ?, ?)')
      .run(params.plotId, params.accountId, params.forGuild ? guildId : null, price, DOJO.defaultFee, now, now);
  });
  return getPlot(params.plotId, db)!;
}

/** Anyone who works the plot can put coin into its purse. */
export function depositToPlot(params: { accountId: string; plotId: string; amount: number; now?: number }, db: DatabaseSync = getDatabase()): number {
  const plot = getPlot(params.plotId, db);
  if (!plot) throw new Error('Nobody holds that plot');
  if (!works(plot, params.accountId, db)) throw new Error('That plot is not yours');
  const amount = Math.floor(params.amount);
  if (!(amount > 0)) throw new Error('Name an amount');
  requireCoin(params.accountId, amount, `You carry less than ${amount} CHROMA`, db);
  recordTransaction({ from: params.accountId, to: purseOf(plot), amount, reason: plot.guild ? 'guild_deposit' : 'plot_deposit', refId: plot.id, timestamp: params.now ?? Date.now() }, db);
  return plotPurse(plot, db);
}

/** The owner (or the guild's founder) takes coin back out of the plot's purse. */
export function withdrawFromPlot(params: { accountId: string; plotId: string; amount: number; now?: number }, db: DatabaseSync = getDatabase()): number {
  const plot = managed(params.plotId, params.accountId, db);
  const amount = Math.floor(params.amount);
  if (!(amount > 0)) throw new Error('Name an amount');
  if (plotPurse(plot, db) < amount) throw new Error(`The plot's purse holds ${plotPurse(plot, db)} CHROMA`);
  recordTransaction({ from: purseOf(plot), to: params.accountId, amount, reason: plot.guild ? 'guild_withdrawal' : 'plot_withdrawal', refId: plot.id, timestamp: params.now ?? Date.now() }, db);
  return plotPurse(plot, db);
}

/** Raises a structure on the grid. The builders are paid from the plot's purse. */
export function buildStructure(
  params: { accountId: string; plotId: string; kind: StructureKind; i: number; j: number; turned: boolean; now?: number },
  db: DatabaseSync = getDatabase(),
): Structure {
  const plot = managed(params.plotId, params.accountId, db);
  const refusal = placementRefusal(plot.structures, params.kind, params.i, params.j, params.turned);
  if (refusal) throw new Error(refusal);
  const spec = STRUCTURES[params.kind];
  const now = params.now ?? Date.now();
  const s: Structure = { id: randomUUID().replace(/-/g, '').slice(0, 12), kind: params.kind, i: params.kind === 'walls' ? 0 : params.i,
    j: params.kind === 'walls' ? 0 : params.j, turned: params.kind === 'walls' ? false : params.turned, condition: 100, stock: 0 };
  withSavepoint(db, () => {
    if (plotPurse(plot, db) < spec.cost) throw new Error(`The builders ask ${spec.cost} CHROMA from the plot's purse`);
    recordTransaction({ from: purseOf(plot), to: TREASURY_ACCOUNT_ID, amount: spec.cost, reason: 'plot_build', refId: s.id, metadata: { plot: plot.id, kind: s.kind }, timestamp: now }, db);
    const seq = ((db.prepare('SELECT COALESCE(MAX(seq), 0) AS n FROM plot_structures WHERE plot_id = ?').get(plot.id) as { n: number }).n) + 1;
    db.prepare('INSERT INTO plot_structures (id, plot_id, kind, i, j, turned, condition, stock, seq, built_at) VALUES (?, ?, ?, ?, ?, ?, 100, 0, ?, ?)')
      .run(s.id, plot.id, s.kind, s.i, s.j, s.turned ? 1 : 0, seq, now);
  });
  return s;
}

function structureOn(plotId: string, structureId: string, db: DatabaseSync): Structure {
  const row = db.prepare('SELECT * FROM plot_structures WHERE id = ? AND plot_id = ?').get(structureId, plotId) as StructureRow | undefined;
  if (!row) throw new Error('No such building on that plot');
  return toStructure(row);
}

/** Pulls a structure down. Nothing is paid back; a stall's stock and a mine's shards go to whoever pulls it down. */
export function demolishStructure(params: { accountId: string; plotId: string; structureId: string; now?: number }, db: DatabaseSync = getDatabase()): void {
  const plot = managed(params.plotId, params.accountId, db);
  const s = structureOn(plot.id, params.structureId, db);
  const now = params.now ?? Date.now();
  const field = fieldOfPlot(plot.id)!;
  withSavepoint(db, () => {
    if (s.kind === 'mine' && s.stock > 0) {
      addItems({ accountId: params.accountId, from: 'world', stacks: [{ itemId: shardOf(field.nation), quantity: s.stock }], reason: 'mine_collect', refId: s.id, now }, db);
    }
    if (s.kind === 'stall') for (const l of listingsOf(plot.id, db).filter((x) => x.structure === s.id)) returnListing(l, params.accountId, now, db);
    db.prepare('DELETE FROM plot_structures WHERE id = ?').run(s.id);
  });
}

/** Puts a worn or ruined building right, paid from the plot's purse. */
export function repairStructure(params: { accountId: string; plotId: string; structureId: string; now?: number }, db: DatabaseSync = getDatabase()): { cost: number } {
  const plot = managed(params.plotId, params.accountId, db);
  const s = structureOn(plot.id, params.structureId, db);
  const cost = repairCostOf(s.kind, s.condition);
  if (cost <= 0) throw new Error('It needs no mending');
  withSavepoint(db, () => {
    if (plotPurse(plot, db) < cost) throw new Error(`The builders ask ${cost} CHROMA from the plot's purse`);
    recordTransaction({ from: purseOf(plot), to: TREASURY_ACCOUNT_ID, amount: cost, reason: 'plot_repair', refId: s.id, metadata: { plot: plot.id, kind: s.kind }, timestamp: params.now ?? Date.now() }, db);
    db.prepare('UPDATE plot_structures SET condition = 100 WHERE id = ?').run(s.id);
  });
  return { cost };
}

/** Whoever works the plot takes the mine's shards into their satchel. */
export function collectMine(params: { accountId: string; plotId: string; now?: number }, db: DatabaseSync = getDatabase()): { item: string; quantity: number } {
  const plot = getPlot(params.plotId, db);
  if (!plot) throw new Error('Nobody holds that plot');
  if (!works(plot, params.accountId, db)) throw new Error('That mine is not yours');
  const mine = plot.structures.find((s) => s.kind === 'mine');
  if (!mine) throw new Error('This plot has no mine');
  if (mine.stock <= 0) throw new Error('The mine has nothing dug yet');
  const item = shardOf(fieldOfPlot(plot.id)!.nation);
  withSavepoint(db, () => {
    db.prepare('UPDATE plot_structures SET stock = 0 WHERE id = ?').run(mine.id);
    addItems({ accountId: params.accountId, from: 'world', stacks: [{ itemId: item, quantity: mine.stock }], reason: 'mine_collect', refId: mine.id, now: params.now }, db);
  });
  return { item, quantity: mine.stock };
}

// --- The dojo --------------------------------------------------------------------------------------------------

export function setDojoFee(params: { accountId: string; plotId: string; fee: number }, db: DatabaseSync = getDatabase()): number {
  const plot = managed(params.plotId, params.accountId, db);
  const fee = Math.floor(params.fee);
  if (!(fee >= 0 && fee <= DOJO.maxFee)) throw new Error(`A dojo's fee is 0 to ${DOJO.maxFee} CHROMA`);
  db.prepare('UPDATE plots SET dojo_fee = ? WHERE id = ?').run(fee, plot.id);
  return fee;
}

/**
 * A Shaper trains at a plot's dojo: once a day each, for the owner's fee into the plot's purse (free to those who
 * work the plot). A session counts as a fight won toward the next trial.
 */
export function trainAtDojo(
  params: { accountId: string; role: 'Shaper' | 'Hush'; plotId: string; now?: number },
  db: DatabaseSync = getDatabase(),
): { fee: number; nextAt: number } {
  if (params.role !== 'Shaper') throw new Error('A dojo trains Shapers; the Hush learn at the forge');
  const plot = getPlot(params.plotId, db);
  if (!plot) throw new Error('Nobody holds that plot');
  const dojo = plot.structures.find((s) => s.kind === 'dojo');
  if (!dojo) throw new Error('This plot has no dojo');
  if (structureState(dojo.condition) === 'ruined') throw new Error('The dojo lies in ruins');
  const now = params.now ?? Date.now();
  const gap = DOJO.everyHours * 3_600_000;
  const last = db.prepare('SELECT at FROM plot_training WHERE plot_id = ? AND account_id = ?').get(plot.id, params.accountId) as { at: number } | undefined;
  if (last && now - last.at < gap) throw new Error('You have trained here today; come back tomorrow');
  const fee = works(plot, params.accountId, db) ? 0 : plot.dojoFee;
  withSavepoint(db, () => {
    if (fee > 0) {
      requireCoin(params.accountId, fee, `The dojo asks ${fee} CHROMA`, db);
      recordTransaction({ from: params.accountId, to: purseOf(plot), amount: fee, reason: 'dojo_fee', refId: plot.id, timestamp: now }, db);
    }
    db.prepare(`INSERT INTO plot_training (plot_id, account_id, at) VALUES (?, ?, ?)
      ON CONFLICT(plot_id, account_id) DO UPDATE SET at = excluded.at`).run(plot.id, params.accountId, now);
    recordWin(params.accountId, db);
  });
  return { fee, nextAt: now + gap };
}

// --- Stalls ----------------------------------------------------------------------------------------------------

/** Items on a stall are held by the lot itself on the item ledger, as a loot pile holds its contents. */
export const lotAccount = (listingId: string): string => `lot_${listingId}`;

interface ListingRow { id: string; plot_id: string; structure_id: string; item_id: string; quantity: number; price: number; lister: string | null }
const toListing = (r: ListingRow): Listing & { structure: string; lister: string | null } => ({ id: r.id, plot: r.plot_id, structure: r.structure_id, item: r.item_id, quantity: r.quantity, price: r.price, lister: r.lister });

export function listingsOf(plotId: string, db: DatabaseSync = getDatabase()): Array<Listing & { structure: string; lister: string | null }> {
  return (db.prepare('SELECT * FROM plot_listings WHERE plot_id = ? ORDER BY created_at').all(plotId) as unknown as ListingRow[]).map(toListing);
}

/** A lot goes home to whoever put it out; lots from before that was written down go to `fallback`. */
function returnListing(l: Listing & { lister?: string | null }, fallback: string, now: number, db: DatabaseSync): void {
  addItems({ accountId: l.lister ?? fallback, from: lotAccount(l.id), stacks: [{ itemId: l.item, quantity: l.quantity }], reason: 'stall_stock', refId: l.id, now }, db);
  db.prepare('DELETE FROM plot_listings WHERE id = ?').run(l.id);
}

/** Puts carried items out on a stall at a price each. */
export function listAtStall(
  params: { accountId: string; plotId: string; item: string; quantity: number; price: number; now?: number },
  db: DatabaseSync = getDatabase(),
): Listing {
  const plot = getPlot(params.plotId, db);
  if (!plot) throw new Error('Nobody holds that plot');
  if (!works(plot, params.accountId, db)) throw new Error('That stall is not yours');
  const stall = plot.structures.find((s) => s.kind === 'stall' && structureState(s.condition) !== 'ruined');
  if (!stall) throw new Error(plot.structures.some((s) => s.kind === 'stall') ? 'The stall lies in ruins' : 'This plot has no stall');
  const stalls = plot.structures.filter((s) => s.kind === 'stall' && s.condition > 0).length;
  if (listingsOf(plot.id, db).length >= STALL.maxListings * stalls) throw new Error(`The stall${stalls > 1 ? 's hold' : ' holds'} ${STALL.maxListings * stalls} lots at most`);
  const quantity = Math.floor(params.quantity);
  const price = Math.floor(params.price);
  if (!(quantity > 0)) throw new Error('Name how many');
  if (!(price > 0 && price <= STALL.maxPrice)) throw new Error('Name a price');
  if (getItemCount(params.accountId, params.item, db) < quantity) throw new Error('You do not carry that many');
  const now = params.now ?? Date.now();
  const id = randomUUID().replace(/-/g, '').slice(0, 12);
  withSavepoint(db, () => {
    removeItems({ accountId: params.accountId, to: lotAccount(id), stacks: [{ itemId: params.item, quantity }], reason: 'stall_stock', refId: id, now }, db);
    db.prepare('INSERT INTO plot_listings (id, plot_id, structure_id, item_id, quantity, price, created_at, lister) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(id, plot.id, stall.id, params.item, quantity, price, now, params.accountId);
  });
  return { id, plot: plot.id, item: params.item, quantity, price };
}

/** Takes a lot back off the stall into the satchel. */
export function unlist(params: { accountId: string; plotId: string; listingId: string; now?: number }, db: DatabaseSync = getDatabase()): void {
  const plot = getPlot(params.plotId, db);
  if (!plot) throw new Error('That stall is not yours');
  const l = listingsOf(plot.id, db).find((x) => x.id === params.listingId);
  if (!l) throw new Error('That lot is gone');
  // The one who put a lot out takes it back; whoever runs the plot can clear it, and it still goes home to them.
  const mine = l.lister === params.accountId && works(plot, params.accountId, db);
  if (!mine && !manages(plot, params.accountId, db) && !(!l.lister && works(plot, params.accountId, db))) throw new Error('That lot is not yours');
  withSavepoint(db, () => returnListing(l, params.accountId, params.now ?? Date.now(), db));
}

/** Buys from a player's stall: coin to the plot's purse, the Lord's cut to the treasury, the items to the buyer. */
export function buyFromStall(
  params: { accountId: string; plotId: string; listingId: string; quantity: number; now?: number },
  db: DatabaseSync = getDatabase(),
): { item: string; quantity: number; paid: number; tax: number } {
  const plot = getPlot(params.plotId, db);
  if (!plot) throw new Error('Nobody holds that plot');
  const l = listingsOf(plot.id, db).find((x) => x.id === params.listingId);
  if (!l) throw new Error('That lot is gone');
  const stall = plot.structures.find((s) => s.id === l.structure);
  if (!stall || stall.condition <= 0) throw new Error('The stall is shut');
  const quantity = Math.floor(params.quantity);
  if (!(quantity > 0 && quantity <= l.quantity)) throw new Error(`The stall holds ${l.quantity}`);
  const paid = l.price * quantity;
  const tax = Math.floor(paid * LAND.stallTax);
  const now = params.now ?? Date.now();
  withSavepoint(db, () => {
    requireCoin(params.accountId, paid, `That costs ${paid} CHROMA`, db);
    recordTransaction({ from: params.accountId, to: purseOf(plot), amount: paid, reason: 'stall_sale', refId: l.id, metadata: { item: l.item, quantity }, timestamp: now }, db);
    if (tax > 0) recordTransaction({ from: purseOf(plot), to: TREASURY_ACCOUNT_ID, amount: tax, reason: 'stall_tax', refId: l.id, timestamp: now }, db);
    addItems({ accountId: params.accountId, from: lotAccount(l.id), stacks: [{ itemId: l.item, quantity }], reason: 'stall_sale', refId: l.id, now }, db);
    if (quantity === l.quantity) db.prepare('DELETE FROM plot_listings WHERE id = ?').run(l.id);
    else db.prepare('UPDATE plot_listings SET quantity = quantity - ? WHERE id = ?').run(quantity, l.id);
  });
  return { item: l.item, quantity, paid, tax };
}

// --- The day ----------------------------------------------------------------------------------------------------

export interface LandDayReport { plot: string; paid: number; forfeit: boolean; dug: number; stolen: number; decayed: number }

/** Runs a day on every held plot: the bill paid to the Lord, decay, the mines, and the plots that go back. */
export function tickLandDay(now: number, db: DatabaseSync = getDatabase()): LandDayReport[] {
  const out: LandDayReport[] = [];
  for (const field of Object.values(LAND_FIELDS)) {
    for (const plot of plotsIn(field!, db)) {
      const purse = purseOf(plot);
      const day = plotDay({ purse: getAccountBalance(purse, db), unpaidDays: plot.unpaidDays, structures: plot.structures });
      withSavepoint(db, () => {
        if (day.paid > 0) {
          recordTransaction({ from: purse, to: TREASURY_ACCOUNT_ID, amount: day.paid, reason: 'plot_tax', refId: plot.id,
            metadata: { bill: dailyBill(plot.structures.filter((s) => s.condition > 0)) }, timestamp: now }, db);
        }
        if (day.forfeit) {
          // The plot goes back to the Lord: the buildings are pulled down and any stall stock goes home to its owner.
          for (const l of listingsOf(plot.id, db)) returnListing(l, plot.owner, now, db);
          db.prepare('DELETE FROM plot_structures WHERE plot_id = ?').run(plot.id);
          db.prepare('DELETE FROM plot_training WHERE plot_id = ?').run(plot.id);
          db.prepare('DELETE FROM plots WHERE id = ?').run(plot.id);
          return;
        }
        db.prepare('UPDATE plots SET unpaid_days = ?, updated_at = ? WHERE id = ?').run(day.unpaidDays, now, plot.id);
        for (const s of day.structures) db.prepare('UPDATE plot_structures SET condition = ?, stock = ? WHERE id = ?').run(s.condition, s.stock, s.id);
      });
      out.push({ plot: plot.id, paid: day.paid, forfeit: day.forfeit, dug: day.dug, stolen: day.stolen, decayed: day.decayed.length });
    }
  }
  return out;
}

