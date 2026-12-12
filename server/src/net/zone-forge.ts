import type { DatabaseSync } from 'node:sqlite';
import {
  BEAT_LEAD, beatPlan, FORGE_RECIPES, forgeAt, gradeStrikes, MAX_LATENCY, MISS_SECONDS, pieceIdOf, pieceName,
  pieceStats, repairCost, type ForgedPiece, type ForgePlace,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import {
  beginCraft, deathWear, finishCraft, getCraftSkill, getHeldRelic, getSatchel, holdRelic, mergePieces, ownedPiece,
  piecesOf, relicMight, repairPiece, wearPiece, wornLook,
} from '../economy/index.js';
import { townPosition } from '../story/missionEncounter.js';
import { isGuest, tradeableChroma } from './money.js';
import type { EconEvent } from './zone-economy.js';
import type { ServerPlayer, ZoneWorld } from './world.js';

/** One piece on the anvil: the beats sent, the strikes the server timed, and what was already paid. */
interface Bench { recipe: string; trial: boolean; ref: string; beats: number[]; startedAt: number; strikes: number[] }

/** A Hush asked to mend another player's piece, waiting for the Hush's word. */
interface MendAsk { from: string; item: string; at: number; fee: number }

/** A mend request lapses after this long. */
const ASK_MS = 60_000;
/** Strikes counted beyond the beats before the rest are ignored. */
const SPARE_STRIKES = 6;

const asRecord = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? raw as Record<string, unknown> : {});
const itemArg = (v: unknown): string => (typeof v === 'string' ? v.slice(0, 80) : '');

/**
 * The forges in a zone: who stands at one, what is on each anvil and every strike's time. A message only names
 * the player's choice; the room's record says who they are, where they stand and when each strike arrived.
 */
export class ZoneForge {
  private readonly benches = new Map<string, Bench>();
  /** Mend requests by the Hush they are put to. */
  private readonly asks = new Map<string, MendAsk[]>();

  constructor(
    private readonly world: ZoneWorld,
    private readonly purse: (id: string) => EconEvent[],
    private readonly db: DatabaseSync = getDatabase(),
    private readonly clock: () => number = Date.now,
    private readonly rng: () => number = Math.random,
  ) {}

  /** A forge the room knows of besides the towns' own: a plot's forge in a field. */
  extraPlace: ((p: ServerPlayer) => ForgePlace | null) | null = null;

  /** The forge the player stands at, or null. */
  private placeOf(p: ServerPlayer): ForgePlace | null {
    const town = townPosition(this.world.zone, p);
    return forgeAt(town.zone, town.x, town.z, town.y) ?? this.extraPlace?.(p) ?? null;
  }

  private reply(id: string, ok: boolean, data: Record<string, unknown> = {}): EconEvent {
    return { to: id, type: 'forge_reply', body: { ok, ...data } };
  }

  /** What the forge window draws: the smith's standing, what they can make, what they carry and its wear. */
  view(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    const place = this.placeOf(p);
    if (isGuest(p.accountId)) return [{ to: id, type: 'forge', body: { place: place?.name ?? null, guest: true } }];
    const skill = getCraftSkill(p.accountId, this.db);
    const satchel = getSatchel(p.accountId, this.db);
    const recipes = Object.values(FORGE_RECIPES).map((r) => ({
      id: r.id, name: r.name, kind: r.kind, tier: r.tier, cost: r.cost, blurb: r.blurb, might: r.might ?? 0, armour: r.armour ?? 0,
      open: r.tier <= skill.tier, afford: Object.entries(r.cost).every(([k, n]) => (satchel[k] ?? 0) >= n),
    }));
    const pieces = piecesOf(p.accountId, this.db).map((piece) => ({
      ...piece, mend: { self: repairCost(piece, 'self'), hush: repairCost(piece, 'hush'), smithy: repairCost(piece, 'smithy') },
    }));
    // Hush at this forge who could be asked to mend.
    const smiths = place ? [...this.world.players.values()].filter((o) => o.id !== id && o.role === 'Hush' && !isGuest(o.accountId) && this.placeOf(o)?.id === place.id).map((o) => o.id) : [];
    const asks = (this.asks.get(id) ?? []).filter((a) => this.clock() - a.at <= ASK_MS).map((a) => this.askView(a)).filter(Boolean);
    return [{
      to: id, type: 'forge',
      body: {
        place: place?.name ?? null, role: p.role, skill, recipes, pieces, relic: getHeldRelic(p.accountId, this.db), worn: p.worn,
        busy: this.benches.has(id), asks, smiths,
      },
    }];
  }

