import type { DatabaseSync } from 'node:sqlite';
import {
  bossElement, counterOf, elementScale, FLOOD_AQUES_BONUS, GALE_THROW, HOLLOW, isBendMove, nextShift, overThePit,
  PHASE_HAZARDS, RIVAL_GUILD, RIVAL_GUILD_ACCOUNT_ID, rivalStances, type Element, type PhaseHazard,
} from '@elements/shared';
import { getDatabase } from '../db.js';
import type { BossBar, BossFall } from '../economy/worldBossService.js';
import { bossAwake, bossNow, bossWindow, claimRivals, closeHollow, hitBoss, hollowCopies, openHollow, readBar, worldFighters } from './boss-hub.js';
import { ServerBoss, ServerRival } from './boss.js';
import { isGuest } from './money.js';
import type { EconEvent } from './zone-economy.js';
import type { ServerPlayer, WorldEvent, ZoneWorld } from './world.js';

/** Seconds the Hollow stays open after it sinks, before the road takes everyone back to Chromara. */
export const HOLLOW_CLOSE_GRACE = 20;
/** How often each fighter hears the bar. */
const STATE_EVERY = 0.5;
/** How often the bar is read again from the store, for blows landed in other copies. */
const READ_EVERY = 1;

export interface HazardSpot { x: number; z: number; r: number }
interface HazardState { kind: PhaseHazard['kind']; phase: 'calm' | 'warn' | 'active'; t: number; spots: HazardSpot[] }

let copies = 0;

/**
 * One copy of the Hollow: the boss's body here, the rival guild if this copy hosts them, the phase's hazards, and
 * the knock-outs. Blows on the boss are judged by the world and counted on the one bar through the hub.
 */
export class ZoneBoss {
  readonly id = `hollow-${++copies}`;
  readonly boss: ServerBoss;
  readonly rivals: ServerRival[] = [];
  private bar: BossBar;
  private awake = false;
  private sinceRead = 0;
  private sinceState = STATE_EVERY;
  private hazard: HazardState = { kind: 'burning', phase: 'calm', t: 0, spots: [] };
  private untilHazard = 6;
  private closingFor = -1;
  /** Burning damage owed but under a whole point, by session. */
  private readonly embers = new Map<string, number>();
  private readonly queued: EconEvent[] = [];
  private readonly mine = new Map<string, number>();

  constructor(
    private readonly world: ZoneWorld,
    private readonly purse: (id: string) => EconEvent[],
    private readonly db: DatabaseSync = getDatabase(),
    private readonly rand: () => number = Math.random,
  ) {
    this.boss = new ServerBoss(rand);
    this.bar = readBar(db);
    this.world.enemies.set(this.boss.id, this.boss);
    this.world.onBossHit = (p, _boss, damage, move) => this.blow(p, damage, move);
    openHollow({ id: this.id, fighters: () => this.world.players.size, fallen: (fall) => this.fallen(fall) });
    this.sync();
  }

  get element(): Element { return bossElement(bossNow()); }
  get flooded(): boolean { return this.hazard.kind === 'flood' && this.hazard.phase === 'active'; }
  /** Whether a fighter may come down the causeway now. */
  get open(): boolean { return this.awake; }

  private sync(): void {
    this.awake = bossAwake(this.bar);
    this.boss.sync(this.bar, this.element, this.awake);
  }

  /** A player's blow the world judged: scaled by element and flood, then counted on the bar. */
  private blow(p: ServerPlayer, damage: number, move: string): { dealt: number; events: WorldEvent[] } {
    if (!this.awake || isGuest(p.accountId)) return { dealt: 0, events: [] };
    const bend = isBendMove(move) && !p.hush;
    let scaled = damage * elementScale(bend ? p.element : null, this.element);
    if (this.flooded && p.element === 'AQUES') scaled *= FLOOD_AQUES_BONUS;
    this.boss.provoke(p.id);
    const struck = hitBoss(p.accountId, scaled, this.db);
    // A felling blow has already been paid and the tally cleared for the next rising; it starts nobody's new count.
    if (!struck.fall) {
      this.mine.set(p.accountId, (this.mine.get(p.accountId) ?? 0) + struck.dealt);
      this.bar = struck.bar; this.sync();
    }
    return { dealt: struck.dealt, events: [] };
  }

  /** It fell, in this copy or another: tell everyone here, and pay those owed. */
  private fallen(fall: BossFall): void {
    this.bar = fall.next;
    this.sync();
    const rival = fall.finalBlow === RIVAL_GUILD_ACCOUNT_ID;
    for (const p of this.world.players.values()) {
      const mine = fall.payouts.find((x) => x.account === p.accountId);
      this.queued.push({ to: p.id, type: 'boss_fell', body: {
        generation: fall.generation, purse: fall.purse, rival, you: fall.finalBlow === p.accountId,
        guild: RIVAL_GUILD.name, blowGuild: fall.guild, reward: mine?.amount ?? 0, damage: mine?.damage ?? 0,
      } });
      if (mine) this.queued.push(...this.purse(p.id));
    }
    this.mine.clear();
  }

