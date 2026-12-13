import { test } from 'node:test';
import assert from 'node:assert/strict';
import { whereabouts } from '../src/world/atlas/where.js';
import { WORLD_PLACES } from '../src/world/atlas/places.js';
import { HAMLET_PLACES } from '../src/world/atlas/hamlet-places.js';
import { STEADING_PLACES } from '../src/world/atlas/steading-places.js';
import { LANDING_PLAN } from '../src/world/atlas/landing-plan.js';
import { gradedRoads } from '../src/world/atlas/ground.js';
import { CHROMARA_CITY, WILD_ISLES } from '../src/world/atlas/world.js';

test('a walker is told the most particular place they stand in: a hamlet, a landing, a town, the city ward', () => {
  for (const h of HAMLET_PLACES) assert.equal(whereabouts(h.x, h.z).name, h.name);
  for (const f of STEADING_PLACES) {
    assert.equal(whereabouts(f.x, f.z).name, f.name);
    assert.equal(whereabouts(f.x, f.z).region, f.land);
  }
  for (const l of LANDING_PLAN.slice(0, 3)) assert.match(whereabouts(l.x, l.z).name, / Landing$/);
  for (const name of ['Sindr', 'Varda', 'Halda', 'Naust']) {
    const t = WORLD_PLACES.find(p => p.kind === 'town' && p.name === name)!;
    assert.equal(whereabouts(t.x, t.z).name, name);
  }
  assert.equal(whereabouts(3000, 0).name, 'The Guild Ring');
  assert.equal(whereabouts(10000, 1000).name, 'The Outer Wards');
  assert.equal(whereabouts(0, (CHROMARA_CITY.radius + CHROMARA_CITY.moat) / 2 + 300).name, 'The Moat');
  assert.equal(whereabouts(3000, 0).region, 'Chromara');
});

test('between the places a walker is on a named road, in a nation\'s country, on the wild isles or at sea', () => {
  const g = gradedRoads().find(r => r.road.name === 'The Gale Way')!;
  const mid = g.samples.find(s => !s.bridge && whereabouts(s.x, s.z).id.startsWith('road:'));
  assert.ok(mid, 'some of the Gale Way is named as the road');
  assert.equal(whereabouts(mid!.x, mid!.z).name, 'The Gale Way');
  let country = 0, sea = 0;
  for (let x = -30000; x <= 30000; x += 1500) for (let z = -30000; z <= 30000; z += 1500) {
    const w = whereabouts(x, z);
    assert.ok(w.name.length > 0 && w.region.length > 0);
    if (w.id.startsWith('country:')) country++;
    if (w.id === 'sea') sea++;
  }
  assert.ok(country > 20 && sea > 20, `${country} country, ${sea} sea`);
  const isle = WILD_ISLES[0]!;
  assert.equal(whereabouts(isle.x, isle.z).region, 'The wild isles');
});
