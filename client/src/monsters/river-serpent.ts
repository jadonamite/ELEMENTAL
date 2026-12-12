import {
  BoxGeometry,
  ConeGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  RingGeometry,
  SphereGeometry,
  Vector3,
} from 'three';
import type { HoundDamageResult, HoundQuarry } from './hound.js';
import { SERPENT_TUNING, serpentScale, type SerpentState } from '../../../shared/src/world/atlas/serpent.js';

/**
 * The river serpent of AQUES (docs/LORE.md: "river serpents near AQUES"): unnamed power in the shape of the delta's
 * great eels. It lies alone in deep water off a path and never leaves it. When someone comes close it rears out of the
 * water, its gill frills flaring blue (the warning), and strikes; close in, it lashes with its tail instead. After an
 * attack it lies with its head on the surface and its gills open and glowing: that is when it can be hurt properly.
 * Under the water it takes little harm. TERRA's stone hurts it most, AQUES's own element barely at all.
 */

export { SERPENT_TUNING, type SerpentState };

/** Answers whether (x, z) is water deep enough to swim in. */
export type SwimTest = (x: number, z: number) => boolean;

/** What a blow does to a serpent: element, where it lands, and whether its head is up and its gills open. */
export function serpentDamage(base: number, opts: { element?: string | undefined; state: SerpentState; nearGills: boolean }): HoundDamageResult {
  const { scale, weak } = serpentScale(opts);
  return { damage: Math.max(0, Math.round(base * scale)), isWeakSpot: weak, stagger: false, staggerDuration: 0 };
}

const SEGMENTS = 18;
const SPACING = 0.55;
/** Segments that lift out of the water as its neck when it rears. */
const NECK = 6;

export class RiverSerpent {
  readonly kind = 'river_serpent';
  readonly element = 'AQUES';
  readonly model = new Group();
  /** The base of its neck at the surface: where it is, for the fight and the camera. */
  readonly position = new Vector3();
  readonly controller = this;
  readonly maxHealth: number = SERPENT_TUNING.maxHealth;
  readonly radius = 0.95;
  health: number = this.maxHealth;
  facing = 0;
  state: SerpentState = 'lurk';
  /** The tip of its jaw, in the world. */
  readonly head = new Vector3();

  private readonly lair = new Vector3();
  private readonly trail: Vector3[] = [];
  private readonly segments: Group[] = [];
  private readonly headGroup = new Group();
  private readonly jaw = new Group();
  private readonly gills: Mesh[] = [];
  private readonly ripple: Mesh;
  private readonly scale = new MeshStandardMaterial({ color: 0x1b3a4a, roughness: 0.28, metalness: 0.12, flatShading: true });
  private readonly belly = new MeshStandardMaterial({ color: 0x8ea79c, roughness: 0.5, flatShading: true });
  private readonly fin = new MeshStandardMaterial({ color: 0x235f78, emissive: 0x168fe0, emissiveIntensity: 0.6, roughness: 0.4, flatShading: true, side: DoubleSide });
  private readonly gillMaterial = new MeshStandardMaterial({ color: 0x1d6a8a, emissive: 0x3ad0ff, emissiveIntensity: 0.3, roughness: 0.35, flatShading: true, side: DoubleSide });
  private readonly eye = new MeshStandardMaterial({ color: 0xbff8ff, emissive: 0x7fe8ff, emissiveIntensity: 2.2 });
  private readonly tooth = new MeshStandardMaterial({ color: 0xe6dfcb, roughness: 0.6, flatShading: true });
  private readonly rippleMaterial = new MeshBasicMaterial({ color: 0xcfeeff, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide });
  private readonly geometries = [
    new IcosahedronGeometry(1, 1), new BoxGeometry(1, 1, 1), new ConeGeometry(1, 1, 5), new SphereGeometry(1, 8, 6), new RingGeometry(0.7, 1, 32),
  ];
  private readonly target = new Vector3();
  private readonly strikeFrom = new Vector3();
  private readonly strikeTo = new Vector3();
  private readonly step = new Vector3();
  private timer = 0;
  private clock = 0;
  private flash = 0;
  private attackHit = false;
  private turn = 1;
  private lift = 0;
  private disposed = false;

  constructor(spawn: { x: number; y: number; z: number }, private readonly waterY: number, private readonly swim: SwimTest) {
    this.lair.set(spawn.x, waterY, spawn.z);
    this.position.copy(this.lair);
    for (let i = 0; i < SEGMENTS * 4; i++) this.trail.push(new Vector3(spawn.x, waterY, spawn.z + i * SPACING * 0.25));
    this.model.name = 'River Serpent';
    this.build();
    this.ripple = this.part(this.model, 4, this.rippleMaterial, 0, 0, 0, 1.6, 1.6, 1);
    this.ripple.rotation.x = -Math.PI / 2; this.ripple.castShadow = false;
    this.pose(0);
  }

