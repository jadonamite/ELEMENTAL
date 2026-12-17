import {
  BOSS_MOVES, bossBlowScale, HOLLOW, RIVAL_GUILD, SWEEP_HALF_ANGLE, type Element, type RivalMember, type RivalStance,
} from '@elements/shared';
import { ServerEnemy, type Quarry, type Strike } from './enemies.js';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));

/** A stone raised by an earth phase: cover from the sweep while it stands. */
export interface Pillar { x: number; z: number; r: number }

/** Whether the line from (ax, az) to (bx, bz) passes through any pillar. */
export function behindPillar(ax: number, az: number, bx: number, bz: number, pillars: readonly Pillar[]): boolean {
  const dx = bx - ax, dz = bz - az, len2 = dx * dx + dz * dz;
  if (len2 === 0) return false;
  for (const p of pillars) {
    const t = Math.max(0, Math.min(1, ((p.x - ax) * dx + (p.z - az) * dz) / len2));
    if (Math.hypot(ax + t * dx - p.x, az + t * dz - p.z) <= p.r) return true;
  }
  return false;
}

/**
 * The world boss in one copy of the Hollow. It does not walk: its body stands on the dais, solid while it is awake. It
 * turns to whoever hurts it most nearby and answers with a slam all round or a sweep in front, each telegraphed by its
 * windup. Its health is the world's one bar, which the room keeps in step; a blow on it is judged here and counted there.
 */
export class ServerBoss extends ServerEnemy {
  element: Element = 'IGNIS';
  generation = 0;
  barMax = 0;
  /** The move it is winding up, if any; clients draw the telegraph from `shownState`. */
  move: 'slam' | 'sweep' | null = null;
  private moveCooldown = 2;
  /** Whom it has turned on: the last to hurt it, while they stay near. */
  private grudge: string | null = null;
  pillars: Pillar[] = [];
  /** The last blow it landed, for the room to read once: which move, and which way it faced. */
  landed: { move: 'slam' | 'sweep'; facing: number } | null = null;

  constructor(rand: () => number = Math.random) {
    super({ id: 'world_boss', kind: 'boss', x: HOLLOW.boss.x, z: HOLLOW.boss.z }, rand);
  }

  override get maxHp(): number { return this.barMax || this.tune.maxHealth; }

  /** Keeps this body in step with the shared bar: its health, element and return. */
  sync(bar: { hp: number; maxHp: number; generation: number }, element: Element, awake: boolean): void {
    this.hp = bar.hp;
    this.barMax = bar.maxHp;
    this.generation = bar.generation;
    this.element = element;
    if (!awake && this.state !== 'dead') { this.enter('dead'); this.move = null; }
    else if (awake && this.state === 'dead') this.enter('idle', 0);
  }

  /** Someone hurt it: it remembers whom. The bar itself is chipped by the room. */
  provoke(by: string): void { this.grudge = by; this.lastAttacker = by; }

  override wound(): boolean { return false; }

  override step(dt: number, now: number, players: readonly Quarry[]): Strike[] {
    const strikes: Strike[] = [];
    this.timer += dt;
    this.vx = 0; this.vz = 0;
    // Its body stands on the dais while it is awake (nothing walks through it), and is gone while it sleeps.
    if (this.body) this.body.solid = this.state !== 'dead';
    if (this.state === 'dead') { this.history.push(now, this.x, this.z, this.facing); return strikes; }
    this.travel(dt);
    const live = players.filter((p) => p.alive && Math.hypot(p.x - this.x, p.z - this.z) <= HOLLOW.floor + 2);
    const near = (r: number) => live.filter((p) => Math.hypot(p.x - this.x, p.z - this.z) <= r + this.tune.radius);
    let target = live.find((p) => p.id === this.grudge) ?? null;
    if (!target) target = live.reduce<Quarry | null>((best, p) => (!best || Math.hypot(p.x - this.x, p.z - this.z) < Math.hypot(best.x - this.x, best.z - this.z) ? p : best), null);
    this.target = target?.id ?? null;
    const scale = bossBlowScale(this.generation);
    if (this.state === 'strike' && this.move) {
      const tune = BOSS_MOVES[this.move];
      if (this.timer >= tune.windup) {
        if (this.move === 'slam') {
          for (const p of near(tune.reach)) strikes.push({ enemy: this.id, target: p.id, damage: tune.damage * scale, fromX: this.x, fromZ: this.z });
        } else {
          for (const p of near(tune.reach)) {
            const off = Math.abs(wrap(Math.atan2(p.x - this.x, p.z - this.z) - this.facing));
            if (off <= SWEEP_HALF_ANGLE && !behindPillar(this.x, this.z, p.x, p.z, this.pillars)) {
              strikes.push({ enemy: this.id, target: p.id, damage: tune.damage * scale, fromX: this.x, fromZ: this.z });
            }
          }
        }
        this.landed = { move: this.move, facing: this.facing };
        this.moveCooldown = tune.cooldown;
        this.move = null;
        this.enter('idle');
      }
    } else {
      // It turns slowly toward its quarry, then chooses: a slam when they crowd its feet, a sweep when they hang back.
      if (target) {
        const want = Math.atan2(target.x - this.x, target.z - this.z);
        this.facing = wrap(this.facing + Math.max(-1.2 * dt, Math.min(1.2 * dt, wrap(want - this.facing))));
      }
      this.moveCooldown = Math.max(0, this.moveCooldown - dt);
      if (target && this.moveCooldown === 0) {
        const crowd = near(BOSS_MOVES.slam.reach).length;
        this.move = crowd >= 2 || near(BOSS_MOVES.slam.reach - 3).length > 0 ? 'slam' : 'sweep';
        this.clip = this.move;
        this.enter('strike', BOSS_MOVES[this.move].windup);
      }
    }
    this.history.push(now, this.x, this.z, this.facing);
    return strikes;
  }

