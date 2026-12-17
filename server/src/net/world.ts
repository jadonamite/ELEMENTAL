import { townPosition } from '../story/missionEncounter.js';
import { BendMeter, FIRST_SHRINE, isBendMove, MarkBook, wakeShrine, withinLocalBounds } from '@elements/shared';
import { withinWorld } from './walk.js';
import { ServerBoss } from './boss.js';
import type { ActionState, Element, Weapon } from '@elements/shared';
import { armourOf, outfitOf, isForgedItem, GEAR_BLOWS, RELIC_HITS, standClear, Stamina, actStaminaCost, moveStaminaCost, MOVE_IDS, type MoveId, type StaminaTuning } from '@elements/shared';
import { armour, balance, rules } from './balance.js';
import { BEAST_BODIES, ServerEnemy, surge, type BeastKind, type Strike } from './enemies.js';
import { PoseHistory } from './history.js';
import { judgeHit, parseHit, REWIND_LIMIT, type Attacker, type HitClaim } from './hit-check.js';
import { reportKill, type KillReport } from './kill-hook.js';
import { layoutFor, type ZoneLayout } from './zones.js';
import { isPersonKind, Person, type PersonSpawn } from './people.js';
import { RoomFight } from './room-fight.js';
import type { TimedRobberEvent } from '@elements/shared/fight-sim';
import { nationalRegion, regionContains, networkPosition, persistentPosition, NATIONAL_SPAWN, SPAWN_REGION, type NationalRegion } from './coordinates.js';

/** Fastest a player can honestly cover ground, metres per second: a Lit sprint plus dash lunges. */
export const MAX_PLAYER_SPEED = 14;
/** Extra distance allowed per report for jitter and lunges, metres. */
const MOVE_SLACK = 1.5;

const staminaTune = balance.combat.stamina as StaminaTuning;
/** A move report older than this no longer counts as running, seconds. */
const RUN_REPORT_SECONDS = 0.5;
/** How often a player hears their own stamina when it changes, and at most how long between reports, seconds. */
const STAMINA_REPORT_SECONDS = 0.25;
const STAMINA_QUIET_SECONDS = 2;

/** Who a connection is, settled at join by the login check. Never taken from a message. */
export interface Identity {
  accountId: string;
  role: 'Shaper' | 'Hush';
  element: Element;
  /** Fighting tier from the stored rising; it decides which moves land. */
  tier?: number | undefined;
  /** Optional forced carry amount for testing. */
  forcedCarry?: number | undefined;
  /** The armour piece the account wears, from its stored character; null in rags. */
  worn?: string | null | undefined;
  /** Forged gear's look and armour, when the worn piece is forged (its numbers live on the piece). */
  forged?: { outfit: string; armour: number } | null | undefined;
  /** The relic in hand and what it adds to blows that land. */
  relic?: { item: string | null; might: number } | undefined;
  /** A Hush who awakened: still Hush at the forge, and bends their nation's element. */
  vakna?: boolean | undefined;
}

/** The tier every rising holds until trials raise or set it: every move but the strongest open. */
export const OPEN_TIER = 5;

