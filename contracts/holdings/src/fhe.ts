// Encryption and user decryption, kept behind a small interface so the same holdings code runs on
// the Zama browser SDK and on the Hardhat mock.
import type { Address, Hex } from "viem";

export interface Fhe {
  /** Encrypts a uint64 bound to (user, contract). For relayed calls, user is the relayer's address. */
  encrypt64(value: bigint, contract: Address, user: Address): Promise<{ handle: Hex; inputProof: Hex }>;
  /** Decrypts a handle the player is allowed to read (any unsigned type, as a bigint). */
  decrypt64(handle: Hex, contract: Address): Promise<bigint>;
  /** Signs the decryption permit for these contracts, if the implementation needs one. */
  grantPermit?(contracts: Address[]): Promise<void>;
  /** Decrypts a handle made publicly decryptable, with the proof a contract checks (FHE.checkSignatures). */
  publicDecrypt?(handle: Hex): Promise<{ value: bigint; proof: Hex }>;
  /** Decrypts several public handles under one proof, as a contract checks them together. */
  publicDecryptMany?(handles: Hex[]): Promise<{ values: bigint[]; proof: Hex }>;
}

/** The part of `ZamaSDK` (@zama-fhe/sdk 3.9.x) this package uses. */
export interface ZamaSdkLike {
  encrypt(params: { values: readonly { type: "euint64"; value: bigint }[]; contractAddress: Address; userAddress: Address }): Promise<{ readonly encryptedValues: readonly Hex[]; inputProof: Hex }>;
  decryption: { decryptValues(inputs: { encryptedValue: Hex; contractAddress: Address }[]): Promise<Record<Hex, unknown>> };
  permits: { grantPermit(contracts: Address[]): Promise<void> };
  relayer: {
    decryptPublicValuesWithSignatures(params: { encryptedValues: Hex[] }): Promise<{
      clearValues: readonly { value: unknown }[];
      checkSignaturesArgs: { decryptionProof: Hex };
    }>;
  };
}

export function zamaFhe(sdk: ZamaSdkLike): Fhe {
  return {
    async encrypt64(value, contract, user) {
      const r = await sdk.encrypt({ values: [{ type: "euint64", value }], contractAddress: contract, userAddress: user });
      const handle = r.encryptedValues[0];
      if (!handle) throw new Error("encrypt returned no handle");
      return { handle, inputProof: r.inputProof };
    },
    async decrypt64(handle, contract) {
      const out = await sdk.decryption.decryptValues([{ encryptedValue: handle, contractAddress: contract }]);
      const v = out[handle] ?? out[handle.toLowerCase() as Hex];
      if (v === undefined) throw new Error(`no clear value for ${handle}`);
      return BigInt(v as bigint);
    },
    grantPermit: (contracts) => sdk.permits.grantPermit(contracts),
    async publicDecrypt(handle) {
      const r = await sdk.relayer.decryptPublicValuesWithSignatures({ encryptedValues: [handle] });
      const v = r.clearValues[0]?.value;
      if (v === undefined) throw new Error(`no public value for ${handle}`);
      return { value: BigInt(v as bigint), proof: r.checkSignaturesArgs.decryptionProof };
    },
    async publicDecryptMany(handles) {
      const r = await sdk.relayer.decryptPublicValuesWithSignatures({ encryptedValues: handles });
      const values = handles.map((h, i) => {
        const v = r.clearValues[i]?.value;
        if (v === undefined) throw new Error(`no public value for ${h}`);
        return BigInt(v as bigint);
      });
      return { values, proof: r.checkSignaturesArgs.decryptionProof };
    },
  };
}

/**
 * A read refused because the decryption service has not yet seen a grant made in a recent block.
 * The SDK reports it as NOT_ENTITLED (older versions: "not authorized"); asking again shortly succeeds.
 */
export function grantNotSeenYet(e: unknown): boolean {
  for (let x: any = e; x; x = x.cause) {
    if (x.code === "NOT_ENTITLED" || /not (yet )?(authori[sz]ed|entitled)/i.test(String(x.message ?? x))) return true;
  }
  return false;
}
