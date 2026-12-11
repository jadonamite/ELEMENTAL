import { CylinderGeometry, Matrix4 } from 'three';
import type { WorldBuilder } from './builder.js';

/** A wheel on an axle across the carriage, in the builder's current frame. */
function wheel(b: WorldBuilder, x: number, z: number, r: number): void {
  b.add('charred_timber_beams', new CylinderGeometry(r, r, 0.16, 16), new Matrix4().makeRotationX(Math.PI / 2).setPosition(x, r, z));
  b.add('gold_trim', new CylinderGeometry(r * 0.22, r * 0.22, 0.22, 10), new Matrix4().makeRotationX(Math.PI / 2).setPosition(x, r, z));
}

/**
 * The Lord's coach: a red lacquered carriage on four wheels with its shafts forward (+x before `yaw`) and its door on
 * the +z side. It stands at (x, z) turned by `yaw`, as one solid. Both coach stops, Sindr's and Chromara's, draw it.
 */
export function coachCarriage(b: WorldBuilder, x: number, z: number, yaw = 0): void {
  b.at(x, z, yaw);
  b.box('red_lacquer', 0, 1.95, 0, 5.2, 1.9, 2.2);
  b.box('charred_timber_beams', 0, 3.0, 0, 5.6, 0.22, 2.5);
  b.box('gold_trim', 0, 3.16, 0, 5.0, 0.1, 2.0);
  b.box('gold_trim', 0, 1.0, 0, 5.3, 0.12, 2.3);
  b.box('window', -1.2, 2.25, 1.11, 0.9, 0.7, 0.02);
  b.box('window', 1.2, 2.25, 1.11, 0.9, 0.7, 0.02);
  b.box('charred_timber_beams', 0, 1.95, 1.12, 0.9, 1.5, 0.04);
  b.box('charred_timber_beams', 3.4, 1.3, 0, 1.4, 0.25, 1.8);
  b.box('charred_timber_beams', 5.2, 0.8, 0, 2.6, 0.12, 0.12);
  for (const dx of [-2, 2]) for (const dz of [-1.2, 1.2]) wheel(b, dx, dz, dx < 0 ? 0.85 : 0.7);
  b.solid(0.6, 1.5, 0, 7.2, 3, 2.8);
  b.at(0, 0, 0);
}
