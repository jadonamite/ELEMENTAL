import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { BLOOMERY_PLAN } from '../src/world/atlas/bloomery-plan.js';
import { BLOOMERY_RADIUS, bloomeriesIn, onBloomery } from '../src/world/atlas/bloomeries.js';
import { planBloomeries } from '../src/world/atlas/bloomery-sites.js';
import { onRuin } from '../src/world/atlas/ruins.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written bloomery plan matches the bloomeries worked out from the land (re-run scripts/bloomeries.ts if not)', () => {
  assert.deepEqual(BLOOMERY_PLAN.map(t => ({ ...t })), planBloomeries());
});

test("IGNIS's bloomeries stand on level ground in its open country, apart, clear of farms and ruins, on the map by a name of their own", () => {
  assert.ok(BLOOMERY_PLAN.length >= 10, `${BLOOMERY_PLAN.length} bloomeries`);
  const farms = [...hamlets(), ...steadings()];
  for (const t of BLOOMERY_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'IGNIS', `${t.name} stands in IGNIS`);
    assert.equal(g.water, null, `${t.name} stands dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(Math.abs(t.y - g.y) < 0.01, `${t.name} stands on the ground`);
    for (let k = 0; k < 8; k++) {
      const a = (k / 8) * Math.PI * 2;
      assert.ok(Math.abs(worldGround(t.x + Math.sin(a) * 12, t.z + Math.cos(a) * 12).y - t.y) <= 2.5, `${t.name}'s ground is level`);
    }
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 400), `${t.name} is clear of the farms`);
    assert.ok(!onRuin(t.x, t.z, 100), `${t.name} is clear of the ruins`);
    assert.ok(!BLOOMERY_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 1100), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    const word = t.name.split(' ')[0];
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === word), `${t.name} shares its name with no other place`);
    assert.equal(worldPlace(t.id)?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    assert.ok(onBloomery(t.x + BLOOMERY_RADIUS - 1, t.z) && !onBloomery(t.x + BLOOMERY_RADIUS + 1, t.z), 'its ground has an edge');
    assert.ok(bloomeriesIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
