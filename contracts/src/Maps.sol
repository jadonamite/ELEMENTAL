// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint16} from "@fhevm/solidity/lib/FHE.sol";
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
/// word), and the contract compares that spot with the buried one under encryption; only "found:
/// yes or no" is opened. The first proven find claims the cache: a sealed loot chest is rolled for the
/// digger from the cache's table, and the buried spot is opened for everyone.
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
    }

    ILoot public immutable loot;
    mapping(uint256 cacheId => Cache) private _caches;
    mapping(uint256 mapId => uint256 cacheId) public cacheOfMap;
    mapping(uint256 mapId => address holder) public holderOf;
    mapping(uint256 digId => Dig) private _digs;
    uint256 public digCount;

    event CacheBuried(uint256 indexed cacheId, int32 cornerX, int32 cornerZ, uint16 size, uint16 reach, bytes32 lootTable);
    event MapDrawn(uint256 indexed mapId, uint256 indexed cacheId, address indexed holder);
    event MapHanded(uint256 indexed mapId, address indexed from, address indexed to);
    event Dug(uint256 indexed digId, uint256 indexed cacheId, address indexed digger, uint16 x, uint16 z, ebool found);
    event DigSettled(uint256 indexed digId, uint256 indexed cacheId, address indexed digger, bool found, bool claimed);

    error CacheExists(uint256 cacheId);
    error NoCache(uint256 cacheId);
    error CacheClaimed(uint256 cacheId);
    error BadSquare();
    error MapExists(uint256 mapId);
    error NotMapHolder(uint256 mapId, address player);
    error InvalidReceiver(address to);
    error OutsideSquare(uint16 x, uint16 z);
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

    /// The game attests that `digger` dug at (x, z) inside the cache's square.
    function dig(uint256 cacheId, address digger, uint16 x, uint16 z) external onlyRole(GameRoles.GAME) returns (uint256 digId) {
        Cache storage c = _open(cacheId);
        if (x >= c.size || z >= c.size) revert OutsideSquare(x, z);
        ebool found = FHE.and(_near(c.x, x, c.reach), _near(c.z, z, c.reach));
        FHE.allowThis(found);
        FHE.allow(found, digger);
        FHE.makePubliclyDecryptable(found);
        digId = ++digCount;
        _digs[digId] = Dig({cacheId: cacheId, digger: digger, found: found, settled: false});
        emit Dug(digId, cacheId, digger, x, z, found);
    }

    /// Anyone posts the dig's proof. The first proven find claims the cache.
    function confirmDig(uint256 digId, bool found, bytes calldata decryptionProof) external {
        Dig storage d = _digs[digId];
        if (d.digger == address(0)) revert NoDig(digId);
        if (d.settled) revert DigSettledAlready(digId);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(d.found);
        FHE.checkSignatures(handles, abi.encode(found), decryptionProof);
        d.settled = true;
        Cache storage c = _caches[d.cacheId];
        bool claims = found && !c.claimed;
        if (claims) {
            c.claimed = true;
            FHE.makePubliclyDecryptable(c.x);
            FHE.makePubliclyDecryptable(c.z);
            loot.roll(chestIdOf(d.cacheId), c.lootTable, d.digger);
        }
        emit DigSettled(digId, d.cacheId, d.digger, found, claims);
    }

    function digOf(uint256 digId) external view returns (uint256 cacheId, address digger, ebool found, bool settled) {
        Dig storage d = _digs[digId];
        return (d.cacheId, d.digger, d.found, d.settled);
    }

    /// The loot chest a claimed cache becomes.
    function chestIdOf(uint256 cacheId) public pure returns (uint256) {
        return uint256(keccak256(abi.encode("elemental.cache", cacheId)));
    }

    /// |spot - at| <= reach, without underflow: spot <= at + reach and spot + reach >= at.
    function _near(euint16 spot, uint16 at, uint16 reach) private returns (ebool) {
        uint32 top = uint32(at) + reach;
        uint16 upper = top > type(uint16).max ? type(uint16).max : uint16(top);
        return FHE.and(FHE.le(spot, upper), FHE.ge(FHE.add(spot, reach), at));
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
