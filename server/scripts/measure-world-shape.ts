// Measures how long the server's Sindr shape holds up the game loop. A player walks across the town and out over
// the land at running pace while the loop ticks 60 times a second, as a room does; every update is timed, and the
// loop's own delay (anything else blocking it) is sampled too.
// Run from server/: npx tsx --import ./tests/setup-offline.ts scripts/measure-world-shape.ts
import { monitorEventLoopDelay } from 'node:perf_hooks';
import { RoomShape } from '../src/net/world-shape.js';

const delay = monitorEventLoopDelay({ resolution: 5 });
delay.enable();
const t0 = performance.now();
const shape = await RoomShape.forZone('sindr');
const ready = performance.now() - t0;
if (!shape) throw new Error('no shape');
const times: number[] = [];
const tick = 1000 / 60, speed = 60; // metres a second: faster than any player, to stress the stream
const path = (t: number) => ({ x: -1500 + speed * t, z: Math.sin(t / 8) * 400 });
const seconds = 50;
await new Promise<void>(done => {
  const start = performance.now();
  const timer = setInterval(() => {
    const t = (performance.now() - start) / 1000;
    if (t > seconds) { clearInterval(timer); done(); return; }
    const s = performance.now(); shape.update([path(t)]); times.push(performance.now() - s);
  }, tick);
});
delay.disable();
times.sort((a, b) => a - b);
const pick = (q: number) => +times[Math.min(times.length - 1, Math.floor(q * times.length))]!.toFixed(2);
console.log(JSON.stringify({
  readyMs: Math.round(ready), updates: times.length, medianMs: pick(0.5), p99Ms: pick(0.99), worstMs: +times.at(-1)!.toFixed(1),
  over4ms: times.filter(t => t > 4).length, loopDelayMaxMs: +(delay.max / 1e6).toFixed(1), ...shape.shapes.stats,
}));
shape.dispose();