export class ServerPlayer implements Attacker {
  id: string;
  readonly accountId: string;
  readonly role: 'Shaper' | 'Hush';
  readonly element: Element;
  readonly weapon: Weapon;
  readonly hush: boolean;
  /** A Hush who awakened: the forge still counts them Hush; in a fight they bend. */
  readonly vakna: boolean;
  tier: number;
  arrivalRegistered = true;
  readonly forcedCarry?: number | undefined;
  /** The armour piece worn; the outfit others draw and the armour blows must beat. */
  worn: string | null;
  /** The worn piece's look when it is forged: its numbers come from the piece, not the catalogue. */
  private forgedLook: { outfit: string; armour: number } | null = null;
  /** The relic in hand, and the share it adds to every blow that lands. */
  relic: string | null = null;
  might = 0;
  /** Blows taken in forged gear and landed with a relic since the last point of wear. */
  private blowsTaken = 0;
  private hitsLanded = 0;
  x: number;
  y = 0;
  z: number;
  vx = 0;
  vz = 0;
  facing = 0;
  clip = 'idle';
  rate = 1;
  guard = false;
  sampledAt: number;
  hp: number;
  readonly maxHp: number = balance.hero.maxHealth;
  /** Seconds until a fallen player stands again. */
  downFor = 0;
  /** Seconds left in which a move to the respawn point is accepted. */
  private warpWindow = 0;
  /** Server time of the last accepted move report. */
  private movedAt: number;
  transferUntil = 0;
  region: NationalRegion | null = null;
  /** In the open world: where the player came out onto it, where they wake if they fall there. */
  wildsWake: { x: number; y: number; z: number } | null = null;
  /** The room's own test of a reported position, where it is not IGNIS's regions or a town's few kilometres. */
  withinBounds: ((p: { x: number; y: number; z: number }) => boolean) | null = null;
  /** Shrines this player has lit (the first always); the room loads them on join. */
  lit = new Set<string>([FIRST_SHRINE]);
  readonly history = new PoseHistory(1.5);
  action: ActionState = rules.createActionState();
  swings = new Map<number, { at: number; move: string; struck: Set<string> }>();
  lastSwing = -1;
  readonly marks = new MarkBook<string>(rules.marks.seconds);
  /** The server's own combo meter and bending chains for this player: what makes a chained bend skip its cooldown. */
  readonly bend: BendMeter;
  /** The last blow takeStrike turned was parried (a raised guard just in time). */
  parried = false;
  /** Move reports refused for covering too much ground. */
  refusedMoves = 0;
  /** The server's own count of this player's stamina, from the actions it sees. */
  readonly stamina = new Stamina(staminaTune);
  /** Server time a paid dodge began; blows inside its window pass through. */
  dodgeAt = -Infinity;
  /** Server time the guard went up, for parries. */
  guardSince = -Infinity;
  /** A broken guard counts for nothing until this server time. */
  guardBrokenUntil = -Infinity;
  /** Drinking a potion: until this server time neither guard nor dodge keeps a blow off. */
  drinkingUntil = -Infinity;
  /** Whether the last move reports showed a run, and when that report came. */
  running = false;
  private ranAt = -Infinity;
  /** Any enemy has this player as its target: running costs full price. */
  inFight = false;
  /** Swing numbers already charged, and whether they were paid. */
  private readonly paid = new Map<number, boolean>();
  /** Last stamina sent to the player, and seconds since. */
  private staminaSent = { v: -1, w: false, quiet: Infinity, wait: 0 };

  constructor(id: string, who: Identity, spawn: { x: number; z: number }, now: number) {
    this.id = id;
    this.accountId = who.accountId;
    this.role = who.role;
    this.element = who.element;
    this.vakna = who.role === 'Hush' && !!who.vakna;
    this.hush = who.role === 'Hush' && !this.vakna;
    this.tier = who.tier ?? OPEN_TIER;
    this.forcedCarry = who.forcedCarry;
    this.worn = who.worn ?? null;
    this.forgedLook = this.worn && isForgedItem(this.worn) ? who.forged ?? null : null;
    this.relic = who.relic?.item ?? null;
    this.might = who.relic?.might ?? 0;
    this.weapon = !this.hush && who.element === 'AURA' ? 'staff' : 'sword';
    this.bend = new BendMeter(rules, { element: this.element, weapon: this.weapon, hush: this.hush });
    this.x = spawn.x;
    this.z = spawn.z;
    this.sampledAt = now;
    this.movedAt = now;
    this.hp = this.maxHp;
    this.history.push(now, this.x, this.z, this.facing, this.y);
    // The first report puts the player wherever the client loaded them.
    this.warpWindow = Infinity;
  }

  /** Change the frame without granting movement or resetting combat state. */
  enterRegion(region: NationalRegion, position: { x: number; y: number; z: number }, now: number): void {
    this.region = region;
    this.x = position.x;
    this.y = position.y;
    this.z = position.z;
    this.movedAt = now;
    this.sampledAt = now;
    this.warpWindow = 0;
    this.transferUntil = 0;
    this.history.clear();
    this.history.push(now, this.x, this.z, this.facing, this.y);
  }

  get alive(): boolean { return this.hp > 0; }

  /** Harm from the ground itself (a burning floor, a stone rising under them): no guard or dodge turns it. */
  scorch(damage: number): number {
    if (!this.alive || damage <= 0) return 0;
    const d = Math.min(this.hp, damage);
    this.hp -= d;
    if (this.hp === 0) this.downFor = balance.hero.respawnSeconds;
    return d;
  }

  /** The outfit this fighter draws in, from the armour worn. */
  get outfit(): string { return this.forgedLook ? this.forgedLook.outfit : outfitOf(armour, this.worn); }

  /** What the worn armour adds when a blow lands, in the combat rules' scale. */
  get armour(): number { return this.forgedLook ? this.forgedLook.armour : armourOf(armour, this.worn); }

  setWorn(itemId: string | null): void { this.worn = itemId; this.forgedLook = null; }

