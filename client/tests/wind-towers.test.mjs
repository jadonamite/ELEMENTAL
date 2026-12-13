import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildFarWindTowers, buildWindTower, DRUM } from '../src/world/wind-tower-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { WIND_TOWER_PLAN } from '../../shared/src/world/atlas/wind-tower-plan.ts';

const SHEEP = [0.33, 0.6, 0.65];
const near = (a, b) => Math.abs(a - b) < 1e-6;

test("every gale tower builds whole: a drum you can't walk through, a floor to stand on, its keeper and the keeper's sheep", () => {
  let sheep = 0;
  for (const t of WIND_TOWER_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildWindTower(b, t);
    const drum = b.colliders.find((c) => Math.hypot(c.x - t.x, c.z - t.z) < 0.5 && c.hy * 2 >= DRUM.h - 0.01);
    assert.ok(drum, `${t.name}: its drum is solid`);
    const floor = b.colliders.find((c) => Math.hypot(c.x - t.x, c.z - t.z) < 0.5 && Math.abs(c.y + c.hy - (t.y + 0.4)) < 0.05);
    assert.ok(floor, `${t.name}: its plinth is solid to its floor`);
    assert.ok(b.posts.some((p) => p.kind === 'keeper' && Math.hypot(p.x - t.x, p.z - t.z) < 10), `${t.name}: its keeper is at the door`);
    sheep += b.colliders.filter((c) => near(c.hx, SHEEP[0]) && near(c.hy, SHEEP[1]) && near(c.hz, SHEEP[2])).length;
    const solidNear = b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < 40);
    assert.ok(solidNear, `${t.name}: everything stands by the tower`);
  }
  assert.ok(sheep >= WIND_TOWER_PLAN.length * 2, `${sheep} sheep on the fells`);
});

test('the open country raises a tower in the cell its middle is in, and the far view draws every tower', () => {
  const t = WIND_TOWER_PLAN[0];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.deepEqual(cell.towers.map((x) => x.id), [t.id]);
  const b = new WorldBuilder({ low: false, plan: true });
  buildFarWindTowers(b, WIND_TOWER_PLAN);
  assert.equal(b.colliders.length, 0, 'the far view is for looking at');
  const tall = b.pieces.filter((p) => p.max.y - p.min.y >= DRUM.h - 0.01);
  assert.equal(tall.length, WIND_TOWER_PLAN.length, 'one drum for each tower');
});
