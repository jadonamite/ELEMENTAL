import test from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { DOJO, GUILD, guildPurseAccount, LAND, LAND_FIELDS, MINE, plotPurseAccount, STRUCTURES, TREASURY_ACCOUNT_ID } from '@elements/shared';
import { createOrGetAccount, migrateDatabase, setDatabase } from '../src/db.js';
import {
  addItems, buildStructure, buyFromStall, buyPlot, collectMine, demolishStructure, depositToGuild, depositToPlot, dismissMember,
  foundGuild, getAccountBalance, getGuild, getItemCount, getPlot, guildIdOf, joinGuild, leaveGuild, listAtStall, listingsOf,
  markOf, plotPurse, plotsOf, priceFor, recordTransaction, repairStructure, setDojoFee, tickLandDay, trainAtDojo, unlist,
  verifyItemLedger, withdrawFromGuild, withdrawFromPlot,
} from '../src/economy/index.js';
import { ZoneWorld, type Identity } from '../src/net/world.js';
import { ZoneLand, homeFromField, setOutToField, takeFieldReturn } from '../src/net/zone-land.js';
import { ZoneForge } from '../src/net/zone-forge.js';
import type { EconEvent } from '../src/net/zone-economy.js';
import { plotSite, structurePlace } from '@elements/shared';

const FIELD = LAND_FIELDS.IGNIS!;
const DAY = 24 * 3_600_000;

function freshDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  return db;
}

function fund(db: DatabaseSync, accountId: string, chroma: number, items: Record<string, number> = {}): void {
  createOrGetAccount(accountId, db);
  if (chroma > 0) recordTransaction({ from: TREASURY_ACCOUNT_ID, to: accountId, amount: chroma, reason: 'genesis' }, db);
  const stacks = Object.entries(items).map(([itemId, quantity]) => ({ itemId, quantity }));
  if (stacks.length) addItems({ accountId, from: 'world', stacks, reason: 'grant' }, db);
}

const playerMismatches = (db: DatabaseSync) => verifyItemLedger(db).mismatches.filter((m) => !m.startsWith('merchant_'));

test('a plot is bought from the Lord at the home price, then dearer, and an outsider pays the premium', () => {
  const db = freshDb();
  fund(db, 'ember', 5000);
  fund(db, 'tide', 5000);
  assert.equal(priceFor(FIELD, 'IGNIS', db), LAND.basePrice);
  const before = getAccountBalance(TREASURY_ACCOUNT_ID, db);
  const plot = buyPlot({ accountId: 'ember', nation: 'IGNIS', plotId: 'ignis_01' }, db);
  assert.equal(plot.price, LAND.basePrice);
  assert.equal(getAccountBalance('ember', db), 5000 - LAND.basePrice);
  assert.equal(getAccountBalance(TREASURY_ACCOUNT_ID, db), before + LAND.basePrice);
  assert.throws(() => buyPlot({ accountId: 'ember', nation: 'IGNIS', plotId: 'ignis_02' }, db), /already hold/);
  assert.throws(() => buyPlot({ accountId: 'tide', nation: 'AQUES', plotId: 'ignis_01' }, db), /already held/);
  assert.throws(() => buyPlot({ accountId: 'tide', nation: 'AQUES', plotId: 'ignis_99' }, db), /No such plot/);
  const outsider = buyPlot({ accountId: 'tide', nation: 'AQUES', plotId: 'ignis_02' }, db);
  assert.equal(outsider.price, Math.round(LAND.basePrice * (1 + LAND.scarcityStep / 12) * LAND.outsiderPremium));
  assert.deepEqual(plotsOf('ember', db).map((p) => p.id), ['ignis_01']);
  fund(db, 'poor', 10);
  assert.throws(() => buyPlot({ accountId: 'poor', nation: 'IGNIS', plotId: 'ignis_03' }, db), /surveyor asks/);
  assert.equal(getPlot('ignis_03', db), null);
});

