// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint16, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {IChroma} from "./interfaces/IChroma.sol";
import {IItems} from "./interfaces/IItems.sol";

/// @notice Loot chests. When an enemy falls the game rolls a chest from a public drop table: the odds
/// are on chain for anyone to check, the outcome is sealed, and nobody (the game included) can read it
/// until the owner opens the chest. A sealed chest can be handed on unopened. A fallen player's carried
/// coin and shards go into a chest too, moved without ever being read.
///
/// A table has a coin amount and groups. Each group rolls once in [0, 1024) and pays at most one of its
/// options: the option whose [from, to) range the roll lands in. A chest's id is chosen by the game (the
/// hash of the pile it lies in), so the game can name a chest before its roll is mined. Coin a table pays comes from the
/// treasury when the chest is opened; items are minted then. A death-drop chest pays what it seized.
contract Loot is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_OPEN = keccak256("loot.open");
    bytes32 public constant ACTION_HAND = keccak256("loot.hand");
    uint16 public constant ROLL_RANGE = 1024;

    struct Option {
        uint256 itemId;
        uint16 from;
        uint16 to;
        uint64 count;
    }

    struct Group {
        Option[] options;
    }

    struct Table {
        bool defined;
        uint64 coin;
        Group[] groups;
    }

    struct Chest {
        address owner;
        bytes32 table;
        bool seized;
        euint64 coin;
        uint256[] itemIds;
        euint64[] counts;
    }

    IChroma public immutable chroma;
    IItems public immutable items;
    address public treasury;
    mapping(bytes32 table => Table) private _tables;
    mapping(uint256 chestId => Chest) private _chests;
    /// Opened chests: their id is never used again.
    mapping(uint256 chestId => bool) private _spent;

    event TableDefined(bytes32 indexed table, uint64 coin, uint256 groups);
    event ChestRolled(uint256 indexed chestId, bytes32 indexed table, address indexed owner);
    event ChestSeized(uint256 indexed chestId, address indexed from, address indexed owner);
    event ChestClaimed(uint256 indexed chestId, address indexed owner);
    event ChestHanded(uint256 indexed chestId, address indexed from, address indexed to);
    event ChestOpened(uint256 indexed chestId, address indexed owner, euint64 coin, uint256[] itemIds, euint64[] counts);
    event ChestReclaimed(uint256 indexed chestId);

    error UnknownTable(bytes32 table);
    error BadOption(uint256 group, uint256 option);
    error NotChestOwner(uint256 chestId, address player);
    error ChestHasOwner(uint256 chestId);
    error NoChest(uint256 chestId);
    error InvalidReceiver(address to);
    error ChestExists(uint256 chestId);

    constructor(address admin, IChroma chroma_, IItems items_, address treasury_) EIP712("ELEMENTAL Loot", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        chroma = chroma_;
        items = items_;
        treasury = treasury_;
    }

    // Tables.

    /// @notice Defines or replaces a table. Options in a group must not overlap and stay inside the roll range.
    function defineTable(bytes32 table, uint64 coin, Option[][] calldata groups) external onlyRole(DEFAULT_ADMIN_ROLE) {
        Table storage t = _tables[table];
        delete t.groups;
        t.defined = true;
        t.coin = coin;
        for (uint256 g = 0; g < groups.length; g++) {
            Group storage group = t.groups.push();
            uint16 last = 0;
            for (uint256 o = 0; o < groups[g].length; o++) {
                Option calldata op = groups[g][o];
                if (op.from < last || op.to <= op.from || op.to > ROLL_RANGE || op.count == 0) revert BadOption(g, o);
                last = op.to;
                group.options.push(op);
            }
        }
        emit TableDefined(table, coin, groups.length);
    }

    function tableOf(bytes32 table) external view returns (bool defined, uint64 coin, Option[][] memory groups) {
        Table storage t = _tables[table];
        groups = new Option[][](t.groups.length);
        for (uint256 g = 0; g < t.groups.length; g++) groups[g] = t.groups[g].options;
        return (t.defined, t.coin, groups);
    }

    // Chests.

    function chestOf(uint256 chestId)
        external
        view
        returns (address owner, bytes32 table, bool seized, uint256[] memory itemIds)
    {
        Chest storage c = _chests[chestId];
        return (c.owner, c.table, c.seized, c.itemIds);
    }

    /// @notice An enemy fell: roll a sealed chest from `table`. `owner` may be zero: left on the ground.
    function roll(uint256 chestId, bytes32 table, address owner) external onlyRole(GameRoles.GAME) {
        Table storage t = _tables[table];
        if (!t.defined) revert UnknownTable(table);
        Chest storage c = _fresh(chestId);
        c.owner = owner;
        c.table = table;
        c.coin = _keep(FHE.asEuint64(t.coin));
        for (uint256 g = 0; g < t.groups.length; g++) {
            Option[] storage options = t.groups[g].options;
            euint16 r = FHE.randEuint16(ROLL_RANGE);
            for (uint256 o = 0; o < options.length; o++) {
                ebool hit = FHE.and(FHE.ge(r, options[o].from), FHE.lt(r, options[o].to));
                c.itemIds.push(options[o].itemId);
                c.counts.push(_keep(FHE.select(hit, FHE.asEuint64(options[o].count), FHE.asEuint64(0))));
            }
        }
        emit ChestRolled(chestId, table, owner);
    }

    /// @notice A player fell: their carried coin and these items move, unread, into a chest.
    function seize(uint256 chestId, address victim, address owner, uint256[] calldata itemIds)
        external
        onlyRole(GameRoles.GAME)
    {
        Chest storage c = _fresh(chestId);
        c.owner = owner;
        c.seized = true;
        c.coin = _keep(chroma.seizeAll(victim, address(this)));
        for (uint256 i = 0; i < itemIds.length; i++) {
            euint64 before = items.confidentialBalanceOf(address(this), itemIds[i]);
            items.seizeAll(victim, address(this), _one(itemIds[i]));
            euint64 got = FHE.sub(items.confidentialBalanceOf(address(this), itemIds[i]), before);
            c.itemIds.push(itemIds[i]);
            c.counts.push(_keep(got));
        }
        emit ChestSeized(chestId, victim, owner);
    }

    /// @notice A chest on the ground is picked up; the game saw who walked over it.
    function claim(uint256 chestId, address to) external onlyRole(GameRoles.GAME) {
        Chest storage c = _exists(chestId);
        if (c.owner != address(0)) revert ChestHasOwner(chestId);
        if (to == address(0)) revert InvalidReceiver(to);
        c.owner = to;
        emit ChestClaimed(chestId, to);
    }

    /// @notice A chest nobody picked up before its pile expired. A seized one's goods go to the treasury,
    /// as an expired pile's do off chain; a rolled one is discarded, since nothing has moved for it yet.
    function reclaim(uint256 chestId) external onlyRole(GameRoles.GAME) {
        Chest storage c = _exists(chestId);
        if (c.owner != address(0)) revert ChestHasOwner(chestId);
        if (c.seized) {
            FHE.allowTransient(c.coin, address(chroma));
            chroma.confidentialTransfer(treasury, c.coin);
            for (uint256 i = 0; i < c.itemIds.length; i++) {
                FHE.allowTransient(c.counts[i], address(items));
                items.confidentialTransferFrom(address(this), treasury, c.itemIds[i], c.counts[i]);
            }
        }
        delete _chests[chestId];
        _spent[chestId] = true;
        emit ChestReclaimed(chestId);
    }

    /// @notice The owner hands the chest on, still sealed.
    function hand(address player, uint256 chestId, address to, Auth calldata auth) external {
        _authorise(player, ACTION_HAND, keccak256(abi.encode(chestId, to)), auth);
        Chest storage c = _owned(chestId, player);
        if (to == address(0)) revert InvalidReceiver(to);
        c.owner = to;
        emit ChestHanded(chestId, player, to);
    }

    /// @notice The owner opens the chest: its contents move into their purse and satchel, readable by them.
    function open(address player, uint256 chestId, Auth calldata auth) external {
        _authorise(player, ACTION_OPEN, keccak256(abi.encode(chestId)), auth);
        Chest storage c = _owned(chestId, player);
        euint64 coin = c.coin;
        FHE.allowTransient(coin, address(chroma));
        euint64 paid = c.seized
            ? chroma.confidentialTransfer(player, coin)
            : chroma.confidentialTransferFrom(treasury, player, coin);
        _keep(paid);
        FHE.allow(paid, player);
        euint64[] memory got = new euint64[](c.itemIds.length);
        for (uint256 i = 0; i < c.itemIds.length; i++) {
            euint64 count = c.counts[i];
            FHE.allowTransient(count, address(items));
            got[i] = c.seized
                ? items.confidentialTransferFrom(address(this), player, c.itemIds[i], count)
                : items.mint(player, c.itemIds[i], count);
            _keep(got[i]);
            FHE.allow(got[i], player);
        }
        uint256[] memory ids = c.itemIds;
        delete _chests[chestId];
        _spent[chestId] = true;
        emit ChestOpened(chestId, player, paid, ids, got);
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        treasury = treasury_;
    }

    function _fresh(uint256 chestId) private view returns (Chest storage c) {
        c = _chests[chestId];
        if (c.table != bytes32(0) || c.seized || _spent[chestId]) revert ChestExists(chestId);
    }

    function _exists(uint256 chestId) private view returns (Chest storage c) {
        c = _chests[chestId];
        if (c.table == bytes32(0) && !c.seized) revert NoChest(chestId);
    }

    function _owned(uint256 chestId, address player) private view returns (Chest storage c) {
        c = _exists(chestId);
        if (c.owner != player) revert NotChestOwner(chestId, player);
    }

    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        return v;
    }

    function _one(uint256 id) private pure returns (uint256[] memory ids) {
        ids = new uint256[](1);
        ids[0] = id;
    }
}
