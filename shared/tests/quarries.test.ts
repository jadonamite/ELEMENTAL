import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { QUARRY_PLAN } from '../src/world/atlas/quarry-plan.js';
import { QUARRY_RADIUS, quarriesIn, onQuarry } from '../src/world/atlas/quarries.js';
import { planQuarries } from '../src/world/atlas/quarry-sites.js';
import { onCliffHouses } from '../src/world/atlas/cliff-houses.js';
import { onRuin } from '../src/world/atlas/ruins.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written quarry plan matches the quarries worked out from the canyons (re-run scripts/quarries.ts if not)', () => {
  assert.deepEqual(QUARRY_PLAN.map(t => ({ ...t })), planQuarries());
});

test("TERRA's quarries are cut into real canyon walls in its open country, apart from each other and the cliff houses, on the map by name", () => {
  assert.ok(QUARRY_PLAN.length >= 15, `${QUARRY_PLAN.length} quarries`);
  const farms = [...hamlets(), ...steadings()];
  for (const t of QUARRY_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'TERRA', `${t.name} is in TERRA`);
    assert.equal(g.water, null, `${t.name} is dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(Math.abs(t.y - g.y) < 0.01, `${t.name}'s floor is on the ground`);
    const back = worldGround(t.x - Math.sin(t.yaw) * 26, t.z - Math.cos(t.yaw) * 26).y;
    assert.ok(back - t.y >= 18, `${t.name} has a wall to cut`);
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 380), `${t.name} is clear of the farms`);
    assert.ok(!onRuin(t.x, t.z, 100) && !onCliffHouses(t.x, t.z, 700), `${t.name} is clear of the ruins and the cliff houses`);
    assert.ok(!QUARRY_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 1200), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === t.name.split(' ')[0]), `${t.name} shares its name with no other place`);
    assert.equal(worldPlace(t.id)?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    assert.ok(onQuarry(t.x + QUARRY_RADIUS - 1, t.z) && !onQuarry(t.x + QUARRY_RADIUS + 1, t.z), 'its ground has an edge');
    assert.ok(quarriesIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
