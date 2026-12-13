import {
  BoxGeometry,
  CircleGeometry,
  Color,
  ConeGeometry,
  CylinderGeometry,
  DoubleSide,
  Group,
  IcosahedronGeometry,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PointLight,
  RingGeometry,
  Float32BufferAttribute,
  TorusGeometry,
  type BufferGeometry,
  type Material,
} from 'three';
import type { Element } from '../../../shared/src/index.js';
import { BOSS_MOVES, SWEEP_HALF_ANGLE } from '../../../shared/src/economy/world-boss.js';
import { surfaceColor } from '../world/materials.js';

/** How tall the Unnamed stands from the dais to the crown of its head. */
export const UNNAMED_HEIGHT = 14.5;

/** Each element's look on the Unnamed: the glow in its cracks, the tint of its stone, how wet the stone looks. */
export const UNNAMED_LOOKS: Record<Element, { vein: number; stone: number; roughness: number; light: number }> = {
  IGNIS: { vein: 0xff5212, stone: 0x2c2422, roughness: 0.92, light: 0xff6a22 },
  AQUES: { vein: 0x3ab8ff, stone: 0x1e2a34, roughness: 0.28, light: 0x4ab0ff },
  TERRA: { vein: 0xe0a030, stone: 0x3a3424, roughness: 0.95, light: 0xd89a3a },
  AURA: { vein: 0xdfe8ff, stone: 0x8a8c94, roughness: 0.7, light: 0xc8d8ff },
};

export type UnnamedPose = 'idle' | 'slam' | 'sweep' | 'dead';

/**
 * The Unnamed: a colossus of stone bound in broken iron, its ears sealed shut with plates and a band, its face a
 * blank of nothing. Built of primitives like the Slag Bull, at fourteen metres. It turns in place on its dais; it
 * raises both fists over its head to slam all round it, or draws one arm back to sweep the ground in front.
 * The element it holds this phase shows in the glow of its cracks, the cast of its stone and what clings to it:
 * lava at the fists for IGNIS, a wet sheen for AQUES, moss and amber for TERRA, stones circling its head for AURA.
 */
export class UnnamedModel {
  readonly root = new Group();
  private readonly body = new Group();
  private readonly torso = new Group();
  private readonly head = new Group();
  private readonly arms: Array<{ shoulder: Group; elbow: Group }> = [];
  private readonly chains: Group[] = [];
  private readonly orbit = new Group();
  private readonly extras: Record<Element, Group> = { IGNIS: new Group(), AQUES: new Group(), TERRA: new Group(), AURA: new Group() };
  private readonly stone = new MeshStandardMaterial({ color: surfaceColor('basalt_rock_face'), roughness: 0.92, flatShading: true, vertexColors: true });
  private link: BufferGeometry | null = null;
  private readonly iron = new MeshStandardMaterial({ color: 0x2a2624, roughness: 0.55, metalness: 0.75, flatShading: true });
  private readonly vein = new MeshStandardMaterial({ color: 0x3a1408, emissive: 0xff5212, emissiveIntensity: 2.2, roughness: 0.6 });
  private readonly void = new MeshBasicMaterial({ color: 0x000000 });
  private readonly moss = new MeshStandardMaterial({ color: 0x4a5a2a, roughness: 1, flatShading: true, vertexColors: true });
  private readonly amber = new MeshStandardMaterial({ color: 0xc88a2a, emissive: 0x9a5a10, emissiveIntensity: 0.8, roughness: 0.3 });
  private readonly sheen = new MeshStandardMaterial({ color: 0x6ab8e8, roughness: 0.05, metalness: 0.1, transparent: true, opacity: 0.22, depthWrite: false });
  private readonly lava = new MeshStandardMaterial({ color: 0xff5918, emissive: 0xff3a06, emissiveIntensity: 2.6 });
  private readonly materials: Material[] = [this.stone, this.iron, this.vein, this.void, this.moss, this.amber, this.sheen, this.lava];
  private readonly geometries: BufferGeometry[] = [];
  private readonly glow: PointLight;
  private element: Element = 'IGNIS';
  private time = 0;
  private flash = 0;

