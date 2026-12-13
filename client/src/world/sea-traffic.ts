import { Group, type Material, type Scene } from 'three';
import { SEA_LANE_PLAN } from '../../../shared/src/world/atlas/sea-lane-plan.js';
import { shipsAt, type ShipKind } from '../../../shared/src/world/atlas/sea-traffic.js';
import { WorldBuilder, type Bucket } from './builder.js';
import { buildShip } from './ship-build.js';

/**
 * The ships under sail on the open world's seas (shared atlas/sea-traffic.ts), each where the clock puts it, so every
 * player sees the same fleet. Built once per kind and shared; only the ships within sight are drawn, riding the swell.
 */

/** How far off a ship is still drawn: the open world's far plane. */
const SIGHT = 6800;

export interface SeaTraffic { group: Group; update(x: number, z: number, now?: number): void; shown(): number; dispose(): void }

export function createSeaTraffic(scene: Scene, material: (bucket: Bucket) => Material, low: boolean): SeaTraffic {
  const group = new Group();
  group.name = 'sea-traffic';
  scene.add(group);
  const models = new Map<ShipKind, Group>();
  for (const kind of ['cog', 'skiff'] as const) {
    const b = new WorldBuilder({ low });
    buildShip(b, kind);
    models.set(kind, b.build(material));
  }
  const ships = shipsAt(0).map(s => {
    const g = models.get(s.kind)!.clone();
    g.name = `${s.lane}:${s.n}`;
    g.visible = false;
    group.add(g);
    return g;
  });
  let shown = 0;
  return {
    group,
    update(x, z, now = Date.now() / 1000) {
      const at = shipsAt(now);
      shown = 0;
      at.forEach((s, k) => {
        const g = ships[k]!;
        const near = Math.hypot(s.x - x, s.z - z) < SIGHT;
        g.visible = near;
        if (!near) return;
        shown++;
        const phase = k * 1.7;
        g.position.set(s.x, Math.sin(now * 0.7 + phase) * 0.22 - 0.15, s.z);
        g.rotation.set(Math.sin(now * 0.5 + phase) * 0.025, s.yaw, Math.sin(now * 0.63 + phase) * 0.045, 'YXZ');
      });
    },
    shown: () => shown,
    dispose() {
      scene.remove(group);
      for (const m of models.values()) m.traverse(o => { if ('geometry' in o) (o as { geometry: { dispose(): void } }).geometry.dispose(); });
    },
  };
}

/** How many lanes and ships the seas carry, for the record. */
export const fleetSize = (): number => SEA_LANE_PLAN.reduce((n, l) => n + l.ships, 0);
