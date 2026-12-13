import assert from 'node:assert/strict';
import test from 'node:test';
import {
  blockAt, blockHouses, blocksInBand, blockYards, cityBlock, cityFree, housesIn, LANE, laneDistance, type CityHouse,
} from '../src/world/atlas/city-plan.js';
import { blockProps, cityPropsIn } from '../src/world/atlas/city-props.js';
import { groundColour } from '../src/world/atlas/paint.js';

const corners = (h: CityHouse): number[][] => {
  const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), tx = fz, tz = -fx;
  return [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([u, v]) => [h.x + tx * u! * h.w / 2 - fx * v! * h.d / 2, h.z + tz * u! * h.w / 2 - fz * v! * h.d / 2]);
};
/** Two footprints overlap where no edge of either separates them. */
function overlap(a: number[][], b: number[][]): boolean {
  for (const poly of [a, b]) for (let i = 0; i < 4; i++) {
    const p = poly[i]!, q = poly[(i + 1) % 4]!, nx = q[1]! - p[1]!, nz = p[0]! - q[0]!;
    const pa = a.map(c => c[0]! * nx + c[1]! * nz), pb = b.map(c => c[0]! * nx + c[1]! * nz);
    if (Math.max(...pa) <= Math.min(...pb) + 0.01 || Math.max(...pb) <= Math.min(...pa) + 0.01) return false;
  }
  return true;
}
const sample = (): Array<[number, number]> => {
  const out: Array<[number, number]> = [];
  for (const band of [6, 14, 25, 38, 50]) { const n = blocksInBand(band); for (let cell = 0; cell < n; cell += Math.floor(n / 9)) out.push([band, cell]); }
  return out;
};

test('every block is cut by lanes, with houses fronting them and none standing on one', () => {
  let inner = 0;
  for (const [band, cell] of sample()) {
    const block = cityBlock(band, cell)!;
    const houses = blockHouses(band, cell);
    inner += houses.filter(h => h.inner).length;
    for (const h of houses) for (const [x, z] of [[h.x, h.z], ...corners(h)] as Array<[number, number]>) {
      assert.ok(laneDistance(block, x, z) >= LANE / 2, `a house in block ${band}:${cell} stands on a lane`);
    }
    const cs = houses.map(corners);
    for (let i = 0; i < houses.length; i++) for (let j = i + 1; j < houses.length; j++) {
      if (Math.hypot(houses[i]!.x - houses[j]!.x, houses[i]!.z - houses[j]!.z) > 20) continue;
      assert.ok(!overlap(cs[i]!, cs[j]!), `houses ${i} and ${j} of block ${band}:${cell} overlap`);
    }
  }
  assert.ok(inner > 1500, `only ${inner} houses along the lanes`);
});

test('the ground paints each lane, and the yards as their ward keeps them', () => {
  const block = cityBlock(30, 10)!;
  const uses = blockYards(block).map(y => y.use);
  assert.equal(uses.length, 4);
  assert.ok(uses.includes('market'), `a Market Ring block keeps no market court: ${uses.join(', ')}`);
  const r = (block.r0 + block.r1) / 2 + 40, a = block.am!;
  const lane = groundColour(Math.cos(a) * r, Math.sin(a) * r);
  const at = blockAt(Math.cos(a) * r, Math.sin(a) * r);
  assert.deepEqual([at.band, at.cell, at.street], [30, 10, false]);
  const yard = blockYards(block)[0]!, ya = (yard.a0 + yard.a1) / 2, yr = (yard.r0 + yard.r1) / 2;
  assert.notDeepEqual(lane, groundColour(Math.cos(ya) * yr, Math.sin(ya) * yr), 'the lane is painted like the yard beside it');
  const outer = cityBlock(50, 40)!;
  if (!outer.garden) assert.ok(blockYards(outer).some(y => y.use === 'plots'), 'the outer wards keep no allotments');
});

