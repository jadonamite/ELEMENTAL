import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildBloomery, buildFarBloomeries, FURNACE } from '../src/world/bloomery-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { BLOOMERY_PLAN } from '../../shared/src/world/atlas/bloomery-plan.ts';

test('every bloomery builds whole: a solid furnace with its glow, a smith at the anvil, its burners, nothing far from its yard', () => {
  for (const t of BLOOMERY_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildBloomery(b, t);
    const fx = t.x + Math.sin(t.yaw) * FURNACE.z, fz = t.z + Math.cos(t.yaw) * FURNACE.z;
    const furnace = b.colliders.find((c) => Math.hypot(c.x - fx, c.z - fz) < 0.5 && c.y + c.hy >= t.y + FURNACE.h);
    assert.ok(furnace, `${t.name}: its furnace is solid`);
    assert.ok(b.emitters.some((e) => Math.hypot(e.position.x - fx, e.position.z - fz) < 3), `${t.name}: its furnace glows`);
    assert.equal(b.posts.filter((p) => p.kind === 'smith').length, 1, `${t.name}: a smith at the anvil`);
    assert.ok(b.posts.filter((p) => p.kind === 'porter').length >= 2, `${t.name}: burners at work`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < 18), `${t.name}: everything stands in its yard`);
  }
});

test('the open country raises a bloomery in the cell its middle is in, and the far view draws every one', () => {
  const t = BLOOMERY_PLAN[0];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.deepEqual(cell.bloomeries.map((x) => x.id), [t.id]);
  const b = new WorldBuilder({ low: false, plan: true });
  buildFarBloomeries(b, BLOOMERY_PLAN);
  assert.equal(b.colliders.length, 0, 'the far view is for looking at');
  assert.equal(b.pieces.length, BLOOMERY_PLAN.length * 2, 'a furnace and a clamp for each');
});
