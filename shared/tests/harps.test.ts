import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { HARP_DECK, HARP_RADIUS, harpsIn, onHarp } from '../src/world/atlas/harps.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onRefuge } from '../src/world/atlas/refuges.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = harpsIn(-40000, -40000, 40000, 40000);

test("AURA's wind harps run out on stilts over its steep slopes, off the roads, clear of the hamlets and refuges", () => {
  assert.ok(all.length >= 30, `${all.length} harps`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AURA');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    const s = Math.sin(t.yaw), c = Math.cos(t.yaw);
    const end = worldGround(t.x + HARP_DECK.out * s, t.z + HARP_DECK.out * c).y;
    assert.ok(t.y - end >= 2.5 && t.y - end <= 7, 'the slope falls away under the deck, within the stilts');
    const back = worldGround(t.x - 3 * s, t.z - 3 * c).y;
    assert.ok(Math.abs(back - t.y) <= 1.6, 'a landing behind the root');
    assert.ok(offRoad(t.x, t.z, HARP_RADIUS) && !onRefuge(t.x, t.z, HARP_RADIUS), 'off the roads, clear of the refuges');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onHarp(t.x + HARP_RADIUS - 1, t.z) && !onHarp(t.x + HARP_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= HARP_RADIUS, 'no growth round the harp');
  }
});