test('the wards\' trees, lamps and yard things stand clear of streets, lanes, canals and houses', () => {
  let trees = 0, lamps = 0;
  for (const [band, cell] of sample()) {
    const block = cityBlock(band, cell)!;
    const houses = blockHouses(band, cell);
    for (const p of blockProps(band, cell)) {
      assert.ok(cityFree(p.x, p.z), `a ${p.kind} of block ${band}:${cell} stands in a canal, avenue or wall`);
      if (p.kind === 'lamp') { lamps++; continue; }
      if (p.kind === 'tree') trees++;
      assert.ok(laneDistance(block, p.x, p.z) > LANE / 2, `a ${p.kind} of block ${band}:${cell} stands on a lane`);
      for (const h of houses) {
        const fx = Math.sin(h.yaw), fz = Math.cos(h.yaw), dx = p.x - h.x, dz = p.z - h.z;
        const inside = Math.abs(dx * fz - dz * fx) < h.w / 2 && Math.abs(dx * fx + dz * fz) < h.d / 2;
        assert.ok(!inside, `a ${p.kind} of block ${band}:${cell} stands inside a house`);
      }
    }
  }
  assert.ok(trees > 1000 && lamps > 40, `${trees} trees, ${lamps} lamps`);
  // The avenues are lined: lamps and trees down the grand avenue east of the Quarter.
  const avenue = cityPropsIn(3000, -40, 4000, 40);
  assert.ok(avenue.filter(p => p.kind === 'lamp').length >= 40, 'the east avenue has too few lamps');
  assert.ok(avenue.filter(p => p.kind === 'tree').length >= 40, 'the east avenue has too few trees');
  assert.deepEqual(cityPropsIn(2000, -1000, 2300, -700), cityPropsIn(2000, -1000, 2300, -700));
  assert.ok(housesIn(2000, -1000, 3200, 200).some(h => h.inner));
});

test('the canals are quayed both banks, with lamps and boats, and the avenue bridges left clear', async () => {
  const { CHROMARA_CITY } = await import('../src/world/atlas/world.js');
  const { worldGround } = await import('../src/world/atlas/ground.js');
  const { nearestAvenue } = await import('../src/world/atlas/city-plan.js');
  const c = CHROMARA_CITY.canals[1];
  // A stretch of the second canal well clear of the avenues: both banks quayed all along.
  const a0 = 0.2, a1 = 0.3, r = (c.r0 + c.r1) / 2;
  const pts = [a0, a1].flatMap(a => [c.r0, c.r1].map(rr => [Math.cos(a) * rr, Math.sin(a) * rr] as const));
  const props = cityPropsIn(Math.min(...pts.map(p => p[0])) - 20, Math.min(...pts.map(p => p[1])) - 20, Math.max(...pts.map(p => p[0])) + 20, Math.max(...pts.map(p => p[1])) + 20);
  const quays = props.filter(p => p.kind === 'quay');
  for (const bank of [c.r0, c.r1]) {
    const along = quays.filter(p => Math.abs(Math.hypot(p.x, p.z) - bank) < 1).map(p => Math.atan2(p.z, p.x)).filter(a => a > a0 && a < a1).sort();
    assert.ok(along.length > ((a1 - a0) * bank) / 6 - 2, `the bank at ${bank} has gaps`);
  }
  for (const p of quays) { const av = nearestAvenue(p.x, p.z); assert.ok(av.across > av.half + 6, 'a quay stands on an avenue bridge'); }
  const boats = cityPropsIn(-15000, -15000, 15000, 15000).filter(p => p.kind === 'boat');
  assert.ok(boats.length > 20, `only ${boats.length} boats`);
  for (const b of boats) assert.equal(worldGround(b.x, b.z).kind, 'canal', 'a boat is moored out of the water');
  assert.ok(props.some(p => p.kind === 'lamp' && p.lift), 'no lamps on the quays');
  void r;
});
