import assert from 'node:assert/strict';
import test from 'node:test';
import { DIG_SQUARES, LEGACY_SINDR_ORIGIN } from '../../shared/src/index.ts';

function fakePage() {
  const el = () => ({ hidden: false, children: [], style: {}, dataset: {}, setAttribute() {}, append(...c) { this.children.push(...c); }, appendChild(c) { this.children.push(c); }, replaceChildren() { this.children = []; }, addEventListener() {}, remove() {}, getContext: () => null });
  globalThis.document = { createElement: el, body: { appendChild() {} }, querySelector: () => null, pointerLockElement: null };
  globalThis.window = { addEventListener() {}, removeEventListener() {} };
}

test('a map reads its way in plain words and draws its ground with the mark on it', async () => {
  fakePage();
  const { bearing, sketch, sampleMaps } = await import('../src/story/treasure-maps.ts');
  assert.equal(bearing({ x: 0, z: 0 }, { x: 0, z: -500 }), '500 m north');
  assert.equal(bearing({ x: 0, z: 0 }, { x: 2000, z: 2000 }), '2.8 km south-east');
  assert.equal(bearing({ x: 0, z: 0 }, { x: 2, z: 2 }), 'right here');
  const [m] = sampleMaps();
  const { shade, mark } = sketch(m, 16);
  assert.equal(shade.length, 256);
  assert.ok(shade.every((v) => v >= 0 && v <= 1));
  assert.deepEqual(mark, { i: Math.floor(m.spot.x / 8), j: Math.floor(m.spot.z / 8) });
});

test('inside a marked square the hero is offered a dig, and the room is asked to judge it', async () => {
  fakePage();
  const { TreasureMaps, sampleMaps } = await import('../src/story/treasure-maps.ts');
  const maps = sampleMaps();
  const s = DIG_SQUARES.find((x) => x.id === maps[0].square);
  let here = { x: s.cornerX + 10, z: s.cornerZ + 10 };
  const notices = [];
  const t = new TreasureMaps({ notice: (m) => notices.push(m), here: () => here }, maps);
  const hero = { x: here.x - LEGACY_SINDR_ORIGIN.x, y: 0, z: here.z - LEGACY_SINDR_ORIGIN.z };
  const offer = t.contextOffer(hero);
  assert.equal(offer.verb, 'Dig for the cache');
  offer.act();
  assert.match(notices.at(-1), /online/, 'offline there is no room to judge a dig');
  const sent = [], on = {};
  t.goOnline({ send: (type, m) => sent.push([type, m]), on: (type, fn) => { on[type] = fn; } });
  assert.deepEqual(sent.at(-1), ['maps', {}]);
  t.dig();
  assert.deepEqual(sent.at(-1), ['dig', {}]);
  on.dig_result({ ok: true, found: true, line: 'The spade strikes wood. The cache is yours.' });
  assert.equal(notices.at(-1), 'The spade strikes wood. The cache is yours.');
  on.maps({ maps: [] });
  assert.equal(t.contextOffer(hero), null, 'a spent map offers nothing');
  here = { x: 0, z: 0 };
  on.maps({ maps });
  assert.equal(t.contextOffer(hero), null, 'outside every square, nothing either');
  on.map_found({ maps, name: maps[0].name });
  assert.match(notices.at(-1), /Press M to read it/);
  // Buying a rumour goes through the room; its answer comes back to the board.
  const bought = t.buyRumour(3);
  assert.deepEqual(sent.at(-1), ['buy_rumour', { id: 3 }]);
  on.rumour_reply({ ok: true, rumour: { id: 3, read: { words: 'A rich caravan', at: 1, when: 'in 6 h 0 min' } } });
  assert.equal((await bought).id, 3);
  const refused = t.buyRumour(4);
  on.rumour_reply({ ok: false, error: 'Stand at the notice board' });
  await assert.rejects(refused, /Stand at the notice board/);
  t.dispose();
});
