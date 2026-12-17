import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { MeshBasicMaterial, Scene } from 'three';
import { LEGACY_SINDR_ORIGIN as O } from '../../shared/src/world/ignis/coordinates.ts';
import { NATIONAL_WATERWORKS, waterworkCells } from '../../shared/src/world/ignis/waterworks.ts';
import { SHRINES } from '../../shared/src/net/places.ts';
import { NationalQuarryStream, NATIONAL_QUARRY, nationalQuarryCells } from '../src/world/national-quarry.ts';
import { NationalWaterworksStream } from '../src/world/national-waterworks.ts';
import { SettlementStream } from '../src/world/settlements.ts';
import { SETTLEMENT_OWNERS } from '../src/world/settlement-build.ts';
import { TerrainStream } from '../src/world/terrain-stream.ts';
import { sindrSceneGround } from '../src/world/sindr-scene.ts';
import { groundSource, settlementOwnerCells, settlementSource, sindrShapeSources, SINDR_FRAME } from '../src/world/shape/sindr.ts';
import { ShapeStream } from '../src/world/shape/stream.ts';
import { cellSource } from '../src/world/shape/sources.ts';
import { noSolids } from '../src/world/shape/solids.ts';

await RAPIER.init();
const round = (n) => Math.round(n * 1000) / 1000;
/** Solids as sorted text, so two builds that list the same solids in another order still match. */
function shape(s) {
  const boxes = s.boxes.map(b => [b.x, b.y, b.z, b.hx, b.hy, b.hz, b.q.x, b.q.y, b.q.z, b.q.w].map(round).join(',')).sort();
  const shells = s.shells.map(sh => [...sh.vertices].map(round).join(',') + '|' + [...sh.indices].join(',')).sort();
  const fields = s.fields.map(f => [f.cx, f.cz, f.width, f.depth, f.nx, f.nz, ...f.heights].map(round).join(','));
  const cylinders = s.cylinders.map(c => [c.x, c.y, c.z, c.halfHeight, c.radius].map(round).join(',')).sort();
  return { boxes, shells, fields, cylinders };
}
const piece = (source, id, cells) => cells.flatMap(c => source.at(c)).find(p => p.id === id);
const material = () => new MeshBasicMaterial();

test('every settlement, hamlet and landmark: the drawn build offers the same solids the server builds', () => {
  const offered = new Map();
  const stream = new SettlementStream((id, solids) => offered.set(id, solids), material, false, { add() {}, remove() {} });
  const server = settlementSource();
  for (const owner of SETTLEMENT_OWNERS) {
    const cells = settlementOwnerCells(owner);
    stream.update(new Map(cells.map(k => [k, true])));
    const id = `settlement:${owner.id}`;
    assert.ok(offered.has(id), `${owner.id} offered`);
    assert.ok(offered.get(id).boxes.length > 0, `${owner.id} has walls`);
    assert.deepEqual(shape(offered.get(id)), shape(piece(server, id, cells).build()), owner.id);
    stream.update(new Map());
  }
  stream.dispose();
});

test('a lit shrine changes no solids', () => {
  const offered = new Map();
  const stream = new SettlementStream((id, solids) => offered.set(id, solids), material, false, { add() {}, remove() {} });
  stream.setLit(new Set(SHRINES.map(s => s.id)));
  const server = settlementSource();
  for (const owner of SETTLEMENT_OWNERS.filter(o => o.kind === 'precinct')) {
    const cells = settlementOwnerCells(owner);
    stream.update(new Map(cells.map(k => [k, true])));
    const id = `settlement:${owner.id}`;
    assert.deepEqual(shape(offered.get(id)), shape(piece(server, id, cells).build()), owner.id);
    stream.update(new Map());
  }
  stream.dispose();
});

test('the quarry and every waterwork: drawn and server solids match', () => {
  const { height } = sindrSceneGround();
  const sources = sindrShapeSources({ height, town: noSolids() });
  const byName = Object.fromEntries(sources.map(s => [s.name, s]));
  const offered = new Map();
  const quarry = new NationalQuarryStream({ offer: (id, s) => offered.set(id, s), material, low: false, origin: O, height });
  quarry.update(new Map(nationalQuarryCells().map(k => [k, true])));
  assert.deepEqual(shape(offered.get(NATIONAL_QUARRY.id)), shape(piece(byName.quarry, NATIONAL_QUARRY.id, nationalQuarryCells()).build()));
  quarry.dispose();
  const works = new NationalWaterworksStream((id, s) => offered.set(id, s), material, false);
  for (const work of NATIONAL_WATERWORKS) {
    const cells = waterworkCells(work), id = `waterworks:${work.id}`;
    works.update(new Map(cells.map(k => [k, true])));
    assert.deepEqual(shape(offered.get(id)), shape(piece(byName.waterworks, id, cells).build()), work.id);
    works.update(new Map());
  }
  works.dispose();
});