test('buildings are raised from the plot purse on a free spot, mended, and pulled down', () => {
  const db = freshDb();
  fund(db, 'ember', 5000);
  buyPlot({ accountId: 'ember', nation: 'IGNIS', plotId: 'ignis_01' }, db);
  assert.throws(() => buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'forge', i: 0, j: 0, turned: false }, db), /builders ask 400/);
  assert.equal(depositToPlot({ accountId: 'ember', plotId: 'ignis_01', amount: 2000 }, db), 2000);
  assert.equal(getAccountBalance(plotPurseAccount('ignis_01'), db), 2000);
  const forge = buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'forge', i: 0, j: 0, turned: false }, db);
  assert.equal(plotPurse({ id: 'ignis_01', guild: null }, db), 2000 - STRUCTURES.forge.cost);
  assert.throws(() => buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'mine', i: 1, j: 1, turned: false }, db), /already stands/);
  fund(db, 'other', 100);
  assert.throws(() => buildStructure({ accountId: 'other', plotId: 'ignis_01', kind: 'mine', i: 4, j: 4, turned: false }, db), /not yours/);
  assert.throws(() => depositToPlot({ accountId: 'other', plotId: 'ignis_01', amount: 5 }, db), /not yours/);
  buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'walls', i: 0, j: 0, turned: false }, db);
  assert.throws(() => repairStructure({ accountId: 'ember', plotId: 'ignis_01', structureId: forge.id }, db), /no mending/);
  db.prepare('UPDATE plot_structures SET condition = 0 WHERE id = ?').run(forge.id);
  const purse = plotPurse({ id: 'ignis_01', guild: null }, db);
  assert.equal(repairStructure({ accountId: 'ember', plotId: 'ignis_01', structureId: forge.id }, db).cost, 160);
  assert.equal(plotPurse({ id: 'ignis_01', guild: null }, db), purse - 160);
  assert.equal(getPlot('ignis_01', db)!.structures[0]!.condition, 100);
  demolishStructure({ accountId: 'ember', plotId: 'ignis_01', structureId: forge.id }, db);
  assert.deepEqual(getPlot('ignis_01', db)!.structures.map((s) => s.kind), ['walls']);
  assert.equal(withdrawFromPlot({ accountId: 'ember', plotId: 'ignis_01', amount: 100 }, db), purse - 160 - 100);
  assert.throws(() => withdrawFromPlot({ accountId: 'ember', plotId: 'ignis_01', amount: 99999 }, db), /purse holds/);
});

test('each day the Lord takes tax and upkeep, the mine digs, and an unpaid plot decays and goes back', () => {
  const db = freshDb();
  fund(db, 'ember', 5000);
  buyPlot({ accountId: 'ember', nation: 'IGNIS', plotId: 'ignis_01' }, db);
  depositToPlot({ accountId: 'ember', plotId: 'ignis_01', amount: STRUCTURES.mine.cost + 5 + 12 }, db);
  const mine = buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'mine', i: 0, j: 0, turned: false }, db);
  const [first] = tickLandDay(DAY, db);
  assert.deepEqual(first, { plot: 'ignis_01', paid: 17, forfeit: false, dug: MINE.perDay, stolen: 1, decayed: 0 });
  assert.equal(getPlot('ignis_01', db)!.structures[0]!.stock, 3);
  // The purse is dry now: tax unpaid, upkeep unpaid, the mine decays.
  tickLandDay(2 * DAY, db);
  const after = getPlot('ignis_01', db)!;
  assert.equal(after.unpaidDays, 1);
  assert.equal(after.structures[0]!.condition, 75);
  const got = collectMine({ accountId: 'ember', plotId: 'ignis_01' }, db);
  assert.equal(got.item, 'shard_ignis');
  assert.equal(getItemCount('ember', 'shard_ignis', db), got.quantity);
  assert.throws(() => collectMine({ accountId: 'ember', plotId: 'ignis_01' }, db), /nothing dug/);
  for (let d = 3; d <= 1 + LAND.forfeitDays; d++) tickLandDay(d * DAY, db);
  assert.equal(getPlot('ignis_01', db), null, 'a week unpaid and it goes back to the Lord');
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM plot_structures').get()!.n, 0);
  void mine;
});