  /** Puts on what the books say is worn, forged gear included. */
  dress(look: { item: string | null; outfit: string; armour: number }): void {
    this.worn = look.item;
    this.forgedLook = look.item && isForgedItem(look.item) ? { outfit: look.outfit, armour: look.armour } : null;
  }

  /** Takes up a relic (or none) with what it adds. */
  hold(relic: { item: string | null; might: number }): void {
    this.relic = relic.item;
    this.might = relic.item ? relic.might : 0;
  }

  /** Counts a blow taken in forged gear; true when the gear loses a point. */
  gearTookBlow(): boolean {
    if (!this.forgedLook || ++this.blowsTaken < GEAR_BLOWS) return false;
    this.blowsTaken = 0;
    return true;
  }

  /** Counts a blow landed with a relic; true when the relic loses a point. */
  relicLanded(): boolean {
    if (!this.relic || ++this.hitsLanded < RELIC_HITS) return false;
    this.hitsLanded = 0;
    return true;
  }

  /** Opens a short window in which the next report may land anywhere (spawn, respawn). */
  allowWarp(seconds = 3): void { if (!this.region) this.warpWindow = seconds; }

  /** Test-only, behind testWarpAllowed() on the caller side: the next report lands anywhere, even in a region room, however long it takes to arrive. */
  allowTestWarp(): void { this.warpWindow = Infinity; }

  tick(dt: number, now = Infinity): boolean {
    if (this.warpWindow !== Infinity) this.warpWindow = Math.max(0, this.warpWindow - dt);
    if (this.downFor > 0 && (this.downFor -= dt) <= 0) {
      this.downFor = 0;
      this.hp = this.maxHp;
      this.stamina.fill();
      this.allowWarp();
      return true;
    }
    this.bend.tick(dt);
    if (this.alive) {
      const running = this.running && now - this.ranAt <= RUN_REPORT_SECONDS;
      this.stamina.tick(dt, { running, inFight: this.inFight, guarding: this.guard });
    }
    return false;
  }

  /**
   * Charges a move's stamina once per swing. Free moves always pass; a costly one the player cannot
   * afford is recorded unpaid, so it neither protects (a dodge) nor lands (a heavy).
   */
  payFor(swing: number, move: string): boolean {
    const cost = moveStaminaCost(move, staminaTune);
    if (cost <= 0) return true;
    const known = this.paid.get(swing);
    if (known !== undefined) return known;
    const ok = this.stamina.spend(cost);
    this.paid.set(swing, ok);
    for (const key of this.paid.keys()) if (key < swing - 16) this.paid.delete(key);
    return ok;
  }

  /** An action that costs stamina started on the player's side. Returns false when it was not paid. */
  act(raw: unknown, now: number): boolean {
    if (!this.alive || !raw || typeof raw !== 'object') return false;
    const m = raw as Record<string, unknown>;
    if (typeof m.t !== 'number' || !Number.isFinite(m.t)) return false;
    const at = Math.min(now, Math.max(now - REWIND_LIMIT, m.t));
    if (m.k === 'jump' || m.k === 'super_jump') return this.stamina.spend(actStaminaCost(m.k, staminaTune));
    if (m.k !== 'move' || typeof m.m !== 'string' || !(MOVE_IDS as readonly string[]).includes(m.m)) return false;
    if (typeof m.sw !== 'number' || !Number.isInteger(m.sw) || m.sw < 0) return false;
    if (m.m === 'dodge') {
      if (this.paid.has(m.sw)) return this.paid.get(m.sw)!;
      // The dodge's own cooldown, then its stamina; only a paid dodge protects.
      const started = rules.startMove(this.action, 'dodge' as MoveId, at, false, { element: this.element, weapon: this.weapon, hush: this.hush });
      if (!started.accepted) { this.paid.set(m.sw, false); return false; }
      this.action = started.state;
      if (!this.payFor(m.sw, 'dodge')) return false;
      this.dodgeAt = at;
      return true;
    }
    // A bending move: the server's meter decides now whether it is a chain link, as the player's did.
    if (isBendMove(m.m)) this.bend.swing(m.sw, m.m, at, this.tier);
    return this.payFor(m.sw, m.m);
  }

  /** The player's stamina, when it is worth telling them: on a change, or now and then. */
  staminaReport(dt: number): { v: number; cap: number; w: number } | null {
    const sent = this.staminaSent;
    sent.quiet += dt;
    if ((sent.wait -= dt) > 0) return null;
    const v = Math.round(this.stamina.current * 10) / 10;
    const w = this.stamina.winded;
    if (Math.abs(v - sent.v) < 0.5 && w === sent.w && sent.quiet < STAMINA_QUIET_SECONDS) return null;
    sent.v = v; sent.w = w; sent.quiet = 0; sent.wait = STAMINA_REPORT_SECONDS;
    return { v, cap: this.stamina.cap, w: Math.round(this.stamina.windedFor * 100) / 100 };
  }

