// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint8, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {ICarried} from "./interfaces/ICarried.sol";

/// @notice The road has eyes. When a traveller leaves a gate, robbers size them up: the contract
/// compares the traveller's carried value (coin, items at their public base price, notes at face
/// value, kept running by Carried) with two public thresholds and opens only a band:
///   0 EMPTY, 1 MODEST, 2 RICH.
/// The number itself is never opened, so banking first or carrying cheap decoys changes the band
/// without anyone learning what was carried.
///
/// Only the game scans (a player cannot have a stranger scanned), at most once per traveller per
/// `minGap` seconds. The band is publicly decryptable; anyone may post its proof, and the contract
/// records the opened band with the time it was taken.
contract Roads is ZamaEthereumConfig, AccessControl {
    uint8 public constant EMPTY = 0;
    uint8 public constant MODEST = 1;
    uint8 public constant RICH = 2;

    struct Scan {
        uint256 id;
        euint8 band;
        uint64 takenAt;
        bool opened;
        uint8 openBand;
    }

    ICarried public immutable carried;
    /// Carried value at or above which a traveller reads as modest, and as rich.
    uint64 public modestAt = 50;
    uint64 public richAt = 300;
    uint64 public minGap = 60;
    uint256 public scanCount;
    mapping(address traveller => Scan) private _scans;

    event Scanned(uint256 indexed scanId, address indexed traveller, euint8 band);
    event BandOpened(uint256 indexed scanId, address indexed traveller, uint8 band, uint64 takenAt);
    event ThresholdsSet(uint64 modestAt, uint64 richAt, uint64 minGap);

    error ScannedTooSoon(address traveller, uint64 next);
    error NoScan(address traveller);
    error AlreadyOpened(address traveller);
    error BadThresholds();

    constructor(address admin, ICarried carried_) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        carried = carried_;
    }

    function setThresholds(uint64 modestAt_, uint64 richAt_, uint64 minGap_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (modestAt_ == 0 || richAt_ <= modestAt_) revert BadThresholds();
        modestAt = modestAt_;
        richAt = richAt_;
        minGap = minGap_;
        emit ThresholdsSet(modestAt_, richAt_, minGap_);
    }

    /// The game saw `traveller` leave a gate: take their band. Also readable by the traveller.
    function scan(address traveller) external onlyRole(GameRoles.GAME) returns (uint256 scanId) {
        Scan storage s = _scans[traveller];
        if (s.takenAt != 0 && block.timestamp < s.takenAt + minGap) revert ScannedTooSoon(traveller, s.takenAt + minGap);
        (euint64 value, ) = carried.carriedOf(traveller);
        euint8 band = FHE.select(
            FHE.ge(value, richAt),
            FHE.asEuint8(RICH),
            FHE.select(FHE.ge(value, modestAt), FHE.asEuint8(MODEST), FHE.asEuint8(EMPTY))
        );
        FHE.allowThis(band);
        FHE.allow(band, traveller);
        FHE.makePubliclyDecryptable(band);
        scanId = ++scanCount;
        _scans[traveller] = Scan({id: scanId, band: band, takenAt: uint64(block.timestamp), opened: false, openBand: 0});
        emit Scanned(scanId, traveller, band);
    }

    /// Anyone posts the band's public decryption; the contract checks it against the stored handle.
    function confirmBand(address traveller, uint8 band, bytes calldata decryptionProof) external {
        Scan storage s = _scans[traveller];
        if (s.takenAt == 0) revert NoScan(traveller);
        if (s.opened) revert AlreadyOpened(traveller);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(s.band);
        FHE.checkSignatures(handles, abi.encode(band), decryptionProof);
        s.opened = true;
        s.openBand = band;
        emit BandOpened(s.id, traveller, band, s.takenAt);
    }

    /// The traveller's latest scan: its handle, when it was taken, and the band once opened.
    function scanOf(address traveller)
        external
        view
        returns (uint256 scanId, euint8 band, uint64 takenAt, bool opened, uint8 openBand)
    {
        Scan storage s = _scans[traveller];
        return (s.id, s.band, s.takenAt, s.opened, s.openBand);
    }
}
