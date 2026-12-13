import assert from 'node:assert/strict';
import test from 'node:test';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { BELL_CLIMB, BELL_FOOT, BELL_HEAD, BELL_RADIUS, bellStairsIn, onBellStair } from '../src/world/atlas/bell-stairs.js';
import { offRoad } from '../src/world/atlas/off-road.js';
import { onHarp } from '../src/world/atlas/harps.js';
import { onRefuge } from '../src/world/atlas/refuges.js';
import { onBleachGreen } from '../src/world/atlas/bleach-greens.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { COUNTRY_CELL, countryCell } from '../src/world/atlas/country.js';

const all = bellStairsIn(-40000, -40000, 40000, 40000);

test("AURA's bell stairs climb a real slope in its open country, off the roads, clear of the hamlets, harps, refuges and greens", () => {
  assert.ok(all.length >= 50, `${all.length} stairs`);
  for (const t of all) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AURA');
    assert.ok(!zoneOwned(t.x, t.z) && g.water === null && g.kind === 'land', 'dry open ground');
    const s = Math.sin(t.yaw), c = Math.cos(t.yaw);
    const climb = worldGround(t.x - s * BELL_HEAD, t.z - c * BELL_HEAD).y - worldGround(t.x + s * BELL_FOOT, t.z + c * BELL_FOOT).y;
    assert.ok(climb >= BELL_CLIMB[0] && climb <= BELL_CLIMB[1], `climbs ${climb}`);
    assert.ok(offRoad(t.x, t.z, BELL_RADIUS) && !onHarp(t.x, t.z, BELL_RADIUS) && !onRefuge(t.x, t.z, BELL_RADIUS) && !onBleachGreen(t.x, t.z, BELL_RADIUS), 'off the roads, clear of the rest');
    assert.ok(!HAMLET_PLACES.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 150), 'clear of the hamlets');
    assert.ok(onBellStair(t.x + BELL_RADIUS - 1, t.z) && !onBellStair(t.x + BELL_RADIUS + 1, t.z), 'its ground has an edge');
    const cell = countryCell(Math.floor(t.x / COUNTRY_CELL), Math.floor(t.z / COUNTRY_CELL));
    for (const p of [...cell.plants, ...cell.rocks]) assert.ok(Math.hypot(p.x - t.x, p.z - t.z) >= BELL_RADIUS, 'no growth on the stair');
  }
});
