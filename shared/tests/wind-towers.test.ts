import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { WIND_TOWER_PLAN } from '../src/world/atlas/wind-tower-plan.js';
import { WIND_TOWER_RADIUS, onWindTower, windTowersIn } from '../src/world/atlas/wind-towers.js';
import { planWindTowers } from '../src/world/atlas/high-towers.js';
import { onRuin } from '../src/world/atlas/ruins.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written wind tower plan matches the towers worked out from the heights (re-run scripts/high-towers.ts if not)', () => {
  assert.deepEqual(WIND_TOWER_PLAN.map(t => ({ ...t })), planWindTowers());
});

test("AURA's wind towers stand on its open heights, spread far apart, clear of the farms and ruins, on the map by name", () => {
  assert.ok(WIND_TOWER_PLAN.length >= 15, `${WIND_TOWER_PLAN.length} towers`);
  // Some stand deep in the northern fells, where nothing else is.
  assert.ok(WIND_TOWER_PLAN.filter(t => t.z < -24000).length >= 5, 'towers in the far north');
  const farms = [...hamlets(), ...steadings()];
  for (const t of WIND_TOWER_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AURA', `${t.name} stands in AURA`);
    assert.equal(g.water, null, `${t.name} stands dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(t.y >= g.y - 0.01 && t.y - g.y < 6.5, `${t.name}'s floor is on its plinth`);
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 450), `${t.name} is clear of the farms`);
    assert.ok(!onRuin(t.x, t.z, 100), `${t.name} is clear of the ruins`);
    assert.ok(!WIND_TOWER_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 1700), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === t.name.split(' ')[0]), `${t.name} shares its name with no other place`);
    const place = worldPlace(t.id);
    assert.equal(place?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    assert.ok(onWindTower(t.x + WIND_TOWER_RADIUS - 1, t.z) && !onWindTower(t.x + WIND_TOWER_RADIUS + 1, t.z), 'its ground has an edge');
    assert.ok(windTowersIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
