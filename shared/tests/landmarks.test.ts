import assert from 'node:assert/strict';
import test from 'node:test';
import { BUILDING_RULES, footprintsOverlap } from '../src/world/ignis/building-sites.js';
import { groundHeight, waterHeight } from '../src/world/ignis/ground.js';
import { LANDMARKS } from '../src/world/ignis/landmarks.js';
import { siteToWorld } from '../src/world/ignis/rock-sites.js';
import { nationalRoadAt } from '../src/world/ignis/routes.js';
import { CAPITAL_EYE } from '../src/world/ignis/sight.js';
import { roadClear, SETTLEMENT_SITES } from '../src/world/ignis/site-check.js';
import { SETTLEMENT_PRECINCTS } from '../src/world/ignis/settlements.js';

/** Lowest height over `base` at (x, z) whose line to the capital's eye clears the ground by a metre. */
function hiddenBelow(x: number, z: number, base: number): number {
  const dx = x - CAPITAL_EYE.x, dz = z - CAPITAL_EYE.z, length = Math.hypot(dx, dz);
  let need = 0;
  for (let a = 30; a < length - 15; a += 10) {
    const t = a / length, ground = groundHeight(CAPITAL_EYE.x + dx * t, CAPITAL_EYE.z + dz * t) + 1;
    need = Math.max(need, (ground - CAPITAL_EYE.y) / t + CAPITAL_EYE.y - base);
  }
  return need;
}

test('Pinewatch, Cinderpit and Crown Lake each carry one landmark in their build', () => {
  for (const name of ['Pinewatch', 'Cinderpit', 'Crown Lake']) {
    const place = SETTLEMENT_PRECINCTS.find(p => p.name === name)!;
    assert.equal(place.landmarks.length, 1, name);
  }
  assert.equal(SETTLEMENT_PRECINCTS.flatMap(p => p.landmarks).length, LANDMARKS.length, 'every landmark has its settlement');
});

test('the capital sees at least the top eight metres of every landmark', () => {
  for (const l of LANDMARKS) {
    const hidden = hiddenBelow(l.x, l.z, l.floor);
    assert.ok(l.height - hidden >= 8, `${l.name}: ${(l.height - hidden).toFixed(1)} m shows`);
  }
});

test('every landmark stands on its ground, clear of roads and buildings', () => {
  for (const l of LANDMARKS) {
    let low = Infinity, high = -Infinity;
    for (let i = 0; i <= 8; i++) for (let j = 0; j <= 8; j++) {
      const p = siteToWorld(l, -l.w / 2 + (i * l.w) / 8, -l.d / 2 + (j * l.d) / 8);
      const h = groundHeight(p.x, p.z);
      low = Math.min(low, h); high = Math.max(high, h);
      assert.ok(roadClear(p.x, p.z), `${l.name} inside a road's margin`);
      assert.equal(waterHeight(p.x, p.z), null, `${l.name} stands in water`);
    }
    assert.ok(l.floor - low <= BUILDING_RULES.maxFoundation, `${l.name}: footing ${(l.floor - low).toFixed(1)} m`);
    assert.ok(high <= l.floor + 0.05, `${l.name}: ground ${(high - l.floor).toFixed(2)} m over the floor`);
    for (const site of SETTLEMENT_SITES) assert.ok(!footprintsOverlap(l, site), `${l.name} overlaps ${site.id}`);
  }
});

test('every landmark path is dry, walkable, leaves a road or lane and ends at the front', () => {
  for (const l of LANDMARKS) {
    if (!l.path.length) continue;
    const [sx, sz] = l.path[0]!;
    const place = SETTLEMENT_PRECINCTS.find(p => p.id === l.settlement)!;
    assert.ok(nationalRoadAt(sx, sz) || Math.hypot(sx - place.x, sz - place.z) <= place.radius, `${l.name}: path starts nowhere`);
    const [ex, ez] = l.path[l.path.length - 1]!;
    const front = siteToWorld(l, 0, l.d / 2);
    assert.ok(Math.hypot(ex - front.x, ez - front.z) <= 4, `${l.name}: path ends ${Math.hypot(ex - front.x, ez - front.z).toFixed(1)} m from the front`);
    for (let i = 1; i < l.path.length; i++) {
      const [ax, az] = l.path[i - 1]!, [bx, bz] = l.path[i]!, length = Math.hypot(bx - ax, bz - az);
      let previous = groundHeight(ax, az);
      for (let s = 2; s <= length; s += 2) {
        const x = ax + (bx - ax) * s / length, z = az + (bz - az) * s / length, h = groundHeight(x, z);
        assert.equal(waterHeight(x, z), null, `${l.name}: path wet at ${x.toFixed(0)},${z.toFixed(0)}`);
        assert.ok(Math.abs(h - previous) / 2 <= BUILDING_RULES.maxRampGrade, `${l.name}: path too steep at ${x.toFixed(0)},${z.toFixed(0)}`);
        previous = h;
      }
    }
  }
});
