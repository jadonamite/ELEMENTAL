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

test('a map and a rumour on chain are read from the wallet, never sent by the server', async () => {
  fakePage();
  const { TreasureMaps, sampleMaps, sketch, chainRumourRead } = await import('../src/story/treasure-maps.ts');
  const [plain] = sampleMaps();
  assert.equal(sketch({ ...plain, spot: null }, 16).mark, null, 'a sealed map draws no mark');
  const reads = [], buys = [];
  const chain = {
    readMapSpot: async (cacheId) => { reads.push(cacheId); return { x: 12, z: 34 }; },
    buyRumour: async (id) => { buys.push(id); return { kind: 1, target: 0, at: Date.now() + 3_600_000 }; },
  };
  const t = new TreasureMaps({ notice: () => {}, here: () => null, chain: async () => chain }, []);
  const sent = [], on = {};
  t.goOnline({ send: (type, m) => sent.push([type, m]), on: (type, fn) => { on[type] = fn; } });
  on.maps({ maps: [{ ...plain, id: 7, cacheId: 70, spot: null, onChain: true }, { ...plain, id: 8, cacheId: 80, spot: null, onChain: true, pending: true }] });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(reads, [70], 'a map still being sealed is not read yet');
  assert.deepEqual(t.maps[0].spot, { x: 12, z: 34 });
  on.maps({ maps: [{ ...plain, id: 7, cacheId: 70, spot: null, onChain: true }] });
  assert.deepEqual(t.maps[0].spot, { x: 12, z: 34 }, 'a spot read once is kept');
  assert.deepEqual(reads, [70]);
  // The board lists a rumour on chain: paying for it goes to the wallet, not the room.
  const board = t.board(async () => ({ sealed: [{ id: 5, seal: 's', sealedAt: 0, price: 25, read: null, onChain: true }], opened: [], pinnedMaps: 0 }));
  await board.read();
  const before = sent.length;
  const bought = await board.buy(5);
  assert.equal(sent.length, before, 'nothing went through the room');
  assert.deepEqual(buys, [5]);
  assert.match(bought.read.words, /caravan|firestorm|coin/);
  const again = await board.read();
  assert.equal(again.sealed[0].read.words, bought.read.words, 'the board shows what this wallet read');
  assert.throws(() => chainRumourRead({ kind: 99, target: 0, at: 0 }, 0), /nothing the board knows/);
  // A dig on chain is answered now and again when the verdict is proven.
  t.dig();
  on.dig_result({ ok: true, pending: true, onChain: true, line: 'You dig.' });
  on.dig_result({ ok: true, found: true, onChain: true, line: 'The cache is yours.' });
  t.dispose();
});

test('Dari draws a map to order at her stall, through the room', async () => {
  fakePage();
  const { TreasureMaps } = await import('../src/story/treasure-maps.ts');
  const t = new TreasureMaps({ notice: () => {}, here: () => null }, []);
  await assert.rejects(t.buyMap(), /online/);
  const sent = [], on = {};
  t.goOnline({ send: (type, m) => sent.push([type, m]), on: (type, fn) => { on[type] = fn; } });
  const s = t.surveyor();
  assert.equal(s.stall, 'sindr_packs');
  const bought = s.buy();
  assert.deepEqual(sent.at(-1), ['buy_map', {}]);
  on.map_bought({ ok: true, name: 'The Cinder Flats' });
  assert.match(await bought, /The Cinder Flats\. Press M/);
  const refused = s.buy();
  on.map_bought({ ok: false, error: 'Come back tomorrow' });
  await assert.rejects(refused, /tomorrow/);
  t.dispose();
});

test('a map is handed to the player beside the hero; a map under wax goes through the wallet first', async () => {
  fakePage();
  const { TreasureMaps } = await import('../src/story/treasure-maps.ts');
  const notices = [], handed = [];
  const chain = { readMapSpot: async () => ({ x: 1, z: 1 }), buyRumour: async () => ({}), handMap: async (id, to) => { handed.push([id, to]); } };
  const t = new TreasureMaps({ notice: (m) => notices.push(m), here: () => null, chain: async () => chain, nearby: () => ({ id: 'sess-b', name: 'sess-b' }) }, []);
  const sent = [], on = {};
  t.goOnline({ send: (type, m) => sent.push([type, m]), on: (type, fn) => { on[type] = fn; } });
  t.handOn(3, { id: 'sess-b', name: 'Ardo' });
  assert.deepEqual(sent.at(-1), ['map_hand', { map: 3, with: 'sess-b' }]);
  on.map_handed({ ok: true, name: 'The Cinder Flats' });
  assert.match(notices.at(-1), /You hand the map over: The Cinder Flats/);
  t.handOn(4, { id: 'sess-b', name: 'Ardo' });
  on.map_handed({ ok: true, map: 4, with: 'sess-b', name: 'Ashen Rise', sign: { mapId: 4, to: '0xB' } });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(handed, [[4, '0xB']]);
  assert.deepEqual(sent.at(-1), ['map_hand_sealed', { map: 4, with: 'sess-b' }]);
  on.map_handed({ ok: false, error: 'They carry 3 maps already' });
  assert.match(notices.at(-1), /3 maps already/);
  on.map_given({ name: 'Ashen Rise', from: 'sess-a-long-id' });
  assert.match(notices.at(-1), /beside you hands you a map: Ashen Rise\. Press M/);
  t.dispose();
});

test('a map warns when its ink is fading, in its last three days', async () => {
  fakePage();
  const { fadeWords } = await import('../src/story/treasure-maps.ts');
  const day = 24 * 60 * 60 * 1000;
  assert.equal(fadeWords(undefined, 0), null);
  assert.equal(fadeWords(10 * day, 0), null);
  assert.match(fadeWords(2.5 * day, 0), /within 3 days/);
  assert.match(fadeWords(0.5 * day, 0), /today/);
  assert.match(fadeWords(0, 1), /all but gone/);
});