  /** What the boss looks like to one fighter now. */
  view(id: string): EconEvent[] {
    const p = this.world.players.get(id);
    if (!p) return [];
    const now = bossNow();
    const w = bossWindow(now);
    const element = this.element;
    return [{ to: id, type: 'boss', body: {
      hp: Math.ceil(this.bar.hp), max: this.bar.maxHp, generation: this.bar.generation, element, counter: counterOf(element),
      awake: this.awake, risen: w.risen, opensAt: w.opensAt, closesAt: w.closesAt, shift: nextShift(now),
      fighters: worldFighters(), copies: hollowCopies(), here: this.world.players.size,
      mine: Math.round(this.mine.get(p.accountId) ?? 0),
      hazard: { kind: this.hazard.kind, phase: this.hazard.phase, spots: this.hazard.spots, left: this.hazardLeft() },
      move: this.boss.move, rivals: this.rivals.map((r) => ({ id: r.id, name: r.member.name, element: r.member.element, stance: r.stance })),
      closing: this.closingFor >= 0 ? Math.max(0, HOLLOW_CLOSE_GRACE - this.closingFor) : null,
    } }];
  }

  private hazardLeft(): number {
    const hz = PHASE_HAZARDS[this.element];
    return Math.max(0, (this.hazard.phase === 'warn' ? hz.warn : this.hazard.phase === 'active' ? hz.lasts : 0) - this.hazard.t);
  }

  /** A fighter knocked out in the Hollow stands at the causeway after the wait, having lost nothing. */
  fell(id: string): void {
    const p = this.world.players.get(id);
    if (p && !p.alive) p.downFor = HOLLOW.knockedOut;
  }

  /**
   * One tick. Returns the world's events (harm from hazards and the pit), messages for the room to pay out, and the
   * sessions the road must take back to Chromara because it has sunk.
   */
  step(dt: number, now: number): { world: WorldEvent[]; econ: EconEvent[]; evict: string[] } {
    const events: WorldEvent[] = [];
    const evict: string[] = [];
    this.sinceRead += dt;
    if (this.sinceRead >= READ_EVERY) { this.sinceRead = 0; this.bar = readBar(this.db); }
    this.sync();
    this.rivalsStep(dt, now);
    if (this.awake) this.hazardStep(dt, events);
    else this.clearHazard();
    // The earth phase's pillars stand solid in the room's world while they stand (nothing walks through them).
    this.world.fight.raisePillars(this.boss.pillars);
    // Whoever the boss's blow caught among the rival guild goes down a while.
    const landed = this.boss.landed;
    this.boss.landed = null;
    if (landed) {
      for (const r of this.rivals) {
        const d = Math.hypot(r.x - this.boss.x, r.z - this.boss.z);
        const off = Math.abs(Math.atan2(Math.sin(Math.atan2(r.x - this.boss.x, r.z - this.boss.z) - landed.facing), Math.cos(Math.atan2(r.x - this.boss.x, r.z - this.boss.z) - landed.facing)));
        if (landed.move === 'slam' ? d <= 8 + this.boss.tune.radius : d <= 13 + this.boss.tune.radius && off <= 1) r.knock();
      }
    }
    // Off the ledge and into the pit: knocked out, back at the causeway after the wait, nothing lost.
    for (const p of this.world.players.values()) {
      if (p.alive && overThePit(p.x, p.z) && p.y < -4) {
        p.hp = 0;
        p.downFor = HOLLOW.knockedOut;
        events.push({ type: 'fell', to: p.id, x: p.x, z: p.z, by: { id: 'pit', kind: 'pit' } });
      }
    }
    if (!this.awake && this.world.players.size > 0) {
      if (this.closingFor < 0) {
        this.closingFor = 0;
        for (const p of this.world.players.values()) this.queued.push({ to: p.id, type: 'boss_sinks', body: { grace: HOLLOW_CLOSE_GRACE } });
      }
      this.closingFor += dt;
      if (this.closingFor >= HOLLOW_CLOSE_GRACE) evict.push(...this.world.players.keys());
    } else if (this.awake) this.closingFor = -1;
    this.sinceState += dt;
    if (this.sinceState >= STATE_EVERY) {
      this.sinceState = 0;
      for (const id of this.world.players.keys()) this.queued.push(...this.view(id));
    }
    return { world: events, econ: this.queued.splice(0), evict };
  }

