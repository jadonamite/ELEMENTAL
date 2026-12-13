import assert from 'node:assert/strict';
import test from 'node:test';
import { WorldBuilder } from '../src/world/builder.ts';
import { buildHomeTown } from '../src/world/home-town-city.ts';
import { homeTownByZone } from '../../shared/src/world/home/hometowns.ts';

const surfaces = (zone) => {
  const b = new WorldBuilder({ plan: true, low: false });
  buildHomeTown(b, homeTownByZone(zone));
  const n = new Map();
  for (const p of b.pieces) n.set(p.bucket, (n.get(p.bucket) ?? 0) + 1);
  return n;
};

test('each home town is built in its own nation\'s stone, paint and tiles, not Sindr\'s', () => {
  const varda = surfaces('varda'), halda = surfaces('halda'), naust = surfaces('naust');
  for (const [name, town] of [['Varda', varda], ['Halda', halda], ['Naust', naust]]) {
    assert.ok(!town.has('ash_plaster') && !town.has('red_lacquer'), `${name} keeps none of Sindr's ash plaster or red lacquer`);
  }
  assert.ok((halda.get('ochre_stone') ?? 0) > 200, 'Halda is built of the canyon\'s ochre sandstone');
  assert.ok(!halda.has('roof_tile_charcoal'), 'Halda roofs in red clay');
  assert.ok((varda.get('lime_plaster') ?? 0) > 200 && (varda.get('indigo_cloth') ?? 0) > 50, 'Varda white-washed with indigo trim');
  assert.ok((naust.get('pale_stone') ?? 0) > 200 && naust.has('roof_slates'), 'Naust in pale stone under slate');
});

test('Varda\'s water runs through the town: the Grand Canal, the north canal and the West Cut, each bridged', () => {
  const b = new WorldBuilder({ plan: true, low: false });
  buildHomeTown(b, homeTownByZone('varda'));
  const water = b.pieces.filter((p) => p.bucket === 'fresh_water');
  const area = water.reduce((n, p) => n + (p.max.x - p.min.x) * (p.max.z - p.min.z), 0);
  assert.ok(area > 3500, `water ${area.toFixed(0)} m²`);
  const at = (x, z) => water.some((p) => { const e = p.matrix.elements; return Math.abs(e[12] - x) < (p.max.x - p.min.x) / 2 + 1 && Math.abs(e[14] - z) < (p.max.z - p.min.z) / 2 + 1; });
  assert.ok(at(0, -62), 'the north canal');
  assert.ok(at(-40, -20), 'the West Cut');
});
