import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3, type Material, type Scene } from 'three';
import { counterOf, HOLLOW } from '../../../shared/src/economy/world-boss.js';
import type { Element } from '../../../shared/src/index.js';
import { UnnamedModel } from '../monsters/unnamed.js';
import type { NetBoss } from '../net/boss-puppet.js';
import { NetRival } from '../net/boss-puppet.js';
import { BossHud, fellLine, type BossFell, type BossView } from '../ui/boss-hud.js';
import { HollowFx, offlineElement, PIT_DEPTH, SHOVE_SECONDS, shoveVelocity } from './hollow-fx.js';

export { offlineElement, PIT_DEPTH, SHOVE_SECONDS, shoveVelocity } from './hollow-fx.js';

export interface HollowFightHost {
  scene: Scene;
  world: RAPIER.World;
  stone: Material;
  notice(message: string): void;
  /** A blow of the boss landed: thud and shake. `near` is 0 far off to 1 under it. */
  landed(move: 'slam' | 'sweep', near: number): void;
  position(): Vector3;
}

/** The session's side of the fight: its room channel, the boss it draws and the rivals. */
export interface HollowSession {
  channel: { on(type: string, h: (m: unknown) => void): void; send(type: string, m: unknown): void };
  readonly enemies: Map<string, unknown>;
  readonly boss: NetBoss | null;
  onBossLand: ((move: 'slam' | 'sweep', boss: NetBoss) => void) | null;
}

/**
 * The fight in the Hollow on this page: the boss bar, the phase hazards, the boss's shoves, and what the room says
 * when the Unnamed falls or the Hollow sinks. Offline nobody fights it: it stands on its dais in today's element
 * and the bar says to play online.
 */
export class HollowFight {
  readonly hud = new BossHud();
  readonly fx: HollowFx;
  private offlineBoss: UnnamedModel | null = null;
  /** The offline boss's legs, solid in the dais; online the room's boss stands its own body, awake or not. */
  private offlineLegs: RAPIER.Collider | null;
  private shove: { x: number; z: number; left: number } | null = null;
  private readonly impulse = new Vector3();
  private view: BossView | null = null;

  constructor(private readonly host: HollowFightHost, params: URLSearchParams) {
    this.fx = new HollowFx(host.scene, host.world, host.stone);
    // Its legs stand in the dais: nobody walks through the Unnamed. Online the boss the room runs has its own body.
    this.offlineLegs = host.world.createCollider(RAPIER.ColliderDesc.cylinder(7, 2.6).setTranslation(HOLLOW.boss.x, 7, HOLLOW.boss.z));
    const element = offlineElement(params, Date.now());
    this.offlineBoss = new UnnamedModel();
    this.offlineBoss.setElement(element);
    this.offlineBoss.root.position.set(HOLLOW.boss.x, 0, HOLLOW.boss.z);
    host.scene.add(this.offlineBoss.root);
    this.hud.offline(element, counterOf(element));
  }

  goOnline(session: HollowSession): void {
    this.offlineBoss?.dispose();
    this.offlineBoss = null;
    this.dropLegs();
    const ch = session.channel;
    ch.on('boss', (raw) => {
      const v = raw as BossView;
      this.view = v;
      this.hud.set(v);
      this.fx.set(v.hazard);
      session.boss?.setElement(v.element);
      for (const r of v.rivals) {
        const e = session.enemies.get(r.id);
        if (e instanceof NetRival) e.named(r.name, r.element, r.stance);
      }
    });
    ch.on('boss_fell', (raw) => this.host.notice(fellLine(raw as BossFell)));
    ch.on('boss_sinks', (raw) => {
      const g = (raw as { grace?: number }).grace ?? 20;
      this.host.notice(`The Unnamed sinks back into the dark. Walk up the causeway, or the road takes you up in ${g} s.`);
    });
    ch.on('boss_shove', (raw) => {
      const m = raw as { dx?: number; dz?: number };
      if (typeof m.dx !== 'number' || typeof m.dz !== 'number') return;
      const v = shoveVelocity(m.dx, m.dz);
      this.shove = { ...v, left: SHOVE_SECONDS };
    });
    session.onBossLand = (move, boss) => {
      const d = boss.model.position.distanceTo(this.host.position());
      this.host.landed(move, Math.max(0, Math.min(1, 1 - (d - 4) / 30)));
    };
    ch.send('boss_open', {});
  }

  /** The element the boss holds now, as the room last said or as shown offline. */
  get element(): Element | null { return this.view?.element ?? this.offlineBoss?.shownElement ?? null; }

  /** How much the flood slows a fighter of this element (1 when they move freely). */
  slowFor(element: Element | null): number { return this.fx.slowFor(element); }

  /** The shove carrying the hero this physics tick, if any. */
  impulseFor(dt: number): Vector3 | undefined {
    if (!this.shove) return undefined;
    this.shove.left -= dt;
    if (this.shove.left <= 0) { this.shove = null; return undefined; }
    return this.impulse.set(this.shove.x, 0, this.shove.z);
  }

  /** Per frame. Returns true when, offline, the hero has fallen into the pit and should stand at the causeway again. */
  update(dt: number, offline: boolean): boolean {
    this.fx.update(dt);
    this.offlineBoss?.pose('idle', 0, dt);
    return offline && this.host.position().y < PIT_DEPTH;
  }

  private dropLegs(): void {
    if (this.offlineLegs) this.host.world.removeCollider(this.offlineLegs, false);
    this.offlineLegs = null;
  }

  dispose(): void {
    this.hud.dispose();
    this.fx.dispose();
    this.offlineBoss?.dispose();
    this.dropLegs();
  }
}
