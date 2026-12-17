import { roomPosition } from '../story/missionEncounter.js';
import { zama } from '../zama/index.js';
import { peekChainShort, takeChainShort } from '../economy/ledgerService.js';
import { getMission, missionGateCheckpoint, missionSnapshot, saveMission } from '../story/missionService.js';
import { clearWildsResume, grantWalk, roomToWorld, sceneOfRoom, setWildsResume, takeWalk, walkCheck, wildsResumeOf, WILDS, worldToIgnis, worldToTown } from '../net/walk.js';
import { advanceMission } from '@elements/shared';
import { Room, type Client } from '@colyseus/core';
import { randomUUID } from 'node:crypto';
import { cycleMinutes, ELEMENTS, type Element } from '@elements/shared';
import { verifyToken } from '../auth.js';
import { getDatabase, getRising } from '../db.js';
import { takeOffArmour, wearArmour, wornLook } from '../economy/armourService.js';
import { balance } from '../net/balance.js';
import { SNAPSHOT_RATE } from '../net/constants.js';
import { isGuest } from '../net/money.js';
import { ServerDeserterBand, ServerRobberGang } from '../net/outlaws.js';
import { ServerRoadEncounters } from '../net/road-encounters.js';
import { ServerSparringYard } from '../net/sparring-yard.js';
import { ServerStreetChallenges } from '../net/street-challenges.js';
import { closeZone, enterRoom, leaveRoom, openZone } from '../net/presence.js';
import { OPEN_TIER, ServerPlayer, ZoneWorld, type Identity, type WorldEvent } from '../net/world.js';
import { ZoneEconomy, type EconEvent } from '../net/zone-economy.js';
import { ZoneForge } from '../net/zone-forge.js';
import { ZoneBoss } from '../net/zone-boss.js';
import { homeFromField, setOutToField, takeFieldReturn, ZoneLand } from '../net/zone-land.js';
import { fieldInTown, LAND_FIELDS, nearSpot, outlyingField } from '@elements/shared';
import { townPosition } from '../story/missionEncounter.js';
import { bossAwake, grantHollowPass, holdsHollowPass, readBar, returnFromHollow, spendHollowPass, takeReturn } from '../net/boss-hub.js';
import { BOSS_ZONE, HOLLOW, HOLLOW_GATE } from '@elements/shared';
import { relicMight } from '../economy/forgeService.js';
import { ServerGateWatch } from '../net/gate-watch.js';
import { litShrinesOf, reachShrine, resumeOf, travelCheck } from '../net/shrines.js';
import { AWAKENING, awakeningRefusalLine, NATION_LANDS, COACH_STOPS, currentZone, homeTownByZone, homeTownOf, isHomeZone, LEGACY_SINDR_ORIGIN, nationShrineAt, SHRINES, shrineById, toGlobal, type Shrine } from '@elements/shared';
import { awakeningTerms, tryAwakening } from '../economy/awakeningService.js';
import { markCoachArrival, leftByCoach, residenceOf, settle, takeCoachArrival, unsettle } from '../economy/coachService.js';
import { adjacentRegions, HANDOFF_SECONDS, nationalRegion, networkPosition, persistentPosition, REGION_OVERLAP, regionContains, RegionHandoffs, SPAWN_REGION, rememberNationalPosition, resumeAt } from '../net/coordinates.js';
import { RoomShape } from '../net/world-shape.js';
import { NavTiles } from '../net/nav-tiles.js';

interface RegionTransfer {
  player: ServerPlayer;
  expiresAt: number;
  state: 'pending' | 'committed' | 'finished';
  target?: ZoneRoom;
  targetClient?: Client;
  commit: () => boolean;
  rollback: () => void;
  finish: () => void;
}

const crossings = new RegionHandoffs<RegionTransfer>();
const nationalAccounts = new Map<string, ServerPlayer>();

/** How often the room re-reads its zone's piles, so expired ones vanish for everyone, seconds. */
const PILE_REFRESH_SECONDS = 5;

export function testBannedWords(text: string): boolean {
  return /\b(fire|water|earth|air|wind)\b/i.test(text);
}

export function redactBannedWords(text: string): string {
  return text.replace(/\b(fire|water|earth|air|wind)\b/gi, '[REDACTED BY EDICT]');
}

/** Guests (no login) may join unless ELEMENTS_ALLOW_GUESTS is 0; they keep every guest limit and nothing is saved. */
export const guestsAllowed = (): boolean => process.env.ELEMENTS_ALLOW_GUESTS !== '0';

/** Outside production a test may place its player anywhere. */
export const testWarpAllowed = (): boolean => process.env.NODE_ENV !== 'production';

/**
 * Settles who is joining. A login token is checked with the login service and the
 * player's role and element come from their stored rising; without a token, a guest
 * picks an element and plays at the open tier.
 */
export async function identify(options: Record<string, unknown> | undefined, token: string | undefined | null): Promise<Identity> {
  const forcedCarry = typeof options?.forcedCarry === 'number'
    ? options.forcedCarry
    : typeof options?.chroma === 'number'
      ? options.chroma
      : undefined;
  if (token) {
    const { userId } = await verifyToken(token);
    const rising = getRising(userId);
    if (!rising) throw new Error('This account has not risen yet');
    // The character's armour and relic come from the account's stored kit, not from a message.
    const look = wornLook(userId);
    return {
      accountId: userId, role: rising.role, element: (rising.element ?? 'IGNIS') as Element, tier: missionSnapshot(userId).tier, forcedCarry,
      worn: look.item, forged: { outfit: look.outfit, armour: look.armour }, relic: relicMight(userId), vakna: !!rising.vakna,
    };
  }
  if (!guestsAllowed()) throw new Error('Login required');
  // A guest's carried chroma is a test option only.
  const guestCarry = testWarpAllowed() ? forcedCarry : undefined;
  const asked = typeof options?.element === 'string' ? options.element.toUpperCase() : 'IGNIS';
  const element = (ELEMENTS as readonly string[]).includes(asked) ? asked as Element : 'IGNIS';
  return { accountId: `guest:${randomUUID()}`, role: options?.role === 'Hush' ? 'Hush' : 'Shaper', element, tier: OPEN_TIER, forcedCarry: guestCarry };
}

/**
 * One zone of the shared world. The room owns the zone's enemies and judges every hit;
 * players report their own movement, which is checked for what a body can do. While a
 * player is in the room, everything that moves their CHROMA or items goes through it.
 */
export class ZoneRoom extends Room {
  /** The message being handled, so a refusal for want of wallet credit can carry it back to be sent again. */
  private asking: { sessionId: string; type: string; message: unknown } | null = null;

