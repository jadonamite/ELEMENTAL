import assert from 'node:assert/strict';
import test from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { decodeFunctionData, encodeAbiParameters, encodeEventTopics, type Hex } from 'viem';
import { generatePrivateKey, privateKeyToAccount } from 'viem/accounts';
import { mapsAbi } from '@elemental/holdings';
import { TREASURE, offsetIn } from '@elements/shared';
import { migrateDatabase, setDatabase } from '../src/db.js';
import { ChainQueue } from '../src/zama/queue.js';
import { CACHE_TABLE, MapDesk } from '../src/zama/maps.js';
import { buryCache, dig, digOnChain, holdsMap, mapChainSettled, mapsOf, takePinnedMap, useMapChain, type MapChain } from '../src/story/treasureService.js';

const MAPS_AT = '0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B';
const WALLET = '0x00000000000000000000000000000000000000A1';
const H = (n: number) => `0x${n.toString(16).padStart(64, '0')}` as Hex;
const T0 = 1_700_000_000_000;
const fixed = (n: number) => () => n;

function log(name: 'Dug' | 'DigSettled', args: Record<string, unknown>) {
  const topics = encodeEventTopics({ abi: mapsAbi, eventName: name, args: args as any });
  const data = name === 'Dug'
    ? encodeAbiParameters([{ type: 'bytes32' }], [args.found as Hex])
    : encodeAbiParameters([{ type: 'bool' }, { type: 'bool' }], [args.found as boolean, args.claimed as boolean]);
  return { address: MAPS_AT, topics, data, blockHash: H(1), blockNumber: 1n, logIndex: 0, transactionHash: H(2), transactionIndex: 0, removed: false };
}

test('the map desk buries from the cache table, draws for the wallet, and settles a dig with its proof', async () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const sent: Hex[] = [];
  const calls = () => sent.map((d) => decodeFunctionData({ abi: mapsAbi, data: d }));
  const receipts = new Map<Hex, any>();
  const client = {
    readContract: async ({ functionName }: any) => {
      if (functionName === 'unsettledBefore') return [8n];
      if (functionName === 'digOf') return [3n, WALLET, H(8), false];
      if (functionName === 'claimOf') return 9n;
      return [true, false, 0, 0, 128, 2, H(5), H(6)];
    },
    waitForTransactionReceipt: async ({ hash }: { hash: Hex }) => receipts.get(hash) ?? { status: 'success', logs: [] },
  };
  const queue = new ChainQueue({ db, client: client as any, log: () => {}, send: async (_s, call) => {
    sent.push(call.data);
    const hash = H(100 + sent.length);
    const c = decodeFunctionData({ abi: mapsAbi, data: call.data });
    if (c.functionName === 'dig') receipts.set(hash, { status: 'success', logs: [log('Dug', { digId: 9n, cacheId: 3n, digger: WALLET, found: H(7) })] });
    if (c.functionName === 'confirmDig') receipts.set(hash, { status: 'success', logs: [log('DigSettled', { digId: 9n, cacheId: 3n, digger: WALLET, found: true, claimed: true })] });
    return hash;
  } });
  const settings = { relayers: [privateKeyToAccount(generatePrivateKey())], deployment: { chainId: 11155111, maps: MAPS_AT, chroma: MAPS_AT, items: MAPS_AT, notes: MAPS_AT, carried: MAPS_AT } } as any;
  const wallets = { of: (a: string) => a === 'holder' ? { accountId: a, address: WALLET, relayer: 0 } as any : null, byAddress: () => null };
  const encrypted: bigint[] = [];
  const encrypt = async (_s: unknown, _c: unknown, v: bigint) => { encrypted.push(v); return { handle: H(77), inputProof: '0xee' as Hex }; };
  const desk = new MapDesk({ settings, queue, client: client as any, encrypt, fhe: () => ({ publicDecrypt: async (h: Hex) => ({ value: h === H(8) ? 0n : 1n, proof: '0xab' as Hex }) }) }, wallets);
  assert.equal(desk.canHold('holder'), true);
  assert.equal(desk.canHold('nobody'), false);
  const square = { id: 'sq', name: 'Sq', near: 'n', cornerX: -64, cornerZ: 32, size: 128 } as any;
  await desk.bury(3, square);
  assert.deepEqual(calls()[0]!.args, [3n, -64, 32, 128, TREASURE.reach, CACHE_TABLE]);
  await desk.drawMap(4, 3, 'holder');
  assert.deepEqual(calls()[1]!.args, [4n, 3n, WALLET]);
  await assert.rejects(desk.drawMap(5, 3, 'nobody'), /wallet/);
  assert.deepEqual(await desk.dig(3, 'holder', 10, 20, 'k', 4), { found: true, claimed: true });
  // The spot goes encrypted; on a find the earlier dig still waiting is settled too, so the claim is judged.
  assert.deepEqual(encrypted, [10n * 65536n + 20n]);
  assert.deepEqual(calls().slice(2).map((c) => c.functionName), ['dig', 'confirmDig', 'confirmDig']);
  assert.deepEqual(calls()[2]!.args, [4n, WALLET, H(77), '0xee']);
  assert.deepEqual(calls()[3]!.args, [9n, true, '0xab']);
  assert.deepEqual(calls()[4]!.args, [8n, false, '0xab']);
  const sealed = await desk.sealedFor(3);
  assert.deepEqual(sealed, { contract: MAPS_AT, claimed: false, x: H(5), z: H(6) });
  db.close();
});

