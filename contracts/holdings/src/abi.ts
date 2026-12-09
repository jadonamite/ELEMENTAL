// The slice of each contract's interface this package calls. Encrypted values (euint64,
// externalEuint64) are bytes32 handles on the wire.
import { keccak256, parseAbi, toBytes } from "viem";

const AUTH = "struct Auth { uint256 nonce; uint64 deadline; bytes signature; }";

export const chromaAbi = parseAbi([
  AUTH,
  "function transferFor(address player, address to, bytes32 encryptedAmount, bytes inputProof, Auth auth) returns (bytes32)",
  "function setOperatorFor(address player, address operator, uint48 until, Auth auth)",
  "function confidentialTransfer(address to, bytes32 encryptedAmount, bytes inputProof) returns (bytes32)",
  "function confidentialBalanceOf(address account) view returns (bytes32)",
  "function isOperator(address holder, address spender) view returns (bool)",
  "event ConfidentialTransfer(address indexed from, address indexed to, bytes32 indexed amount)",
]);

export const itemsAbi = parseAbi([
  AUTH,
  "function transferFor(address player, address to, uint256 id, bytes32 encryptedAmount, bytes inputProof, Auth auth) returns (bytes32)",
  "function setOperatorFor(address player, address operator, uint48 until, Auth auth)",
  "function confidentialBalanceOf(address account, uint256 id) view returns (bytes32)",
  "function isOperator(address holder, address spender) view returns (bool)",
  "function itemInfo(uint256 id) view returns (uint64 basePrice, bool taxable, bool isDefined)",
  "event ConfidentialTransfer(address indexed from, address indexed to, uint256 indexed id, bytes32 amount)",
]);

export const carriedAbi = parseAbi([
  "function setUntracked(address account, bool untracked)",
  "function untracked(address account) view returns (bool)",
]);

export const drawingAbi = parseAbi([
  "struct Auth { uint256 nonce; uint64 deadline; bytes signature; }",
  "function stageOf(address player) view returns (uint8)",
  "function resultOf(address player) view returns (bytes32)",
  "function openResultOf(address player) view returns (uint8)",
  "function rise(address player) returns (bytes32)",
  "function move(address from, address to, Auth auth)",
  "function reveal(address player, Auth auth)",
  "function confirmReveal(address player, uint8 result, bytes decryptionProof)",
  "event Rose(address indexed player, bytes32 result)",
  "event RisingMoved(address indexed from, address indexed to)",
  "event OpeningAsked(address indexed player, bytes32 result)",
  "event Opened(address indexed player, uint8 result)",
]);

/** Drawing result code: 0-3 Shaper of these nations, 4-7 Hush of the same. */
export const DRAWING_NATIONS = ["IGNIS", "AQUES", "TERRA", "AURA"] as const;
export function drawingResult(code: number): { role: "Shaper" | "Hush"; element: (typeof DRAWING_NATIONS)[number] } {
  if (!Number.isInteger(code) || code < 0 || code > 7) throw new Error(`not a Drawing result: ${code}`);
  return { role: code >= 4 ? "Hush" : "Shaper", element: DRAWING_NATIONS[code % 4]! };
}

export const lootAbi = parseAbi([
  "struct Auth { uint256 nonce; uint64 deadline; bytes signature; }",
  "struct Option { uint256 itemId; uint16 from; uint16 to; uint64 count; }",
  "function chestOf(uint256 chestId) view returns (address owner, bytes32 table, bool seized, uint256[] itemIds)",
  "function tableOf(bytes32 table) view returns (bool isDefined, uint64 coin, Option[][] groups)",
  "function defineTable(bytes32 table, uint64 coin, Option[][] groups)",
  "function roll(uint256 chestId, bytes32 table, address owner)",
  "function seize(uint256 chestId, address victim, address owner, uint256[] itemIds)",
  "function claim(uint256 chestId, address to)",
  "function reclaim(uint256 chestId)",
  "function hand(address player, uint256 chestId, address to, Auth auth)",
  "function open(address player, uint256 chestId, Auth auth)",
  "event ChestRolled(uint256 indexed chestId, bytes32 indexed table, address indexed owner)",
  "event ChestSeized(uint256 indexed chestId, address indexed from, address indexed owner)",
  "event ChestClaimed(uint256 indexed chestId, address indexed owner)",
  "event ChestHanded(uint256 indexed chestId, address indexed from, address indexed to)",
  "event ChestOpened(uint256 indexed chestId, address indexed owner, bytes32 coin, uint256[] itemIds, bytes32[] counts)",
]);

/** A loot table's on-chain key: keccak256 of its name, e.g. "villain.soldier.IGNIS". */
export const lootTableId = (key: string) => keccak256(toBytes(key));

/** A chest's id: the hash of the game's pile id, so a pile and its chest share a name from the start. */
export const chestIdOf = (pileId: string): bigint => BigInt(keccak256(toBytes(pileId)));

export const notesAbi = parseAbi([
  AUTH,
  "function bank(address player, bytes32 encryptedAmount, bytes inputProof, Auth auth) returns (bytes32)",
  "function withdraw(address player, bytes32 encryptedAmount, bytes inputProof, Auth auth) returns (bytes32)",
  "function issue(address player, bytes32 encryptedAmount, bytes inputProof, Auth auth) returns (uint256)",
  "function transferNote(address player, uint256 noteId, address to, Auth auth)",
  "function redeem(address player, uint256 noteId, Auth auth)",
  "function bankedOf(address player) view returns (bytes32)",
  "function noteOf(uint256 noteId) view returns (address owner, bytes32 value)",
  "function nonceUsed(address player, uint256 nonce) view returns (bool)",
  "event Banked(address indexed player, bytes32 moved)",
  "event Withdrawn(address indexed player, bytes32 moved)",
  "event NoteIssued(uint256 indexed noteId, address indexed owner, bytes32 value)",
  "event NoteMoved(uint256 indexed noteId, address indexed from, address indexed to)",
  "event NoteRedeemed(uint256 indexed noteId, address indexed by, bytes32 value)",
]);
