import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildCairn } from '../src/world/cairn-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { cairns } from '../../shared/src/world/atlas/cairns.ts';

test('a waymark stands to about chest height or more on its ground and is solid', () => {
  const lands = new Set();
  for (const c of cairns().filter((_, i) => i % 15 === 0)) {
    lands.add(c.land);
    const b = new WorldBuilder({ low: false });
    buildCairn(b, c);
    assert.equal(b.colliders.length, 1);
    const s = b.colliders[0];
    assert.ok(Math.hypot(s.x - c.x, s.z - c.z) < 0.01, 'solid where it stands');
    assert.ok(s.y - s.hy <= c.y && s.y + s.hy > c.y + 1, 'solid from the ground to above the waist');
  }
  assert.equal(lands.size, 4, 'waymarks in all four lands');
});

test('the open country raises the cairns in the cell they stand in', () => {
  const c = cairns()[5];
  const cell = countryResult({ kind: 'country', ix: Math.floor(c.x / COUNTRY_CELL), iz: Math.floor(c.z / COUNTRY_CELL) });
  assert.ok(cell.cairns.some((o) => o.x === c.x && o.z === c.z));
});