  constructor() {
    const ico = this.keep(new IcosahedronGeometry(1, 1));
    // Hewn stone: four craggy boulders, each a finely cut ball pushed in and out, dark in its hollows. Every stone part
    // of the body takes the next one, so no two neighbouring limbs share a shape.
    const rocks = [11, 23, 37, 53].map((seed) => this.keep(rockGeometry(seed)));
    let nextRock = 0;
    const link = this.keep(new TorusGeometry(0.2, 0.065, 6, 12));
    this.link = link;
    const box = this.keep(new BoxGeometry(1, 1, 1));
    const cone = this.keep(new ConeGeometry(1, 1, 6));
    const cyl = this.keep(new CylinderGeometry(1, 1, 1, 10));
    const part = (parent: Group, g: BufferGeometry, m: Material, x: number, y: number, z: number, sx: number, sy: number, sz: number,
      rx = 0, ry = 0, rz = 0): Mesh => {
      const stoneLike = g === ico && (m === this.stone || m === this.moss);
      const mesh = new Mesh(stoneLike ? rocks[nextRock++ % rocks.length]! : g, m);
      mesh.position.set(x, y, z); mesh.scale.set(sx, sy, sz); mesh.rotation.set(rx, ry, rz);
      mesh.castShadow = true; mesh.receiveShadow = true;
      parent.add(mesh);
      return mesh;
    };
    this.root.name = 'The Unnamed';
    this.root.add(this.body);
    // Legs sunk to the shin in the dais, as if the stone had grown up round them.
    for (const s of [-1, 1]) {
      part(this.body, ico, this.stone, s * 1.7, 1.6, 0, 1.3, 2.2, 1.4);
      part(this.body, ico, this.stone, s * 1.6, 4.0, -0.1, 1.5, 2.0, 1.6);
      part(this.body, box, this.vein, s * 1.7, 2.6, 1.25, 0.12, 1.6, 0.08, 0, 0, s * 0.2);
      // Shackles round the shins, their chains snapped.
      part(this.body, cyl, this.iron, s * 1.7, 1.1, 0, 1.45, 0.5, 1.55);
      this.chain(this.body, s * 2.9, 0.9, 0.6, 5, box, s * 0.6);
    }
    part(this.body, ico, this.stone, 0, 5.8, 0, 2.6, 1.4, 1.8);
    // The torso, leaning a little forward over the dais.
    this.torso.position.set(0, 6.2, 0);
    this.torso.rotation.x = 0.12;
    this.body.add(this.torso);
    part(this.torso, ico, this.stone, 0, 2.4, 0, 3.0, 3.1, 2.2);
    part(this.torso, ico, this.stone, 0, 4.4, 0.2, 3.5, 1.8, 2.3);
    // Cracks across the chest and back where the element shows through.
    for (const [x, y, z, len, rz] of [[-1.1, 2.8, 2.05, 2.2, 0.5], [0.9, 2.2, 2.1, 1.8, -0.7], [0.2, 3.9, 2.25, 2.4, 0.1], [-0.6, 3.0, -2.0, 2.0, -0.4]] as const) {
      part(this.torso, box, this.vein, x, y, z, 0.14, len, 0.1, 0, 0, rz);
    }
    // Chains wrapped round the torso, one of them broken and hanging.
    for (let i = 0; i < 30; i++) {
      // Big links round the girth, each along the wrap and turned a quarter from the last.
      const a = (i / 30) * Math.PI * 2;
      const l = part(this.torso, link, this.iron, Math.sin(a) * 3.1, 2.0 + Math.sin(a) * 0.5, Math.cos(a) * 2.36, 2.0, 1.25, 1.25);
      l.rotation.order = 'YXZ';
      l.rotation.set(i % 2 ? Math.PI / 2 : 0, a + Math.PI / 2, 0.4 * Math.cos(a));
    }
    this.chain(this.torso, 2.6, 1.2, 1.6, 7, box, 0.2);
    // Shoulders, and the arms on their pivots.
    for (const s of [-1, 1]) {
      part(this.torso, ico, this.stone, s * 3.6, 4.6, 0, 1.6, 1.4, 1.6);
      const shoulder = new Group();
      shoulder.position.set(s * 3.9, 4.4, 0);
      this.torso.add(shoulder);
      part(shoulder, ico, this.stone, s * 0.3, -1.8, 0, 1.05, 2.2, 1.1);
      part(shoulder, box, this.vein, s * 0.5, -1.6, 0.9, 0.1, 1.8, 0.08);
      const elbow = new Group();
      elbow.position.set(s * 0.3, -3.8, 0);
      shoulder.add(elbow);
      part(elbow, ico, this.stone, 0, -1.6, 0.2, 0.95, 2.0, 1.0);
      // The fist: a great knot of stone, a manacle at the wrist and its chain swinging free.
      part(elbow, ico, this.stone, 0, -3.6, 0.3, 1.35, 1.3, 1.4);
      part(elbow, cyl, this.iron, 0, -2.7, 0.25, 1.15, 0.55, 1.15);
      this.chain(elbow, 0, -2.9, 1.1, 6, box, 0);
      this.arms.push({ shoulder, elbow });
      // IGNIS: lava dripping from the knuckles.
      for (const dx of [-0.5, 0, 0.5]) part(this.extras.IGNIS, cone, this.lava, 0, 0, 0, 0.12, 0.5, 0.12, Math.PI).userData.follow = { elbow, dx, s };
    }
    // The head: stone, its ears sealed under iron plates riveted to a band that crosses the crown, and no face.
    this.head.position.set(0, 6.3, 0.4);
    this.torso.add(this.head);
    part(this.head, ico, this.stone, 0, 1.2, 0, 1.45, 1.75, 1.45);
    part(this.head, ico, this.stone, 0, 0.3, 0.3, 1.1, 0.8, 1.1);
    const face = part(this.head, this.keep(new CircleGeometry(1, 32)), this.void, 0, 1.15, 1.32, 0.95, 1.2, 1);
    face.castShadow = false;
    part(this.head, this.keep(new TorusGeometry(1, 0.06, 6, 32)), this.vein, 0, 1.15, 1.3, 0.98, 1.24, 1);
    for (const s of [-1, 1]) {
      part(this.head, cyl, this.iron, s * 1.45, 1.2, 0, 0.65, 0.22, 0.75, 0, 0, Math.PI / 2);
      for (const [dy, dz] of [[0.4, 0.35], [-0.4, 0.35], [0.4, -0.35], [-0.4, -0.35]] as const) {
        part(this.head, ico, this.iron, s * 1.58, 1.2 + dy, dz, 0.08, 0.08, 0.08);
      }
    }
    part(this.head, box, this.iron, 0, 2.85, 0, 3.1, 0.24, 0.5);
    part(this.head, box, this.iron, 0, 2.95, 0, 0.6, 0.4, 0.6);
    // AQUES: a wet skin of water over shoulders and head.
    part(this.extras.AQUES, ico, this.sheen, 0, 10.7, 0.3, 4.3, 2.2, 2.6);
    part(this.extras.AQUES, ico, this.sheen, 0, 13.6, 0.5, 1.6, 1.9, 1.6);
    // TERRA: moss on the shoulders and amber grown out of the cracks.
    for (const s of [-1, 1]) {
      part(this.extras.TERRA, ico, this.moss, s * 3.7, 11.6, 0, 1.4, 0.5, 1.5);
      part(this.extras.TERRA, cone, this.amber, s * 1.4, 9.6, 2.2, 0.35, 0.9, 0.35, 0.6, 0, s * 0.5);
      part(this.extras.TERRA, cone, this.amber, s * 2.6, 11.2, -1.4, 0.3, 0.7, 0.3, -0.5, 0, s * 0.8);
    }
    part(this.extras.TERRA, ico, this.moss, 0, 14.6, 0.2, 1.0, 0.3, 1.0);
    // AURA: broken stones circling the head on the wind.
    for (let i = 0; i < 7; i++) {
      const a = (i / 7) * Math.PI * 2;
      part(this.orbit, ico, this.stone, Math.sin(a) * 3.2, Math.sin(a * 3) * 0.6, Math.cos(a) * 3.2, 0.35, 0.3, 0.4, a, a, 0);
    }
    this.orbit.position.set(0, 13.4, 0.3);
    this.extras.AURA.add(this.orbit);
    for (const g of Object.values(this.extras)) this.root.add(g);
    this.glow = new PointLight(0xff6a22, 60, 26, 1.6);
    this.glow.position.set(0, 9, 3);
    this.root.add(this.glow);
    this.setElement('IGNIS');
  }

