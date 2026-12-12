import RAPIER from '@dimforge/rapier3d-compat';
import {
  AdditiveBlending,
  BoxGeometry,
  CircleGeometry,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  Mesh,
  MeshBasicMaterial,
  PointLight,
  RingGeometry,
  type Material,
  type Scene,
} from 'three';
import { bossElement, FLOOD_SLOW, HOLLOW, PHASE_HAZARDS, type PhaseHazard } from '../../../shared/src/economy/world-boss.js';
import { ELEMENTS, type Element } from '../../../shared/src/index.js';
import { createWaterMaterial } from './effects.js';

export interface HazardSpot { x: number; z: number; r: number }

/** The hazard as the boss message reports it. */
export interface HazardView {
  kind: PhaseHazard['kind'];
  phase: 'calm' | 'warn' | 'active';
  spots: HazardSpot[];
  /** Seconds left in this phase. */
  left: number;
}

/** How long a shove from the boss carries a fighter, seconds. */
export const SHOVE_SECONDS = 0.4;
/** How far below the floor a body has fallen into the pit; offline the road brings it back to the causeway. */
export const PIT_DEPTH = -6;

/** A shove from the server as a velocity to carry the controller with for SHOVE_SECONDS. */
export function shoveVelocity(dx: number, dz: number): { x: number; z: number } {
  return { x: dx / SHOVE_SECONDS, z: dz / SHOVE_SECONDS };
}

/** The element to show offline: ?bossElement= picks one for a look at each phase, else today's. */
export function offlineElement(params: URLSearchParams, now: number): Element {
  const asked = params.get('bossElement')?.toUpperCase();
  return (ELEMENTS as readonly string[]).includes(asked ?? '') ? asked as Element : bossElement(now);
}

/** The flood's water line over the floor while it stands, and how far below the floor it lies drained. */
export const FLOOD_LEVEL = 0.38;
const DRAINED = -0.6;
/** How tall a stone pillar stands once risen. */
export const PILLAR_HEIGHT = 5.2;

/** Whether a body wading in the Hollow's flood is slowed: everyone but the AQUES, whose element it is. */
export function floodSlow(hazard: HazardView | null, element: Element | null): number {
  if (!hazard || hazard.kind !== 'flood' || hazard.phase !== 'active') return 1;
  return element === 'AQUES' ? 1 : FLOOD_SLOW;
}

/** How high the flood stands for a phase and the seconds left in it. */
export function floodLevel(hazard: HazardView | null): number {
  if (!hazard || hazard.kind !== 'flood') return DRAINED;
  if (hazard.phase === 'warn') {
    const k = 1 - hazard.left / PHASE_HAZARDS.AQUES.warn;
    return DRAINED + (FLOOD_LEVEL - DRAINED) * Math.max(0, Math.min(1, k));
  }
  if (hazard.phase === 'active') return hazard.left < 1.5 ? DRAINED + (FLOOD_LEVEL - DRAINED) * (hazard.left / 1.5) : FLOOD_LEVEL;
  return DRAINED;
}

/** One marked spot: its warning ring, and its fire or its pillar of stone once the hazard comes. */
interface Mark {
  spot: HazardSpot;
  root: Group;
  ring: Mesh;
  core: Mesh;
  flames: Mesh[];
  pillar: Mesh | null;
  solid: RAPIER.Collider | null;
  light: PointLight | null;
  rise: number;
}

/**
 * The Unnamed's phase hazards drawn in the Hollow, from what the server says of them each half second:
 * the burning ground under IGNIS (rings that blaze), the flood under AQUES (the floor goes under water and all but
 * the AQUES wade), the stone under TERRA (rings that crack and throw up pillars, which then stand as cover), and
 * the gale under AURA (the wind wheels round the boss and throws everyone outward).
 */