  /** "Make this": takes the cost, puts the piece on the anvil and sends the beats to strike. */
  begin(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    if (!p) return [];
    const fail = (error: string) => [this.reply(id, false, { action: 'begin', error })];
    if (isGuest(p.accountId)) return fail('Sign in to work the forge');
    if (!p.alive) return fail('You have fallen');
    if (!this.placeOf(p)) return fail('Stand at the forge');
    if (this.benches.has(id)) return fail('Finish the piece on the anvil first');
    const recipe = typeof m.recipe === 'string' ? m.recipe.slice(0, 64) : '';
    const trial = m.trial === true;
    try {
      const skill = getCraftSkill(p.accountId, this.db);
      const { ref, fee } = beginCraft({ accountId: p.accountId, role: p.role, recipeId: recipe, trial, now: this.clock() }, this.db);
      const beats = beatPlan(skill.tier, this.rng, trial);
      this.benches.set(id, { recipe, trial, ref, beats, startedAt: this.clock(), strikes: [] });
      return [{ to: id, type: 'forge_beats', body: { recipe, trial, beats, lead: BEAT_LEAD, fee } }, ...this.purse(id)];
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The forge refused');
    }
  }

  /** A hammer strike: timed by the server the moment it arrives. */
  strike(id: string): EconEvent[] {
    const bench = this.benches.get(id);
    if (!bench || bench.strikes.length >= bench.beats.length + SPARE_STRIKES) return [];
    bench.strikes.push((this.clock() - bench.startedAt) / 1000);
    return [];
  }

  /** Seconds after the schedule went out by which every strike must have arrived. */
  private static closesAt(bench: Bench): number {
    return (bench.beats[bench.beats.length - 1] ?? 0) + MAX_LATENCY + MISS_SECONDS;
  }

  /** Grades the anvil and makes the piece. */
  private finish(id: string, bench: Bench): EconEvent[] {
    this.benches.delete(id);
    const p = this.world.players.get(id);
    const accountId = p?.accountId;
    if (!accountId) return [];
    const graded = gradeStrikes(bench.beats, bench.strikes);
    try {
      const made = finishCraft({ accountId, recipeId: bench.recipe, quality: graded.quality, ref: bench.ref, trial: bench.trial, now: this.clock() }, this.db);
      return [
        { to: id, type: 'forge_result', body: { ok: true, item: made.item, name: made.name, quality: graded.quality, errorMs: graded.errorMs, xp: made.xp, skill: made.skill, passed: made.passed } },
        ...this.purse(id),
        ...this.view(id),
      ];
    } catch (err) {
      return [{ to: id, type: 'forge_result', body: { ok: false, error: err instanceof Error ? err.message : 'The piece cracked' } }];
    }
  }

  /** Finishes every anvil whose last beat has passed, with the strikes that arrived. */
  step(): EconEvent[] {
    const events: EconEvent[] = [];
    for (const [id, bench] of [...this.benches]) {
      if ((this.clock() - bench.startedAt) / 1000 >= ZoneForge.closesAt(bench)) events.push(...this.finish(id, bench));
    }
    return events;
  }

  /** A smith who walks away leaves the piece as struck so far: the cost was paid, the piece is still theirs. */
  leave(id: string): EconEvent[] {
    const bench = this.benches.get(id);
    const out = bench ? this.finish(id, bench) : [];
    this.asks.delete(id);
    for (const [hush, list] of this.asks) this.asks.set(hush, list.filter((a) => a.from !== id));
    return out;
  }