  private keep<T extends BufferGeometry>(g: T): T { this.geometries.push(g); return g; }

  /** A hanging run of chain links from (x, y, z) in `parent`, swaying from its top. */
  private chain(parent: Group, x: number, y: number, z: number, links: number, box: BufferGeometry, tilt: number): void {
    const run = new Group();
    run.position.set(x, y, z);
    run.rotation.z = tilt;
    for (let i = 0; i < links; i++) {
      // Oval links, each turned a quarter from the last, hanging through one another.
      const link = new Mesh(this.link ?? box, this.iron);
      link.position.set(0, -0.35 - i * 0.42, 0);
      link.scale.set(1, 1.55, 1);
      link.rotation.y = i % 2 ? Math.PI / 2 : 0;
      link.castShadow = true;
      run.add(link);
    }
    parent.add(run);
    this.chains.push(run);
  }

  /** The element the Unnamed holds now: its cracks, stone and the extras that cling to it. */
  setElement(element: Element): void {
    this.element = element;
    const look = UNNAMED_LOOKS[element];
    this.vein.emissive.setHex(look.vein);
    this.stone.color.setHex(look.stone);
    this.stone.roughness = look.roughness;
    this.glow.color.setHex(look.light);
    for (const [e, g] of Object.entries(this.extras)) g.visible = e === element;
  }

