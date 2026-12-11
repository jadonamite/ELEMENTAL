// Every relayed player action: which contract checks it, the arguments the player signs, and the
// EIP-712 message. The contract recomputes args = keccak256(abi.encode(<signed args>)) and checks
// the signature, so the same values must be hashed here and passed in the call (see relay.ts).
import { encodeAbiParameters, keccak256, parseAbiParameters, toBytes, type Address, type Hex } from "viem";
import type { Deployment } from "./deployment.js";

export const ACTIONS = {
  "chroma.transfer": { contract: "chroma", domain: "ELEMENTAL Chroma", args: "address to, bytes32 encryptedAmount", encrypted: true },
  "chroma.setOperator": { contract: "chroma", domain: "ELEMENTAL Chroma", args: "address operator, uint48 until", encrypted: false },
  "items.transfer": { contract: "items", domain: "ELEMENTAL Items", args: "address to, uint256 id, bytes32 encryptedAmount", encrypted: true },
  "items.setOperator": { contract: "items", domain: "ELEMENTAL Items", args: "address operator, uint48 until", encrypted: false },
  "notes.bank": { contract: "notes", domain: "ELEMENTAL Notes", args: "bytes32 encryptedAmount", encrypted: true },
  "notes.withdraw": { contract: "notes", domain: "ELEMENTAL Notes", args: "bytes32 encryptedAmount", encrypted: true },
  "notes.issue": { contract: "notes", domain: "ELEMENTAL Notes", args: "bytes32 encryptedAmount", encrypted: true },
  "notes.transferNote": { contract: "notes", domain: "ELEMENTAL Notes", args: "uint256 noteId, address to", encrypted: false },
  "notes.redeem": { contract: "notes", domain: "ELEMENTAL Notes", args: "uint256 noteId", encrypted: false },
  "drawing.move": { contract: "drawing", domain: "ELEMENTAL Drawing", args: "address to", encrypted: false },
  "drawing.reveal": { contract: "drawing", domain: "ELEMENTAL Drawing", args: "", encrypted: false },
  "loot.open": { contract: "loot", domain: "ELEMENTAL Loot", args: "uint256 chestId", encrypted: false },
  "loot.hand": { contract: "loot", domain: "ELEMENTAL Loot", args: "uint256 chestId, address to", encrypted: false },
  "market.buy": { contract: "market", domain: "ELEMENTAL Market", args: "bytes32 keeper, uint256 itemId, uint64 count, bytes32 encryptedPrice", encrypted: true },
  "market.sell": { contract: "market", domain: "ELEMENTAL Market", args: "bytes32 keeper, uint256 itemId, uint64 count, bytes32 encryptedPrice", encrypted: true },
  "gate.declare": { contract: "gate", domain: "ELEMENTAL Gate", args: "bytes32 encryptedValue", encrypted: true },
  "rumours.buy": { contract: "rumours", domain: "ELEMENTAL Rumours", args: "uint256 rumourId", encrypted: false },
  "maps.hand": { contract: "maps", domain: "ELEMENTAL Maps", args: "uint256 mapId, address to", encrypted: false },
} as const;

export type ActionName = keyof typeof ACTIONS;
export type ContractName = (typeof ACTIONS)[ActionName]["contract"];

/** The contract's ACTION_* constant: keccak256 of the action name. */
export const actionId = (name: ActionName): Hex => keccak256(toBytes(name));

export function actionTarget(d: Deployment, name: ActionName): Address {
  const a = d[ACTIONS[name].contract];
  if (!a) throw new Error(`${ACTIONS[name].contract} is not deployed`);
  return a;
}

/** keccak256(abi.encode(<signed args>)), as the contract computes it. */
export function argsHash(name: ActionName, args: readonly unknown[]): Hex {
  const spec = ACTIONS[name].args;
  return keccak256(spec ? encodeAbiParameters(parseAbiParameters(spec), args as any) : "0x");
}

export const ACTION_TYPES = {
  Action: [
    { name: "player", type: "address" },
    { name: "action", type: "bytes32" },
    { name: "args", type: "bytes32" },
    { name: "nonce", type: "uint256" },
    { name: "deadline", type: "uint64" },
  ],
} as const;

export function actionTypedData(d: Deployment, name: ActionName, player: Address, args: readonly unknown[], nonce: bigint, deadline: bigint) {
  return {
    domain: { name: ACTIONS[name].domain, version: "1", chainId: d.chainId, verifyingContract: actionTarget(d, name) },
    types: ACTION_TYPES,
    primaryType: "Action" as const,
    message: { player, action: actionId(name), args: argsHash(name, args), nonce, deadline },
  };
}

/** A fresh random nonce. The contract only needs it unused for this player, so no counter is kept. */
export function randomNonce(): bigint {
  const b = new Uint8Array(32);
  globalThis.crypto.getRandomValues(b);
  return BigInt("0x" + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join(""));
}
