import assert from 'node:assert/strict';
import test from 'node:test';
import { Scene } from 'three';
import { worldGround } from '../../shared/src/world/atlas/ground.ts';
import { birdKindAt, birdPose, createSkyBirds, flockAt, CELL, MAX_BIRDS } from '../src/life/birds.ts';

test('what flies over a place follows the place: gulls on the water, pigeons over the capital, kites only in AURA', () => {
  assert.equal(birdKindAt(0, 0, 0.9), 'pigeon');
  let sea = null;
  for (let x = 0; x < 60000 && !sea; x += 500) if (worldGround(x, 0).kind === 'sea') sea = x;
  assert.ok(sea !== null, 'found the sea');
  assert.equal(birdKindAt(sea, 0, 0.1), 'gull');
  for (let i = 0; i < 400; i++) {
    const x = (i % 20 - 10) * 3000, z = (Math.floor(i / 20) - 10) * 3000;
    if (birdKindAt(x, z, 0.1) === 'kite') assert.equal(worldGround(x, z).nation, 'AURA');
  }
});

test('a square always holds the same flock, and its birds keep to their circle above the ground', () => {
  let seen = 0;
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const f = flockAt('wilds', i + 40, j - 30);
    assert.deepEqual(f, flockAt('wilds', i + 40, j - 30));
    if (!f) continue;
    seen++;
    assert.ok(f.x >= (i + 40) * CELL && f.x < (i + 41) * CELL);
    for (let k = 0; k < f.count; k++) for (const t of [0, 3.3, 61]) {
      const p = birdPose(f, k, t);
      assert.ok(Math.hypot(p.x - f.x, p.z - f.z) <= f.radius * 1.31, 'on its circle');
      assert.ok(p.y > f.base + 10, 'well above the ground');
      assert.ok(Math.abs(p.flap) <= 0.8 && Number.isFinite(p.yaw));
    }
  }
  assert.ok(seen > 40 && seen < 140, `about half the squares hold a flock (${seen})`);
});

test('the birds are drawn round the walker by day, never more than the cap, and roost at night', () => {
  const scene = new Scene();
  const birds = createSkyBirds(scene, 'wilds');
  birds.update(0.016, { x: 9000, y: 40, z: -7000 }, 0.1);
  assert.ok(birds.shown() > 0 && birds.shown() <= MAX_BIRDS);
  birds.update(0.016, { x: 9000, y: 40, z: -7000 }, 0.9);
  assert.equal(birds.shown(), 0);
  birds.dispose();
  assert.equal(scene.children.length, 0);
});