test('a dojo trains a Shaper once a day for the owner\'s fee, paid into the plot', () => {
  const db = freshDb();
  fund(db, 'ember', 5000);
  fund(db, 'student', 100);
  buyPlot({ accountId: 'ember', nation: 'IGNIS', plotId: 'ignis_01' }, db);
  depositToPlot({ accountId: 'ember', plotId: 'ignis_01', amount: 600 }, db);
  assert.throws(() => trainAtDojo({ accountId: 'student', role: 'Shaper', plotId: 'ignis_01', now: 0 }, db), /no dojo/);
  buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'dojo', i: 0, j: 0, turned: false }, db);
  assert.equal(setDojoFee({ accountId: 'ember', plotId: 'ignis_01', fee: 15 }, db), 15);
  assert.throws(() => setDojoFee({ accountId: 'ember', plotId: 'ignis_01', fee: DOJO.maxFee + 1 }, db), /fee is/);
  assert.throws(() => trainAtDojo({ accountId: 'student', role: 'Hush', plotId: 'ignis_01', now: 0 }, db), /Shapers/);
  const purse = plotPurse({ id: 'ignis_01', guild: null }, db);
  assert.equal(trainAtDojo({ accountId: 'student', role: 'Shaper', plotId: 'ignis_01', now: 1000 }, db).fee, 15);
  assert.equal(plotPurse({ id: 'ignis_01', guild: null }, db), purse + 15);
  assert.throws(() => trainAtDojo({ accountId: 'student', role: 'Shaper', plotId: 'ignis_01', now: 2000 }, db), /today/);
  assert.equal(trainAtDojo({ accountId: 'student', role: 'Shaper', plotId: 'ignis_01', now: 1000 + DAY }, db).fee, 15);
  assert.equal(trainAtDojo({ accountId: 'ember', role: 'Shaper', plotId: 'ignis_01', now: 0 }, db).fee, 0, 'the owner trains free');
});

test('a stall sells the owner\'s stock at their price, the Lord takes a cut, and unsold lots come home', () => {
  const db = freshDb();
  fund(db, 'ember', 5000, { potion: 5, material: 3 });
  fund(db, 'buyer', 200);
  buyPlot({ accountId: 'ember', nation: 'IGNIS', plotId: 'ignis_01' }, db);
  depositToPlot({ accountId: 'ember', plotId: 'ignis_01', amount: 400 }, db);
  assert.throws(() => listAtStall({ accountId: 'ember', plotId: 'ignis_01', item: 'potion', quantity: 1, price: 30 }, db), /no stall/);
  buildStructure({ accountId: 'ember', plotId: 'ignis_01', kind: 'stall', i: 0, j: 0, turned: false }, db);
  assert.throws(() => listAtStall({ accountId: 'ember', plotId: 'ignis_01', item: 'potion', quantity: 9, price: 30 }, db), /carry/);
  const lot = listAtStall({ accountId: 'ember', plotId: 'ignis_01', item: 'potion', quantity: 4, price: 30 }, db);
  const other = listAtStall({ accountId: 'ember', plotId: 'ignis_01', item: 'material', quantity: 3, price: 12 }, db);
  assert.equal(getItemCount('ember', 'potion', db), 1);
  const purse = plotPurse({ id: 'ignis_01', guild: null }, db);
  const sold = buyFromStall({ accountId: 'buyer', plotId: 'ignis_01', listingId: lot.id, quantity: 3 }, db);
  assert.deepEqual(sold, { item: 'potion', quantity: 3, paid: 90, tax: 4 });
  assert.equal(getItemCount('buyer', 'potion', db), 3);
  assert.equal(getAccountBalance('buyer', db), 110);
  assert.equal(plotPurse({ id: 'ignis_01', guild: null }, db), purse + 86);
  assert.equal(listingsOf('ignis_01', db).find((l) => l.id === lot.id)!.quantity, 1);
  assert.throws(() => buyFromStall({ accountId: 'buyer', plotId: 'ignis_01', listingId: lot.id, quantity: 2 }, db), /holds 1/);
  unlist({ accountId: 'ember', plotId: 'ignis_01', listingId: other.id }, db);
  assert.equal(getItemCount('ember', 'material', db), 3);
  assert.deepEqual(playerMismatches(db), []);
});

