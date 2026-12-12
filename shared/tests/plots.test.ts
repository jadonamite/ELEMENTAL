import test from 'node:test';
import assert from 'node:assert/strict';
import {
  dailyBill, DECAY_PER_DAY, fieldOfPlot, fieldOfZone, footprint, guildName, LAND, LAND_FIELDS, MINE, mineYield, PLOT_BORDER,
  PLOT_CELL, PLOT_GRID, PLOT_SIZE, placementRefusal, plotAt, plotDay, plotPrice, plotSite, repairCostOf, STRUCTURES,
  structurePlace, structureState, worksPlot, type Structure,
} from '../src/index.js';

const field = LAND_FIELDS.IGNIS!;
const s = (over: Partial<Structure>): Structure => ({ id: 'a', kind: 'forge', i: 0, j: 0, turned: false, condition: 100, stock: 0, ...over });

test('the Ashfield holds twelve plots that do not touch, inside the field, clear of the road', () => {
  assert.equal(field.plots.length, 12);
  assert.equal(PLOT_BORDER, 1);
  assert.equal(PLOT_GRID * PLOT_CELL + 2 * PLOT_BORDER, PLOT_SIZE);
  for (const p of field.plots) {
    assert.ok(p.x - PLOT_SIZE / 2 >= field.bounds.x0 && p.x + PLOT_SIZE / 2 <= field.bounds.x1, p.id);
    assert.ok(p.z - PLOT_SIZE / 2 >= field.bounds.z0 && p.z + PLOT_SIZE / 2 <= field.bounds.z1, p.id);
    assert.ok(Math.abs(p.x) - PLOT_SIZE / 2 >= 4, `${p.id} stays off the road`);
    assert.equal(Math.sign(p.face), -Math.sign(p.x), `${p.id} faces the road`);
    for (const q of field.plots) if (q !== p) assert.ok(Math.abs(p.x - q.x) >= PLOT_SIZE || Math.abs(p.z - q.z) >= PLOT_SIZE);
  }
  assert.equal(fieldOfZone('ashfield'), field);
  assert.equal(fieldOfPlot('ignis_07'), field);
  assert.equal(plotSite('nope'), null);
  assert.equal(plotAt('ashfield', field.plots[3]!.x + 7, field.plots[3]!.z - 7)?.id, field.plots[3]!.id);
  assert.equal(plotAt('ashfield', 0, 0), null);
  assert.equal(plotAt('sindr', field.plots[0]!.x, field.plots[0]!.z), null);
});

test('home buyers pay least, outsiders a premium, and every plot sold makes the next dearer', () => {
  assert.equal(plotPrice(field, 0, 'IGNIS'), LAND.basePrice);
  assert.equal(plotPrice(field, 0, 'AQUES'), LAND.basePrice * LAND.outsiderPremium);
  assert.ok(plotPrice(field, 6, 'IGNIS') > plotPrice(field, 5, 'IGNIS'));
  assert.equal(plotPrice(field, 12, 'IGNIS'), LAND.basePrice * (1 + LAND.scarcityStep));
  assert.equal(plotPrice(field, 99, 'IGNIS'), plotPrice(field, 12, 'IGNIS'));
});

test('structures fit the grid without overlapping, one of each but two stalls, walls on the border', () => {
  assert.equal(footprint('dojo', 0, 0, false).length, 12);
  assert.deepEqual(footprint('dojo', 1, 2, true).at(-1), [3, 5]);
  assert.equal(placementRefusal([], 'forge', 0, 0, false), null);
  assert.match(placementRefusal([], 'forge', 5, 0, false)!, /off the plot/);
  assert.match(placementRefusal([], 'dojo', 0, 5, false)!, /off the plot/);
  assert.equal(placementRefusal([], 'dojo', 0, 3, true), null);
  assert.equal(placementRefusal([], 'dojo', 0, 4, true)?.includes('off'), true);
  const one = [s({ kind: 'forge', i: 0, j: 0 })];
  assert.match(placementRefusal(one, 'mine', 2, 2, false)!, /already stands/);
  assert.equal(placementRefusal(one, 'mine', 4, 5, false)?.includes('off'), true);
  assert.equal(placementRefusal(one, 'mine', 4, 4, false), null);
  assert.match(placementRefusal(one, 'forge', 4, 4, false)!, /already has a forge/);
  const stalls = [s({ kind: 'stall', i: 0, j: 0 }), s({ kind: 'stall', i: 2, j: 0 })];
  assert.match(placementRefusal(stalls, 'stall', 4, 0, false)!, /at most 2/);
  assert.equal(placementRefusal(stalls, 'walls', 0, 0, false), null);
  assert.equal(placementRefusal([s({ kind: 'walls' })], 'stall', 0, 0, false), null, 'walls take no cells');
  assert.match(placementRefusal([], 'stall', 0.5, 0, false)!, /spot/);
});

