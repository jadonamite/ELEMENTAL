/**
 * Writes src/combat/robber-clips.ts: every clip a robber (any person who fights: brawler, armed, bender, robber,
 * deserter) can play, with its length read from the game's model files, each file's fingerprint (a SHA-256 hash of
 * its bytes), and each kind's swings and cast timed by the rule in src/combat/robber-timing.ts.
 *
 * The files and clips are the ones client/src/enemy.ts loads, in its order: a clip name found in two files is
 * played from the later one. Husk clips (enemy.glb) are left out; husks are monsters.
 *
 * A clip's length is three.js's: the time of its last key on any channel that moves a node in the file.
 *
 * Run after changing any of these model files, the clips enemy.ts takes from them, or the enemy timings in
 * balance.json: `npx tsx scripts/robber-timings.ts` from shared/. tests/robber-timings.test.ts fails until you do.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { MeshoptDecoder } from 'meshoptimizer';
import balance from '../balance.json' with { type: 'json' };
import { robberTimings, type ClipLength } from '../src/combat/robber-timing.js';

const CHARACTERS = new URL('../../client/public/assets/characters/', import.meta.url);

/** enemy.ts's files in its order; `only` keeps just the clips it takes from that file. */
const MODELS: ReadonlyArray<{ file: string; only?: readonly string[] }> = [
  { file: 'hero.glb', only: ['idle', 'walk', 'run', 'hit', 'death', 'cast'] },
  { file: 'combat.glb' },
  { file: 'unarmed_a.glb' },
  { file: 'unarmed_b.glb' },
  { file: 'mixamo.glb' },
  { file: 'townsfolk_mixamo.glb', only: ['challenge_idle'] },
  { file: 'reactions.glb' },
];

await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder });
const round = (s: number): number => Math.round(s * 1e4) / 1e4;

const clips: Record<string, ClipLength> = {};
const models: Array<{ file: string; sha256: string; clips: string[] }> = [];
for (const { file, only } of MODELS) {
  const bytes = readFileSync(new URL(file, CHARACTERS));
  const doc = await io.readBinary(new Uint8Array(bytes));
  const taken: string[] = [];
  for (const animation of doc.getRoot().listAnimations()) {
    const name = animation.getName();
    if (only && !only.includes(name)) continue;
    let seconds = 0;
    for (const channel of animation.listChannels()) {
      if (!channel.getTargetNode()) continue;
      const times = channel.getSampler()?.getInput()?.getArray();
      if (times?.length) seconds = Math.max(seconds, times[times.length - 1]!);
    }
    clips[name] = { file, seconds: round(seconds) };
    taken.push(name);
  }
  models.push({ file, sha256: createHash('sha256').update(bytes).digest('hex'), clips: taken });
}

const timings = robberTimings(clips, balance.enemy);
const json = (v: unknown): string => JSON.stringify(v, null, 2);
writeFileSync(new URL('../src/combat/robber-clips.ts', import.meta.url), `/** Robber clips and timings, written by scripts/robber-timings.ts from the model files; do not edit by hand. */
import type { ClipLength, KindTiming } from './robber-timing.js';

/** The model files read, in client/public/assets/characters, each with its fingerprint and the clips taken from it. */
export const ROBBER_MODELS: ReadonlyArray<{ readonly file: string; readonly sha256: string; readonly clips: readonly string[] }> = ${json(models)};

/** Every clip a robber can play, with the file it is played from and its length in seconds. */
export const ROBBER_CLIPS: Readonly<Record<string, ClipLength>> = ${json(Object.fromEntries(Object.entries(clips).sort(([a], [b]) => a.localeCompare(b))))};

/** Each person kind's swings and cast as played (see robber-timing.ts for the rule). */
export const ROBBER_TIMINGS: Readonly<Record<string, KindTiming>> = ${json(timings)};
`);
console.log(`${Object.keys(clips).length} clips from ${models.length} files; ${Object.keys(timings).length} kinds timed`);
