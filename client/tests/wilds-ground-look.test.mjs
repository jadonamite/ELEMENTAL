import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// The open world's ground patches the shared slope shader by text: each line it replaces must still be there.
test('the open world ground patches lines that the slope shader still has', () => {
  const land = readFileSync(new URL('../src/world/landscape.ts', import.meta.url), 'utf8');
  const wilds = readFileSync(new URL('../src/world/wilds-terrain.ts', import.meta.url), 'utf8');
  const targets = [...wilds.matchAll(/\.replace\('([^']+)'/g)].map(m => m[1]);
  assert.ok(targets.length >= 5);
  for (const t of targets) {
    if (t.startsWith('#include') || t.startsWith('varying')) continue;
    assert.ok(land.includes(t), `slope shader no longer has: ${t}`);
  }
});
