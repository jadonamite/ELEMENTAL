// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {SignatureChecker} from "@openzeppelin/contracts/utils/cryptography/SignatureChecker.sol";

/// @notice Player authorisation for relayed calls. The server relays every player action and pays the
/// fee; the player's wallet signs, off chain, exactly which action it allows. A relayer can deliver or
/// withhold a signed action, never invent or alter one.
///
/// Signed message (EIP-712, domain bound to the contract):
///   Action(address player, bytes32 action, bytes32 args, uint256 nonce, uint64 deadline)
/// `action` is a per-function constant; `args` is keccak256(abi.encode(<the call's other arguments>)),
/// including encrypted input handles. A player calling directly (msg.sender == player) needs no signature.
abstract contract PlayerAuth is EIP712 {
    struct Auth {
        uint256 nonce;
        uint64 deadline;
        bytes signature;
    }

    bytes32 public constant ACTION_TYPEHASH =
        keccak256("Action(address player,bytes32 action,bytes32 args,uint256 nonce,uint64 deadline)");

    mapping(address player => mapping(uint256 nonce => bool)) public nonceUsed;

    error AuthExpired(uint64 deadline);
    error AuthNonceUsed(address player, uint256 nonce);
    error AuthBadSignature(address player);

    function actionDigest(
        address player,
        bytes32 action,
        bytes32 args,
        uint256 nonce,
        uint64 deadline
    ) public view returns (bytes32) {
        return _hashTypedDataV4(keccak256(abi.encode(ACTION_TYPEHASH, player, action, args, nonce, deadline)));
    }

    function _authorise(address player, bytes32 action, bytes32 args, Auth calldata auth) internal {
        if (msg.sender == player) return;
        if (block.timestamp > auth.deadline) revert AuthExpired(auth.deadline);
        if (nonceUsed[player][auth.nonce]) revert AuthNonceUsed(player, auth.nonce);
        nonceUsed[player][auth.nonce] = true;
        bytes32 digest = actionDigest(player, action, args, auth.nonce, auth.deadline);
        if (!SignatureChecker.isValidSignatureNow(player, digest, auth.signature)) revert AuthBadSignature(player);
    }
}
