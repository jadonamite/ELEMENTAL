import test from 'node:test';
import assert from 'node:assert/strict';
import { DIG_SQUARES, squareAt } from '../src/world/treasure.js';
import { AWAKENING_SHRINES, seasonShrine } from '../src/growth/awakening.js';
import { HOME_TOWNS } from '../src/world/home/hometowns.js';
import { LAND_FIELDS, fieldInTown, fieldOfZone, outlyingField, FIELD_ZONES, PLOT_SIZE } from '../src/economy/land.js';
import { landGround, landHeight, landMask, standHeight, inLand, BRIDGE_DROP } from '../src/world/home/nation-lands.js';
import { NATION_LANDS, NATION_SHRINES, nationEncounters, nationEncounterSpawns, nationEncounterNotice, nationShrineAt } from '../src/world/home/nation-world.js';
import { RoadEncounterDecider } from '../src/world/ignis/encounters.js';

const lands = Object.values(NATION_LANDS);

test('each home town stands in a land of its own, several kilometres across, with its settlements on level ground', () => {
  assert.deepEqual(Object.keys(NATION_LANDS).sort(), ['halda', 'naust', 'varda']);
  for (const land of lands) {
    const town = Object.values(HOME_TOWNS).find((t) => t.zone === land.zone)!;
    assert.equal(town.nation, land.nation);
    assert.ok(land.bounds.x1 - land.bounds.x0 >= 2500 && land.bounds.z1 - land.bounds.z0 >= 2000, `${land.name} is as broad as a nation`);
    assert.ok(land.settlements.length >= 6, `${land.name} has its villages, fort, shrine and ruins`);
    assert.equal(land.settlements.filter((s) => s.kind === 'shrine').length, 1, `${land.name} keeps one Vakna shrine`);
    // The town stands at 0 inside its walls.
    for (const [x, z] of [[0, 0], [town.spawn.x, town.spawn.z], [town.alight.x, town.alight.z]] as const) {
      assert.ok(Math.abs(landHeight(land, x, z)) < 0.05, `${town.name} is level at ${x},${z}`);
    }
    for (const s of land.settlements) {
      assert.ok(inLand(land, s.x, s.z), `${s.name} is inside ${land.name}`);
      const y = landHeight(land, s.x, s.z);
      for (let a = 0; a < 8; a++) {
        const r = s.radius * 0.8, x = s.x + Math.cos(a) * r, z = s.z + Math.sin(a) * r;
        assert.ok(Math.abs(landHeight(land, x, z) - y) < 0.6, `${s.name} is level`);
      }
      if (land.water !== null) assert.ok(y > land.water + 0.3, `${s.name} stands above the water`);
    }
  }
});

test('the roads are graded for walking, joined to the town and each other, and cross water and gorges on bridges', () => {
  for (const land of lands) {
    const g = landGround(land);
    for (const road of land.roads) {
      const line = g.profiles.get(road.id)!;
      assert.ok(line.length > 10, `${road.name} has a profile`);
      for (let k = 1; k < line.length; k++) {
        const a = line[k - 1]!, b = line[k]!;
        const rise = Math.abs(b.y - a.y) / Math.max(0.1, b.d - a.d);
        assert.ok(rise < 0.2, `${road.name} climbs ${rise.toFixed(2)} at ${b.x.toFixed(0)},${b.z.toFixed(0)}`);
        if (!b.bridge) assert.ok(Math.abs(standHeight(land, b.x, b.z) - b.y) < BRIDGE_DROP + 0.2, `${road.name} runs on its ground at ${b.x.toFixed(0)},${b.z.toFixed(0)}`);
        else assert.ok(standHeight(land, b.x, b.z) >= b.y - 0.05, `${road.name}'s bridge deck carries a body at ${b.x.toFixed(0)},${b.z.toFixed(0)}`);
      }
    }
    assert.ok(land.roads.some((r) => [...g.profiles.get(r.id)!].some((s) => s.bridge)), `${land.name} has bridges`);
  }
});

