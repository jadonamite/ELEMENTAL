import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { DRILL_RADIUS, drillYardsIn, onDrillYard } from '../src/world/atlas/drill-yards.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onBloomery } from '../src/world/atlas/bloomeries.js';
import { onClamp } from '../src/world/atlas/charcoal.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = drillYardsIn(-40000, -40000, 40000, 40000);

test("IGNIS's drill yards lie on level ground in its open country, off the roads, clear of the hamlets, bloomeries and charcoal camps", () => {
  assert.ok(all.length >= 20, `${all.length} yards`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'IGNIS');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * DRILL_RADIUS, t.z + Math.cos(a) * DRILL_RADIUS).y - t.y) <= 1.6, 'level');
    }
    assert.ok(offRoad(t.x, t.z, DRILL_RADIUS) && !onBloomery(t.x, t.z, DRILL_RADIUS) && !onClamp(t.x, t.z, DRILL_RADIUS), 'off the roads, clear of the bloomeries and camps');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onDrillYard(t.x + DRILL_RADIUS - 1, t.z) && !onDrillYard(t.x + DRILL_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= DRILL_RADIUS, 'no growth on the yard');
  }
});