  /**
   * Every message handler runs with `asking` set. A wallet player short of credit is then told what to pay and
   * what to send again (`pay`, `retry`); the coach and missions pay and retry on their own.
   */
  override onMessage(type: any, callback: any, ...rest: any[]): any {
    if (typeof type !== 'string' || type === 'coach' || type === 'mission') return (super.onMessage as any)(type, callback, ...rest);
    return (super.onMessage as any)(type, (client: Client, message: unknown) => {
      takeChainShort();
      this.asking = { sessionId: client.sessionId, type, message };
      try { return callback(client, message); } finally { this.asking = null; takeChainShort(); }
    }, ...rest);
  }

  maxClients = 50;
  world!: ZoneWorld;
  economy!: ZoneEconomy;
  forge?: ZoneForge;
  /** Land and guilds: plots in a field zone, guilds everywhere. */
  land?: ZoneLand;
  /** The Hollow only: the world boss, the rival guild and the phase's hazards in this copy of the arena. */
  boss?: ZoneBoss;
  outlaws?: ServerRobberGang;
  deserters?: ServerDeserterBand;
  streetChallenges?: ServerStreetChallenges;
  sparringYard?: ServerSparringYard;
  gateWatch?: ServerGateWatch;
  roadEncounters?: ServerRoadEncounters;
  clockMinute = 4;
  clockSpeed = 1;
  private started = 0;
  private disposed = false;
  private readonly outgoing = new Map<string, RegionTransfer>();
  private readonly incoming = new Map<string, RegionTransfer>();
  /** Each signed-in player's chain news subscription, by session. */
  private readonly chainNews = new Map<string, () => void>();

  /** Seconds since the room opened: the clock every client syncs to. */
  now(): number {
    return this.world && nationalRegion(this.world.zone) ? performance.now() / 1000 : (performance.now() - this.started) / 1000;
  }

