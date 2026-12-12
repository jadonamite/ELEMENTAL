// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {IChroma} from "./interfaces/IChroma.sol";
import {ICarried} from "./interfaces/ICarried.sol";

/// @notice The town gate. A traveller leaving with taxable goods declares their value, encrypted.
/// The watch (the game's public decision) waves them through or inspects them.
///
/// Waved through: duty on the declared value moves to the treasury.
/// Inspected: the declaration is compared with the traveller's real taxable carried value, kept by
/// Carried, which nobody can read. The only thing opened is a verdict:
///   0 HONEST          the declaration covered the cargo (within the tolerance)
///   1 CAUGHT          it did not; duty plus the fine on the undeclared part was paid
///   2 CAUGHT_UNPAID   it did not, and the traveller's coin could not cover duty and fine (nothing moved)
/// The fine is computed and moved under encryption, so neither the cargo nor the fine is ever opened.
///
/// Duty and fines go into the watch's strongbox, this contract's own balance, not to the treasury. A receiver of a
/// confidential transfer may decrypt what it was sent, so paying the treasury directly would let whoever holds the
/// treasury key (the game server) read every duty, and from it every declaration. The strongbox is emptied into the
/// treasury only after at least `minSweepPassages` passages, so a sweep only ever opens a total over many travellers.
///
/// The traveller must have made this contract an operator of their coin.
contract Gate is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_DECLARE = keccak256("gate.declare");

    uint8 public constant HONEST = 0;
    uint8 public constant CAUGHT = 1;
    uint8 public constant CAUGHT_UNPAID = 2;
    /// Above any purse in the game and far below 2^64 / 100, so the honesty test and the duty never wrap.
    uint64 public constant MAX_DECLARE = 1e15;

    struct Declaration {
        euint64 value;
        uint64 at;
    }

    struct Inspection {
        address traveller;
        euint8 verdict;
        bool opened;
        uint8 openVerdict;
    }

    IChroma public immutable chroma;
    ICarried public immutable carried;
    address public treasury;
    /// Duty on what is declared, in percent.
    uint64 public dutyPct = 5;
    /// Fine on the undeclared part, in percent of it.
    uint64 public finePct = 150;
    /// A declaration within this percent below the cargo still counts as honest.
    uint64 public tolerancePct = 10;
    uint256 public inspectionCount;
    /// Passages (waved through or inspected) since the strongbox was last emptied.
    uint256 public passagesSinceSweep;
    /// How many passages must pay into the strongbox before it may be emptied.
    uint256 public minSweepPassages = 20;
    mapping(address traveller => Declaration) private _declared;
    mapping(uint256 inspectionId => Inspection) private _inspections;

    event Declared(address indexed traveller, euint64 value);
    event WavedThrough(address indexed traveller, euint64 duty);
    event Inspected(uint256 indexed inspectionId, address indexed traveller, euint8 verdict);
    event VerdictOpened(uint256 indexed inspectionId, address indexed traveller, uint8 verdict);
    event RatesSet(uint64 dutyPct, uint64 finePct, uint64 tolerancePct);
    event Swept(address indexed to, euint64 moved, uint256 passages);

    error NoInspection(uint256 inspectionId);
    error AlreadyOpened(uint256 inspectionId);
    error BadRates();
    error TooFewPassages(uint256 passages, uint256 needed);

    constructor(address admin, IChroma chroma_, ICarried carried_, address treasury_) EIP712("ELEMENTAL Gate", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        chroma = chroma_;
        carried = carried_;
        treasury = treasury_;
    }

    function setRates(uint64 dutyPct_, uint64 finePct_, uint64 tolerancePct_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (dutyPct_ > 100 || tolerancePct_ >= 100) revert BadRates();
        dutyPct = dutyPct_;
        finePct = finePct_;
        tolerancePct = tolerancePct_;
        emit RatesSet(dutyPct_, finePct_, tolerancePct_);
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        treasury = treasury_;
    }

    /// Never below 2: a sweep after a single passage would open that traveller's duty or fine.
    function setMinSweepPassages(uint256 passages) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (passages < 2) revert BadRates();
        minSweepPassages = passages;
    }

    /// Empties the strongbox into the treasury once enough passages have paid in, so only a total over many
    /// travellers ever reaches a key the game holds.
    function sweep() external onlyRole(DEFAULT_ADMIN_ROLE) returns (euint64 moved) {
        if (passagesSinceSweep < minSweepPassages) revert TooFewPassages(passagesSinceSweep, minSweepPassages);
        uint256 passages = passagesSinceSweep;
        passagesSinceSweep = 0;
        euint64 held = chroma.confidentialBalanceOf(address(this));
        if (!FHE.isInitialized(held)) return held;
        FHE.allowTransient(held, address(chroma));
        moved = chroma.confidentialTransfer(treasury, held);
        emit Swept(treasury, moved, passages);
    }

    /// The traveller declares the value of their taxable goods. A new declaration replaces the old.
    function declare(address player, externalEuint64 encryptedValue, bytes calldata inputProof, Auth calldata auth) external {
        _authorise(player, ACTION_DECLARE, keccak256(abi.encode(encryptedValue)), auth);
        euint64 value = FHE.fromExternal(encryptedValue, inputProof);
        FHE.allowThis(value);
        FHE.allow(value, player);
        _declared[player] = Declaration({value: value, at: uint64(block.timestamp)});
        emit Declared(player, value);
    }

    function declaredAt(address traveller) external view returns (uint64) {
        return _declared[traveller].at;
    }

    /// The watch waves the traveller through: duty on the declaration, if they can pay it.
    function waveThrough(address traveller) external onlyRole(GameRoles.GAME) {
        euint64 declared = _take(traveller);
        euint64 duty = _duty(declared);
        euint64 paid = _charge(traveller, duty);
        FHE.allow(paid, traveller);
        emit WavedThrough(traveller, paid);
    }

    /// The watch opens the traveller's packs. No declaration counts as declaring nothing.
    function inspect(address traveller) external onlyRole(GameRoles.GAME) returns (uint256 inspectionId) {
        euint64 declared = _take(traveller);
        (, euint64 carriedValue) = carried.carriedOf(traveller);
        euint64 taxable = FHE.min(carriedValue, FHE.asEuint64(MAX_DECLARE));
        // honest: declared * 100 >= taxable * (100 - tolerance)
        ebool honest = FHE.ge(FHE.mul(declared, 100), FHE.mul(taxable, 100 - tolerancePct));
        euint64 undeclared = FHE.select(honest, FHE.asEuint64(0), FHE.sub(taxable, FHE.min(declared, taxable)));
        euint64 owed = FHE.add(_duty(declared), FHE.div(FHE.mul(undeclared, finePct), 100));
        euint64 paid = _charge(traveller, owed);
        ebool settled = FHE.eq(paid, owed);
        euint8 verdict = FHE.select(
            honest,
            FHE.asEuint8(HONEST),
            FHE.select(settled, FHE.asEuint8(CAUGHT), FHE.asEuint8(CAUGHT_UNPAID))
        );
        FHE.allowThis(verdict);
        FHE.allow(verdict, traveller);
        FHE.allow(paid, traveller);
        FHE.makePubliclyDecryptable(verdict);
        inspectionId = ++inspectionCount;
        _inspections[inspectionId] = Inspection({traveller: traveller, verdict: verdict, opened: false, openVerdict: 0});
        emit Inspected(inspectionId, traveller, verdict);
    }

    function confirmVerdict(uint256 inspectionId, uint8 verdict, bytes calldata decryptionProof) external {
        Inspection storage i = _inspections[inspectionId];
        if (i.traveller == address(0)) revert NoInspection(inspectionId);
        if (i.opened) revert AlreadyOpened(inspectionId);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(i.verdict);
        FHE.checkSignatures(handles, abi.encode(verdict), decryptionProof);
        i.opened = true;
        i.openVerdict = verdict;
        emit VerdictOpened(inspectionId, i.traveller, verdict);
    }

    function inspectionOf(uint256 inspectionId)
        external
        view
        returns (address traveller, euint8 verdict, bool opened, uint8 openVerdict)
    {
        Inspection storage i = _inspections[inspectionId];
        return (i.traveller, i.verdict, i.opened, i.openVerdict);
    }

    function _take(address traveller) private returns (euint64 declared) {
        Declaration storage d = _declared[traveller];
        declared = FHE.isInitialized(d.value) ? FHE.min(d.value, FHE.asEuint64(MAX_DECLARE)) : FHE.asEuint64(0);
        delete _declared[traveller];
    }

    function _duty(euint64 declared) private returns (euint64) {
        return FHE.div(FHE.mul(declared, dutyPct), 100);
    }

    /// Moves `amount` from the traveller into the strongbox, all or nothing.
    function _charge(address traveller, euint64 amount) private returns (euint64 paid) {
        FHE.allowTransient(amount, address(chroma));
        paid = chroma.confidentialTransferFrom(traveller, address(this), amount);
        FHE.allowThis(paid);
        passagesSinceSweep += 1;
    }
}
