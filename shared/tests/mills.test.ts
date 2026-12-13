import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, steadings } from '../src/world/atlas/country.js';
import { worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { MILL_PLAN } from '../src/world/atlas/mill-plan.js';
import { MILL_RADIUS, millsIn, onMill } from '../src/world/atlas/mills.js';
import { planMills } from '../src/world/atlas/mill-sites.js';
import { onWindTower } from '../src/world/atlas/wind-towers.js';
import { onRuin } from '../src/world/atlas/ruins.js';
import { WORLD_PLACES, worldPlace } from '../src/world/atlas/places.js';
import { whereabouts } from '../src/world/atlas/where.js';
import { speaksBanished } from '../src/story/banished.js';

test('the written mill plan matches the mills worked out from the leas (re-run scripts/mills.ts if not)', () => {
  assert.deepEqual(MILL_PLAN.map(t => ({ ...t })), planMills());
});

test("AURA's mills stand on level rises of its open leas below the heights, apart, clear of the farms and gale towers, on the map by name", () => {
  assert.ok(MILL_PLAN.length >= 15, `${MILL_PLAN.length} mills`);
  const farms = [...hamlets(), ...steadings()];
  for (const t of MILL_PLAN) {
    const g = worldGround(t.x, t.z);
    assert.equal(g.nation, 'AURA', `${t.name} is in AURA`);
    assert.equal(g.water, null, `${t.name} is dry`);
    assert.ok(!zoneOwned(t.x, t.z), `${t.name} is in the open world`);
    assert.ok(Math.abs(t.y - g.y) < 0.01 && t.y <= 700, `${t.name} is on the ground, below the heights`);
    let around = 0;
    for (let k = 0; k < 8; k++) around += worldGround(t.x + Math.sin(k * Math.PI / 4) * 70, t.z + Math.cos(k * Math.PI / 4) * 70).y / 8;
    assert.ok(t.y - around >= 1, `${t.name} is on a rise`);
    assert.ok(!farms.some(h => Math.hypot(h.x - t.x, h.z - t.z) < 340), `${t.name} is clear of the farms`);
    assert.ok(!onRuin(t.x, t.z, 100) && !onWindTower(t.x, t.z, 480), `${t.name} is clear of the ruins and the gale towers`);
    assert.ok(!MILL_PLAN.some(o => o !== t && Math.hypot(o.x - t.x, o.z - t.z) < 1150), `${t.name} stands apart`);
    assert.ok(!speaksBanished(t.name), `${t.name} speaks no banished name`);
    assert.ok(!WORLD_PLACES.some(p => p.id !== t.id && p.name.split(' ')[0] === t.name.split(' ')[0]), `${t.name} shares its name with no other place`);
    assert.equal(worldPlace(t.id)?.name, t.name, `${t.name} is on the map`);
    assert.equal(whereabouts(t.x, t.z).name, t.name, `walking up to ${t.name} names it`);
    assert.ok(onMill(t.x + MILL_RADIUS - 1, t.z) && !onMill(t.x + MILL_RADIUS + 1, t.z), 'its ground has an edge');
    assert.ok(millsIn(t.x - 1, t.z - 1, t.x + 1, t.z + 1).includes(t), 'found by its square');
  }
});
