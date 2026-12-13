import { test } from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRY_CELL, countryCell, hamlets, offRoad } from '../src/world/atlas/country.js';
import { walkSceneAt, worldGround, zoneOwned } from '../src/world/atlas/ground.js';
import { fieldAt, fieldWorld, fieldsIn, type HamletField } from '../src/world/atlas/fields.js';
import { FIELD_PLAN } from '../src/world/atlas/field-plan.js';
import { fieldsOverlap, planFields } from '../src/world/atlas/hamlet-fields.js';
import { groundColour, mapSample } from '../src/world/atlas/paint.js';

test('the written field plan matches the fields worked out from the hamlets (re-run scripts/hamlet-fields.ts if not)', () => {
  assert.deepEqual(FIELD_PLAN.map(f => ({ ...f })), planFields());
});

test('hamlets keep farmed fields behind them, each land its own crops', () => {
  const byHamlet = new Map<string, HamletField[]>();
  for (const f of FIELD_PLAN) byHamlet.set(f.hamlet, [...(byHamlet.get(f.hamlet) ?? []), f]);
  const list = hamlets();
  assert.ok(byHamlet.size >= list.length * 0.8, `most hamlets farm (${byHamlet.size} of ${list.length})`);
  assert.ok(FIELD_PLAN.length > 120, `${FIELD_PLAN.length} fields`);
  const crops: Record<string, Set<string>> = {};
  for (const f of FIELD_PLAN) (crops[f.land] ??= new Set()).add(f.crop);
  assert.ok(crops.AQUES!.has('paddy'), 'the delta floods paddies');
  assert.ok(crops.TERRA!.has('vines'), 'TERRA keeps vines');
  assert.ok(crops.AURA!.has('pasture'), 'AURA grazes the heights');
  for (const [land, set] of Object.entries(crops)) {
    if (land !== 'AQUES') assert.ok(!set.has('paddy'), `${land} floods no paddies`);
    if (land !== 'TERRA') assert.ok(!set.has('vines'), `${land} keeps no vines`);
  }
  for (const f of FIELD_PLAN) {
    const h = list.find(x => x.id === f.hamlet)!;
    assert.equal(f.land, h.land);
    const back = Math.hypot(f.x - h.x, f.z - h.z);
    assert.ok(back > 45 && back < 220, `${f.id} lies behind its hamlet (${back.toFixed(0)} m)`);
    // The gate side (+z) looks back toward the hamlet.
    const gate = fieldWorld(f, 0, f.d / 2), far = fieldWorld(f, 0, -f.d / 2);
    assert.ok(Math.hypot(gate.x - h.x, gate.z - h.z) < Math.hypot(far.x - h.x, far.z - h.z), `${f.id}'s gate faces home`);
  }
});

test('fields lie off the roads, outside the towns, clear of the hamlets and of each other', () => {
  const list = hamlets();
  for (const f of FIELD_PLAN) {
    for (let i = 0; i <= 4; i++) for (let j = 0; j <= 4; j++) {
      const p = fieldWorld(f, (i / 4 - 0.5) * f.w, (j / 4 - 0.5) * f.d);
      assert.ok(offRoad(p.x, p.z, 3), `${f.id} is off the road`);
      assert.ok(!zoneOwned(p.x, p.z) && walkSceneAt(p.x, p.z) === 'wilds', `${f.id} is in the open world`);
      const g = worldGround(p.x, p.z);
      if (f.crop !== 'paddy') assert.ok(g.water === null || g.water < g.y - 0.1, `${f.id} is dry`);
      for (const h of list) for (const house of h.houses) assert.ok(Math.hypot(house.x - p.x, house.z - p.z) > 8, `${f.id} is clear of ${h.id}'s houses`);
    }
    for (const o of FIELD_PLAN) if (o !== f && Math.hypot(o.x - f.x, o.z - f.z) < 150) assert.ok(!fieldsOverlap(o, f), `${f.id} and ${o.id} do not overlap`);
  }
});

test('fields are found where they lie, painted on the ground and kept clear of the wild growth', () => {
  const f = FIELD_PLAN.find(x => x.crop === 'grain')!;
  assert.equal(fieldAt(f.x, f.z), f);
  const out = fieldWorld(f, f.w / 2 + 6, 0);
  assert.notEqual(fieldAt(out.x, out.z), f);
  assert.equal(fieldAt(out.x, out.z, 7), f, 'a margin reaches past the edge');
  assert.ok(fieldsIn(f.x - 1, f.z - 1, f.x + 1, f.z + 1).includes(f));
  // Stubble gold, not the country's green round it.
  const inside = groundColour(f.x, f.z), map = mapSample(f.x, f.z).rgb;
  assert.ok(inside[0] > inside[2] + 40 && map[0] > map[2] + 40, 'grain paints the ground gold');
  for (const field of FIELD_PLAN.slice(0, 40)) {
    const ix = Math.floor(field.x / COUNTRY_CELL), iz = Math.floor(field.z / COUNTRY_CELL);
    const cell = countryCell(ix, iz);
    for (const p of [...cell.plants, ...cell.rocks]) assert.equal(fieldAt(p.x, p.z), null, `nothing wild grows in ${field.id}`);
  }
});
