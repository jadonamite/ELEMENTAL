import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildCliffHouses, buildFarCliffHouses } from '../src/world/cliff-house-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';
import { CLIFF_HOUSE_PLAN } from '../../shared/src/world/atlas/cliff-house-plan.ts';

const GOAT = [0.25, 0.65, 0.6];
const near = (a, b) => Math.abs(a - b) < 1e-6;

test('every cliff house builds whole: both rows of houses solid and standing on ground or roofs, goats in the fold, its people at home', () => {
  let goats = 0;
  for (const t of CLIFF_HOUSE_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildCliffHouses(b, t);
    // The houses' bodies: each row's houses, set along the cliff.
    const bodies = b.colliders.filter((c) => c.hx * 2 > 4.5 && c.hy * 2 > 3.5 && c.hz * 2 > 5.5);
    assert.ok(bodies.length >= t.fronts * 2 - 1, `${t.name}: ${bodies.length} house bodies for ${t.fronts} fronts`);
    // Each body reaches down to the ground before it or onto a body below it, so none floats.
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    for (const c of bodies) {
      const foot = c.y - c.hy, ground = worldGround(c.x + fx * (c.hz + 0.3), c.z + fz * (c.hz + 0.3)).y;
      const held = foot <= ground + 0.05 || bodies.some((o) => o !== c && o.y + o.hy >= foot - 0.05 && Math.hypot(o.x - c.x, o.z - c.z) < 9);
      assert.ok(held, `${t.name}: a house at ${Math.round(c.x)}, ${Math.round(c.z)} stands on something`);
    }
    goats += b.colliders.filter((c) => near(c.hx, GOAT[0]) && near(c.hy, GOAT[1]) && near(c.hz, GOAT[2])).length;
    assert.ok(b.posts.some((p) => p.kind === 'sentry'), `${t.name}: a sentry on the roofs`);
    assert.ok(b.posts.filter((p) => p.kind === 'household').length >= 2, `${t.name}: people at home`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < 40), `${t.name}: everything stands by the cliff`);
  }
  assert.ok(goats >= CLIFF_HOUSE_PLAN.length * 3, `${goats} goats in the folds`);
});

test('the open country raises cliff houses in the cell their middle is in, and the far view draws every one', () => {
  const t = CLIFF_HOUSE_PLAN[0];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.deepEqual(cell.cliffHouses.map((x) => x.id), [t.id]);
  const b = new WorldBuilder({ low: false, plan: true });
  buildFarCliffHouses(b, CLIFF_HOUSE_PLAN);
  assert.equal(b.colliders.length, 0, 'the far view is for looking at');
  assert.equal(b.pieces.length, CLIFF_HOUSE_PLAN.reduce((n, t) => n + t.fronts * 2 - 1, 0), 'a block for each house');
});
