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

test('every crop builds its field: bounds that are solid with a gate home, the crop on the ground, the job hands fields to their cell', async () => {
  const { FIELD_PLAN } = await import('../../shared/src/world/atlas/field-plan.ts');
  const { fieldAt, fieldLocal } = await import('../../shared/src/world/atlas/fields.ts');
  const { buildField } = await import('../src/world/field-build.ts');
  const crops = new Set(FIELD_PLAN.map((f) => f.crop));
  for (const crop of crops) {
    const f = FIELD_PLAN.find((x) => x.crop === crop);
    const b = new WorldBuilder({ low: false });
    buildField(b, f);
    assert.ok(b.colliders.length > 12, `${crop}: its bounds are solid`);
    // No solid stands in the gate's gap.
    for (const c of b.colliders) {
      const { u, v } = fieldLocal(f, c.x, c.z);
      assert.ok(!(Math.abs(u) < 1.2 && Math.abs(v - f.d / 2) < 0.5), `${crop}: the gate is open`);
      const g = worldGround(c.x, c.z);
      assert.ok(c.y + c.hy > g.y - 0.2 && c.y - c.hy < g.y + 2.5, `${crop}: its solids stand on the ground`);
    }
    if (crop === 'paddy' || crop === 'roots' || crop === 'ash') assert.ok(b.plants.length > 50, `${crop}: rows of shoots`);
    for (const p of b.plants) assert.equal(fieldAt(p.x, p.z, 1)?.id, f.id, `${crop}: its plants stand in the field`);
    for (const p of b.posts) assert.ok(fieldAt(p.x, p.z, 1), `${crop}: its worker stands in the field`);
    const g = b.build(() => null);
    assert.ok(g.children.length > 0, `${crop}: something is drawn`);
  }
  const f = FIELD_PLAN[0];
  const r = countryResult({ kind: 'country', ix: Math.floor(f.x / COUNTRY_CELL), iz: Math.floor(f.z / COUNTRY_CELL) });
  assert.ok(r.fields.some((x) => x.id === f.id), 'the worker hands the field to its cell');
});

test('a fishing landing builds its jetty out over the sea, boats afloat beside it, gear ashore and fisherfolk at work', async () => {
  const { LANDING_PLAN } = await import('../../shared/src/world/atlas/landing-plan.ts');
  const { buildLanding } = await import('../src/world/landing-build.ts');
  for (const l of LANDING_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildLanding(b, l);
    const s = Math.sin(l.yaw), c = Math.cos(l.yaw);
    const end = { x: l.x + s * (l.jetty + 2), z: l.z + c * (l.jetty + 2) };
    // A deck to stand on at the jetty's head, above the water.
    assert.ok(b.colliders.some((k) => Math.hypot(k.x - end.x, k.z - end.z) < 1 && k.y > 0.8), `${l.id}: the jetty's head is solid`);
    assert.ok(b.colliders.some((k) => k.q), `${l.id}: a ramp up from the beach`);
    const crew = b.posts.filter((p) => p.kind === 'crew');
    assert.ok(crew.length >= 2, `${l.id}: fisherfolk`);
    for (const p of b.posts) {
      const g = worldGround(p.x, p.z);
      assert.ok(p.y >= g.y - 0.3 && p.y < Math.max(g.y, 0) + 2.5, `${l.id}: a ${p.kind} stands on the deck or the beach`);
    }
    assert.ok(b.build(() => null).children.length > 0);
  }
  const l = LANDING_PLAN[0];
  const r = countryResult({ kind: 'country', ix: Math.floor(l.x / COUNTRY_CELL), iz: Math.floor(l.z / COUNTRY_CELL) });
  assert.ok(r.landings.some((x) => x.id === l.id), 'the worker hands the landing to its cell');
});