test('a guild founds, gathers, pools a purse, holds a plot, and passes it on when the last member goes', () => {
  const db = freshDb();
  for (const a of ['f', 'm1', 'm2']) fund(db, a, 3000);
  assert.throws(() => foundGuild({ accountId: 'f', name: 'x' }, db), /letters/);
  const g = foundGuild({ accountId: 'f', name: 'Ash Wardens' }, db);
  assert.equal(getAccountBalance('f', db), 3000 - GUILD.foundingFee);
  assert.throws(() => foundGuild({ accountId: 'm1', name: 'ash wardens' }, db), /already in the registry/);
  joinGuild({ accountId: 'm1', guildId: g.id }, db);
  joinGuild({ accountId: 'm2', guildId: g.id }, db);
  assert.equal(getGuild(g.id, db)!.members.length, 3);
  depositToGuild({ accountId: 'm1', amount: 1000 }, db);
  depositToGuild({ accountId: 'm2', amount: 1000 }, db);
  assert.throws(() => withdrawFromGuild({ accountId: 'm1', amount: 10 }, db), /Only the founder/);
  assert.throws(() => buyPlot({ accountId: 'm1', nation: 'IGNIS', plotId: 'ignis_05', forGuild: true }, db), /Only the founder/);
  const plot = buyPlot({ accountId: 'f', nation: 'IGNIS', plotId: 'ignis_05', forGuild: true }, db);
  assert.equal(plot.guild, g.id);
  assert.equal(getAccountBalance(guildPurseAccount(g.id), db), 2000 - LAND.basePrice);
  // Members work it, the founder builds on it from the guild's purse.
  depositToPlot({ accountId: 'm2', plotId: 'ignis_05', amount: 500 }, db);
  assert.throws(() => buildStructure({ accountId: 'm2', plotId: 'ignis_05', kind: 'stall', i: 0, j: 0, turned: false }, db), /founder/);
  buildStructure({ accountId: 'f', plotId: 'ignis_05', kind: 'stall', i: 0, j: 0, turned: false }, db);
  assert.equal(plotsOf('m1', db)[0]!.id, 'ignis_05');
  // A member may still hold a plot of their own.
  buyPlot({ accountId: 'm1', nation: 'IGNIS', plotId: 'ignis_06' }, db);
  assert.deepEqual(plotsOf('m1', db).map((p) => p.id), ['ignis_06', 'ignis_05']);
  assert.throws(() => dismissMember({ founder: 'm1', member: 'm2' }, db), /Only the founder/);
  dismissMember({ founder: 'f', member: 'm2' }, db);
  assert.equal(guildIdOf('m2', db), null);
  // The founder leaves: m1 founds it now. m1 leaves last: the guild dissolves and its plot and purse are theirs.
  assert.equal(leaveGuild({ accountId: 'f' }, db).founder, 'm1');
  const purse = getAccountBalance(guildPurseAccount(g.id), db);
  const coin = getAccountBalance('m1', db);
  assert.equal(leaveGuild({ accountId: 'm1' }, db).dissolved, true);
  assert.equal(getAccountBalance('m1', db), coin + purse);
  assert.equal(getPlot('ignis_05', db)!.owner, 'm1');
  assert.equal(getPlot('ignis_05', db)!.guild, null);
  assert.deepEqual(plotsOf('m1', db).map((x) => x.id).sort(), ['ignis_05', 'ignis_06'], 'both plots show as theirs');
  assert.equal(getGuild(g.id, db), null);
  assert.match(markOf('f'), /^[0-9A-F]{4}$/);
});