  /** Applies a movement report if it is possible; false when refused. */
  move(raw: unknown, now: number): boolean {
    if (this.transferUntil > now) return false;
    if (!raw || typeof raw !== 'object') return false;
    const m = raw as Record<string, unknown>;
    const nums = [m.x, m.y, m.z, m.vx, m.vz, m.f, m.t, m.r];
    if (!nums.every(n => typeof n === 'number' && Number.isFinite(n))) return false;
    const [x, y, z, vx, vz, f, t, r] = nums as number[];
    const position = { x: x!, y: y!, z: z! };
    const town = this.region ? townPosition(this.region.id, position) : position;
    if (!this.arrivalRegistered && town.x > 51) return false;
    if (this.region ? !regionContains(this.region, position) : !(this.withinBounds ?? withinLocalBounds)(position)) return false;
    const elapsed = Math.max(0, now - this.movedAt);
    const moved = Math.hypot(x! - this.x, z! - this.z, this.region ? y! - this.y : 0);
    const warping = this.warpWindow > 0;
    if (!warping && moved > MAX_PLAYER_SPEED * elapsed + MOVE_SLACK) {
      this.refusedMoves++;
      return false;
    }
    if (warping && this.warpWindow === Infinity) this.warpWindow = 0;
    const speed = Math.hypot(vx!, vz!);
    const cap = speed > MAX_PLAYER_SPEED ? MAX_PLAYER_SPEED / speed : 1;
    this.x = x!;
    this.y = y!;
    this.z = z!;
    this.vx = vx! * cap;
    this.vz = vz! * cap;
    this.facing = f!;
    this.clip = typeof m.a === 'string' ? m.a.slice(0, 32) : 'idle';
    this.rate = Math.min(4, Math.max(0, r!));
    const guard = m.g === true;
    if (guard && !this.guard) this.guardSince = now;
    this.guard = guard;
    this.running = Math.hypot(this.vx, this.vz) > balance.controller.runSpeedThreshold;
    if (this.running) this.ranAt = now;
    // The sample time is the client's; it may not run ahead of the server or behind the last one.
    this.sampledAt = Math.min(now, Math.max(this.sampledAt, t!));
    this.movedAt = now;
    this.history.push(this.sampledAt, this.x, this.z, this.facing, this.y);
    return true;
  }

  /** Drinks a potion: the health comes back at once, and the drinker stands open for the drink's length. */
  drink(now: number): { healed: number; seconds: number } | null {
    if (!this.alive || now < this.drinkingUntil || this.hp >= this.maxHp) return null;
    const potion = balance.hero.potion ?? { heal: 45, drinkSeconds: 1.2 };
    const before = this.hp;
    this.hp = Math.min(this.maxHp, this.hp + potion.heal);
    this.drinkingUntil = now + potion.drinkSeconds;
    return { healed: this.hp - before, seconds: potion.drinkSeconds };
  }

  /**
   * A blow from an enemy; null when a paid dodge let it pass. A raised guard facing the blow takes the guard's
   * share and costs stamina; raised just in time it parries and gives stamina back; a winded guard breaks.
   */
  takeStrike(s: Strike, now: number): number | null {
    this.parried = false;
    if (!this.alive) return 0;
    const drinking = now < this.drinkingUntil;
    if (!drinking && now - this.dodgeAt <= staminaTune.dodgeProtectSeconds) return null;
    const toward = Math.atan2(s.fromX - this.x, s.fromZ - this.z);
    const facing = Math.abs(Math.atan2(Math.sin(toward - this.facing), Math.cos(toward - this.facing))) <= balance.hero.blockAngle;
    let guarded = !drinking && this.guard && facing && now >= this.guardBrokenUntil;
    if (guarded) {
      if (now - this.guardSince <= rules.parryWindow(this.hush)) {
        this.stamina.refund();
        this.parried = true;
        this.bend.gain('parry');
      } else if (this.stamina.soak(rules.calculateDamage(s.damage, this.armour)) === 'broken') {
        guarded = false;
        this.guardBrokenUntil = now + staminaTune.guardBreakSeconds;
      } else this.bend.gain('blocked');
    }
    // Worn armour takes its share of every blow that gets through the guard.
    const raw = guarded ? s.damage * balance.hero.blockDamageScale : s.damage;
    const damage = rules.calculateDamage(raw, this.armour);
    this.hp = Math.max(0, this.hp - damage);
    if (this.hp === 0) this.downFor = balance.hero.respawnSeconds;
    return damage;
  }
}

