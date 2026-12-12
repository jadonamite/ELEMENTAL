import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LAND_FIELDS, PLOT_SIZE, placementRefusal, plotSite, STRUCTURES, structurePlace,
} from '../../shared/src/economy/land.ts';
import { WorldBuilder } from '../src/world/builder.ts';
import { ASHFIELD, buildAshfield, plotFront, ROAD_HALF } from '../src/world/ashfield-ground.ts';
import { drawPlot, freePlotViews, plotKey, samplePlots } from '../src/world/plot-buildings.ts';
import { buildSindr } from '../src/world/sindr.ts';
import { FieldRoad, fieldUrl, townArrival } from '../src/travel/field-road.ts';
import {
  billLine, daysCovered, freePlots, gridCells, holderLine, plotForgeHere, plotNumber, plotUnderfoot, takenCells,
} from '../src/economy/land-lines.ts';

/** Whether (x, y, z) is inside any of the builder's box solids. */
function blocked(colliders, x, y, z) {
  return colliders.some((c) => {
    const dx = x - c.x, dz = z - c.z;
    const cos = Math.cos(-c.yaw), sin = Math.sin(-c.yaw);
    const lx = dx * cos + dz * sin, lz = -dx * sin + dz * cos;
    return !c.q && Math.abs(lx) <= c.hx && Math.abs(y - c.y) <= c.hy && Math.abs(lz) <= c.hz;
  });
}

const field = LAND_FIELDS.IGNIS;
const ground = (() => { const b = new WorldBuilder({ low: false }); buildAshfield(b); return b; })();

test('the Ashfield is walled, lit and dressed, and its road runs open from the gate to the far end', () => {
  assert.equal(ASHFIELD, field);
  // The road up the middle is clear at body height from the gate to the shrine end.
  for (let z = field.exit.z; z <= field.bounds.z1 - 8; z += 0.5) {
    assert.ok([-1, 0, 1].some((x) => !blocked(ground.colliders, x, 1, z)), `the road is open at z ${z}`);
  }
  // The entry, the exit and the surveyor's table can be stood at.
  for (const spot of [field.entry, field.exit]) assert.equal(blocked(ground.colliders, spot.x, 1, spot.z), false);
  const s = field.surveyor;
  assert.ok([[0.8, 0], [1.5, 0], [1.5, 1], [1.5, -1]].some(([dx, dz]) => !blocked(ground.colliders, s.x + dx, 1, s.z + dz)), 'one can stand at the surveyor');
  // The field's walls keep a traveller in.
  assert.ok(blocked(ground.colliders, field.bounds.x0, 1.5, 0), 'a west wall');
  assert.ok(blocked(ground.colliders, field.bounds.x1, 1.5, 0), 'an east wall');
  // Lights and fires, and Sindr's own pieces dress it.
  assert.ok(ground.fires.length >= 6);
  assert.ok(ground.emitters.length >= 10);
  assert.ok(ground.props.length > 10);
});

test('every plot can be walked onto from the road, and its ground is clear before anything is built', () => {
  for (const site of field.plots) {
    const front = plotFront(site);
    // The path from the road's kerb to the plot's front.
    const kerb = site.face > 0 ? -ROAD_HALF : ROAD_HALF;
    assert.ok(Math.sign(front) === Math.sign(site.x), `plot ${site.id}'s front is on its own side`);
    for (let x = Math.min(kerb, front); x <= Math.max(kerb, front); x += 0.5) {
      assert.equal(blocked(ground.colliders, x, 1, site.z), false, `the path to ${site.id} is open at x ${x}`);
    }
    // The plot's inner ground (a margin in from its edge, for corner stones and the number post).
    for (let dx = -5; dx <= 5; dx += 2.5) for (let dz = -5; dz <= 5; dz += 2.5) {
      assert.equal(blocked(ground.colliders, site.x + dx, 1, site.z + dz), false, `${site.id} is clear at (${dx}, ${dz})`);
    }
  }
});

