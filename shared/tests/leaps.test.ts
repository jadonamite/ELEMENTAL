import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { LEAP_PLAN } from '../src/world/atlas/leap-plan.js';
import { LEAP_RADIUS, leapsIn, onLeap } from '../src/world/atlas/leaps.js';
import { leapDrop, leapShelf, planLeaps } from '../src/world/atlas/leap-sites.js';
import { onWindTower } from '../src/world/atlas/wind-towers.js';
import { onMill } from '../src/world/atlas/mills.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written leap plan matches the leaps worked out from the heights (re-run scripts/leaps.ts if not)', () => {
  assert.deepEqual(LEAP_PLAN.map(t => ({ ...t })), planLeaps());
});

test("AURA's glider leaps stand on level shelves at the brinks of its heights, the ground falling away ahead, apart, clear of the farms, on the map by name", () => {
  assert.ok(LEAP_PLAN.length >= 12, `${LEAP_PLAN.length} leaps`);
  const farms = [...hamlets(), ...steadings()];
  for (const t of LEAP_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AURA', `${t.name} is in AURA`);
    assert.equal(g.water, null, `${t.name} is dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(Math.abs(t.y - g.y) < 0.01, `${t.name} is on the ground`);
    assert.ok(leapShelf(t.x, t.z, t.yaw), `${t.name} has a shelf behind its brink`);
    assert.ok(leapDrop(t.x, t.z, t.yaw, t.y) >= 12, `${t.name} looks out over a drop`);
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 280), `${t.name} is clear of the farms`);
    assert.ok(!onWindTower(t.x, t.z, 280) && !onMill(t.x, t.z, 280), `${t.name} is clear of the gale towers and the mills`);
    assert.ok(!LEAP_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 950), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === t.name.split(' ')[0]), `${t.name} shares its name with no other place`);
    assert.equal(worldPlace(t.id)?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    const back = (d: number) => onLeap(t.x - Math.sin(t.yaw) * d, t.z - Math.cos(t.yaw) * d);
    assert.ok(back(LEAP_RADIUS - 1) && !back(LEAP_RADIUS + 1), 'its ground has an edge');
    assert.ok(leapsIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
