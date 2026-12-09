// Compile-time check that the real Zama SDK fits the shape zamaFhe expects. Emits nothing at runtime.
import type { ZamaSDK } from "@zama-fhe/sdk";
import type { ZamaSdkLike } from "./fhe.js";

export type ZamaSdkFits = ZamaSDK extends ZamaSdkLike ? true : never;
const fits: ZamaSdkFits = true;
void fits;
