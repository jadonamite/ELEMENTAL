// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHESafeMath} from "@openzeppelin/confidential-contracts/utils/FHESafeMath.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {IChroma} from "./interfaces/IChroma.sol";
import {ICarried} from "./interfaces/ICarried.sol";

/// @notice The counting house. Banked coin is held here as CHROMA, with each player's share encrypted;
/// robbery and death touch only carried coin. Notes are bearer items worth an encrypted amount of banked
/// coin: the holder is public, the value is readable by every holder the note has passed through.
/// A held note counts towards its holder's carried value at face value; banked coin does not.
contract Notes is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_BANK = keccak256("notes.bank");
    bytes32 public constant ACTION_WITHDRAW = keccak256("notes.withdraw");
    bytes32 public constant ACTION_ISSUE = keccak256("notes.issue");
    bytes32 public constant ACTION_TRANSFER_NOTE = keccak256("notes.transferNote");
    bytes32 public constant ACTION_REDEEM = keccak256("notes.redeem");

    struct Note {
        address owner;
        euint64 value;
    }

    IChroma public immutable chroma;
    ICarried public immutable carried;
    uint256 public noteCount;
    mapping(address player => euint64) private _banked;
    mapping(uint256 noteId => Note) private _notes;

    event Banked(address indexed player, euint64 moved);
    event Withdrawn(address indexed player, euint64 moved);
    event NoteIssued(uint256 indexed noteId, address indexed owner, euint64 value);
    event NoteMoved(uint256 indexed noteId, address indexed from, address indexed to);
    event NoteRedeemed(uint256 indexed noteId, address indexed by, euint64 value);

    error NotNoteOwner(uint256 noteId, address player);
    error InvalidReceiver(address to);

    constructor(address admin, IChroma chroma_, ICarried carried_) EIP712("ELEMENTAL Notes", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        chroma = chroma_;
        carried = carried_;
    }

    function bankedOf(address player) external view returns (euint64) {
        return _banked[player];
    }

    function noteOf(uint256 noteId) external view returns (address owner, euint64 value) {
        Note storage n = _notes[noteId];
        return (n.owner, n.value);
    }

    function bank(address player, externalEuint64 encryptedAmount, bytes calldata inputProof, Auth calldata auth)
        external
        returns (euint64 moved)
    {
        _authorise(player, ACTION_BANK, keccak256(abi.encode(encryptedAmount)), auth);
        euint64 amount = _fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(amount, address(chroma));
        moved = chroma.confidentialTransferFrom(player, address(this), amount);
        _setBanked(player, FHE.add(_banked[player], moved));
        FHE.allowThis(moved);
        FHE.allow(moved, player);
        emit Banked(player, moved);
    }

    function withdraw(address player, externalEuint64 encryptedAmount, bytes calldata inputProof, Auth calldata auth)
        external
        returns (euint64 moved)
    {
        _authorise(player, ACTION_WITHDRAW, keccak256(abi.encode(encryptedAmount)), auth);
        euint64 taken = _takeBanked(player, _fromExternal(encryptedAmount, inputProof));
        FHE.allowTransient(taken, address(chroma));
        moved = chroma.confidentialTransfer(player, taken);
        FHE.allowThis(moved);
        FHE.allow(moved, player);
        emit Withdrawn(player, moved);
    }

    function issue(address player, externalEuint64 encryptedAmount, bytes calldata inputProof, Auth calldata auth)
        external
        returns (uint256 noteId)
    {
        _authorise(player, ACTION_ISSUE, keccak256(abi.encode(encryptedAmount)), auth);
        euint64 value = _takeBanked(player, _fromExternal(encryptedAmount, inputProof));
        FHE.allowThis(value);
        FHE.allow(value, player);
        noteId = ++noteCount;
        _notes[noteId] = Note({owner: player, value: value});
        _report(address(0), player, value);
        emit NoteIssued(noteId, player, value);
    }

    function transferNote(address player, uint256 noteId, address to, Auth calldata auth) external {
        _authorise(player, ACTION_TRANSFER_NOTE, keccak256(abi.encode(noteId, to)), auth);
        if (_notes[noteId].owner != player) revert NotNoteOwner(noteId, player);
        _moveNote(noteId, player, to);
    }

    function redeem(address player, uint256 noteId, Auth calldata auth) external {
        _authorise(player, ACTION_REDEEM, keccak256(abi.encode(noteId)), auth);
        Note memory n = _notes[noteId];
        if (n.owner != player) revert NotNoteOwner(noteId, player);
        delete _notes[noteId];
        _report(player, address(0), n.value);
        _setBanked(player, FHE.add(_banked[player], n.value));
        emit NoteRedeemed(noteId, player, n.value);
    }

    function seizeNote(uint256 noteId, address to) external onlyRole(GameRoles.GAME) {
        address owner = _notes[noteId].owner;
        if (owner == address(0)) revert NotNoteOwner(noteId, owner);
        _moveNote(noteId, owner, to);
    }

    function _moveNote(uint256 noteId, address from, address to) private {
        if (to == address(0)) revert InvalidReceiver(to);
        _notes[noteId].owner = to;
        FHE.allow(_notes[noteId].value, to);
        _report(from, to, _notes[noteId].value);
        emit NoteMoved(noteId, from, to);
    }

    function _report(address from, address to, euint64 value) private {
        FHE.allowTransient(value, address(carried));
        carried.onMove(from, to, value, false);
    }

    /// Takes up to `amount` from the player's banked coin: all of it if banked, otherwise zero.
    function _takeBanked(address player, euint64 amount) private returns (euint64 taken) {
        (ebool ok, euint64 remaining) = FHESafeMath.tryDecrease(_banked[player], amount);
        _setBanked(player, remaining);
        taken = FHE.select(ok, amount, FHE.asEuint64(0));
        FHE.allowThis(taken);
    }

    function _setBanked(address player, euint64 value) private {
        FHE.allowThis(value);
        FHE.allow(value, player);
        _banked[player] = value;
    }

    function _fromExternal(externalEuint64 encryptedAmount, bytes calldata inputProof) private returns (euint64 amount) {
        amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(amount, address(this));
    }
}