  get shownElement(): Element { return this.element; }

  /** A blow landed on it: the stone flashes. */
  struck(): void { this.flash = 0.12; }

  /**
   * Poses the body. `t` is the time in the current pose; a strike winds up over its windup, lands, then settles.
   * `sink` runs 0 to 1 as it sinks back into the dark when the Hollow closes or it falls.
   */
  pose(pose: UnnamedPose, t: number, dt: number, sink = 0): void {
    this.time += dt;
    const breathe = Math.sin(this.time * 0.9);
    this.torso.scale.set(1, 1 + breathe * 0.012, 1 + breathe * 0.02);
    this.head.rotation.y = Math.sin(this.time * 0.23) * 0.18;
    this.orbit.rotation.y = this.time * 0.6;
    for (const [i, c] of this.chains.entries()) c.rotation.x = Math.sin(this.time * 1.3 + i) * 0.12;
    let lean = 0.12, twist = 0;
    const [left, right] = this.arms as [{ shoulder: Group; elbow: Group }, { shoulder: Group; elbow: Group }];
    // Rest: arms hanging, swinging a little.
    let lx = Math.sin(this.time * 0.7) * 0.05, rx = -lx, ly = 0, ry = 0, le = -0.15, re = -0.15;
    if (pose === 'slam') {
      const w = BOSS_MOVES.slam.windup;
      if (t < w) {
        const k = ease(t / w);
        lx = rx = -2.7 * k; le = re = -0.6 * k; lean = 0.12 - 0.35 * k;
      } else {
        const k = Math.min(1, (t - w) / 0.16), back = Math.max(0, Math.min(1, (t - w - 0.5) / 0.8));
        lx = rx = (-2.7 + 2.0 * k) * (1 - back); le = re = -0.6 * (1 - k) - 0.2 * back; lean = 0.12 + (0.5 * k) * (1 - back);
      }
    } else if (pose === 'sweep') {
      const w = BOSS_MOVES.sweep.windup;
      if (t < w) {
        const k = ease(t / w);
        rx = -1.4 * k; ry = 1.3 * k; twist = 0.5 * k; re = -0.3 * k;
      } else {
        const k = Math.min(1, (t - w) / 0.22), back = Math.max(0, Math.min(1, (t - w - 0.5) / 0.8));
        rx = -1.4 * (1 - back); ry = (1.3 - 2.9 * k) * (1 - back); twist = (0.5 - 1.1 * k) * (1 - back); re = -0.3 * (1 - back);
      }
    }
    left.shoulder.rotation.set(lx, ly, 0.08);
    right.shoulder.rotation.set(rx, ry, -0.08);
    left.elbow.rotation.x = le;
    right.elbow.rotation.x = re;
    this.torso.rotation.set(lean, twist, 0);
    // Lava drops follow the fists.
    for (const drop of this.extras.IGNIS.children) {
      const f = drop.userData.follow as { elbow: Group; dx: number; s: number } | undefined;
      if (!f) continue;
      f.elbow.updateWorldMatrix(true, false);
      drop.position.set(f.dx, -4.6 - ((this.time * 0.8 + f.dx) % 1) * 1.4, 0.3).applyMatrix4(f.elbow.matrixWorld);
      this.root.worldToLocal(drop.position);
    }
    this.body.position.y = -sink * (UNNAMED_HEIGHT + 2);
    for (const g of Object.values(this.extras)) g.position.y = g === this.extras.IGNIS ? 0 : this.body.position.y;
    this.glow.intensity = (pose === 'dead' ? 20 : 60 + breathe * 10) * (1 - sink);
    this.flash = Math.max(0, this.flash - dt);
    const white = this.flash > 0;
    this.stone.emissive.setRGB(white ? 1 : 0, white ? 0.9 : 0, white ? 0.8 : 0);
    this.stone.emissiveIntensity = white ? 0.9 : 0;
    this.vein.emissiveIntensity = pose === 'dead' ? 0.4 : 2.2 + (pose === 'idle' ? breathe * 0.3 : 1.2);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    for (const m of this.materials) m.dispose();
    this.root.removeFromParent();
  }
}