  override onCreate(options: { zone?: string; minute?: number; clock?: number; night?: number; speed?: number; streetWait?: number }): void {
    this.started = performance.now();
    const zone = typeof options?.zone === 'string' ? currentZone(options.zone) : 'sindr';
    this.world = new ZoneWorld(zone);
    this.economy = new ZoneEconomy(this.world);
    // The forge writes books and ledger rows, so it keeps the wall clock.
    this.forge = new ZoneForge(this.world, (id) => this.economy.purse(id));
    this.land = new ZoneLand(this.world, (id) => this.economy.purse(id));
    this.forge.extraPlace = (p) => this.land?.forgeFor(p) ?? null;
    if (zone === BOSS_ZONE) {
      // Each copy of the arena holds a group; a full copy sends the next fighter to a new one.
      this.maxClients = HOLLOW.copySize;
      this.boss = new ZoneBoss(this.world, (id) => this.economy.purse(id));
    }
    if (zone === 'sindr' || zone === SPAWN_REGION) {
      this.outlaws = new ServerRobberGang();
      this.deserters = new ServerDeserterBand();
      this.streetChallenges = new ServerStreetChallenges(
        typeof options?.streetWait === 'number' ? { firstWait: options.streetWait } : {},
      );
      this.sparringYard = new ServerSparringYard();
      this.gateWatch = new ServerGateWatch();
    }
    if (nationalRegion(zone)) {
      this.roadEncounters = new ServerRoadEncounters();
    }
    if (zone === WILDS) this.roadEncounters = new ServerRoadEncounters('wilds');
    // A home nation's land beyond its town: hounds, river serpents, robbers and deserters, in the town's metres.
    if (isHomeZone(zone)) this.roadEncounters = new ServerRoadEncounters(NATION_LANDS[zone]);
    const dayNight = balance.world.dayNight;
    this.clockSpeed = typeof options?.speed === 'number' ? options.speed : 1;
    if (typeof options?.minute === 'number') {
      this.clockMinute = options.minute;
    } else if (typeof options?.clock === 'number') {
      this.clockMinute = options.clock;
    } else if (typeof options?.night === 'number') {
      const x = Math.min(1, Math.max(0, options.night));
      this.clockMinute = x <= 0 ? dayNight.startMinute : x >= 1 ? 18 : dayNight.dayMinutes + dayNight.duskMinutes * x;
      if (options.night === 1) this.clockSpeed = 0;
    } else {
      this.clockMinute = dayNight.startMinute;
    }
    openZone(zone);
    // The zone's solid world is built into the room's fight, where people stand on it and swings meet its walls.
    const fight = this.world.fight;
    if (RoomShape.covers(zone)) {
      fight.expectShape();
      void RoomShape.load(zone, console.error, undefined, fight.world).then(shape => {
        if (shape) fight.attachShape(shape);
        else fight.withoutShape();
      });
      void NavTiles.load(zone).then(nav => { if (nav) fight.attachRoutes(nav); });
    }
    if ((this as unknown as { _listing?: unknown })._listing) {
      void this.setMetadata({ zone });
    }

    let sinceSnap = 0;
    let sincePiles = 0;
    this.setSimulationInterval((deltaMs) => {
      const dt = Math.min(deltaMs / 1000, 0.1);
      for (const transfer of this.outgoing.values()) {
        if (transfer.expiresAt <= this.now()) transfer.rollback();
      }
      this.clockMinute = (this.clockMinute + (dt / 60) * this.clockSpeed) % cycleMinutes(dayNight);
      this.deliver(this.world.step(dt, this.now()));
      this.pay(this.economy.drain());
      this.pay(this.forge?.step() ?? []);
      if (this.boss) {
        const out = this.boss.step(dt, this.now());
        this.deliver(out.world);
        this.pay(out.econ);
        for (const id of out.evict) this.toChromara(id);
      }
      this.economy.missionEncounter.reap();
      this.economy.masterTrials.reap();
      if (this.outlaws) {
        const notices = this.outlaws.update(dt, this.now(), this.world, this.economy, this.clockMinute);
        for (const text of notices) {
          this.broadcast('notice', { text });
        }
      }
      if (this.deserters) {
        const notices = this.deserters.update(dt, this.now(), this.world, this.economy, this.clockMinute);
        for (const text of notices) {
          this.broadcast('notice', { text });
        }
      }
      if (this.streetChallenges) {
        const notices = this.streetChallenges.update(dt, this.now(), this.world, this.economy);
        for (const text of notices) {
          this.broadcast('notice', { text });
        }
      }
      if (this.sparringYard) {
        const notices = this.sparringYard.update(dt, this.now(), this.world);
        for (const text of notices) {
          this.broadcast('notice', { text });
        }
      }
      if (this.gateWatch) this.pay(this.gateWatch.update(this.world, this.economy));
      if (this.roadEncounters) {
        const notices = this.roadEncounters.update(dt, this.now(), this.world, this.clockMinute);
        for (const text of notices) {
          // The open world and a home land are whole maps: only the walkers near the ambush hear of it.
          const at = this.world.zone === WILDS || isHomeZone(this.world.zone) ? this.roadEncounters.lastAt : null;
          if (!at) { this.broadcast('notice', { text }); continue; }
          for (const c of this.clients) {
            const p = this.world.players.get(c.sessionId);
            if (p && Math.hypot(p.x - at.x, p.z - at.z) < 300) c.send('notice', { text });
          }
        }
      }
      sincePiles += dt;
      if (sincePiles >= PILE_REFRESH_SECONDS) {
        sincePiles = 0;
        this.pay(this.economy.refresh());
      }
      sinceSnap += dt;
      if (sinceSnap >= 1 / SNAPSHOT_RATE - 1e-3) {
        sinceSnap = 0;
        this.broadcast('snap', this.world.snapshot(this.now()));
      }
    }, 1000 / SNAPSHOT_RATE);

    this.onMessage('move', (client: Client, message: unknown) => {
      if (!this.world.move(client.sessionId, message, this.now())) {
        const p = this.world.players.get(client.sessionId);
        if (p) client.send('correct', { x: p.x, y: p.y, z: p.z });
      } else {
        const p = this.world.players.get(client.sessionId);
        if (p?.region) {
          rememberNationalPosition(p.accountId, p.region.id, p);
          const at = persistentPosition(this.world.zone, p);
          const lit = reachShrine(p.accountId, p.lit, at.x, at.z, p.inFight);
          if (lit) client.send('shrine_lit', { shrine: lit.id });
        }
      }
    });

    // Awakening: at the shrine the world picks this season, a Hush of craft tier 4 may burn CHROMA and try once.
    const shrineHere = (p: ServerPlayer): string | null => {
      // A home town's land keeps its own shrine, in the town's metres.
      if (isHomeZone(this.world.zone)) return nationShrineAt(this.world.zone, p.x, p.z, AWAKENING.reach)?.id ?? null;
      if (!p.region) return null;
      const at = persistentPosition(this.world.zone, p);
      let best: string | null = null, near = AWAKENING.reach;
      for (const s of SHRINES) {
        const d = Math.hypot(s.x - at.x, s.z - at.z);
        if (d <= near) { near = d; best = s.id; }
      }
      return best;
    };
    this.onMessage('awaken_terms', (client: Client) => {
      const p = this.world.players.get(client.sessionId);
      if (!p) return;
      if (isGuest(p.accountId)) { client.send('awaken_reply', { ok: false, error: awakeningRefusalLine('guest', '') }); return; }
      const terms = awakeningTerms(p.accountId, shrineHere(p));
      client.send('awaken_terms', { ...terms, line: terms.refusal ? awakeningRefusalLine(terms.refusal, terms.shrineName) : null });
    });
    this.onMessage('awaken', (client: Client) => {
      const p = this.world.players.get(client.sessionId);
      if (!p) return;
      if (isGuest(p.accountId)) { client.send('awaken_reply', { ok: false, error: awakeningRefusalLine('guest', '') }); return; }
      if (p.inFight || !p.alive) { client.send('awaken_reply', { ok: false, error: awakeningRefusalLine('fight', '') }); return; }
      let out: ReturnType<typeof tryAwakening>;
      try { out = tryAwakening(p.accountId, shrineHere(p)); } catch (e) {
        // A wallet player is told what to pay from the wallet and asks again; nothing was rolled.
        this.pay([{ to: client.sessionId, type: 'awaken_reply', body: { ok: false, error: e instanceof Error ? e.message : 'The shrine is silent' } }]);
        return;
      }
      if (out.outcome === 'refused') client.send('awaken_reply', { ok: false, error: awakeningRefusalLine(out.reason, out.terms.shrineName) });
      else client.send('awaken_reply', { ok: true, awakened: out.outcome === 'awakened', element: out.outcome === 'awakened' ? out.element : null, burned: out.burned });
    });

    // Travel from the lit shrine the player stands at to another they have lit.
    this.onMessage('shrine_travel', (client: Client, message: unknown) => {
      const p = this.world.players.get(client.sessionId);
      const to = message && typeof message === 'object' ? (message as Record<string, unknown>).to : undefined;
      if (!p?.region || !p.alive || typeof to !== 'string') { client.send('shrine_refused', { error: 'You cannot travel now' }); return; }
      const at = persistentPosition(this.world.zone, p);
      const check = travelCheck(p.accountId, p.lit, at.x, at.z, to, p.inFight);
      if (!check.ok) { client.send('shrine_refused', { error: check.error }); return; }
      this.moveToShrine(client, p, check.shrine);
    });

    this.onMessage('region_cross', (client: Client, message: unknown) => {
      const player = this.world.players.get(client.sessionId);
      const targetId = message && typeof message === 'object' ? (message as Record<string, unknown>).zone : undefined;
      const source = nationalRegion(this.world.zone);
      const target = typeof targetId === 'string' ? nationalRegion(targetId) : null;
      if (!player || !source || !target || isGuest(player.accountId) || !player.alive || !adjacentRegions(source, target)
        || !regionContains(target, networkPosition(target.id, persistentPosition(source.id, player)))) {
        client.send('region_refused', { error: 'Crossing refused' });
        return;
      }
      const now = this.now();
      const activeTransfer = this.outgoing.get(client.sessionId);
      if (activeTransfer && activeTransfer.expiresAt <= now) activeTransfer.rollback();
      if (this.incoming.has(client.sessionId) || this.outgoing.has(client.sessionId) || player.transferUntil > now) return;
      const expiresAt = now + HANDOFF_SECONDS;
      player.transferUntil = expiresAt;
      this.pay(this.economy.leave(client.sessionId));
      this.pay(this.forge?.leave(client.sessionId) ?? []);
      const sourceId = client.sessionId;
      const global = persistentPosition(source.id, player);
      const transfer: RegionTransfer = {
        player, expiresAt, state: 'pending',
        finish: () => {
          transfer.state = 'finished';
          this.outgoing.delete(sourceId);
          if (transfer.targetClient) transfer.target?.incoming.delete(transfer.targetClient.sessionId);
        },
        rollback: () => {
          if (transfer.state === 'finished') return;
          const committed = transfer.state === 'committed';
          const destination = transfer.target;
          const targetClient = transfer.targetClient;
          transfer.finish();
          if (committed && destination && targetClient) {
            destination.detach(targetClient.sessionId);
            player.id = sourceId;
            player.enterRegion(source, networkPosition(source.id, global), this.now());
            if (!this.disposed && this.clients.includes(client)) {
              this.world.players.set(sourceId, player);
              nationalAccounts.set(player.accountId, player);
              enterRoom(player.accountId);
            } else if (nationalAccounts.get(player.accountId) === player) {
              nationalAccounts.delete(player.accountId);
            }
          }
          player.transferUntil = 0;
          if (this.world.players.get(sourceId) === player) {
            rememberNationalPosition(player.accountId, source.id, player);
            client.send('correct', { x: player.x, y: player.y, z: player.z });
          }
          if (targetClient) {
            targetClient.send('region_refused', { error: 'Crossing expired or refused' });
            void targetClient.leave();
          }
        },
        commit: () => {
          const destination = transfer.target;
          const targetClient = transfer.targetClient;
          if (transfer.state !== 'pending' || transfer.expiresAt <= this.now() || this.disposed || destination?.disposed
            || !destination || !targetClient || this.world.players.get(sourceId) !== player || !player.alive) return false;
          this.detach(sourceId);
          player.id = targetClient.sessionId;
          player.enterRegion(target, networkPosition(target.id, global), destination.now());
          destination.world.players.set(targetClient.sessionId, player);
          enterRoom(player.accountId);
          rememberNationalPosition(player.accountId, target.id, player);
          transfer.state = 'committed';
          // Keep recovery available until the source receives the committed reply and leaves.
          transfer.expiresAt = this.now() + HANDOFF_SECONDS;
          return true;
        },
      };
      this.outgoing.set(sourceId, transfer);
      const token = crossings.issue({
        accountId: player.accountId, source: source.id, target: target.id, expiresAt,
        valid: () => transfer.state === 'pending' && !this.disposed
          && this.world.players.get(sourceId) === player && player.transferUntil === expiresAt && player.alive,
        take: () => transfer,
      }, now);
      client.send('region_handoff', { zone: target.id, token, expiresAt });
    });

    this.onMessage('region_ready', (client: Client) => {
      const transfer = this.incoming.get(client.sessionId);
      if (transfer?.state === 'committed') {
        client.send('region_committed', { zone: this.world.zone });
        return;
      }
      if (!transfer || !transfer.commit()) {
        transfer?.rollback();
        client.send('region_refused', { error: 'Crossing expired or refused' });
        return;
      }
      client.send('region_committed', { zone: this.world.zone });
      client.send('snap', this.world.snapshot(this.now()));
      this.pay(this.economy.join(client.sessionId));
      this.pay(this.land?.join(client.sessionId) ?? []);
    });

    // Stamina: dodges, heavies and jumps the player started. The room keeps its own count from these.
    this.onMessage('act', (client: Client, message: unknown) => { this.world.act(client.sessionId, message, this.now()); });

    this.onMessage('hit', (client: Client, message: unknown) => {
      this.deliver(this.world.hit(client.sessionId, message, this.now()));
    });

    // Money: the message names the player's choice; who and where come from the room.
    // Armour: the player names a piece they own (or null to take it off). The room holds the account's
    // satchel and the stored look, and judges whether it may be worn.
    this.onMessage('wear', (client: Client, message: unknown) => this.wear(client, message));

    // The forge: what to make, each hammer strike (timed here), merges, mends and the relic in hand.
    this.onMessage('forge_open', (client: Client) => this.pay(this.forge?.view(client.sessionId) ?? []));
    this.onMessage('forge_begin', (client: Client, message: unknown) => this.pay(this.forge?.begin(client.sessionId, message) ?? []));
    this.onMessage('forge_strike', (client: Client) => this.pay(this.forge?.strike(client.sessionId) ?? []));
    this.onMessage('forge_merge', (client: Client, message: unknown) => this.pay(this.forge?.merge(client.sessionId, message) ?? []));
    this.onMessage('forge_repair', (client: Client, message: unknown) => this.pay(this.forge?.repair(client.sessionId, message) ?? []));
    this.onMessage('forge_mend', (client: Client, message: unknown) => this.pay(this.forge?.mend(client.sessionId, message) ?? []));
    this.onMessage('forge_hold', (client: Client, message: unknown) => this.pay(this.forge?.hold(client.sessionId, message) ?? []));

    this.onMessage('loot_claim', (client: Client, message: unknown) => this.pay(this.economy.claim(client.sessionId, message)));
    this.onMessage('maps', (client: Client) => this.pay(this.economy.maps(client.sessionId)));
    this.onMessage('take_map', (client: Client) => this.pay(this.economy.takeMap(client.sessionId)));
    this.onMessage('buy_map', (client: Client) => this.pay(this.economy.buyMap(client.sessionId)));
    this.onMessage('map_hand', (client: Client, message: unknown) => this.pay(this.economy.handMap(client.sessionId, message)));
    this.onMessage('map_hand_sealed', (client: Client, message: unknown) => this.pay(this.economy.handSealedMap(client.sessionId, message)));
    this.onMessage('buy_rumour', (client: Client, message: unknown) => this.pay(this.economy.buyRumour(client.sessionId, message)));
    this.onMessage('dig', (client: Client) => this.pay(this.economy.dig(client.sessionId)));
    this.onMessage('shop', (client: Client, message: unknown) => this.pay(this.economy.shop(client.sessionId, message)));
    this.onMessage('haggle', (client: Client, message: unknown) => this.pay(this.economy.haggle(client.sessionId, message)));
    this.onMessage('bank', (client: Client, message: unknown) => this.pay(this.economy.bank(client.sessionId, message)));
    this.onMessage('trade_offer', (client: Client, message: unknown) => this.pay(this.economy.offer(client.sessionId, message)));
    this.onMessage('trade_accept', (client: Client) => this.pay(this.economy.accept(client.sessionId)));
    this.onMessage('trade_cancel', (client: Client) => this.pay(this.economy.cancelTrade(client.sessionId)));
    this.onMessage('drink', (client: Client) => this.pay(this.economy.drink(client.sessionId, this.now())));
    // The browser is listening: the zone's piles and its purse, as at join.
    this.onMessage('mission', (client: Client, message: unknown) => this.pay(this.economy.story(client.sessionId, message)));
    this.onMessage('econ_sync', (client: Client) => this.pay(this.economy.join(client.sessionId)));

    this.onMessage('ping', (client: Client, message: unknown) => {
      const c = (message as { c?: unknown } | undefined)?.c;
      if (typeof c === 'number' && Number.isFinite(c)) client.send('pong', { c, t: this.now() });
    });

    // Local development only: call the street's next challenge now, for testing and filming the brawl.
    if (process.env.ELEMENTS_DEV_AUTH === '1' && process.env.NODE_ENV !== 'production') {
      this.onMessage('street_call', () => { if (this.streetChallenges?.phase === 'waiting') this.streetChallenges.wait = 0; });
    }

    this.onMessage('challenge_accept', (client: Client) => {
      if (this.streetChallenges) {
        const notices = this.streetChallenges.accept(client.sessionId);
        for (const text of notices) {
          this.broadcast('notice', { text });
        }
      }
    });

    // A fighter at their master's post asks for the trial they have paid for: the challenger is the server's.
    this.onMessage('trial', (client: Client) => this.pay(this.economy.trial(client.sessionId)));

    this.onMessage('duel', (client: Client) => {
      const player = this.world.players.get(client.sessionId);
      if (!player || !this.sparringYard) return;
      const res = this.sparringYard.spawnDuel(player, this.world);
      if (res) {
        client.send('duel_partner', { enemyId: res.enemy.id });
        this.broadcast('notice', { text: res.notice });
      }
    });

    // Outside production a test may place its player anywhere once.
    this.onMessage('warp', (client: Client) => {
      if (testWarpAllowed()) this.world.players.get(client.sessionId)?.allowTestWarp();
    });

    // Speech under the Edict: struck out everywhere, fined by the Sentries in Chromara.
    this.onMessage('chat', (client: Client, message: { text?: unknown }) => {
      if (typeof message?.text === 'string') this.pay(this.economy.speak(client.sessionId, message.text));
    });

    // The Lord's coach between Sindr's East Gate and Chromara's coach yard.
    this.onMessage('coach', (client: Client, message: unknown) => this.rideCoach(client, (message as { to?: unknown } | undefined)?.to));

    // Chromara's road gate down to the Hollow while the boss is up, and the causeway back.
    this.onMessage('hollow_enter', (client: Client) => this.toHollow(client));
    this.onMessage('hollow_leave', (client: Client) => {
      const p = this.world.players.get(client.sessionId);
      if (!this.boss || !p) return;
      if (Math.hypot(p.x - HOLLOW.exit.x, p.z - HOLLOW.exit.z) > HOLLOW.exit.reach + 1) { client.send('hollow_refused', { error: 'Walk back up the causeway to the road' }); return; }
      this.toChromara(client.sessionId);
    });
    this.onMessage('boss_open', (client: Client) => this.pay(this.boss?.view(client.sessionId) ?? []));

    // The field road out of town and back, and the land in a field: plots, buildings, the mine, the dojo, the stalls.
    this.onMessage('field_enter', (client: Client) => this.toField(client));
    this.onMessage('walk_out', (client: Client, message: unknown) => this.walkOut(client, (message as { to?: unknown } | undefined)?.to));
    this.onMessage('field_leave', (client: Client) => this.fromField(client));
    const land: Array<[string, (id: string, m: unknown) => EconEvent[] | undefined]> = [
      ['land_open', (id) => this.land?.view(id)], ['land_buy', (id, m) => this.land?.buy(id, m)],
      ['land_deposit', (id, m) => this.land?.deposit(id, m)], ['land_withdraw', (id, m) => this.land?.withdraw(id, m)],
      ['land_build', (id, m) => this.land?.build(id, m)], ['land_demolish', (id, m) => this.land?.demolish(id, m)],
      ['land_repair', (id, m) => this.land?.repair(id, m)], ['land_collect', (id, m) => this.land?.collect(id, m)],
      ['land_fee', (id, m) => this.land?.fee(id, m)], ['land_train', (id, m) => this.land?.train(id, m)],
      ['land_list', (id, m) => this.land?.list(id, m)], ['land_unlist', (id, m) => this.land?.unlist(id, m)],
      ['land_shop', (id, m) => this.land?.shop(id, m)],
      // Guilds, from any room.
      ['guild_open', (id) => this.land?.guild(id)], ['guild_found', (id, m) => this.land?.found(id, m)],
      ['guild_invite', (id, m) => this.land?.invite(id, m)], ['guild_accept', (id, m) => this.land?.accept(id, m)],
      ['guild_leave', (id) => this.land?.quit(id)], ['guild_dismiss', (id, m) => this.land?.dismiss(id, m)],
      ['guild_deposit', (id, m) => this.land?.give(id, m)], ['guild_withdraw', (id, m) => this.land?.draw(id, m)],
    ];
    for (const [type, handle] of land) this.onMessage(type, (client: Client, message: unknown) => this.pay(handle(client.sessionId, message) ?? []));
  }

