import test from 'node:test';
import assert from 'node:assert/strict';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSindrScene, sindrSceneSolids } from '../src/world/sindr-scene.ts';

const round = (n) => Math.round(n * 1000) / 1000;
const boxKey = (c) => [c.x, c.y, c.z, c.hx, c.hy, c.hz, c.yaw, c.q?.x ?? 0, c.q?.y ?? 0, c.q?.z ?? 0, c.q?.w ?? 1].map(round).join(',');

test('a solids-only build of the Sindr scene stops bodies exactly where the drawn build does', () => {
  const drawn = new WorldBuilder({ low: false });
  buildSindrScene(drawn);
  const solids = sindrSceneSolids();
  assert.ok(drawn.colliders.length > 1000, `Sindr has its walls (${drawn.colliders.length})`);
  assert.deepEqual(solids.colliders.map(boxKey), drawn.colliders.map(boxKey));
  assert.equal(solids.shells.length, drawn.shells.length);
  for (let i = 0; i < drawn.shells.length; i++) {
    assert.deepEqual([...solids.shells[i].vertices].map(round), [...drawn.shells[i].vertices].map(round));
    assert.deepEqual([...solids.shells[i].indices], [...drawn.shells[i].indices]);
  }
});

test('a solids-only build keeps no drawn pieces', () => {
  const b = new WorldBuilder({ solids: true });
  buildSindrScene(b);
  assert.equal(b.build(() => null).children.length, 0);
});

test('low quality draws less but stops bodies at the same walls', () => {
  const low = new WorldBuilder({ low: true });
  buildSindrScene(low);
  const solids = sindrSceneSolids();
  assert.deepEqual(solids.colliders.map(boxKey), low.colliders.map(boxKey));
  assert.equal(solids.shells.length, low.shells.length);
});