export type WorldEvent =
  | { type: 'hit_result'; to: string; e: string; sw: number; ok: boolean; reason?: string; damage?: number; combo?: 'burst' | 'marked' }
  | { type: 'enemy_hit'; e: string; d: number; hp: number; by: string }
  | { type: 'enemy_died'; e: string; by: string; x: number; z: number }
  | { type: 'hurt'; to: string; by: string; d: number; hp: number; max: number }
  | { type: 'fell'; to: string; x: number; z: number; by: { id: string; kind: string } }
  | { type: 'revived'; to: string; x: number; z: number; y?: number; facing?: number; shrine?: string }
  | { type: 'wake_away'; to: string; shrine: string }
  | { type: 'stamina'; to: string; v: number; cap: number; w: number }
  | { type: 'kit_wear'; to: string; part: 'gear' | 'relic' }
  /** What people did this step, for every browser to draw: swings, fakes, casts, blocked swings, blows, falls. */
  /** What the room's people did, each with the room's clock when it happened, for the browser to draw. */
  | { type: 'fight'; ev: TimedRobberEvent[] };

/** Anything a player can fight in a room: a beast the server moves itself, or a person of the room's fight. */
export type Foe = ServerEnemy | Person;

/** A room's foes by id. Taking a person out of it also takes them out of the room's fight. */
export class Foes extends Map<string, Foe> {
  private fight: RoomFight | null = null;
  bind(fight: RoomFight): this { this.fight = fight; return this; }
  /** A walking beast set here gets its body in the room's fight world (a hound walks the land and stops at walls). */
  override set(id: string, foe: Foe): this {
    const was = this.get(id);
    if (was && was !== foe && !(was instanceof Person)) this.fight?.removeBeast(id);
    if (this.fight && foe instanceof ServerEnemy && !foe.body) {
      const size = BEAST_BODIES[foe.kind];
      if (size) foe.body = this.fight.addBeast(id, foe.x, foe.z, size, foe.spawnY);
    }
    return super.set(id, foe);
  }
  override delete(id: string): boolean {
    const foe = this.get(id);
    if (foe instanceof Person) this.fight?.remove(id);
    else if (foe) { this.fight?.removeBeast(id); foe.body = null; }
    return super.delete(id);
  }
  override clear(): void {
    for (const [id, foe] of this) {
      if (foe instanceof Person) this.fight?.remove(id);
      else { this.fight?.removeBeast(id); foe.body = null; }
    }
    super.clear();
  }
}

/**
 * One zone's truth: who is where, every enemy's body and health, and every hit.
 * The room feeds it messages and ticks and sends out what it returns.
 */
let worldCount = 0;

export class ZoneWorld {
  /** Tells this world apart from another room running the same zone. */
  readonly id = `world-${++worldCount}`;
  readonly players = new Map<string, ServerPlayer>();
  /** The room's fight against people, in a Rapier world of its own. */
  readonly fight: RoomFight;
  readonly enemies: Foes;
  readonly layout;
  /** Set by the Hollow's room: counts a judged blow on the world boss and says what it dealt. */
  onBossHit?: (p: ServerPlayer, boss: ServerBoss, damage: number, move: string) => { dealt: number; events: WorldEvent[] };
  /** Damage each player dealt to each enemy since it last stood up, for shared kills. */
  private readonly damageBy = new Map<string, Map<string, number>>();
  /** People already reported dead, so a fall from burning is reported once, as a blow's is. */
  private readonly reported = new Set<string>();

  /** `layout` stands in for the zone's own layout in tests. */
  constructor(readonly zone: string, rand: () => number = Math.random, layout: ZoneLayout = layoutFor(zone)) {
    this.layout = layout;
    this.fight = new RoomFight(zone, rand);
    this.enemies = new Foes().bind(this.fight);
    for (const spawn of this.layout.enemies) {
      const pos = zone === 'sindr' ? standClear(spawn.x, spawn.z) : { x: spawn.x, z: spawn.z };
      if (isPersonKind(spawn.kind)) { this.person({ id: spawn.id, kind: spawn.kind, x: pos.x, z: pos.z, revives: true }); continue; }
      const resident = new ServerEnemy({ ...spawn, kind: spawn.kind as BeastKind, x: pos.x, z: pos.z }, rand);
      resident.revives = true;
      this.enemies.set(spawn.id, resident);
    }
  }

  /** Brings a person (a robber, a deserter, a challenger, a sparring partner) into the room's fight. */
  person(spawn: PersonSpawn): Person {
    const person = this.fight.add(spawn);
    this.enemies.set(person.id, person);
    return person;
  }