  override async onAuth(_client: Client, options: Record<string, unknown>, context: { token?: string }): Promise<Identity> {
    // Until the room type is filtered by zone, refuse a player who landed in another zone's room.
    if (typeof options?.zone === 'string' && currentZone(options.zone) !== this.world.zone) throw new Error(`This room holds ${this.world.zone}`);
    const who = await identify(options, context?.token);
    // Out in the open world: that is the only room to resume in until they walk into a place.
    if (!isGuest(who.accountId) && this.world.zone !== WILDS && wildsResumeOf(who.accountId)) throw new Error(`Resume in ${WILDS}`);
    if (this.world.zone === WILDS) {
      if (isGuest(who.accountId)) throw new Error('Sign in to walk the roads between the nations');
      if (!wildsResumeOf(who.accountId)) {
        const home = residenceOf(who.accountId)?.town;
        throw new Error(home && home !== 'sindr' ? `Resume in ${home}` : 'Walk out past the edge of a place to reach the open road');
      }
    }
    // A rider the coach set down in Chromara lives there until they ride back; nobody walks into the capital.
    if (!isGuest(who.accountId)) {
      const home = residenceOf(who.accountId)?.town;
      if (this.world.zone === 'chromara' && home !== 'chromara') throw new Error("Take the coach from Sindr's East Gate to reach Chromara");
      if (this.world.zone === BOSS_ZONE && home !== 'chromara') throw new Error("The Hollow is reached from Chromara's road gate");
      if ((this.world.zone === 'sindr' || nationalRegion(this.world.zone)) && home === 'chromara') throw new Error('Resume in chromara');
      // A home town: its residents, and a newcomer of its nation the Drawing sent there, who signs in with its
      // registrar before the east arch. Anyone else rides the post coach from Sindr. Its residents resume there.
      const town = homeTownByZone(this.world.zone);
      if (town && home !== town.zone) {
        const native = homeTownOf(getRising(who.accountId)?.element)?.zone === town.zone;
        if (!native || home || leftByCoach(who.accountId, town.zone) || getMission(who.accountId).flags.mission_1_complete) throw new Error(`Take the post coach from Sindr's East Gate to reach ${town.name}`);
      }
      if ((this.world.zone === 'sindr' || nationalRegion(this.world.zone) || outlyingField(this.world.zone)) && isHomeZone(home)) throw new Error(`Resume in ${home}`);
    }
    if (outlyingField(this.world.zone)) {
      if (isGuest(who.accountId)) throw new Error('Sign in to walk out to the fields');
      if (residenceOf(who.accountId)?.town === 'chromara') throw new Error('Resume in chromara');
    }
    if (this.world.zone === BOSS_ZONE) {
      if (isGuest(who.accountId)) throw new Error('Sign in to fight in the Hollow');
      if (!bossAwake(readBar())) throw new Error('The road gate is shut: nothing stirs in the Hollow now');
      if (!holdsHollowPass(who.accountId)) throw new Error("The Hollow is reached from Chromara's road gate");
    }
    if (this.world.zone === 'chromara' && isGuest(who.accountId)) throw new Error("Sign in and take the coach from Sindr's East Gate to reach Chromara");
    if (nationalRegion(this.world.zone)) {
      // A guest plays the region they arrive in; crossing to another takes a sign-in.
      if (isGuest(who.accountId)) {
        if (options?.handoff !== undefined || this.world.zone !== SPAWN_REGION) throw new Error('Sign in to enter the nation');
      } else if (options?.handoff !== undefined) {
        if (!crossings.accepts(options.handoff, who.accountId, this.world.zone, this.now())) throw new Error('Crossing expired or refused');
      } else {
        if (nationalAccounts.has(who.accountId)) throw new Error('This account is already in the nation');
        const resume = resumeOf(who.accountId)?.zone ?? SPAWN_REGION;
        if (this.world.zone !== resume) throw new Error(`Resume in ${resume}`);
      }
    }
    return who;
  }

