import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { createSky } from '../src/world/landscape.ts';

// The directional light is the sun (or the moon); a disc in the environment bake would light glossy ground twice.
test('the sky drawn on screen keeps its discs; the sky baked into the lighting has none', () => {
  assert.ok('SKY_DISCS' in createSky().material.defines);
  assert.ok(!('SKY_DISCS' in createSky({ discs: false }).material.defines));
});

test('every environment bake uses the sky without discs', () => {
  for (const f of ['zone', 'ashfield', 'walled-town', 'hollow']) {
    const src = readFileSync(new URL(`../src/world/${f}.ts`, import.meta.url), 'utf8');
    assert.match(src, /skyScene\.add\(createSky\(\{ discs: false \}\)\)/, f);
    assert.doesNotMatch(src, /skyScene\.add\(createSky\(\)\)/, f);
  }
});
