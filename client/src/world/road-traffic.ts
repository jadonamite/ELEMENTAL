import { CylinderGeometry, Group, Matrix4, Quaternion, TorusGeometry, Vector3, type Material, type Scene } from 'three';
import { openRoadAt } from '../../../shared/src/world/atlas/ground.js';
import { cartsAt } from '../../../shared/src/world/atlas/road-traffic.js';
import { seeded, WorldBuilder, type Bucket } from './builder.js';
import { oxBody } from './livestock.js';
import type { Surface } from './materials.js';

/**
 * The ox-carts on the open roads (shared atlas/road-traffic.ts), each where the clock puts it, so every player sees
 * the same carts. Three loads (sacks, barrels, hay) are built once and shared; each cart's wheels turn and its ox's
 * legs swing with the ground covered. Only the carts within sight are drawn; none on a zone's own stretch of road.
 */

/** How far off a cart is still drawn. */
const SIGHT = 700;
const WHEEL_R = 0.7;
/** The ox stands this far ahead of the axle. */
const OX_Z = 2.65;
/** Metres the ox covers in one full stride. */
const STRIDE = 1.7;

type Load = 'sacks' | 'barrels' | 'hay';
const LOADS: Load[] = ['sacks', 'barrels', 'hay'];

function cartBody(b: WorldBuilder, load: Load, rand: () => number): Surface {
  const bed = WHEEL_R + 0.15;
  b.box('raw_timber', 0, bed, -0.1, 1.5, 0.08, 2.6);
  for (const sx of [-1, 1]) {
    b.box('raw_timber', sx * 0.74, bed + 0.22, -0.1, 0.06, 0.38, 2.6);
    for (const z of [-1.3, -0.1, 1.1]) b.box('charred_timber_beams', sx * 0.74, bed + 0.24, z, 0.08, 0.5, 0.08);
    // The shafts, from under the bed's front up to the ox's shoulders, and the collar between them.
    const z0 = 1.0, y0 = bed - 0.04, z1 = OX_Z + 0.62, y1 = 1.32;
    const len = Math.hypot(z1 - z0, y1 - y0);
    b.box('charred_timber_beams', sx * 0.62, (y0 + y1) / 2, (z0 + z1) / 2, 0.09, 0.09, len, { x: -Math.atan2(y1 - y0, z1 - z0) });
  }
  b.box('raw_timber', 0, bed + 0.22, -1.38, 1.5, 0.38, 0.06);
  b.box('raw_timber', 0, bed + 0.22, 1.18, 1.5, 0.38, 0.06);
  b.box('charred_timber_beams', 0, 1.42, OX_Z + 0.74, 1.24, 0.12, 0.14);
  b.box('charred_timber_beams', 0, 1.7, OX_Z + 0.74, 0.9, 0.1, 0.12);
  const top = bed + 0.05;
  if (load === 'sacks') {
    for (let i = 0; i < 6; i++) {
      const x = (i % 2 ? 0.33 : -0.33), z = -1 + Math.floor(i / 2) * 0.85;
      b.cylinder('ash_plaster', x, top + 0.26, z, 0.24, 0.3, 0.52, 9);
    }
    b.cylinder('ash_plaster', 0, top + 0.72, -0.5, 0.22, 0.28, 0.48, 9);
  } else if (load === 'barrels') {
    for (let i = 0; i < 4; i++) {
      const x = (i % 2 ? 0.36 : -0.36), z = -0.75 + Math.floor(i / 2) * 1.1;
      b.cylinder('raw_timber', x, top + 0.38, z, 0.3, 0.3, 0.76, 12);
      for (const y of [0.12, 0.64]) b.cylinder('blackened_rusted_iron', x, top + y, z, 0.31, 0.31, 0.05, 12);
    }
  } else {
    b.box('ochre_cloth', 0, top + 0.5, -0.1, 1.42, 0.95, 2.4);
    b.box('ochre_cloth', 0, top + 1.05, -0.1, 1.2, 0.3, 2.1);
    b.box('charred_timber_beams', 0, top + 1.22, -0.1, 0.06, 0.06, 2.5);
  }
  b.at(0, OX_Z, 0, 0);
  const hide = oxBody(b, rand);
  b.at(0, 0, 0);
  return hide;
}

