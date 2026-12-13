import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildTerraces, terraceBeds } from '../src/world/terrace-build.ts';
import { countryResult } from '../src/world/wilds-country-job.ts';
import { COUNTRY_CELL } from '../../shared/src/world/atlas/country.ts';
import { TERRACE_RADIUS, terracesIn } from '../../shared/src/world/atlas/terraces.ts';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';

const all = terracesIn(-40000, -40000, 40000, 40000);

test('every set of vine terraces builds: each bed level above the slope and above the one below, ramps between them, pickers on the beds', () => {
  for (const t of all) {
    const beds = terraceBeds(t);
    assert.equal(beds.length, 4);
    beds.forEach((bed, i) => {
      if (i) assert.ok(bed.floor >= beds[i - 1].floor + 0.79, 'each bed above the one below');
      for (const u of [-10, 0, 10]) {
        const v = (bed.v0 + bed.v1) / 2, x = t.x + u * Math.cos(t.yaw) + v * Math.sin(t.yaw), z = t.z - u * Math.sin(t.yaw) + v * Math.cos(t.yaw);
        assert.ok(bed.floor > worldGround(x, z).y, 'the bed stands above the slope');
      }
    });
    const b = new WorldBuilder({ low: false });
    buildTerraces(b, t);
    assert.ok(b.colliders.every((c) => Math.hypot(c.x - t.x, c.z - t.z) < TERRACE_RADIUS), 'all on its ground');
    assert.equal(b.colliders.filter((c) => c.q).length, 4, 'three ramps between the beds and one from the foot');
    const crew = b.posts.filter((p) => p.kind === 'crew');
    assert.equal(crew.length, 2, 'pickers');
    for (const p of crew) assert.ok(beds.some((bed) => Math.abs(bed.floor - p.y) < 0.01), 'standing on a bed');
    assert.equal(b.posts.filter((p) => p.kind === 'porter').length, 1, 'a carter');
  }
});

test('the open country brings the terraces whose middle is in a cell', () => {
  const t = all[7];
  const cell = countryResult({ kind: 'country', ix: Math.floor(t.x / COUNTRY_CELL), iz: Math.floor(t.z / COUNTRY_CELL) });
  assert.ok(cell.terraces.some((o) => o.x === t.x && o.z === t.z));
});
