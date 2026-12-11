// The relay request: what the browser sends the server, and how the server checks and encodes it.
// Every relayed call is (player, ...signed args, inputProof if encrypted, auth), so the args the
// player signed are exactly the args the call carries.
import { encodeFunctionData, getAddress, isHex, parseAbiParameters, verifyTypedData, type Address, type Hex } from "viem";
import { chromaAbi, drawingAbi, gateAbi, itemsAbi, lootAbi, mapsAbi, marketAbi, notesAbi, rumoursAbi } from "./abi.js";
import { ACTIONS, actionTarget, actionTypedData, type ActionName } from "./actions.js";
import type { Deployment } from "./deployment.js";

/** JSON-safe: numbers are decimal strings, so it survives fetch and a queue unchanged. */
export interface RelayRequest {
  action: ActionName;
  player: Address;
  args: string[];
  inputProof?: Hex;
  auth: { nonce: string; deadline: string; signature: Hex };
}

const CALLS = {
  "chroma.transfer": { abi: chromaAbi, fn: "transferFor" },
  "chroma.setOperator": { abi: chromaAbi, fn: "setOperatorFor" },
  "items.transfer": { abi: itemsAbi, fn: "transferFor" },
  "items.setOperator": { abi: itemsAbi, fn: "setOperatorFor" },
  "notes.bank": { abi: notesAbi, fn: "bank" },
  "notes.withdraw": { abi: notesAbi, fn: "withdraw" },
  "notes.issue": { abi: notesAbi, fn: "issue" },
  "notes.transferNote": { abi: notesAbi, fn: "transferNote" },
  "notes.redeem": { abi: notesAbi, fn: "redeem" },
  "drawing.move": { abi: drawingAbi, fn: "move" },
  "drawing.reveal": { abi: drawingAbi, fn: "reveal" },
  "loot.open": { abi: lootAbi, fn: "open" },
  "loot.hand": { abi: lootAbi, fn: "hand" },
  "market.buy": { abi: marketAbi, fn: "offerToBuy" },
  "market.sell": { abi: marketAbi, fn: "offerToSell" },
  "gate.declare": { abi: gateAbi, fn: "declare" },
  "rumours.buy": { abi: rumoursAbi, fn: "buy" },
  "maps.hand": { abi: mapsAbi, fn: "hand" },
} as const satisfies Record<ActionName, { abi: readonly unknown[]; fn: string }>;

export class RelayRejected extends Error {}

/** The signed args in their ABI types, from the request's strings. */
export function typedArgs(name: ActionName, args: readonly string[]): unknown[] {
  const spec = ACTIONS[name].args;
  const params = spec ? parseAbiParameters(spec) : [];
  if (args.length !== params.length) throw new RelayRejected(`${name} takes ${params.length} args, got ${args.length}`);
  return params.map((p, i) => {
    const v = args[i];
    if (typeof v !== "string") throw new RelayRejected(`${name} arg ${p.name} is not a string`);
    if (p.type === "address") return getAddress(v);
    if (p.type === "bytes32") {
      if (!isHex(v) || v.length !== 66) throw new RelayRejected(`${name} arg ${p.name} is not bytes32`);
      return v;
    }
    if (p.type.startsWith("uint")) {
      if (!/^\d+$/.test(v)) throw new RelayRejected(`${name} arg ${p.name} is not a decimal integer`);
      return BigInt(v);
    }
    throw new RelayRejected(`${name} arg type ${p.type} is not handled`);
  });
}

/** The transaction the relayer sends for a request: target contract and calldata. */
export function encodeRelayCall(d: Deployment, req: RelayRequest): { to: Address; data: Hex } {
  const name = req.action;
  if (!(name in ACTIONS)) throw new RelayRejected(`unknown action ${String(name)}`);
  const args = typedArgs(name, req.args);
  const auth = { nonce: BigInt(req.auth.nonce), deadline: BigInt(req.auth.deadline), signature: req.auth.signature };
  const callArgs = ACTIONS[name].encrypted
    ? [getAddress(req.player), ...args, proofOf(req), auth]
    : [getAddress(req.player), ...args, auth];
  const { abi, fn } = CALLS[name];
  return { to: actionTarget(d, name), data: encodeFunctionData({ abi: abi as any, functionName: fn, args: callArgs }) };
}

function proofOf(req: RelayRequest): Hex {
  if (!req.inputProof || !isHex(req.inputProof)) throw new RelayRejected(`${req.action} needs an inputProof`);
  return req.inputProof;
}

export interface CheckOptions {
  /** Unix seconds; defaults to the local clock. */
  now?: bigint;
  /** Refuse deadlines further out than this, so a request cannot be held for long. Default 3600. */
  maxDeadlineSeconds?: bigint;
  /** A viem public client: checks smart-account (ERC-1271) signatures too. Without it, plain keys only. */
  client?: { verifyTypedData(args: any): Promise<boolean> };
}

/**
 * The server's check before paying for a transaction: known action, well-formed args, a deadline
 * that is live and not too far out, and a valid player signature. Returns the call to send.
 * The contract checks all of this again (and the nonce); this only avoids paying for doomed calls.
 */
export async function checkRelayRequest(d: Deployment, req: RelayRequest, opts: CheckOptions = {}) {
  const call = encodeRelayCall(d, req);
  const now = opts.now ?? BigInt(Math.floor(Date.now() / 1000));
  const deadline = BigInt(req.auth.deadline);
  if (deadline < now) throw new RelayRejected("signature expired");
  if (deadline > now + (opts.maxDeadlineSeconds ?? 3600n)) throw new RelayRejected("deadline too far out");
  const typed = actionTypedData(d, req.action, getAddress(req.player), typedArgs(req.action, req.args), BigInt(req.auth.nonce), deadline);
  const verify = opts.client ? opts.client.verifyTypedData.bind(opts.client) : verifyTypedData;
  const ok = await verify({ address: getAddress(req.player), signature: req.auth.signature, ...typed });
  if (!ok) throw new RelayRejected("signature does not match the player");
  return call;
}
