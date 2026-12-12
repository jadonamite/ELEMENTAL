import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildChromara } from '../src/world/chromara-city.ts';
import { sceneToWorld, walkArrival, walkUrl, WalkWatch } from '../src/travel/walk.ts';
import { bridgeSpans, onAvenueBridge } from '../src/world/wilds-bridges.ts';
import { wildsSpawn } from '../src/world/wilds.ts';
import { CHROMARA_BOUNDS } from '../../shared/src/world/chromara/chromara.js';
import { CHROMARA_CITY } from '../../shared/src/world/atlas/world.js';
import { CITY_Y, gradedRoads, walkSceneAt, worldPointToZone } from '../../shared/src/world/atlas/ground.js';

test('a walk page carries the world point and facing, and reads them back', () => {
  const url = walkUrl('wilds', { x: 140.5, y: 40, z: -2 }, 1.25, 'https://game.test/?town=1&zone=chromara&arrive=coach&view=1,2');
  const params = new URL(url).searchParams;
  assert.equal(params.get('zone'), 'wilds');
  assert.equal(params.has('arrive'), false);
  assert.equal(params.has('view'), false);
  assert.equal(params.has('skipIntro'), true);
  assert.equal(params.get('town'), '1');
  assert.deepEqual(walkArrival(params), { x: 140.5, y: 40, z: -2, facing: 1.25 });
  assert.equal(walkArrival(new URLSearchParams('at=1,nope,3')), null);
});

test('a scene point and its world point agree both ways', () => {
  for (const scene of ['sindr', 'chromara', 'varda', 'halda', 'naust']) {
    const w = sceneToWorld(scene, 12, 3, -40);
    const back = worldPointToZone(scene, w.x, w.y, w.z);
    assert.ok(Math.abs(back.x - 12) < 1e-9 && Math.abs(back.y - 3) < 1e-9 && Math.abs(back.z + 40) < 1e-9, scene);
  }
  assert.deepEqual(sceneToWorld('wilds', 5, 6, 7), { x: 5, y: 6, z: 7 });
});

test('stepping out of the Avenue Gate hands the walker to the open world, and back in to the Quarter', () => {
  const pages = [];
  let at = { x: 100, y: 0, z: 0 };
  const host = (scene) => ({ scene, position: () => at, facing: () => Math.PI / 2, free: () => true, go: (u) => pages.push(u), href: () => 'https://game.test/?town=1', notice: () => {} });
  let now = 0;
  const realNow = performance.now;
  performance.now = () => (now += 1000);
  try {
    const inside = new WalkWatch(host('chromara'));
    inside.update();
    assert.equal(pages.length, 0, 'inside the walls stays in the Quarter');
    at = { x: 150, y: 0, z: 0 };
    inside.update();
    assert.equal(pages.length, 1);
    const out = new URL(pages[0]).searchParams;
    assert.equal(out.get('zone'), 'wilds');
    const arrival = walkArrival(out);
    assert.equal(arrival.y, CITY_Y, 'the Quarter stands on the city rock');
    // Just outside, the open world keeps the walker; well inside the gate, the Quarter takes them back.
    assert.equal(walkSceneAt(arrival.x, arrival.z, 'wilds'), 'wilds');
    assert.equal(walkSceneAt(90, 0, 'wilds'), 'chromara');
  } finally { performance.now = realNow; }
});

test('online, the room decides: the walker asks once at the edge and goes where the room sends them', () => {
  const pages = [];
  const notices = [];
  let at = { x: 150, y: 0, z: 0 };
  const sent = [];
  const handlers = {};
  const channel = { on: (type, h) => { handlers[type] = h; }, send: (type, m) => sent.push([type, m]) };
  let now = 0;
  const realNow = performance.now;
  performance.now = () => (now += 1000);
  try {
    const watch = new WalkWatch({ scene: 'chromara', position: () => at, facing: () => 0, free: () => true, go: (u) => pages.push(u), href: () => 'https://game.test/?town=1&online=1', notice: (m) => notices.push(m) });
    watch.goOnline(channel);
    watch.update();
    assert.deepEqual(sent, [['walk_out', { to: 'wilds' }]], 'asks the room, does not leave on its own');
    assert.equal(pages.length, 0);
    watch.update();
    assert.equal(sent.length, 1, 'one ask while it waits');
    handlers.walk_refused({ error: 'Finish your fight first' });
    assert.equal(notices.at(-1), 'Finish your fight first');
    watch.update();
    assert.equal(sent.length, 1, 'not asked again until they step back and come out once more');
    at = { x: 50, y: 0, z: 0 };
    watch.update();
    at = { x: 150, y: 0, z: 0 };
    watch.update();
    assert.equal(sent.length, 2);
    handlers.walk_depart({ zone: 'wilds', scene: 'wilds', at: { x: 152, y: 40, z: 1 }, facing: 1.5 });
    assert.equal(pages.length, 1);
    const out = new URL(pages[0]).searchParams;
    assert.equal(out.get('zone'), 'wilds');
    assert.deepEqual(walkArrival(out), { x: 152, y: 40, z: 1, facing: 1.5 });
  } finally { performance.now = realNow; }
});

test('the Quarter wall is open at the Avenue Gate and shut elsewhere along the east side', () => {
  const b = new WorldBuilder({ low: false });
  buildChromara(b);
  const x = CHROMARA_BOUNDS.x1 + 1.5;
  const blocked = (z, y = 1) => b.colliders.some((c) => !c.q && Math.abs(x - c.x) <= c.hx + 0.35 && Math.abs(z - c.z) <= c.hz + 0.35 && Math.abs(y - c.y) <= c.hy);
  assert.equal(blocked(0), false, 'the gate is open');
  assert.equal(blocked(30), true, 'the wall stands north of it');
  assert.equal(blocked(-30), true, 'and south');
  assert.equal(blocked(0, 8.1), true, 'the lintel spans the gate');
});

test('every march road crosses its strait on a bridge, and the moat has a bridge at each city gate', () => {
  const spans = bridgeSpans();
  for (const id of ['world:east_march', 'world:west_march', 'world:cliff_road', 'world:delta_road']) {
    assert.ok(gradedRoads().some((r) => r.road.id === id), id);
  }
  const moat = spans.filter((s) => s.samples.some((p) => Math.abs(Math.hypot(p.x, p.z) - CHROMARA_CITY.moat) < 60));
  assert.ok(moat.length >= 4, `moat bridges: ${moat.length}`);
  assert.ok(spans.length > 8);
});

test('a walker set down on a bridge stands on its deck, not in the water under it', () => {
  const road = gradedRoads().find((r) => r.road.id === 'world:east_march');
  const deck = road.samples.find((s) => s.bridge);
  assert.ok(deck, 'the east march has a bridge');
  const spawn = wildsSpawn(deck.x, deck.z, 0);
  assert.ok(Math.abs(spawn.y - (deck.y + 0.2)) < 0.01);
  assert.equal(onAvenueBridge(1e6, 1e6), false);
});
