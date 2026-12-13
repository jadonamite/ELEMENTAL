import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { HERB_GARDEN_PLAN } from '../src/world/atlas/herb-garden-plan.js';
import { HERB_GARDEN_RADIUS, herbGardensIn, onHerbGarden } from '../src/world/atlas/herb-gardens.js';
import { planHerbGardens } from '../src/world/atlas/herb-garden-sites.js';
import { onRuin } from '../src/world/atlas/ruins.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written herb garden plan matches the herb gardens worked out from the land (re-run scripts/herb-gardens.ts if not)', () => {
  assert.deepEqual(HERB_GARDEN_PLAN.map(t => ({ ...t })), planHerbGardens());
});

test("AQUES's herb gardens stand on level ground in its open country, apart, clear of farms and ruins, on the map by a name of their own", () => {
  assert.ok(HERB_GARDEN_PLAN.length >= 10, `${HERB_GARDEN_PLAN.length} herb gardens`);
  const farms = [...hamlets(), ...steadings()];
  for (const t of HERB_GARDEN_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AQUES', `${t.name} stands in AQUES`);
    assert.equal(g.water, null, `${t.name} stands dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(Math.abs(t.y - g.y) < 0.01, `${t.name} stands on the ground`);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * 12, t.z + Math.cos(a) * 12).y - t.y) <= 1.6, `${t.name}'s ground is level`);
    }
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 400), `${t.name} is clear of the farms`);
    assert.ok(!onRuin(t.x, t.z, 100), `${t.name} is clear of the ruins`);
    assert.ok(!HERB_GARDEN_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 1200), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    const word = t.name.split(' ')[0];
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === word), `${t.name} shares its name with no other place`);
    assert.equal(worldPlace(t.id)?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    assert.ok(onHerbGarden(t.x + HERB_GARDEN_RADIUS - 1, t.z) && !onHerbGarden(t.x + HERB_GARDEN_RADIUS + 1, t.z), 'its ground has an edge');
    assert.ok(herbGardensIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
