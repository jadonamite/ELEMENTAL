import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import RAPIER from '@dimforge/rapier3d-compat';
import { RoomShape } from '../src/net/world-shape.js';

const root = new URL('../../', import.meta.url);
const json = (path: string) => JSON.parse(readFileSync(new URL(path, root), 'utf8'));

test('the server pins the same Rapier and three as the browser', () => {
  const client = json('client/package.json'), server = json('server/package.json'), lock = json('package-lock.json');
  assert.equal(server.dependencies['@dimforge/rapier3d-compat'], client.dependencies['@dimforge/rapier3d-compat']);
  assert.equal(server.devDependencies.three, client.dependencies.three);
  assert.equal(lock.packages['node_modules/@dimforge/rapier3d-compat'].version, client.dependencies['@dimforge/rapier3d-compat']);
  assert.equal(lock.packages['node_modules/three'].version, client.dependencies.three);
  for (const key of Object.keys(lock.packages)) {
    assert.ok(!/(client|server)\/node_modules\/(@dimforge\/rapier3d-compat|three)$/.test(key), `one copy only, not ${key}`);
  }
});

test("Sindr's room stands on the browser's walls, only where someone is", async () => {
  assert.equal(await RoomShape.forZone('arena'), null);
  const shape = await RoomShape.forZone('sindr');
  assert.ok(shape);
  try {
    const spot = { x: 120.6, z: 0 };
    shape.update([spot]);
    shape.shapes.settle(); shape.world.step();
    const ray = (dx: number, dy: number, dz: number, y = 1) =>
      shape.world.castRay(new RAPIER.Ray({ x: spot.x, y, z: spot.z }, { x: dx, y: dy, z: dz }), 100, true)?.timeOfImpact ?? null;
    // From spot 1 in the street, as walked in the browser.
    assert.ok(Math.abs(ray(0, 0, -1)! - 5) < 0.2, `wall 5 m south (${ray(0, 0, -1)})`);
    assert.ok(Math.abs(ray(0, 0, 1)! - 35) < 0.2, `wall 35 m north (${ray(0, 0, 1)})`);
    assert.ok(ray(0, -1, 0, 20) !== null, 'ground under the street');
    const near = shape.shapes.stats.colliders;
    assert.ok(near > 1000, `the town's solids (${near})`);
    // Nobody in Sindr: its cells are dropped; the safety floor goes with them.
    shape.update([{ x: 6000, z: 6000 }]);
    shape.shapes.settle(); shape.world.step();
    assert.ok(shape.shapes.stats.colliders < near / 4, `far from town (${shape.shapes.stats.colliders})`);
    assert.equal(ray(0, 0, -1), null, 'no walls are left in the empty town');
  } finally { shape.dispose(); }
});

test('a world shape that fails to load is logged, and the room runs without one', async () => {
  const logged: string[] = [];
  const missing = () => Promise.reject(new Error('Cannot find module world-shape.js'));
  assert.equal(await RoomShape.load('sindr', m => logged.push(m), missing), null);
  assert.equal(logged.length, 1);
  assert.match(logged[0]!, /sindr.*Cannot find module/);
  // A zone with no shape asks for nothing, so nothing fails.
  assert.equal(await RoomShape.load('arena', m => logged.push(m), missing), null);
  assert.equal(logged.length, 1);
});

test('the deploy copies and watches every file the bundled world reads', () => {
  const inputs: string[] = JSON.parse(readFileSync(new URL('../src/generated/world-shape.inputs.json', import.meta.url), 'utf8'));
  const own = inputs.filter(p => !p.startsWith('node_modules/'));
  assert.ok(own.some(p => p.startsWith('client/src/world/')));
  const watch: string[] = json('railway.json').build.watchPatterns;
  const watched = (p: string) => watch.some(w => w.endsWith('/**') ? p.startsWith(w.slice(0, -2)) : p === w);
  for (const p of own) assert.ok(watched(p), `${p} is in railway.json watchPatterns`);
  const docker = readFileSync(new URL('Dockerfile', root), 'utf8');
  // Paths copied to the same place in the image: `COPY a a`, or `COPY a b ./` for files at the root.
  const copied = [...docker.matchAll(/^COPY (?!--)(.+)$/gm)].flatMap(m => {
    const parts = m[1]!.trim().split(/\s+/), to = parts.pop()!.replace(/\/$/, '');
    return to === '.' ? parts.filter(f => !f.includes('/')) : parts.filter(f => f.replace(/\/$/, '') === to);
  });
  for (const p of own) assert.ok(copied.some(c => p === c || p.startsWith(`${c}/`)), `${p} is copied by the Dockerfile`);
});
