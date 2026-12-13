import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { REFUGE_RADIUS, refugesIn, onRefuge } from '../src/world/atlas/refuges.js';
import { offRoad } from '../src/world/atlas/off-road.js';

import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = refugesIn(-40000, -40000, 40000, 40000);

test("AURA's refuges stand on its high ground, off the roads, clear of the hamlets", () => {
  assert.ok(all.length >= 12, `${all.length} camps`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AURA');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * REFUGE_RADIUS, t.z + Math.cos(a) * REFUGE_RADIUS).y - t.y) <= 2.6, 'level');
    }
    assert.ok(offRoad(t.x, t.z, REFUGE_RADIUS), 'off the roads');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onRefuge(t.x + REFUGE_RADIUS - 1, t.z) && !onRefuge(t.x + REFUGE_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= REFUGE_RADIUS, 'no growth round the refuge');
  }
});