export class HollowFx {
  readonly root = new Group();
  private hazard: HazardView | null = null;
  private marks: Mark[] = [];
  private readonly ringWarn = new MeshBasicMaterial({ color: 0xff6a22, transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide });
  private readonly coreWarn = new MeshBasicMaterial({ color: 0xff3a10, transparent: true, opacity: 0.12, depthWrite: false, side: DoubleSide });
  private readonly flame = new MeshBasicMaterial({ color: 0xff7a2a, transparent: true, opacity: 0.75, blending: AdditiveBlending, depthWrite: false });
  private readonly crack = new MeshBasicMaterial({ color: 0xd8a050, transparent: true, opacity: 0.5, depthWrite: false, side: DoubleSide });
  private readonly wind = new MeshBasicMaterial({ color: 0xeef4ff, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide });
  private readonly water = createWaterMaterial('fresh');
  private readonly flood: Mesh;
  private readonly streamers: Mesh[] = [];
  private readonly ringG = new RingGeometry(0.82, 1, 40);
  private readonly coreG = new CircleGeometry(1, 40);
  private readonly flameG = new ConeGeometry(0.4, 1.6, 6, 1, true);
  private readonly pillarG = new CylinderGeometry(0.85, 1, PILLAR_HEIGHT, 9);
  private readonly streamerG = new BoxGeometry(0.06, 0.06, 3.2);
  private readonly floodG = new CircleGeometry(HOLLOW.floor + 0.2, 96);
  private time = 0;
  private gust = 0;

  constructor(scene: Scene, private readonly world: RAPIER.World, private readonly stone: Material) {
    this.water.transparent = true;
    this.water.opacity = 0.82;
    this.flood = new Mesh(this.floodG, this.water);
    this.flood.rotation.x = -Math.PI / 2;
    this.flood.position.y = DRAINED;
    this.flood.visible = false;
    this.flood.receiveShadow = true;
    this.root.add(this.flood);
    for (let i = 0; i < 48; i++) {
      const s = new Mesh(this.streamerG, this.wind);
      s.userData = { a: (i / 48) * Math.PI * 2, r: 6 + (i % 6) * 4, y: 0.6 + (i % 5) * 1.1 };
      this.streamers.push(s);
      this.root.add(s);
    }
    scene.add(this.root);
  }

  /** The server's latest word on the hazard. */
  set(hazard: HazardView | null): void {
    const before = this.hazard;
    this.hazard = hazard;
    const spots = hazard && (hazard.kind === 'burning' || hazard.kind === 'stone') && hazard.phase !== 'calm' ? hazard.spots : [];
    const same = (a: HazardSpot, b: HazardSpot): boolean => Math.abs(a.x - b.x) < 0.05 && Math.abs(a.z - b.z) < 0.05;
    // Marks that are gone sink away; new spots get a mark.
    for (const m of this.marks) if (!spots.some((s) => same(s, m.spot))) this.drop(m);
    this.marks = this.marks.filter((m) => spots.some((s) => same(s, m.spot)));
    for (const s of spots) if (!this.marks.some((m) => same(m.spot, s))) this.marks.push(this.mark(s, hazard!.kind));
    if (hazard?.kind === 'gale' && hazard.phase === 'active' && before?.phase !== 'active') this.gust = 1;
  }

  /** How much the flood slows a body of `element` right now. */
  slowFor(element: Element | null): number { return floodSlow(this.hazard, element); }

  private mark(spot: HazardSpot, kind: PhaseHazard['kind']): Mark {
    const root = new Group();
    root.position.set(spot.x, 0, spot.z);
    const ring = new Mesh(this.ringG, kind === 'stone' ? this.crack : this.ringWarn);
    const core = new Mesh(this.coreG, kind === 'stone' ? this.crack : this.coreWarn);
    for (const m of [ring, core]) { m.rotation.x = -Math.PI / 2; m.scale.setScalar(spot.r); m.renderOrder = 2; root.add(m); }
    ring.position.y = 0.07; core.position.y = 0.06;
    const flames: Mesh[] = [];
    let light: PointLight | null = null;
    if (kind === 'burning') {
      for (let i = 0; i < 7; i++) {
        const f = new Mesh(this.flameG, this.flame);
        const a = (i / 7) * Math.PI * 2;
        f.position.set(Math.sin(a) * spot.r * 0.55, 0.8, Math.cos(a) * spot.r * 0.55);
        f.visible = false;
        flames.push(f); root.add(f);
      }
      light = new PointLight(0xff6a22, 0, spot.r * 4, 1.8);
      light.position.y = 1.4;
      root.add(light);
    }
    this.root.add(root);
    return { spot, root, ring, core, flames, pillar: null, solid: null, light, rise: 0 };
  }