  override onJoin(client: Client, options: unknown, who: Identity): void {
    if (!isGuest(who.accountId)) {
      const stop = zama()?.indexer.listen(who.accountId, (news) => client.send('chain', news));
      if (stop) this.chainNews.set(client.sessionId, stop);
    }
    const region = nationalRegion(this.world.zone);
    const token = options && typeof options === 'object' ? (options as Record<string, unknown>).handoff : undefined;
    let player: ServerPlayer;
    let position: { x: number; y: number; z: number };
    if (region && token !== undefined) {
      const transfer = crossings.consume(token, who.accountId, this.world.zone, this.now());
      player = transfer.player;
      transfer.target = this;
      transfer.targetClient = client;
      this.incoming.set(client.sessionId, transfer);
      position = networkPosition(region.id, persistentPosition(player.region!.id, player));
    } else {
      if (region && nationalAccounts.has(who.accountId)) throw new Error('This account is already in the nation');
      const saved = region ? resumeOf(who.accountId) : undefined;
      if (region && this.world.zone !== (saved?.zone ?? SPAWN_REGION)) throw new Error(`Resume in ${saved?.zone ?? SPAWN_REGION}`);
      if (region && saved) {
        player = new ServerPlayer(client.sessionId, who, this.world.layout.respawn, this.now());
        player.enterRegion(region, networkPosition(region.id, saved.position), this.now());
        this.world.players.set(client.sessionId, player);
      } else {
        player = this.world.join(client.sessionId, who, this.now());
      }
      // Stepping down from the coach in the old town room: at Sindr's coach stop.
      const arriving = this.world.zone === 'sindr' && !isGuest(who.accountId) ? residenceOf(who.accountId) : null;
      if (arriving?.town === 'sindr') {
        const stop = COACH_STOPS.sindr.alight;
        player.x = stop.x; player.z = stop.z; player.facing = stop.facing;
        player.history.clear(); player.history.push(this.now(), player.x, player.z, player.facing, player.y);
        player.allowWarp(0);
        unsettle(who.accountId);
      }
      // Back up the causeway from the Hollow: inside Chromara's road gate. Down it: at the causeway's foot.
      const stand = (at: { x: number; z: number; facing: number }): void => {
        player.x = at.x; player.z = at.z; player.facing = at.facing;
        player.history.clear(); player.history.push(this.now(), player.x, player.z, player.facing, player.y);
        player.allowWarp(0);
      };
      if (this.world.zone === 'chromara' && !isGuest(who.accountId) && takeReturn(who.accountId)) stand(HOLLOW_GATE.inside);
      // A home town: a newcomer of its nation lives there from now on; one off the post coach stands by it.
      if (isHomeZone(this.world.zone) && !isGuest(who.accountId)) {
        if (residenceOf(who.accountId)?.town !== this.world.zone) settle(who.accountId, this.world.zone, '');
        if (takeCoachArrival(who.accountId, this.world.zone)) stand(COACH_STOPS[this.world.zone].alight);
      }
      if (this.world.zone === BOSS_ZONE) stand(HOLLOW.entry);
      // Out along the field road: at the field's gate. Back from it: inside Sindr's East Gate by the road post.
      const field = outlyingField(this.world.zone);
      if (field) stand(field.entry);
      if (this.world.zone === 'sindr' && !isGuest(who.accountId) && takeFieldReturn(who.accountId)) {
        const road = LAND_FIELDS.IGNIS!.road;
        stand({ x: road.x, z: road.z + 2, facing: -Math.PI / 2 });
      }
      // On foot from the next place over: at the same world point they stepped over the edge.
      const walked = this.arriveOnFoot(who.accountId, player, stand);
      const gate = !isGuest(who.accountId) && !arriving && !walked ? missionGateCheckpoint(who.accountId, undefined, this.world.zone) : null;
      if (gate && (region || this.world.zone === 'sindr' || isHomeZone(this.world.zone))) {
        const checkpoint = roomPosition(this.world.zone, gate);
        if (region) player.enterRegion(region, checkpoint, this.now());
        else {
          player.x = checkpoint.x; player.y = checkpoint.y; player.z = checkpoint.z;
          player.history.clear(); player.history.push(this.now(), player.x, player.z, player.facing, player.y);
          player.allowWarp(0);
        }
      }
      position = { x: player.x, y: player.y, z: player.z };
      if (region) {
        nationalAccounts.set(who.accountId, player);
        player.lit = litShrinesOf(who.accountId);
        rememberNationalPosition(who.accountId, region.id, player);
      }
      if (!isGuest(who.accountId)) enterRoom(who.accountId);
    }
    // The line short of Sindr's West Gate holds an unregistered newcomer back; a home town has no such line.
    if (!isGuest(player.accountId)) player.arrivalRegistered = isHomeZone(this.world.zone) || missionSnapshot(player.accountId).state.flags.mission_1_complete;
    client.send('welcome', { you: client.sessionId, t: this.now(), zone: this.world.zone, element: player.element, role: player.role, vakna: player.vakna, tier: player.tier, outfit: player.outfit, position, ...(region ? { origin: region.origin, overlap: REGION_OVERLAP } : {}) });
    if (region) client.send('shrines', { lit: [...player.lit] });
    client.send('clock', { minute: this.clockMinute, speed: this.clockSpeed });
    if (!this.incoming.has(client.sessionId)) {
      client.send('snap', this.world.snapshot(this.now()));
      this.pay(this.economy.join(client.sessionId));
    }
    this.pay(this.boss?.view(client.sessionId) ?? []);
  }

