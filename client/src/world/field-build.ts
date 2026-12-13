import { worldGround } from '../../../shared/src/world/atlas/ground.js';
import { fieldWorld, type HamletField } from '../../../shared/src/world/atlas/fields.js';
import type { Surface } from './materials.js';
import { seeded, type WorldBuilder } from './builder.js';
import { parkedCart, sack } from './street.js';
import { beast, STOCK_SPACING } from './livestock.js';

/**
 * A hamlet's field as walked (shared/src/world/atlas/fields.ts): its bounds in its land's manner (the delta's earth
 * bunds round flooded paddies and timber rails round its dry fields, dry-stone walls in TERRA's ochre stone, AURA's
 * pale stone and IGNIS's basalt), a gate on the side toward the hamlet, and its crop: rice shoots standing in the
 * water, stooks on the grain stubble, ridged root rows, TERRA's vine rows on posts and wire, AURA's grazing with
 * hay and a trough, IGNIS's ash beds. Someone is at work in some, a scarecrow keeps others.
 *
 * Everything follows the ground beneath it, walls stepping down a slope a stretch at a time as dry-stone walls do.
 */

const WALL: Record<HamletField['land'], Surface> = { AQUES: 'raw_timber', TERRA: 'ashlar_stone_blocks', AURA: 'pale_stone', IGNIS: 'basalt_rock_face' };
const TIMBER: Record<HamletField['land'], Surface> = { AQUES: 'raw_timber', TERRA: 'charred_timber_beams', AURA: 'raw_timber', IGNIS: 'charred_timber_beams' };
const GATE = 3.6;

