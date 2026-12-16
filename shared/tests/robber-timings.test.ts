import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import balance from '../balance.json' with { type: 'json' };
import { ROBBER_CLIPS, ROBBER_MODELS, ROBBER_TIMINGS } from '../src/combat/robber-clips.js';
import { robberTimings } from '../src/combat/robber-timing.js';

const CHARACTERS = new URL('../../client/public/assets/characters/', import.meta.url);
const REBUILD = 'Rebuild the table: `npx tsx scripts/robber-timings.ts` from shared/.';

test('the robber timing table was rebuilt after every model file it reads last changed', () => {
  for (const { file, sha256 } of ROBBER_MODELS) {
    const now = createHash('sha256').update(readFileSync(new URL(file, CHARACTERS))).digest('hex');
    assert.equal(now, sha256, `${file} has changed since the robber timing table was written. ${REBUILD}`);
  }
});

test('the robber timing table matches the enemy timings in balance.json', () => {
  assert.deepEqual(robberTimings(ROBBER_CLIPS, balance.enemy), ROBBER_TIMINGS,
    `balance.json's enemy timings changed since the robber timing table was written. ${REBUILD}`);
});

test('the table reads the same character files the browser loads for robbers', () => {
  const source = readFileSync(new URL('../../client/src/enemy.ts', import.meta.url), 'utf8');
  const loaded = new Set([...source.matchAll(/load\('\/assets\/characters\/([\w.-]+\.glb)'\)/g)].map(m => m[1]!));
  loaded.delete('enemy.glb'); // husks, which are monsters
  assert.deepEqual(new Set(ROBBER_MODELS.map(m => m.file)), loaded,
    `client/src/enemy.ts loads other character files than the robber timing table reads. Update MODELS in scripts/robber-timings.ts, then: ${REBUILD}`);
});

test('every swing lands before it ends, and every clip it names has a length', () => {
  for (const [kind, timing] of Object.entries(ROBBER_TIMINGS)) {
    for (const s of [...timing.swings, ...(timing.cast ? [timing.cast] : [])]) {
      assert.ok(ROBBER_CLIPS[s.clip]!.seconds > 0, `${kind}: ${s.clip} has no length`);
      assert.ok(s.landsAt > 0 && s.landsAt < s.recoveredAt, `${kind}: ${s.clip} lands outside its swing`);
    }
  }
});