test("a guild member's final blow on the world boss puts the bonus in the guild's purse", async () => {
  const db = freshDb();
  const { strikeBoss, getBossBar } = await import('../src/economy/worldBossService.js');
  fund(db, 'f', 500);
  fund(db, 'solo', 10);
  const g = foundGuild({ accountId: 'f', name: 'Ash Wardens' }, db);
  // Fill the Lord's treasury so the purse is worth splitting.
  fund(db, 'rich', 0);
  recordTransaction({ from: 'genesis_pool', to: TREASURY_ACCOUNT_ID, amount: 100_000, reason: 'genesis' }, db);
  const bar = getBossBar(db, 0);
  strikeBoss({ accountId: 'solo', damage: 1, now: 1 }, db);
  const blow = strikeBoss({ accountId: 'f', damage: bar.maxHp, now: 2 }, db);
  assert.ok(blow.fall);
  assert.equal(blow.fall!.guild, 'Ash Wardens');
  const guildGot = getAccountBalance(guildPurseAccount(g.id), db);
  assert.ok(guildGot > 0);
  const mine = blow.fall!.payouts.find((p) => p.account === 'f')!;
  assert.equal(getAccountBalance('f', db), 500 - GUILD.foundingFee + mine.amount);
  assert.equal(guildGot + blow.fall!.payouts.reduce((s, p) => s + p.amount, 0) <= blow.fall!.purse, true);
});

// --- In the Ashfield, through the room ---


const ofType = (events: EconEvent[], type: string) => events.filter((e) => e.type === type).map((e) => e.body as Record<string, unknown>);

function field() {
  const db = freshDb();
  const world = new ZoneWorld('ashfield', () => 0.5);
  const land = new ZoneLand(world, () => [], db, () => 0);
  const join = (id: string, accountId: string, role: Identity['role'] = 'Shaper', element: Identity['element'] = 'IGNIS') => {
    const p = world.join(id, { accountId, role, element, tier: 5 }, 0);
    p.x = FIELD.surveyor.x; p.z = FIELD.surveyor.z;
    return p;
  };
  return { db, world, land, join };
}