function chainSetup(opts: { buryFails?: boolean; finds?: boolean } = {}) {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  const log: string[] = [];
  const fake: MapChain = {
    canHold: (a) => a === 'walleted',
    bury: async (id) => { log.push(`bury ${id}`); if (opts.buryFails) throw new Error('refused'); },
    drawMap: async (mapId, cacheId, a) => { log.push(`draw ${mapId} ${cacheId} ${a}`); },
    dig: async (cacheId, a, x, z) => { log.push(`dig ${cacheId} ${a} ${x} ${z}`); return { found: !!opts.finds, claimed: !!opts.finds }; },
  };
  useMapChain(fake);
  return { db, log };
}

test('a chest map for a player with a wallet is sealed on chain: the server forgets the spot', async () => {
  const { db, log } = chainSetup({ finds: true });
  try {
    const out = buryCache({ source: 'chest', holder: 'walleted', now: T0 }, db, fixed(0))!;
    assert.equal(mapsOf('walleted', db)[0]!.pending, true);
    await mapChainSettled();
    assert.deepEqual(log, [`bury ${out.cacheId}`, `draw ${out.mapId} ${out.cacheId} walleted`]);
    const [map] = mapsOf('walleted', db);
    assert.equal(map!.onChain, true);
    assert.equal(map!.pending, false);
    assert.equal(map!.spot, null);
    assert.equal(holdsMap('walleted', out.cacheId, db), true);
    const row = db.prepare('SELECT spot_x, spot_z FROM caches WHERE id = ?').get(out.cacheId) as { spot_x: number; spot_z: number };
    assert.deepEqual([row.spot_x, row.spot_z], [-1, -1]);
    // The ledger can't judge it; the dig goes to the contract with the offset inside the square.
    const at = { x: out.square.cornerX + 5.5, z: out.square.cornerZ + 9.2 };
    const local = dig('walleted', at, T0 + 1, db);
    assert.equal(local.found, false);
    assert.ok(!local.found && local.sealed?.[0] === out.cacheId);
    const v = await digOnChain('walleted', out.square, local.found ? [] : local.sealed!, offsetIn(out.square, at.x, at.z), T0 + 1, db);
    assert.equal(v.found, true);
    assert.ok(log.at(-1)!.startsWith(`dig ${out.cacheId} walleted 5 9`));
    assert.deepEqual(mapsOf('walleted', db), [], 'the claimed cache leaves the satchel');
  } finally { useMapChain(null); db.close(); }
});

test('a sealed map the digger\'s wallet handed elsewhere is not dug for them, and the ledger moves it to the holder on chain', async () => {
  const { db, log } = chainSetup({ finds: true });
  let holder = 'walleted';
  const c = { canHold: (a: string) => a === 'walleted' || a === 'friend', bury: async () => {}, drawMap: async () => {},
    dig: async (cacheId: number, a: string) => { log.push(`dig ${cacheId} ${a}`); return { found: true, claimed: true }; },
    holderOf: async () => holder } satisfies MapChain;
  useMapChain(c);
  try {
    const out = buryCache({ source: 'chest', holder: 'walleted', now: T0 }, db, fixed(0))!;
    await mapChainSettled();
    holder = 'wallet:0x00000000000000000000000000000000000000ee';
    const at = { x: out.square.cornerX + 5.5, z: out.square.cornerZ + 9.2 };
    const v = await digOnChain('walleted', out.square, [out.cacheId], offsetIn(out.square, at.x, at.z), T0 + 1, db);
    assert.equal(v.found, false);
    assert.equal(log.filter((l) => l.startsWith('dig')).length, 0, 'nothing is dug on chain for a map they no longer hold');
    assert.deepEqual(mapsOf('walleted', db), []);
    assert.equal((db.prepare('SELECT holder FROM treasure_maps WHERE id = ?').get(out.mapId) as { holder: string }).holder, holder);
  } finally { useMapChain(null); db.close(); }
});

