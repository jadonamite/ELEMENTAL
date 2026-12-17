import { MissionEncounter, townPosition } from '../story/missionEncounter.js';
import { MasterTrials } from '../story/masterTrial.js';
import { advanceMission, coachBoarding, coachRoutes, currentZone, edictRuling, homeTownOf, isHomeZone, roadBand, TREASURY_ACCOUNT_ID, type CoachTown, type RoadBand } from '@elements/shared';
import { leftByCoach, payFare } from '../economy/coachService.js';
import { adjustChainCredit, chainCredit, recordTransaction } from '../economy/ledgerService.js';
import { hasActiveBounty } from '../economy/crimeService.js';
import { nationalRegion } from './coordinates.js';
import { gateSide } from './gate-watch.js';
import { toSindrLocal } from './outlaws.js';
import { declarationOf, passGate as passGateLedger, roadBandOf, scanRoad, watchInspects } from '../economy/gateService.js';
import { zama } from '../zama/index.js';
import { makeOffer } from '../economy/haggleService.js';
import { getMission, missionChoice, saveMission } from '../story/missionService.js';
import { isChainAccount } from '../zama/store.js';
import { chargeTown, FeeShort, requireCoin } from '../economy/feeCredit.js';
import type { MissionEvent } from '@elements/shared';
import type { DatabaseSync } from 'node:sqlite';
import { atPlace, isValidQuantity, type LootPile, onGround, placesFor, TRADE_REACH } from '@elements/shared';
import { getActiveShopOwnership, getDatabase, getRising } from '../db.js';
import {
  addItems,
  buyFromMerchant,
  claimLootPile,
  depositToCountingHouse,
  executePlayerTrade,
  getAccountBalance,
  getAccountNotes,
  getMerchant,
  getSatchel,
  getWornArmour,
  listLootPiles,
  quoteMerchantTrade,
  removeItems,
  sellToMerchant,
  withSavepoint,
  withdrawFromCountingHouse,
} from '../economy/index.js';
import { onKill, type KillReport } from './kill-hook.js';
import { relicMight } from '../economy/forgeService.js';
import { reportCrimeNear } from '../economy/agents/events/worldEvents.js';
import { dropForDeath, dropForKill, flagFromRoom, isGuest, isOutsider, killerFor, lockedPurse, releaseForKill, tradeableChroma } from './money.js';
import type { ServerPlayer, ZoneWorld } from './world.js';
import { buyRumour } from '../story/rumourService.js';
import { buyMap, confirmHandedMap, dig as digForCache, digOnChain, handMap, mapFromChest, mapsOf, takePinnedMap } from '../story/treasureService.js';
import { armour } from './balance.js';
import { chainLootTables, digLine, rollLootTable, TREASURE } from '@elements/shared';
import { createLootPile } from '../economy/lootService.js';

let cache: ReturnType<typeof chainLootTables>[number] | null = null;
/** The buried cache's odds, the same table the chain rolls from. */
const cacheTable = () => (cache ??= chainLootTables(armour).find((t) => t.key === TREASURE.lootTable)!);
import { networkPosition, persistentPosition } from './coordinates.js';

/** A message for one player (`to`) or for everyone in the room. */
export type EconEvent =
  | { to: string; type: string; body: Record<string, unknown> }
  | { to?: undefined; type: string; body: Record<string, unknown> };

/** The parts of a pile a browser draws. */
export const pileView = (p: LootPile): Record<string, unknown> => ({
  id: p.id,
  x: p.x,
  z: p.z,
  contents: p.contents,
  ownerId: p.ownerId,
  ownerUntil: p.ownerUntil,
  expiresAt: p.expiresAt,
  nation: p.nation,
  source: p.source,
  chest: p.chest ?? null,
});

interface Offer {
  with: string;
  chroma: number;
  items: Record<string, number>;
  accepted: boolean;
}

/** Largest stack a single message may move. */
const MAX_QUANTITY = 1000;

const asRecord = (raw: unknown): Record<string, unknown> => (raw && typeof raw === 'object' ? raw as Record<string, unknown> : {});
const reqId = (m: Record<string, unknown>): number | null => (typeof m.req === 'number' && Number.isFinite(m.req) ? m.req : null);

/**
 * The room's door for everything that moves CHROMA or items. The account and position are
 * the room's own record for the connection; a message only says what the player chooses.
 */
export class ZoneEconomy {
  /** Unclaimed piles in this zone the room has told its players about. */
  readonly piles = new Map<string, LootPile>();
  private readonly offers = new Map<string, Offer>();
  private readonly stopKills: () => void;
  /** Events raised outside a message (a kill), waiting for the room to send them. */
  private pending: EconEvent[] = [];
  readonly missionEncounter: MissionEncounter;
  readonly masterTrials: MasterTrials;

  constructor(
    private readonly world: ZoneWorld,
    private readonly db: DatabaseSync = getDatabase(),
    private readonly clock: () => number = Date.now,
    private readonly rng: () => number = Math.random,
  ) {
    this.missionEncounter = new MissionEncounter(world, db);
    this.masterTrials = new MasterTrials(world, db);
    for (const p of listLootPiles({ zone: world.zone, now: clock() }, db)) this.piles.set(p.id, p);
    // Kills reach the economy only through the server's kill hook, and only this world's.
    this.stopKills = onKill((k) => { if (k.worldId === world.id) this.pending.push(...this.kill(k)); });
  }

  private pileView = (pile: LootPile): Record<string, unknown> => {
    const local = networkPosition(this.world.zone, { x: pile.x, y: 0, z: pile.z });
    return { ...pileView(pile), x: local.x, z: local.z };
  };

  dispose(): void {
    this.stopKills();
    this.missionEncounter.dispose();
    this.masterTrials.dispose();
  }

  /** Events raised since the last call, for the room to deliver. */
  drain(): EconEvent[] {
    const out = this.pending;
    this.pending = [];
    return out;
  }

