import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildSindr } from '../src/world/sindr.ts';
import { buildWildLands } from '../src/world/wild-lands.ts';
import { coachCarriage } from '../src/world/coach-carriage.ts';
import { CoachRide, coachUrl } from '../src/travel/coach.ts';
import { speakerName } from '../src/ui/chat-box.ts';
import { COACH_STOPS, atCoach } from '../../shared/src/net/coach.js';

const sindr = (() => { const b = new WorldBuilder({ low: false }); buildSindr(b); buildWildLands(b); coachCarriage(b, 235, -5.2); return b; })();

function blocked(x, y, z, r = 0.35) {
  return sindr.colliders.some((c) => {
    if (c.q) return false;
    const dx = x - c.x, dz = z - c.z;
    const lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
    const lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
    return Math.abs(y - c.y) <= c.hy && Math.abs(lx) <= c.hx + r && Math.abs(lz) <= c.hz + r;
  });
}

test("Sindr's coach stop is open street inside the East Gate, with the coach on the road beyond it", () => {
  const stop = COACH_STOPS.sindr;
  assert.equal(blocked(stop.x, 1, stop.z), false, 'the stop is clear');
  assert.equal(blocked(stop.alight.x, 1, stop.alight.z), false, 'a rider steps down onto open street');
  assert.ok(stop.x < 225 && stop.alight.x < 225, 'both inside the gate watch line');
  assert.ok(atCoach('sindr', stop.alight.x, stop.alight.z), 'a rider who just stepped down stands at the stop');
  // The road out through the gate past the coach stays open.
  for (let x = stop.x; x <= 250; x += 0.5) assert.equal(blocked(x, 1, 0), false, `the road at x=${x}`);
  assert.ok(sindr.colliders.some((c) => Math.abs(c.x - 235.6) < 0.1 && Math.abs(c.z + 5.2) < 0.1 && c.hy >= 1.4), 'the coach stands on the road');
});

test('a coach ride reloads the page in the other town, at the stop', () => {
  const toCity = new URL(coachUrl('chromara', 'http://x.test/?town&zone=sindr', false));
  assert.equal(toCity.searchParams.get('zone'), 'chromara');
  assert.equal(toCity.searchParams.get('arrive'), 'coach');
  assert.equal(toCity.searchParams.has('skipIntro'), false, 'online the account resumes past the opening by itself');
  const home = new URL(coachUrl('sindr', 'http://x.test/?town&zone=chromara', true));
  assert.equal(home.searchParams.has('zone'), false);
  assert.equal(home.searchParams.has('town'), true);
  assert.equal(home.searchParams.has('skipIntro'), true, 'offline the film is not shown again');
});

test('the chat log names this player as You and anyone else as a traveller', () => {
  assert.equal(speakerName('abcd1234', 'abcd1234'), 'You');
  assert.equal(speakerName('wxyz9876', 'abcd1234'), 'Traveller wxyz');
});

test('the post coach runs between Sindr and each home town, and remembers a rider who left home', async () => {
  const { noteRide, ABROAD_KEY } = await import('../src/travel/coach.ts');
  const toKeld = new URL(coachUrl('keld', 'http://x.test/?town', true, 'sindr'));
  assert.equal(toKeld.searchParams.get('zone'), 'keld');
  assert.equal(toKeld.searchParams.has('skipIntro'), true);
  const fromHome = new URL(coachUrl('sindr', 'http://x.test/?town&zone=rauk&drawn=1', true, 'rauk'));
  assert.equal(fromHome.searchParams.has('zone'), false);
  assert.equal(fromHome.searchParams.get('drawn'), '1', 'the Draw is skipped');
  assert.equal(fromHome.searchParams.has('skipIntro'), false, 'the walk to the registrar is not');
  const store = new Map();
  const storage = { setItem: (k, v) => store.set(k, v), removeItem: (k) => store.delete(k) };
  noteRide('hjall', 'sindr', storage);
  assert.equal(store.get(ABROAD_KEY), '1');
  noteRide('sindr', 'chromara', storage);
  assert.equal(store.get(ABROAD_KEY), '1', 'still abroad in the capital');
  noteRide('sindr', 'hjall', storage);
  assert.equal(store.has(ABROAD_KEY), false, 'home again');
});