test('a structure stands where its cells are and faces the road', () => {
  const site = field.plots[0]!; // west side, faces +x
  const at = structurePlace(site, { kind: 'stall', i: 0, j: 0, turned: false });
  assert.equal(at.x, site.x - 7 + 2);
  assert.equal(at.z, site.z - 7 + 2);
  assert.equal(at.yaw, Math.PI / 2);
  const turned = structurePlace(site, { kind: 'dojo', i: 0, j: 0, turned: true });
  assert.equal(turned.w, 6);
  assert.equal(turned.d, 8);
  assert.equal(structurePlace(field.plots[1]!, { kind: 'stall', i: 0, j: 0, turned: false }).yaw, -Math.PI / 2);
});

test('a building decays when its upkeep goes unpaid, works at half when worn and not at all as a ruin', () => {
  assert.equal(structureState(100), 'sound');
  assert.equal(structureState(49), 'worn');
  assert.equal(structureState(0), 'ruined');
  assert.equal(mineYield(100), MINE.perDay);
  assert.equal(mineYield(30), MINE.perDay / 2);
  assert.equal(mineYield(0), 0);
  assert.equal(repairCostOf('mine', 100), 0);
  assert.equal(repairCostOf('mine', 0), Math.round(STRUCTURES.mine.cost * 0.4));
  assert.equal(repairCostOf('stall', 99), 1);
  assert.deepEqual(dailyBill([s({}), s({ kind: 'mine' })]), { tax: 5, upkeep: 20, total: 25 });
});

test('a day on the plot: tax first, upkeep oldest first, decay for the rest, the mine digs and thieves come', () => {
  const structures = [s({ id: 'f', kind: 'forge' }), s({ id: 'm', kind: 'mine', i: 4, stock: 0 })];
  const full = plotDay({ purse: 100, unpaidDays: 0, structures });
  assert.equal(full.paid, 5 + 8 + 12);
  assert.deepEqual(full.decayed, []);
  assert.equal(full.dug, 4);
  assert.equal(full.stolen, 1, 'unwalled, a third of the stock goes');
  assert.equal(full.structures[1]!.stock, 3);

  const short = plotDay({ purse: 15, unpaidDays: 0, structures });
  assert.equal(short.paid, 13);
  assert.deepEqual(short.decayed, ['m']);
  assert.equal(short.structures[1]!.condition, 100 - DECAY_PER_DAY);

  const walled = plotDay({ purse: 5, unpaidDays: 0, structures: [...structures, s({ id: 'w', kind: 'walls' })] });
  assert.equal(walled.structures[0]!.condition, 100 - Math.ceil(DECAY_PER_DAY / 2), 'walls halve decay inside');
  assert.equal(walled.structures[2]!.condition, 100 - DECAY_PER_DAY, 'the walls themselves decay in full');
  assert.equal(walled.stolen, 0);
  assert.equal(walled.structures[1]!.stock, 4);

  const ruin = plotDay({ purse: 100, unpaidDays: 0, structures: [s({ id: 'r', kind: 'mine', condition: 0, stock: 2 })] });
  assert.equal(ruin.paid, 5, 'a ruin costs no upkeep');
  assert.equal(ruin.dug, 0);

  const capped = plotDay({ purse: 100, unpaidDays: 0, structures: [s({ kind: 'mine', stock: MINE.cap }), s({ id: 'w', kind: 'walls' })] });
  assert.equal(capped.dug, 0);

  assert.equal(plotDay({ purse: 0, unpaidDays: 3, structures }).unpaidDays, 4);
  const gone = plotDay({ purse: 0, unpaidDays: LAND.forfeitDays - 1, structures });
  assert.equal(gone.forfeit, true);
  assert.deepEqual(gone.structures, []);
  assert.equal(plotDay({ purse: 5, unpaidDays: 6, structures: [] }).unpaidDays, 0, 'paying the tax clears the count');
});

test('owners and guild members work a plot; guild names are checked', () => {
  assert.equal(worksPlot({ owner: 'a', guild: null }, 'a', null), true);
  assert.equal(worksPlot({ owner: 'a', guild: null }, 'b', null), false);
  assert.equal(worksPlot({ owner: 'a', guild: 'g' }, 'b', 'g'), true);
  assert.equal(worksPlot({ owner: 'a', guild: 'g' }, 'a', null), false);
  assert.deepEqual(guildName('  The  Ash  Wardens '), { ok: true, name: 'The Ash Wardens' });
  assert.equal(guildName('ab').ok, false);
  assert.equal(guildName('<script>').ok, false);
  assert.equal(guildName(42).ok, false);
});
