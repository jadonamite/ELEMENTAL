import { Group, type Material, type Scene } from 'three';
import { mills } from '../../../shared/src/world/atlas/mills.js';
import { WorldBuilder, type Bucket } from './builder.js';
import { millHub, millSails } from './mill-build.js';

/** How near the walker a mill's sails are shown turning: past the near build, which has none of its own. */
const SIGHT = 900;
/** How fast the sails go round, radians a second, a steady gale. */
const TURN = 0.55;

export interface MillSails { group: Group; update(x: number, z: number, now?: number): void; shown(): number; dispose(): void }

/** AURA's mills' sails, turning in the gale on every mill near the walker. */
export function createMillSails(scene: Scene, material: (bucket: Bucket) => Material, low: boolean): MillSails {
  const group = new Group();
  group.name = 'mill-sails';
  scene.add(group);
  const all = mills().map(t => {
    const b = new WorldBuilder({ low });
    millSails(b, t.seed);
    const sails = b.build(material);
    const root = new Group();
    root.name = `mill-sails:${t.id}`;
    const hub = millHub(t);
    root.position.set(t.x + Math.sin(t.yaw) * hub.z, hub.y, t.z + Math.cos(t.yaw) * hub.z);
    root.rotation.set(0, t.yaw, 0);
    root.visible = false;
    root.add(sails);
    group.add(root);
    // Each starts round at its own angle.
    return { t, root, sails, phase: (t.seed % 1000) / 1000 * Math.PI };
  });
  let shown = 0;
  return {
    group,
    update(x, z, now = Date.now() / 1000) {
      shown = 0;
      for (const m of all) {
        const near = Math.abs(m.t.x - x) < SIGHT && Math.abs(m.t.z - z) < SIGHT && Math.hypot(m.t.x - x, m.t.z - z) < SIGHT;
        m.root.visible = near;
        if (!near) continue;
        shown++;
        m.sails.rotation.z = m.phase + now * TURN;
      }
    },
    shown: () => shown,
    dispose() {
      scene.remove(group);
      for (const m of all) m.sails.traverse(o => { if ('geometry' in o) (o as { geometry: { dispose(): void } }).geometry.dispose(); });
    },
  };
}
