import test from 'node:test';
import assert from 'node:assert/strict';
import { BANK_SLOPE, gradedRoads, worldGround, zoneOwned } from '../src/world/atlas/ground.js';

test('a road through high ground runs in a sloped cutting, not between walls', () => {
  let checked = 0, walls = 0;
  for (const r of gradedRoads()) {
    const S = r.samples;
    for (let i = 1; i < S.length; i += 3) {
      const a = S[i - 1]!, b = S[i]!;
      if (a.bridge || b.bridge) continue;
      const dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1;
      for (const out of [10, 30, 60]) for (const side of [-1, 1]) {
        const x = b.x - (dz / l) * side * (r.width / 2 + out), z = b.z + (dx / l) * side * (r.width / 2 + out);
        if (zoneOwned(x, z)) continue;
        checked++;
        // Another road's bank can stand higher; allow a metre and the neighbour's own grade.
        if (worldGround(x, z).y - b.y > BANK_SLOPE * out + 4) walls++;
      }
    }
  }
  assert.ok(checked > 3000, `checked ${checked}`);
  assert.ok(walls / checked < 0.01, `${walls} of ${checked} points beside a road stand above its bank`);
});