function wheel(b: WorldBuilder): void {
  const alongX = new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), Math.PI / 2);
  b.add('blackened_rusted_iron', new TorusGeometry(WHEEL_R - 0.03, 0.04, 6, 28).rotateY(Math.PI / 2), new Matrix4());
  b.add('charred_timber_beams', new TorusGeometry(WHEEL_R - 0.1, 0.055, 6, 24).rotateY(Math.PI / 2), new Matrix4());
  b.add('charred_timber_beams', new CylinderGeometry(0.12, 0.12, 0.24, 10), new Matrix4().compose(new Vector3(), alongX, new Vector3(1, 1, 1)));
  for (let k = 0; k < 10; k++) {
    const len = WHEEL_R - 0.18;
    b.add('raw_timber', new CylinderGeometry(0.028, 0.034, len, 5).translate(0, len / 2 + 0.09, 0).rotateX((k / 10) * Math.PI * 2), new Matrix4());
  }
}

export interface RoadTraffic { group: Group; update(x: number, z: number, now?: number): void; shown(): number; dispose(): void }

export function createRoadTraffic(scene: Scene, material: (bucket: Bucket) => Material, low: boolean): RoadTraffic {
  const group = new Group();
  group.name = 'road-traffic';
  scene.add(group);
  const bodies = new Map<Load, { model: Group; hide: Surface }>();
  LOADS.forEach((load, i) => {
    const b = new WorldBuilder({ low });
    const hide = cartBody(b, load, seeded(17 + i));
    bodies.set(load, { model: b.build(material), hide });
  });
  const wb = new WorldBuilder({ low });
  wheel(wb);
  const wheelModel = wb.build(material);
  const legModels = new Map<Surface, Group>();
  const legOf = (hide: Surface): Group => {
    let m = legModels.get(hide);
    if (!m) {
      const lb = new WorldBuilder({ low });
      // Hung from the hip, so it swings about its top.
      lb.box(hide, 0, -0.5, 0, 0.18, 1.0, 0.18);
      lb.box(hide, 0, -0.96, 0, 0.21, 0.08, 0.22);
      legModels.set(hide, m = lb.build(material));
    }
    return m;
  };
  interface Cart { root: Group; body: Group; wheels: Group[]; legs: Group[] }
  const carts: Cart[] = cartsAt(0).map((c, k) => {
    const load = LOADS[k % LOADS.length]!;
    const { model, hide } = bodies.get(load)!;
    const root = new Group();
    root.name = `cart:${c.road}:${c.n}`;
    root.visible = false;
    const body = model.clone();
    root.add(body);
    const wheels = [-1, 1].map(sx => { const w = wheelModel.clone(); w.position.set(sx * 0.9, WHEEL_R, 0); root.add(w); return w; });
    const legs = [[-1, 1], [1, 1], [-1, -1], [1, -1]].map(([sx, sz]) => {
      const l = legOf(hide).clone();
      l.position.set(sx! * 0.32, 1.0, OX_Z + sz! * 0.68);
      body.add(l);
      return l;
    });
    group.add(root);
    return { root, body, wheels, legs };
  });
  let shown = 0;
  return {
    group,
    update(x, z, now = Date.now() / 1000) {
      shown = 0;
      cartsAt(now).forEach((c, k) => {
        const cart = carts[k]!;
        const near = !c.owned && Math.abs(c.x - x) < SIGHT && Math.abs(c.z - z) < SIGHT && Math.hypot(c.x - x, c.z - z) < SIGHT;
        cart.root.visible = near;
        if (!near) return;
        shown++;
        // Pitched to the road between the axle and the ox's feet.
        const ox = openRoadAt(c.x + Math.sin(c.yaw) * OX_Z, c.z + Math.cos(c.yaw) * OX_Z);
        const pitch = ox ? -Math.atan2(ox.y - c.y, OX_Z) : 0;
        cart.root.position.set(c.x, c.y, c.z);
        cart.root.rotation.set(Math.max(-0.2, Math.min(0.2, pitch)), c.yaw, 0, 'YXZ');
        const turn = c.walked / WHEEL_R;
        for (const w of cart.wheels) w.rotation.x = turn;
        const phase = (c.walked / STRIDE) * Math.PI * 2;
        cart.legs.forEach((l, i) => { l.rotation.x = Math.sin(phase + (i === 0 || i === 3 ? 0 : Math.PI)) * 0.32; });
        cart.body.position.y = Math.abs(Math.sin(phase)) * 0.03;
      });
    },
    shown: () => shown,
    dispose() {
      scene.remove(group);
      const models = [...[...bodies.values()].map(v => v.model), wheelModel, ...legModels.values()];
      for (const m of models) m.traverse(o => { if ('geometry' in o) (o as { geometry: { dispose(): void } }).geometry.dispose(); });
    },
  };
}
