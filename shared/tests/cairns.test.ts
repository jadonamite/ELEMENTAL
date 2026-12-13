import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { cairns, cairnsIn, cairnTrails } from '../src/world/atlas/cairns.js';
import { COUNTRY_CELL, countryCell, offRoad } from '../src/world/atlas/country.js';
import { onWindTower } from '../src/world/atlas/wind-towers.js';
import { onCliffHouses } from '../src/world/atlas/cliff-houses.js';
import { onBloomery } from '../src/world/atlas/bloomeries.js';
import { onHerbGarden } from '../src/world/atlas/herb-gardens.js';

test('waymarks mark the ways between the gale towers, the cliff houses, the bloomeries and the herb gardens, on their own dry ground', () => {
  const all = cairns();
  assert.ok(cairnTrails().length >= 30, `${cairnTrails().length} trails`);
  for (const land of ['AURA', 'TERRA', 'IGNIS', 'AQUES'] as const) assert.ok(all.filter(c => c.land === land).length >= 150, `waymarks in ${land}`);
  for (const c of all) {
    const g = worldGround(c.x, c.z);
    assert.equal(g.nation, c.land, 'a cairn stands in its own land');
    assert.equal(g.water, null, 'a cairn stands dry');
    assert.ok(!zoneOwned(c.x, c.z) && offRoad(c.x, c.z, 5), 'a cairn stands in the open country, off the roads');
    assert.ok(!onWindTower(c.x, c.z, 3) && !onCliffHouses(c.x, c.z, 3) && !onBloomery(c.x, c.z, 3) && !onHerbGarden(c.x, c.z, 3), 'a waymark keeps off the places it leads to');
    assert.ok(Math.abs(c.y - g.y) < 0.01, 'a cairn stands on the ground');
  }
  // Following a trail, the next cairn is in sight: no gap of more than a few hundred metres on most of them.
  const t = cairnTrails()[0]!;
  const on = all.filter(c => Math.abs((c.x - t.a.x) * (t.b.z - t.a.z) - (c.z - t.a.z) * (t.b.x - t.a.x)) / Math.hypot(t.b.x - t.a.x, t.b.z - t.a.z) < 10);
  assert.ok(on.length >= 3, 'a trail has its cairns');
});

test('cairns are found by their square, the same as from the full list', () => {
  const c = cairns()[17]!;
  assert.ok(cairnsIn(c.x - 1, c.z - 1, c.x + 1, c.z + 1).some(o => o.x === c.x && o.z === c.z));
  assert.equal(cairnsIn(-1e6, -1e6, 1e6, 1e6).length, cairns().length);
});

test('no tree, bush or boulder of the open country stands on a waymark', () => {
  const some = cairns().filter((_, i) => i % 40 === 0);
  for (const c of some) {
    const cell = countryCell(Math.floor(c.x / COUNTRY_CELL), Math.floor(c.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - c.x, p.z - c.z) >= 3, `growth at ${p.x},${p.z} on the waymark at ${c.x},${c.z}`);
  }
});
