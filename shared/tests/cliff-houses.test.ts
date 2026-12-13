import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { CLIFF_HOUSE_PLAN } from '../src/world/atlas/cliff-house-plan.js';
import { CLIFF_HOUSE_RADIUS, cliffHousesIn, onCliffHouses } from '../src/world/atlas/cliff-houses.js';
import { planCliffHouses } from '../src/world/atlas/cliff-house-sites.js';
import { onRuin } from '../src/world/atlas/ruins.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written cliff house plan matches the cliff houses worked out from the canyons (re-run scripts/cliff-houses.ts if not)', () => {
  assert.deepEqual(CLIFF_HOUSE_PLAN.map(t => ({ ...t })), planCliffHouses());
});

test("TERRA's cliff houses stand at the foot of real canyon walls in its open country, apart, clear of farms and ruins, on the map by name", () => {
  assert.ok(CLIFF_HOUSE_PLAN.length >= 15, `${CLIFF_HOUSE_PLAN.length} cliff houses`);
  // Some stand in the far west, where the farms leave the land empty.
  assert.ok(CLIFF_HOUSE_PLAN.filter(t => t.x < -22000).length >= 5, 'cliff houses in the far west');
  const farms = [...hamlets(), ...steadings()];
  for (const t of CLIFF_HOUSE_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'TERRA', `${t.name} stands in TERRA`);
    assert.equal(g.water, null, `${t.name} stands dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(Math.abs(t.y - g.y) < 0.01, `${t.name}'s yard is on the ground`);
    // A wall climbs behind it.
    const back = worldGround(t.x - Math.sin(t.yaw) * 26, t.z - Math.cos(t.yaw) * 26).y;
    assert.ok(back - t.y >= 18, `${t.name} has a cliff behind it`);
    assert.ok(t.fronts >= 3 && t.fronts <= 5, `${t.name} is three to five houses wide`);
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 400), `${t.name} is clear of the farms`);
    assert.ok(!onRuin(t.x, t.z, 100), `${t.name} is clear of the ruins`);
    assert.ok(!CLIFF_HOUSE_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 1400), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === t.name.split(' ')[0]), `${t.name} shares its name with no other place`);
    assert.equal(worldPlace(t.id)?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    assert.ok(onCliffHouses(t.x + CLIFF_HOUSE_RADIUS - 1, t.z) && !onCliffHouses(t.x + CLIFF_HOUSE_RADIUS + 1, t.z), 'its ground has an edge');
    assert.ok(cliffHousesIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
