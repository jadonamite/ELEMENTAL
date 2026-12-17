import { SERPENT_TUNING as T, serpentSwims, type SerpentState } from '@elements/shared';
import { ServerEnemy, surge, type Quarry, type Strike } from './enemies.js';
import { SwimMap } from './swim-map.js';

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const turnToward = (from: number, to: number, step: number): number => {
  const d = wrap(to - from);
  return from + Math.max(-step, Math.min(step, d));
};

/**
 * A river serpent the game server plays, in the open world's waters (world metres): the same creature the browser
 * plays offline (see the client's river-serpent), its phases, reach and blows from the shared SERPENT_TUNING. It
 * never leaves deep water within its range of the lair, and swims round bends and islands through it (its SwimMap) to
 * reach someone on its banks; (x, z) is its head on the surface, which a blade meets.
 * It does not come back once killed: the road encounter that raised it clears it.
 */
export class ServerSerpent extends ServerEnemy {
  phase: SerpentState = 'lurk';
  readonly lair: { x: number; z: number };
  private phaseTime = 0;
  private clock = 0;
  private bitten = false;
  private turn = 1;

  constructor(spawn: { id: string; x: number; z: number }, readonly waterY: number,
    private readonly swims: (x: number, z: number) => boolean = serpentSwims, rand: () => number = Math.random) {
    super({ id: spawn.id, kind: 'serpent', x: spawn.x, z: spawn.z }, rand);
    this.lair = { x: spawn.x, z: spawn.z };
  }

  override get shownState(): string { return this.alive ? this.phase : 'dead'; }

  private go(phase: SerpentState): void {
    this.phase = phase;
    this.phaseTime = 0;
    this.bitten = false;
  }

  override wound(damage: number, from: string): boolean {
    if (!this.alive) return false;
    const killed = super.wound(damage, from);
    // A serpent never staggers like a hound; the base class's flinch is undone, its own phase goes on.
    if (!killed) this.state = 'chase';
    else this.go('death');
    return killed;
  }

  /** The deep water round its lair, made when it first moves. */
  private map: SwimMap | null = null;

  /** The water it swims, round its lair. */
  get swimMap(): SwimMap { return this.map ??= new SwimMap(this.lair, T.range, this.swims); }

  override step(dt: number, now: number, players: readonly Quarry[]): Strike[] {
    const strikes: Strike[] = [];
    this.vx = 0;
    this.vz = 0;
    this.clock += dt;
    this.phaseTime += dt;
    if (!this.alive) {
      this.history.push(now, this.x, this.z, this.facing);
      return strikes;
    }
    // Its quarry: whoever it is after, or the nearest on its water's edge.
    let quarry = this.target ? players.find(p => p.id === this.target && p.alive) ?? null : null;
    const fromLair = (p: Quarry): number => Math.hypot(p.x - this.lair.x, p.z - this.lair.z);
    if (!quarry || fromLair(quarry) > T.range + 18) {
      quarry = null;
      let best = T.range + 14;
      for (const p of players) {
        if (!p.alive) continue;
        const d = fromLair(p);
        if (d < best) { best = d; quarry = p; }
      }
      this.target = quarry?.id ?? null;
    }
    const near = quarry && (quarry.y === undefined || Math.abs(quarry.y - this.waterY) < 3.5) ? quarry : null;
    const dx = quarry ? quarry.x - this.x : 0, dz = quarry ? quarry.z - this.z : 0;
    const distance = Math.hypot(dx, dz), heading = Math.atan2(dx, dz);
    if (!quarry && this.phase !== 'lurk' && this.phase !== 'sink') this.go('sink');

    let target: { x: number; z: number } | null = null;
    switch (this.phase) {
      case 'lurk':
        target = quarry ? { x: quarry.x, z: quarry.z }
          : { x: this.lair.x + Math.sin(this.clock * 0.3) * 6, z: this.lair.z + Math.cos(this.clock * 0.3) * 6 };
        if (near && this.phaseTime > 1.2) {
          if (distance < T.lashReach) this.go('lash-windup');
          else if (distance < T.riseReach) this.go('rise');
        }
        break;
      case 'rise':
        if (quarry) this.facing = turnToward(this.facing, heading, dt * 3);
        if (this.phaseTime >= T.riseSeconds) this.go('strike');
        break;
      case 'strike':
        if (!this.bitten && this.phaseTime >= T.strikeSeconds * 0.45) {
          this.bitten = true;
          const ahead = Math.abs(wrap(heading - this.facing)) < 0.9;
          if (quarry && near && ahead && distance <= T.strikeReach + 0.8) {
            strikes.push({ enemy: this.id, target: quarry.id, damage: T.strikeDamage * surge('AQUES'), fromX: this.x, fromZ: this.z });
          }
        }
        if (this.phaseTime >= T.strikeSeconds) this.go('recover');
        break;
      case 'lash-windup':
        if (quarry) this.facing = turnToward(this.facing, heading + Math.PI, dt * 2.5);
        if (this.phaseTime >= T.lashWindupSeconds) { this.turn = -this.turn; this.go('lash'); }
        break;
      case 'lash':
        this.facing = wrap(this.facing + this.turn * dt * 7);
        if (!this.bitten && this.phaseTime >= 0.15 && quarry && near && distance < 4.6) {
          this.bitten = true;
          strikes.push({ enemy: this.id, target: quarry.id, damage: T.lashDamage * surge('AQUES'), fromX: this.x, fromZ: this.z });
        }
        if (this.phaseTime >= T.lashSeconds) { this.go('recover'); this.phaseTime = T.recoverSeconds * 0.4; }
        break;
      case 'recover':
        if (this.phaseTime >= T.recoverSeconds) this.go('sink');
        break;
      case 'sink':
        if (this.phaseTime >= T.sinkSeconds) this.go('lurk');
        break;
      case 'death':
        break;
    }
    if (target) {
      // Through the water toward it: the next corner of the way round, ending at the water's nearest reach to it.
      const next = this.swimMap.toward({ x: this.x, z: this.z }, target, dt);
      const tx = next.x - this.x, tz = next.z - this.z, d = Math.hypot(tx, tz);
      if (d > 0.05) {
        const speed = Math.min(T.swimSpeed, d * 2);
        this.facing = turnToward(this.facing, Math.atan2(tx, tz), dt * 2.4);
        const nx = this.x + Math.sin(this.facing) * speed * dt, nz = this.z + Math.cos(this.facing) * speed * dt;
        if (this.swims(nx, nz) && Math.hypot(nx - this.lair.x, nz - this.lair.z) <= T.range + 1) {
          this.vx = (nx - this.x) / dt;
          this.vz = (nz - this.z) / dt;
          this.x = nx;
          this.z = nz;
        } else {
          this.swimMap.lost();
        }
      }
    }
    this.history.push(now, this.x, this.z, this.facing);
    return strikes;
  }
}