test('ground cells: the drawn terrain worker and the server sample the same heights', async () => {
  // Runs the real worker module in this thread behind a stand-in Worker.
  const replies = [];
  globalThis.self = { postMessage: (data) => replies.push(data) };
  await import('../src/world/terrain-worker.ts');
  const inner = globalThis.self;
  const worker = {
    onmessage: null, onerror: null, onmessageerror: null, terminate() {},
    postMessage(message) { inner.onmessage({ data: message }); const r = replies.shift(); if (r) queueMicrotask(() => worker.onmessage({ data: r })); },
  };
  const { built, height } = sindrSceneGround();
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const shapes = new ShapeStream(world, { frame: SINDR_FRAME });
  const offered = new Map();
  const realOffer = shapes.offer.bind(shapes);
  shapes.offer = (id, s) => { offered.set(id, s); realOffer(id, s); };
  const stream = new TerrainStream(shapes, height, new Scene(), material(), false, { workerFactory: () => worker });
  const spawn = { x: 120.6, z: 0 };
  stream.initialize(spawn.x, spawn.z);
  stream.startWorker({
    x0: Math.min(...built.areas.map(a => a.bounds.x0)), x1: Math.max(...built.areas.map(a => a.bounds.x1)),
    z0: Math.min(...built.areas.map(a => a.bounds.z0)), z1: Math.max(...built.areas.map(a => a.bounds.z1)),
  });
  // One cell east: its new near cells come from the worker, one of them touching the town's built ground.
  const east = { x: spawn.x + 256, z: spawn.z };
  for (let i = 0; i < 200 && !stream.idle; i++) { stream.tick(east.x, east.z); await new Promise(r => setTimeout(r, 0)); }
  stream.tick(east.x, east.z);
  const server = groundSource(height);
  let fromWorker = 0;
  for (const [id, solids] of offered) {
    const cell = id.slice('ground:'.length);
    assert.deepEqual(shape(solids), shape(server.at(cell)[0].build()), id);
    fromWorker++;
  }
  assert.ok(fromWorker >= 12, `initial and worker cells compared (${fromWorker})`);
  stream.dispose(); shapes.dispose(); world.free();
  delete globalThis.self;
});

test('the stream keeps pieces near the points, caches dropped ones and waits for offered ones', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const shapes = new ShapeStream(world, { frame: { x: 0, z: 0 }, cache: 20 });
  let builds = 0;
  const box = (x) => ({ ...noSolids(), boxes: [{ x, y: 0, z: 0, hx: 1, hy: 1, hz: 1, q: { x: 0, y: 0, z: 0, w: 1 } }] });
  shapes.addSource({ name: 'blocks', at: cell => [{ id: `block:${cell}`, cells: [cell], build: () => { builds++; return box(Number(cell.split(':')[0]) * 256 + 128); } }] });
  shapes.addSource({ name: 'drawn', at: cell => cell === '0:0' ? [{ id: 'drawn', cells: [cell] }] : [] });
  shapes.update([{ x: 10, z: 10 }]);
  assert.equal(shapes.stats.pieces, 9, 'the 3x3 square round the point');
  assert.equal(shapes.stats.waiting, 1, 'the drawn piece waits for its solids');
  shapes.offer('drawn', box(5));
  assert.ok(shapes.isLive('drawn'));
  shapes.update([{ x: 10 + 512, z: 10 }]);
  assert.equal(shapes.stats.pieces, 9, 'moved two cells east');
  assert.ok(!shapes.isLive('drawn') && !shapes.isLive('block:-1:0'));
  const before = builds;
  shapes.update([{ x: 10, z: 10 }]);
  assert.equal(builds, before, 'walking back rebuilds nothing that was cached');
  assert.ok(shapes.isLive('drawn'), 'offered solids are cached too');
  shapes.add('wall', box(40));
  assert.equal(world.colliders.len(), 11);
  shapes.update([{ x: 5000, z: 5000 }]);
  assert.ok(shapes.stats.cached <= 20, 'the cache keeps only what it may');
  assert.equal(world.colliders.len(), 10, 'the runtime wall stays wherever the walker is');
  shapes.remove('wall');
  shapes.dispose();
  assert.equal(world.colliders.len(), 0);
  world.free();
});