test('without a wallet, or when the chain refuses the burial, the map stays on the ledger and still works', async () => {
  const { db } = chainSetup({ buryFails: true });
  try {
    const plain = buryCache({ source: 'chest', holder: 'plain', now: T0 }, db, fixed(3))!;
    assert.equal(mapsOf('plain', db)[0]!.onChain, false);
    const failed = buryCache({ source: 'chest', holder: 'walleted', now: T0 }, db, fixed(3))!;
    await mapChainSettled();
    const [map] = mapsOf('walleted', db);
    assert.equal(map!.onChain, false);
    assert.deepEqual(map!.spot, { x: 3, z: 3 });
    const at = { x: failed.square.cornerX + 3.5, z: failed.square.cornerZ + 3.5 };
    assert.equal(dig('walleted', at, T0 + 1, db).found, true);
    assert.ok(plain.cacheId !== failed.cacheId);
  } finally { useMapChain(null); db.close(); }
});

test('a board map is sealed when someone with a wallet takes it', async () => {
  const { db, log } = chainSetup();
  try {
    const out = buryCache({ source: 'board', rumourId: 1, now: T0 }, db, fixed(2))!;
    assert.deepEqual(log, [], 'nothing goes to the chain until a holder takes it');
    takePinnedMap('walleted', db);
    await mapChainSettled();
    assert.deepEqual(log, [`bury ${out.cacheId}`, `draw ${out.mapId} ${out.cacheId} walleted`]);
    assert.equal(mapsOf('walleted', db)[0]!.spot, null);
  } finally { useMapChain(null); db.close(); }
});

test('a cache dug up on chain is listed among the digger\'s chests, under the chest id Maps.sol rolls', async () => {
  const { cacheChestIdOf, chestOfPile } = await import('@elemental/holdings');
  const { LootDesk } = await import('../src/zama/loot.js');
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  db.prepare("INSERT INTO caches (id, square, spot_x, spot_z, buried_at, claimed_by, claimed_at, chain) VALUES (4, 'sq', -1, -1, 1, 'digger', 50, 2)").run();
  db.prepare("INSERT INTO caches (id, square, spot_x, spot_z, buried_at, claimed_by, claimed_at, chain) VALUES (5, 'sq', 3, 3, 1, 'digger', 60, 0)").run();
  const desk = new LootDesk({ deployment: {} } as any, db, {} as any, {} as any);
  const chests = desk.chestsOf('digger');
  assert.deepEqual(chests.map((c) => c.pileId), ['cache:4'], 'a ledger cache dropped its loot as a pile instead');
  assert.equal(chests[0]!.chestId, cacheChestIdOf(4).toString());
  assert.equal(chestOfPile('cache:4'), cacheChestIdOf(4));
  db.close();
});

test('a burial cut off by a restart goes back to the ledger, with the spot it kept', async () => {
  const db = new DatabaseSync(':memory:');
  migrateDatabase(db);
  setDatabase(db);
  let release!: () => void;
  useMapChain({ canHold: () => true, bury: () => new Promise<void>((r) => { release = r; }), drawMap: async () => {}, dig: async () => ({ found: false, claimed: false }) });
  try {
    const out = buryCache({ source: 'chest', holder: 'walleted', now: T0 }, db, fixed(4))!;
    assert.equal(mapsOf('walleted', db)[0]!.spot, null, 'hidden while it is being sealed');
    // The server restarts: the new process takes up the chain again.
    useMapChain({ canHold: () => true, bury: async () => {}, drawMap: async () => {}, dig: async () => ({ found: false, claimed: false }) }, db);
    assert.deepEqual(mapsOf('walleted', db)[0]!.spot, { x: 4, z: 4 });
    const at = { x: out.square.cornerX + 4.5, z: out.square.cornerZ + 4.5 };
    assert.equal(dig('walleted', at, T0 + 1, db).found, true);
    release();
    await mapChainSettled();
  } finally { useMapChain(null); db.close(); }
});
