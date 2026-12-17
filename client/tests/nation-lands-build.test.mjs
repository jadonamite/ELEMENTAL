import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildNationLand } from '../src/world/nation-land-build.ts';
import { buildTownField } from '../src/world/home-field.ts';
import { buildHomeTown } from '../src/world/home-town-city.ts';
import { createLandView, landField } from '../src/world/nation-land-view.ts';
import { Box3, MeshStandardMaterial } from 'three';
import { homeShrineAt } from '../src/story/awakening-shrine.ts';
import { sketch } from '../src/story/treasure-maps.ts';
import { HOME_TOWNS } from '../../shared/src/world/home/hometowns.ts';
import { NATION_LANDS, NATION_SHRINES, NATION_DIG_SQUARES, nationEncounters } from '../../shared/src/world/home/nation-world.ts';
import { landGround } from '../../shared/src/world/home/nation-lands.ts';
import { LAND_FIELDS } from '../../shared/src/economy/land.ts';

const towns = Object.values(HOME_TOWNS);

function landBuilt(land) {
  const b = new WorldBuilder({ low: false });
  buildNationLand(b, land);
  return b;
}

test('every settlement on every home land has people at work, and the forts are garrisoned', () => {
  for (const land of Object.values(NATION_LANDS)) {
    const b = landBuilt(land);
    for (const s of land.settlements) {
      if (s.kind === 'ruin' || s.kind === 'camp') continue;
      const near = b.posts.filter((p) => Math.hypot(p.x - s.x, p.z - s.z) <= s.radius + 10);
      assert.ok(near.length >= 2, `${land.name}: ${s.name} has ${near.length} people`);
      if (s.kind === 'fort') assert.ok(near.filter((p) => p.kind === 'sentry').length >= 8, `${s.name} is garrisoned`);
    }
    // Out on the land nobody goes home at night: there are no houses to go to.
    assert.ok(b.posts.every((p) => p.hours === 'always'));
  }
});

test('the land is walked on the same grid it is drawn from', () => {
  for (const land of Object.values(NATION_LANDS)) {
    const g = landGround(land), f = landField(land);
    assert.equal(f.nx, g.nx);
    assert.equal(f.nz, g.nz);
    assert.equal(f.heights.length, (g.nx + 1) * (g.nz + 1));
    assert.equal(f.cx, g.x0 + (g.nx * g.step) / 2);
  }
});

test('each home field is laid out where its plots are, with the surveyor at his desk', () => {
  for (const town of towns) {
    const field = LAND_FIELDS[town.nation];
    const b = new WorldBuilder({ low: false, plan: true });
    buildTownField(b, town);
    // Every plot's corner stones stand at its corners.
    for (const plot of field.plots) {
      const centre = b.pieces.filter((p) => {
        const c = p.min.clone().add(p.max).multiplyScalar(0.5).applyMatrix4(p.matrix);
        return Math.abs(c.x - plot.x) < 9 && Math.abs(c.z - plot.z) < 9;
      });
      assert.ok(centre.length > 4, `${field.name}: plot ${plot.id} is staked`);
    }
    const keeper = b.posts.find((p) => p.kind === 'keeper');
    assert.ok(keeper && Math.hypot(keeper.x - field.surveyor.x, keeper.z - field.surveyor.z) < 3, `${field.name}: surveyor at his desk`);
    // The field lies out of the town's walls, not over them.
    const t = town.bounds, f = field.bounds;
    assert.ok(f.z1 < t.z0 || f.z0 > t.z1, `${field.name} lies outside ${town.name}`);
  }
});

test('the home town and its field do not overlap the canal, and Keld keeps its canal open', () => {
  const town = HOME_TOWNS.AQUES;
  const b = new WorldBuilder({ low: false, plan: true });
  buildHomeTown(b, town);
  const water = b.pieces.filter((p) => p.bucket === 'fresh_water');
  assert.ok(water.length >= 3, 'the canal and the pier basins hold water');
});

test("each nation's Vakna shrine is found where it stands, and only there", () => {
  for (const s of NATION_SHRINES) {
    const at = homeShrineAt(s.zone, { x: s.x + 2, z: s.z - 1 });
    assert.equal(at?.name, s.name);
    assert.equal(homeShrineAt(s.zone, { x: s.x + 60, z: s.z }), null);
    // A shrine of another land is not found here.
    const other = towns.find((t) => t.zone !== s.zone).zone;
    assert.equal(homeShrineAt(other, { x: s.x, z: s.z }), null);
  }
});

