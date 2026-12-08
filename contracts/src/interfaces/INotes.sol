// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {PlayerAuth} from "../lib/PlayerAuth.sol";

/// @notice The counting house: banked coin (safe from robbery and death) and notes, bearer items with an
/// encrypted value. A note's holder is public; its value is readable only by holders it has passed through.
interface INotes {
    event Banked(address indexed player, euint64 moved);
    event Withdrawn(address indexed player, euint64 moved);
    event NoteIssued(uint256 indexed noteId, address indexed owner, euint64 value);
    event NoteMoved(uint256 indexed noteId, address indexed from, address indexed to);
    event NoteRedeemed(uint256 indexed noteId, address indexed by, euint64 value);

    function bankedOf(address player) external view returns (euint64);
    function noteOf(uint256 noteId) external view returns (address owner, euint64 value);

    /// Each requires this contract to be the player's CHROMA operator (set once at sign-in).
    /// Signed args: abi.encode(encryptedAmount).
    function bank(address player, externalEuint64 encryptedAmount, bytes calldata inputProof, PlayerAuth.Auth calldata auth)
        external returns (euint64 moved);
    function withdraw(address player, externalEuint64 encryptedAmount, bytes calldata inputProof, PlayerAuth.Auth calldata auth)
        external returns (euint64 moved);
    function issue(address player, externalEuint64 encryptedAmount, bytes calldata inputProof, PlayerAuth.Auth calldata auth)
        external returns (uint256 noteId);
    /// Signed args: abi.encode(noteId, to).
    function transferNote(address player, uint256 noteId, address to, PlayerAuth.Auth calldata auth) external;
    /// Signed args: abi.encode(noteId).
    function redeem(address player, uint256 noteId, PlayerAuth.Auth calldata auth) external;

    /// Game role only: notes travel with the death drop.
    function seizeNote(uint256 noteId, address to) external;
}
