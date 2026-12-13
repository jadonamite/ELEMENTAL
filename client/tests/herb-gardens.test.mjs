import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildFarHerbGardens, buildHerbGarden, HOUSE } from '../src/world/herb-garden-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { HERB_GARDEN_PLAN } from '../../shared/src/world/atlas/herb-garden-plan.ts';

test('every herb garden builds whole: the healer at the house on its piles, a stair to walk down, gardeners, herbs growing', () => {
  for (const t of HERB_GARDEN_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildHerbGarden(b, t);
    const hx = t.x + Math.sin(t.yaw) * HOUSE.z, hz = t.z + Math.cos(t.yaw) * HOUSE.z;
    assert.ok(b.colliders.some((c) => Math.hypot(c.x - hx, c.z - hz) < 1 && c.hy * 2 > 4), `${t.name}: its house is solid`);
    assert.ok(b.colliders.some((c) => c.q), `${t.name}: its stair can be walked`);
    assert.equal(b.posts.filter((p) => p.kind === 'keeper').length, 1, `${t.name}: the healer at the door`);
    assert.ok(b.posts.filter((p) => p.kind === 'household').length >= 3, `${t.name}: gardeners and a bather`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < 22), `${t.name}: everything stands in its garden`);
  }
});

test('the open country raises a herb garden in the cell its middle is in, and the far view draws every one', () => {
  const t = HERB_GARDEN_PLAN[0];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.deepEqual(cell.herbGardens.map((x) => x.id), [t.id]);
  const b = new WorldBuilder({ low: false, plan: true });
  buildFarHerbGardens(b, HERB_GARDEN_PLAN);
  assert.equal(b.colliders.length, 0, 'the far view is for looking at');
  assert.equal(b.pieces.length, HERB_GARDEN_PLAN.length, 'a house for each');
});
