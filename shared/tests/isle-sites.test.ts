import assert from 'node:assert/strict';
import test from 'node:test';
import { openRoadAt, worldGround } from '../src/world/atlas/ground.js';
import { ISLE_PLACES } from '../src/world/atlas/isle-places.js';
import { isleSites } from '../src/world/atlas/isle-sites.js';
import { WILD_ISLES } from '../src/world/atlas/world.js';
import { WORLD_PLACES } from '../src/world/atlas/places.js';

test('every wild isle has a deserters\' camp, the larger a burnt watch and the largest a wreck', () => {
  const sites = isleSites();
  for (const isle of WILD_ISLES) {
    const own = sites.filter(s => s.isle === isle.id).map(s => s.kind);
    assert.ok(own.includes('camp'), `${isle.name} has no camp`);
    if (Math.max(isle.rx, isle.rz) >= 2000) assert.ok(own.includes('watch') && own.includes('wreck'), `${isle.name} has ${own.join(', ')}`);
  }
  for (const s of sites) {
    const g = worldGround(s.x, s.z);
    assert.equal(g.nation, 'WILD', `${s.id} is off its isle`);
    assert.ok(g.water === null || g.water < g.y, `${s.id} stands in water`);
    const road = openRoadAt(s.x, s.z);
    assert.ok(!road || road.distance > road.road.width / 2 + 20, `${s.id} stands on a road`);
    assert.ok(Math.abs(g.y - s.y) < 0.01, `${s.id} is not on its ground`);
  }
});

test('the baked isle places still match the sites, and the map names them', () => {
  assert.deepEqual(ISLE_PLACES.map(p => [p.id, p.kind, p.x, p.z]), isleSites().map(s => [s.id, s.kind, Math.round(s.x), Math.round(s.z)]));
  for (const p of ISLE_PLACES) assert.ok(WORLD_PLACES.some(w => w.id === p.id && w.name === p.name), `${p.id} is not on the map`);
});
