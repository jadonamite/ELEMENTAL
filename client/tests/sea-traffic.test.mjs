import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshBasicMaterial, Scene } from 'three';
import { shipsAt } from '../../shared/src/world/atlas/sea-traffic.ts';
import { createSeaTraffic, fleetSize } from '../src/world/sea-traffic.ts';

test('ships under sail ride the seas where the clock puts them, drawn only within sight', () => {
  const scene = new Scene();
  const traffic = createSeaTraffic(scene, () => new MeshBasicMaterial(), false);
  assert.equal(traffic.group.children.length, fleetSize());
  assert.ok(fleetSize() >= 10);
  const now = 5000, ship = shipsAt(now)[0];
  traffic.update(ship.x, ship.z, now);
  const shown = traffic.group.children.filter((g) => g.visible);
  assert.ok(shown.length >= 1 && shown.length < fleetSize(), `${shown.length} in sight`);
  const g = traffic.group.children[0];
  assert.ok(g.visible && Math.hypot(g.position.x - ship.x, g.position.z - ship.z) < 0.01, 'the first ship stands where the clock puts it');
  assert.ok(Math.abs(g.position.y) < 0.5, 'it rides at the waterline');
  // A cog carries masts well above its deck; the model is solid.
  let top = -Infinity, meshes = 0;
  g.traverse((o) => { if (o.isMesh) { meshes++; o.geometry.computeBoundingBox(); top = Math.max(top, o.geometry.boundingBox.max.y); } });
  assert.ok(meshes >= 3 && top > 12, `masts reach ${top}`);
  traffic.update(0, 0, now);
  traffic.dispose();
  assert.ok(!scene.children.includes(traffic.group));
});
