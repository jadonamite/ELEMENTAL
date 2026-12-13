import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { SEEP_FALL, SEEP_RADIUS, onSeep, seepsIn } from '../src/world/atlas/seeps.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onBloomery } from '../src/world/atlas/bloomeries.js';
import { onClamp } from '../src/world/atlas/charcoal.js';
import { onDrillYard } from '../src/world/atlas/drill-yards.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = seepsIn(-40000, -40000, 40000, 40000);

test("IGNIS's lava seeps lie on its broken slopes, off the roads, clear of the hamlets, camps and yards, running downhill", () => {
  assert.ok(all.length >= 40, `${all.length} seeps`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'IGNIS');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * SEEP_RADIUS, t.z + Math.cos(a) * SEEP_RADIUS).y - t.y) <= SEEP_FALL, 'a slope, not a cliff');
    }
    const down = worldGround(t.x + Math.sin(t.yaw) * 8, t.z + Math.cos(t.yaw) * 8).y, up = worldGround(t.x - Math.sin(t.yaw) * 8, t.z - Math.cos(t.yaw) * 8).y;
    assert.ok(down <= up + 1e-6, 'its fan runs downhill');
    assert.ok(offRoad(t.x, t.z, SEEP_RADIUS) && !onBloomery(t.x, t.z, SEEP_RADIUS) && !onClamp(t.x, t.z, SEEP_RADIUS) && !onDrillYard(t.x, t.z, SEEP_RADIUS), 'off the roads, clear of the works');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 190), 'clear of the hamlets');
    assert.ok(onSeep(t.x + SEEP_RADIUS - 1, t.z) && !onSeep(t.x + SEEP_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= SEEP_RADIUS, 'no growth on the crust');
  }
});
