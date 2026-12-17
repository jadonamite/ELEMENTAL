import type { DatabaseSync } from 'node:sqlite';
import { CLIMB, NATION_INTROS, homeAnchor, homeTownByZone } from '@elements/shared';
import { climbTerms, trialWon } from '../economy/climbService.js';
import { nationalRegion } from '../net/coordinates.js';
import { PERSON_KINDS } from '../net/people.js';
import type { KillReport } from '../net/kill-hook.js';
import type { ServerPlayer, ZoneWorld } from '../net/world.js';
import { roomPosition, townPosition } from './missionEncounter.js';

/** How far from the master's post a fighter may stand to be set their trial, metres. */
export const TRIAL_REACH = 6;
/** How far in front of the post the challenger stands, metres. */
const CHALLENGER_OFFSET = 6;

interface Trial { accountId: string; playerId: string; enemyId: string; next: number; done: boolean }

/** The master who keeps a post in this zone, where it stands (town metres) and which way they face. */
export function masterPostIn(zone: string): { master: string; x: number; z: number; facing: number } | null {
  const home = homeTownByZone(zone);
  if (home) {
    const a = homeAnchor(home, 'master_post');
    return { master: NATION_INTROS[home.nation].master.id, x: a.x, z: a.z, facing: a.yaw ?? 0 };
  }
  if (zone === 'sindr' || nationalRegion(zone)) {
    const m = NATION_INTROS.IGNIS.master;
    return m.post ? { master: m.id, x: m.post.x, z: m.post.z, facing: m.post.facing } : null;
  }
  return null;
}


/**
 * The master's trial for the next tier, fought on the server: the fee is paid at the master's post first, then the
 * master sets a challenger on the fighter alone. Only the room's judged kill can win it, so the tier rises only when
 * the server saw the challenger fall to that fighter.
 */
export class MasterTrials {
  private readonly running = new Map<string, Trial>();
  private counter = 0;

  constructor(private readonly world: ZoneWorld, private readonly db: DatabaseSync) {}

  /** Sets the challenger on `p`; throws with the reason when the master won't. */
  start(p: ServerPlayer): { enemyId: string; next: number } {
    const post = masterPostIn(this.world.zone);
    if (!post) throw new Error('No master keeps a post here');
    if (!p.alive) throw new Error('The fallen fight no trials');
    const at = townPosition(this.world.zone, p);
    if (Math.hypot(at.x - post.x, at.z - post.z) > TRIAL_REACH) throw new Error('Stand at the master\'s post');
    if (this.running.has(p.accountId)) throw new Error('Your trial is already under way');
    const terms = climbTerms(p.accountId, this.db);
    if (terms.master !== post.master) throw new Error('This master does not train you');
    if (terms.next === null) throw new Error('You stand at the top of the climb');
    if (!terms.paid) throw new Error('Pay the master\'s fee first');
    const kind = PERSON_KINDS.find((k) => k === CLIMB.trialKind) ?? 'bender';
    const side = { x: post.x + Math.sin(post.facing) * CHALLENGER_OFFSET, y: at.y, z: post.z + Math.cos(post.facing) * CHALLENGER_OFFSET };
    const spawn = roomPosition(this.world.zone, side);
    const enemyId = `trial:${p.accountId}:${++this.counter}`;
    const enemy = this.world.person({
      id: enemyId, kind, x: spawn.x, y: spawn.y, z: spawn.z, maxHealth: CLIMB.trialHealth[String(terms.next)] ?? 200,
      facing: Math.atan2(p.x - spawn.x, p.z - spawn.z),
    });
    enemy.storyOwner = p.accountId;
    enemy.storyY = spawn.y;
    enemy.target = p.id;
    this.running.set(p.accountId, { accountId: p.accountId, playerId: p.id, enemyId, next: terms.next, done: false });
    return { enemyId, next: terms.next };
  }

  /** True for a master's challenger, which carries nothing to drop. */
  isTrial(enemyId: string): boolean {
    return [...this.running.values()].some((t) => t.enemyId === enemyId);
  }

  /** A judged kill: the trial's challenger falling to its fighter wins the tier. */
  killed(kill: KillReport): { playerId: string; tier: number } | null {
    const trial = [...this.running.values()].find((t) => t.enemyId === kill.enemyId);
    if (!trial || trial.done || kill.worldId !== this.world.id || kill.killerAccountId !== trial.accountId) return null;
    trial.done = true;
    const { tier } = trialWon(trial.accountId, this.db);
    const p = this.world.players.get(trial.playerId);
    if (p) p.tier = tier;
    return { playerId: trial.playerId, tier };
  }

  /** The fighter fell: the trial is lost and the challenger leaves. The fee stays paid for the next try. */
  fell(accountId: string): boolean {
    const trial = this.running.get(accountId);
    if (!trial || trial.done) return false;
    this.abandon(accountId);
    return true;
  }

  abandon(accountId: string): void {
    const trial = this.running.get(accountId);
    if (!trial) return;
    this.world.enemies.delete(trial.enemyId);
    this.running.delete(accountId);
  }

  /** A won trial's challenger is taken off once it has fallen. */
  reap(): void {
    for (const t of [...this.running.values()]) if (t.done) this.abandon(t.accountId);
  }

  dispose(): void { for (const accountId of [...this.running.keys()]) this.abandon(accountId); }
}
