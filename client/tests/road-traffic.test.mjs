import assert from 'node:assert/strict';
import test from 'node:test';
import { MeshBasicMaterial, Scene } from 'three';
import { cartsAt } from '../../shared/src/world/atlas/road-traffic.ts';
import { createRoadTraffic } from '../src/world/road-traffic.ts';

test('the carts near the walker are drawn where the clock puts them, wheels turning; the rest are hidden', () => {
  const scene = new Scene();
  const traffic = createRoadTraffic(scene, () => new MeshBasicMaterial({ vertexColors: true }), false);
  const now = 2_000_000;
  const at = cartsAt(now);
  const c = at.find((x) => !x.owned);
  traffic.update(c.x, c.z, now);
  assert.ok(traffic.shown() >= 1 && traffic.shown() < at.length / 4, `a few drawn (${traffic.shown()})`);
  const shown = traffic.group.children.filter((g) => g.visible);
  const mine = shown.find((g) => Math.hypot(g.position.x - c.x, g.position.z - c.z) < 0.01);
  assert.ok(mine, 'the near cart stands at its place');
  assert.ok(Math.abs(mine.rotation.y - c.yaw) < 1e-9);
  const wheel = mine.children[1];
  const turned = wheel.rotation.x;
  traffic.update(c.x, c.z, now + 1);
  assert.ok(Math.abs(wheel.rotation.x - turned) > 1, 'its wheels turn as it goes');
  traffic.update(c.x + 50_000, c.z + 50_000, now);
  assert.ok(traffic.group.children.every((g) => !g.visible || Math.hypot(g.position.x - c.x - 50_000, g.position.z - c.z - 50_000) < 700));
  traffic.dispose();
  assert.equal(scene.children.length, 0);
});
