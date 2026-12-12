// The slice of each contract's interface this package calls. Encrypted values (euint64,
// externalEuint64) are bytes32 handles on the wire.
import { encodeAbiParameters, keccak256, parseAbi, toBytes } from "viem";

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
/** The chest a cache dug up on Maps.sol becomes (Maps.chestIdOf). */
export const cacheChestIdOf = (cacheId: number | bigint): bigint =>
  BigInt(keccak256(encodeAbiParameters([{ type: "string" }, { type: "uint256" }], ["elemental.cache", BigInt(cacheId)])));
/** A chest as the game lists it: a pile on the ground, or `cache:<id>` for a cache dug on chain. */
export const chestOfPile = (pileId: string): bigint =>
  pileId.startsWith("cache:") ? cacheChestIdOf(BigInt(pileId.slice(6))) : chestIdOf(pileId);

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

export const marketAbi = parseAbi([
  AUTH,
  "function offerToBuy(address player, bytes32 keeper, uint256 itemId, uint64 count, bytes32 encryptedPrice, bytes inputProof, Auth auth) returns (uint256)",
  "function offerToSell(address player, bytes32 keeper, uint256 itemId, uint64 count, bytes32 encryptedPrice, bytes inputProof, Auth auth) returns (uint256)",
  "function defineKeeper(bytes32 keeper)",
  "function fund(bytes32 keeper, uint64 amount)",
  "function payOut(bytes32 keeper, address to, uint64 amount)",
  "function restock(bytes32 keeper, uint256 itemId, uint64 count)",
  "function destock(bytes32 keeper, uint256 itemId, uint64 count)",
  "function rollPrices(bytes32 keeper, uint256[] itemIds)",
  "function checkPurse(bytes32 keeper)",
  "function confirmPurse(bytes32 keeper, bool below, bytes decryptionProof)",
  "function confirmAnswer(uint256 offerId, uint8 answer, bytes decryptionProof)",
  "function today() view returns (uint64)",
  "function keeperOf(bytes32 keeper) view returns (bool isDefined, uint64 brokeSince, bool checking)",
  "function purseOf(bytes32 keeper) view returns (bytes32)",
  "function stockOf(bytes32 keeper, uint256 itemId) view returns (bytes32)",
  "function priceDayOf(bytes32 keeper, uint256 itemId) view returns (uint64)",
  "function offerOf(uint256 offerId) view returns (bytes32 keeper, address player, uint256 itemId, uint64 count, bool buying, bytes32 answer, bool answered, uint8 openAnswer)",
  "event OfferMade(uint256 indexed offerId, bytes32 indexed keeper, address indexed player, uint256 itemId, uint64 count, bool buying, bytes32 answer)",
  "event OfferAnswered(uint256 indexed offerId, uint8 answer)",
  "event PurseCheckAsked(bytes32 indexed keeper, bytes32 below)",
  "event PurseChecked(bytes32 indexed keeper, bool below, uint64 day)",
]);

/** A keeper's answer to an offer, as Market codes it. */
export const OFFER_ANSWERS = ["far", "close", "deal", "walked", "short"] as const;
export type OfferAnswer = (typeof OFFER_ANSWERS)[number];
export function offerAnswer(code: number | bigint): OfferAnswer {
  const a = OFFER_ANSWERS[Number(code)];
  if (!a) throw new Error(`not a Market answer: ${code}`);
  return a;
}
/** A keeper's on-chain id: keccak256 of the game's keeper id, e.g. "keeper.sindr.brannoc". */
export const keeperId = (key: string) => keccak256(toBytes(`keeper.${key}`));

export const roadsAbi = parseAbi([
  "function scan(address traveller) returns (uint256)",
  "function confirmBand(address traveller, uint8 band, bytes decryptionProof)",
  "function scanOf(address traveller) view returns (uint256 scanId, bytes32 band, uint64 takenAt, bool opened, uint8 openBand)",
  "event Scanned(uint256 indexed scanId, address indexed traveller, bytes32 band)",
  "event BandOpened(uint256 indexed scanId, address indexed traveller, uint8 band, uint64 takenAt)",
]);
export const ROAD_BANDS = ["empty", "modest", "rich"] as const;
export type RoadBand = (typeof ROAD_BANDS)[number];

