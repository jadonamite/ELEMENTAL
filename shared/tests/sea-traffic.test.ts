import assert from 'node:assert/strict';
import test from 'node:test';
import { gradedRoads } from '../src/world/atlas/ground.ts';
import { deepSea } from '../src/world/atlas/sea-lanes.ts';
import { alongLane, seaLanes, SHIP_SPEED, shipsAt } from '../src/world/atlas/sea-traffic.ts';

test('every sea lane keeps to deep water, clear of the bridges, and closes on itself', () => {
  const lanes = seaLanes();
  assert.ok(lanes.length >= 6, 'the outer sea and the four straits');
  assert.ok(lanes.filter(l => l.kind === 'skiff').length === 4, 'a lane round each strait');
  const bridges: Array<[number, number]> = [];
  for (const r of gradedRoads()) for (const s of r.samples) if (s.bridge) bridges.push([s.x, s.z]);
  assert.ok(bridges.length > 0);
  for (const lane of lanes) {
    assert.ok(lane.ships >= 1 && lane.points.length >= 6, lane.id);
    let near = Infinity, dry = 0, n = 0;
    for (let s = 0; s < lane.length; s += 100) {
      const p = alongLane(lane, s);
      n++;
      if (!deepSea(p.x, p.z)) dry++;
      for (const [bx, bz] of bridges) near = Math.min(near, Math.hypot(bx - p.x, bz - p.z));
    }
    assert.equal(dry, 0, `${lane.id}: ${dry} of ${n} samples out of deep water`);
    assert.ok(near > 150, `${lane.id} passes ${near.toFixed(0)} m from a bridge`);
    const a = alongLane(lane, 0), b = alongLane(lane, lane.length);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) < 1, `${lane.id} closes`);
  }
});

test('ships move steadily along their lanes, the same for everyone', () => {
  const lane = seaLanes()[0]!;
  for (let s = 0; s < lane.length; s += 997) {
    const a = alongLane(lane, s), b = alongLane(lane, s + 10);
    assert.ok(Math.hypot(a.x - b.x, a.z - b.z) <= 10.01, 'no jumps');
  }
  const t0 = shipsAt(1000), t1 = shipsAt(1001);
  assert.equal(t0.length, seaLanes().reduce((n, l) => n + l.ships, 0));
  t0.forEach((s, k) => {
    const d = Math.hypot(t1[k]!.x - s.x, t1[k]!.z - s.z);
    assert.ok(d <= SHIP_SPEED[s.kind] + 0.01, `${s.lane}:${s.n} moved ${d}`);
    // The bow points the way the ship goes.
    if (d > 1) assert.ok(Math.cos(Math.atan2(t1[k]!.x - s.x, t1[k]!.z - s.z) - s.yaw) > 0.7, `${s.lane}:${s.n} sails bow first`);
  });
  assert.deepEqual(shipsAt(1234.5), shipsAt(1234.5));
});
