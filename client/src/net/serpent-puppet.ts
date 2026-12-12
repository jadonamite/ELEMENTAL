import { Group, type Camera, type Scene, Vector3 } from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import type { EnemyView } from '../../../shared/src/net/index.js';
import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { SERPENT_TUNING, serpentSwims, type SerpentState } from '../../../shared/src/world/atlas/serpent.js';
import { RiverSerpent } from '../monsters/river-serpent.js';
import { NetEnemy, type PuppetTemplate } from './puppets.js';

/** An empty template: the serpent is built here, not cloned from a loaded model. */
const NOTHING: PuppetTemplate = { model: new Group(), clips: [], scale: 1, barHeight: 3.2 };

const STATES: readonly string[] = ['lurk', 'rise', 'strike', 'lash-windup', 'lash', 'recover', 'sink'];

/** Reads the server's shown state into the serpent's own: its phases by name, `dead` as its death. */
export function serpentStateOf(state: string): SerpentState {
  if (state === 'dead') return 'death';
  return STATES.includes(state) ? state as SerpentState : 'lurk';
}

/**
 * A river serpent in the open world's waters as the game server moves it: the same body the browser draws offline,
 * its head where the server has it, rearing, striking, lashing and lying stunned in the server's time. Hits are
 * still judged by the server; the point a swing aims at is its head on the water.
 */
export class NetSerpent extends NetEnemy {
  private readonly body: RiverSerpent;
  private readonly water: number;

  constructor(view: EnemyView, scene: Scene, hudRoot: HTMLElement, private readonly walker: () => Vector3 | null) {
    super(view, NOTHING, scene, hudRoot, 0);
    this.water = worldGround(view.x, view.z).water ?? 0;
    this.body = new RiverSerpent({ x: view.x, y: this.water, z: view.z }, this.water, serpentSwims);
    scene.add(this.body.model);
    this.model.position.set(view.x, this.water, view.z);
  }

  override get radius(): number { return SERPENT_TUNING.radius; }

  override struck(): void { this.body.flashHit(); }

  override update(serverNow: number, dt: number, _world: RAPIER.World, _exclude?: RAPIER.RigidBody): void {
    if (!this.track.ready) return;
    const shown = this.track.update(serverNow, dt);
    this.body.follow(dt, shown.x, shown.z, shown.facing, serpentStateOf(this.view.state), this.view.hp, this.walker());
    this.model.position.set(shown.x, this.water, shown.z);
  }

  override drawBar(camera: Camera, point: Vector3): void {
    this.model.position.y = this.water + this.body.height - NOTHING.barHeight + 0.6;
    super.drawBar(camera, point);
    this.model.position.y = this.water;
  }

  override dispose(): void {
    this.body.dispose();
    super.dispose();
  }
}
