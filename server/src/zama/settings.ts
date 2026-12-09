// Chain settings for the game server. Off (null) unless ZAMA_RPC_URL, ZAMA_SERVER_MNEMONIC and
// ZAMA_TREASURY_KEY are set; with chain off, signed-in players play on the server ledger as before.
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { keccak256, toBytes, type Hex } from 'viem';
import { mnemonicToAccount, privateKeyToAccount, type HDAccount, type PrivateKeyAccount } from 'viem/accounts';
import { parseCatalogue, parseDeployment, type CatalogueItem, type Deployment } from '@elemental/holdings';

export interface ZamaSettings {
  deployment: Deployment;
  catalogue: Map<string, CatalogueItem>;
  rpcUrl: string;
  /** Relayer pool: each player is assigned one, and binds encrypted inputs to its address. */
  relayers: HDAccount[];
  treasury: PrivateKeyAccount;
  /** Lowest tip offered and highest max fee accepted, in wei. */
  minTipWei: bigint;
  maxFeeWei: bigint;
  /** Each keeper's own on-chain purse, derived from the server secret. */
  keeper(keeperId: string): HDAccount;
}

const ROOT = path.resolve(import.meta.dirname, '../../..');
let cached: ZamaSettings | null | undefined;

export function zamaSettings(): ZamaSettings | null {
  if (cached !== undefined) return cached;
  const rpcUrl = process.env.ZAMA_RPC_URL, mnemonic = process.env.ZAMA_SERVER_MNEMONIC, treasuryKey = process.env.ZAMA_TREASURY_KEY;
  if (!rpcUrl || !mnemonic || !treasuryKey) return (cached = null);
  const network = process.env.ZAMA_NETWORK ?? 'sepolia';
  const count = Math.max(1, Math.min(32, Number(process.env.ZAMA_RELAYER_COUNT ?? 4)));
  const keepers = new Map<string, HDAccount>();
  cached = {
    deployment: parseDeployment(JSON.parse(readFileSync(path.join(ROOT, 'deployments', `${network}.json`), 'utf8'))),
    catalogue: parseCatalogue(JSON.parse(readFileSync(path.join(ROOT, 'deployments', 'items.json'), 'utf8'))),
    rpcUrl,
    relayers: Array.from({ length: count }, (_, i) => mnemonicToAccount(mnemonic, { accountIndex: 1, addressIndex: i })),
    treasury: privateKeyToAccount(treasuryKey as Hex),
    minTipWei: BigInt(process.env.ZAMA_MIN_TIP_WEI ?? '1000000'),
    maxFeeWei: BigInt(Math.round(Number(process.env.ZAMA_MAX_FEE_GWEI ?? '1') * 1e9)),
    keeper(keeperId) {
      let k = keepers.get(keeperId);
      if (!k) {
        const index = Number(BigInt(keccak256(toBytes(keeperId))) % 2_000_000_000n);
        k = mnemonicToAccount(mnemonic, { accountIndex: 2, addressIndex: index });
        keepers.set(keeperId, k);
      }
      return k;
    },
  };
  return cached;
}

/** Tests and scripts swap settings in. */
export function setZamaSettings(settings: ZamaSettings | null): void {
  cached = settings;
}
