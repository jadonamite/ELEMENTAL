// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {PlayerAuth} from "../lib/PlayerAuth.sol";

/// @notice Every item kind in one contract, in ERC-7984's shape per item id. Ids are public; counts are encrypted.
interface IItems {
    event ConfidentialTransfer(address indexed from, address indexed to, uint256 indexed id, euint64 amount);
    event OperatorSet(address indexed holder, address indexed operator, uint48 until);
    event ItemDefined(uint256 indexed id, uint64 basePrice, bool taxable);

    /// Public, set once per id: the base price keepers' floors roll from and carried value counts at.
    function itemInfo(uint256 id) external view returns (uint64 basePrice, bool taxable, bool defined);

    function confidentialBalanceOf(address account, uint256 id) external view returns (euint64);
    function isOperator(address holder, address spender) external view returns (bool);
    function setOperator(address operator, uint48 until) external;

    function confidentialTransfer(address to, uint256 id, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external returns (euint64 transferred);
    function confidentialTransferFrom(address from, address to, uint256 id, euint64 amount)
        external returns (euint64 transferred);

    /// Relayed transfer. Signed args: abi.encode(to, id, encryptedAmount).
    function transferFor(
        address player,
        address to,
        uint256 id,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        PlayerAuth.Auth calldata auth
    ) external returns (euint64 transferred);
    /// Relayed `setOperator`. Signed args: abi.encode(operator, until).
    function setOperatorFor(address player, address operator, uint48 until, PlayerAuth.Auth calldata auth) external;

    /// Game role only.
    function mint(address to, uint256 id, euint64 amount) external returns (euint64 minted);
    function seizeAll(address from, address to, uint256[] calldata ids) external;
}