  /**
   * Puts a player at a shrine's wake spot: in this region at once; in another, the account is set to resume
   * there and the browser rejoins that region's room, as on a return visit.
   */
  private moveToShrine(client: Client, p: ServerPlayer, shrine: Shrine): void {
    const global = { x: shrine.wake.x, y: shrine.y, z: shrine.wake.z };
    const local = networkPosition(this.world.zone, global);
    if (p.region && regionContains(p.region, local)) {
      p.enterRegion(p.region, local, this.now());
      p.facing = shrine.wake.facing;
      rememberNationalPosition(p.accountId, p.region.id, p);
      client.send('revived', { x: local.x, y: local.y, z: local.z, facing: shrine.wake.facing, shrine: shrine.id });
      return;
    }
    this.detach(client.sessionId);
    const zone = resumeAt(p.accountId, global);
    client.send('shrine_jump', { zone, shrine: shrine.id });
  }

  /**
   * Boards the coach. The economy judges the boarding, has the East Gate's watch look the rider over when they
   * leave Sindr and takes the fare; the room then lets them go and tells the browser which room to join: Chromara,
   * or on the way back the zone they came from, set to stand them at Sindr's coach stop.
   */
  private rideCoach(client: Client, to?: unknown): void {
    const p = this.world.players.get(client.sessionId);
    const { events, ride } = this.economy.boardCoach(client.sessionId, to);
    this.pay(events);
    if (!p || !ride) return;
    let zone: string;
    // To the capital or a home town: they live there until they ride back.
    if (ride.to === 'chromara' || isHomeZone(ride.to)) {
      settle(p.accountId, ride.to, this.world.zone);
      if (isHomeZone(ride.to)) markCoachArrival(p.accountId, ride.to);
      zone = ride.to;
    } else if (isGuest(p.accountId)) {
      // A guest newcomer off their home town's post coach: Sindr holds no record of them until the registrar.
      zone = 'sindr';
    } else {
      const from = residenceOf(p.accountId)?.fromZone ?? '';
      const stop = COACH_STOPS.sindr.alight;
      if (from === 'sindr') {
        settle(p.accountId, 'sindr', this.world.zone);
        zone = 'sindr';
      } else {
        unsettle(p.accountId);
        zone = resumeAt(p.accountId, toGlobal({ x: stop.x, y: 0, z: stop.z }, LEGACY_SINDR_ORIGIN)) ?? 'sindr';
      }
    }
    this.detach(client.sessionId);
    client.send('coach_depart', { to: ride.to, zone, fare: ride.fare, stop: COACH_STOPS[ride.to].name });
  }