test('a fixed set of solids is split by cell, and a long solid is solid from every cell it reaches', () => {
  const long = { ...noSolids(), boxes: [{ x: 300, y: 0, z: 10, hx: 200, hy: 1, hz: 1, q: { x: 0, y: 0, z: 0, w: 1 } }] };
  const source = cellSource('walls', { x: 0, z: 0 }, long);
  assert.equal(source.at('0:0').length, 1);
  assert.equal(source.at('1:0').length, 1);
  assert.equal(source.at('0:0')[0].id, source.at('1:0')[0].id);
  assert.equal(source.at('5:5').length, 0);
});

test('with an install budget a big piece goes in a few solids per update, and counts as solid only when whole', () => {
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const shapes = new ShapeStream(world, { frame: { x: 0, z: 0 }, reach: 0, installMs: 0 });
  const boxes = (n, x) => ({ ...noSolids(), boxes: Array.from({ length: n }, (_, i) => ({ x: x + i, y: 0, z: 0, hx: 0.4, hy: 1, hz: 0.4, q: { x: 0, y: 0, z: 0, w: 1 } })) });
  shapes.addSource({ name: 'drawn', at: cell => cell === '0:0' ? [{ id: 'big', cells: [cell] }] : [] });
  shapes.update([{ x: 10, z: 10 }]);
  shapes.offer('big', boxes(5, 0));
  assert.equal(world.colliders.len(), 0, 'offering only queues the solids');
  assert.deepEqual(shapes.waitingPieces, [], 'a queued piece is not asked for again');
  shapes.update([{ x: 10, z: 10 }]);
  assert.equal(world.colliders.len(), 1, 'one solid per update at a zero budget');
  assert.ok(!shapes.isLive('big') && shapes.stats.waiting === 1, 'not solid until whole');
  for (let i = 0; i < 4; i++) shapes.update([{ x: 10, z: 10 }]);
  assert.ok(shapes.isLive('big') && shapes.stats.waiting === 0);
  // A new version of a solid piece goes in beside the old one, which stays until the new one is whole.
  shapes.offer('big', boxes(3, 100));
  shapes.update([{ x: 10, z: 10 }]);
  assert.ok(shapes.isLive('big'));
  assert.equal(world.colliders.len(), 6, 'old five and the first new one');
  shapes.update([{ x: 10, z: 10 }]); shapes.update([{ x: 10, z: 10 }]);
  assert.equal(world.colliders.len(), 3, 'the old version went once the new one was whole');
  // Walking away part way through takes the half-built piece away.
  shapes.offer('big', boxes(5, 200));
  shapes.update([{ x: 10, z: 10 }]);
  shapes.update([{ x: 5000, z: 5000 }]);
  assert.equal(world.colliders.len(), 0);
  // settle puts everything in at once.
  shapes.update([{ x: 10, z: 10 }]);
  assert.ok(shapes.settle() && shapes.isLive('big'));
  shapes.dispose();
  assert.equal(world.colliders.len(), 0);
  world.free();
});

test("a stream with a place moves every solid there, and reads points in the world's metres", () => {
  const world = new RAPIER.World({ x: 0, y: 0, z: 0 });
  const place = { x: -125, y: -20, z: 40 };
  const solids = noSolids();
  solids.boxes.push({ x: 10, y: 1, z: 10, hx: 1, hy: 1, hz: 1, q: { x: 0, y: 0, z: 0, w: 1 } });
  solids.cylinders.push({ x: 20, y: 2, z: 10, halfHeight: 2, radius: 0.5 });
  const stream = new ShapeStream(world, { place });
  stream.addSource(cellSource('test', { x: 0, z: 0 }, solids));
  // A point in the world's metres, at the scene's (10, 10): the cell holding the box is wanted.
  stream.update([{ x: 10 + place.x, z: 10 + place.z }]);
  stream.settle();
  world.step();
  const hit = (x, z) => world.castRay(new RAPIER.Ray({ x, y: 30, z }, { x: 0, y: -1, z: 0 }), 60, true)?.timeOfImpact ?? null;
  assert.equal(round(30 - hit(10 + place.x, 10 + place.z)), round(2 + place.y), "the box's top, moved");
  assert.equal(round(30 - hit(20 + place.x, 10 + place.z)), round(4 + place.y), "the trunk's top, moved");
  assert.equal(hit(10, 10), null, 'nothing where the scene itself puts it');
  stream.dispose(); world.free();
});