  /** Frees the room's fight. */
  dispose(): void { this.fight.dispose(); }

  join(id: string, who: Identity, now: number): ServerPlayer {
    const region = nationalRegion(this.zone);
    if (region && this.zone !== SPAWN_REGION) throw new Error('A crossing token is required');
    const p = new ServerPlayer(id, who, this.layout.respawn, now);
    if (this.zone === 'wilds') p.withinBounds = withinWorld;
    if (region) p.enterRegion(region, networkPosition(this.zone, NATIONAL_SPAWN), now);
    this.players.set(id, p);
    return p;
  }

  leave(id: string): void {
    this.players.delete(id);
    for (const e of this.enemies.values()) if (e.target === id) e.target = null;
  }

  move(id: string, raw: unknown, now: number): boolean {
    return this.players.get(id)?.move(raw, now) ?? false;
  }

  /** A stamina action from the player's side; see ServerPlayer.act. */
  act(id: string, raw: unknown, now: number): boolean {
    const p = this.players.get(id);
    return !!p && p.transferUntil <= now && p.act(raw, now);
  }

  hit(id: string, raw: unknown, now: number): WorldEvent[] {
    const p = this.players.get(id);
    const claim = parseHit(raw);
    if (!p || p.transferUntil > now || !claim) return [{ type: 'hit_result', to: id, e: '', sw: -1, ok: false, reason: 'invalid_input' }];
    const enemy = this.enemies.get(claim.e);
    // The rival guild fights the boss, not the players; they cannot be struck.
    if (enemy?.kind === 'rival') return [{ type: 'hit_result', to: id, e: claim.e, sw: claim.sw, ok: false, reason: 'not_hostile' }];
    if (enemy?.storyOwner && (enemy.storyOwner !== p.accountId || (enemy.storyY !== null && Math.abs(p.y - enemy.storyY) > 3))) {
      return [{ type: 'hit_result', to: id, e: claim.e, sw: claim.sw, ok: false, reason: 'story_reserved' }];
    }
    // A heavy the player had no stamina for never lands.
    if ((MOVE_IDS as readonly string[]).includes(claim.m) && !p.payFor(claim.sw, claim.m)) {
      return [{ type: 'hit_result', to: id, e: claim.e, sw: claim.sw, ok: false, reason: 'winded' }];
    }
    // A bending move's strength and whether it was a chain link come from the server's own meter, never the claim.
    const bend = p.bend.swing(claim.sw, claim.m, Math.min(now, Math.max(now - REWIND_LIMIT, claim.t)), p.tier);
    const bending = bend ? { bendScale: bend.strength, chained: bend.chained } : {};
    if (enemy instanceof Person) return this.strikePerson(p, enemy, claim, now, bending);
    const verdict = judgeHit(p, enemy, claim, now, bending);
    if (!verdict.ok || !enemy) {
      return [{ type: 'hit_result', to: id, e: claim.e, sw: claim.sw, ok: false, reason: verdict.ok ? 'target_missing' : verdict.reason }];
    }
    p.action = verdict.action;
    p.bend.gain('hit');
    p.bend.combo(verdict.combo, now);
    // A held relic bites deeper: its share is added to every blow that lands.
    const damage = p.might > 0 ? verdict.damage * (1 + p.might) : verdict.damage;
    // The world boss: the blow is counted on the world's one bar, not on this body.
    if (enemy instanceof ServerBoss && this.onBossHit) {
      const { dealt, events: more } = this.onBossHit(p, enemy, damage, claim.m);
      const out: WorldEvent[] = [
        { type: 'hit_result', to: id, e: enemy.id, sw: claim.sw, ok: true, damage: dealt, ...(verdict.combo ? { combo: verdict.combo } : {}) },
        { type: 'enemy_hit', e: enemy.id, d: dealt, hp: enemy.hp, by: id },
      ];
      if (p.relicLanded()) out.push({ type: 'kit_wear', to: id, part: 'relic' });
      return [...out, ...more];
    }
    const killed = enemy.wound(damage, id);
    return this.landed(p, enemy, claim.sw, damage, verdict.combo, killed, now);
  }

  /** A blow on a person: the room's fight judges it (walls included) and the person answers it there. */
  private strikePerson(p: ServerPlayer, person: Person, claim: HitClaim, now: number, bending: { bendScale?: number; chained?: boolean }): WorldEvent[] {
    const verdict = this.fight.sim.landBlow({ attacker: p, claim, now, ...bending, ...(p.might > 0 ? { scale: 1 + p.might } : {}) });
    if (!verdict.ok) return [{ type: 'hit_result', to: p.id, e: claim.e, sw: claim.sw, ok: false, reason: verdict.reason }];
    p.action = verdict.action;
    p.bend.gain('hit');
    p.bend.combo(verdict.combo, now);
    return this.landed(p, person, claim.sw, verdict.damage, verdict.combo, verdict.killed, now);
  }

