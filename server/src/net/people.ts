import { BODY, type Robber, type RobberKind } from '@elements/shared/fight-sim';
import { balance } from './balance.js';

const outlaws = (balance.monsters as Record<string, unknown>)?.outlaws as { deserterBands?: { baseHealth?: number } } | undefined;

/** Kinds that fight as people do, run by the shared fight: they take turns, hold a ring round the player and fake swings. */
export const PERSON_KINDS: readonly RobberKind[] = ['brawler', 'armed', 'robber', 'deserter', 'bender'];

export function isPersonKind(kind: string): kind is RobberKind { return (PERSON_KINDS as readonly string[]).includes(kind); }

/** Full health for each kind of person, as the server has always given them. */
export function personMaxHealth(kind: RobberKind): number {
  if (kind === 'robber') return 100;
  if (kind === 'deserter') return outlaws?.deserterBands?.baseHealth ?? 140;
  return balance.enemy.maxHealth;
}

/** What the room asks for when it brings a person into the fight. */
export interface PersonSpawn {
  id: string;
  kind: RobberKind;
  x: number;
  z: number;
  /** Height of the feet where known (a player's, a story spot's); the ground is looked for from here. */
  y?: number;
  maxHealth?: number;
  facing?: number;
  /** A zone's own resident: stands up again at home. Encounter people stay down. */
  revives?: boolean;
}

/** Robber states as the browser's people draw them (client/src/net/puppets.ts). */
const SHOWN: Record<string, string> = { spawn: 'idle', stagger: 'recoil', standing: 'recoil' };

/**
 * A person in a room: one robber of the room's fight, with the room's own bookkeeping (who a story fight belongs to)
 * and the names the rest of the server and the browser already use. Moving, swinging and taking blows are the fight's.
 */
export class Person {
  readonly person = true;
  /** A story fight's owner: only they can strike it or be struck by it. */
  storyOwner: string | null = null;
  storyY: number | null = null;

  constructor(readonly robber: Robber) {}

  get id(): string { return this.robber.id; }
  get kind(): RobberKind { return this.robber.kind; }
  get x(): number { return this.robber.position.x; }
  get y(): number { return this.robber.position.y; }
  get z(): number { return this.robber.position.z; }
  get vx(): number { return (this.robber.position.x - this.robber.mover.previous.x) / BODY.step; }
  get vz(): number { return (this.robber.position.z - this.robber.mover.previous.z) / BODY.step; }
  get facing(): number { return this.robber.facing; }
  set facing(f: number) { this.robber.mover.facing = f; }
  get hp(): number { return this.robber.hp; }
  set hp(v: number) { this.robber.hp = v; }
  get maxHp(): number { return this.robber.maxHealth; }
  get alive(): boolean { return this.robber.alive; }
  get state(): string { return this.robber.state; }
  get revives(): boolean { return this.robber.revives; }
  get home(): { x: number; y: number; z: number } { return this.robber.home; }
  get history() { return this.robber.history; }
  get lastAttacker(): string | null { return this.robber.lastAttacker; }
  get fighting(): boolean { return this.robber.fighting; }
  get challenging(): boolean { return this.robber.challenging; }

  /** The player it fights. Setting one sends it in (as a gang does); null lets it go back to resting. */
  get target(): string | null { return this.robber.target; }
  set target(id: string | null) {
    if (id) this.robber.setOn(id);
    else this.robber.target = null;
  }

  challenge(target: string): void { this.robber.challenge(target); }
  engage(): void { this.robber.engage(); }
  flee(): void { this.robber.flee(); }

  /**
   * Damage that comes from no judged swing (a beast's, a trap's, a test's): taken as a plain blow by `from`, so the
   * person reels or falls as from any other and turns on whoever did it. True when it killed.
   */
  wound(damage: number, from: string): boolean {
    if (!this.robber.alive) return false;
    this.robber.takeBlow({ move: 'light_1', hp: Math.max(0, this.robber.hp - damage), by: from });
    return !this.robber.alive;
  }

  /** The state name the browser draws; a swing or a fake one carries its clip. */
  get shownState(): string {
    const r = this.robber;
    if (r.state === 'attack' || r.state === 'cast') return `strike:${r.clip}`;
    if (r.state === 'feint') return `feint:${r.clip}`;
    return SHOWN[r.state] ?? r.state;
  }
}