  /** What a joining player is told: the piles lying in the zone and their own purse. */
  join(id: string): EconEvent[] {
    return [{ to: id, type: 'loot', body: { piles: [...this.piles.values()].map(this.pileView) } }, ...this.purse(id)];
  }

  leave(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (p) {
      this.missionEncounter.abandon(p.accountId);
      this.masterTrials.abandon(p.accountId);
    }
    return this.cancelTrade(id);
  }

  /** Drinks a potion from the satchel. `now` is the world's clock, which judges the blows. */
  drink(id: string, now: number): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'drink', body: { ok: false, error } }];
    if (isGuest(p.accountId)) return fail('You carry nothing to drink');
    if (!p.alive) return fail('The fallen drink nothing');
    if ((getSatchel(p.accountId, this.db).potion ?? 0) < 1) return fail('You carry no potion');
    if (p.hp >= p.maxHp) return fail('You are not hurt');
    if (now < p.drinkingUntil) return fail('You are still drinking');
    try {
      removeItems({ accountId: p.accountId, to: 'world', stacks: [{ itemId: 'potion', quantity: 1 }], reason: 'item_use', now: this.clock() }, this.db);
    } catch {
      return fail('You carry no potion');
    }
    const drunk = p.drink(now);
    if (!drunk) return fail('You are not hurt');
    return [{ to: id, type: 'drink', body: { ok: true, hp: p.hp, max: p.maxHp, healed: drunk.healed, seconds: drunk.seconds } }, ...this.purse(id)];
  }

  /** The player's coin and satchel as the server holds them. Guests carry nothing. */
  purse(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    if (isGuest(p.accountId)) return [{ to: id, type: 'purse', body: { guest: true, chroma: 0, items: {}, locked: 0 } }];
    const now = this.clock();
    return [{
      to: id,
      type: 'purse',
      // onChain: the coin is the wallet's, sealed on chain; `chroma` (the ledger's) is not the purse then.
      body: { chroma: getAccountBalance(p.accountId, this.db), items: getSatchel(p.accountId, this.db), locked: lockedPurse(p.accountId, now, this.db), onChain: isChainAccount(p.accountId, this.db) },
    }];
  }

  /** What a player carries, as robbers judge it. */
  carried(p: ServerPlayer): { chroma: number; weight: number } {
    if (typeof p.forcedCarry === 'number') {
      return { chroma: p.forcedCarry, weight: p.forcedCarry >= 300 ? 8 : 1 };
    }
    if (isGuest(p.accountId)) return { chroma: 0, weight: 0 };
    const weight = Object.values(getSatchel(p.accountId, this.db)).reduce((a, b) => a + b, 0);
    return { chroma: getAccountBalance(p.accountId, this.db), weight };
  }

  /** What the road and the robbers know of a player: a band, never the sum. */
  roadBand(p: ServerPlayer): RoadBand {
    if (typeof p.forcedCarry === 'number') return roadBand(p.forcedCarry);
    if (isGuest(p.accountId)) return 'empty';
    return roadBandOf(p.accountId, this.db, this.clock());
  }

  /**
   * The traveller leaves Sindr through `gate`. Off chain the ledger pays duty or a fine and the road
   * reads their purse; with a bound wallet the Gate and Roads contracts do it on encrypted values and
   * the opened verdict and band arrive later through `drain`.
   */
  passGate(id: string, gate: 'west_gate' | 'east_gate'): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p || isGuest(p.accountId) || typeof p.forcedCarry === 'number') return [];
    const z = zama();
    const desk = z?.gate;
    if (desk && z.wallets.of(p.accountId)) {
      const accountId = p.accountId;
      void (async () => {
        const inspect = watchInspects(await desk.hasDeclared(accountId), this.rng);
        this.pending.push({ to: id, type: 'gate', body: { gate, action: inspect ? 'inspect' : 'wave', onChain: true, pending: true } });
        const report = await desk.pass(accountId, gate, inspect, this.clock());
        this.pending.push({ to: id, type: 'gate', body: { ...report, onChain: true } });
      })().catch((e: unknown) => {
        this.pending.push({ to: id, type: 'gate', body: { gate, onChain: true, error: e instanceof Error ? e.message : 'The watch lost your papers' } });
      });
      return [];
    }
    const now = this.clock();
    const inspect = watchInspects(declarationOf(p.accountId, this.db) !== null, this.rng);
    const passage = passGateLedger(p.accountId, gate, inspect, this.db, now);
    const band = scanRoad(p.accountId, this.db, now);
    return [{ to: id, type: 'gate', body: { gate, ...passage, band } }, ...this.purse(id)];
  }

  /** The coach's town this zone holds: Chromara itself, or Sindr (the old room or the nation's region). */
  coachTown(): CoachTown | null {
    if (this.world.zone === 'chromara') return 'chromara';
    if (isHomeZone(this.world.zone)) return this.world.zone;
    if (this.world.zone === 'sindr' || nationalRegion(this.world.zone)) return 'sindr';
    return null;
  }

  /**
   * A player asks to ride the coach from where they stand. Leaving Sindr the coach goes out through the East
   * Gate, so the watch judges the rider there first; then the fare goes to the treasury. `ride` is set when the
   * coach leaves with them: the room then sends them on.
   */
  boardCoach(id: string, asked?: unknown): { events: EconEvent[]; ride?: { from: CoachTown; to: CoachTown; fare: number } } {
    const p = this.world.players.get(id);
    const town = this.coachTown();
    const wanted = typeof asked === 'string' ? currentZone(asked) : asked;
    const to = town && coachRoutes(town).includes(wanted as CoachTown) ? wanted as CoachTown : undefined;
    const refuse = (error: string): { events: EconEvent[] } => ({ events: [{ to: id, type: 'coach', body: { ok: false, error } }] });
    if (!p || !town) return refuse('There is no coach here');
    if (asked !== undefined && !to) return refuse('No coach runs there from here');
    const at = town === 'sindr' ? toSindrLocal(this.world.zone, p) : p;
    const guest = isGuest(p.accountId);
    const story = guest ? null : getMission(p.accountId, this.db);
    // A newcomer the home town's registrar signed in rides the post coach to Sindr for nothing the first time.
    const firstRide = !guest && isHomeZone(town) && homeTownOf(getRising(p.accountId, this.db)?.element)?.zone === town && !leftByCoach(p.accountId, town, this.db);
    const check = coachBoarding(town, at.x, at.z, {
      alive: p.alive, inFight: p.inFight, guest,
      bounty: !guest && hasActiveBounty(p.accountId, this.db),
      // A wallet player pays from the wallet when the coachman asks, so the purse here is no bar.
      coin: guest ? 0 : isChainAccount(p.accountId, this.db) ? Number.MAX_SAFE_INTEGER : getAccountBalance(p.accountId, this.db),
      newcomer: !story?.flags.mission_1_complete || firstRide,
    }, undefined, to);
    if (!check.ok) return refuse(check.error);
    // The coach carries registered travellers only; and while hunters watch the coach road for the invitation, it waits.
    // A home town's post coach is the exception: it carries its newcomers to Sindr, to sign in at the gate.
    const newcomerToSindr = isHomeZone(town) && check.to === 'sindr';
    if (!newcomerToSindr && (!story || !story.flags.mission_1_complete)) return refuse('The coachman carries only travellers signed in at the gate');
    if (town === 'sindr' && story && story.flags.chromara_lead && !story.flags.hunters_survived) {
      return refuse(this.missionEncounter.fighting(p.accountId) ? 'The coachman will not leave while the hunters are on the road' : 'Hunters are watching the coach road. Deal with them first.');
    }
    // Leaving Sindr the coach goes out by the East Gate, so the watch judges a rider still inside the walls.
    const events: EconEvent[] = town === 'sindr' && gateSide(at.x, at.z) === 'inside' ? this.passGate(id, 'east_gate') : [];
    try {
      if (!guest) payFare(p.accountId, town, check.to, check.fare, this.db, this.clock());
    } catch (err) {
      const refused = refuse(err instanceof Error ? err.message : 'The coachman turned you away').events;
      if (err instanceof FeeShort) refused[0]!.body = { ...refused[0]!.body, pay: err.owed };
      return { events: [...events, ...refused] };
    }
    // Mission 2: the first ride to the capital with the invitation.
    if (story && check.to === 'chromara' && story.flags.hunters_survived && !story.flags.reached_chromara) {
      saveMission(p.accountId, advanceMission(story, 'reach_chromara', false), this.db);
    }
    events.push({ to: id, type: 'coach', body: { ok: true, from: town, to: check.to, fare: check.fare, stop: check.stop.name } }, ...this.purse(id));
    return { events, ride: { from: town, to: check.to, fare: check.fare } };
  }

  /**
   * A line of chat under the Edict. A banished name is struck out for everyone; in Chromara the Sentries also levy
   * the fine for it, paid to the treasury, and a speaker who cannot pay it takes a red flag instead.
   */
  speak(id: string, raw: string): EconEvent[] {
    const p = this.world.players.get(id);
    const text = raw.trim().slice(0, 300);
    if (!p || !text) return [];
    const ruling = edictRuling(this.world.zone, text);
    if (!ruling.violation) return [{ type: 'chat', body: { sender: id, text } }];
    const events: EconEvent[] = [{ type: 'chat', body: { sender: id, text: ruling.text, violation: true } }];
    if (ruling.fine <= 0 || isGuest(p.accountId)) {
      events.push({ type: 'chat_announcement', body: { text: `A Sentry: a traveller spoke a banished name. The Edict of Unnaming strikes it from the record.`, speaker: id } });
      return events;
    }
    if (isChainAccount(p.accountId, this.db)) {
      // A wallet player's fine comes from what they have paid in; what that can't cover is owed, not flagged.
      const { owed } = chargeTown({ accountId: p.accountId, amount: ruling.fine, reason: 'edict_fine', owe: true, short: '', now: this.clock() }, this.db);
      events.push({ type: 'chat_announcement', body: { text: `A Sentry: a traveller has violated the Edict of Unnaming. A fine of ${ruling.fine} CHROMA is ${owed > 0 ? 'set against their name' : 'paid to the Treasury'}.`, fined: ruling.fine, speaker: id } });
      events.push({ to: id, type: 'edict', body: { fined: ruling.fine, owed } });
      return events;
    }
    if (getAccountBalance(p.accountId, this.db) >= ruling.fine) {
      recordTransaction({ from: p.accountId, to: TREASURY_ACCOUNT_ID, amount: ruling.fine, reason: 'edict_fine', metadata: { action: 'spoken_name', zone: this.world.zone }, timestamp: this.clock() }, this.db);
      events.push({ type: 'chat_announcement', body: { text: `A Sentry: a traveller has violated the Edict of Unnaming. A fine of ${ruling.fine} CHROMA is paid to the Treasury.`, fined: ruling.fine, speaker: id } });
      events.push({ to: id, type: 'edict', body: { fined: ruling.fine } }, ...this.purse(id));
    } else {
      flagFromRoom(p.accountId, 'Spoke a banished name in Chromara and could not pay the Edict fine', this.db);
      events.push({ type: 'chat_announcement', body: { text: `A Sentry: a traveller has violated the Edict of Unnaming and cannot pay. A red flag is set against their name.`, flagged: true, speaker: id } });
      events.push({ to: id, type: 'edict', body: { flagged: true } });
    }
    return events;
  }

  kill(k: KillReport): EconEvent[] {
    const events: EconEvent[] = [];
    // An outlaw carrying someone's drop lets it fall where he dies, for whoever killed him.
    if (!isGuest(k.killerAccountId)) {
      for (const pile of releaseForKill(k, this.clock(), this.db)) {
        this.piles.set(pile.id, pile);
        events.push({ type: 'loot_gone', body: { id: pile.id } }, { type: 'loot_new', body: { pile: this.pileView(pile) } });
      }
    }
    // A mission fight's last robber also carries the story clue; a spar and a master's trial drop nothing.
    const bare = this.missionEncounter.isSpar(k.enemyId) || this.masterTrials.isTrial(k.enemyId);
    const pile = withSavepoint(this.db, () => this.missionEncounter.killed(k, bare ? null : dropForKill(k, this.rng, this.db)));
    if (pile) {
      this.piles.set(pile.id, pile);
      events.push({ type: 'loot_new', body: { pile: this.pileView(pile) } });
    }
    // A master's challenger fallen to its fighter: the tier rises.
    try {
      const won = this.masterTrials.killed(k);
      if (won) events.push({ to: won.playerId, type: 'trial', body: { outcome: 'won', tier: won.tier } });
    } catch (err) {
      console.error('Trial could not be recorded:', err);
    }
    return events;
  }

  /** The fighter asks their master, at the post, for the trial they have paid for. */
  trial(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'trial', body: { outcome: 'refused', error } }];
    if (!p || isGuest(p.accountId) || p.transferUntil > 0) return fail('Sign in to train with a master');
    try {
      const { enemyId, next } = this.masterTrials.start(p);
      return [{ to: id, type: 'trial', body: { outcome: 'started', enemyId, next } }];
    } catch (err) { return fail(err instanceof Error ? err.message : 'The master cannot be reached right now'); }
  }

  /** The room saw this player fall: their carried goods drop where the room has them. */
  death(id: string, by?: { id: string; kind: string }): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    const practice = this.missionEncounter.isSparring(p.accountId);
    this.missionEncounter.abandon(p.accountId);
    if (this.masterTrials.fell(p.accountId)) this.pending.push({ to: id, type: 'trial', body: { outcome: 'lost' } });
    if (practice) return this.purse(id);
    const pile = dropForDeath(p.accountId, this.world.zone, p.x, p.z, killerFor(this.world.zone, by), this.db);
    if (!pile) return [];
    // The fallen player alone is told the drop is theirs, held or on the ground, as the death API answers offline.
    const own: EconEvent = { to: id, type: 'death_drop', body: { pile: this.pileView(pile) } };
    if (!onGround(pile)) return [own, ...this.purse(id)];
    this.piles.set(pile.id, pile);
    return [{ type: 'loot_new', body: { pile: this.pileView(pile) } }, own, ...this.purse(id)];
  }

  story(id: string, raw: unknown): EconEvent[] {
    const p = this.world.players.get(id);
    const m = asRecord(raw);
    const reply = (body: Record<string, unknown>): EconEvent[] => [{ to: id, type: 'mission_reply', body: { operationId: m.operationId, ...body } }];
    if (!p || isGuest(p.accountId) || !p.alive || p.transferUntil > 0) return reply({ error: 'Sign in and stand beside the person to continue' });
    try {
      const at = townPosition(this.world.zone, p);
      const encounter = m.event === 'start_ambush' ? 'ambush' : m.event === 'start_spar' ? 'spar' : m.event === 'start_hunt' ? 'hunt' : null;
      const result = encounter
        ? { ...this.missionEncounter.start(p.accountId, at, encounter), applied: true }
        : missionChoice(p.accountId, m.event as MissionEvent, m.operationId as string, at, this.db);
      p.tier = result.tier;
      p.arrivalRegistered = isHomeZone(this.world.zone) || result.state.flags.mission_1_complete;
      if (m.event === 'eat_meal' && result.applied) p.stamina.fill();
      return [...reply({ result }), ...this.purse(id)];
    } catch (err) { return reply({ error: err instanceof Error ? err.message : 'Mission unavailable', ...(err instanceof FeeShort ? { pay: err.owed } : {}) }); }
  }

  /** The maps a player carries, with their marks. */
  maps(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p || isGuest(p.accountId)) return [];
    return [{ to: id, type: 'maps', body: { maps: mapsOf(p.accountId, this.db) } }];
  }

  /** Takes the map pinned to the notice board, standing at it. */
  takeMap(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'map_reply', body: { ok: false, error } }];
    if (!p || isGuest(p.accountId)) return fail('Sign in to keep a map');
    const board = placesFor(this.world.zone).noticeBoard;
    if (!board || !atPlace(board, p.x, p.z)) return fail('Stand at the notice board');
    try {
      const map = takePinnedMap(p.accountId, this.db);
      return [{ to: id, type: 'map_reply', body: { ok: true, id: map.id, name: map.name } }, ...this.maps(id)];
    } catch (err) { return fail(err instanceof Error ? err.message : 'The board could not be read'); }
  }

  /** The two players a map passes between, standing together; a string says why not. */
  private mapPair(id: string, raw: unknown): { p: { accountId: string }; q: { accountId: string }; map: number; with: string } | string {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    if (!p || isGuest(p.accountId)) return 'Sign in to hand a map on';
    if (typeof m.map !== 'number' || !Number.isInteger(m.map) || typeof m.with !== 'string') return 'invalid_input';
    const q = this.world.players.get(m.with);
    if (!q || q === p) return 'They are not here';
    if (isGuest(q.accountId)) return 'They must sign in to keep a map';
    if (!p.alive || !q.alive) return 'Not now';
    if (Math.hypot(p.x - q.x, p.z - q.z) > TRADE_REACH) return 'Stand together to hand a map on';
    return { p, q, map: m.map, with: m.with };
  }

  /**
   * Hands a map to the player standing beside you. A ledger map changes hands now; a map under wax is
   * handed on by the giver's own wallet, then confirmed with `map_hand_sealed`.
   */
  handMap(id: string, raw: unknown): EconEvent[] {
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'map_handed', body: { ok: false, error } }];
    const pair = this.mapPair(id, raw);
    if (typeof pair === 'string') return fail(pair);
    try {
      const out = handMap(pair.p.accountId, pair.map, pair.q.accountId, this.db);
      if (out.sign) return [{ to: id, type: 'map_handed', body: { ok: true, map: pair.map, with: pair.with, name: out.name, sign: out.sign } }];
      return this.handed(id, pair.with, out.name);
    } catch (err) { return fail(err instanceof Error ? err.message : 'The map stayed with you'); }
  }

  /** The giver's wallet has handed a sealed map on: the room follows the contract. */
  handSealedMap(id: string, raw: unknown): EconEvent[] {
    const fail = (error: string): EconEvent => ({ to: id, type: 'map_handed', body: { ok: false, error } });
    const pair = this.mapPair(id, raw);
    if (typeof pair === 'string') return [fail(pair)];
    // Each confirmation reads the contract: one at a time per player, so a busy browser can't flood it.
    const now = this.clock();
    if (now - (this.handCheckedAt.get(pair.p.accountId) ?? -Infinity) < 2000) return [fail('Give the wax a moment to set')];
    this.handCheckedAt.set(pair.p.accountId, now);
    void confirmHandedMap(pair.p.accountId, pair.map, pair.q.accountId, this.db)
      .then((out) => { this.pending.push(...this.handed(id, pair.with, out.name)); })
      .catch((e: unknown) => { this.pending.push(fail(e instanceof Error ? e.message : 'The map stayed with you')); });
    return [];
  }

  private handCheckedAt = new Map<string, number>();

  private handed(id: string, to: string, name: string): EconEvent[] {
    return [
      { to: id, type: 'map_handed', body: { ok: true, name } }, ...this.maps(id),
      { to, type: 'map_given', body: { name, from: id } }, ...this.maps(to),
    ];
  }

  /** Buys a surveyor's map at the map seller's stall, standing at it. */
  buyMap(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'map_bought', body: { ok: false, error } }];
    if (!p || isGuest(p.accountId)) return fail('Sign in to keep a map');
    const stall = placesFor(this.world.zone).stalls.find((s) => s.id === TREASURE.mapSeller);
    if (!stall || !atPlace(stall, p.x, p.z)) return fail('Stand at Dari\'s stall');
    try {
      const map = buyMap(p.accountId, this.clock(), this.db);
      return [{ to: id, type: 'map_bought', body: { ok: true, id: map.id, name: map.name, price: TREASURE.mapPrice } }, ...this.maps(id), ...this.purse(id)];
    } catch (err) { return fail(err instanceof Error ? err.message : 'Dari could not draw you a map'); }
  }

  /** Reads a sealed rumour early, paying its price, standing at the notice board. */
  buyRumour(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'rumour_reply', body: { ok: false, error } }];
    if (!p || isGuest(p.accountId)) return fail('Sign in to buy a rumour');
    const board = placesFor(this.world.zone).noticeBoard;
    if (!board || !atPlace(board, p.x, p.z)) return fail('Stand at the notice board');
    if (typeof m.id !== 'number' || !Number.isInteger(m.id)) return fail('invalid_input');
    try {
      const rumour = buyRumour(p.accountId, m.id, this.clock(), this.db);
      return [{ to: id, type: 'rumour_reply', body: { ok: true, rumour } }, ...this.purse(id)];
    } catch (err) { return fail(err instanceof Error ? err.message : 'Rumour unavailable'); }
  }

  private dugAt = new Map<string, number>();

  /** Digs where the room has the player standing on the national map; a find drops the cache at their feet. */
  dig(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'dig_result', body: { ok: false, error } }];
    if (!p || isGuest(p.accountId)) return fail('Sign in to dig');
    if (!p.alive || p.inFight) return fail('Not now');
    const home = isHomeZone(this.world.zone);
    if (!p.region && !home) return fail('There is nothing to dig for here');
    const now = this.clock();
    if (now - (this.dugAt.get(p.accountId) ?? 0) < TREASURE.digCooldownMs) return fail('Catch your breath first');
    this.dugAt.set(p.accountId, now);
    // IGNIS digs are judged in nation-global metres; a home town's land in its own metres, by its zone.
    const at = home ? { x: p.x, z: p.z, zone: this.world.zone } : persistentPosition(this.world.zone, p);
    const out = digForCache(p.accountId, at, now, this.db);
    if (!out.found && out.sealed && out.square && out.here) {
      // The spot is sealed on Maps.sol: the contract judges the dig and its verdict comes later.
      const { square, sealed, here } = out;
      const accountId = p.accountId;
      void digOnChain(accountId, square, sealed, here, now, this.db).then((v) => {
        this.pending.push({ to: id, type: 'dig_result', body: { ok: true, found: v.found, onChain: true, line: v.found ? `${digLine(true, square)} Its chest is in your satchel, still sealed.` : digLine(false, square) } });
        if (v.found) this.pending.push(...this.maps(id));
      }).catch((e: unknown) => {
        this.pending.push({ to: id, type: 'dig_result', body: { ok: false, onChain: true, error: e instanceof Error ? e.message : 'The ground would not answer' } });
      });
      return [{ to: id, type: 'dig_result', body: { ok: true, pending: true, onChain: true, line: 'You dig. The earth is slow to answer.' } }];
    }
    if (!out.found) return [{ to: id, type: 'dig_result', body: { ok: true, found: false, line: digLine(false, out.square) } }];
    const table = cacheTable();
    const rolled = rollLootTable(table, this.rng);
    const shards: Record<string, number> = {};
    const gear: Record<string, number> = {};
    for (const [item, n] of Object.entries(rolled.items)) {
      if (item.startsWith('shard_')) shards[item.slice(6).toUpperCase()] = (shards[item.slice(6).toUpperCase()] ?? 0) + n;
      else gear[item] = (gear[item] ?? 0) + n;
    }
    const pile = createLootPile({
      x: out.at.x, z: out.at.z, zone: this.world.zone, source: 'villain', nation: 'IGNIS', ownerId: p.accountId, now,
      contents: { chroma: rolled.coin, shards: shards as LootPile['contents']['shards'], materials: {}, gear },
    }, this.db);
    this.piles.set(pile.id, pile);
    return [
      { to: id, type: 'dig_result', body: { ok: true, found: true, line: digLine(true, out.square), pile: pile.id } },
      { type: 'loot_new', body: { pile: this.pileView(pile) } },
      ...this.maps(id),
    ];
  }

  /** "Pick up pile N": checked against where the room has the player. */
  claim(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    const pileId = typeof m.pile === 'string' ? m.pile : '';
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'loot_result', body: { pile: pileId, ok: false, error } }];
    if (!p || !pileId) return fail('invalid_input');
    if (isGuest(p.accountId)) return fail('Sign in to keep what you find');
    if (!p.alive) return fail('You have fallen');
    if (!this.piles.has(pileId)) return fail('Loot pile not found');
    try {
      const pile = this.piles.get(pileId);
      const position = persistentPosition(this.world.zone, p);
      const { contents } = claimLootPile({ pileId, accountId: p.accountId, x: position.x, z: position.z, now: this.clock() }, this.db);
      this.piles.delete(pileId);
      // A fallen traveller's goods picked up by someone else: theft, as the keepers nearby see it.
      if (pile?.source === 'player_death' && pile.ownerId !== p.accountId) {
        reportCrimeNear({ zone: this.world.zone, x: pile.x, z: pile.z, kind: 'theft', now: this.clock() });
      }
      // A foe's chest now and then holds a treasure map.
      const map = pile && pile.source !== 'player_death' && !pile.chest ? mapFromChest(p.accountId, this.clock(), this.db, this.rng) : null;
      return [
        { to: id, type: 'loot_result', body: { pile: pileId, ok: true, contents } },
        { type: 'loot_gone', body: { id: pileId, by: id } },
        ...(map ? [{ to: id, type: 'map_found', body: { maps: mapsOf(p.accountId, this.db), id: map.mapId, name: map.square.name } }] : []),
        ...this.purse(id),
      ];
    } catch (err) {
      const error = err instanceof Error ? err.message : 'Claim failed';
      if (/already been claimed|expired|not found/.test(error)) {
        this.piles.delete(pileId);
        return [...fail(error), { type: 'loot_gone', body: { id: pileId } }];
      }
      return fail(error);
    }
  }

  /** Buy or sell at a stall the player is standing at. Outsider and price come from the server. */
  shop(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const req = reqId(m);
    const p = this.world.players.get(id);
    const reply = (ok: boolean, data: Record<string, unknown>): EconEvent[] =>
      [{ to: id, type: 'econ_reply', body: { req, ok, ...data } }, ...(ok ? this.purse(id) : [])];
    const action = m.action === 'sell' ? 'sell' : m.action === 'buy' ? 'buy' : null;
    const merchantId = typeof m.merchant === 'string' ? m.merchant : '';
    const item = typeof m.item === 'string' ? m.item.slice(0, 64) : '';
    const quantity = typeof m.qty === 'number' ? m.qty : 1;
    if (!p || !action || !merchantId || !item) return reply(false, { error: 'invalid_input' });
    if (isGuest(p.accountId)) return reply(false, { error: 'Sign in to trade' });
    if (!isValidQuantity(quantity) || quantity > MAX_QUANTITY) return reply(false, { error: 'Invalid quantity' });
    const stall = placesFor(this.world.zone).stalls.find((s) => s.id === merchantId);
    if (!stall) return reply(false, { error: 'No such stall here' });
    if (!atPlace(stall, p.x, p.z)) return reply(false, { error: 'Stand at the stall to trade' });
    const merchant = getMerchant(merchantId, this.db);
    if (!merchant) return reply(false, { error: 'Merchant not found' });
    const outsider = isOutsider(p.accountId, merchant.nation, this.db);
    try {
      if (action === 'buy') {
        // Buying from a shop another player owns pays that player: the starting purse can't go there.
        const owner = getActiveShopOwnership(merchantId, this.db);
        if (owner?.active && owner.ownerId !== p.accountId) {
          const quote = quoteMerchantTrade({ merchantId, itemType: item, action: 'buy', quantity, isOutsider: outsider, buyerAccountId: p.accountId }, this.db);
          if (quote.canExecute && quote.totalPrice > tradeableChroma(p.accountId, this.clock(), this.db)) {
            return reply(false, { error: 'Your starting purse can only be spent at the town\'s own merchants for now' });
          }
        }
        const result = buyFromMerchant({ merchantId, buyerAccountId: p.accountId, itemType: item, quantity, isOutsider: outsider }, this.db);
        return reply(true, { result });
      }
      const result = sellToMerchant({ merchantId, sellerAccountId: p.accountId, itemType: item, quantity, isOutsider: outsider }, this.db);
      const events = reply(true, { result });
      if (p.worn === item) {
        const stillWorn = getWornArmour(p.accountId, this.db);
        if (stillWorn !== p.worn) {
          p.setWorn(stillWorn);
          events.push({ to: id, type: 'outfit', body: { item: p.worn, outfit: p.outfit, armour: p.armour } });
        }
      }
      return events;
    } catch (err) {
      return reply(false, { error: err instanceof Error ? err.message : 'Trade failed' });
    }
  }

  /** An offer at a stall the player is standing at: their price, the keeper's answer in words. */
  haggle(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const req = reqId(m);
    const p = this.world.players.get(id);
    const reply = (ok: boolean, data: Record<string, unknown>, moved = false): EconEvent[] =>
      [{ to: id, type: 'econ_reply', body: { req, ok, ...data } }, ...(moved ? this.purse(id) : [])];
    const side = m.side === 'sell' ? 'sell' : m.side === 'buy' ? 'buy' : null;
    const merchantId = typeof m.merchant === 'string' ? m.merchant : '';
    const item = typeof m.item === 'string' ? m.item.slice(0, 64) : '';
    const quantity = typeof m.qty === 'number' ? m.qty : 1;
    const price = typeof m.price === 'number' ? m.price : NaN;
    if (!p || !side || !merchantId || !item || !(price >= 1)) return reply(false, { error: 'invalid_input' });
    if (isGuest(p.accountId)) return reply(false, { error: 'Sign in to trade' });
    if (!isValidQuantity(quantity) || quantity > MAX_QUANTITY) return reply(false, { error: 'Invalid quantity' });
    const stall = placesFor(this.world.zone).stalls.find((s) => s.id === merchantId);
    if (!stall) return reply(false, { error: 'No such stall here' });
    if (!atPlace(stall, p.x, p.z)) return reply(false, { error: 'Stand at the stall to trade' });
    const merchant = getMerchant(merchantId, this.db);
    if (!merchant) return reply(false, { error: 'Merchant not found' });
    try {
      const outsider = isOutsider(p.accountId, merchant.nation, this.db);
      const offer = makeOffer({ merchantId, accountId: p.accountId, itemType: item, side, count: quantity, price, now: this.clock(), ...(outsider ? { isOutsider: true } : {}) }, this.db);
      return reply(true, { ...offer }, offer.answer === 'deal');
    } catch (err) {
      return reply(false, { error: err instanceof Error ? err.message : 'Offer failed' });
    }
  }

  /** Deposit at, or draw from, a counting house the player is standing in. */
  bank(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const req = reqId(m);
    const p = this.world.players.get(id);
    const reply = (ok: boolean, data: Record<string, unknown>): EconEvent[] =>
      [{ to: id, type: 'econ_reply', body: { req, ok, ...data } }, ...(ok ? this.purse(id) : [])];
    const houseId = typeof m.house === 'string' ? m.house : '';
    if (!p || !houseId) return reply(false, { error: 'invalid_input' });
    if (isGuest(p.accountId)) return reply(false, { error: 'Sign in to bank' });
    const house = placesFor(this.world.zone).countingHouses.find((h) => h.id === houseId);
    if (!house) return reply(false, { error: 'No such counting house here' });
    if (!atPlace(house, p.x, p.z)) return reply(false, { error: 'Stand in the counting house' });
    try {
      if (m.action === 'deposit') {
        const amount = typeof m.amount === 'number' ? m.amount : NaN;
        if (!isValidQuantity(amount)) return reply(false, { error: 'Invalid amount' });
        const note = depositToCountingHouse({ accountId: p.accountId, amount, countingHouseId: house.id }, this.db);
        return reply(true, { note });
      }
      if (m.action === 'withdraw') {
        const noteId = typeof m.note === 'string' ? m.note : '';
        if (!noteId) return reply(false, { error: 'invalid_input' });
        const result = withdrawFromCountingHouse({ accountId: p.accountId, noteId, countingHouseId: house.id }, this.db);
        return reply(true, { ...result });
      }
      if (m.action === 'notes') {
        const notes = getAccountNotes(p.accountId, this.db);
        return reply(true, { notes });
      }
      return reply(false, { error: 'invalid_input' });
    } catch (err) {
      return reply(false, { error: err instanceof Error ? err.message : 'Counting house refused' });
    }
  }

  // --- Trade hand to hand: both put up their side, both accept, the room swaps them at once. ---

  private tradeView(id: string): EconEvent[] {
    const mine = this.offers.get(id);
    if (!mine) {
      for (const [otherId, offer] of this.offers.entries()) {
        if (offer.with === id) {
          return [{ to: id, type: 'trade', body: { open: false, incoming: otherId, theirs: { chroma: offer.chroma, items: offer.items, accepted: offer.accepted } } }];
        }
      }
      return [{ to: id, type: 'trade', body: { open: false } }];
    }
    const theirs = this.offers.get(mine.with);
    const side = (o: Offer | undefined) => (o && o.with === id ? { chroma: o.chroma, items: o.items, accepted: o.accepted } : null);
    return [{ to: id, type: 'trade', body: { open: true, with: mine.with, mine: { chroma: mine.chroma, items: mine.items, accepted: mine.accepted }, theirs: side(theirs) } }];
  }

  /** "I offer this to player X." Any change clears both acceptances. */
  offer(id: string, raw: unknown): EconEvent[] {
    const m = asRecord(raw);
    const p = this.world.players.get(id);
    const partnerId = typeof m.with === 'string' ? m.with : '';
    const partner = this.world.players.get(partnerId);
    const fail = (error: string): EconEvent[] => [{ to: id, type: 'trade', body: { open: false, error } }];
    if (!p || !partner || partnerId === id) return fail('No one to trade with');
    if (isGuest(p.accountId) || isGuest(partner.accountId)) return fail('Guests can\'t trade');
    if (p.accountId === partner.accountId) return fail('Cannot trade with oneself');
    const chroma = typeof m.chroma === 'number' ? m.chroma : 0;
    if (!(chroma === 0 || isValidQuantity(chroma))) return fail('Invalid amount');
    const items: Record<string, number> = {};
    for (const [itemId, n] of Object.entries(asRecord(m.items))) {
      if (typeof n !== 'number' || !isValidQuantity(n) || n > MAX_QUANTITY || itemId.length > 64) return fail('Invalid quantity');
      items[itemId] = n;
    }
    const now = this.clock();
    if (chroma > tradeableChroma(p.accountId, now, this.db)) return fail('Not enough coin you may trade');
    // A wallet player puts the coin up front, from the wallet, so the trade can settle when the other accepts.
    if (chroma > 0) {
      try { requireCoin(p.accountId, chroma, 'Not enough coin you may trade', this.db); } catch (e) { return fail(e instanceof Error ? e.message : 'Not enough coin you may trade'); }
    }
    const satchel = getSatchel(p.accountId, this.db);
    for (const [itemId, n] of Object.entries(items)) if ((satchel[itemId] ?? 0) < n) return fail(`Not enough ${itemId}`);
    // A new offer to someone else drops the old one.
    const old = this.offers.get(id);
    const events: EconEvent[] = [];
    if (old && old.with !== partnerId) events.push(...this.cancelTrade(id, chroma));
    this.offers.set(id, { with: partnerId, chroma, items, accepted: false });
    const back = this.offers.get(partnerId);
    if (back?.with === id) back.accepted = false;
    return [...events, ...this.tradeView(id), ...this.tradeView(partnerId)];
  }

  accept(id: string): EconEvent[] {
    const mine = this.offers.get(id);
    if (!mine) return [{ to: id, type: 'trade', body: { open: false, error: 'No trade open' } }];
    const theirs = this.offers.get(mine.with);
    if (!theirs || theirs.with !== id) return [{ to: id, type: 'trade', body: { open: true, error: 'Waiting for their side' } }];
    mine.accepted = true;
    if (!theirs.accepted) return [...this.tradeView(id), ...this.tradeView(mine.with)];
    return this.settle(id, mine.with);
  }

  /** `keep`: coin of `id`'s that stays held, for a new offer that replaces the old one. */
  cancelTrade(id: string, keep = 0): EconEvent[] {
    const mine = this.offers.get(id);
    if (!mine) {
      for (const [otherId, offer] of this.offers.entries()) {
        if (offer.with === id) {
          this.offers.delete(otherId);
          this.returnHeld(otherId, offer);
          return [{ to: id, type: 'trade', body: { open: false } }, { to: otherId, type: 'trade', body: { open: false, error: 'They walked away' } }];
        }
      }
      return [];
    }
    this.offers.delete(id);
    this.returnHeld(id, mine, keep);
    const theirs = this.offers.get(mine.with);
    const events: EconEvent[] = [{ to: id, type: 'trade', body: { open: false } }];
    if (theirs?.with === id) {
      this.offers.delete(mine.with);
      this.returnHeld(mine.with, theirs);
      events.push({ to: mine.with, type: 'trade', body: { open: false, error: 'They walked away' } });
    } else {
      events.push({ to: mine.with, type: 'trade', body: { open: false } });
    }
    return events;
  }

  /**
   * A wallet player paid their coin up front to make an offer (requireCoin). When the trade falls through, the
   * treasury sends what is still held for them back to their wallet, so it doesn't sit there unseen.
   */
  private returnHeld(playerId: string, offer: Offer, keep = 0): void {
    const p = this.world.players.get(playerId);
    if (!p || offer.chroma <= 0 || !isChainAccount(p.accountId, this.db)) return;
    const back = Math.min(offer.chroma, chainCredit(p.accountId, this.db) - keep);
    if (back <= 0) return;
    try {
      withSavepoint(this.db, () => {
        recordTransaction({ from: TREASURY_ACCOUNT_ID, to: p.accountId, amount: back, reason: 'trade_payment', metadata: { action: 'trade_cancelled' }, timestamp: this.clock() }, this.db);
        adjustChainCredit(p.accountId, -back, this.db, this.clock());
      });
    } catch {
      // No payout running: the coin stays as their credit for the next town charge.
    }
  }

  /** Both accepted: check everything again from the room's own record, then swap in one step. */
  private settle(aId: string, bId: string): EconEvent[] {
    const a = this.world.players.get(aId);
    const b = this.world.players.get(bId);
    const oa = this.offers.get(aId)!;
    const ob = this.offers.get(bId)!;
    const fail = (error: string): EconEvent[] => {
      oa.accepted = false;
      ob.accepted = false;
      return [{ to: aId, type: 'trade', body: { open: true, error } }, { to: bId, type: 'trade', body: { open: true, error } }];
    };
    if (!a || !b) return this.cancelTrade(aId);
    if (!a.alive || !b.alive) return fail('A fallen player can\'t trade');
    if (Math.hypot(a.x - b.x, a.z - b.z) > TRADE_REACH) return fail('Stand together to trade');
    const now = this.clock();
    if (oa.chroma > tradeableChroma(a.accountId, now, this.db) || ob.chroma > tradeableChroma(b.accountId, now, this.db)) {
      return fail('Not enough coin you may trade');
    }
    const ref = `trade_${aId}_${bId}_${now}`;
    try {
      withSavepoint(this.db, () => {
        for (const [from, to, o] of [[a, b, oa], [b, a, ob]] as const) {
          if (o.chroma > 0) executePlayerTrade({ buyerId: from.accountId, sellerId: to.accountId, amount: o.chroma, refId: `${ref}:${from.accountId}` }, this.db);
          const stacks = Object.entries(o.items).map(([itemId, quantity]) => ({ itemId, quantity }));
          if (stacks.length === 0) continue;
          removeItems({ accountId: from.accountId, to: to.accountId, stacks, reason: 'trade', refId: ref, now }, this.db);
          addItems({ accountId: to.accountId, from: from.accountId, stacks, reason: 'trade', refId: ref, now }, this.db);
        }
      });
    } catch (err) {
      return fail(err instanceof Error ? err.message : 'Trade failed');
    }
    this.offers.delete(aId);
    this.offers.delete(bId);
    const outfitEvents: EconEvent[] = [];
    for (const [p, id] of [[a, aId], [b, bId]] as const) {
      // A relic handed over leaves the giver's hand.
      if (p.relic && relicMight(p.accountId, this.db).item !== p.relic) {
        p.hold({ item: null, might: 0 });
        outfitEvents.push({ to: id, type: 'relic', body: { item: null, might: 0 } });
      }
      if (p.worn) {
        const stillWorn = getWornArmour(p.accountId, this.db);
        if (stillWorn !== p.worn) {
          p.setWorn(stillWorn);
          outfitEvents.push({ to: id, type: 'outfit', body: { item: p.worn, outfit: p.outfit, armour: p.armour } });
        }
      }
    }
    return [
      { to: aId, type: 'trade', body: { open: false, done: true } },
      { to: bId, type: 'trade', body: { open: false, done: true } },
      ...this.purse(aId),
      ...this.purse(bId),
      ...outfitEvents,
    ];
  }

  /** Re-reads the zone's piles: any that expired or were taken elsewhere vanish, new ones appear. */
  refresh(): EconEvent[] {
    const live = new Map(listLootPiles({ zone: this.world.zone, now: this.clock() }, this.db).map((p) => [p.id, p]));
    const events: EconEvent[] = [];
    for (const id of this.piles.keys()) {
      if (!live.has(id)) {
        this.piles.delete(id);
        events.push({ type: 'loot_gone', body: { id } });
      }
    }
    for (const [id, pile] of live) {
      if (!this.piles.has(id)) {
        this.piles.set(id, pile);
        events.push({ type: 'loot_new', body: { pile: this.pileView(pile) } });
      }
    }
    return events;
  }
}
