import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { WEIR_RADIUS, onWeir, weirs, weirsIn } from '../src/world/atlas/weirs.js';
import { flocksIn } from '../src/world/atlas/flocks.js';
import { cairnsIn } from '../src/world/atlas/cairns.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

test("the delta's fish weirs stand on the low banks of AQUES's rivers, apart, in the open world, their fences out over the water", () => {
  const all = weirs();
  assert.ok(all.length >= 12, `${all.length} weirs`);
  for (const w of all) {
    const g = worldGround(w.x, w.z);
    assert.equal(g.nation, 'AQUES', 'in AQUES');
    assert.equal(g.kind, 'land', 'on the bank');
    assert.ok(!zoneOwned(w.x, w.z), 'in the open world');
    assert.ok(g.y >= w.y && g.y - w.y <= 2.5, 'a low bank by the water');
    for (let d = w.shore + 3; d <= w.shore + w.reach; d += 2) {
      const a = worldGround(w.x + Math.sin(w.yaw) * d, w.z + Math.cos(w.yaw) * d);
      assert.ok(a.water !== null && a.water >= a.y + 0.4, 'the fence runs out over the water');
    }
    assert.ok(w.shore + w.reach <= 32, 'the fence stays near its bank');
    const end = w.shore + w.reach;
    assert.ok(onWeir(w.x + Math.sin(w.yaw) * end, w.z + Math.cos(w.yaw) * end), 'its fence is on its ground');
    assert.ok(!all.some(o => o !== w && Math.hypot(o.x - w.x, o.z - w.z) < 300), 'apart');
    const back = (d: number) => onWeir(w.x - Math.sin(w.yaw) * d, w.z - Math.cos(w.yaw) * d);
    assert.ok(back(WEIR_RADIUS - 1) && !back(WEIR_RADIUS + 1), 'its ground has an edge');
    assert.ok(weirsIn(w.x - 1, w.z - 1, w.x + 1, w.z + 1).includes(w), 'found by its square');
  }
});

test('no tree, flock or waymark stands on a weir', () => {
  for (const w of weirs()) {
    const x0 = w.x - 60, z0 = w.z - 60, x1 = w.x + 60, z1 = w.z + 60;
    assert.ok(!flocksIn(x0, z0, x1, z1).some(f => Math.hypot(f.x - w.x, f.z - w.z) < WEIR_RADIUS + 11), 'no flock');
    assert.ok(!cairnsIn(x0, z0, x1, z1).some(c => Math.hypot(c.x - w.x, c.z - w.z) < WEIR_RADIUS), 'no waymark');
    const cell = countryCell(Math.floor(w.x / COUNTRY_CELL), Math.floor(w.z / COUNTRY_CELL));
    for (const t of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(t.x - w.x, t.z - w.z) >= WEIR_RADIUS, 'no growth on the weir');
  }
});
