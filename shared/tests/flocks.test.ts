import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { FLOCK_RADIUS, flocksIn } from '../src/world/atlas/flocks.js';
import { COUNTRY_CELL, countryCell, offRoad } from '../src/world/atlas/country.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { onMill } from '../src/world/atlas/mills.js';
import { onQuarry } from '../src/world/atlas/quarries.js';

test('flocks graze out in the open country of every nation, each on level dry ground of its own land, clear of the roads and farms', () => {
  const all = flocksIn(-40000, -40000, 40000, 40000);
  for (const land of ['AURA', 'TERRA', 'IGNIS', 'AQUES'] as const) assert.ok(all.filter(f => f.land === land).length >= (land === 'IGNIS' ? 10 : 60), `flocks in ${land}: ${all.filter(f => f.land === land).length}`);
  for (const f of all) {
    const g = worldGround(f.x, f.z);
    assert.equal(g.nation, f.land, 'a flock grazes its own land');
    assert.equal(g.water, null, 'a flock grazes dry ground');
    assert.ok(!zoneOwned(f.x, f.z) && offRoad(f.x, f.z, FLOCK_RADIUS), 'a flock grazes the open country, off the roads');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - f.x, h.z - f.z) < 150) && !onMill(f.x, f.z, FLOCK_RADIUS) && !onQuarry(f.x, f.z, FLOCK_RADIUS), 'clear of the hamlets and places');
    assert.ok(Math.abs(f.y - g.y) < 0.01, 'on the ground');
  }
  // Found the same by any box that holds it.
  const f = all[11]!;
  assert.deepEqual(flocksIn(f.x - 3, f.z - 3, f.x + 3, f.z + 3), [f]);
});

test("no tree, bush or boulder of the open country stands among a flock", () => {
  const some = flocksIn(-40000, -40000, 40000, 40000).filter((_, i) => i % 25 === 0);
  for (const f of some) {
    const cell = countryCell(Math.floor(f.x / COUNTRY_CELL), Math.floor(f.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - f.x, p.z - f.z) >= FLOCK_RADIUS, `growth at ${p.x},${p.z} among the flock at ${f.x},${f.z}`);
  }
});
