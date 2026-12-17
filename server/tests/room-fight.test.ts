import test from 'node:test';
import assert from 'node:assert/strict';
import RAPIER from '@dimforge/rapier3d-compat';
import { DEFAULT_TIMINGS, type RobberEvent, type TimedRobberEvent, type Vec3 } from '@elements/shared/fight-sim';
import { isHomeZone, LEGACY_SINDR_ORIGIN, regionFor, toGlobal, wildEncounters, worldGround } from '@elements/shared';
import { networkPosition } from '../src/net/coordinates.js';
import { ZoneWorld, type WorldEvent } from '../src/net/world.js';
import { RoomShape } from '../src/net/world-shape.js';
import { ServerEnemy } from '../src/net/enemies.js';
import { NavTiles } from '../src/net/nav-tiles.js';
import type { BeastBody } from '../src/net/beast-body.js';

/**
 * Stage 4's proof: the room runs the shared fight for people, on Sindr's own solid world. A robber sent at a player
 * across a wall stops at the wall and never strikes through it; in the open its blow lands on the moment the timing
 * table gives its swing.
 */

/** A spot in Sindr's street (as in nav-tiles.test.ts), where the robber's blows are timed in the open. */
const SPOT = { x: 120.6, z: 0 };
/** A house north of the street: its east wall runs along x = 118 from z = 15 to 28, its west wall along x = 108. */
const BEFORE = { x: 124, z: 21.5 };
const BEHIND = { x: 103.5, z: 21.5 };
const STEP = 1 / 60;

/** The IGNIS region room holding Sindr's street, where players online walk it, and a Sindr point in its metres. */
const REGION = regionFor(toGlobal({ x: SPOT.x, y: 0, z: SPOT.z }, LEGACY_SINDR_ORIGIN)).id;
const inRegion = (p: { x: number; z: number }): { x: number; z: number } => {
  const at = networkPosition(REGION, toGlobal({ x: p.x, y: 0, z: p.z }, LEGACY_SINDR_ORIGIN));
  return { x: at.x, z: at.z };
};

async function sindr(points: { x: number; z: number }[], zone = 'sindr') {
  // A seeded roll, so the robber picks among its swings as in a room, the same way every run.
  let seed = 7;
  const world = new ZoneWorld(zone, () => (seed = (seed * 16807) % 2147483647) / 2147483647);
  world.enemies.clear();
  world.fight.expectShape();
  const shape = (await RoomShape.forZone(zone, undefined, world.fight.world))!;
  world.fight.attachShape(shape);
  await shape.settle(points);
  const top = zone === 'sindr' || isHomeZone(zone) ? 30 : 30 + LEGACY_SINDR_ORIGIN.y - regionFor(toGlobal({ x: SPOT.x, y: 0, z: SPOT.z }, LEGACY_SINDR_ORIGIN)).origin.y;
  const floor = (x: number, z: number): number =>
    top - world.fight.world.castRay(new RAPIER.Ray({ x, y: top, z }, { x: 0, y: -1, z: 0 }), 60, true)!.timeOfImpact;
  /** True when a chest-high line from a to b meets nothing solid. */
  const clear = (a: Vec3, b: Vec3): boolean => {
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    if (d < 1e-6) return true;
    const y = Math.max(a.y, b.y) + 1.2;
    return world.fight.world.castRay(new RAPIER.Ray({ x: a.x, y, z: a.z }, { x: (b.x - a.x) / d, y: 0, z: (b.z - a.z) / d }), d, true, RAPIER.QueryFilterFlags.ONLY_FIXED) === null;
  };
  /** True when a body's middle, chest high at this point, is inside a wall (people's own bodies aside). */
  const solid = (at: Vec3): boolean => world.fight.world.intersectionWithShape(
    { x: at.x, y: at.y + 1.2, z: at.z }, { x: 0, y: 0, z: 0, w: 1 }, new RAPIER.Ball(0.2), RAPIER.QueryFilterFlags.ONLY_FIXED) !== null;
  return { world, shape, floor, clear, solid };
}

/** A player standing still at a point; the robbers' blows reach them as in a room. */
function hero(world: ZoneWorld, at: Vec3) {
  const p = world.join('hero', { accountId: 'hero', role: 'Shaper', element: 'IGNIS', tier: 5 }, 0);
  p.x = at.x; p.y = at.y; p.z = at.z;
  return p;
}