  get alive(): boolean { return this.health > 0; }
  /** How tall it stands out of the water, for blows and bolts to find it. */
  get height(): number { return 1.1 + this.lift * 2.4; }

  private part(parent: Group, geometry: number, material: MeshStandardMaterial | MeshBasicMaterial,
    x: number, y: number, z: number, sx: number, sy: number, sz: number): Mesh {
    const mesh = new Mesh(this.geometries[geometry]!, material);
    mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz);
    mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
    return mesh;
  }

  private build(): void {
    for (let i = 0; i < SEGMENTS; i++) {
      const t = i / (SEGMENTS - 1);
      const r = 0.5 * (1 - Math.pow(t, 1.5) * 0.82) * (i < 2 ? 0.86 : 1);
      const seg = new Group();
      // Each segment's local +z points toward its head; the body is a scaled lump overlapping the next.
      this.part(seg, 0, this.scale, 0, 0, 0, r, r * 0.88, SPACING * 0.95);
      this.part(seg, 0, this.belly, 0, -r * 0.42, 0, r * 0.78, r * 0.42, SPACING * 0.85);
      const dorsal = this.part(seg, 2, this.fin, 0, r * 0.95, -0.05, 0.05, r * 0.9 + 0.12, SPACING * 0.7);
      dorsal.rotation.x = -0.35;
      if (i % 3 === 1 && i < SEGMENTS - 3) {
        for (const side of [-1, 1]) {
          const spine = this.part(seg, 2, this.scale, side * r * 0.75, r * 0.35, 0, 0.07, r * 0.6, 0.07);
          spine.rotation.z = -side * 1.0;
        }
      }
      if (i === SEGMENTS - 1) {
        const tail = this.part(seg, 2, this.fin, 0, 0, -0.5, 0.06, 0.9, 0.6);
        tail.rotation.x = -Math.PI / 2;
      }
      this.model.add(seg);
      this.segments.push(seg);
    }
    // The head: a long skull, a heavy snout, a hinged jaw full of teeth, burning eyes and three gill frills a side.
    const h = this.headGroup;
    this.part(h, 0, this.scale, 0, 0.05, 0.1, 0.46, 0.36, 0.62);
    this.part(h, 1, this.scale, 0, 0.02, 0.62, 0.42, 0.22, 0.62).rotation.x = 0.08;
    this.part(h, 0, this.scale, 0, 0.26, -0.05, 0.22, 0.18, 0.4);
    for (const side of [-1, 1]) {
      this.part(h, 3, this.eye, side * 0.27, 0.16, 0.38, 0.07, 0.05, 0.08);
      const brow = this.part(h, 2, this.scale, side * 0.24, 0.3, 0.26, 0.08, 0.3, 0.08);
      brow.rotation.set(-1.1, 0, -side * 0.5);
      for (let k = 0; k < 3; k++) {
        const gill = this.part(h, 2, this.gillMaterial, side * (0.4 + k * 0.04), 0.02 - k * 0.08, -0.25 - k * 0.12, 0.05, 0.5 - k * 0.08, 0.26);
        gill.rotation.set(0.2, 0, -side * (1.2 + k * 0.15));
        this.gills.push(gill);
      }
      for (let k = 0; k < 4; k++) {
        const fang = this.part(h, 2, this.tooth, side * 0.17, -0.12, 0.45 + k * 0.17, 0.03, k === 0 ? 0.16 : 0.1, 0.03);
        fang.rotation.x = Math.PI;
      }
    }
    this.jaw.position.set(0, -0.1, 0.05);
    this.part(this.jaw, 1, this.belly, 0, -0.06, 0.48, 0.36, 0.1, 0.78);
    this.part(this.jaw, 1, this.scale, 0, -0.12, 0.44, 0.4, 0.1, 0.8);
    for (const side of [-1, 1]) for (let k = 0; k < 3; k++) this.part(this.jaw, 2, this.tooth, side * 0.14, 0.04, 0.5 + k * 0.2, 0.025, 0.09, 0.025);
    h.add(this.jaw);
    this.model.add(h);
  }

  private enter(state: SerpentState): void { this.state = state; this.timer = 0; this.attackHit = false; }

  hit(amount: number, at: Vector3, _origin: Vector3, element?: string): HoundDamageResult {
    if (!this.alive) return { damage: 0, isWeakSpot: false, stagger: false, staggerDuration: 0 };
    const result = serpentDamage(amount, { element, state: this.state, nearGills: at.distanceToSquared(this.headGroup.position) < 1.5 * 1.5 });
    this.health = Math.max(0, this.health - result.damage);
    this.flash = 0.12;
    if (!this.alive) this.enter('death');
    // A hard blow while it lies stunned cuts the rest short: it sinks back to gather itself.
    else if (this.state === 'recover' && result.isWeakSpot && this.timer > SERPENT_TUNING.recoverSeconds * 0.6) this.enter('sink');
    return result;
  }

  /** Where it can swim toward (x, z): the nearest water in its range on the straight line from its lair. */
  private waterToward(x: number, z: number, out: Vector3): Vector3 {
    const dx = x - this.lair.x, dz = z - this.lair.z, d = Math.hypot(dx, dz) || 1;
    let best = 0;
    for (let r = 0; r <= Math.min(d, SERPENT_TUNING.range); r += 1) {
      if (!this.swim(this.lair.x + (dx / d) * r, this.lair.z + (dz / d) * r)) break;
      best = r;
    }
    return out.set(this.lair.x + (dx / d) * best, this.waterY, this.lair.z + (dz / d) * best);
  }

  update(dt: number, quarry: HoundQuarry): void {
    if (this.disposed) return;
    this.timer += dt; this.clock += dt; this.flash = Math.max(0, this.flash - dt);
    const T = SERPENT_TUNING;
    const front = this.trail[0]!;
    const dx = quarry.position.x - front.x, dz = quarry.position.z - front.z;
    const distance = Math.hypot(dx, dz), heading = Math.atan2(dx, dz);
    let speed = 0;
    if (this.alive) {
      if (!quarry.alive && this.state !== 'lurk' && this.state !== 'sink') this.enter('sink');
      switch (this.state) {
        case 'lurk': {
          if (quarry.alive && quarry.position.distanceTo(this.lair) < T.range + 14) this.waterToward(quarry.position.x, quarry.position.z, this.target);
          else this.target.set(this.lair.x + Math.sin(this.clock * 0.3) * 6, this.waterY, this.lair.z + Math.cos(this.clock * 0.3) * 6);
          speed = Math.min(T.swimSpeed, Math.hypot(this.target.x - front.x, this.target.z - front.z) * 2);
          if (quarry.alive && this.timer > 1.2 && Math.abs(quarry.position.y - this.waterY) < 3.5) {
            if (distance < T.lashReach) this.enter('lash-windup');
            else if (distance < T.riseReach) this.enter('rise');
          }
          break;
        }
        case 'rise':
          this.facing = turnToward(this.facing, heading, dt * 3);
          if (this.timer >= T.riseSeconds) {
            this.strikeFrom.copy(this.headGroup.position);
            const reach = Math.min(T.strikeReach, distance + 0.6);
            this.strikeTo.set(front.x + Math.sin(this.facing) * reach, quarry.position.y + 0.9, front.z + Math.cos(this.facing) * reach);
            this.enter('strike');
          }
          break;
        case 'strike':
          if (!this.attackHit && this.timer >= T.strikeSeconds * 0.45) {
            const jaw = this.headGroup.position;
            const chest = quarry.position.clone().setY(quarry.position.y + 0.9);
            if (jaw.distanceTo(chest) < 1.5) { this.attackHit = true; quarry.takeHit?.(T.strikeDamage, this.position); }
          }
          if (this.timer >= T.strikeSeconds) this.enter('recover');
          break;
        case 'lash-windup':
          this.facing = turnToward(this.facing, heading + Math.PI, dt * 2.5);
          if (this.timer >= T.lashWindupSeconds) { this.turn = -this.turn; this.enter('lash'); }
          break;
        case 'lash':
          this.facing += this.turn * dt * 7;
          if (!this.attackHit && this.timer >= 0.15 && distance < 4.6) { this.attackHit = true; quarry.takeHit?.(T.lashDamage, this.position); }
          if (this.timer >= T.lashSeconds) { this.enter('recover'); this.timer = T.recoverSeconds * 0.4; }
          break;
        case 'recover': if (this.timer >= T.recoverSeconds) this.enter('sink'); break;
        case 'sink': if (this.timer >= T.sinkSeconds) this.enter('lurk'); break;
        case 'death': break;
      }
    }
    if (speed > 0) {
      this.step.set(this.target.x - front.x, 0, this.target.z - front.z);
      const len = this.step.length();
      if (len > 0.01) {
        const want = Math.atan2(this.step.x, this.step.z);
        this.facing = turnToward(this.facing, want, dt * 2.4);
        const nx = front.x + Math.sin(this.facing) * speed * dt, nz = front.z + Math.cos(this.facing) * speed * dt;
        if (this.swim(nx, nz)) this.advance(nx, nz);
      }
    }
    this.pose(dt);
  }

  /**
   * Drawn as the game server plays it: its head on the water at (x, z), turned to `facing`, in the server's state.
   * The body follows the path the head swims, as when the browser plays it alone. `toward` is the one it strikes at,
   * when the browser knows (its own walker); otherwise the strike is thrown its full reach ahead.
   */
  follow(dt: number, x: number, z: number, facing: number, state: SerpentState, health: number, toward: Vector3 | null): void {
    if (this.disposed) return;
    this.timer += dt; this.clock += dt; this.flash = Math.max(0, this.flash - dt);
    if (state !== this.state) {
      if (state === 'strike') {
        const front = this.trail[0]!;
        const near = toward ? Math.hypot(toward.x - front.x, toward.z - front.z) : Infinity;
        const reach = Math.min(SERPENT_TUNING.strikeReach, near + 0.6);
        this.strikeFrom.copy(this.headGroup.position);
        this.strikeTo.set(front.x + Math.sin(facing) * reach, (toward && near < 9 ? toward.y : this.waterY) + 0.9, front.z + Math.cos(facing) * reach);
      }
      this.enter(state);
    }
    this.health = health;
    this.facing = facing;
    const front = this.trail[0]!;
    if (Math.hypot(x - front.x, z - front.z) > 0.05) this.advance(x, z);
    this.pose(dt);
  }

  /** A blow the server judged landed: its frills flash. */
  flashHit(): void { this.flash = 0.12; }

  /** Moves the head on and drags the body along the path it swam. */
  private advance(x: number, z: number): void {
    const last = this.trail.pop()!;
    last.set(x, this.waterY, z);
    this.trail.unshift(last);
  }

  /** The point `along` metres back down the path it swam. */
  private along(distance: number, out: Vector3): Vector3 {
    let left = distance;
    for (let i = 0; i < this.trail.length - 1; i++) {
      const a = this.trail[i]!, b = this.trail[i + 1]!, d = a.distanceTo(b);
      if (d >= left && d > 1e-6) return out.copy(a).lerp(b, left / d);
      left -= d;
    }
    const a = this.trail[this.trail.length - 1]!, b = this.trail[this.trail.length - 2] ?? a;
    const tail = out.copy(a).sub(b);
    if (tail.lengthSq() < 1e-6) tail.set(-Math.sin(this.facing), 0, -Math.cos(this.facing));
    return out.copy(a).addScaledVector(tail.normalize(), left);
  }

  private pose(dt: number): void {
    const T = SERPENT_TUNING;
    const s = this.state;
    const wantLift = s === 'rise' || s === 'strike' ? 1 : s === 'recover' ? 0.18 : s === 'lash-windup' || s === 'lash' ? 0.35 : s === 'death' ? 0 : 0;
    this.lift += (wantLift - this.lift) * Math.min(1, dt * (s === 'strike' ? 14 : 4));
    const base = this.along(NECK * SPACING, new Vector3());
    this.position.set(base.x, this.waterY, base.z);
    const fwd = new Vector3(Math.sin(this.facing), 0, Math.cos(this.facing));
    // The head: on the surface while it swims; reared back and high while it rises; thrown out on the strike.
    const swimHead = this.trail[0]!.clone().setY(this.waterY - 0.15 + Math.sin(this.clock * 2.2) * 0.08);
    const reared = base.clone().addScaledVector(fwd, 1.2 - (s === 'rise' ? Math.min(1, this.timer / T.riseSeconds) * 0.8 : 0)).setY(this.waterY + 3.4);
    const head = new Vector3();
    if (s === 'strike') {
      const k = Math.min(1, this.timer / (T.strikeSeconds * 0.5));
      head.copy(this.strikeFrom).lerp(this.strikeTo, k * k * (3 - 2 * k));
    } else if (s === 'recover') {
      head.copy(base).addScaledVector(fwd, NECK * SPACING * 0.9).setY(this.waterY + 0.35);
    } else head.copy(swimHead).lerp(reared, this.lift);
    if (s === 'death') head.copy(swimHead).setY(this.waterY + 0.1 - Math.max(0, this.timer - 6) * 0.25);
    this.headGroup.position.copy(head);
    this.head.copy(head).addScaledVector(fwd, 0.9);
    // Neck: a curve from the base up through a raised knee to the head; then the body along its path, rolling in humps.
    const knee = base.clone().setY(this.waterY + this.lift * 2.6);
    const p = new Vector3(), next = new Vector3();
    const point = (i: number, out: Vector3): Vector3 => {
      if (i < NECK) {
        const t = i / NECK;
        const u = 1 - t;
        out.set(0, 0, 0).addScaledVector(head, u * u).addScaledVector(knee, 2 * u * t).addScaledVector(base, t * t);
        if (this.lift < 0.05) this.along(i * SPACING, out).setY(this.waterY - 0.18 + Math.sin(this.clock * 3 - i * 0.7) * 0.12);
      } else {
        this.along(i * SPACING, out);
        const swayed = s === 'lash' || s === 'lash-windup' ? Math.sin(this.clock * 9 - i * 0.5) * 0.4 * (i / SEGMENTS) : 0;
        out.x += Math.cos(this.facing) * swayed; out.z -= Math.sin(this.facing) * swayed;
        const tailUp = s === 'lash-windup' ? Math.max(0, i - SEGMENTS + 6) * 0.35 * Math.min(1, this.timer / T.lashWindupSeconds) : 0;
        const dead = s === 'death' ? -Math.max(0, this.timer - 6) * 0.25 : 0;
        out.y = this.waterY - 0.2 + Math.sin(this.clock * 2.6 - i * 0.65) * 0.18 + tailUp + dead;
      }
      return out;
    };
    for (let i = 0; i < SEGMENTS; i++) {
      point(i, p);
      if (i === 0) next.copy(head); else point(i - 1, next);
      const seg = this.segments[i]!;
      seg.position.copy(p);
      if (next.distanceToSquared(p) > 1e-6) seg.lookAt(next);
      if (s === 'death') seg.rotateZ(Math.min(Math.PI, this.timer * 2));
    }
    // The head looks along the neck, down when it lies stunned, and its jaw gapes when it strikes.
    const neckDir = head.clone().sub(point(0, p));
    if (neckDir.lengthSq() < 1e-4) neckDir.copy(fwd);
    this.headGroup.lookAt(head.clone().add(s === 'rise' || s === 'strike' ? fwd.clone().setY(-0.25) : neckDir.setY(neckDir.y * 0.3)));
    if (s === 'death') this.headGroup.rotateZ(Math.min(Math.PI, this.timer * 2));
    const gape = s === 'rise' ? Math.min(1, this.timer / T.riseSeconds) * 0.55 : s === 'strike' ? 0.75 - Math.min(0.75, this.timer * 4) : s === 'recover' ? 0.18 : 0.04;
    this.jaw.rotation.x = gape;
    // The tells: frills fan out and glow as it rises; while it lies stunned they hang open, bright, and unguarded.
    const flare = s === 'rise' || s === 'lash-windup' ? 1 : s === 'recover' ? 0.8 : 0;
    this.gills.forEach((g, k) => { g.scale.y = (0.5 - (k % 3) * 0.08) * (1 + flare * 0.9); });
    this.gillMaterial.emissiveIntensity = this.flash > 0 ? 6 : s === 'recover' ? 3.2 + Math.sin(this.clock * 8) : s === 'rise' ? 1.5 + Math.sin(this.timer * 22) : 0.3;
    this.fin.emissiveIntensity = this.flash > 0 ? 3 : s === 'lash-windup' ? 1.8 : 0.6;
    this.eye.emissiveIntensity = this.alive ? 2.2 : Math.max(0, 2.2 - this.timer);
    // Rings on the water where it breaks the surface.
    const breaking = this.lift > 0.1 || s === 'lash' || s === 'sink';
    this.rippleMaterial.opacity += ((breaking ? 0.45 : 0.12) - this.rippleMaterial.opacity) * Math.min(1, dt * 3);
    const ring = 1.4 + ((this.clock * 1.5) % 1) * 2.2;
    this.ripple.scale.set(ring, ring, 1);
    this.ripple.position.set(base.x, this.waterY + 0.03, base.z);
    if (s === 'death' && this.timer > 10) this.model.visible = false;
  }

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    this.geometries.forEach(geometry => geometry.dispose());
    [this.scale, this.belly, this.fin, this.gillMaterial, this.eye, this.tooth, this.rippleMaterial].forEach(material => material.dispose());
    this.model.removeFromParent();
  }
}

function turnToward(from: number, to: number, maxStep: number): number {
  const d = Math.atan2(Math.sin(to - from), Math.cos(to - from));
  return from + Math.max(-maxStep, Math.min(maxStep, d));
}