test('each home town keeps its arrival, master, stall keeper, arch and coach stop on open ground', async () => {
  const { buildHomeTown } = await import('../src/world/home-town-city.ts');
  const { HOME_TOWNS, homeAnchor } = await import('../../shared/src/world/home/hometowns.ts');
  for (const town of Object.values(HOME_TOWNS)) {
    const b = new WorldBuilder({ low: false });
    buildHomeTown(b, town);
    const clear = (x, z, label) => {
      const hit = b.colliders.find((c) => {
        if (c.q) return false;
        const dx = x - c.x, dz = z - c.z;
        const lx = dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw);
        const lz = dx * Math.sin(c.yaw) + dz * Math.cos(c.yaw);
        return Math.abs(1 - c.y) <= c.hy && Math.abs(lx) <= c.hx + 0.35 && Math.abs(lz) <= c.hz + 0.35;
      });
      assert.equal(hit, undefined, `${town.name}: ${label} at ${x},${z}`);
    };
    clear(town.spawn.x, town.spawn.z, 'the arrival');
    for (const id of ['master_post', 'east_arch', 'coach_stop']) {
      const a = homeAnchor(town, id);
      clear(a.x, a.z, id);
    }
    const stall = homeAnchor(town, 'stall_home');
    clear(stall.keeper.x, stall.keeper.z, 'the stall keeper');
    const stop = COACH_STOPS[town.zone];
    clear(stop.alight.x, stop.alight.z, 'the coach alight');
    // The way from the arrival to the coach stays walkable, along the town's own route.
    for (let i = 0; i < town.route.length - 1; i++) {
      const a = town.route[i], b2 = town.route[i + 1], n = Math.ceil(Math.hypot(b2.x - a.x, b2.z - a.z));
      for (let k = 0; k <= n; k++) clear(a.x + (b2.x - a.x) * k / n, a.z + (b2.z - a.z) * k / n, 'the way to the coach');
    }
  }
});

test('online, a coachman who asks for the fare from the wallet is paid there, and the rider boards again', async () => {
  const sent = [];
  const on = {};
  const paid = [];
  const notes = [];
  const ride = new CoachRide({
    town: 'chromara', routes: () => ['sindr'], position: () => COACH_STOPS.chromara, notice: (m) => notes.push(m),
    free: () => true, go: () => {}, href: () => 'http://x/', payFromWallet: async (n) => { paid.push(n); },
  });
  ride.goOnline({ send: (t, m) => sent.push([t, m]), on: (t, fn) => { on[t] = fn; } });
  ride.board('sindr');
  on.coach({ ok: false, error: 'The fare is 4 CHROMA', pay: 4 });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(paid, [4]);
  assert.deepEqual(sent, [['coach', { to: 'sindr' }], ['coach', { to: 'sindr' }]]);
  // A second refusal after paying is told to the rider, not paid again.
  on.coach({ ok: false, error: 'The fare is 4 CHROMA', pay: 4 });
  await new Promise((r) => setTimeout(r, 0));
  assert.deepEqual(paid, [4]);
  assert.equal(notes.at(-1), 'The fare is 4 CHROMA');
});

test('each home town plants street trees down its main street, in stall slots, with the middle left open', async () => {
  const { buildHomeTown } = await import('../src/world/home-town-city.ts');
  const { HOME_TOWNS } = await import('../../shared/src/world/home/hometowns.ts');
  for (const town of Object.values(HOME_TOWNS)) {
    const b = new WorldBuilder({ low: false });
    buildHomeTown(b, town);
    const main = town.streets[0], zc = (main.z0 + main.z1) / 2, half = (main.z1 - main.z0) / 2;
    const trees = b.plants.filter((p) => p.kind === 'ginkgo' && p.x > main.x0 && p.x < main.x1 && Math.abs(p.z - zc) < half);
    assert.ok(trees.length >= 6, `${town.name}: ${trees.length} street trees`);
    assert.ok(trees.some((t) => t.z < zc) && trees.some((t) => t.z > zc), `${town.name}: trees on both kerbs`);
    for (const t of trees) {
      // Each pit sits on the kerb line, and nothing of it reaches the middle 4 m of the street.
      const pit = b.colliders.find((c) => Math.abs(c.x - t.x) < 0.01 && Math.abs(c.z - t.z) < 0.01);
      assert.ok(pit, `${town.name}: the tree at ${t.x.toFixed(1)} stands in a pit`);
      assert.ok(Math.abs(t.z - zc) - pit.hz >= 2, `${town.name}: the pit at ${t.x.toFixed(1)} keeps the middle open`);
    }
  }
});
