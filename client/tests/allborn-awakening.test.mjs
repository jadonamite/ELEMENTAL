import assert from 'node:assert/strict';
import test from 'node:test';
import { ALLBORN_RECORDS, ALLBORN_STATUE } from '../../shared/src/story/allborn.ts';
import { AWAKENING, LEGACY_SINDR_ORIGIN, SHRINES, seasonOf, seasonShrine } from '../../shared/src/index.ts';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSindr, sindrGround } from '../src/world/sindr.ts';
import { buildChromara } from '../src/world/chromara-city.ts';
import { buildHomeTown } from '../src/world/home-town-city.ts';
import { homeTownByZone } from '../../shared/src/world/home/hometowns.ts';
import { AllbornTrail, READ_REACH, recordHere } from '../src/story/allborn-trail.ts';
import { AwakeningShrine, chanceWords, shrineAt } from '../src/story/awakening-shrine.ts';
import { studentLine } from '../src/story/master-post.ts';

function blocked(colliders, x, y, z) {
  return colliders.some((c) => {
    const dx = x - c.x, dz = z - c.z;
    const cos = Math.cos(-c.yaw), sin = Math.sin(-c.yaw);
    const lx = dx * cos + dz * sin, lz = -dx * sin + dz * cos;
    return !c.q && Math.abs(lx) <= c.hx && Math.abs(y - c.y) <= c.hy && Math.abs(lz) <= c.hz;
  });
}

const sindr = (() => { const b = new WorldBuilder({ low: false }); const areas = buildSindr(b); return { b, ground: sindrGround(areas, true) }; })();
const chromara = (() => { const b = new WorldBuilder({ low: false }); buildChromara(b); return b; })();
const homes = Object.fromEntries(['varda', 'halda', 'naust'].map((zone) => {
  const b = new WorldBuilder({ low: false }); buildHomeTown(b, homeTownByZone(zone)); return [zone, b];
}));

/** A stand-in for the reading card, which needs a page. */
function panel() {
  return { isOpen: false, shown: [], show(at, title, kind, text, foot, actions = []) { this.isOpen = true; this.shown.push({ at, title, kind, text, foot, actions }); }, close() { this.isOpen = false; } };
}

test('every record of the Allborn stands in its town, solid, on the ground, with a reader\'s spot open before it', () => {
  for (const r of ALLBORN_RECORDS) {
    const b = r.town === 'sindr' ? sindr.b : r.town === 'chromara' ? chromara : homes[r.town];
    if (r.town === 'sindr') assert.ok(Math.abs(sindr.ground.floorAt(r.x, r.z) - r.y) < 0.05, `${r.id} sits on Sindr's ground`);
    assert.ok(blocked(b.colliders, r.x, r.y + 0.6, r.z), `${r.id} is solid`);
    const fx = r.x + Math.sin(r.facing) * 1.8, fz = r.z + Math.cos(r.facing) * 1.8;
    assert.equal(blocked(b.colliders, fx, r.y + 1, fz), false, `one can stand before ${r.id}`);
    assert.ok(Math.hypot(fx - r.x, fz - r.z) <= READ_REACH);
    assert.equal(recordHere(r.town, { x: fx, z: fz })?.id, r.id);
  }
  assert.equal(recordHere('sindr', { x: 300, z: 300 }), null);
  assert.equal(new Set(ALLBORN_RECORDS.map((r) => r.town)).size, 5, 'the trail runs through Sindr, Chromara and the three home towns');
});