const ease = (k: number): number => k * k * (3 - 2 * k);

/**
 * The warning drawn on the ground while the Unnamed winds up: a ring the size of the slam's reach, or a fan the
 * width of the sweep in front of it, filling in as the blow comes.
 */
export class StrikeTelegraph {
  readonly root = new Group();
  private readonly fill = new MeshBasicMaterial({ color: 0xff3018, transparent: true, opacity: 0.0, depthWrite: false, side: DoubleSide });
  private readonly edge = new MeshBasicMaterial({ color: 0xffb070, transparent: true, opacity: 0.0, depthWrite: false, side: DoubleSide });
  private readonly ring: Mesh;
  private readonly ringEdge: Mesh;
  private readonly fan: Mesh;
  private readonly fanEdge: Mesh;
  private readonly geometries: BufferGeometry[];

  constructor() {
    const slam = BOSS_MOVES.slam.reach, sweep = BOSS_MOVES.sweep.reach, half = SWEEP_HALF_ANGLE;
    // The fan opens along +z (the boss's front): RingGeometry's angle runs from +x, so start it a quarter round.
    const ringG = new CircleGeometry(slam, 48), ringEdgeG = new RingGeometry(slam - 0.25, slam, 48);
    const fanG = new RingGeometry(2.5, sweep, 32, 1, Math.PI / 2 - half, half * 2);
    const fanEdgeG = new RingGeometry(sweep - 0.3, sweep, 32, 1, Math.PI / 2 - half, half * 2);
    this.geometries = [ringG, ringEdgeG, fanG, fanEdgeG];
    this.ring = new Mesh(ringG, this.fill); this.ringEdge = new Mesh(ringEdgeG, this.edge);
    this.fan = new Mesh(fanG, this.fill); this.fanEdge = new Mesh(fanEdgeG, this.edge);
    for (const m of [this.ring, this.ringEdge, this.fan, this.fanEdge]) {
      // Flat on the floor; a fan's +y (from RingGeometry's angle) becomes the boss's +z.
      m.rotation.x = Math.PI / 2;
      m.position.y = 0.6;
      m.renderOrder = 2;
      this.root.add(m);
    }
  }

