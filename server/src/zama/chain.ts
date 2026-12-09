// One RPC endpoint (never rotated: a node a block behind reports fresh handles as not allowed),
// and the fee rule every server-sent transaction follows: the node's suggested tip, floored, with
// a ceiling above which nothing is sent.
import { createPublicClient, createWalletClient, http, type Account, type Hex, type PublicClient } from 'viem';
import { sepolia } from 'viem/chains';
import type { ZamaSettings } from './settings.js';

let publicClient: PublicClient | null = null;

export function chainClient(s: ZamaSettings): PublicClient {
  return (publicClient ??= createPublicClient({ chain: sepolia, transport: http(s.rpcUrl) }) as PublicClient);
}

export class FeeCeilingError extends Error {}

export async function feesNow(s: ZamaSettings): Promise<{ maxPriorityFeePerGas: bigint; maxFeePerGas: bigint }> {
  const client = chainClient(s);
  const [suggested, block] = await Promise.all([client.estimateMaxPriorityFeePerGas(), client.getBlock({ blockTag: 'latest' })]);
  const maxPriorityFeePerGas = suggested > s.minTipWei ? suggested : s.minTipWei;
  const maxFeePerGas = 2n * (block.baseFeePerGas ?? 0n) + maxPriorityFeePerGas;
  if (maxFeePerGas > s.maxFeeWei) throw new FeeCeilingError(`fee ${maxFeePerGas} wei is above the ceiling ${s.maxFeeWei}`);
  return { maxPriorityFeePerGas, maxFeePerGas };
}

export async function sendFrom(s: ZamaSettings, account: Account, call: { to: Hex; data: Hex }): Promise<Hex> {
  const wallet = createWalletClient({ account, chain: sepolia, transport: http(s.rpcUrl) });
  return wallet.sendTransaction({ ...call, ...(await feesNow(s)) });
}
