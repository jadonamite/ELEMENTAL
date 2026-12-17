import assert from 'node:assert/strict';
import test from 'node:test';
import RAPIER from '@dimforge/rapier3d-compat';
import { HOME_ZONES, homeTownByZone } from '../../shared/src/world/home/hometowns.ts';
import { NATION_LANDS } from '../../shared/src/world/home/nation-world.ts';
import { landHeight } from '../../shared/src/world/home/nation-lands.ts';
import { WorldBuilder } from '../src/world/builder.ts';
import { HOME_FRAME, homeCells, homeTownShapeSources, homeWaterAt, raiseHomeTown } from '../src/world/shape/home-town.ts';
import { worldScene } from '../src/world/shape/scenes.ts';
import { solidsOf } from '../src/world/shape/solids.ts';
import { ShapeStream } from '../src/world/shape/stream.ts';

await RAPIER.init();
const round = (n) => Math.round(n * 1000) / 1000;
/** Solids as sorted text, so two builds that list the same solids in another order still match. */
function shape(s) {
  const boxes = s.boxes.map(b => [b.x, b.y, b.z, b.hx, b.hy, b.hz, b.q.x, b.q.y, b.q.z, b.q.w].map(round).join(',')).sort();
  const shells = s.shells.map(sh => [...sh.vertices].map(round).join(',') + '|' + [...sh.indices].join(',')).sort();
  const fields = s.fields.map(f => [f.cx, f.cz, f.width, f.depth, f.nx, f.nz, f.heights.length, f.heights[0], f.heights[f.heights.length >> 1]].map(round).join(','));
  return { boxes, shells, fields, cylinders: s.cylinders.length };
}
/** Every piece of the sources, by id, with its solids. */
function pieces(sources, cells) {
  const out = new Map();
  for (let ix = cells.x0; ix <= cells.x1; ix++) for (let iz = cells.z0; iz <= cells.z1; iz++) {
    for (const source of sources) for (const p of source.at(`${ix}:${iz}`)) if (!out.has(p.id)) out.set(p.id, shape(p.build()));
  }
  return out;
}

for (const zone of HOME_ZONES) {
  test(`${zone}: the browser's drawn build stands on the same solids the game server builds alone`, () => {
    const town = homeTownByZone(zone), cells = homeCells(zone);
    const server = pieces(homeTownShapeSources(zone), cells);
    for (const low of [false, true]) {
      const b = new WorldBuilder({ low });
      raiseHomeTown(b, town);
      const browser = pieces(homeTownShapeSources(zone, { town: solidsOf(b) }), cells);
      assert.deepEqual([...browser.keys()].sort(), [...server.keys()].sort(), `the same pieces (low ${low})`);
      for (const [id, solids] of server) assert.deepEqual(browser.get(id), solids, `${id} the same (low ${low})`);
    }
    assert.ok(server.size > 1, `split by cell (${server.size} pieces)`);
  });
}

test("Keld's stream: the town's floor under the spawn, the wall at its edge, the land's ground beyond it", () => {
  const town = homeTownByZone('keld');
  const world = new RAPIER.World({ x: 0, y: -9.81, z: 0 });
  const shapes = new ShapeStream(world, { frame: HOME_FRAME });
  for (const source of worldScene('keld').sources()) shapes.addSource(source);
  shapes.update([{ x: town.spawn.x, z: town.spawn.z }, { x: 100, z: 31 }]);
  shapes.settle();
  world.step();
  const down = (x, z) => 40 - world.castRay(new RAPIER.Ray({ x, y: 40, z }, { x: 0, y: -1, z: 0 }), 80, true).timeOfImpact;
  assert.ok(Math.abs(down(town.spawn.x, town.spawn.z)) < 0.5, 'the street under the spawn');
  const across = world.castRay(new RAPIER.Ray({ x: 80, y: 1.2, z: 31 }, { x: 1, y: 0, z: 0 }), 40, true);
  assert.ok(across && Math.abs(80 + across.timeOfImpact - 92) < 0.01, 'the east wall stops a line out of the town');
  assert.ok(Math.abs(down(100, 31) - landHeight(NATION_LANDS.keld, 100, 31)) < 0.05, "outside, the land's own ground");
  world.free();
});

test("Keld's water: the delta's still water out on the land, none inside the town's walls", () => {
  const water = homeWaterAt('keld'), land = NATION_LANDS.keld;
  assert.equal(water(0, 0), null);
  let wet = 0;
  for (let x = -1400; x <= 1400; x += 50) for (let z = -1000; z <= 1000; z += 50) {
    const w = water(x, z);
    if (w === null) continue;
    wet++;
    assert.equal(w, land.water);
    assert.ok(landHeight(land, x, z) < land.water, 'only where the ground lies under it');
  }
  assert.ok(wet > 0, 'the delta has water');
});
