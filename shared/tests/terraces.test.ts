import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { TERRACE_RADIUS, onTerraces, terraceSlope, terracesIn } from '../src/world/atlas/terraces.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { flocksIn } from '../src/world/atlas/flocks.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = terracesIn(-40000, -40000, 40000, 40000);

test("TERRA's vine terraces climb steady slopes of its open country, off the roads and clear of the hamlets", () => {
  assert.ok(all.length >= 40, `${all.length} sets`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'TERRA');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null, 'dry open ground');
    assert.equal(terraceSlope(t.x, t.z) !== null, true, 'a steady slope');
    const up = worldGround(t.x + Math.sin(t.yaw) * 12, t.z + Math.cos(t.yaw) * 12).y;
    assert.ok(up > t.y + 1, 'climbing along its heading');
    assert.ok(offRoad(t.x, t.z, TERRACE_RADIUS), 'off the roads');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 160), 'clear of the hamlets');
    assert.ok(onTerraces(t.x + TERRACE_RADIUS - 1, t.z) && !onTerraces(t.x + TERRACE_RADIUS + 1, t.z) || all.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 80), 'its ground has an edge');
  }
});

test('no tree, boulder or flock stands on the terraces', () => {
  for (const t of all.slice(0, 30)) {
    assert.ok(!flocksIn(t.x - 60, t.z - 60, t.x + 60, t.z + 60).some(f => Math.hypot(f.x - t.x, f.z - t.z) < TERRACE_RADIUS + 11), 'no flock');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= TERRACE_RADIUS, 'no growth on the beds');
  }
});
