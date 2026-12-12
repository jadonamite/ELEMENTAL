import type RAPIER from '@dimforge/rapier3d-compat';
import { Group, Mesh, type Material } from 'three';
import { CITY_Y, MOAT_BED } from '../../../shared/src/world/atlas/ground.js';
import { CHROMARA_CITY } from '../../../shared/src/world/atlas/world.js';
import { CITY_GATES, Geo, solidStream, type BridgeSolid } from './wilds-bridges.js';

/**
 * Chromara's outer wall: a sea wall standing out of the moat round the whole city, towered every few hundred metres,
 * broken by four gatehouses where the grand avenues go out over the moat to the march roads.
 */

const WALL_T = 8;
const WALL_TOP = CITY_Y + 12;
const SEGMENT = 24;
const TOWER_EVERY = 480;
const TOWER = 16;
export const GATE_GAP = 36;

const yawQ = (yaw: number): BridgeSolid['q'] => ({ x: 0, y: Math.sin(yaw / 2), z: 0, w: Math.cos(yaw / 2) });

/** Where along the wall the gates stand, as distances round it from east. */
function gateArcs(r: number): number[] {
  return CITY_GATES.map(a => ((a % (2 * Math.PI)) + 2 * Math.PI) % (2 * Math.PI) * r);
}

export function createCityWall(world: RAPIER.World, stone: Material, roof: Material): { group: Group; update(x: number, z: number): void; dispose(): void } {
  const r = CHROMARA_CITY.radius - WALL_T / 2 - 2;
  const length = 2 * Math.PI * r, n = Math.round(length / SEGMENT), seg = length / n;
  const gates = gateArcs(r);
  const inGate = (s: number, pad = 0): boolean => gates.some(g => {
    const d = Math.abs(((s - g + length / 2) % length + length) % length - length / 2);
    return d < GATE_GAP / 2 + pad;
  });
  const walls = new Geo(3.2), roofs = new Geo(2.4);
  const solids: BridgeSolid[] = [];
  const bottom = MOAT_BED, height = WALL_TOP - bottom;
  // A box turned to a yaw, drawn and solid.
  const piece = (geo: Geo, x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw: number, solid = true): void => {
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const before = geo.pos.length;
    geo.box(0, y, 0, sx, sy, sz);
    for (let i = before; i < geo.pos.length; i += 3) {
      const px = geo.pos[i]!, pz = geo.pos[i + 2]!;
      geo.pos[i] = x + px * c + pz * s; geo.pos[i + 2] = z - px * s + pz * c;
      const nx = geo.nor[i]!, nz = geo.nor[i + 2]!;
      geo.nor[i] = nx * c + nz * s; geo.nor[i + 2] = -nx * s + nz * c;
    }
    if (solid) solids.push({ x, y, z, hx: sx / 2, hy: sy / 2, hz: sz / 2, q: yawQ(yaw) });
  };
  for (let i = 0; i < n; i++) {
    const s = (i + 0.5) * seg, a = s / r;
    if (inGate(s)) continue;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    // The wall's length runs along the ring: turned by -a + PI/2, its local x lies on the tangent.
    piece(walls, x, bottom + height / 2, z, seg + 0.4, height, WALL_T, -a + Math.PI / 2);
    // Merlons along the outer edge; the walk behind them is the wall's top.
    const ox = Math.cos(a) * (r + WALL_T / 2 - 0.5), oz = Math.sin(a) * (r + WALL_T / 2 - 0.5);
    for (const t of [-0.3, 0.3]) {
      const tx = -Math.sin(a) * seg * t, tz = Math.cos(a) * seg * t;
      piece(walls, ox + tx, WALL_TOP + 0.9, oz + tz, seg * 0.3, 1.8, 1, -a + Math.PI / 2, false);
    }
    if (Math.abs(((s + TOWER_EVERY / 2) % TOWER_EVERY) - TOWER_EVERY / 2) < seg / 2 && !inGate(s, TOWER)) tower(Math.cos(a) * (r + 2), Math.sin(a) * (r + 2), a, 10);
  }
  function tower(x: number, z: number, a: number, extra: number): void {
    const yaw = -a + Math.PI / 2, top = WALL_TOP + extra;
    piece(walls, x, (bottom + top) / 2, z, TOWER, top - bottom, TOWER, yaw);
    piece(walls, x, top + 0.6, z, TOWER + 1.2, 1.2, TOWER + 1.2, yaw);
    // A red hipped cap, as the quarter's towers have.
    piece(roofs, x, top + 2.6, z, TOWER - 2, 2.8, TOWER - 2, yaw, false);
    piece(roofs, x, top + 4.6, z, TOWER - 7, 1.4, TOWER - 7, yaw, false);
  }
  // The gatehouses: a tower either side of the passage and a span over it.
  for (const g of gates) {
    const a = g / r;
    for (const side of [-1, 1]) {
      const s = g + side * (GATE_GAP / 2 + TOWER / 2), b = s / r;
      tower(Math.cos(b) * (r + 2), Math.sin(b) * (r + 2), b, 22);
    }
    const x = Math.cos(a) * r, z = Math.sin(a) * r, yaw = -a + Math.PI / 2;
    piece(walls, x, CITY_Y + 26, z, GATE_GAP + 2, 8, WALL_T + 4, yaw);
    piece(roofs, x, CITY_Y + 31, z, GATE_GAP, 2, WALL_T + 2, yaw, false);
  }
  const group = new Group();
  group.name = 'city-wall';
  const wallMesh = new Mesh(walls.geometry(), stone), roofMesh = new Mesh(roofs.geometry(), roof);
  for (const m of [wallMesh, roofMesh]) { m.receiveShadow = true; m.frustumCulled = false; group.add(m); }
  const stream = solidStream(world, solids);
  return {
    group,
    update: (x, z) => { if (Math.abs(Math.hypot(x, z) - r) < 900) stream.update(x, z); },
    dispose() { stream.dispose(); wallMesh.geometry.dispose(); roofMesh.geometry.dispose(); },
  };
}