  /** What a blow that landed tells everyone, and the kill it may be. */
  private landed(p: ServerPlayer, foe: Foe, sw: number, damage: number, combo: 'burst' | 'marked' | null, killed: boolean, now: number): WorldEvent[] {
    const tally = this.damageBy.get(foe.id) ?? new Map<string, number>();
    tally.set(p.accountId, (tally.get(p.accountId) ?? 0) + damage);
    this.damageBy.set(foe.id, tally);
    const events: WorldEvent[] = [
      { type: 'hit_result', to: p.id, e: foe.id, sw, ok: true, damage, ...(combo ? { combo } : {}) },
      { type: 'enemy_hit', e: foe.id, d: damage, hp: foe.hp, by: p.id },
    ];
    if (p.relicLanded()) events.push({ type: 'kit_wear', to: p.id, part: 'relic' });
    if (killed) events.push(this.died(foe, p, now));
    return events;
  }

  /** Reports a kill once: who struck it down, and everyone's share of the damage. */
  private died(foe: Foe, p: ServerPlayer, now: number): WorldEvent {
    this.reported.add(foe.id);
    const tally = this.damageBy.get(foe.id) ?? new Map<string, number>();
    const report: KillReport = {
      zone: this.zone,
      worldId: this.id,
      enemyId: foe.id,
      kind: foe.kind,
      x: foe.x,
      z: foe.z,
      killerAccountId: p.accountId,
      damageBy: Object.fromEntries(tally),
      at: now,
    };
    this.damageBy.delete(foe.id);
    reportKill(report);
    return { type: 'enemy_died', e: foe.id, by: p.id, x: foe.x, z: foe.z };
  }

  /**
   * Where a revived player stands up: in the nation, at the lit shrine nearest where they fell (another
   * region's shrine is reached by the room moving them there); in the old town, at its spawn.
   */
  private wake(p: ServerPlayer, now: number): WorldEvent {
    if (p.wildsWake) {
      const at = p.wildsWake;
      return { type: 'revived', to: p.id, x: at.x, y: at.y, z: at.z };
    }
    if (!p.region) {
      const r = this.layout.respawn;
      return { type: 'revived', to: p.id, x: r.x, z: r.z, ...(r.y !== undefined ? { y: r.y } : {}) };
    }
    const fell = persistentPosition(this.zone, p);
    const shrine = wakeShrine(p.lit, fell.x, fell.z);
    const local = networkPosition(this.zone, { x: shrine.wake.x, y: shrine.y, z: shrine.wake.z });
    if (!regionContains(p.region, local)) return { type: 'wake_away', to: p.id, shrine: shrine.id };
    p.enterRegion(p.region, local, now);
    p.facing = shrine.wake.facing;
    return { type: 'revived', to: p.id, x: local.x, y: local.y, z: local.z, facing: shrine.wake.facing, shrine: shrine.id };
  }

  step(dt: number, now: number): WorldEvent[] {
    const events: WorldEvent[] = [];
    for (const p of this.players.values()) {
      p.inFight = false;
      for (const e of this.enemies.values()) if (e.alive && e.target === p.id) { p.inFight = true; break; }
      if (p.tick(dt, now)) events.push(this.wake(p, now));
      const report = p.staminaReport(dt);
      if (report) events.push({ type: 'stamina', to: p.id, ...report });
    }
    const quarry = [...this.players.values()].map(p => ({ id: p.id, x: p.x, z: p.z, y: p.y, alive: p.alive }));
    // A story fight is its owner's alone, and only near the height it was set at (a roof is not the street below).
    const storyQuarry = (owner: string, y: number | null) => quarry.filter(q => this.players.get(q.id)?.accountId === owner
      && (y === null || Math.abs(this.players.get(q.id)!.y - y) <= 3));
    for (const e of this.enemies.values()) {
      if (e instanceof Person) continue;
      const wasAlive = e.alive;
      for (const s of e.step(dt, now, e.storyOwner ? storyQuarry(e.storyOwner, e.storyY) : quarry)) {
        // A walking beast's bite does not reach through a wall, as a person's swing does not. The world boss's slam
        // and sweep keep their own rules (the sweep stops at the earth phase's pillars).
        if (e.body && e.kind !== 'boss' && !this.reachesPast(e, s.target)) continue;
        this.strike(s, e, now, events);
      }
      if (!wasAlive && e.alive) this.damageBy.delete(e.id);
    }
    this.fightPeople(dt, now, quarry, storyQuarry, events);
    return events;
  }