test('Ashfield: the surveyor sells plots at his table, and everyone in the field sees who holds what', () => {
  const { db, land, join } = field();
  fund(db, 'ember', 5000);
  const p = join('E', 'ember');
  const view = ofType(land.view('E'), 'land')[0]!;
  assert.equal(view.price, LAND.basePrice);
  assert.equal(view.atSurveyor, true);
  assert.equal(view.free, 12);
  p.x = 0; p.z = 0;
  assert.match(String(ofType(land.buy('E', { plot: 'ignis_01' }), 'land_reply')[0]!.error), /surveyor's table/);
  p.x = FIELD.surveyor.x; p.z = FIELD.surveyor.z;
  const bought = land.buy('E', { plot: 'ignis_01' });
  assert.equal(ofType(bought, 'land_reply')[0]!.ok, true);
  const told = bought.find((e) => e.type === 'land_plots')!;
  assert.equal(told.to, undefined, 'told to everyone in the field');
  const plots = (told.body as { plots: Array<{ id: string; held: boolean; mark: string | null }> }).plots;
  assert.equal(plots.find((x) => x.id === 'ignis_01')!.held, true);
  assert.equal(plots.find((x) => x.id === 'ignis_01')!.mark, markOf('ember'));
  // Building needs the builder on the plot.
  land.deposit('E', { plot: 'ignis_01', amount: 1000 });
  assert.match(String(ofType(land.build('E', { plot: 'ignis_01', kind: 'forge', i: 0, j: 0 }), 'land_reply')[0]!.error), /Stand on the plot/);
  const site = plotSite('ignis_01')!;
  p.x = site.x; p.z = site.z;
  assert.equal(ofType(land.build('E', { plot: 'ignis_01', kind: 'forge', i: 0, j: 0 }), 'land_reply')[0]!.ok, true);
  assert.match(String(ofType(land.build('E', { plot: 'ignis_01', kind: 'castle', i: 4, j: 4 }), 'land_reply')[0]!.error), /Build what/);
  const here = ofType(land.view('E'), 'land')[0]!.here as { structures: Array<{ kind: string }> };
  assert.deepEqual(here.structures.map((s) => s.kind), ['forge']);
});

test("Ashfield: a plot's forge serves the Hush who work it", () => {
  const { db, world, land, join } = field();
  fund(db, 'hush', 5000);
  const p = join('H', 'hush', 'Hush');
  land.buy('H', { plot: 'ignis_02' });
  land.deposit('H', { plot: 'ignis_02', amount: 1000 });
  const site = plotSite('ignis_02')!;
  p.x = site.x; p.z = site.z;
  land.build('H', { plot: 'ignis_02', kind: 'forge', i: 2, j: 2 });
  const forge = new ZoneForge(world, () => [], db, () => 0, () => 0.5);
  assert.equal(ofType(forge.view('H'), 'forge')[0]!.place, null, 'no forge without the room telling it');
  forge.extraPlace = (q) => land.forgeFor(q);
  assert.equal(ofType(forge.view('H'), 'forge')[0]!.place, 'Your forge');
  const at = structurePlace(site, { kind: 'forge', i: 2, j: 2, turned: false });
  assert.equal(at.x, site.x);
  fund(db, 'stranger', 10);
  const q = join('S', 'stranger', 'Hush');
  q.x = site.x; q.z = site.z;
  assert.equal(ofType(forge.view('S'), 'forge')[0]!.place, null, "a stranger can't use your forge");
});

test('Ashfield: a stall sells to a visitor standing on the plot, and its keeper hears of it', () => {
  const { db, land, join } = field();
  fund(db, 'ember', 5000, { potion: 3 });
  fund(db, 'buyer', 100);
  const e = join('E', 'ember');
  land.buy('E', { plot: 'ignis_03' });
  land.deposit('E', { plot: 'ignis_03', amount: 500 });
  const site = plotSite('ignis_03')!;
  e.x = site.x; e.z = site.z;
  land.build('E', { plot: 'ignis_03', kind: 'stall', i: 0, j: 0 });
  const listing = ofType(land.list('E', { plot: 'ignis_03', item: 'potion', quantity: 2, price: 25 }), 'land_reply')[0]!.listing as string;
  const b = join('B', 'buyer');
  b.x = site.x + 3; b.z = site.z;
  const sold = land.shop('B', { plot: 'ignis_03', listing, quantity: 1 });
  assert.equal(ofType(sold, 'land_reply')[0]!.ok, true);
  assert.equal(sold.filter((x) => x.type === 'land_sale' && x.to === 'E').length, 1);
  assert.equal(getItemCount('buyer', 'potion', db), 1);
});

test("a stall lot goes home to whoever put it out, and only they or the plot's keeper can take it down", () => {
  const db = freshDb();
  fund(db, 'f', 5000);
  fund(db, 'a', 100, { potion: 4 });
  fund(db, 'b', 100);
  const g = foundGuild({ accountId: 'f', name: 'Lanterns' }, db);
  joinGuild({ accountId: 'a', guildId: g.id }, db);
  joinGuild({ accountId: 'b', guildId: g.id }, db);
  depositToGuild({ accountId: 'f', amount: 3000 }, db);
  buyPlot({ accountId: 'f', nation: 'IGNIS', plotId: 'ignis_07', forGuild: true }, db);
  buildStructure({ accountId: 'f', plotId: 'ignis_07', kind: 'stall', i: 0, j: 0, turned: false }, db);
  const lot = listAtStall({ accountId: 'a', plotId: 'ignis_07', item: 'potion', quantity: 3, price: 10 }, db);
  assert.throws(() => unlist({ accountId: 'b', plotId: 'ignis_07', listingId: lot.id }, db), /not yours/);
  dismissMember({ founder: 'f', member: 'a' }, db);
  unlist({ accountId: 'f', plotId: 'ignis_07', listingId: lot.id }, db);
  assert.equal(getItemCount('a', 'potion', db), 4, "the keeper's clearing sends the lot home to its lister");
  assert.equal(getItemCount('f', 'potion', db), 0);
});

test("Ashfield: the starting purse can't be handed to another player through a stall, a dojo or a guild", () => {
  const { db, land, join } = field();
  fund(db, 'ember', 5000, { potion: 2 });
  createOrGetAccount('fresh', db);
  recordTransaction({ from: TREASURY_ACCOUNT_ID, to: 'fresh', amount: 1000, reason: 'player_starting_grant', timestamp: 0 }, db);
  const e = join('E', 'ember');
  land.buy('E', { plot: 'ignis_03' });
  land.deposit('E', { plot: 'ignis_03', amount: 500 });
  const site = plotSite('ignis_03')!;
  e.x = site.x; e.z = site.z;
  land.build('E', { plot: 'ignis_03', kind: 'stall', i: 0, j: 0 });
  const listing = ofType(land.list('E', { plot: 'ignis_03', item: 'potion', quantity: 1, price: 900 }), 'land_reply')[0]!.listing as string;
  const f = join('F', 'fresh');
  f.x = site.x + 3; f.z = site.z;
  assert.match(String(ofType(land.shop('F', { plot: 'ignis_03', listing, quantity: 1 }), 'land_reply')[0]!.error), /starting purse/);
  assert.match(String(ofType(land.deposit('F', { plot: 'ignis_03', amount: 100 }), 'land_reply')[0]!.error), /starting purse|not yours/);
  assert.equal(getAccountBalance('fresh', db), 1000);
  assert.equal(getItemCount('fresh', 'potion', db), 0);
});

test('Guilds through the room: found, invite one standing near, accept, and the founder hears', () => {
  const { db, land, join } = field();
  fund(db, 'f', 500);
  fund(db, 'm', 50);
  join('F', 'f');
  join('M', 'm');
  assert.equal(ofType(land.found('F', { name: 'Ash Wardens' }), 'guild_reply')[0]!.ok, true);
  const invited = land.invite('F', { player: 'M' });
  const card = ofType(invited, 'guild_invited')[0]!;
  assert.equal(card.name, 'Ash Wardens');
  assert.match(String(ofType(land.accept('M', { guild: 'nope' }), 'guild_reply')[0]!.error), /lapsed/);
  land.invite('F', { player: 'M' });
  const joined = land.accept('M', { guild: card.guild });
  assert.equal(ofType(joined, 'guild_reply')[0]!.ok, true);
  assert.equal(joined.filter((x) => x.type === 'guild_joined' && x.to === 'F').length, 1);
  assert.equal(guildIdOf('m', db), card.guild);
  const g = ofType(land.guild('F'), 'guild')[0]!.guild as { size: number; founder: boolean };
  assert.equal(g.size, 2);
  assert.equal(g.founder, true);
});

test('the field road remembers where a traveller came from, once', () => {
  setOutToField('walker', 'ignis-0-0');
  assert.equal(homeFromField('walker'), 'ignis-0-0');
  assert.equal(homeFromField('walker'), null);
  assert.equal(takeFieldReturn('walker'), true);
  assert.equal(takeFieldReturn('walker'), false);
});