test('every building in every look draws on its plot, inside the plot, and leaves its gate open', () => {
  const plots = samplePlots(field);
  assert.equal(plots.length, field.plots.length);
  const kinds = new Set(), states = new Set();
  for (const p of plots) {
    const site = plotSite(p.id);
    // The sample is a real settlement: each piece goes where the room would let it.
    const placed = [];
    for (const s of p.structures) {
      assert.equal(placementRefusal(placed, s.kind, s.i, s.j, s.turned), null, `${p.id} ${s.kind}`);
      placed.push(s);
      kinds.add(s.kind); states.add(s.state);
    }
    const b = new WorldBuilder({ low: false });
    let n = 0;
    drawPlot(b, p, () => ((n = (n * 9301 + 49297) % 233280) / 233280));
    if (p.structures.length === 0 && !p.held) assert.ok(b.colliders.length <= 1, 'a free plot is only its tag');
    const half = PLOT_SIZE / 2 + 0.6;
    for (const c of b.colliders) {
      assert.ok(Math.abs(c.x - site.x) <= half && Math.abs(c.z - site.z) <= half, `${p.id}'s solid at (${c.x.toFixed(1)}, ${c.z.toFixed(1)}) is on the plot`);
    }
    // A walled plot keeps a gate on its road side.
    if (p.structures.some((s) => s.kind === 'walls' && s.state !== 'ruined')) {
      const gateX = site.x + site.face * (PLOT_SIZE / 2);
      assert.equal(blocked(b.colliders, gateX, 1, site.z), false, `${p.id}'s gate is open`);
      assert.ok(blocked(b.colliders, site.x - site.face * (PLOT_SIZE / 2 - 0.4), 1, site.z), `${p.id}'s back wall stands`);
    }
    // A building that stands keeps one off its middle; a ruin can be walked through.
    for (const s of p.structures) {
      if (s.kind === 'walls' || s.kind === 'stall') continue;
      const at = structurePlace(site, s);
      if (s.state === 'ruined') assert.equal(blocked(b.colliders, at.x, 2.4, at.z), false, `${p.id}'s ruined ${s.kind} has no roof to stop one`);
    }
  }
  for (const k of Object.keys(STRUCTURES)) assert.ok(kinds.has(k), `the sample shows a ${k}`);
  for (const s of ['sound', 'worn', 'ruined']) assert.ok(states.has(s), `the sample shows a ${s} building`);
  // Held plots fly a banner; a forge burns.
  const forge = plots.find((p) => p.structures.some((s) => s.kind === 'forge' && s.state === 'sound'));
  const b = new WorldBuilder({ low: false });
  drawPlot(b, forge, Math.random);
  assert.ok(b.fires.length >= 1 && b.emitters.length >= 1);
});

test("a plot is drawn again only when its look changes", () => {
  const [p] = samplePlots(field);
  const same = { ...p, structures: p.structures.map((s) => ({ ...s })) };
  assert.equal(plotKey(p), plotKey(same));
  same.structures[0].state = 'worn';
  assert.notEqual(plotKey(p), plotKey(same));
  assert.notEqual(plotKey(p), plotKey({ ...p, listings: 0 }), 'a stall emptied shows its cover');
  assert.equal(plotKey({ ...p, listings: 3 }), plotKey({ ...p, listings: 1 }));
  const mine = { id: 'ignis_03', held: true, mark: 'x', guild: null, listings: 0, structures: [{ id: 'm', kind: 'mine', i: 2, j: 2, turned: false, state: 'sound', stock: 20 }] };
  assert.equal(plotKey(mine), plotKey({ ...mine, structures: [{ ...mine.structures[0], stock: 40 }] }), 'the shard heap stops growing at 12');
  assert.ok(freePlotViews(field).every((v) => !v.held && v.structures.length === 0));
});

test("Sindr's road post stands by the East Gate and leaves the road spot and the street open", () => {
  const b = new WorldBuilder({ low: false });
  buildSindr(b);
  assert.equal(blocked(b.colliders, field.road.x, 1, field.road.z), false, 'one can stand at the road post');
  const back = townArrival(field);
  assert.equal(blocked(b.colliders, back.x, 1, back.z), false, 'one comes back to an open spot');
  assert.ok(Math.abs(back.facing + Math.PI / 2) < 1e-9, 'facing back into town');
  assert.ok(b.colliders.some((c) => Math.hypot(c.x - 212.4, c.z + 7.5) < 0.6), 'the post itself is solid');
  for (let x = 200; x <= 222; x += 1) assert.equal(blocked(b.colliders, x, 1, 0), false, `Cinder Row is open at x ${x}`);
});