export function buildField(b: WorldBuilder, f: HamletField): void {
  const rand = seeded(f.seed);
  const hw = f.w / 2, hd = f.d / 2;
  const groundAt = (u: number, v: number): number => { const p = fieldWorld(f, u, v); return worldGround(p.x, p.z).y; };
  const frame = (): void => { b.at(f.x, f.z, f.yaw, 0); };
  // The paddies' water stands level at the field's highest ground (or the delta's own water, if higher).
  let top = -Infinity;
  if (f.crop === 'paddy') {
    const nu = Math.ceil(f.w / 2), nv = Math.ceil(f.d / 2);
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const p = fieldWorld(f, (i / nu - 0.5) * f.w, (j / nv - 0.5) * f.d), g = worldGround(p.x, p.z);
      top = Math.max(top, g.y, g.water ?? -Infinity);
    }
    top += 0.12;
  }

  frame();
  // --- The bounds, side by side; the gate in the middle of the side toward the hamlet (+z). ---
  const sides: Array<[number, number, number, number, boolean]> = [
    [-hw, -hd, hw, -hd, false], [hw, -hd, hw, hd, false], [hw, hd, -hw, hd, true], [-hw, hd, -hw, -hd, false],
  ];
  for (const [u0, v0, u1, v1, gate] of sides) {
    const len = Math.hypot(u1 - u0, v1 - v0), alongU = Math.abs(u1 - u0) > Math.abs(v1 - v0);
    const step = f.crop === 'paddy' ? 3 : f.land === 'AQUES' ? 3 : 2.4;
    const n = Math.max(1, Math.round(len / step)), seg = len / n;
    for (let k = 0; k < n; k++) {
      const t = (k + 0.5) / n, u = u0 + (u1 - u0) * t, v = v0 + (v1 - v0) * t;
      if (gate && Math.abs(alongU ? u : v) < GATE / 2) continue;
      const y = groundAt(u, v);
      const sx = alongU ? seg + 0.04 : 0, sz = alongU ? 0 : seg + 0.04;
      if (f.crop === 'paddy') {
        // An earth bund up to just above the water, wide enough to walk along.
        const h = top + 0.25 - (y - 0.3);
        b.box('dirt_verge', u, y - 0.3 + h / 2, v, sx || 0.95, h, sz || 0.95);
        b.solid(u, y - 0.3 + h / 2, v, sx || 0.95, h, sz || 0.95);
      } else if (f.land === 'AQUES') {
        // Post and two rails, the rails pitched from one post's ground to the next.
        const ua = alongU ? u - seg / 2 : u, va = alongU ? v : v - seg / 2, ub = alongU ? u + seg / 2 : u, vb = alongU ? v : v + seg / 2;
        const ya = groundAt(ua, va), yb = groundAt(ub, vb), pitch = Math.atan2(yb - ya, seg);
        b.cylinder(TIMBER.AQUES, ua, ya + 0.45, va, 0.07, 0.09, 1.3, 6);
        for (const h of [0.5, 0.95]) b.box(TIMBER.AQUES, u, (ya + yb) / 2 + h, v, sx || 0.07, 0.1, sz || 0.07, alongU ? { z: pitch } : { x: -pitch });
        b.solid(u, y + 0.5, v, sx || 0.25, 1.2, sz || 0.25);
      } else {
        // Dry stone, a stretch at a time, stepping with the ground; a row of capstones along the top.
        const h = 0.95 + rand() * 0.2, stone = WALL[f.land];
        b.box(stone, u, y + h / 2 - 0.3, v, sx || 0.75, h + 0.3, sz || 0.75);
        b.box(stone, u, y + h - 0.21, v, alongU ? seg * 0.98 : 0.62, 0.22, alongU ? 0.62 : seg * 0.98, { y: (rand() - 0.5) * 0.04 });
        b.solid(u, y + h / 2, v, sx || 0.75, h + 0.4, sz || 0.75);
      }
    }
  }
  // The gate: two posts, and a gate leaf swung open into the field.
  const gy = groundAt(0, hd);
  const postStone: Surface = f.land === 'AQUES' ? TIMBER.AQUES : WALL[f.land];
  for (const side of [-1, 1]) {
    if (f.land === 'AQUES') b.cylinder(postStone, side * GATE / 2, gy + 0.65, hd, 0.11, 0.13, 1.6, 8);
    else { b.box(postStone, side * GATE / 2, gy + 0.6, hd, 0.6, 1.5, 0.6); b.solid(side * GATE / 2, gy + 0.6, hd, 0.6, 1.5, 0.6); }
  }
  if (f.crop !== 'paddy') {
    const open = 1.1 + rand() * 0.4;
    b.at(f.x, f.z, f.yaw, 0);
    const hx = -GATE / 2 + 0.2, len = GATE - 0.5;
    const cx = hx + Math.cos(open) * len / 2, cz = hd - Math.sin(open) * len / 2;
    for (const h of [0.35, 0.85]) b.box(TIMBER[f.land], cx, gy + h, cz, len, 0.1, 0.06, { y: open });
    b.box(TIMBER[f.land], cx, gy + 0.6, cz, 0.08, 0.6, 0.06, { y: open });
  }

  // --- The crop. ---
  switch (f.crop) {
    case 'paddy': {
      b.box('fresh_water', 0, top - 0.06, 0, f.w - 0.9, 0.12, f.d - 0.9);
      // Rice in rows standing in the water, a little ragged.
      for (let u = -hw + 1.6; u < hw - 1.2; u += 1.7) for (let v = -hd + 1.6; v < hd - 1.2; v += 1.5) {
        b.plant('weed', u + (rand() - 0.5) * 0.3, v + (rand() - 0.5) * 0.3, 0.5 + rand() * 0.25, top - 0.1, rand() * 6.28);
      }
      // A planter's stool and a basket of seedlings on the bund by the gate.
      frame();
      b.box('raw_timber', 2.6, top + 0.5, hd, 0.5, 0.06, 0.4);
      break;
    }
    case 'grain': {
      // The harvest under way: stooks in rows on the stubble, the standing part painted on the ground.
      const reaped = -hd + f.d * (0.35 + rand() * 0.4);
      for (let u = -hw + 2.5; u < hw - 2; u += 3.4) for (let v = -hd + 2.5; v < reaped; v += 3.6) {
        const su = u + (rand() - 0.5) * 0.6, sv = v + (rand() - 0.5) * 0.6, y = groundAt(su, sv);
        b.cylinder('raw_timber', su, y + 0.55, sv, 0.08, 0.42, 1.2, 7);
        b.cylinder('raw_timber', su, y + 1.2, sv, 0.02, 0.1, 0.3, 5);
      }
      break;
    }
    case 'roots':
    case 'ash': {
      // Ridged rows, leaves along their crests.
      const earth: Surface = f.crop === 'ash' ? 'ash_cinder_ground' : 'dirt_verge';
      const seg = Math.max(4, f.w / Math.ceil(f.w / 6));
      for (let v = -hd + 1.4; v < hd - 1.2; v += 1.6) {
        for (let u = -hw + 1 + seg / 2; u < hw - 1 + 0.01; u += seg) {
          const ya = groundAt(u - seg / 2, v), yb = groundAt(u + seg / 2, v);
          b.box(earth, u, (ya + yb) / 2 + 0.04, v, seg + 0.02, 0.42, 0.75, { z: Math.atan2(yb - ya, seg) });
        }
        for (let u = -hw + 1.4; u < hw - 1.2; u += 1.3) {
          b.plant(f.crop === 'ash' ? 'fern' : 'weed', u, v, 0.42 + rand() * 0.2, groundAt(u, v) + 0.22, rand() * 6.28);
        }
      }
      break;
    }
    case 'vines': {
      // Rows of vines on posts and a wire, the leaves a hedge along each.
      for (let v = -hd + 1.6; v < hd - 1.4; v += 2.6) {
        const n = Math.max(2, Math.round((f.w - 3) / 3.5)), span = (f.w - 3) / n;
        for (let k = 0; k <= n; k++) {
          const u = -hw + 1.5 + k * span, y = groundAt(u, v);
          b.cylinder(TIMBER.TERRA, u, y + 0.75, v, 0.06, 0.08, 1.7, 6);
          if (k === n) break;
          const um = u + span / 2, yb = groundAt(u + span, v), tilt = Math.atan2(yb - y, span);
          b.box('blackened_rusted_iron', um, (y + yb) / 2 + 1.45, v, span, 0.02, 0.02, { z: tilt });
          b.box('moss', um, (y + yb) / 2 + 1.0, v, span - 0.15, 0.85, 0.5, { z: tilt });
        }
      }
      break;
    }
    case 'pasture': {
      // Hay ricks and a stone trough; the grazing is the ground's own green.
      const ricks = 2 + Math.floor(rand() * 2);
      const taken: Array<[number, number, number]> = [];
      for (let k = 0; k < ricks; k++) {
        const u = (rand() - 0.5) * (f.w - 8), v = (rand() - 0.5) * (f.d - 8), y = groundAt(u, v);
        b.cylinder('raw_timber', u, y + 0.9, v, 1.5, 1.6, 1.8, 12);
        b.cylinder('raw_timber', u, y + 2.25, v, 0.15, 1.6, 0.9, 12);
        b.solid(u, y + 1, v, 2.6, 2, 2.6);
        taken.push([u, v, 2.6]);
      }
      const tu = hw - 3, tv = -hd + 4, ty = groundAt(tu, tv);
      b.box(WALL[f.land], tu, ty + 0.3, tv, 0.8, 0.6, 2.4);
      b.box('fresh_water', tu, ty + 0.55, tv, 0.6, 0.04, 2.2);
      b.solid(tu, ty + 0.3, tv, 0.8, 0.6, 2.4);
      taken.push([tu, tv, 2.2]);
      flock(b, f, groundAt, taken);
      frame();
      break;
    }
  }

  // A water buffalo stands in some of the delta's paddies, up to its knees.
  if (f.crop === 'paddy') {
    const stock = seeded(f.seed ^ 0x51ab);
    if (stock() < 0.3) {
      const u = (stock() - 0.5) * (f.w - 8), v = (stock() - 0.5) * (f.d - 8), p = fieldWorld(f, u, v);
      beast(b, 'buffalo', p.x, p.z, f.yaw + stock() * Math.PI * 2, Math.min(groundAt(u, v), top - 0.5), stock);
    }
  }

  // --- Someone at work, a scarecrow, a cart by the gate. ---
  frame();
  const busy = rand();
  if (busy < 0.45) {
    const u = (rand() - 0.5) * (f.w - 6), v = (rand() - 0.5) * (f.d - 6);
    b.post('crew', u, v, rand() * 6.28, f.crop === 'paddy' ? top - 0.1 : groundAt(u, v));
  }
  if ((f.crop === 'grain' || f.crop === 'roots' || f.crop === 'ash') && rand() < 0.6) {
    const u = (rand() - 0.5) * (f.w - 8), v = (rand() - 0.5) * (f.d - 8), y = groundAt(u, v), turn = rand() * 6.28;
    b.cylinder(TIMBER[f.land], u, y + 1.1, v, 0.05, 0.06, 2.4, 6);
    b.box(TIMBER[f.land], u, y + 1.6, v, 1.5, 0.06, 0.06, { y: turn });
    b.box(f.land === 'TERRA' ? 'terracotta' : 'indigo_cloth', u, y + 1.45, v, 0.7, 0.75, 0.22, { y: turn });
    b.cylinder('raw_timber', u, y + 2.05, v, 0.05, 0.42, 0.3, 8);
  }
  if (busy > 0.7 && f.crop !== 'paddy') {
    const p = fieldWorld(f, GATE / 2 + 2.4, hd + 2.2);
    parkedCart(b, p.x, p.z, worldGround(p.x, p.z).y, f.yaw + Math.PI / 2, rand);
    for (let k = 0; k < 2; k++) {
      const q = fieldWorld(f, GATE / 2 + 1.2 + k * 0.6, hd + 1.4);
      sack(b, q.x, q.z, worldGround(q.x, q.z).y, rand);
    }
  }
  b.at(0, 0, 0);
}

