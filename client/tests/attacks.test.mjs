import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { Vector3 } from 'three';
import { CombatSpace } from '../src/attacks/space.ts';
import { advance, launch, pour } from '../src/attacks/projectile.ts';

await RAPIER.init();

function worldWithWall(facing) {
  const world = new RAPIER.World({ x: 0, y: -9.8, z: 0 });
  // A TERRA wall 3 m long, 2.2 m high, 0.7 m thick, standing 3 m ahead and turned like the game turns it.
  world.createCollider(RAPIER.ColliderDesc.cuboid(1.5, 1.1, 0.35).setTranslation(0, 1.1, 3)
    .setRotation({ x: 0, y: Math.sin(facing / 2), z: 0, w: Math.cos(facing / 2) }));
  world.step();
  return world;
}
const body = (x, z) => ({ feet: new Vector3(x, 0, z), height: 1.8, radius: 0.38 });
const shot = (dir = new Vector3(0, 0, 1)) => launch({ side: 'villain', element: 'IGNIS', move: 'cast', damage: 14,
  origin: new Vector3(0, 1.15, 0), direction: dir, speed: 14, radius: 0.3, range: 14 });
function fly(p, space, targets) {
  for (let i = 0; i < 200 && !p.done; i++) { const hit = advance(p, 1 / 60, space, targets); if (hit) return hit.key; }
  return null;
}

test('a shot at someone behind a wall stops on the wall and hits nobody', () => {
  const space = new CombatSpace(worldWithWall(0));
  const p = shot();
  assert.equal(fly(p, space, [{ key: 'hero', body: body(0, 6) }]), null);
  assert.equal(p.end?.reason, 'world');
  assert.ok(Math.abs(p.end.at.z - 2.35) < 0.2, `ended at z ${p.end.at.z}`);
});

test('a wall turned to any angle still stops the shot', () => {
  for (const facing of [0.4, Math.PI / 4, 1.2]) {
    const space = new CombatSpace(worldWithWall(facing));
    const p = shot();
    assert.equal(fly(p, space, [{ key: 'hero', body: body(0, 6) }]), null, `facing ${facing}`);
    assert.equal(p.end?.reason, 'world');
  }
});

test('a shot past the end of the wall reaches the body', () => {
  const space = new CombatSpace(worldWithWall(0));
  const p = shot(new Vector3(6, 0, 6));
  assert.equal(fly(p, space, [{ key: 'hero', body: body(6, 6) }]), "hero");
});

test('a body in front of the wall is hit before the wall', () => {
  const space = new CombatSpace(worldWithWall(0));
  const p = shot();
  assert.equal(fly(p, space, [{ key: 'near', body: body(0, 1.6) }, { key: 'far', body: body(0, 6) }]), 'near');
});

test('the line between two bodies is blocked by the wall and clear around it', () => {
  const space = new CombatSpace(worldWithWall(Math.PI / 2));
  // Turned a quarter, the wall runs along z from 1.5 to 4.5 at x = 0.
  assert.equal(space.clear(new Vector3(-2, 1.15, 3), new Vector3(2, 1.15, 3)), false);
  assert.equal(space.clear(new Vector3(-2, 1.15, 6), new Vector3(2, 1.15, 6)), true);
});

const jet = (seconds = 1) => launch({ side: 'hero', element: 'IGNIS', move: 'bend_palm', damage: 0, origin: new Vector3(0, 1.3, 0),
  direction: new Vector3(0, 0, 1), speed: 20, radius: 0.3, range: 6, stream: { seconds, hand: 'hand_r' } });
function pourFor(p, space, targets, steps, root = new Vector3(0, 1.3, 0), aim = new Vector3(0, 0, 1)) {
  const hits = [];
  for (let i = 0; i < steps && !p.done; i++) { const hit = pour(p, 1 / 60, root, aim, space, targets); if (hit) hits.push(hit.key); }
  return hits;
}

test('a fire jet grows out from the hand to its reach and no further', () => {
  const space = new CombatSpace(new RAPIER.World({ x: 0, y: -9.8, z: 0 }));
  const p = jet();
  pourFor(p, space, [], 6);
  assert.ok(p.stream.length > 1.5 && p.stream.length < 2.5, `after 0.1 s it is ${p.stream.length} m long`);
  pourFor(p, space, [], 30);
  assert.equal(p.stream.length, 6);
  assert.ok(!p.done);
});

test('a fire jet burns a body once per pour and stops at it', () => {
  const space = new CombatSpace(new RAPIER.World({ x: 0, y: -9.8, z: 0 }));
  const p = jet();
  const hits = pourFor(p, space, [{ key: 'near', body: body(0, 3) }, { key: 'far', body: body(0, 5) }], 50);
  assert.deepEqual(hits, ['near']);
  assert.ok(p.stream.length < 3.2, `stopped at ${p.stream.length} m`);
});

test('a fire jet stops on a wall and burns nobody behind it', () => {
  const space = new CombatSpace(worldWithWall(0));
  const p = jet();
  const hits = pourFor(p, space, [{ key: 'hero', body: body(0, 5) }], 50);
  assert.deepEqual(hits, []);
  assert.ok(p.stream.length < 2.8, `stopped at ${p.stream.length} m`);
});

test('a fire jet follows the hand and ends when its time runs out', () => {
  const space = new CombatSpace(new RAPIER.World({ x: 0, y: -9.8, z: 0 }));
  const p = jet(0.5);
  pourFor(p, space, [], 10, new Vector3(1, 1.2, 0.5), new Vector3(1, 0, 0));
  assert.ok(Math.abs(p.origin.x - 1) < 1e-6 && p.position.x > 1.5, 'it pours from the hand along the new aim');
  pourFor(p, space, [], 40);
  assert.ok(p.done);
  assert.equal(p.end?.reason, 'spent');
});
