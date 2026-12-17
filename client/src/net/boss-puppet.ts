import { Group, type Camera, type Scene, type Vector3 } from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { BOSS_MOVES } from '../../../shared/src/economy/world-boss.js';
import type { Element } from '../../../shared/src/index.js';
import type { EnemyView } from '../../../shared/src/net/index.js';
import { StrikeTelegraph, UnnamedModel, type UnnamedPose } from '../monsters/unnamed.js';
import { NetEnemy, type PuppetTemplate } from './puppets.js';

/** An empty template: the boss and its parts are built here, not cloned from a loaded model. */
const NOTHING: PuppetTemplate = { model: new Group(), clips: [], scale: 1, barHeight: 16 };

/** How long the Unnamed takes to sink out of sight when it falls or the Hollow closes. */
export const SINK_SECONDS = 6;

/** Reads the server's shown state into the pose to draw: `strike:slam`, `strike:sweep`, `dead` or idle. */
export function poseOf(state: string): UnnamedPose {
  if (state === 'strike:slam') return 'slam';
  if (state === 'strike:sweep') return 'sweep';
  if (state === 'dead') return 'dead';
  return 'idle';
}

/**
 * Follows the server's state into the pose shown and how long it has been shown. A strike plays out its windup and
 * blow even after the server's state has gone back to idle (the blow lands as the state changes), then settles.
 */
export class BossPoseClock {
  pose: UnnamedPose = 'idle';
  t = 0;
  private last: UnnamedPose = 'idle';
  /** Set the moment a blow lands, for the caller to read once. */
  landed: 'slam' | 'sweep' | null = null;

  step(state: string, dt: number): void {
    const next = poseOf(state);
    this.t += dt;
    if (next !== this.last) {
      if (next === 'slam' || next === 'sweep' || next === 'dead' || (this.pose === 'dead' && next === 'idle')) { this.pose = next; this.t = 0; }
      this.last = next;
    }
    if (this.pose === 'slam' || this.pose === 'sweep') {
      const windup = BOSS_MOVES[this.pose].windup;
      if (this.t - dt < windup && this.t >= windup) this.landed = this.pose;
      if (this.t > windup + 1.4) { this.pose = 'idle'; this.t = 0; }
    }
  }

  /** 0 to 1 while it sinks after falling or going to sleep. */
  get sink(): number { return this.pose === 'dead' ? Math.min(1, this.t / SINK_SECONDS) : 0; }
}

/**
 * The world boss as the server moves it: it stands on its dais and turns, its strikes drawn from `shownState` with
 * their warning on the ground. While it is awake its body stands there too, as wide as the server's, so the hero
 * walks up to it and not through it. Its health shows in the boss bar at the top of the screen, not over its head.
 */
export class NetBoss extends NetEnemy {
  private readonly body = new UnnamedModel();
  private readonly telegraph = new StrikeTelegraph();
  private readonly clock = new BossPoseClock();
  /** Called the moment a blow lands, for the sound and the shake. */
  onLand: ((move: 'slam' | 'sweep') => void) | null = null;

  constructor(view: EnemyView, scene: Scene, hudRoot: HTMLElement) {
    super(view, NOTHING, scene, hudRoot, 0);
    this.model.add(this.body.root, this.telegraph.root);
    this.bar.style.display = 'none';
  }

  setElement(element: Element): void {
    if (this.body.shownElement !== element) this.body.setElement(element);
  }

  override struck(): void { this.body.struck(); }

  override update(serverNow: number, dt: number, world: RAPIER.World, exclude?: RAPIER.RigidBody): void {
    if (!this.track.ready) return;
    const shown = this.track.update(serverNow, dt);
    this.model.position.set(shown.x, 0, shown.z);
    this.model.rotation.y = shown.facing;
    // Its body stands on the dais while it is awake, as the server's does, and is gone while it sleeps.
    this.stand(world, shown.x, this.ground(world, shown.x, shown.z, exclude), shown.z);
    this.clock.step(this.view.state, dt);
    this.body.pose(this.clock.pose, this.clock.t, dt, this.clock.sink);
    this.telegraph.show(this.clock.pose, this.clock.t);
    const landed = this.clock.landed;
    this.clock.landed = null;
    if (landed) this.onLand?.(landed);
  }

  override drawBar(_camera: Camera, _point: Vector3): void { this.bar.style.display = 'none'; }

  override dispose(): void {
    this.body.dispose();
    this.telegraph.dispose();
    super.dispose();
  }
}

/** One of the rival guild, the Ashen Hand: a bender with their name over their head. */
export class NetRival extends NetEnemy {
  private readonly tag: HTMLDivElement;
  private name = '';

  constructor(view: EnemyView, template: PuppetTemplate, scene: Scene, hudRoot: HTMLElement, startY: number) {
    super(view, template, scene, hudRoot, startY);
    this.tag = document.createElement('div');
    this.tag.className = 'rival-tag';
    hudRoot.appendChild(this.tag);
  }

  named(name: string, element: Element, stance: string): void {
    if (this.name === name && this.tag.dataset.element === element && this.tag.dataset.stance === stance) return;
    this.name = name;
    this.tag.textContent = name;
    this.tag.dataset.element = element;
    this.tag.dataset.stance = stance;
  }

  override drawBar(camera: Camera, point: Vector3): void {
    super.drawBar(camera, point);
    if (!this.alive || !this.name) { this.tag.style.display = 'none'; return; }
    point.copy(this.model.position).setY(this.model.position.y + this.barHeight + 0.35).project(camera);
    const visible = point.z < 1 && Math.abs(point.x) < 1.1 && Math.abs(point.y) < 1.1;
    this.tag.style.display = visible ? '' : 'none';
    if (!visible) return;
    const x = (point.x + 1) / 2 * window.innerWidth, y = (1 - point.y) / 2 * window.innerHeight;
    this.tag.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%)`;
  }

  override dispose(): void {
    this.tag.remove();
    super.dispose();
  }
}
