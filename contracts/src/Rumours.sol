// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint16, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {IChroma} from "./interfaces/IChroma.sol";

/// @notice The rumour market. A world event (what, where, when) is rolled on chain from a public table
/// and sealed before it happens: nobody is allowed to read it, the game server included. A player who
/// pays the rumour's price is allowed to read it early. When its time comes the game opens it publicly;
/// the opening is checked against the sealed handles, so anyone can see the event was decided before,
/// and whether it was opened early.
///
/// A table lists event kinds and targets, each a [from, to) range of a roll in [0, 1024), and a time
/// window: the event falls `minDelay` plus a roll in [0, window) seconds after sealing.
///
/// Buying is two steps, because the price moves encrypted and may fail silently: the payment moves and
/// "paid in full" is made public; once its proof is posted, read access is granted, or nothing happens.
contract Rumours is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_BUY = keccak256("rumours.buy");
    uint16 public constant ROLL_RANGE = 1024;

    struct Range {
        uint8 code;
        uint16 from;
        uint16 to;
    }

    struct Table {
        bool defined;
        uint64 price;
        uint64 minDelay;
        /// A power of two, in seconds.
        uint32 window;
        Range[] kinds;
        Range[] targets;
    }

    struct Rumour {
        bytes32 table;
        uint64 sealedAt;
        euint8 kind;
        euint8 target;
        euint64 at;
        bool opening;
        bool opened;
        uint8 openKind;
        uint8 openTarget;
        uint64 openAt;
        bool early;
    }

    struct Purchase {
        uint256 rumourId;
        address buyer;
        ebool paid;
        bool settled;
    }

    IChroma public immutable chroma;
    address public treasury;
    mapping(bytes32 table => Table) private _tables;
    mapping(uint256 rumourId => Rumour) private _rumours;
    mapping(uint256 purchaseId => Purchase) private _purchases;
    mapping(uint256 rumourId => mapping(address player => bool)) public canRead;
    /// A purchase still waiting for its "paid in full" proof, so a second buy can't take the price again.
    mapping(uint256 rumourId => mapping(address player => uint256 purchaseId)) public pendingPurchase;
    uint256 public purchaseCount;
    /// The latest "is it due yet" asked of a sealed rumour: only yes or no opens, never the time.
    mapping(uint256 rumourId => ebool due) private _dueChecks;

    event TableDefined(bytes32 indexed table, uint64 price, uint64 minDelay, uint32 window);
    event RumourSealed(uint256 indexed rumourId, bytes32 indexed table);
    event RumourBought(uint256 indexed purchaseId, uint256 indexed rumourId, address indexed buyer, ebool paid);
    event RumourGranted(uint256 indexed purchaseId, uint256 indexed rumourId, address indexed buyer, bool paid);
    event RumourOpening(uint256 indexed rumourId);
    event DueChecked(uint256 indexed rumourId, ebool due);
    event RumourOpened(uint256 indexed rumourId, uint8 kind, uint8 target, uint64 at, bool early);

    error UnknownTable(bytes32 table);
    error BadTable();
    error RumourExists(uint256 rumourId);
    error NoRumour(uint256 rumourId);
    error RumourAlreadyOpen(uint256 rumourId);
    error NotOpening(uint256 rumourId);
    error NoPurchase(uint256 purchaseId);
    error PurchaseSettled(uint256 purchaseId);
    error AlreadyBought(uint256 rumourId, address player);

    constructor(address admin, IChroma chroma_, address treasury_) EIP712("ELEMENTAL Rumours", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        chroma = chroma_;
        treasury = treasury_;
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        treasury = treasury_;
    }

    function defineTable(
        bytes32 table,
        uint64 price,
        uint64 minDelay,
        uint32 window,
        Range[] calldata kinds,
        Range[] calldata targets
    ) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (window == 0 || (window & (window - 1)) != 0 || kinds.length == 0 || targets.length == 0) revert BadTable();
        _checkRanges(kinds);
        _checkRanges(targets);
        Table storage t = _tables[table];
        delete t.kinds;
        delete t.targets;
        t.defined = true;
        t.price = price;
        t.minDelay = minDelay;
        t.window = window;
        for (uint256 i = 0; i < kinds.length; i++) t.kinds.push(kinds[i]);
        for (uint256 i = 0; i < targets.length; i++) t.targets.push(targets[i]);
        emit TableDefined(table, price, minDelay, window);
    }

    function tableOf(bytes32 table)
        external
        view
        returns (bool defined, uint64 price, uint64 minDelay, uint32 window, Range[] memory kinds, Range[] memory targets)
    {
        Table storage t = _tables[table];
        return (t.defined, t.price, t.minDelay, t.window, t.kinds, t.targets);
    }

    /// The world director seals the next event. Nobody, the caller included, may read it.
    function seal(uint256 rumourId, bytes32 table) external onlyRole(GameRoles.GAME) {
        Table storage t = _tables[table];
        if (!t.defined) revert UnknownTable(table);
        Rumour storage r = _rumours[rumourId];
        if (r.sealedAt != 0) revert RumourExists(rumourId);
        r.table = table;
        r.sealedAt = uint64(block.timestamp);
        r.kind = _pick(t.kinds);
        r.target = _pick(t.targets);
        euint64 delay = FHE.asEuint64(FHE.randEuint32(t.window));
        r.at = FHE.add(delay, uint64(block.timestamp) + t.minDelay);
        FHE.allowThis(r.kind);
        FHE.allowThis(r.target);
        FHE.allowThis(r.at);
        emit RumourSealed(rumourId, table);
    }

    function rumourOf(uint256 rumourId)
        external
        view
        returns (bytes32 table, uint64 sealedAt, euint8 kind, euint8 target, euint64 at, bool opened, uint8 openKind, uint8 openTarget, uint64 openAt, bool early)
    {
        Rumour storage r = _rumours[rumourId];
        return (r.table, r.sealedAt, r.kind, r.target, r.at, r.opened, r.openKind, r.openTarget, r.openAt, r.early);
    }

    /// The player pays the table's price; read access follows once "paid in full" is proven.
    /// The player must have made this contract an operator of their coin.
    function buy(address player, uint256 rumourId, Auth calldata auth) external returns (uint256 purchaseId) {
        _authorise(player, ACTION_BUY, keccak256(abi.encode(rumourId)), auth);
        Rumour storage r = _sealed(rumourId);
        if (r.opened || r.opening) revert RumourAlreadyOpen(rumourId);
        if (canRead[rumourId][player] || pendingPurchase[rumourId][player] != 0) revert AlreadyBought(rumourId, player);
        euint64 price = FHE.asEuint64(_tables[r.table].price);
        FHE.allowTransient(price, address(chroma));
        euint64 moved = chroma.confidentialTransferFrom(player, treasury, price);
        ebool paid = FHE.eq(moved, price);
        FHE.allowThis(paid);
        FHE.makePubliclyDecryptable(paid);
        purchaseId = ++purchaseCount;
        _purchases[purchaseId] = Purchase({rumourId: rumourId, buyer: player, paid: paid, settled: false});
        pendingPurchase[rumourId][player] = purchaseId;
        emit RumourBought(purchaseId, rumourId, player, paid);
    }

    /// Anyone posts the proof of "paid in full"; a paid purchase grants read access.
    function confirmPurchase(uint256 purchaseId, bool paid, bytes calldata decryptionProof) external {
        Purchase storage p = _purchases[purchaseId];
        if (p.buyer == address(0)) revert NoPurchase(purchaseId);
        if (p.settled) revert PurchaseSettled(purchaseId);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(p.paid);
        FHE.checkSignatures(handles, abi.encode(paid), decryptionProof);
        p.settled = true;
        // Settled either way: a short payment moved nothing, so the player may try again.
        delete pendingPurchase[p.rumourId][p.buyer];
        if (paid) {
            Rumour storage r = _rumours[p.rumourId];
            FHE.allow(r.kind, p.buyer);
            FHE.allow(r.target, p.buyer);
            FHE.allow(r.at, p.buyer);
            canRead[p.rumourId][p.buyer] = true;
        }
        emit RumourGranted(purchaseId, p.rumourId, p.buyer, paid);
    }

    /// The director asks whether a sealed rumour's time has come. Only the answer opens, so the game can
    /// open the rumour at its time without anyone learning that time early, the director included.
    function checkDue(uint256 rumourId) external onlyRole(GameRoles.GAME) returns (ebool due) {
        Rumour storage r = _sealed(rumourId);
        if (r.opened || r.opening) revert RumourAlreadyOpen(rumourId);
        due = FHE.le(r.at, FHE.asEuint64(uint64(block.timestamp)));
        FHE.allowThis(due);
        FHE.makePubliclyDecryptable(due);
        _dueChecks[rumourId] = due;
        emit DueChecked(rumourId, due);
    }

    function dueCheckOf(uint256 rumourId) external view returns (ebool) {
        return _dueChecks[rumourId];
    }

    /// The game opens the rumour, normally at its time.
    function reveal(uint256 rumourId) external onlyRole(GameRoles.GAME) {
        Rumour storage r = _sealed(rumourId);
        if (r.opened || r.opening) revert RumourAlreadyOpen(rumourId);
        r.opening = true;
        FHE.makePubliclyDecryptable(r.kind);
        FHE.makePubliclyDecryptable(r.target);
        FHE.makePubliclyDecryptable(r.at);
        emit RumourOpening(rumourId);
    }

    /// Anyone posts the opening's proof. If it lands before the sealed time, it is marked early.
    function confirmReveal(uint256 rumourId, uint8 kind, uint8 target, uint64 at, bytes calldata decryptionProof) external {
        Rumour storage r = _sealed(rumourId);
        if (!r.opening) revert NotOpening(rumourId);
        bytes32[] memory handles = new bytes32[](3);
        handles[0] = FHE.toBytes32(r.kind);
        handles[1] = FHE.toBytes32(r.target);
        handles[2] = FHE.toBytes32(r.at);
        FHE.checkSignatures(handles, abi.encode(kind, target, at), decryptionProof);
        r.opening = false;
        r.opened = true;
        r.openKind = kind;
        r.openTarget = target;
        r.openAt = at;
        r.early = block.timestamp < at;
        emit RumourOpened(rumourId, kind, target, at, r.early);
    }

    function _pick(Range[] storage ranges) private returns (euint8 code) {
        euint16 roll = FHE.randEuint16(ROLL_RANGE);
        code = FHE.asEuint8(0);
        for (uint256 i = 0; i < ranges.length; i++) {
            ebool hit = FHE.and(FHE.ge(roll, ranges[i].from), FHE.lt(roll, ranges[i].to));
            code = FHE.select(hit, FHE.asEuint8(ranges[i].code), code);
        }
    }

    /// Ranges must not overlap, must stay inside the roll and together cover it, so every roll picks one.
    function _checkRanges(Range[] calldata ranges) private pure {
        uint16 next = 0;
        for (uint256 i = 0; i < ranges.length; i++) {
            if (ranges[i].from != next || ranges[i].to <= ranges[i].from) revert BadTable();
            next = ranges[i].to;
        }
        if (next != ROLL_RANGE) revert BadTable();
    }

    function _sealed(uint256 rumourId) private view returns (Rumour storage r) {
        r = _rumours[rumourId];
        if (r.sealedAt == 0) revert NoRumour(rumourId);
    }
}
