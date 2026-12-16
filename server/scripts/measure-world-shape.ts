// Measures how long the server's Sindr shape holds up the game loop. A player walks across the town and out over
// the land at running pace while the loop ticks 60 times a second, as a room does; every update is timed, and the
// loop's own delay (anything else blocking it) is measured too, from a timer that should fire every millisecond.
// The shape is warmed first, as the server does before it listens.
// Pass mark: no update over 4 ms, and the loop never held up 16 ms or more.
// Run from server/: npx tsx --import ./tests/setup-offline.ts scripts/measure-world-shape.ts
import { RoomShape } from '../src/net/world-shape.js';

const t0 = performance.now();
await RoomShape.warm();
const warmMs = performance.now() - t0;
let last = performance.now(), held = 0, settledAt = 0;
const probe = setInterval(() => { const now = performance.now(); held = Math.max(held, now - last - 1); last = now; }, 1);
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
    if (!settledAt && !shape.shapes.stats.waiting) settledAt = t;
  }, tick);
});
clearInterval(probe);
times.sort((a, b) => a - b);
const pick = (q: number) => +times[Math.min(times.length - 1, Math.floor(q * times.length))]!.toFixed(2);
console.log(JSON.stringify({
  warmMs: Math.round(warmMs), readyMs: Math.round(ready), firstSettledS: +settledAt.toFixed(2), updates: times.length, medianMs: pick(0.5), p99Ms: pick(0.99), worstMs: +times.at(-1)!.toFixed(1),
  over4ms: times.filter(t => t > 4).length, loopHeldMaxMs: +held.toFixed(1), ...shape.shapes.stats,
}));
shape.dispose();
