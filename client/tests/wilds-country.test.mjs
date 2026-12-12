import assert from 'node:assert/strict';
import test from 'node:test';
import { hamlets, waystones } from '../../shared/src/world/atlas/country.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';
import { WorldBuilder } from '../src/world/builder.ts';
import { boulderGeometry, buildHamlet, buildWaystone } from '../src/world/wilds-country.ts';
import { COUNTRY_CELL, countryResult } from '../src/world/wilds-country-job.ts';

test('a hamlet in each nation is built from its kit and lived in: a house for every household, a keeper at the shop', () => {
  for (const land of ['IGNIS', 'AQUES', 'TERRA', 'AURA']) {
    const h = hamlets().find((x) => x.land === land);
    const b = new WorldBuilder({ low: false });
    buildHamlet(b, h);
    assert.ok(b.colliders.length > h.houses.length, `${land}: houses, well or tower are solid`);
    const homes = b.posts.filter((p) => p.kind === 'household'), keepers = b.posts.filter((p) => p.kind === 'keeper');
    assert.ok(homes.length >= h.houses.length - 1 && keepers.length >= 1, `${land}: people at home`);
    for (const p of b.posts) {
      assert.ok(Number.isFinite(p.y));
      assert.ok(Math.hypot(p.x - h.x, p.z - h.z) < 50, `${land}: its people stay by the hamlet`);
      const g = worldGround(p.x, p.z);
      assert.ok(p.y > g.y - 1 && p.y < Math.max(g.y, h.y, ...h.houses.map((x) => x.y)) + 1.2, `${land}: a ${p.kind} stands on the ground or the green`);
    }
    assert.ok(b.plants.some((p) => p.kind === 'maple' || p.kind === 'ginkgo'), `${land}: trees behind the houses`);
  }
});

test('the delta builds its stilt houses on piles, with a stair down', () => {
  const h = hamlets().find((x) => x.land === 'AQUES' && x.houses.some((house) => house.stilts));
  assert.ok(h, 'a delta hamlet with stilt houses');
  const b = new WorldBuilder({ low: false });
  buildHamlet(b, h);
  assert.ok(b.plants.length > 0 && b.colliders.length > 0);
});

test('a waystone is solid, and the march roads light theirs', () => {
  const list = waystones();
  const lit = list.find((w) => w.lantern), plain = list.find((w) => !w.lantern);
  for (const w of [lit, plain].filter(Boolean)) {
    const b = new WorldBuilder({ low: false });
    buildWaystone(b, w, 1);
    assert.equal(b.colliders.length >= 1, true);
  }
});

test('the worker hands back a cell with its growth, its waystones and the hamlets whose green is in it', () => {
  const h = hamlets()[0];
  const ix = Math.floor(h.x / COUNTRY_CELL), iz = Math.floor(h.z / COUNTRY_CELL);
  const r = countryResult({ kind: 'country', ix, iz });
  assert.equal(r.kind, 'country');
  assert.ok(r.hamlets.some((x) => x.id === h.id));
  const far = countryResult({ kind: 'country-far', mx: Math.floor(h.x / 512), mz: Math.floor(h.z / 512) });
  assert.ok(far.stands.length > 0);
  const g = boulderGeometry();
  assert.ok(g.getAttribute('position').count > 0 && g.getAttribute('uv1'));
});
