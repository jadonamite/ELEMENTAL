// Encryption and decryption for keys the server holds (the treasury, keepers). One SDK per key,
// because a decryption permit is signed by the key that reads.
import { ZamaSDK } from '@zama-fhe/sdk';
import { sepolia as sepoliaFhe } from '@zama-fhe/sdk/chains';
import { node } from '@zama-fhe/sdk/node';
import { createConfig } from '@zama-fhe/sdk/viem';
import { createWalletClient, http, type Account, type Address, type Hex } from 'viem';
import { sepolia } from 'viem/chains';
import { zamaFhe, type Fhe } from '@elemental/holdings';
import { chainClient } from './chain.js';
import type { ZamaSettings } from './settings.js';

const sdks = new Map<string, Fhe>();

export function fheFor(s: ZamaSettings, account: Account): Fhe {
  const key = account.address.toLowerCase();
  let fhe = sdks.get(key);
  if (!fhe) {
    const chain = { ...sepoliaFhe, network: s.rpcUrl } as const;
    const sdk = new ZamaSDK(createConfig({
      chains: [chain],
      publicClient: chainClient(s) as any,
      walletClient: createWalletClient({ account, chain: sepolia, transport: http(s.rpcUrl) }),
      relayers: { [chain.id]: node() },
    } as any));
    fhe = zamaFhe(sdk as any);
    sdks.set(key, fhe);
  }
  return fhe;
}

/** Encrypts an amount the server's own key will send, bound to (that key, the target contract). */
export function encryptAs(s: ZamaSettings, account: Account, contract: Address, value: bigint): Promise<{ handle: Hex; inputProof: Hex }> {
  return fheFor(s, account).encrypt64(value, contract, account.address);
}
