import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { OCHRE_RADIUS, ochreWorksIn, onOchreWorks } from '../src/world/atlas/ochre-works.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onTerraces } from '../src/world/atlas/terraces.js';
import { onQuarry } from '../src/world/atlas/quarries.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = ochreWorksIn(-40000, -40000, 40000, 40000);

test("TERRA's ochre works lie on level ground in its open country, off the roads, clear of the hamlets, terraces and quarries", () => {
  assert.ok(all.length >= 30, `${all.length} works`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'TERRA');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * OCHRE_RADIUS, t.z + Math.cos(a) * OCHRE_RADIUS).y - t.y) <= 1.6, 'level');
    }
    assert.ok(offRoad(t.x, t.z, OCHRE_RADIUS) && !onTerraces(t.x, t.z, OCHRE_RADIUS) && !onQuarry(t.x, t.z, OCHRE_RADIUS), 'off the roads, clear of the terraces and quarries');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onOchreWorks(t.x + OCHRE_RADIUS - 1, t.z) && !onOchreWorks(t.x + OCHRE_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= OCHRE_RADIUS, 'no growth on the works');
  }
});
