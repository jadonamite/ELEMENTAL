import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildQuarry, buildFarQuarries, ledgeTops, LEDGES } from '../src/world/quarry-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { QUARRY_PLAN } from '../../shared/src/world/atlas/quarry-plan.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

test('every quarry builds whole: three solid ledges stepping back into the wall, cutters at work, a master, nothing far from its yard', () => {
  for (const t of QUARRY_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildQuarry(b, t);
    const tops = ledgeTops(t);
    LEDGES.forEach((l, k) => {
      const mx = t.x + Math.sin(t.yaw) * (l.z - 3.5), mz = t.z + Math.cos(t.yaw) * (l.z - 3.5);
      assert.ok(b.colliders.some((c) => Math.hypot(c.x - mx, c.z - mz) < 0.5 && Math.abs(c.y + c.hy - tops[k]) < 0.01), `${t.name}: a solid ledge`);
      // Its face stands bare over the ground before it, and over the ledge below.
      const fx = t.x + Math.sin(t.yaw) * (l.z + 0.6), fz = t.z + Math.cos(t.yaw) * (l.z + 0.6);
      assert.ok(tops[k] - worldGround(fx, fz).y >= 2.3 && (!k || tops[k] - tops[k - 1] >= 2.3), `${t.name}: ledge ${k} shows its face`);
    });
    assert.ok(b.posts.filter((p) => p.kind === 'crew').length >= 3, `${t.name}: cutters at work`);
    assert.equal(b.posts.filter((p) => p.kind === 'keeper').length, 1, `${t.name}: a quarry master`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < 22), `${t.name}: everything stands on its ground`);
  }
});

test('the open country raises a quarry in the cell its middle is in, and the far view draws every one', () => {
  const t = QUARRY_PLAN[0];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.deepEqual(cell.quarries.map((x) => x.id), [t.id]);
  const b = new WorldBuilder({ low: false, plan: true });
  buildFarQuarries(b, QUARRY_PLAN);
  assert.equal(b.colliders.length, 0, 'the far view is for looking at');
  assert.equal(b.pieces.length, QUARRY_PLAN.length * LEDGES.length, 'three ledges for each');
});