  private drop(m: Mark): void {
    if (m.solid) this.world.removeCollider(m.solid, false);
    m.solid = null;
    m.root.removeFromParent();
  }

  update(dt: number): void {
    this.time += dt;
    const h = this.hazard;
    // The flood: up under the warning, standing while it lasts, draining at the end.
    const target = floodLevel(h);
    this.flood.position.y += (target - this.flood.position.y) * Math.min(1, dt * 3);
    this.flood.visible = this.flood.position.y > DRAINED + 0.02;
    for (const m of this.marks) {
      const active = h?.phase === 'active';
      const pulse = 0.5 + 0.5 * Math.sin(this.time * 9);
      if (h?.kind === 'burning') {
        this.ringWarn.opacity = active ? 0.8 : 0.35 + 0.35 * pulse;
        this.coreWarn.opacity = active ? 0.4 : 0.1 + 0.08 * pulse;
        for (const [i, f] of m.flames.entries()) {
          f.visible = active;
          f.scale.set(1, 0.7 + 0.5 * Math.abs(Math.sin(this.time * 7 + i * 1.7)), 1);
        }
        if (m.light) m.light.intensity = active ? 30 + 10 * pulse : 4 * pulse;
      }
      if (h?.kind === 'stone') {
        this.crack.opacity = active ? 0.2 : 0.3 + 0.4 * pulse;
        if (active && !m.pillar) {
          // The pillar rises out of the floor and stands as cover; it is solid from the moment it starts up.
          m.pillar = new Mesh(this.pillarG, this.stone);
          m.pillar.castShadow = true; m.pillar.receiveShadow = true;
          const r = m.spot.r * 0.8;
          m.pillar.scale.set(r, 1, r);
          m.root.add(m.pillar);
          m.solid = this.world.createCollider(RAPIER.ColliderDesc.cylinder(PILLAR_HEIGHT / 2, r).setTranslation(m.spot.x, PILLAR_HEIGHT / 2, m.spot.z));
        }
        if (m.pillar) {
          m.rise = Math.min(1, m.rise + dt / 0.3);
          m.pillar.position.y = -PILLAR_HEIGHT / 2 + PILLAR_HEIGHT * m.rise;
          // A shudder while it is still coming up.
          m.pillar.position.x = m.rise < 1 ? Math.sin(this.time * 60) * 0.05 : 0;
        }
      }
    }
    // The gale: streamers wheel round the boss under the warning, then rush outward with the gust.
    const gale = h?.kind === 'gale' && h.phase !== 'calm';
    this.gust = Math.max(0, this.gust - dt / 1.2);
    this.wind.opacity += ((gale ? 0.55 : 0) - this.wind.opacity) * Math.min(1, dt * 4);
    for (const s of this.streamers) {
      s.visible = this.wind.opacity > 0.02;
      if (!s.visible) continue;
      const u = s.userData as { a: number; r: number; y: number };
      u.a += dt * (1.4 + 3 * (h?.phase === 'warn' ? 1 : 0));
      const r = u.r + (this.gust > 0 ? (1 - this.gust) * 26 : 0);
      s.position.set(Math.sin(u.a) * r, u.y, Math.cos(u.a) * r);
      s.rotation.y = u.a + Math.PI / 2;
    }
  }

  dispose(): void {
    for (const m of this.marks) this.drop(m);
    this.marks = [];
    this.root.removeFromParent();
    for (const g of [this.ringG, this.coreG, this.flameG, this.pillarG, this.streamerG, this.floodG]) g.dispose();
    for (const m of [this.ringWarn, this.coreWarn, this.flame, this.crack, this.wind, this.water]) m.dispose();
  }
}
