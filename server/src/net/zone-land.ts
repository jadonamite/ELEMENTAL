import type { DatabaseSync } from 'node:sqlite';
import {
  dailyBill, DOJO, fieldOfZone, GUILD, isStructureKind, LAND, nearSpot, plotAt, plotSite, repairCostOf, STALL, STRUCTURES,
  structurePlace, structureState, type ForgePlace, type LandField,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import {
  buildStructure, buyFromStall, buyPlot, collectMine, demolishStructure, depositToGuild, depositToPlot, dismissMember, foundGuild,
  getGuild, getPlot, guildOf, joinGuild, leaveGuild, listAtStall, listingsOf, manages, markOf, plotPurse, plotsIn, plotsOf, priceFor,
  repairStructure, setDojoFee, trainAtDojo, unlist, withdrawFromGuild, withdrawFromPlot, works, type Plot,
} from '../economy/index.js';
import { isGuest, tradeableChroma } from './money.js';
import type { EconEvent } from './zone-economy.js';
import type { ServerPlayer, ZoneWorld } from './world.js';

const asRecord = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? raw as Record<string, unknown> : {});
const text = (v: unknown, max = 64): string => (typeof v === 'string' ? v.slice(0, max) : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : NaN);

/** A guild's invitation lapses after this long. */
const INVITE_MS = 120_000;

/** Players who walked out to a field, by account: the zone they left, so the road back leads there. */
const fieldTrips = new Map<string, string>();
/** Accounts walking back from a field, to stand at the road post when they rejoin their town's room. */
const fromField = new Set<string>();

export function setOutToField(accountId: string, fromZone: string): void { fieldTrips.set(accountId, fromZone); }
/** The zone a traveller left for the field (their way home), forgotten as they go. */
export function homeFromField(accountId: string): string | null {
  const zone = fieldTrips.get(accountId) ?? null;
  fieldTrips.delete(accountId);
  fromField.add(accountId);
  return zone;
}
/** Whether this account is just back from a field: true once. */
export function takeFieldReturn(accountId: string): boolean { return fromField.delete(accountId); }

/**
 * Land and guilds in a room. In a field zone: the surveyor's sales, building, the purse, the mine, the dojo and the
 * stalls, with the field's plots told to everyone in it whenever one changes. Guilds work from any room. A message
 * only names the player's choice; where they stand, who they are and what they own come from the room and the books.
 */
export class ZoneLand {
  readonly field: LandField | null;
  private readonly invites = new Map<string, { guild: string; from: string; at: number }>();

  constructor(
    private readonly world: ZoneWorld,
    private readonly purse: (id: string) => EconEvent[],
    private readonly db: DatabaseSync = getDatabase(),
    private readonly clock: () => number = Date.now,
  ) {
    this.field = fieldOfZone(world.zone);
  }

  private reply(id: string, ok: boolean, action: string, data: Record<string, unknown> = {}): EconEvent {
    return { to: id, type: 'land_reply', body: { ok, action, ...data } };
  }

  private who(id: string): ServerPlayer | null {
    const p = this.world.players.get(id);
    return p && !isGuest(p.accountId) ? p : null;
  }

  /** The plot a player stands on in this field, or null. */
  private standingOn(p: ServerPlayer): string | null {
    return this.field ? plotAt(this.world.zone, p.x, p.z, 1)?.id ?? null : null;
  }

  private guildName(guildId: string | null): string | null {
    return guildId ? getGuild(guildId, this.db)?.name ?? null : null;
  }

  /** The field's plots as everyone sees them: who holds each and what stands on it. Told to all on any change. */
  plots(to?: string): EconEvent[] {
    if (!this.field) return [];
    const held = new Map(plotsIn(this.field, this.db).map((p) => [p.id, p]));
    const plots = this.field.plots.map((site) => {
      const p = held.get(site.id);
      return {
        id: site.id, held: !!p, mark: p ? markOf(p.owner) : null, guild: p ? this.guildName(p.guild) : null,
        structures: (p?.structures ?? []).map((s) => ({ id: s.id, kind: s.kind, i: s.i, j: s.j, turned: s.turned, state: structureState(s.condition), stock: s.kind === 'mine' ? s.stock : 0 })),
        listings: p ? listingsOf(p.id, this.db).length : 0,
      };
    });
    const body = { field: this.field.zone, plots };
    if (to) return [{ to, type: 'land_plots', body }];
    return [{ type: 'land_plots', body }];
  }

