import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { REED_RADIUS, reedGroundsIn, onReeds } from '../src/world/atlas/reeds.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onHerbGarden } from '../src/world/atlas/herb-gardens.js';
import { onWeir } from '../src/world/atlas/weirs.js';
import { onSpring } from '../src/world/atlas/springs.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = reedGroundsIn(-40000, -40000, 40000, 40000);

test("AQUES's reed cutters work the flat low delta, off the roads, clear of the hamlets, herb gardens, weirs and springs", () => {
  assert.ok(all.length >= 40, `${all.length} grounds`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AQUES');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land' && t.y <= 120, 'dry low ground');
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * REED_RADIUS, t.z + Math.cos(a) * REED_RADIUS).y - t.y) <= 1.2, 'flat');
    }
    assert.ok(offRoad(t.x, t.z, REED_RADIUS) && !onHerbGarden(t.x, t.z, REED_RADIUS) && !onWeir(t.x, t.z, REED_RADIUS) && !onSpring(t.x, t.z, REED_RADIUS), 'off the roads, clear of the rest');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onReeds(t.x + REED_RADIUS - 1, t.z) && !onReeds(t.x + REED_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= REED_RADIUS, 'no growth on the cutters\' ground');
  }
});
