// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {ERC7984} from "@openzeppelin/confidential-contracts/token/ERC7984/ERC7984.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";

/// @notice CHROMA: the carried coin. Fixed supply minted once to the treasury; whole coins (0 decimals).
contract Chroma is ZamaEthereumConfig, ERC7984, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_TRANSFER = keccak256("chroma.transfer");
    bytes32 public constant ACTION_SET_OPERATOR = keccak256("chroma.setOperator");

    constructor(address admin, address treasury, uint64 genesisSupply)
        ERC7984("Chroma", "CHROMA", "")
        EIP712("ELEMENTAL Chroma", "1")
    {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        _mint(treasury, FHE.asEuint64(genesisSupply));
    }

    function decimals() public pure override returns (uint8) {
        return 0;
    }

    function transferFor(
        address player,
        address to,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        Auth calldata auth
    ) external returns (euint64 transferred) {
        _authorise(player, ACTION_TRANSFER, keccak256(abi.encode(to, encryptedAmount)), auth);
        euint64 amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(amount, address(this));
        transferred = _transfer(player, to, amount);
    }

    function setOperatorFor(address player, address operator, uint48 until, Auth calldata auth) external {
        _authorise(player, ACTION_SET_OPERATOR, keccak256(abi.encode(operator, until)), auth);
        _setOperator(player, operator, until);
    }

    function seizeAll(address from, address to) external onlyRole(GameRoles.GAME) returns (euint64 moved) {
        euint64 balance = confidentialBalanceOf(from);
        if (!FHE.isInitialized(balance)) return balance;
        moved = _transfer(from, to, balance);
        FHE.allowTransient(moved, msg.sender);
    }

    function supportsInterface(bytes4 interfaceId) public view override(ERC7984, AccessControl) returns (bool) {
        return ERC7984.supportsInterface(interfaceId) || AccessControl.supportsInterface(interfaceId);
    }
}