  /**
   * Over the edge of this place on foot. The room works out from where it has the walker which place they have
   * crossed into, lets them go, and tells the browser which room to join: the open world, IGNIS's region at that
   * point, the Edict Quarter (where they now live, as by coach) or a home town. The next room stands them at the
   * same world point.
   */
  private walkOut(client: Client, asked?: unknown): void {
    const p = this.world.players.get(client.sessionId);
    if (!p) return;
    const refuse = (error: string): void => { client.send('walk_refused', { error }); };
    const from = sceneOfRoom(this.world.zone);
    const at = roomToWorld(this.world.zone, p);
    if (!from || !at) return refuse('No road leads on from here');
    const guest = isGuest(p.accountId);
    const story = guest ? null : getMission(p.accountId);
    const check = walkCheck(from, at, asked, {
      alive: p.alive, inFight: p.inFight, guest,
      registered: !!story?.flags.mission_1_complete,
      huntersWatching: !!story?.flags.chromara_lead && !story.flags.hunters_survived,
    });
    if (!check.ok) return refuse(check.error);
    const facing = p.facing, account = p.accountId, came = this.world.zone;
    this.detach(client.sessionId);
    let zone: string;
    if (check.to === 'wilds') {
      unsettle(account);
      setWildsResume(account, at, facing);
      grantWalk(account, WILDS, at, facing);
      zone = WILDS;
    } else if (check.to === 'sindr') {
      clearWildsResume(account);
      unsettle(account);
      zone = resumeAt(account, worldToIgnis(at)) ?? 'sindr';
    } else {
      clearWildsResume(account);
      settle(account, check.to, came);
      grantWalk(account, check.to, at, facing);
      zone = check.to;
    }
    client.send('walk_depart', { zone, scene: check.to, at, facing });
  }

  /** Stands a walker who came over the edge on foot where they crossed; true when they did. */
  private arriveOnFoot(account: string, player: ServerPlayer, stand: (at: { x: number; z: number; facing: number }) => void): boolean {
    if (isGuest(account)) return false;
    const zone = this.world.zone;
    if (zone === WILDS) {
      const walked = takeWalk(account, WILDS);
      const at = walked?.at ?? wildsResumeOf(account);
      if (!at) return false;
      const facing = walked?.facing ?? (at as { facing?: number }).facing ?? 0;
      stand({ x: at.x, z: at.z, facing });
      player.y = at.y;
      player.wildsWake = { x: at.x, y: at.y, z: at.z };
      return true;
    }
    if (zone !== 'chromara' && !isHomeZone(zone)) return false;
    const walked = takeWalk(account, zone);
    if (!walked) return false;
    const local = worldToTown(zone as 'chromara', walked.at);
    stand({ x: local.x, z: local.z, facing: walked.facing });
    player.y = local.y;
    // Mission 2: reaching the capital with the invitation, on foot as well as by coach.
    if (zone === 'chromara') {
      const db = getDatabase();
      const story = getMission(account, db);
      if (story.flags.hunters_survived && !story.flags.reached_chromara) saveMission(account, advanceMission(story, 'reach_chromara', false), db);
    }
    return true;
  }

  /** Down Chromara's road gate into the Hollow, while the boss is up. The browser then joins a copy of the arena. */
  private toHollow(client: Client): void {
    const p = this.world.players.get(client.sessionId);
    if (!p || this.world.zone !== 'chromara') return;
    const refuse = (error: string): void => { client.send('hollow_refused', { error }); };
    if (isGuest(p.accountId)) return refuse('Sign in to fight in the Hollow');
    if (!p.alive) return refuse('You cannot go down like this');
    if (Math.hypot(p.x - HOLLOW_GATE.x, p.z - HOLLOW_GATE.z) > HOLLOW_GATE.reach + 1) return refuse('Stand at the road gate');
    if (!bossAwake(readBar())) return refuse('The road gate is shut: nothing stirs in the Hollow now');
    grantHollowPass(p.accountId);
    this.detach(client.sessionId);
    client.send('hollow_depart', { zone: BOSS_ZONE });
  }

  /** Out of Sindr along the field road to the Ashfield. The browser then joins the field's room. */
  private toField(client: Client): void {
    const p = this.world.players.get(client.sessionId);
    if (!p) return;
    const refuse = (error: string): void => { client.send('field_refused', { error }); };
    const town = townPosition(this.world.zone, p);
    // A home town's field lies in its own land, through a gate: no field road to ride.
    const field = Object.values(LAND_FIELDS).find((f) => f!.town === town.zone && !fieldInTown(f!));
    if (!field) return refuse('No field road leads out of here');
    if (isGuest(p.accountId)) return refuse('Sign in to walk out to the fields');
    if (!p.alive) return refuse('You cannot travel now');
    if (p.inFight) return refuse('Finish your fight first');
    if (!nearSpot(field.road, town.x, town.z)) return refuse('Walk to the field road post by the East Gate');
    setOutToField(p.accountId, this.world.zone);
    this.detach(client.sessionId);
    client.send('field_depart', { zone: field.zone });
  }