  /** The rival guild: here when this copy hosts them and it is up; they choose their stance by rule and strike. */
  private rivalsStep(dt: number, now: number): void {
    const host = this.awake && this.world.players.size > 0 && claimRivals(this.id);
    if (!host) {
      for (const r of this.rivals) this.world.enemies.delete(r.id);
      this.rivals.length = 0;
      return;
    }
    if (this.rivals.length === 0) {
      RIVAL_GUILD.members.forEach((m, i) => {
        const r = new ServerRival(m, i, this.rand);
        this.rivals.push(r);
        this.world.enemies.set(r.id, r);
      });
    }
    const stances = rivalStances(this.element, this.bar.hp / Math.max(1, this.bar.maxHp));
    for (const r of this.rivals) {
      r.stance = stances[r.id] ?? 'support';
      if (!r.advance(dt, now) || !this.awake) continue;
      let dmg = RIVAL_GUILD.blow * elementScale(r.member.element, this.element);
      if (this.flooded && r.member.element === 'AQUES') dmg *= FLOOD_AQUES_BONUS;
      const struck = hitBoss(RIVAL_GUILD_ACCOUNT_ID, dmg, this.db);
      if (!struck.fall) this.bar = struck.bar;
      this.sync();
      if (!this.awake) break;
    }
  }

  private clearHazard(): void {
    this.hazard = { kind: PHASE_HAZARDS[this.element].kind, phase: 'calm', t: 0, spots: [] };
    this.boss.pillars = [];
    this.untilHazard = 6;
  }

  /** Spots under a few fighters, a little off where they stand so a step aside clears them. */
  private spotsAt(n: number, r: number): HazardSpot[] {
    const alive = [...this.world.players.values()].filter((p) => p.alive && !overThePit(p.x, p.z));
    const picked: HazardSpot[] = [];
    for (const p of alive.sort(() => this.rand() - 0.5).slice(0, n)) {
      const a = this.rand() * Math.PI * 2, off = this.rand() * 1.2;
      picked.push({ x: round(p.x + Math.sin(a) * off), z: round(p.z + Math.cos(a) * off), r });
    }
    return picked;
  }

  private hazardStep(dt: number, events: WorldEvent[]): void {
    const hz = PHASE_HAZARDS[this.element];
    if (this.hazard.kind !== hz.kind) this.clearHazard();
    // Read it after the swap: a new phase starts its own hazard, calm.
    const h = this.hazard;
    h.t += dt;
    if (h.phase === 'calm') {
      this.untilHazard -= dt;
      if (this.untilHazard > 0 || this.world.players.size === 0) return;
      h.phase = 'warn'; h.t = 0;
      h.spots = hz.kind === 'burning' ? this.spotsAt(3, hz.radius) : hz.kind === 'stone' ? this.spotsAt(4, hz.radius) : [];
      return;
    }
    if (h.phase === 'warn') {
      if (h.t < hz.warn) return;
      h.phase = 'active'; h.t = 0;
      if (hz.kind === 'stone') {
        // The stone rises under whoever did not step off: it hurts and throws them; then it stands as cover.
        for (const p of this.world.players.values()) {
          const spot = h.spots.find((s) => Math.hypot(p.x - s.x, p.z - s.z) <= s.r);
          if (!spot || !p.alive) continue;
          this.harm(p, hz.damage, events);
          this.shove(p, p.x - spot.x, p.z - spot.z, spot.r + 1.5);
        }
        this.boss.pillars = h.spots.map((s) => ({ x: s.x, z: s.z, r: s.r * 0.8 }));
      }
      if (hz.kind === 'gale') {
        for (const p of this.world.players.values()) if (p.alive) this.shove(p, p.x - this.boss.x, p.z - this.boss.z, GALE_THROW);
      }
      return;
    }
    // Active.
    if (hz.kind === 'burning') {
      for (const p of this.world.players.values()) {
        if (!p.alive || !h.spots.some((s) => Math.hypot(p.x - s.x, p.z - s.z) <= s.r)) continue;
        const owed = (this.embers.get(p.id) ?? 0) + hz.damage * dt;
        const whole = Math.floor(owed);
        this.embers.set(p.id, owed - whole);
        if (whole > 0) this.harm(p, whole, events);
      }
    }
    if (h.t >= hz.lasts) {
      h.phase = 'calm'; h.t = 0; h.spots = [];
      this.boss.pillars = [];
      this.untilHazard = hz.every;
    }
  }

  private harm(p: ServerPlayer, d: number, events: WorldEvent[]): void {
    const wasUp = p.alive;
    const dealt = p.scorch(d);
    if (dealt <= 0) return;
    events.push({ type: 'hurt', to: p.id, by: 'world_boss', d: dealt, hp: p.hp, max: p.maxHp });
    if (wasUp && !p.alive) events.push({ type: 'fell', to: p.id, x: p.x, z: p.z, by: { id: 'world_boss', kind: 'boss' } });
  }

  /** Throws a fighter `dist` metres along (dx, dz). Their browser moves them; the room lets the jump through. */
  private shove(p: ServerPlayer, dx: number, dz: number, dist: number): void {
    const len = Math.hypot(dx, dz) || 1;
    p.allowWarp(1.5);
    this.queued.push({ to: p.id, type: 'boss_shove', body: { dx: round((dx / len) * dist), dz: round((dz / len) * dist) } });
  }

  dispose(): void {
    for (const r of this.rivals) this.world.enemies.delete(r.id);
    this.rivals.length = 0;
    closeHollow(this.id);
  }
}

const round = (n: number): number => Math.round(n * 100) / 100;
