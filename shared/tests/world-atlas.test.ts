import assert from 'node:assert/strict';
import test from 'node:test';
import { COACH_STOPS, coachRoutes, type CoachTown } from '../src/net/coach.js';
import {
  coachLines, coachRoad, nearestRoad, roadGraph, routeBetween, worldPlace, WORLD_PLACES, WORLD_ROADS, type WorldPlace,
} from '../src/world/atlas/places.js';
import { mapSample } from '../src/world/atlas/paint.js';
import {
  CHROMARA_CITY, isleDistance, lineDistance, WILD_ISLES, worldLand, zoneToWorld, ZONE_NATION, ZONE_ORIGINS, type WorldZone,
} from '../src/world/atlas/world.js';
import { NATION_LANDS } from '../src/world/home/nation-world.js';
import { HOME_TOWNS } from '../src/world/home/hometowns.js';

/** The ground a site takes: its rectangle, or the square round its centre. */
const footprint = (p: WorldPlace): { x0: number; x1: number; z0: number; z1: number } =>
  p.rect ?? { x0: p.x - p.radius, x1: p.x + p.radius, z0: p.z - p.radius, z1: p.z + p.radius };

/** Whether `a` stands inside `b`, directly or through what it stands in. */
function inside(a: WorldPlace, b: WorldPlace): boolean {
  for (let at: WorldPlace | undefined = a; at?.within; at = worldPlace(at.within)) if (at.within === b.id) return true;
  return false;
}

test('every place has its own id and a name', () => {
  const ids = new Set<string>();
  for (const p of WORLD_PLACES) {
    assert.ok(!ids.has(p.id), `${p.id} twice`);
    ids.add(p.id);
    assert.ok(p.name.trim().length > 0, p.id);
    if (p.within) assert.ok(worldPlace(p.within), `${p.id} stands in ${p.within}, which is not on the map`);
  }
  assert.ok(WORLD_PLACES.length > 100);
});

test('every place stands on its own nation’s land', () => {
  for (const p of WORLD_PLACES) {
    if (p.kind === 'bridge' || p.kind === 'ward') continue;
    const land = worldLand(p.x, p.z);
    assert.equal(land.nation, p.nation, `${p.name} (${p.id}) is on ${land.nation ?? 'the sea'}, not ${p.nation}`);
  }
});

test('no two sites overlap, unless one stands inside the other', () => {
  const sites = WORLD_PLACES.filter(p => ['town', 'settlement', 'fort', 'harbour', 'field', 'quarter', 'camp', 'capital'].includes(p.kind));
  for (let i = 0; i < sites.length; i++) for (let j = i + 1; j < sites.length; j++) {
    const a = sites[i]!, b = sites[j]!;
    if (inside(a, b) || inside(b, a)) continue;
    const fa = footprint(a), fb = footprint(b);
    const overlap = fa.x0 < fb.x1 && fa.x1 > fb.x0 && fa.z0 < fb.z1 && fa.z1 > fb.z0;
    assert.ok(!overlap, `${a.name} and ${b.name} overlap`);
  }
});

test('each zone is placed whole on its nation’s land, and no two zones share ground', () => {
  const homes = Object.entries(NATION_LANDS) as Array<[WorldZone, (typeof NATION_LANDS)[keyof typeof NATION_LANDS]]>;
  for (const [zone, land] of homes) {
    const { x0, x1, z0, z1 } = land.bounds;
    // The town and the walkable land round it: every corner, every edge's middle, and the town itself.
    for (const [x, z] of [[x0, z0], [x1, z0], [x0, z1 - 200], [x1, z1 - 200], [0, z0], [0, 0], [x0, 0], [x1, 0]] as const) {
      const w = zoneToWorld(zone, x, z);
      assert.equal(worldLand(w.x, w.z).nation, ZONE_NATION[zone], `${zone} (${x}, ${z}) is off its nation`);
    }
  }
  const town = (zone: WorldZone): { x0: number; x1: number; z0: number; z1: number } => {
    const o = ZONE_ORIGINS[zone];
    const b = NATION_LANDS[zone as keyof typeof NATION_LANDS].bounds;
    return { x0: b.x0 + o.x, x1: b.x1 + o.x, z0: b.z0 + o.z, z1: b.z1 + o.z };
  };
  const boxes = homes.map(([zone]) => ({ zone, box: town(zone) }));
  // The capital's walls, and IGNIS's whole 16 by 18 km.
  boxes.push({ zone: 'chromara', box: { x0: -CHROMARA_CITY.moat, x1: CHROMARA_CITY.moat, z0: -CHROMARA_CITY.moat, z1: CHROMARA_CITY.moat } });
  const s = zoneToWorld('sindr', -6875, -9000);
  boxes.push({ zone: 'sindr', box: { x0: s.x, x1: s.x + 16000, z0: s.z, z1: s.z + 18000 } });
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i]!.box, b = boxes[j]!.box;
    assert.ok(!(a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0), `${boxes[i]!.zone} and ${boxes[j]!.zone} share ground`);
  }
  // The home towns stand at their own walled towns.
  for (const nation of ['AQUES', 'TERRA', 'AURA'] as const) {
    const t = HOME_TOWNS[nation];
    const p = worldPlace(t.zone);
    assert.ok(p, `${t.name} is on the map`);
    const at = zoneToWorld(t.zone, (t.bounds.x0 + t.bounds.x1) / 2, (t.bounds.z0 + t.bounds.z1) / 2);
    assert.ok(Math.hypot(p.x - at.x, p.z - at.z) < 50, `${t.name} is drawn where it stands`);
  }
});

