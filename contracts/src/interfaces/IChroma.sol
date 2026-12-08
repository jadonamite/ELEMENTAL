// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {IERC7984} from "@openzeppelin/confidential-contracts/interfaces/IERC7984.sol";
import {PlayerAuth} from "../lib/PlayerAuth.sol";

/// @notice CHROMA, the carried coin: a standard ERC-7984 confidential token with relayed entry points.
interface IChroma is IERC7984 {
    /// Relayed `confidentialTransfer`. Signed args: abi.encode(to, encryptedAmount).
    function transferFor(
        address player,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        PlayerAuth.Auth calldata auth
    ) external returns (euint64 transferred);

    /// Relayed `setOperator`. Signed args: abi.encode(operator, until).
    function setOperatorFor(address player, address operator, uint48 until, PlayerAuth.Auth calldata auth) external;

    /// Game role only: move all of `from`'s carried coin to `to` (death drop). Never decrypted.
    function seizeAll(address from, address to) external returns (euint64 moved);
}