  /** Re-reads what is worn and held from the books and tells the player if it changed. */
  private refit(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    const before = { worn: p.worn, armour: p.armour, outfit: p.outfit, relic: p.relic, might: p.might };
    p.dress(wornLook(p.accountId, this.db));
    p.hold(relicMight(p.accountId, this.db));
    const out: EconEvent[] = [];
    if (before.worn !== p.worn || before.armour !== p.armour || before.outfit !== p.outfit) {
      out.push({ to: id, type: 'outfit', body: { item: p.worn, outfit: p.outfit, armour: p.armour } });
    }
    if (before.relic !== p.relic || before.might !== p.might) out.push({ to: id, type: 'relic', body: { item: p.relic, might: p.might } });
    return out;
  }

  /** A Shaper folds one carried piece into another, at the forge. */
  merge(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    if (!p) return [];
    const fail = (error: string) => [this.reply(id, false, { action: 'merge', error })];
    if (isGuest(p.accountId)) return fail('Sign in to work the forge');
    if (!this.placeOf(p)) return fail('Stand at the forge');
    try {
      const merged = mergePieces({ accountId: p.accountId, role: p.role, a: itemArg(m.a), b: itemArg(m.b), now: this.clock() }, this.db);
      return [this.reply(id, true, { action: 'merge', item: merged.item, name: merged.name }), ...this.refit(id), ...this.purse(id), ...this.view(id)];
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The merge failed');
    }
  }

  private askView(a: MendAsk): Record<string, unknown> | null {
    const owner = this.world.players.get(a.from);
    const piece = owner ? ownedPiece(owner.accountId, a.item, this.db) : null;
    if (!owner || !piece) return null;
    return { from: a.from, item: a.item, name: pieceName(piece), fee: repairCost(piece, 'hush'), wear: piece.maxDurability - piece.durability };
  }