  /** A plot in full, for one who works it or stands on it. */
  private plotDetail(plot: Plot, accountId: string): Record<string, unknown> {
    const site = plotSite(plot.id)!;
    const mine = works(plot, accountId, this.db);
    const live = plot.structures.filter((s) => s.condition > 0);
    return {
      id: plot.id, mark: markOf(plot.owner), guild: this.guildName(plot.guild), yours: mine, manage: manages(plot, accountId, this.db),
      purse: mine ? plotPurse(plot, this.db) : null, bill: mine ? dailyBill(live) : null, unpaidDays: mine ? plot.unpaidDays : null,
      dojoFee: plot.dojoFee,
      structures: plot.structures.map((s) => ({
        id: s.id, kind: s.kind, name: STRUCTURES[s.kind].name, i: s.i, j: s.j, turned: s.turned, condition: s.condition, state: structureState(s.condition),
        stock: s.stock, repair: repairCostOf(s.kind, s.condition), upkeep: STRUCTURES[s.kind].upkeep, at: structurePlace(site, s),
      })),
      listings: listingsOf(plot.id, this.db).map((l) => ({ id: l.id, item: l.item, quantity: l.quantity, price: l.price })),
    };
  }

  /** What the land window draws: the field, the price to this buyer, the player's plots, the plot underfoot, their guild. */
  view(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    if (isGuest(p.accountId)) return [{ to: id, type: 'land', body: { guest: true } }];
    const guild = guildOf(p.accountId, this.db);
    const here = this.standingOn(p);
    const herePlot = here ? getPlot(here, this.db) : null;
    return [{
      to: id, type: 'land',
      body: {
        field: this.field ? { zone: this.field.zone, name: this.field.name, nation: this.field.nation } : null,
        nation: p.element, role: p.role, price: this.field ? priceFor(this.field, p.element, this.db) : null,
        atSurveyor: this.field ? nearSpot(this.field.surveyor, p.x, p.z) : false,
        free: this.field ? this.field.plots.length - plotsIn(this.field, this.db).length : null,
        yours: plotsOf(p.accountId, this.db).map((plot) => this.plotDetail(plot, p.accountId)),
        here: here ? (herePlot ? this.plotDetail(herePlot, p.accountId) : { id: here, held: false }) : null,
        guild: guild ? this.guildView(guild.id, p.accountId) : null,
        rules: { landTax: LAND.landTax, forfeitDays: LAND.forfeitDays, stallTax: LAND.stallTax, dojoMax: DOJO.maxFee, stallLots: STALL.maxListings,
          structures: Object.values(STRUCTURES).map((s) => ({ kind: s.kind, name: s.name, w: s.w, d: s.d, cost: s.cost, upkeep: s.upkeep, most: s.most, blurb: s.blurb })) },
      },
    }];
  }

  private guildView(guildId: string, accountId: string): Record<string, unknown> | null {
    const g = getGuild(guildId, this.db);
    if (!g) return null;
    return {
      id: g.id, name: g.name, purse: g.purse, founder: g.founder === accountId, size: g.members.length, most: GUILD.maxMembers,
      members: g.members.map((m) => ({ mark: markOf(m), founder: m === g.founder, you: m === accountId, account: g.founder === accountId ? m : undefined })),
    };
  }

  join(id: string): EconEvent[] {
    return this.plots(id);
  }

  leave(id: string): void {
    this.invites.delete(id);
  }

  /** Runs one action; any refusal goes back as the reason. A change on the field is told to everyone in it. */
  private act(id: string, action: string, fn: (p: ServerPlayer) => Record<string, unknown> | void, field = true, plots = false): EconEvent[] {
    const p = this.who(id);
    if (!p) return [this.reply(id, false, action, { error: 'Sign in to hold land' })];
    if (field && !this.field) return [this.reply(id, false, action, { error: 'Land is bought and built in the fields outside town' })];
    try {
      const data = fn(p) ?? {};
      return [this.reply(id, true, action, data), ...this.purse(id), ...this.view(id), ...(plots ? this.plots() : [])];
    } catch (err) {
      return [this.reply(id, false, action, { error: err instanceof Error ? err.message : 'Refused' })];
    }
  }

  /** Coin that reaches another player's purse can't come out of the starting purse in its first hour. */
  private mayHandOver(p: ServerPlayer, amount: number): void {
    if (amount > 0 && amount > tradeableChroma(p.accountId, this.clock(), this.db)) {
      throw new Error('Your starting purse can only be spent at the town\'s own merchants for now');
    }
  }

