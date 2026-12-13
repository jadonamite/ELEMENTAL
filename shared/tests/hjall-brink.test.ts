import assert from 'node:assert/strict';
import test from 'node:test';
import { NATION_LANDS } from '../src/world/home/nation-world.ts';
import { landHeight } from '../src/world/home/nation-lands.ts';

test('past Hjall\'s south parapet the heights drop sheer, and the town and its gates stand level', () => {
  const land = NATION_LANDS.hjall;
  for (const x of [-60, -20, 0, 30, 70]) {
    assert.ok(Math.abs(landHeight(land, x, 50)) < 0.5, `inside the wall at ${x}`);
    assert.ok(landHeight(land, x, 100) < -30, `below the brink at ${x}: ${landHeight(land, x, 100).toFixed(1)}`);
  }
  assert.ok(Math.abs(landHeight(land, -100, 0)) < 2 && Math.abs(landHeight(land, 100, 0)) < 2, 'the Gull and Sky Gates open on level ground');
});
