import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildBleachGreen } from '../src/world/bleach-green-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { BLEACH_RADIUS, bleachGreensIn } from '../../shared/src/world/atlas/bleach-greens.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = bleachGreensIn(-40000, -40000, 40000, 40000);

test('every bleaching green builds: its frames, vat and shed solid within the green, its bleachers on their feet', () => {
  assert.ok(all.length >= 30, `${all.length} greens`);
  for (const t of all) {
    const b = new WorldBuilder({ low: false });
    buildBleachGreen(b, t);
    assert.ok(b.colliders.length >= 5, `${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < BLEACH_RADIUS), 'all within the green');
    assert.equal(b.posts.length, 3, 'two bleachers and a carrier');
    for (const p of b.posts) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, 'on the ground');
  }
});

test('the open country brings the greens whose middle is in a cell', () => {
  const t = all[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.bleachGreens.some((o) => o.x === t.x && o.z === t.z));
});