test('reading the trail keeps each record once, and the seal answers with the tally', () => {
  const p = panel(), notices = [];
  const trail = new AllbornTrail({ town: 'chromara', panel: p, notice: (m) => notices.push(m), server: null });
  const arch = ALLBORN_RECORDS.find((r) => r.id === 'chromara_arch');
  const offer = trail.contextOffer({ x: arch.x + Math.sin(arch.facing) * 1.8, z: arch.z + Math.cos(arch.facing) * 1.8 });
  assert.equal(offer.verb, 'Read the plaque');
  offer.act();
  assert.equal(p.shown.at(-1).title, arch.title);
  assert.match(p.shown.at(-1).foot, new RegExp(`1 of ${ALLBORN_RECORDS.length}`));
  assert.equal(notices.length, 1);
  p.close();
  trail.read(arch);
  assert.equal(notices.length, 1, 'reading it again is no news');
  p.close();
  const seal = trail.contextOffer({ x: ALLBORN_STATUE.x, z: ALLBORN_STATUE.z - 4 });
  assert.equal(seal.verb, 'Lay a hand on the seal');
  seal.act();
  assert.match(p.shown.at(-1).text, /1 of the records/);
  p.close();
  for (const r of ALLBORN_RECORDS) trail.read(r);
  p.close();
  trail.touchSeal();
  assert.match(p.shown.at(-1).text, /Ten records, ten different people.*The seal stays shut/);
  // With the card open, nothing else is offered.
  assert.equal(trail.contextOffer({ x: ALLBORN_STATUE.x, z: ALLBORN_STATUE.z }), null);
});

test('a Hush at a shrine kneels; the room gives the terms, burns on their word, and a Vakna rises', () => {
  const s = SHRINES[0];
  const scene = { x: s.x - LEGACY_SINDR_ORIGIN.x + 1, z: s.z - LEGACY_SINDR_ORIGIN.z };
  assert.equal(shrineAt(scene)?.id, s.id);
  assert.equal(shrineAt({ x: scene.x + 50, z: scene.z }), null);
  assert.equal(chanceWords(0.005), '1 in 200');

  const p = panel(), notices = [], woke = [];
  let hush = true;
  const shrine = new AwakeningShrine({ panel: p, notice: (m) => notices.push(m), hush: () => hush, awakened: (el) => woke.push(el) });
  shrine.update(scene);
  // Offline the shrine only tells the rule.
  shrine.contextOffer().act();
  assert.match(p.shown.at(-1).text, new RegExp(`burns ${AWAKENING.burn} CHROMA`));
  p.close();

  const sent = [], on = {};
  shrine.goOnline({ send: (t, m) => sent.push([t, m]), on: (t, fn) => { on[t] = fn; } });
  shrine.contextOffer().act();
  assert.deepEqual(sent.at(-1), ['awaken_terms', {}]);
  on.awaken_terms({ season: 3, shrine: s.id, shrineName: s.name, nextSeasonAt: 0, burn: 300, chance: 0.005, refusal: null, vakna: false, line: null });
  const burn = p.shown.at(-1).actions[0];
  assert.equal(burn.label, 'Burn 300 and try');
  burn.act();
  assert.deepEqual(sent.at(-1), ['awaken', {}]);
  on.awaken_reply({ ok: true, awakened: true, element: 'TERRA', burned: 300 });
  assert.equal(p.shown.at(-1).title, 'You awaken');
  assert.deepEqual(woke, ['TERRA']);
  // A refusal is told in the shrine's words.
  p.close();
  on.awaken_reply({ ok: false, error: 'You have tried once this season' });
  assert.equal(notices.at(-1), 'You have tried once this season');
  // A Shaper, or a Vakna, is offered nothing.
  hush = false;
  shrine.update(scene);
  assert.equal(shrine.contextOffer(), null);
  assert.ok(SHRINES.some((x) => x.id === seasonShrine(seasonOf(Date.now()))));
});

test('the master tells how many train under him', () => {
  assert.equal(studentLine('Master Brandr', 1, true), " You are Master Brandr's only student this fortnight.");
  assert.equal(studentLine('Master Brandr', 0, false), " You are Master Brandr's only student this fortnight.");
  assert.equal(studentLine('Master Brandr', 2, true), ' 1 other trains under Master Brandr this fortnight; the fee follows the crowd.');
  assert.equal(studentLine('Master Brandr', 4, false), ' 4 others train under Master Brandr this fortnight; the fee follows the crowd.');
});
