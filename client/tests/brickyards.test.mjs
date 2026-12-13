import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildBrickyard } from '../src/world/brickyard-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { BRICK_RADIUS, brickyardsIn } from '../../shared/src/world/atlas/brickyards.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = brickyardsIn(-40000, -40000, 40000, 40000);

test('every brickyard builds: its kiln, firewood, trough, table and hacks solid within the yard, its kiln fired and smoking, its people on their feet', () => {
  assert.ok(all.length >= 40, `${all.length} yards`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildBrickyard(b, t);
    assert.ok(b.colliders.length >= 9, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < BRICK_RADIUS), 'all within the yard');
    assert.ok(b.emitters.length >= 1 && b.fires.length >= 1 && b.chimneys.length >= 1, 'its kiln is fired and smoking');
    assert.equal(b.posts.length, 3, 'the moulder, the digger and a carrier');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the brickyards whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.brickyards.some((o) => o.x === t.x && o.z === t.z));
});