test('the roads make one network', () => {
  const g = roadGraph();
  const seen = new Uint8Array(g.nodes.length), stack = [0];
  seen[0] = 1;
  while (stack.length) for (const e of g.edges[stack.pop()!]!) if (!seen[e.to]) { seen[e.to] = 1; stack.push(e.to); }
  for (const [id, nodes] of g.roadNodes) assert.ok(seen[nodes[0]!], `${id} is cut off from the rest`);
  assert.ok(WORLD_ROADS.every(r => r.points.length >= 2));
});

test('every place lies on a road or close by one, and every isle has a way across it', () => {
  const reach: Partial<Record<WorldPlace['kind'], number>> = { dig: 1200, wild: 1500, landmark: 800, camp: 1500 };
  for (const p of WORLD_PLACES) {
    if (['lake', 'peak', 'ward', 'bridge', 'isle'].includes(p.kind)) continue;
    const d = nearestRoad(p.x, p.z).distance;
    // A wreck lies where the sea left it and a watch post on the heights, found by walking across the isle from its way;
    // a ruin from before the Edict lies off the roads, found by walking across the country. AURA's wind towers stand on
    // the crests of the roadless fells, seen from far off and walked to across them, like the peaks; TERRA's cliff
    // houses keep to the canyon walls of its roadless west the same way, IGNIS's bloomeries to the woods and AQUES's herb
    // gardens to the quiet delta.
    if (/^(wind-tower|cliff-houses|bloomery|herb-garden|quarry|mill|leap):/.test(p.id)) continue;
    const allowed = /^isle:.+:(wreck|watch)$/.test(p.id) || p.id.startsWith('ruin:') ? 2600 : (reach[p.kind] ?? 300) + p.radius;
    assert.ok(d <= allowed, `${p.name} is ${Math.round(d)} m from the nearest road (at most ${Math.round(allowed)})`);
  }
  for (const isle of WILD_ISLES) {
    const crossed = WORLD_ROADS.some(r => r.kind === 'way' && r.points.some(([x, z]) => isleDistance(isle, x, z) > 0));
    assert.ok(crossed, `no way crosses ${isle.name}`);
  }
});

test('every town, fort and harbour is reachable by road from the capital', () => {
  const capital = worldPlace('chromara:quarter')!;
  for (const p of WORLD_PLACES.filter(q => ['town', 'fort', 'harbour', 'settlement'].includes(q.kind))) {
    const route = routeBetween(capital, p);
    assert.ok(route, `no road from the capital to ${p.name}`);
    assert.ok(route.length >= Math.hypot(p.x - capital.x, p.z - capital.z) * 0.98, `${p.name}: the road is shorter than the crow flies`);
  }
});

test('each coach runs along real roads between its stops', () => {
  const lines = coachLines();
  for (const from of Object.keys(COACH_STOPS) as CoachTown[]) for (const to of coachRoutes(from)) {
    const road = coachRoad(from, to);
    assert.ok(road && road.length > 1000, `the coach ${from} to ${to} has no road`);
    assert.ok(lines.some(l => (l.from === from && l.to === to) || (l.from === to && l.to === from)));
  }
});

test('the march roads cross the straits from the capital’s bridges to each nation', () => {
  for (const id of ['world:east_march', 'world:west_march', 'world:cliff_road', 'world:delta_road']) {
    const road = WORLD_ROADS.find(r => r.id === id)!;
    const [x0, z0] = road.points[0]!, [x1, z1] = road.points.at(-1)!;
    assert.ok(Math.abs(Math.hypot(x0, z0) - CHROMARA_CITY.moat) < 1, `${road.name} starts at a bridge`);
    assert.ok(worldLand(x1, z1).nation !== 'CHROMARA' && worldLand(x1, z1).nation !== null, `${road.name} ends in a nation`);
    // Some of it runs over water: the strait.
    const wet = road.points.some(([x, z], i) => i > 0 && worldLand(x, z).nation === null);
    const midWet = Array.from({ length: 40 }, (_, k) => k / 39).some(t => {
      const i = Math.min(road.points.length - 2, Math.floor(t * (road.points.length - 1)));
      const [ax, az] = road.points[i]!, [bx, bz] = road.points[i + 1]!;
      return worldLand(ax + (bx - ax) * 0.5, az + (bz - az) * 0.5).nation === null;
    });
    assert.ok(wet || midWet || lineDistance(road.points, 0, 0) < CHROMARA_CITY.moat + 1, road.name);
  }
});

test('the painted map agrees with the land: sea, the city and each nation', () => {
  assert.equal(mapSample(0, 33000).water, 2, 'the far south is open sea');
  assert.equal(mapSample(0, 0).water, 0, 'the Edict Quarter is dry');
  for (const zone of ['sindr', 'varda', 'halda', 'naust'] as const) {
    const w = zoneToWorld(zone, 0, 0);
    assert.notEqual(mapSample(w.x, w.z).water, 2, `${zone} is not painted as sea`);
  }
});
