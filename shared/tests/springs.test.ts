import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { SPRING_RADIUS, springsIn, onSpring } from '../src/world/atlas/springs.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onHerbGarden } from '../src/world/atlas/herb-gardens.js';
import { onWeir } from '../src/world/atlas/weirs.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = springsIn(-40000, -40000, 40000, 40000);

test("AQUES's healing springs lie on level ground in its open country, off the roads, clear of the hamlets, herb gardens and weirs", () => {
  assert.ok(all.length >= 20, `${all.length} springs`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AQUES');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * SPRING_RADIUS, t.z + Math.cos(a) * SPRING_RADIUS).y - t.y) <= 1.4, 'level');
    }
    assert.ok(offRoad(t.x, t.z, SPRING_RADIUS) && !onHerbGarden(t.x, t.z, SPRING_RADIUS) && !onWeir(t.x, t.z, SPRING_RADIUS), 'off the roads, clear of the herb gardens and weirs');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onSpring(t.x + SPRING_RADIUS - 1, t.z) && !onSpring(t.x + SPRING_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= SPRING_RADIUS, 'no growth round the spring');
  }
});