test('the field road walks out and back offline, and asks the room online', () => {
  const href = 'http://127.0.0.1:5173/?offline&view=1,2,3&arrive=coach';
  const out = new URL(fieldUrl('field', field, href, true));
  assert.equal(out.searchParams.get('zone'), 'ashfield');
  assert.equal(out.searchParams.has('arrive'), false);
  assert.equal(out.searchParams.has('view'), false);
  assert.ok(out.searchParams.has('skipIntro'));
  const back = new URL(fieldUrl('town', field, out.toString(), false));
  assert.equal(back.searchParams.has('zone'), false);
  assert.equal(back.searchParams.get('arrive'), 'field');

  let at = { x: field.road.x, z: field.road.z };
  const went = [], notices = [];
  const road = new FieldRoad({ end: 'town', position: () => at, notice: (m) => notices.push(m), free: () => true, go: (u) => went.push(u), href: () => href });
  const offer = road.contextOffer();
  assert.equal(offer.verb, 'Walk out to The Ashfield');
  offer.act();
  assert.equal(new URL(went[0]).searchParams.get('zone'), 'ashfield');
  assert.equal(road.contextOffer(), null, 'one walk at a time');
  at = { x: field.road.x + 10, z: field.road.z };
  const far = new FieldRoad({ end: 'town', position: () => at, notice() {}, free: () => true, go() {}, href: () => href });
  assert.equal(far.contextOffer(), null, 'nothing offered away from the post');

  const sent = [], handlers = {};
  const channel = { send: (t, m) => sent.push([t, m]), on: (t, fn) => { handlers[t] = fn; } };
  const fieldGone = [];
  const inField = new FieldRoad({ end: 'field', position: () => ({ x: field.exit.x, z: field.exit.z }), notice: (m) => notices.push(m), free: () => true, go: (u) => fieldGone.push(u), href: () => 'http://h/?zone=ashfield' });
  inField.goOnline(channel);
  assert.equal(inField.contextOffer().verb, 'Walk back to Sindr');
  inField.contextOffer().act();
  assert.deepEqual(sent, [['field_leave', {}]]);
  handlers.field_refused({ error: 'You cannot leave mid-fight' });
  assert.equal(notices.at(-1), 'You cannot leave mid-fight');
  handlers.field_depart({ zone: 'sindr' });
  assert.equal(new URL(fieldGone[0]).searchParams.get('arrive'), 'field');
});

test("the land window's lines: bills, the grid, free plots and the plot forge", () => {
  assert.equal(plotNumber('ignis_04'), 4);
  assert.equal(daysCovered(95, 20), 4);
  assert.equal(daysCovered(0, 0), Infinity);
  assert.equal(billLine(40, { tax: 10, upkeep: 10, total: 20 }), 'This plot costs 20 CHROMA a day (10 land tax, 10 upkeep). The purse pays for 2 days.');
  assert.match(billLine(5, { tax: 10, upkeep: 0, total: 10 }, 2), /^This plot costs 10 CHROMA a day in land tax\. The purse cannot pay tomorrow's bill\. The tax has gone unpaid 2 days running\.$/);
  const built = [{ kind: 'forge', i: 4, j: 0, turned: false }, { kind: 'walls', i: 0, j: 0, turned: false }];
  assert.equal(takenCells(built).size, 9);
  const rows = gridCells(built, 'dojo', false);
  assert.equal(rows.length, 7);
  assert.equal(rows[0][0].j, 6, 'the top row is the far side');
  assert.equal(rows[6][4].taken, 'forge');
  assert.equal(rows[6][0].fits, true, 'a dojo fits in the corner');
  assert.equal(rows[6][3].fits, false, 'but not over the forge');
  assert.equal(gridCells(built, 'walls', false).flat().some((c) => c.fits), false, 'walls are not placed on the grid');

  const plots = samplePlots(field);
  assert.deepEqual(freePlots(plots), ['ignis_07', 'ignis_10', 'ignis_12']);
  assert.equal(holderLine({ mark: 'Orrin', guild: 'Ember Oath' }), 'held by Ember Oath');
  assert.equal(holderLine({}), 'free');
  const site = plotSite('ignis_01');
  assert.equal(plotUnderfoot('ashfield', site.x, site.z), 'ignis_01');
  assert.equal(plotUnderfoot('ashfield', 0, site.z), null, 'the road is no plot');
  const forgeAt = structurePlace(site, plots[0].structures[0]);
  const here = plotForgeHere('ashfield', plots, new Set(['ignis_01']), { x: forgeAt.x + site.face * 2, z: forgeAt.z });
  assert.equal(here?.id, 'ignis_01_forge');
  assert.equal(here.name, 'Your forge');
  assert.equal(plotForgeHere('ashfield', plots, new Set(), { x: forgeAt.x, z: forgeAt.z }), null, 'not on a plot one does not work');
  const ruined = plots.find((p) => p.structures.some((s) => s.kind === 'forge' && s.state === 'ruined'));
  const rs = plotSite(ruined.id), rAt = structurePlace(rs, ruined.structures.find((s) => s.kind === 'forge'));
  assert.equal(plotForgeHere('ashfield', plots, new Set([ruined.id]), { x: rAt.x, z: rAt.z }), null, 'a ruined forge works nothing');
});