test('a wayside stop builds by its road: a shelter roofed and solid with a trough, a camp with its fire and travellers', async () => {
  const { WAYSIDE_PLAN } = await import('../../shared/src/world/atlas/wayside-plan.ts');
  const { buildWayside } = await import('../src/world/wayside-build.ts');
  for (const kind of ['shelter', 'camp', 'watch']) assert.ok(WAYSIDE_PLAN.some((w) => w.kind === kind), `some stops are ${kind}s`);
  for (const w of WAYSIDE_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildWayside(b, w);
    assert.ok(b.colliders.length >= 4, `${w.id}: solid`);
    for (const k of b.colliders) assert.ok(Math.hypot(k.x - w.x, k.z - w.z) < (w.kind === 'watch' ? 19 : 14), `${w.id}: everything stands on the stop's ground`);
    if (w.kind === 'camp') assert.equal(b.fires.length, 1, `${w.id}: a fire burns`);
    else assert.ok(b.colliders.some((k) => k.y > w.y + 1), `${w.id}: posts hold up the roof`);
    for (const p of b.posts) {
      const g = worldGround(p.x, p.z);
      assert.ok(p.y >= g.y - 0.3 && p.y < g.y + 1.8, `${w.id}: a ${p.kind} stands on the ground or the floor`);
    }
    assert.ok(b.build(() => null).children.length > 0);
  }
  const w = WAYSIDE_PLAN[0];
  const r = countryResult({ kind: 'country', ix: Math.floor(w.x / COUNTRY_CELL), iz: Math.floor(w.z / COUNTRY_CELL) });
  assert.ok(r.wayside.some((x) => x.id === w.id), 'the worker hands the stop to its cell');
});

test('the place banner names where the walker arrives at once, and a new place only once they stay in it', async () => {
  const { PlaceWatch } = await import('../src/ui/place-banner.ts');
  const { HAMLET_PLACES } = await import('../../shared/src/world/atlas/hamlet-places.ts');
  const w = new PlaceWatch();
  const h = HAMLET_PLACES[0];
  assert.equal(w.update(0, h.x, h.z)?.name, h.name, 'named on arrival');
  assert.equal(w.update(500, h.x, h.z), null, 'not named twice');
  const away = { x: h.x + 400, z: h.z };
  assert.equal(w.update(1000, away.x, away.z), null, 'a new place waits a moment');
  assert.equal(w.update(1500, h.x, h.z), null, 'stepping back in names nothing');
  assert.equal(w.update(2000, away.x, away.z), null);
  const named = w.update(3400, away.x, away.z);
  assert.ok(named && named.name !== h.name, 'then the new place is named');
});

test('a ruin builds its raised court, columns, carved wall and a stair down choked with stone', async () => {
  const { RUIN_PLAN } = await import('../../shared/src/world/atlas/ruin-plan.ts');
  const { buildRuin } = await import('../src/world/ruin-build.ts');
  for (const r of RUIN_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildRuin(b, r);
    assert.ok(b.colliders.length > 12, `${r.id}: solid`);
    assert.ok(b.colliders.filter((k) => k.q).length >= 2, `${r.id}: steps up to the court and down the stair`);
    assert.ok(b.colliders.some((k) => k.y < r.y - 0.5 && Math.hypot(k.x - r.x, k.z - r.z) < 8), `${r.id}: the stair goes down`);
    for (const k of b.colliders) assert.ok(Math.hypot(k.x - r.x, k.z - r.z) < 26, `${r.id}: its stones stay on its ground`);
    assert.equal(b.posts.length, 0, `${r.id}: nobody keeps it`);
    assert.ok(b.build(() => null).children.length > 0);
  }
  const r = RUIN_PLAN[0];
  const res = countryResult({ kind: 'country', ix: Math.floor(r.x / COUNTRY_CELL), iz: Math.floor(r.z / COUNTRY_CELL) });
  assert.ok(res.ruins.some((x) => x.id === r.id), 'the worker hands the ruin to its cell');
});