test('each land has its beasts (river serpents in the delta, hounds elsewhere), and robbers and deserters by the roads', () => {
  for (const land of lands) {
    const spots = nationEncounters(land);
    const beast = land.nation === 'AQUES' ? 'serpent' : 'hounds';
    assert.ok(spots.filter((s) => s.kind === beast).length >= 3, `${land.name} has ${beast}`);
    assert.ok(spots.some((s) => s.kind === 'robber') && spots.some((s) => s.kind === 'deserter'));
    for (const spot of spots) {
      assert.ok(inLand(land, spot.x, spot.z));
      const foes = nationEncounterSpawns(land, spot);
      if (spot.kind === 'serpent') {
        assert.equal(foes.length, 1, `${spot.id} has its serpent`);
        assert.ok(landHeight(land, foes[0]!.x, foes[0]!.z) <= land.water! - 1, `${spot.id} rises from deep water`);
        assert.ok(Math.hypot(foes[0]!.x - spot.x, foes[0]!.z - spot.z) <= 22, `${spot.id} is by the bank`);
      } else assert.ok(foes.length >= 2, `${spot.id} has its foes`);
      assert.match(nationEncounterNotice(spot), /\.$/);
    }
    const first = spots.find((s) => s.kind === beast)!;
    if (beast === 'hounds') assert.match(nationEncounterNotice(first), new RegExp(first.wild.houndName!));
    else assert.match(nationEncounterNotice(first), /river serpent/);
    const decider = new RoadEncounterDecider(spots, (s) => nationEncounterSpawns(land, s as typeof first), (s) => nationEncounterNotice(s as typeof first));
    const met = decider.evaluate(10, first.x, first.z, 1, false, 'always');
    assert.equal(met?.spot.id, first.id);
    assert.equal(decider.evaluate(11, first.x, first.z, 1, false, 'always'), null, 'met once until the traveller has gone and come back');
  }
});

test("each land's Vakna shrine joins the season's round, and a Hush kneels at it in the town's metres", () => {
  assert.equal(NATION_SHRINES.length, 3);
  for (const s of NATION_SHRINES) {
    assert.ok(AWAKENING_SHRINES.some((a) => a.id === s.id && a.zone === s.zone));
    assert.equal(nationShrineAt(s.zone, s.x + 2, s.z - 2, 6)?.id, s.id);
    assert.equal(nationShrineAt('varda' === s.zone ? 'halda' : 'varda', s.x, s.z, 6)?.id ?? null, null, 'a shrine is only in its own land');
  }
  const picks = new Set<string>();
  for (let season = 0; season < 2000; season++) picks.add(seasonShrine(season));
  for (const s of NATION_SHRINES) assert.ok(picks.has(s.id), `${s.name} has its seasons`);
});

test("caches lie in each land's squares: dry, gentle, clear of roads, rivers, gorges and settlements", () => {
  for (const land of lands) {
    const squares = DIG_SQUARES.filter((s) => s.zone === land.zone);
    assert.ok(squares.length >= 3, `${land.name} has squares`);
    for (const s of squares) {
      assert.equal(s.size & (s.size - 1), 0);
      let lo = Infinity, hi = -Infinity;
      for (let i = 0; i <= 16; i++) for (let j = 0; j <= 16; j++) {
        const x = s.cornerX + (i * s.size) / 16, z = s.cornerZ + (j * s.size) / 16;
        const h = landHeight(land, x, z);
        lo = Math.min(lo, h); hi = Math.max(hi, h);
        assert.ok(inLand(land, x, z), `${s.id} is in the land`);
        for (const kind of ['road', 'cut', 'pad'] as const) assert.ok(landMask(land, kind, x, z) < 0.3, `${s.id} keeps off the ${kind} at ${x},${z}`);
        if (land.water !== null) assert.ok(h > land.water + 0.1, `${s.id} is dry at ${x},${z}`);
        for (let k = 0; k < 2; k++) {
          const d = 4, dx = landHeight(land, x + d, z) - landHeight(land, x - d, z), dz = landHeight(land, x, z + d) - landHeight(land, x, z - d);
          assert.ok(Math.hypot(dx, dz) / (2 * d) < 0.35, `${s.id} is walkable at ${x},${z}`);
        }
      }
      assert.ok(hi - lo < 14, `${s.id} is gentle ground`);
      assert.equal(squareAt(s.cornerX + 5, s.cornerZ + 5, land.zone)?.id, s.id);
      assert.equal(squareAt(s.cornerX + 5, s.cornerZ + 5), null, 'IGNIS metres find no home-land square');
    }
  }
});

test("each home town's field of plots lies in its own land outside a gate, level, and clear of the roads", () => {
  for (const land of lands) {
    const field = Object.values(LAND_FIELDS).find((f) => f!.town === land.zone)!;
    assert.ok(field && fieldInTown(field), `${land.name} has its field in the town's own zone`);
    assert.equal(fieldOfZone(land.zone), field);
    assert.equal(outlyingField(land.zone), null);
    assert.ok(!FIELD_ZONES.includes(land.zone));
    for (const p of field.plots) {
      assert.ok(Math.abs(landHeight(land, p.x, p.z)) < 0.05, `${p.id} is level`);
      for (const r of land.roads) assert.ok(landMask(land, 'road', p.x, p.z) < 0.05, `${p.id} keeps off ${r.name}`);
      const half = PLOT_SIZE / 2;
      assert.ok(inLand(land, p.x - half, p.z - half) && inLand(land, p.x + half, p.z + half));
    }
  }
});