export const gateAbi = parseAbi([
  AUTH,
  "function declare(address player, bytes32 encryptedValue, bytes inputProof, Auth auth)",
  "function declaredAt(address traveller) view returns (uint64)",
  "function waveThrough(address traveller)",
  "function inspect(address traveller) returns (uint256)",
  "function confirmVerdict(uint256 inspectionId, uint8 verdict, bytes decryptionProof)",
  "function inspectionOf(uint256 inspectionId) view returns (address traveller, bytes32 verdict, bool opened, uint8 openVerdict)",
  "event Declared(address indexed traveller, bytes32 value)",
  "event WavedThrough(address indexed traveller, bytes32 duty)",
  "event Inspected(uint256 indexed inspectionId, address indexed traveller, bytes32 verdict)",
  "event VerdictOpened(uint256 indexed inspectionId, address indexed traveller, uint8 verdict)",
]);
export const GATE_VERDICTS = ["honest", "caught", "caught_unpaid"] as const;
export type GateVerdict = (typeof GATE_VERDICTS)[number];

export const rumoursAbi = parseAbi([
  AUTH,
  "struct Range { uint8 code; uint16 from; uint16 to; }",
  "function defineTable(bytes32 table, uint64 price, uint64 minDelay, uint32 window, Range[] kinds, Range[] targets)",
  "function seal(uint256 rumourId, bytes32 table)",
  "function buy(address player, uint256 rumourId, Auth auth) returns (uint256)",
  "function confirmPurchase(uint256 purchaseId, bool paid, bytes decryptionProof)",
  "function checkDue(uint256 rumourId) returns (bytes32)",
  "function dueCheckOf(uint256 rumourId) view returns (bytes32)",
  "function reveal(uint256 rumourId)",
  "function confirmReveal(uint256 rumourId, uint8 kind, uint8 target, uint64 at, bytes decryptionProof)",
  "function canRead(uint256 rumourId, address player) view returns (bool)",
  "function rumourOf(uint256 rumourId) view returns (bytes32 table, uint64 sealedAt, bytes32 kind, bytes32 target, bytes32 at, bool opened, uint8 openKind, uint8 openTarget, uint64 openAt, bool early)",
  "event RumourSealed(uint256 indexed rumourId, bytes32 indexed table)",
  "event RumourBought(uint256 indexed purchaseId, uint256 indexed rumourId, address indexed buyer, bytes32 paid)",
  "event RumourGranted(uint256 indexed purchaseId, uint256 indexed rumourId, address indexed buyer, bool paid)",
  "event RumourOpened(uint256 indexed rumourId, uint8 kind, uint8 target, uint64 at, bool early)",
]);

export const mapsAbi = parseAbi([
  AUTH,
  "function bury(uint256 cacheId, int32 cornerX, int32 cornerZ, uint16 size, uint16 reach, bytes32 lootTable)",
  "function drawMap(uint256 mapId, uint256 cacheId, address holder)",
  "function hand(address player, uint256 mapId, address to, Auth auth)",
  "function dig(uint256 mapId, address digger, bytes32 spot, bytes inputProof) returns (uint256)",
  "function unsettledBefore(uint256 cacheId, uint256 digId) view returns (uint256[])",
  "function claimOf(uint256 cacheId) view returns (uint256)",
  "function confirmDig(uint256 digId, bool found, bytes decryptionProof)",
  "function cacheOf(uint256 cacheId) view returns (bool buried, bool claimed, int32 cornerX, int32 cornerZ, uint16 size, uint16 reach, bytes32 x, bytes32 z)",
  "function holderOf(uint256 mapId) view returns (address)",
  "function digOf(uint256 digId) view returns (uint256 cacheId, address digger, bytes32 found, bool settled)",
  "function chestIdOf(uint256 cacheId) pure returns (uint256)",
  "event Dug(uint256 indexed digId, uint256 indexed cacheId, address indexed digger, bytes32 found)",
  "event Claimed(uint256 indexed cacheId, uint256 indexed digId, address indexed digger)",
  "event DigSettled(uint256 indexed digId, uint256 indexed cacheId, address indexed digger, bool found, bool claimed)",
]);
