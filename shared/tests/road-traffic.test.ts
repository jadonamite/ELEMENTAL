import assert from 'node:assert/strict';
import test from 'node:test';
import { gradedRoads, openRoadAt } from '../src/world/atlas/ground.js';
import { CART_SPEED, cartsAt, cartsOn } from '../src/world/atlas/road-traffic.js';

test('every open road carries carts, both ways, each on the road and on its own side of it', () => {
  const now = 1_765_600_000;
  const carts = cartsAt(now);
  assert.equal(carts.length, gradedRoads().reduce((n, r) => n + cartsOn(r), 0));
  for (const road of gradedRoads()) assert.ok(carts.some(c => c.road === road.road.id), `${road.road.id} has a cart`);
  let out = 0, back = 0;
  for (const c of carts) {
    const r = openRoadAt(c.x, c.z);
    assert.ok(r, `${c.road}:${c.n} is on a road`);
    assert.ok(r.distance < r.road.width / 2, `${c.road}:${c.n} keeps to the road`);
    assert.ok(Math.abs(r.y - c.y) < 1.5, `${c.road}:${c.n} rides on the road's surface`);
    const road = gradedRoads().find(g => g.road.id === c.road)!;
    const a = road.samples[0]!, b = road.samples[road.samples.length - 1]!;
    const toEnd = Math.atan2(b.x - a.x, b.z - a.z);
    if (Math.cos(c.yaw - toEnd) > 0) out++; else back++;
  }
  assert.ok(out > 5 && back > 5, `carts both ways (${out} out, ${back} back)`);
});

test("where a cart is follows from the clock: the same for everyone, at an ox's walking pace", () => {
  const a = cartsAt(5000), b = cartsAt(5000), c = cartsAt(5010);
  assert.deepEqual(a, b);
  for (let i = 0; i < a.length; i++) {
    const moved = Math.hypot(c[i]!.x - a[i]!.x, c[i]!.z - a[i]!.z);
    assert.ok(moved <= CART_SPEED * 10 + 4, `${a[i]!.road}:${a[i]!.n} moves at a walk (${moved.toFixed(1)} m in 10 s)`);
    assert.ok(Math.abs(c[i]!.walked - a[i]!.walked - CART_SPEED * 10) < 1e-6);
  }
});
