import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import type { Quarry } from '../../../shared/src/world/atlas/quarries.js';
import { seeded, WorldBuilder } from './builder.js';
import { parkedCart, sack, timberStack } from './street.js';
import { ladder } from './cliff-house-build.js';

/**
 * One of TERRA's quarries (shared/src/world/atlas/quarries.ts): a canyon wall of ochre sandstone cut back in three
 * steps, a row of blocks half cut out of the lowest ledge, a timber derrick swinging a block down from it, the dressed
 * blocks stacked in the yard for the carts to Halda, one roped to a sledge, a heap of spoil, the cutters' awning with
 * their tools, water and sacks, a ladder up to the ledge, the quarry master and the cutters at work. The cut faces out
 * along the quarry's yaw; the wall is behind it.
 */

/** The cut's three ledges: how far out from the foot each one's face stands, its width, and its least height. */
export const LEDGES = [{ z: -2, w: 18, top: 3.2 }, { z: -6.5, w: 15, top: 6.4 }, { z: -11, w: 11.5, top: 9.6 }] as const;
export const DEPTH = 7;
/** How much of each face stands bare over the ground or ledge before it, however steep the wall. */
const FACE = 2.4;

/**
 * Each ledge's top over the quarry's floor: its least height, raised where the wall is steeper so that every face
 * stands bare above the ground before it and above the ledge below. Shared with the far view and the tests.
 */
export function ledgeTops(t: Quarry): number[] {
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw), out: number[] = [];
  let below = t.y;
  for (const l of LEDGES) {
    let front = -Infinity;
    for (const x of [-l.w / 2 + 1, 0, l.w / 2 - 1]) front = Math.max(front, worldGround(t.x + x * c + (l.z + 0.6) * s, t.z - x * s + (l.z + 0.6) * c).y);
    below = Math.max(t.y + l.top, front + FACE, below + FACE);
    out.push(below);
  }
  return out;
}