/**
 * A flock on the grazing: one bunch of sheep (they keep together), clear of the ricks, the trough and the walls,
 * each standing on its own ground and turned its own way. Its own seed, so the rest of the field is as before.
 */
function flock(b: WorldBuilder, f: HamletField, groundAt: (u: number, v: number) => number, taken: Array<[number, number, number]>): void {
  const rand = seeded(f.seed ^ 0x5eed);
  const want = 8 + Math.floor(rand() * 7);
  const cu = (rand() - 0.5) * (f.w - 16), cv = (rand() - 0.5) * (f.d - 16);
  const placed: Array<[number, number]> = [];
  for (let k = 0; k < want * 6 && placed.length < want; k++) {
    const a = rand() * Math.PI * 2, r = 1 + rand() * 9;
    const u = cu + Math.cos(a) * r, v = cv + Math.sin(a) * r;
    if (Math.abs(u) > f.w / 2 - 2 || Math.abs(v) > f.d / 2 - 2) continue;
    if (taken.some(([tu, tv, size]) => Math.hypot(tu - u, tv - v) < size / 2 + 1.2)) continue;
    if (placed.some(([pu, pv]) => Math.hypot(pu - u, pv - v) < STOCK_SPACING.sheep)) continue;
    placed.push([u, v]);
    const p = fieldWorld(f, u, v);
    beast(b, 'sheep', p.x, p.z, f.yaw + rand() * Math.PI * 2, groundAt(u, v), rand);
  }
}