  /** `k` runs 0 to 1 over the windup; past 1 the blow has landed and the mark flashes out. */
  show(pose: UnnamedPose, t: number): void {
    const slam = pose === 'slam', sweep = pose === 'sweep';
    const windup = slam ? BOSS_MOVES.slam.windup : sweep ? BOSS_MOVES.sweep.windup : 1;
    const k = t / windup;
    const on = (slam || sweep) && k < 1.35;
    this.ring.visible = this.ringEdge.visible = on && slam;
    this.fan.visible = this.fanEdge.visible = on && sweep;
    if (!on) return;
    const fade = k < 1 ? 0.12 + 0.3 * k : Math.max(0, 0.6 * (1 - (k - 1) / 0.35));
    this.fill.opacity = fade;
    this.edge.opacity = Math.min(0.9, fade * 2.2);
    const grow = k < 1 ? 0.3 + 0.7 * k : 1;
    this.ring.scale.set(grow, grow, 1);
  }

  dispose(): void {
    for (const g of this.geometries) g.dispose();
    this.fill.dispose();
    this.edge.dispose();
    this.root.removeFromParent();
  }
}

/** The element's colour, as a Color, for the HUD and effects. */
export const elementColor = (e: Element): Color => new Color(UNNAMED_LOOKS[e].vein);

/** A boulder of hewn stone, about a unit across: a cut ball pushed in and out by a few waves, darker in its hollows. */
function rockGeometry(seed: number): BufferGeometry {
  const g = new IcosahedronGeometry(1, 3);
  const pos = g.attributes.position!;
  const colors = new Float32Array(pos.count * 3);
  const r = (k: number): number => { const v = Math.sin(seed * 12.9898 + k * 78.233) * 43758.5453; return v - Math.floor(v); };
  const waves = Array.from({ length: 6 }, (_, i) => {
    const a = r(i * 3) * Math.PI * 2, b = Math.acos(2 * r(i * 3 + 1) - 1);
    return { x: Math.sin(b) * Math.cos(a), y: Math.cos(b), z: Math.sin(b) * Math.sin(a), f: 2 + i * 1.7, p: r(i * 3 + 2) * 6.28, amp: 0.13 / (1 + i * 0.7) };
  });
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    let n = 0;
    for (const w of waves) n += Math.sin((x * w.x + y * w.y + z * w.z) * w.f + w.p) * w.amp;
    // Flat cleaved faces here and there: the high spots are shaved off.
    const k = 1 + Math.min(n, 0.07);
    pos.setXYZ(i, x * k, y * k, z * k);
    const shade = Math.max(0.55, Math.min(1.1, 0.88 + n * 2.2));
    colors[i * 3] = shade; colors[i * 3 + 1] = shade; colors[i * 3 + 2] = shade;
  }
  g.setAttribute('color', new Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  return g;
}