export function buildQuarry(b: WorldBuilder, t: Quarry): void {
  const rand = seeded(t.seed);
  const c = Math.cos(t.yaw), s = Math.sin(t.yaw);
  const world = (x: number, z: number): [number, number] => [t.x + x * c + z * s, t.z - x * s + z * c];
  const ground = (x: number, z: number): number => { const [wx, wz] = world(x, z); return worldGround(wx, wz).y; };
  const lowAround = (x: number, z: number, r: number): number => {
    let lo = ground(x, z);
    for (let k = 0; k < 8; k++) lo = Math.min(lo, ground(x + Math.sin(k) * r, z + Math.cos(k) * r));
    return lo;
  };
  const tops = ledgeTops(t);
  b.at(t.x, t.z, t.yaw, 0);

  // --- The cut: three ledges of dressed sandstone stepping back into the wall, their faces squared off. ---
  LEDGES.forEach((l, k) => {
    const mz = l.z - DEPTH / 2, low = Math.min(lowAround(-l.w / 2, l.z, 1.5), lowAround(l.w / 2, l.z, 1.5), lowAround(0, l.z, 1.5)) - 0.6;
    const top = tops[k]!;
    b.box('ochre_stone', 0, (low + top) / 2, mz, l.w, top - low, DEPTH);
    b.solid(0, (low + top) / 2, mz, l.w, top - low, DEPTH);
    // The cutters' marks: a band of rougher stone along each face's foot, and rubble left on the ledge below.
    b.box('basalt_rock_face', 0, (k ? tops[k - 1]! : ground(0, l.z + 0.3)) + 0.15, l.z + 0.04, l.w - 0.6, 0.3, 0.1);
    for (let j = 0; j < 6; j++) {
      const sz = 0.25 + rand() * 0.3;
      b.box('ochre_stone', (rand() - 0.5) * (l.w - 2), (k ? tops[k - 1]! : ground(0, l.z + 1)) + sz * 0.35, l.z + 0.5 + rand() * 1.4, sz, sz * 0.7, sz, { x: rand(), y: rand() * 3 });
    }
  });

  // --- Blocks half cut out of the lowest ledge: grooves round them, one wedged free. ---
  {
    const top = tops[0]!, z = LEDGES[0].z - 1.4;
    for (let k = 0; k < 4; k++) {
      const x = -5 + k * 1.9;
      b.box('basalt_rock_face', x + 0.85, top + 0.01, z, 0.08, 0.02, 1.5);
      b.box('basalt_rock_face', x, top + 0.01, z + 0.78, 1.7, 0.02, 0.08);
    }
    b.box('ochre_stone', 3.2, top + 0.42, z, 1.6, 0.8, 1.4, { y: 0.08 });
    b.solid(3.2, top + 0.42, z, 1.6, 0.8, 1.4);
    for (const dx of [-0.5, 0.5]) b.box('blackened_rusted_iron', 3.2 + dx, top + 0.1, z + 0.72, 0.1, 0.2, 0.16, { x: 0.4 });
  }

  // --- The derrick: a mast, its boom reaching over the ledge, a block hanging from it, ropes to pegs. ---
  {
    const mx = 6.5, mz = 1.6, foot = ground(mx, mz);
    b.box('ochre_stone', mx, foot + 0.2, mz, 1.4, 0.6, 1.4);
    const H = Math.max(9.5, tops[0]! - foot + 5.5);
    b.box('raw_timber', mx, foot + 0.5 + H / 2, mz, 0.36, H, 0.36);
    b.solid(mx, foot + 0.5 + H / 2, mz, 0.5, H, 0.5);
    // The boom leans up far enough that its tip clears the lowest ledge by a good height.
    const L = 7.2, by = foot + 2.2, lean = Math.asin(Math.min(0.95, Math.max(0.5, (tops[0]! + 3.2 - by) / L)));
    b.box('raw_timber', mx, by + (L / 2) * Math.sin(lean), mz - (L / 2) * Math.cos(lean), 0.26, 0.26, L, { x: lean });
    const tipY = by + L * Math.sin(lean), tipZ = mz - L * Math.cos(lean);
    // A rope from the mast's head to the boom's tip, and the fall down to the block.
    const headY = foot + 0.5 + H, dy = headY - tipY, dz = mz - tipZ;
    b.box('raw_timber', mx, (headY + tipY) / 2, (mz + tipZ) / 2, 0.05, Math.hypot(dy, dz), 0.05, { x: Math.atan2(dz, dy) });
    const blockY = Math.min(tops[0]! + 1.5, tipY - 1.2);
    b.box('raw_timber', mx, (tipY + blockY + 0.4) / 2, tipZ, 0.05, tipY - blockY - 0.4, 0.05);
    b.box('ochre_stone', mx, blockY, tipZ, 1.3, 0.75, 0.75, { y: 0.3 });
    // Guy ropes out to the sides and the front, pegged into the floor.
    for (const dx of [-4.5, 4.5]) {
      const px = mx + dx, py = ground(px, mz), h = headY - py;
      b.box('raw_timber', (mx + px) / 2, (headY + py) / 2, mz, 0.04, Math.hypot(dx, h), 0.04, { z: Math.atan2(dx, h) });
      b.box('raw_timber', px, py + 0.2, mz, 0.1, 0.5, 0.1);
    }
    {
      const pz = mz + 5, py = ground(mx, pz), h = headY - py;
      b.box('raw_timber', mx, (headY + py) / 2, (mz + pz) / 2, 0.04, Math.hypot(5, h), 0.04, { x: -Math.atan2(5, h) });
      b.box('raw_timber', mx, py + 0.2, pz, 0.1, 0.5, 0.1);
    }
    // The winch at its foot.
    for (const dz of [-0.6, 0.6]) b.box('raw_timber', mx + 1.1, foot + 0.6, mz + dz, 0.16, 1.2, 0.16);
    b.box('raw_timber', mx + 1.1, foot + 1.0, mz, 0.3, 0.3, 1.4);
  }

  // --- Dressed blocks stacked in the yard, two courses high, waiting for the carts. ---
  {
    const sx = -6.5, sz = 5, y = ground(sx, sz);
    for (let row = 0; row < 3; row++) for (let col = 0; col < 4; col++) for (let lay = 0; lay < (row === 2 ? 1 : 2); lay++) {
      if (lay === 1 && rand() < 0.25) continue;
      b.box('ochre_stone', sx + (col - 1.5) * 1.5, y + 0.36 + lay * 0.72, sz + (row - 1) * 0.8, 1.42, 0.7, 0.74, { y: (rand() - 0.5) * 0.05 });
    }
    b.solid(sx, y + 0.72, sz, 6.2, 1.44, 2.5);
  }

  // --- A sledge with a block roped onto it, its tow rope trailing. ---
  {
    const sx = 1.8, sz = 7, y = ground(sx, sz);
    for (const dx of [-0.6, 0.6]) b.box('charred_timber_beams', sx + dx, y + 0.1, sz, 0.18, 0.2, 2.8);
    b.box('raw_timber', sx, y + 0.26, sz, 1.6, 0.1, 2.4);
    b.box('ochre_stone', sx, y + 0.71, sz, 1.3, 0.8, 1.6);
    b.box('ochre_cloth', sx, y + 0.72, sz, 1.34, 0.06, 1.64);
    b.box('raw_timber', sx, y + 0.05, sz + 2.6, 0.05, 0.05, 2.4);
    b.solid(sx, y + 0.6, sz, 1.6, 1.2, 2.8);
  }

  // --- The spoil heap beside the cut. ---
  {
    const hx = -11.5, hz = 0.5, y = ground(hx, hz), r = 2.6;
    for (let k = 0; k < 34; k++) {
      const a = rand() * Math.PI * 2, d = Math.sqrt(rand()) * r, sz = 0.3 + rand() * 0.45;
      const h = (1 - d / r) * r * 0.55;
      b.box('ochre_stone', hx + Math.sin(a) * d, y + h + sz * 0.3, hz + Math.cos(a) * d, sz, sz * 0.8, sz, { x: rand(), y: rand() * 3, z: rand() });
    }
    b.box('ochre_stone', hx, y + r * 0.2, hz, r * 1.2, r * 0.45, r * 1.2, { y: rand() * 3 });
    b.solid(hx, y + r * 0.28, hz, r * 1.3, r * 0.56, r * 1.3);
  }

  // --- The cutters' awning: four poles and an ochre canvas, their tools, a water butt, sacks. ---
  {
    const ax = -9, az = 9, w = 4, d = 3, y = ground(ax, az);
    for (const [px, pz, h] of [[-w / 2, -d / 2, 2.7], [w / 2, -d / 2, 2.7], [-w / 2, d / 2, 2.2], [w / 2, d / 2, 2.2]] as const) {
      const py = ground(ax + px, az + pz);
      b.box('raw_timber', ax + px, py + h / 2, az + pz, 0.14, h, 0.14);
      b.solid(ax + px, py + h / 2, az + pz, 0.14, h, 0.14);
    }
    b.box('ochre_cloth', ax, y + 2.5, az, w + 0.4, 0.05, d + 0.4, { x: Math.atan2(0.5, d) });
    b.box('raw_timber', ax, y + 0.75, az - 1, 2.6, 0.08, 0.7);
    for (let k = 0; k < 5; k++) b.box('blackened_rusted_iron', ax - 1 + k * 0.5, y + 0.82, az - 1.1 + rand() * 0.2, 0.08, 0.06, 0.5, { y: rand() - 0.5 });
    for (const dx of [-1.2, 1.2]) b.box('raw_timber', ax + dx, y + 0.37, az - 1, 0.1, 0.74, 0.6);
    b.prop('barrel', ax + 1.5, az + 0.6, rand() * 3, 1, y);
    b.prop('crate', ax - 1.4, az + 0.8, rand() * 3, 0.9, y);
    for (let k = 0; k < 2; k++) {
      const [wx, wz] = world(ax + 0.4 + k * 0.6, az + 1);
      b.at(0, 0, 0);
      sack(b, wx, wz, worldGround(wx, wz).y, rand);
      b.at(t.x, t.z, t.yaw, 0);
    }
    b.post('keeper', ax + 0.3, az + 0.6, 0.6, y);
  }

  // --- A ladder up the lowest ledge's face. ---
  {
    const lx = -6.8, foot = ground(lx, LEDGES[0].z + 1.2);
    ladder(b, lx, foot, LEDGES[0].z + 1.2, tops[0]! + 0.9, LEDGES[0].z - 0.05);
  }

  // --- Poles for scaffolds and a cart for the blocks. ---
  b.at(0, 0, 0);
  {
    const [wx, wz] = world(12, 6);
    b.at(0, 0, 0, worldGround(wx, wz).y);
    timberStack(b, wx, wz, t.yaw + Math.PI / 2, rand);
    const [cx, cz] = world(-1.5, 12);
    parkedCart(b, cx, cz, worldGround(cx, cz).y, t.yaw + 1.3 + rand() * 0.4, rand);
  }

  // --- The cutters: two on the ledge at the half-cut blocks, one at the winch, one with the sledge. ---
  b.at(t.x, t.z, t.yaw, 0);
  const ledge = tops[0]!;
  b.post('crew', -3.1, LEDGES[0].z - 0.5, Math.PI, ledge);
  b.post('crew', 1.0, LEDGES[0].z - 0.4, Math.PI + 0.4, ledge);
  b.post('crew', 8.2, 2.4, -Math.PI / 2, ground(8.2, 2.4));
  b.post('porter', 1.8, 9.9, Math.PI, ground(1.8, 9.9));
  b.at(0, 0, 0);
}

/** Every quarry as it reads from afar: the three ledges as plain blocks, inside the near ones, and the derrick's mast. */
export function buildFarQuarries(b: WorldBuilder, all: readonly Quarry[]): void {
  for (const t of all) {
    b.at(t.x, t.z, t.yaw, 0);
    const tops = ledgeTops(t);
    LEDGES.forEach((l, k) => b.box('ochre_stone', 0, (t.y - 0.5 + tops[k]! - 0.1) / 2, l.z - DEPTH / 2, l.w - 0.3, tops[k]! - 0.1 - (t.y - 0.5), DEPTH - 0.3));
  }
  b.at(0, 0, 0);
}
