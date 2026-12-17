import assert from 'node:assert/strict';
import test from 'node:test';
import { buildGorge, GORGE } from '../src/world/gorge.ts';
import { WorldBuilder } from '../src/world/builder.ts';

test('buildGorge constructs canyon road, walls, choke point, and colliders', () => {
  const b = new WorldBuilder();
  buildGorge(b);

  // Gorge bounds
  assert.equal(GORGE.x0, 224);
  assert.equal(GORGE.x1, 450);
  assert.equal(GORGE.halfW, 6.5);

  // Colliders created for canyon walls and choke points
  assert.ok(b.colliders.length > 20, `Must generate canyon colliders (got ${b.colliders.length})`);

  // Collapsed arch at x=310
  const archColliders = b.colliders.filter(c => Math.abs(c.x - 310) < 5);
  assert.ok(archColliders.length >= 3, 'Must have colliders for collapsed arch piers and fallen block');

  // Overturned wagon at x=390
  const wagonColliders = b.colliders.filter(c => Math.abs(c.x - 390) < 5);
  assert.ok(wagonColliders.length >= 1, 'Must have collider for overturned wagon');

  // Road braziers with fire and light emitters
  assert.ok(b.emitters.length >= 5, 'Must have light emitters along the canyon road');
  assert.ok(b.fires.length >= 5, 'Must have fire positions for road braziers');
});