const timedEvents = (events: WorldEvent[]): TimedRobberEvent[] =>
  events.flatMap(e => e.type === 'fight' ? e.ev : []);
const fightEvents = (events: WorldEvent[]): RobberEvent[] => timedEvents(events).map(e => e.ev);

test('a robber sent at a player behind a house stops at the house\'s wall and never strikes through it', async t => {
  const { world, floor, clear, solid } = await sindr([BEFORE, { x: 113, z: 21.5 }, BEHIND]);
  try {
    const target = { x: BEHIND.x, y: floor(BEHIND.x, BEHIND.z), z: BEHIND.z };
    const start = { x: BEFORE.x, y: floor(BEFORE.x, BEFORE.z), z: BEFORE.z };
    assert.equal(clear(start, target), false, 'a wall stands on the straight line');
    const p = hero(world, target);
    // No walk map here: the robber walks the straight line, as it would if the map were missing.
    const robber = world.person({ id: 'robber_wall', kind: 'robber', x: start.x, z: start.z });
    robber.target = p.id;
    let hurt = 0, blocked = 0, nearest = Infinity;
    const track: Vec3[] = [];
    for (let now = 0; now < 8; now += STEP) {
      const events = world.step(STEP, now);
      hurt += events.filter(e => e.type === 'hurt').length;
      blocked += fightEvents(events).filter(e => e.type === 'blocked').length;
      nearest = Math.min(nearest, Math.hypot(robber.x - target.x, robber.z - target.z));
      track.push({ x: robber.x, y: robber.y, z: robber.z });
    }
    // It walked up to the wall...
    assert.ok(Math.hypot(robber.x - start.x, robber.z - start.z) > 2, `it set off (${robber.x.toFixed(1)}, ${robber.z.toFixed(1)})`);
    // ...and stayed on its own side: no step of its walk passed through anything solid, and the house still stands
    // between them.
    // ...and stayed on its own side: at no step was it inside anything solid, and the house still stands between them.
    for (const at of track) assert.equal(solid(at), false, `inside a wall at (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    const last = track.at(-1)!;
    t.diagnostic(`set off at x ${start.x}, the player at x ${target.x}; after 8 s it stands at x ${last.x.toFixed(2)} (the wall's face is x 118), ${nearest.toFixed(1)} m from the player, struck them ${hurt} times`);
    assert.equal(clear(last, target), false, 'the house is still between them');
    // For its last two seconds it is pressed to the east wall: it sways along it, as it would round a player, but
    // gets no nearer than the wall's face.
    for (const at of track.slice(-120)) {
      assert.ok(at.x > 118 && at.x < 118.5, `against the east wall (x ${at.x.toFixed(2)})`);
      assert.ok(at.z > 16 && at.z < 27, `beside the wall, not round its end (z ${at.z.toFixed(2)})`);
    }
    assert.equal(hurt, 0, `no blow reached the player (blocked swings: ${blocked}, nearest ${nearest.toFixed(2)} m)`);
  } finally { world.dispose(); }
});

test("online, in the region room that holds Sindr, the same house's wall stops the robber", async t => {
  const before = inRegion(BEFORE), behind = inRegion(BEHIND);
  const { world, floor, clear, solid } = await sindr([before, inRegion({ x: 113, z: 21.5 }), behind], REGION);
  try {
    const target = { x: behind.x, y: floor(behind.x, behind.z), z: behind.z };
    const start = { x: before.x, y: floor(before.x, before.z), z: before.z };
    assert.equal(clear(start, target), false, "the house stands on the straight line, as in Sindr's room");
    const p = hero(world, target);
    const robber = world.person({ id: 'robber_region_wall', kind: 'robber', x: start.x, y: start.y, z: start.z });
    robber.target = p.id;
    let hurt = 0;
    const track: Vec3[] = [];
    for (let now = 0; now < 8; now += STEP) {
      hurt += world.step(STEP, now).filter(e => e.type === 'hurt').length;
      track.push({ x: robber.x, y: robber.y, z: robber.z });
    }
    const last = track.at(-1)!, face = inRegion({ x: 118, z: 0 }).x;
    t.diagnostic(`region ${REGION}: the wall's face is x ${face.toFixed(2)}; after 8 s the robber stands at x ${last.x.toFixed(2)}`);
    assert.ok(Math.hypot(last.x - start.x, last.z - start.z) > 2, 'it set off');
    for (const at of track) assert.equal(solid(at), false, `inside a wall at (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    assert.ok(last.x > face && last.x < face + 0.5, `pressed to the wall's face (x ${last.x.toFixed(2)})`);
    assert.equal(clear(last, target), false, 'the house is still between them');
    assert.equal(hurt, 0, 'no blow reached the player through the wall');
  } finally { world.dispose(); }
});

test("in Keld's room the town wall stops a robber sent at a player beyond it, as the browser's wall stops the hero", async t => {
  // Inside the town by the east wall, and outside it, north of the Harbor Gate: the wall (x 92 to 95) stands between.
  const inside = { x: 80, z: 30 }, outside = { x: 100, z: 30 };
  const { world, floor, clear, solid } = await sindr([inside, outside], 'keld');
  try {
    const start = { x: inside.x, y: floor(inside.x, inside.z), z: inside.z };
    const target = { x: outside.x, y: floor(outside.x, outside.z), z: outside.z };
    assert.equal(clear(start, target), false, 'the town wall stands on the straight line');
    const p = hero(world, target);
    const robber = world.person({ id: 'robber_keld_wall', kind: 'robber', x: start.x, y: start.y, z: start.z });
    robber.target = p.id;
    let hurt = 0;
    const track: Vec3[] = [];
    for (let now = 0; now < 8; now += STEP) {
      hurt += world.step(STEP, now).filter(e => e.type === 'hurt').length;
      track.push({ x: robber.x, y: robber.y, z: robber.z });
    }
    const last = track.at(-1)!, face = 92;
    t.diagnostic(`the wall's inner face is x ${face}; after 8 s the robber stands at x ${last.x.toFixed(2)}, y ${last.y.toFixed(2)}`);
    assert.ok(last.x - start.x > 5, 'it set off toward the wall');
    for (const at of track) assert.equal(solid(at), false, `inside a wall at (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    assert.ok(last.x < face && last.x > face - 0.6, `pressed to the wall's face (x ${last.x.toFixed(2)})`);
    assert.ok(Math.abs(last.y - start.y) < 0.2, `on the town's floor (y ${last.y.toFixed(2)})`);
    assert.equal(hurt, 0, 'no blow reached the player through the wall');
  } finally { world.dispose(); }
});

test('in the open a robber\'s blow lands on the moment the timing table gives its swing', async t => {
  const { world, floor } = await sindr([SPOT]);
  try {
    const at = { x: SPOT.x, y: floor(SPOT.x, SPOT.z), z: SPOT.z };
    const p = hero(world, at);
    const robber = world.person({ id: 'robber_open', kind: 'robber', x: at.x, z: at.z + 3 });
    robber.target = p.id;
    const table = DEFAULT_TIMINGS.kinds.robber!;
    const swings: { at: number; landsAt: number; clip: string }[] = [];
    const lands: number[] = [];
    for (let now = 0; now < 30 && lands.length < 5; now += STEP) {
      const events = world.step(STEP, now);
      for (const { t: when, ev: e } of timedEvents(events)) {
        if (e.type !== 'swing') continue;
        assert.equal(when, now, 'the swing carries the moment it began');
        // The swing the room tells the browsers is the table's, to the hundredth of a millisecond.
        const row = table.swings.find(s => s.clip === e.clip);
        assert.ok(row, `the table has ${e.clip}`);
        assert.equal(e.landsAt, row.landsAt, `${e.clip} lands at the table's moment`);
        assert.equal(e.length, row.seconds, `${e.clip} lasts the table's length`);
        swings.push({ at: when, landsAt: e.landsAt, clip: e.clip });
      }
      if (events.some(e => e.type === 'hurt' && e.to === p.id)) lands.push(now);
      p.hp = p.maxHp;
    }
    assert.ok(lands.length >= 5, `five blows landed (${lands.length})`);
    for (const landed of lands) {
      const swing = swings.filter(s => s.at < landed).at(-1)!;
      t.diagnostic(`${swing.clip}: landed ${(landed - swing.at).toFixed(4)} s after the swing began; the table says ${swing.landsAt}`);
      // The blow lands within one fixed step of the moment the swing began plus the table's landsAt.
      assert.ok(Math.abs(landed - swing.at - swing.landsAt) <= STEP + 1e-6,
        `${swing.clip}: landed ${(landed - swing.at).toFixed(4)} s in, table says ${swing.landsAt}`);
    }
  } finally { world.dispose(); }
});

test('a room tick that runs several fixed steps stamps each event with the step it happened in', async () => {
  const { world, floor } = await sindr([SPOT]);
  try {
    const at = { x: SPOT.x, y: floor(SPOT.x, SPOT.z), z: SPOT.z };
    const p = hero(world, at);
    const robber = world.person({ id: 'robber_tick', kind: 'robber', x: at.x, z: at.z + 3 });
    robber.target = p.id;
    const TICK = 0.1;
    const stamps: { t: number; now: number }[] = [];
    for (let now = TICK; now < 12; now += TICK) {
      for (const { t } of timedEvents(world.step(TICK, now))) stamps.push({ t, now });
      p.hp = p.maxHp;
    }
    assert.ok(stamps.length > 5, `the robber did things (${stamps.length} events)`);
    for (const { t, now } of stamps) assert.ok(t > now - TICK - 1e-9 && t <= now + 1e-9, `${t} falls in the tick ending ${now}`);
    assert.ok(stamps.some(({ t, now }) => t < now - 1e-6), 'some events came from a step before the tick\'s last');
  } finally { world.dispose(); }
});

test('a guard raised just in time parries a robber\'s swing, and the robber reels', async () => {
  const { world, floor } = await sindr([SPOT]);
  try {
    const at = { x: SPOT.x, y: floor(SPOT.x, SPOT.z), z: SPOT.z };
    const p = hero(world, at);
    const robber = world.person({ id: 'robber_parry', kind: 'robber', x: at.x, z: at.z + 3 });
    robber.target = p.id;
    let lands = -1, parried = false, reeled = false;
    for (let now = 0; now < 20 && !reeled; now += STEP) {
      // Face the robber and raise the guard just before the blow lands, as a player parrying does.
      p.facing = Math.atan2(robber.x - p.x, robber.z - p.z);
      if (lands >= 0 && now >= lands - 0.05 && !p.guard) { p.guard = true; p.guardSince = now; }
      const events = world.step(STEP, now);
      for (const e of fightEvents(events)) {
        if (e.type === 'swing' && e.robber === robber.id) { lands = now + e.landsAt; p.guard = false; }
        if (e.type === 'stagger' && e.robber === robber.id && e.parried) reeled = true;
      }
      if (p.parried) parried = true;
    }
    assert.ok(parried, 'the guard took the blow as a parry');
    assert.ok(reeled, 'the robber reels from the parry');
    assert.equal(robber.state, 'stagger');
  } finally { world.dispose(); }
});

test("in Keld's room a hound sent at a player beyond the town wall stops at the wall, stands on the town's floor and bites nobody through it", async t => {
  const inside = { x: 80, z: 30 }, outside = { x: 100, z: 30 };
  const { world, floor, solid } = await sindr([inside, outside], 'keld');
  try {
    const start = { x: inside.x, y: floor(inside.x, inside.z), z: inside.z };
    const p = hero(world, { x: outside.x, y: floor(outside.x, outside.z), z: outside.z });
    const hound = new ServerEnemy({ id: 'hound_keld_wall', kind: 'hound', x: start.x, y: start.y, z: start.z });
    world.enemies.set(hound.id, hound);
    assert.ok(hound.body, 'a hound set in the room gets a body in its fight world');
    hound.target = p.id;
    let hurt = 0;
    const track: Vec3[] = [];
    for (let now = 0; now < 12; now += 0.05) {
      hurt += world.step(0.05, now).filter(e => e.type === 'hurt').length;
      track.push({ x: hound.x, y: hound.y, z: hound.z });
    }
    const far = Math.max(...track.map(a => a.x)), face = 92;
    t.diagnostic(`the wall's inner face is x ${face}; the hound got as far as x ${far.toFixed(2)}`);
    assert.ok(far - start.x > 5, 'it set off toward the player');
    assert.ok(far < face, `it never passed the wall's face (x ${far.toFixed(2)})`);
    for (const at of track) assert.equal(solid({ ...at, y: at.y - 0.6 }), false, `inside a wall at (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    for (const at of track) assert.ok(Math.abs(at.y - start.y) < 0.3, `on the town's floor at (${at.x.toFixed(2)}, ${at.z.toFixed(2)}): y ${at.y.toFixed(2)}`);
    assert.equal(hurt, 0, 'no bite reached the player through the wall');
    world.enemies.delete(hound.id);
    assert.equal(world.fight.beasts.size, 0, 'its body leaves the fight world with it');
  } finally { world.dispose(); }
});

test('a hound in the open world walks its slopes: its feet keep to the ground the browser draws', async () => {
  const world = new ZoneWorld('wilds');
  try {
    world.enemies.clear();
    const p = world.join('walker', { accountId: 'walker', role: 'Shaper', element: 'IGNIS' }, 0);
    const ground = (x: number, z: number) => worldGround(x, z).y;
    // A hunting place on the march road west, where the land climbs steeply round the road.
    const spot = wildEncounters().find(e => e.id === 'wild:world:west_march:1')!;
    let at = { x: spot.x, z: spot.z }, best = 0;
    for (let a = 0; a < 16; a++) {
      const x = spot.x + Math.cos(a) * 20, z = spot.z + Math.sin(a) * 20;
      const rise = Math.abs(ground(x, z) - ground(spot.x, spot.z));
      if (rise > best) { best = rise; at = { x, z }; }
    }
    // The hound starts 20 m off up or down the steepest side and runs the slope to the walker.
    p.x = spot.x; p.z = spot.z; p.y = ground(p.x, p.z);
    const hound = new ServerEnemy({ id: 'hound_slope', kind: 'hound', x: at.x, y: ground(at.x, at.z), z: at.z });
    world.enemies.set(hound.id, hound);
    hound.target = p.id;
    let worst = 0, moved = 0;
    for (let now = 0; now < 6; now += 0.05) {
      const before = { x: hound.x, z: hound.z };
      world.step(0.05, now);
      moved += Math.hypot(hound.x - before.x, hound.z - before.z);
      if (now > 0.5) worst = Math.max(worst, Math.abs(hound.y - ground(hound.x, hound.z)));
    }
    assert.ok(best > 1, `a slope of ${best.toFixed(1)} m over 20 m`);
    assert.ok(moved > 5, `the hound walked ${moved.toFixed(1)} m`);
    assert.ok(worst < 0.35, `its feet stayed on the land (worst ${worst.toFixed(2)} m off)`);
  } finally { world.dispose(); }
});

test("with Sindr's walk map a hound goes round the house to the player behind it, and bites only once round", async t => {
  const { world, floor, clear, solid } = await sindr([BEFORE, { x: 113, z: 21.5 }, BEHIND]);
  const nav = await NavTiles.forZone('sindr', { dir: null });
  assert.ok(nav);
  try {
    await nav.settle([BEFORE, BEHIND]);
    world.fight.attachRoutes(nav);
    const target = { x: BEHIND.x, y: floor(BEHIND.x, BEHIND.z), z: BEHIND.z };
    const start = { x: BEFORE.x, y: floor(BEFORE.x, BEFORE.z), z: BEFORE.z };
    assert.equal(clear(start, target), false, 'a wall stands on the straight line');
    const p = hero(world, target);
    const hound = new ServerEnemy({ id: 'hound_round', kind: 'hound', x: start.x, y: start.y, z: start.z });
    world.enemies.set(hound.id, hound);
    hound.target = p.id;
    const body = world.fight.beasts.get(hound.id) as BeastBody;
    let corners = 0, firstBite = -1;
    const track: Vec3[] = [];
    for (let now = 0; now < 20 && firstBite < 0; now += STEP) {
      const events = world.step(STEP, now);
      corners = Math.max(corners, body.corners.length);
      track.push({ x: hound.x, y: hound.y, z: hound.z });
      if (events.some(e => e.type === 'hurt')) firstBite = now;
    }
    const last = track.at(-1)!;
    t.diagnostic(`the hound took a way with up to ${corners} corners and bit at ${firstBite.toFixed(1)} s, ${Math.hypot(last.x - target.x, last.z - target.z).toFixed(2)} m from the player`);
    assert.ok(corners >= 1, 'it found a way round on the walk map');
    assert.ok(firstBite > 0, 'it reached the player and bit');
    for (const at of track) assert.equal(solid(at), false, `inside a wall at (${at.x.toFixed(2)}, ${at.z.toFixed(2)})`);
    assert.equal(clear(last, target), true, 'it bit in the open, with no wall between them');
    world.enemies.delete(hound.id);
  } finally { world.dispose(); }
});