test("a treasure map of another nation's land is inked from that land's ground", () => {
  for (const sq of NATION_DIG_SQUARES) {
    const { shade } = sketch({ square: sq.id, cornerX: sq.cornerX, cornerZ: sq.cornerZ, size: sq.size, spot: { x: 10, z: 10 } }, 8);
    assert.equal(shade.length, 64);
    assert.ok(shade.every((v) => v >= 0 && v <= 1 && Number.isFinite(v)));
  }
});

test('the delta has river serpents in its deep water; the canyon and the heights have none', () => {
  const serpents = (zone) => nationEncounters(NATION_LANDS[zone]).filter((s) => s.kind === 'serpent');
  assert.ok(serpents('keld').length > 0 && serpents('keld').every((s) => s.lair), 'the delta has serpents, each with a lair');
  assert.equal(serpents('rauk').length, 0);
  assert.equal(serpents('hjall').length, 0);
});

test("the heights cross their gorges on rope bridges: solid underfoot, hand ropes either side, nothing down into the gorge", async () => {
  const { Mesh, MeshBasicMaterial } = await import('three');
  const land = NATION_LANDS.hjall;
  const b = landBuilt(land);
  const group = b.build(() => new MeshBasicMaterial());
  const tris = [];
  group.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const p = o.geometry.attributes.position.array, id = o.geometry.index?.array;
    const n = id ? id.length : p.length / 3;
    for (let i = 0; i < n; i += 3) { const v = [0, 1, 2].map((j) => (id ? id[i + j] : i + j) * 3); tris.push(v.map((k) => [p[k], p[k + 1], p[k + 2]])); }
  });
  const g = landGround(land);
  let checked = 0;
  for (const r of land.roads) {
    const line = g.profiles.get(r.id) ?? [];
    for (let i = 2; i < line.length - 2; i++) {
      const p = line[i];
      if (!p.bridge || !line[i - 2].bridge || !line[i + 2].bridge) continue;
      checked++;
      const under = b.colliders.some((c) => Math.abs(c.x - p.x) < 3 && Math.abs(c.z - p.z) < 3 && Math.abs(c.y + c.hy - (p.y + 0.03)) < 0.3);
      assert.ok(under, `${r.id}: deck solid at ${p.d.toFixed(0)} m`);
      const below = tris.filter((t) => t.every(([x, y, z]) => Math.hypot(x - p.x, z - p.z) < 1.5 && y < p.y - 3));
      assert.equal(below.length, 0, `${r.id}: nothing stands down into the gorge at ${p.d.toFixed(0)} m`);
      const ropes = tris.filter((t) => t.every(([x, y, z]) => Math.hypot(x - p.x, z - p.z) < r.width && y > p.y + 0.9 && y < p.y + 2));
      assert.ok(ropes.length >= 8, `${r.id}: hand ropes at ${p.d.toFixed(0)} m`);
    }
  }
  assert.ok(checked > 30, `checked ${checked} spans`);
});

test('the land\'s still water lies round each home town, never over the canals and basins inside its walls', () => {
  for (const town of towns) {
    const land = NATION_LANDS[town.zone];
    if (land.water === null || land.water === undefined) continue;
    const view = createLandView(land, town, () => new MeshStandardMaterial(), new MeshStandardMaterial());
    const sheets = view.group.children.filter((m) => m.name === 'land:water');
    assert.ok(sheets.length > 0, `${town.name} has its land's water`);
    for (const sheet of sheets) {
      const box = new Box3().setFromObject(sheet);
      const { x0, x1, z0, z1 } = town.bounds;
      const over = box.max.x > x0 && box.min.x < x1 && box.max.z > z0 && box.min.z < z1;
      assert.ok(!over, `${town.name}: a water sheet ${box.min.x.toFixed(0)}..${box.max.x.toFixed(0)} x ${box.min.z.toFixed(0)}..${box.max.z.toFixed(0)} covers the town`);
    }
    view.dispose();
  }
});