  /**
   * Mending. At the forge a Hush mends a piece they carry for the price of coal, anyone pays the smithy, or the
   * owner asks a Hush standing at the forge to mend it for the Hush's fee.
   */
  repair(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    if (!p) return [];
    const fail = (error: string) => [this.reply(id, false, { action: 'repair', error })];
    if (isGuest(p.accountId)) return fail('Sign in to work the forge');
    if (!this.placeOf(p)) return fail('Stand at the forge');
    const item = itemArg(m.item);
    const piece = ownedPiece(p.accountId, item, this.db);
    if (!piece) return fail('You do not carry that piece');
    const mender = m.mender === 'self' || m.mender === 'hush' ? m.mender : 'smithy';
    if (mender === 'hush') {
      const hushId = typeof m.hush === 'string' ? m.hush : '';
      const hush = this.world.players.get(hushId);
      if (!hush || hushId === id || hush.role !== 'Hush' || !this.placeOf(hush) || isGuest(hush.accountId)) return fail('That Hush is not at the forge');
      const list = (this.asks.get(hushId) ?? []).filter((a) => a.from !== id && this.clock() - a.at <= ASK_MS);
      const ask = { from: id, item, at: this.clock(), fee: repairCost(piece, 'hush') };
      list.push(ask);
      this.asks.set(hushId, list);
      return [this.reply(id, true, { action: 'repair', asked: hushId }), { to: hushId, type: 'forge_ask', body: this.askView(ask) ?? {} }];
    }
    try {
      const done = repairPiece({ ownerId: p.accountId, itemId: item, mender, role: p.role, now: this.clock() }, this.db);
      return [this.reply(id, true, { action: 'repair', item, cost: done.cost }), ...this.refit(id), ...this.purse(id), ...this.view(id)];
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'The mend failed');
    }
  }

  /** The Hush takes up a mend they were asked for: the owner pays them, the Lord takes his share. */
  mend(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const hush = this.world.players.get(id);
    if (!hush) return [];
    const fail = (error: string) => [this.reply(id, false, { action: 'mend', error })];
    const from = typeof m.from === 'string' ? m.from : '';
    const list = this.asks.get(id) ?? [];
    const ask = list.find((a) => a.from === from && this.clock() - a.at <= ASK_MS);
    this.asks.set(id, list.filter((a) => a !== ask));
    if (!ask) return fail('No one asked for that mend');
    const owner = this.world.players.get(from);
    if (!owner) return fail('They have gone');
    if (!this.placeOf(hush) || !this.placeOf(owner)) return fail('You must both stand at the forge');
    if (isGuest(hush.accountId)) return fail('Sign in to take mending work');
    // The owner agreed to the fee they were shown; a piece that wore further since needs asking again.
    const piece = ownedPiece(owner.accountId, ask.item, this.db);
    if (piece && repairCost(piece, 'hush') > ask.fee) return fail('The piece has worn since they asked; they must ask again');
    if (ask.fee > tradeableChroma(owner.accountId, this.clock(), this.db)) return fail('Their starting purse can only be spent at the smithy for now');
    try {
      const done = repairPiece({ ownerId: owner.accountId, itemId: ask.item, mender: 'hush', hushId: hush.accountId, role: owner.role, now: this.clock() }, this.db);
      return [
        this.reply(id, true, { action: 'mend', earned: done.cost - done.tax, tax: done.tax }),
        { to: from, type: 'forge_reply', body: { ok: true, action: 'repair', item: ask.item, cost: done.cost, by: id } },
        ...this.refit(from), ...this.purse(id), ...this.purse(from), ...this.view(from), ...this.view(id),
      ];
    } catch (err) {
      return [...fail(err instanceof Error ? err.message : 'The mend failed'), { to: from, type: 'forge_reply', body: { ok: false, action: 'repair', error: err instanceof Error ? err.message : 'The mend failed' } }];
    }
  }

  /** Takes up a carried relic, or puts it away. Anywhere. */
  hold(id: string, raw: unknown): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    const m = asRecord(raw);
    const item = m.item === null ? null : itemArg(m.item);
    try {
      if (isGuest(p.accountId)) throw new Error('Sign in to hold a relic');
      holdRelic({ accountId: p.accountId, itemId: item, now: this.clock() }, this.db);
    } catch (err) {
      return [this.reply(id, false, { action: 'hold', error: err instanceof Error ? err.message : 'Refused' })];
    }
    return [this.reply(id, true, { action: 'hold', item }), ...this.refit(id)];
  }

  /** A point of wear on the gear worn or the relic held, as the fight counted it. */
  wear(id: string, part: 'gear' | 'relic'): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p || isGuest(p.accountId)) return [];
    const item = part === 'gear' ? p.worn : p.relic;
    const pieceId = item ? pieceIdOf(item) : null;
    if (!pieceId) return [];
    // Only a piece still carried wears; one traded away is refitted off.
    if (!ownedPiece(p.accountId, item!, this.db)) return this.refit(id);
    const piece = wearPiece(pieceId, 1, this.db);
    return piece ? this.worn(id, [piece]) : [];
  }

  /** A fall wears both pieces. */
  fell(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p || isGuest(p.accountId)) return [];
    return this.worn(id, deathWear(p.accountId, p.worn, this.db));
  }

  /** Tells the owner of each worn piece where it stands, and refits when one has broken. */
  private worn(id: string, pieces: ForgedPiece[]): EconEvent[] {
    if (pieces.length === 0) return [];
    const out: EconEvent[] = pieces.map((piece) => ({
      to: id, type: 'forge_wear',
      body: { item: `forged_${piece.id}`, name: pieceName(piece), durability: piece.durability, max: piece.maxDurability, broken: pieceStats(piece).broken },
    }));
    if (pieces.some((piece) => piece.durability <= 0)) out.push(...this.refit(id));
    return out;
  }
}