  /** True when nothing fixed stands between a beast's body and a player's chest. */
  private reachesPast(e: ServerEnemy, target: string): boolean {
    const p = this.players.get(target);
    if (!p) return false;
    return this.fight.sim.space.clear({ x: e.x, y: e.y + 0.6, z: e.z }, { x: p.x, y: p.y + 1.2, z: p.z }, 0.1);
  }

  /** A blow that reached a player: guard, dodge and armour, then what it did. */
  private strike(s: Strike, by: Foe, now: number, events: WorldEvent[]): void {
    const p = this.players.get(s.target);
    if (!p) return;
    const wasUp = p.alive;
    const d = p.takeStrike(s, now);
    if (d === null) return;
    events.push({ type: 'hurt', to: p.id, by: by.id, d, hp: p.hp, max: p.maxHp });
    if (d > 0 && p.gearTookBlow()) events.push({ type: 'kit_wear', to: p.id, part: 'gear' });
    if (wasUp && !p.alive) events.push({ type: 'fell', to: p.id, x: p.x, z: p.z, by: { id: by.id, kind: by.kind } });
  }

  /**
   * Runs the room's fight against people with the players as quarries: their blows reach players (walls allowed for),
   * a parried swing makes its robber reel, and what everyone should draw goes out as one fight event.
   */
  private fightPeople(dt: number, now: number, quarry: { id: string; x: number; y: number; z: number; alive: boolean }[],
    storyQuarry: (owner: string, y: number | null) => typeof quarry, events: WorldEvent[]): void {
    // The fight world runs while anyone stands in it: its people, or a walking beast's body.
    if (!this.fight.people.size && !this.fight.beasts.size) return;
    const toQuarry = (q: typeof quarry[number]) => ({ id: q.id, position: { x: q.x, y: q.y, z: q.z }, alive: q.alive });
    const quarries = quarry.map(toQuarry);
    const story = new Map<string, ReturnType<typeof toQuarry>[]>();
    const out = this.fight.step(dt, now, quarries, robber => {
      const person = this.fight.people.get(robber.id);
      if (!person?.storyOwner) return null;
      const key = `${person.storyOwner}@${person.storyY}`;
      let list = story.get(key);
      if (!list) story.set(key, list = storyQuarry(person.storyOwner, person.storyY).map(toQuarry));
      return list;
    });
    for (const hit of out.hits) {
      const person = this.fight.people.get(hit.robber);
      if (!person) continue;
      this.strike({ enemy: hit.robber, target: hit.target, damage: hit.damage * surge(hit.element), fromX: hit.from.x, fromZ: hit.from.z }, person, now, events);
      // Raised just in time against a swing: the swing is turned and the robber reels.
      const p = this.players.get(hit.target);
      if (p?.parried && !hit.bolt) this.fight.sim.parried(hit.robber, p.hush);
    }
    for (const { ev: e } of out.shown) {
      if (e.type === 'revive') { this.damageBy.delete(e.robber); this.reported.delete(e.robber); }
      // A fall nobody's blow caused (burning): the last to strike it takes the kill.
      if (e.type === 'death' && !this.reported.has(e.robber)) {
        const person = this.fight.people.get(e.robber);
        const killer = person?.lastAttacker ? this.players.get(person.lastAttacker) : undefined;
        if (person && killer) events.push(this.died(person, killer, now));
        else this.reported.add(e.robber);
      }
    }
    if (out.shown.length) events.push({ type: 'fight', ev: out.shown });
  }

  snapshot(now: number): { t: number; p: unknown[]; e: unknown[] } {
    const r = (n: number): number => Math.round(n * 100) / 100;
    const p = [...this.players.values()].map(pl => [
      pl.id, r(pl.x), r(pl.y), r(pl.z), r(pl.vx), r(pl.vz), r(pl.facing), pl.clip, r(pl.rate), r(pl.sampledAt), Math.ceil(pl.hp), pl.maxHp, pl.outfit,
    ]);
    // A person's feet height follows (the room's fight stands them on real ground); a beast's is not sent.
    const e = [...this.enemies.values()].map(en => [
      en.id, en.kind, r(en.x), r(en.z), r(en.vx), r(en.vz), r(en.facing), en.shownState, Math.ceil(en.hp), en.maxHp,
      ...(en instanceof Person ? [r(en.y)] : []),
    ]);
    return { t: r(now * 10) / 10, p, e };
  }
}
