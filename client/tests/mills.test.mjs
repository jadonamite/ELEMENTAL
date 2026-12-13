import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildMill, buildFarMills, towerFloor, TOWER } from '../src/world/mill-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { MILL_PLAN } from '../../shared/src/world/atlas/mill-plan.ts';

test('every mill builds whole: a solid tower with its sails, the miller, sheep in the fold, nothing far from its ground', () => {
  for (const t of MILL_PLAN) {
    const b = new WorldBuilder({ low: false });
    buildMill(b, t);
    const F = towerFloor(t);
    assert.ok(b.colliders.some((c) => Math.hypot(c.x - t.x, c.z - t.z) < 0.5 && c.y + c.hy >= F + TOWER.h - 0.1), `${t.name}: its tower is solid to the top`);
    assert.equal(b.posts.filter((p) => p.kind === 'keeper').length, 1, `${t.name}: the miller`);
    assert.ok(b.posts.filter((p) => p.kind === 'porter').length >= 2 && b.posts.some((p) => p.kind === 'household'), `${t.name}: carters and the household`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < 22), `${t.name}: everything stands on its ground`);
  }
});

test('the open country raises a mill in the cell its middle is in, and the far view draws every one', () => {
  const t = MILL_PLAN[0];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.deepEqual(cell.mills.map((x) => x.id), [t.id]);
  const b = new WorldBuilder({ low: false, plan: true });
  buildFarMills(b, MILL_PLAN);
  assert.equal(b.colliders.length, 0, 'the far view is for looking at');
  assert.equal(b.pieces.length, MILL_PLAN.length * 2, 'a tower and a cap for each');
});

test("a mill's sails turn in the gale when the walker is near it, and are hidden when far", async () => {
  const { Scene, MeshBasicMaterial } = await import('three');
  const { createMillSails } = await import('../src/world/mill-sails.ts');
  const { millHub } = await import('../src/world/mill-build.ts');
  const scene = new Scene();
  const sails = createMillSails(scene, () => new MeshBasicMaterial(), true);
  const t = MILL_PLAN[0];
  sails.update(t.x + 30, t.z, 100);
  assert.ok(sails.shown() >= 1, 'shown near the walker');
  const root = sails.group.children.find((o) => o.name === `mill-sails:${t.id}`);
  assert.ok(root && root.visible);
  const hub = millHub(t);
  assert.ok(Math.abs(root.position.y - hub.y) < 1e-6 && Math.hypot(root.position.x - t.x, root.position.z - t.z) - hub.z < 1e-6, 'on the hub before the cap');
  const before = root.children[0].rotation.z;
  sails.update(t.x + 30, t.z, 101);
  assert.notEqual(root.children[0].rotation.z, before, 'they turn');
  sails.update(t.x + 5000, t.z + 5000, 102);
  assert.ok(!root.visible, 'hidden far off');
  sails.dispose();
});
