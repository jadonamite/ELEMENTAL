#!/usr/bin/env node
/**
 * Paints the whole world as a map, from the same ground every zone is built from (shared/src/world/atlas/paint.ts),
 * and writes it where the in-game world map loads it. With --picture it also writes a labelled picture of the
 * world: coasts, roads, coach lines and every town, fort, shrine and isle by name.
 *
 *   node --import tsx scripts/world-map.mjs                     public/assets/world/world-map.webp
 *   node --import tsx scripts/world-map.mjs --picture out.png   and the labelled picture
 *   node --import tsx scripts/world-map.mjs --size 1024 --out <file>   a quick trial
 */

import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { paintWorld, worldPixel } from '../../shared/src/world/atlas/paint.ts';
import { coachLines, WORLD_PLACES, WORLD_ROADS } from '../../shared/src/world/atlas/places.ts';
import { NATION_LABELS } from '../../shared/src/world/atlas/world.ts';

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const size = Number(arg('size', 3072));
const out = arg('out', join(here, '../public/assets/world/world-map.webp'));
const picture = arg('picture', null);

const t0 = Date.now();
const pixels = paintWorld(size, row => { if (row % 256 === 0) process.stdout.write(`\rpainting ${Math.round((row / size) * 100)}%`); });
process.stdout.write(`\rpainted ${size}x${size} in ${((Date.now() - t0) / 1000).toFixed(0)} s\n`);
const raw = { raw: { width: size, height: size, channels: 4 } };
await mkdir(dirname(out), { recursive: true });
await sharp(Buffer.from(pixels), raw).webp({ quality: 84, effort: 6 }).toFile(out);
console.log('wrote', out);

if (picture) {
  const P = 2400;
  const k = P / size;
  const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const at = (x, z) => { const p = worldPixel(x, z, P); return [p.px.toFixed(1), p.pz.toFixed(1)]; };
  const path = points => points.map(([x, z], i) => `${i ? 'L' : 'M'}${at(x, z).join(' ')}`).join('');
  const roadStyle = {
    avenue: 'stroke:#f4ead2;stroke-width:2.2', ring: 'stroke:#f4ead2;stroke-width:1.6', road: 'stroke:#f0e2c0;stroke-width:1.8',
    track: 'stroke:#f0e2c0;stroke-width:1.1;stroke-dasharray:5 4', march: 'stroke:#fff2cf;stroke-width:3', way: 'stroke:#f6e7c8;stroke-width:1.8;stroke-dasharray:9 6',
  };
  const roads = WORLD_ROADS.map(r => `<path d="${path(r.points)}" style="fill:none;stroke-linejoin:round;stroke-linecap:round;${roadStyle[r.kind]}" />`).join('');
  const coaches = coachLines().map(l => `<path d="${path(l.road.points)}" style="fill:none;stroke:#ff9a3c;stroke-width:1.4;stroke-opacity:.75" />`).join('');
  // Most important first; a label that would cross one already placed is left off (its dot stays for towns and forts).
  const shown = WORLD_PLACES.filter(p => p.tier <= 3 && !['bridge', 'ward', 'lake', 'capital'].includes(p.kind)).sort((a, b) => a.tier - b.tier);
  const taken = NATION_LABELS.map(n => { const [x, y] = at(n.x, n.z).map(Number); return { x0: x - 190, x1: x + 190, y0: y - 60, y1: y + 40 }; });
  const fits = box => !taken.some(t => box.x0 < t.x1 && box.x1 > t.x0 && box.y0 < t.y1 && box.y1 > t.y0);
  const label = p => {
    const [x, y] = at(p.x, p.z);
    const big = p.tier === 1, mid = p.tier === 2;
    const dot = p.kind === 'shrine' ? `<rect x="${+x - 4}" y="${+y - 4}" width="8" height="8" transform="rotate(45 ${x} ${y})" style="fill:#ff8a2a;stroke:#1a1210;stroke-width:1" />`
      : p.kind === 'fort' ? `<rect x="${+x - 5}" y="${+y - 5}" width="10" height="10" style="fill:#e9dcc0;stroke:#1a1210;stroke-width:1.4" />`
      : `<circle cx="${x}" cy="${y}" r="${big ? 6 : mid ? 4 : 3}" style="fill:${big ? '#fff5dc' : '#efe3c6'};stroke:#1a1210;stroke-width:1.4" />`;
    const fs = big ? 26 : mid ? 17 : 14;
    const tx = +x + (big ? 10 : 7), ty = +y - (big ? 8 : 6);
    const box = { x0: tx - 2, x1: tx + p.name.length * fs * 0.56 + 2, y0: ty - fs, y1: ty + 4 };
    if (!fits(box)) return p.tier <= 2 ? dot : '';
    taken.push(box);
    const style = `font-family:DejaVu Serif, serif;font-size:${fs}px;font-weight:${big ? 700 : 400};${p.kind === 'isle' || p.kind === 'wild' || p.kind === 'camp' ? 'font-style:italic;' : ''}fill:#fffaf0;stroke:#15110d;stroke-width:${big ? 4 : 3}px;paint-order:stroke;letter-spacing:${big ? 1.5 : 0.3}px`;
    return `${dot}<text x="${tx}" y="${ty}" style="${style}">${esc(p.name)}</text>`;
  };
  const nations = NATION_LABELS.map(n => {
    const [x, y] = at(n.x, n.z);
    return `<text x="${x}" y="${y}" text-anchor="middle" style="font-family:DejaVu Serif, serif;font-size:58px;font-weight:700;letter-spacing:14px;fill:#fff6e0;fill-opacity:.92;stroke:#15110d;stroke-width:6px;stroke-opacity:.8;paint-order:stroke">${n.name}</text>`
      + `<text x="${x}" y="${+y + 34}" text-anchor="middle" style="font-family:DejaVu Serif, serif;font-size:22px;font-style:italic;fill:#fff6e0;stroke:#15110d;stroke-width:4px;paint-order:stroke">${esc(n.subtitle)}</text>`;
  }).join('');
  const bar = 10000 * (P / 68000);
  const legend = `<g transform="translate(40 ${P - 70})"><rect x="-14" y="-34" width="${bar + 230}" height="64" rx="6" style="fill:#0d1a22;fill-opacity:.72" />`
    + `<path d="M0 0h${bar}" style="stroke:#fff;stroke-width:3" /><path d="M0 -7v14M${bar} -7v14" style="stroke:#fff;stroke-width:3" />`
    + `<text x="${bar / 2}" y="-12" text-anchor="middle" style="font-family:DejaVu Sans;font-size:16px;fill:#fff">10 km</text>`
    + `<path d="M${bar + 30} 0h40" style="stroke:#ff9a3c;stroke-width:3" /><text x="${bar + 78}" y="6" style="font-family:DejaVu Sans;font-size:16px;fill:#fff">coach lines</text></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${P}" height="${P}">${roads}${coaches}${nations}${shown.map(label).join('')}${legend}</svg>`;
  await mkdir(dirname(picture), { recursive: true });
  const ground = await sharp(Buffer.from(pixels), raw).resize(P, P, { kernel: 'lanczos3' }).png().toBuffer();
  await sharp(ground).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png({ compressionLevel: 9 }).toFile(picture);
  console.log('wrote', picture, `(${k.toFixed(2)}x)`);
}