  /** Back from a field: to the room the traveller came from, at the road post inside Sindr's East Gate. */
  private fromField(client: Client): void {
    const p = this.world.players.get(client.sessionId);
    const field = outlyingField(this.world.zone);
    if (!p || !field) return;
    if (!nearSpot(field.exit, p.x, p.z)) { client.send('field_refused', { error: 'Walk back to the field gate' }); return; }
    const from = homeFromField(p.accountId);
    const road = field.road;
    const zone = from && from !== field.town
      ? resumeAt(p.accountId, toGlobal({ x: road.x, y: 0, z: road.z + 2 }, LEGACY_SINDR_ORIGIN)) ?? field.town
      : field.town;
    this.detach(client.sessionId);
    client.send('field_depart', { zone });
  }

  /** Back up the causeway: the browser rejoins Chromara and stands inside its road gate. */
  private toChromara(id: string): void {
    const client = this.clients.find((c) => c.sessionId === id);
    const p = this.world.players.get(id);
    if (p && !isGuest(p.accountId)) { returnFromHollow(p.accountId); spendHollowPass(p.accountId); }
    this.detach(id);
    client?.send('hollow_depart', { zone: 'chromara' });
  }

  override onLeave(client: Client): void {
    this.chainNews.get(client.sessionId)?.();
    this.chainNews.delete(client.sessionId);
    const outgoing = this.outgoing.get(client.sessionId);
    if (outgoing?.state === 'committed') outgoing.finish();
    else outgoing?.rollback();
    const incoming = this.incoming.get(client.sessionId);
    incoming?.rollback();
    this.detach(client.sessionId);
  }

  private detach(id: string): void {
    const p = this.world.players.get(id);
    this.pay(this.economy.leave(id));
    this.pay(this.forge?.leave(id) ?? []);
    this.land?.leave(id);
    if (p && !isGuest(p.accountId)) leaveRoom(p.accountId);
    if (p?.region) rememberNationalPosition(p.accountId, p.region.id, p);
    // Out in the open world, they come back where they left it.
    if (p && this.world.zone === WILDS && !isGuest(p.accountId) && wildsResumeOf(p.accountId)) setWildsResume(p.accountId, p, p.facing);
    this.world.leave(id);
    this.broadcast('left', { id });
    // During transfer the account stays reserved even while neither room is mutating it.
    if (p && nationalAccounts.get(p.accountId) === p
      && ![...this.outgoing.values(), ...this.incoming.values()].some(t => t.player === p)) {
      nationalAccounts.delete(p.accountId);
    }
  }

  override onDispose(): void {
    this.disposed = true;
    this.world.dispose();
    for (const transfer of this.outgoing.values()) transfer.rollback();
    for (const transfer of this.incoming.values()) transfer.rollback();
    for (const p of this.world.players.values()) {
      if (p.region) rememberNationalPosition(p.accountId, p.region.id, p);
      if (nationalAccounts.get(p.accountId) === p) nationalAccounts.delete(p.accountId);
    }
    this.outlaws?.despawn(this.world);
    this.deserters?.despawn(this.world);
    this.streetChallenges?.despawn(this.world);
    this.sparringYard?.despawn(this.world);
    this.roadEncounters?.despawn(this.world);
    this.economy.dispose();
    this.boss?.dispose();
    closeZone(this.world.zone);
  }

  /**
   * Puts on or takes off armour. The piece must be the player's own, so the account is read from
   * the room, never from the message; everyone else sees the new outfit in the next snapshot.
   */
  private wear(client: Client, message: unknown): void {
    const p = this.world.players.get(client.sessionId);
    if (!p) return;
    const raw = (message as { item?: unknown } | null | undefined)?.item ?? null;
    const item = raw === null ? null : typeof raw === 'string' ? raw.slice(0, 64) : undefined;
    if (item === undefined) {
      client.send('outfit', { error: 'invalid_input' });
      return;
    }
    try {
      if (isGuest(p.accountId)) throw new Error('Sign in to wear armour');
      p.dress(item === null ? takeOffArmour({ accountId: p.accountId }) : wearArmour({ accountId: p.accountId, itemId: item }));
    } catch (err) {
      client.send('outfit', { error: err instanceof Error ? err.message : 'Refused' });
      return;
    }
    client.send('outfit', { item: p.worn, outfit: p.outfit, armour: p.armour });
  }

  /** Sends money events to the one player they concern, or to everyone. */
  private pay(events: EconEvent[]): void {
    const asker = this.asking ? this.world?.players.get(this.asking.sessionId)?.accountId : undefined;
    const found = this.asking ? peekChainShort() : null;
    // Only the player whose wallet is short is asked to pay (in a trade the other may have sent the message).
    const short = found && (!found.accountId || found.accountId === asker) ? found : null;
    for (const ev of events) {
      // Only the refusal that is this shortfall asks for coin: a shortfall caught and handled while the handler
      // refused for another reason asks for nothing.
      if (short && this.asking && ev.to === this.asking.sessionId && ev.body && typeof ev.body === 'object' && 'error' in ev.body
        && (ev.body as { error?: unknown }).error === short.message) {
        ev.body = { ...ev.body, pay: short.owed, retry: { type: this.asking.type, message: this.asking.message } };
      }
      if (ev.to !== undefined) this.clients.find(c => c.sessionId === ev.to)?.send(ev.type, ev.body);
      else this.broadcast(ev.type, ev.body);
    }
  }

  /** Sends world events to the one player they concern, or to everyone. */
  private deliver(events: WorldEvent[]): void {
    for (const ev of events) {
      // A fall the room saw drops what the player carries where the room has them, held for whoever caused it.
      if (ev.type === 'fell') {
        // Knocked out in the Hollow: back at the causeway after a short wait, having lost nothing.
        if (this.boss) this.boss.fell(ev.to);
        else {
          this.pay(this.forge?.fell(ev.to) ?? []);
          this.pay(this.economy.death(ev.to, ev.by));
        }
      }
      if (ev.type === 'kit_wear') {
        this.pay(this.forge?.wear(ev.to, ev.part) ?? []);
        continue;
      }
      // A shrine in another region: the player is moved there instead of standing up here.
      if (ev.type === 'wake_away') {
        const c = this.clients.find(x => x.sessionId === ev.to);
        const p = this.world.players.get(ev.to);
        const shrine = shrineById(ev.shrine);
        if (c && p && shrine) this.moveToShrine(c, p, shrine);
        continue;
      }
      const { type, ...body } = ev;
      if ('to' in ev) {
        const { to, ...rest } = body as typeof body & { to: string };
        this.clients.find(c => c.sessionId === ev.to)?.send(type, rest);
      } else {
        this.broadcast(type, body);
      }
    }
  }
}
