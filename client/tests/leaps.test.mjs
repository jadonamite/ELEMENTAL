import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildLeap } from '../src/world/leap-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { LEAP_RADIUS, leaps } from '../../shared/src/world/atlas/leaps.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

test('every glider leap builds: its deck solid out over the drop, the rack and hut on the shelf, its folk on their feet', () => {
  for (const t of leaps()) {
    const b = new WorldBuilder({ low: false });
    buildLeap(b, t);
    assert.ok(b.colliders.length >= 6, `${t.name}: ${b.colliders.length} solids`);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < LEAP_RADIUS), `${t.name}: all on its ground`);
    // The deck's far end stands out over lower ground.
    const endX = t.x + Math.sin(t.yaw) * 6.5, endZ = t.z + Math.cos(t.yaw) * 6.5;
    const deck = b.colliders.find((c) => Math.hypot(c.x - (t.x + Math.sin(t.yaw) * 2), c.z - (t.z + Math.cos(t.yaw) * 2)) < 0.5);
    assert.ok(deck && deck.y > worldGround(endX, endZ).y + 0.2, `${t.name}: the deck stands clear over the brink`);
    assert.equal(b.posts.filter((p) => p.kind === 'keeper').length, 1, `${t.name}: a keeper`);
    assert.equal(b.posts.filter((p) => p.kind === 'crew').length, 2, `${t.name}: the gliders' folk`);
    for (const p of b.posts.filter((q) => q.kind !== 'household')) assert.ok(Math.abs(p.y - worldGround(p.x, p.z).y) < 0.01, `${t.name}: standing on the ground`);
  }
});

test('the open country brings the leaps whose root is in a cell', () => {
  const t = leaps()[4];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.leaps.some((o) => o.id === t.id));
});