  /** A purse only this player draws from: their own plot outside any guild. */
  private ownPurse(p: ServerPlayer, plotId: string): boolean {
    const plot = getPlot(plotId, this.db);
    return !!plot && plot.owner === p.accountId && !plot.guild;
  }

  private mustStandOn(p: ServerPlayer, plotId: string, what: string): void {
    if (this.standingOn(p) !== plotId) throw new Error(`Stand on the plot to ${what}`);
  }

  buy(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'buy', (p) => {
      if (!nearSpot(this.field!.surveyor, p.x, p.z)) throw new Error("Buy land at the surveyor's table by the gate");
      const plot = buyPlot({ accountId: p.accountId, nation: p.element, plotId: text(m.plot), forGuild: m.guild === true, now: this.clock() }, this.db);
      return { plot: plot.id, price: plot.price };
    }, true, true);
  }

  deposit(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'deposit', (p) => {
      if (!this.ownPurse(p, text(m.plot))) this.mayHandOver(p, Math.floor(num(m.amount)));
      return { purse: depositToPlot({ accountId: p.accountId, plotId: text(m.plot), amount: num(m.amount), now: this.clock() }, this.db) };
    }, false);
  }

  withdraw(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'withdraw', (p) => ({ purse: withdrawFromPlot({ accountId: p.accountId, plotId: text(m.plot), amount: num(m.amount), now: this.clock() }, this.db) }), false);
  }

  build(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'build', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'build on it');
      if (!isStructureKind(m.kind)) throw new Error('Build what?');
      const s = buildStructure({ accountId: p.accountId, plotId: plot, kind: m.kind, i: num(m.i), j: num(m.j), turned: m.turned === true, now: this.clock() }, this.db);
      return { structure: s.id, kind: s.kind };
    }, true, true);
  }

  demolish(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'demolish', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'pull it down');
      demolishStructure({ accountId: p.accountId, plotId: plot, structureId: text(m.structure), now: this.clock() }, this.db);
    }, true, true);
  }

  repair(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'repair', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'mend it');
      return repairStructure({ accountId: p.accountId, plotId: plot, structureId: text(m.structure), now: this.clock() }, this.db);
    }, true, true);
  }

  collect(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'collect', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'take from the mine');
      return collectMine({ accountId: p.accountId, plotId: plot, now: this.clock() }, this.db);
    }, true, true);
  }

  fee(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'fee', (p) => ({ fee: setDojoFee({ accountId: p.accountId, plotId: text(m.plot), fee: num(m.fee) }, this.db) }), false);
  }

  train(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'train', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'train at its dojo');
      if (p.inFight) throw new Error('Finish your fight first');
      const held = getPlot(plot, this.db);
      if (held && !works(held, p.accountId, this.db)) this.mayHandOver(p, held.dojoFee);
      return trainAtDojo({ accountId: p.accountId, role: p.role, plotId: plot, now: this.clock() }, this.db);
    });
  }

  list(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'list', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'stock its stall');
      const l = listAtStall({ accountId: p.accountId, plotId: plot, item: text(m.item, 80), quantity: num(m.quantity), price: num(m.price), now: this.clock() }, this.db);
      return { listing: l.id };
    }, true, true);
  }

  unlist(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.act(id, 'unlist', (p) => {
      const plot = text(m.plot);
      this.mustStandOn(p, plot, 'clear its stall');
      unlist({ accountId: p.accountId, plotId: plot, listingId: text(m.listing), now: this.clock() }, this.db);
    }, true, true);
  }

  shop(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const plotId = text(m.plot);
    const out: EconEvent[] = this.act(id, 'shop', (p) => {
      this.mustStandOn(p, plotId, 'buy from its stall');
      const lot = listingsOf(plotId, this.db).find((l) => l.id === text(m.listing));
      if (lot && !this.ownPurse(p, plotId)) this.mayHandOver(p, lot.price * Math.floor(num(m.quantity)));
      return buyFromStall({ accountId: p.accountId, plotId, listingId: text(m.listing), quantity: num(m.quantity), now: this.clock() }, this.db);
    }, true, true);
    // The stall's keepers see the sale come in.
    const plot = getPlot(plotId, this.db);
    if (plot && out[0]?.body?.ok) {
      for (const o of this.world.players.values()) {
        if (o.id !== id && !isGuest(o.accountId) && works(plot, o.accountId, this.db)) out.push({ to: o.id, type: 'land_sale', body: { plot: plotId, ...out[0].body } }, ...this.view(o.id));
      }
    }
    return out;
  }

  /** A plot's forge, for the forge room: a Hush who works the plot and stands at a forge that still stands. */
  forgeFor(p: ServerPlayer): ForgePlace | null {
    if (!this.field) return null;
    const here = this.standingOn(p);
    const plot = here ? getPlot(here, this.db) : null;
    const forge = plot?.structures.find((s) => s.kind === 'forge' && s.condition > 0);
    if (!plot || !forge || !works(plot, p.accountId, this.db)) return null;
    const at = structurePlace(plotSite(plot.id)!, forge);
    return { id: `${plot.id}_forge`, name: 'Your forge', town: this.world.zone, x: at.x, y: 0, z: at.z, reach: 6 };
  }

  // --- Guilds, in any room ---------------------------------------------------------------------------------------

  guild(id: string): EconEvent[] {
    const p = this.who(id);
    if (!p) return [{ to: id, type: 'guild', body: { guest: true } }];
    const g = guildOf(p.accountId, this.db);
    const invite = this.invites.get(id);
    const invited = invite && this.clock() - invite.at <= INVITE_MS ? { guild: invite.guild, name: this.guildName(invite.guild), from: invite.from } : null;
    const here = [...this.world.players.values()].filter((o) => o.id !== id && !isGuest(o.accountId)).map((o) => ({ id: o.id, mark: markOf(o.accountId) }));
    return [{ to: id, type: 'guild', body: { guild: g ? this.guildView(g.id, p.accountId) : null, invited, here, fee: GUILD.foundingFee } }];
  }

  private guildAct(id: string, action: string, fn: (p: ServerPlayer) => EconEvent[] | void): EconEvent[] {
    const p = this.who(id);
    if (!p) return [{ to: id, type: 'guild_reply', body: { ok: false, action, error: 'Sign in to join a guild' } }];
    try {
      const extra = fn(p) ?? [];
      return [{ to: id, type: 'guild_reply', body: { ok: true, action } }, ...this.purse(id), ...this.guild(id), ...extra, ...this.plots()];
    } catch (err) {
      return [{ to: id, type: 'guild_reply', body: { ok: false, action, error: err instanceof Error ? err.message : 'Refused' } }];
    }
  }

  found(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.guildAct(id, 'found', (p) => { foundGuild({ accountId: p.accountId, name: m.name, now: this.clock() }, this.db); });
  }

  invite(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.guildAct(id, 'invite', (p) => {
      const g = guildOf(p.accountId, this.db);
      if (!g) throw new Error('Found a guild first');
      if (g.founder !== p.accountId) throw new Error('Only the founder invites');
      const target = this.world.players.get(text(m.player));
      if (!target || target.id === id || isGuest(target.accountId)) throw new Error('They are not here');
      if (guildOf(target.accountId, this.db)) throw new Error('They already belong to a guild');
      if (g.members.length >= GUILD.maxMembers) throw new Error(`A guild holds at most ${GUILD.maxMembers}`);
      this.invites.set(target.id, { guild: g.id, from: markOf(p.accountId), at: this.clock() });
      return [{ to: target.id, type: 'guild_invited', body: { guild: g.id, name: g.name, from: markOf(p.accountId) } }];
    });
  }

  accept(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.guildAct(id, 'accept', (p) => {
      const invite = this.invites.get(id);
      this.invites.delete(id);
      if (!invite || invite.guild !== text(m.guild) || this.clock() - invite.at > INVITE_MS) throw new Error('That invitation has lapsed');
      const g = joinGuild({ accountId: p.accountId, guildId: invite.guild, now: this.clock() }, this.db);
      const founder = [...this.world.players.values()].find((o) => o.accountId === g.founder);
      return founder ? [{ to: founder.id, type: 'guild_joined', body: { mark: markOf(p.accountId) } }, ...this.guild(founder.id)] : [];
    });
  }

  quit(id: string): EconEvent[] {
    return this.guildAct(id, 'leave', (p) => { leaveGuild({ accountId: p.accountId, now: this.clock() }, this.db); });
  }

  dismiss(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.guildAct(id, 'dismiss', (p) => { dismissMember({ founder: p.accountId, member: text(m.account, 120), now: this.clock() }, this.db); });
  }

  give(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.guildAct(id, 'deposit', (p) => { this.mayHandOver(p, Math.floor(num(m.amount))); depositToGuild({ accountId: p.accountId, amount: num(m.amount), now: this.clock() }, this.db); });
  }

  draw(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    return this.guildAct(id, 'withdraw', (p) => { withdrawFromGuild({ accountId: p.accountId, amount: num(m.amount), now: this.clock() }, this.db); });
  }
}