  override get shownState(): string {
    return this.state === 'strike' && this.move ? `strike:${this.move}` : this.state === 'dead' ? 'dead' : 'idle';
  }
}

/**
 * One fighter of the rival guild. They keep to a ring round the boss (nearer when they lead or push), walking the
 * Hollow's floor in a body of their own, land blows on it on their own clock, and go down for a while when its slam
 * catches them. Players cannot hurt them: they are a
 * rival on the bar, not an enemy in the street.
 */
export class ServerRival extends ServerEnemy {
  readonly member: RivalMember;
  stance: RivalStance = 'support';
  private sinceBlow: number;
  private readonly slot: number;

  constructor(member: RivalMember, slot: number, rand: () => number = Math.random) {
    const a = (slot / RIVAL_GUILD.members.length) * Math.PI * 2 + 0.4;
    super({ id: member.id, kind: 'rival', x: HOLLOW.boss.x + Math.sin(a) * 12, z: HOLLOW.boss.z + Math.cos(a) * 12 }, rand);
    this.member = member;
    this.slot = slot;
    this.sinceBlow = rand() * RIVAL_GUILD.every;
  }

  override wound(): boolean { return false; }

  /** Knocked down by the boss's blow: up again after a while, at their place on the ring. */
  knock(): void {
    if (this.alive) { this.enter('dead', this.tune.respawn); this.vx = 0; this.vz = 0; }
  }

  /** Where they stand: the lead closes in, support keeps its distance, a push crowds the feet. */
  private post(now: number): { x: number; z: number } {
    const ring = this.stance === 'push' ? 6.5 : this.stance === 'front' ? 8 : 12;
    const a = (this.slot / RIVAL_GUILD.members.length) * Math.PI * 2 + 0.4 + Math.sin(now * 0.07 + this.slot) * 0.5;
    return { x: HOLLOW.boss.x + Math.sin(a) * ring, z: HOLLOW.boss.z + Math.cos(a) * ring };
  }

  /** One tick: moves to their post and says whether a blow on the boss lands now. */
  advance(dt: number, now: number): boolean {
    this.timer += dt;
    this.vx = 0; this.vz = 0;
    if (this.body) this.body.solid = this.state !== 'dead';
    if (this.state === 'dead') {
      if (this.timer >= this.length) {
        this.enter('idle');
        const p = this.post(now);
        this.x = p.x; this.z = p.z;
        this.body?.place(p.x, p.z);
        this.history.clear();
      }
      this.history.push(now, this.x, this.z, this.facing);
      return false;
    }
    // To their post on the Hollow's floor: with a body they walk it, round the ruins and fallen stones, never through.
    const p = this.post(now);
    this.head(p.x, p.z, this.tune.walk, dt);
    this.travel(dt);
    const toBoss = Math.atan2(HOLLOW.boss.x - this.x, HOLLOW.boss.z - this.z);
    if (Math.hypot(this.vx, this.vz) < 0.2) this.facing = toBoss;
    const rate = this.stance === 'push' ? RIVAL_GUILD.pushRate : this.stance === 'front' ? 1 : 0.6;
    this.sinceBlow += dt * rate;
    let lands = false;
    if (this.sinceBlow >= RIVAL_GUILD.every) {
      this.sinceBlow = 0;
      this.clip = this.tune.attacks[Math.floor(this.rand() * this.tune.attacks.length)] ?? 'attack';
      this.enter('strike', this.tune.strikeTime);
      this.facing = toBoss;
      lands = true;
    } else if (this.state === 'strike' && this.timer >= this.length) this.enter('idle');
    this.state = this.state === 'strike' ? 'strike' : Math.hypot(this.vx, this.vz) > 0.2 ? 'chase' : 'idle';
    this.history.push(now, this.x, this.z, this.facing);
    return lands;
  }

  override step(): Strike[] { return []; }
}
