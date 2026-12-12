// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint16, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {ILoot} from "./interfaces/ILoot.sol";

/// @notice Treasure maps. A cache is buried at a spot rolled on chain inside a public square of land,
/// and nobody may read the spot, the game server included. A map is the right to read it: its holder
/// is public, and every holder it passes through can read the spot.
///
/// Digging: the game attests where the digger stands (from its own simulation, never the client's
/// word), encrypted, so a watcher of the chain learns neither where anyone dug nor where the cache
/// isn't. Only the digger of a map to the cache may dig for it. The contract compares that spot with
/// the buried one under encryption; only "found: yes or no" is opened. The earliest dig that found it
/// claims the cache, whatever order the proofs land in: a sealed loot chest is rolled for that digger
/// from the cache's table, and the buried spot is opened for everyone.
///
/// Spots are offsets inside the square, in whole metres, from its public corner.
contract Maps is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_HAND = keccak256("maps.hand");

    struct Cache {
        bool buried;
        bool claimed;
        int32 cornerX;
        int32 cornerZ;
        /// Side of the square, a power of two up to 32768.
        uint16 size;
        /// How close a dig must be on each axis.
        uint16 reach;
        bytes32 lootTable;
        euint16 x;
        euint16 z;
    }

    struct Dig {
        uint256 cacheId;
        address digger;
        ebool found;
        bool settled;
        bool foundOpen;
    }

    ILoot public immutable loot;
    mapping(uint256 cacheId => Cache) private _caches;
    mapping(uint256 mapId => uint256 cacheId) public cacheOfMap;
    mapping(uint256 mapId => address holder) public holderOf;
    mapping(uint256 digId => Dig) private _digs;
    uint256 public digCount;
    /// Each cache's digs in order, and how far along them the claim has been judged.
    mapping(uint256 cacheId => uint256[] digIds) private _cacheDigs;
    mapping(uint256 cacheId => uint256 next) private _judged;
    mapping(uint256 cacheId => uint256 digId) public claimOf;

    event CacheBuried(uint256 indexed cacheId, int32 cornerX, int32 cornerZ, uint16 size, uint16 reach, bytes32 lootTable);
    event MapDrawn(uint256 indexed mapId, uint256 indexed cacheId, address indexed holder);
    event MapHanded(uint256 indexed mapId, address indexed from, address indexed to);
    event Dug(uint256 indexed digId, uint256 indexed cacheId, address indexed digger, ebool found);
    event Claimed(uint256 indexed cacheId, uint256 indexed digId, address indexed digger);
    event DigSettled(uint256 indexed digId, uint256 indexed cacheId, address indexed digger, bool found, bool claimed);

    error CacheExists(uint256 cacheId);
    error NoCache(uint256 cacheId);
    error CacheClaimed(uint256 cacheId);
    error BadSquare();
    error MapExists(uint256 mapId);
    error NotMapHolder(uint256 mapId, address player);
    error InvalidReceiver(address to);
    error NoDig(uint256 digId);
    error DigSettledAlready(uint256 digId);

    constructor(address admin, ILoot loot_) EIP712("ELEMENTAL Maps", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        loot = loot_;
    }

    /// The game buries a cache somewhere in the square; the contract rolls where.
    function bury(uint256 cacheId, int32 cornerX, int32 cornerZ, uint16 size, uint16 reach, bytes32 lootTable)
        external
        onlyRole(GameRoles.GAME)
    {
        if (size == 0 || size > 32768 || (size & (size - 1)) != 0 || reach == 0 || reach >= size) revert BadSquare();
        Cache storage c = _caches[cacheId];
        if (c.buried) revert CacheExists(cacheId);
        c.buried = true;
        c.cornerX = cornerX;
        c.cornerZ = cornerZ;
        c.size = size;
        c.reach = reach;
        c.lootTable = lootTable;
        c.x = FHE.randEuint16(size);
        c.z = FHE.randEuint16(size);
        FHE.allowThis(c.x);
        FHE.allowThis(c.z);
        emit CacheBuried(cacheId, cornerX, cornerZ, size, reach, lootTable);
    }

    function cacheOf(uint256 cacheId)
        external
        view
        returns (bool buried, bool claimed, int32 cornerX, int32 cornerZ, uint16 size, uint16 reach, euint16 x, euint16 z)
    {
        Cache storage c = _caches[cacheId];
        return (c.buried, c.claimed, c.cornerX, c.cornerZ, c.size, c.reach, c.x, c.z);
    }

    /// A map to the cache, for `holder` (dropped from a chest, sold by a keeper).
    function drawMap(uint256 mapId, uint256 cacheId, address holder) external onlyRole(GameRoles.GAME) {
        Cache storage c = _open(cacheId);
        if (holderOf[mapId] != address(0)) revert MapExists(mapId);
        if (holder == address(0)) revert InvalidReceiver(holder);
        cacheOfMap[mapId] = cacheId;
        holderOf[mapId] = holder;
        _letRead(c, holder);
        emit MapDrawn(mapId, cacheId, holder);
    }

    /// The holder hands the map on; the new holder can read the spot too.
    function hand(address player, uint256 mapId, address to, Auth calldata auth) external {
        _authorise(player, ACTION_HAND, keccak256(abi.encode(mapId, to)), auth);
        if (holderOf[mapId] != player) revert NotMapHolder(mapId, player);
        if (to == address(0)) revert InvalidReceiver(to);
        holderOf[mapId] = to;
        Cache storage c = _caches[cacheOfMap[mapId]];
        if (!c.claimed) _letRead(c, to);
        emit MapHanded(mapId, player, to);
    }

    /// The game attests that `digger`, holding map `mapId`, dug at a spot inside its cache's square,
    /// sent encrypted as x * 65536 + z (offsets from the corner) so the chain never shows it. A spot
    /// outside the square counts as its nearest edge.
    function dig(uint256 mapId, address digger, externalEuint64 spot, bytes calldata inputProof)
        external
        onlyRole(GameRoles.GAME)
        returns (uint256 digId)
    {
        if (holderOf[mapId] != digger || digger == address(0)) revert NotMapHolder(mapId, digger);
        uint256 cacheId = cacheOfMap[mapId];
        Cache storage c = _open(cacheId);
        euint64 packed = FHE.fromExternal(spot, inputProof);
        euint16 edge = FHE.asEuint16(c.size - 1);
        euint16 x = FHE.min(FHE.asEuint16(FHE.shr(packed, 16)), edge);
        euint16 z = FHE.min(FHE.asEuint16(packed), edge);
        ebool found = FHE.and(_near(c.x, x, c.reach), _near(c.z, z, c.reach));
        FHE.allowThis(found);
        FHE.allow(found, digger);
        FHE.makePubliclyDecryptable(found);
        digId = ++digCount;
        _digs[digId] = Dig({cacheId: cacheId, digger: digger, found: found, settled: false, foundOpen: false});
        _cacheDigs[cacheId].push(digId);
        emit Dug(digId, cacheId, digger, found);
    }

    /// Anyone posts a dig's proof. Once every earlier dig for the cache is settled too, the earliest
    /// that found it claims it; `claimed` says whether this post made this dig the claim.
    function confirmDig(uint256 digId, bool found, bytes calldata decryptionProof) external {
        Dig storage d = _digs[digId];
        if (d.digger == address(0)) revert NoDig(digId);
        if (d.settled) revert DigSettledAlready(digId);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(d.found);
        FHE.checkSignatures(handles, abi.encode(found), decryptionProof);
        d.settled = true;
        d.foundOpen = found;
        _judge(d.cacheId);
        emit DigSettled(digId, d.cacheId, d.digger, found, claimOf[d.cacheId] == digId);
    }

    /// The digs for a cache still to be settled before its claim can be judged, earliest first.
    function unsettledBefore(uint256 cacheId, uint256 digId) external view returns (uint256[] memory ids) {
        uint256[] storage all = _cacheDigs[cacheId];
        uint256 n = 0;
        for (uint256 i = _judged[cacheId]; i < all.length && all[i] < digId; i++) if (!_digs[all[i]].settled) n++;
        ids = new uint256[](n);
        n = 0;
        for (uint256 i = _judged[cacheId]; i < all.length && all[i] < digId; i++) if (!_digs[all[i]].settled) ids[n++] = all[i];
    }

    function digOf(uint256 digId) external view returns (uint256 cacheId, address digger, ebool found, bool settled) {
        Dig storage d = _digs[digId];
        return (d.cacheId, d.digger, d.found, d.settled);
    }

    /// The loot chest a claimed cache becomes.
    function chestIdOf(uint256 cacheId) public pure returns (uint256) {
        return uint256(keccak256(abi.encode("elemental.cache", cacheId)));
    }

    /// Walks the cache's settled digs in order; the first that found it claims it.
    function _judge(uint256 cacheId) private {
        Cache storage c = _caches[cacheId];
        uint256[] storage all = _cacheDigs[cacheId];
        uint256 i = _judged[cacheId];
        while (i < all.length && !c.claimed) {
            Dig storage d = _digs[all[i]];
            if (!d.settled) break;
            if (d.foundOpen) {
                c.claimed = true;
                claimOf[cacheId] = all[i];
                FHE.makePubliclyDecryptable(c.x);
                FHE.makePubliclyDecryptable(c.z);
                loot.roll(chestIdOf(cacheId), c.lootTable, d.digger);
                emit Claimed(cacheId, all[i], d.digger);
            }
            i++;
        }
        _judged[cacheId] = i;
    }

    /// |spot - at| <= reach. Both are below the square's side (at most 32768) and reach is below it too,
    /// so neither sum wraps.
    function _near(euint16 spot, euint16 at, uint16 reach) private returns (ebool) {
        return FHE.and(FHE.le(spot, FHE.add(at, reach)), FHE.ge(FHE.add(spot, reach), at));
    }

    function _letRead(Cache storage c, address who) private {
        FHE.allow(c.x, who);
        FHE.allow(c.z, who);
    }

    function _open(uint256 cacheId) private view returns (Cache storage c) {
        c = _caches[cacheId];
        if (!c.buried) revert NoCache(cacheId);
        if (c.claimed) revert CacheClaimed(cacheId);
    }
}
