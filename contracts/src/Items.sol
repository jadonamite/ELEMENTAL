// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {FHESafeMath} from "@openzeppelin/confidential-contracts/utils/FHESafeMath.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {ICarried} from "./interfaces/ICarried.sol";

/// @notice Every item kind in one contract, in ERC-7984's shape per item id. A transfer larger than the
/// balance moves zero and does not revert, as in ERC-7984, so failures reveal nothing.
/// Each item kind is defined once with a public base price and a taxable flag, and never changes: every
/// move is reported to Carried at that price.
contract Items is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_TRANSFER = keccak256("items.transfer");
    bytes32 public constant ACTION_SET_OPERATOR = keccak256("items.setOperator");

    struct ItemInfo {
        uint64 basePrice;
        bool taxable;
        bool defined;
    }

    ICarried public immutable carried;
    mapping(uint256 id => ItemInfo) public itemInfo;
    mapping(uint256 id => mapping(address account => euint64)) private _balances;
    mapping(address holder => mapping(address operator => uint48 until)) private _operators;

    event ConfidentialTransfer(address indexed from, address indexed to, uint256 indexed id, euint64 amount);
    event OperatorSet(address indexed holder, address indexed operator, uint48 until);
    event ItemDefined(uint256 indexed id, uint64 basePrice, bool taxable);

    error ItemsInvalidReceiver(address to);
    error ItemsUnauthorizedSpender(address holder, address spender);
    error ItemsUnauthorizedUseOfEncryptedAmount(euint64 amount, address user);
    error ItemsAlreadyDefined(uint256 id);
    error ItemsUndefined(uint256 id);

    constructor(address admin, ICarried carried_) EIP712("ELEMENTAL Items", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        carried = carried_;
    }

    function defineItem(uint256 id, uint64 basePrice, bool taxable) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (itemInfo[id].defined) revert ItemsAlreadyDefined(id);
        itemInfo[id] = ItemInfo({basePrice: basePrice, taxable: taxable, defined: true});
        emit ItemDefined(id, basePrice, taxable);
    }

    function confidentialBalanceOf(address account, uint256 id) external view returns (euint64) {
        return _balances[id][account];
    }

    function isOperator(address holder, address spender) public view returns (bool) {
        return holder == spender || block.timestamp <= _operators[holder][spender];
    }

    function setOperator(address operator, uint48 until) external {
        _setOperator(msg.sender, operator, until);
    }

    function setOperatorFor(address player, address operator, uint48 until, Auth calldata auth) external {
        _authorise(player, ACTION_SET_OPERATOR, keccak256(abi.encode(operator, until)), auth);
        _setOperator(player, operator, until);
    }

    function confidentialTransfer(address to, uint256 id, externalEuint64 encryptedAmount, bytes calldata inputProof)
        external
        returns (euint64)
    {
        return _transfer(msg.sender, to, id, _fromExternal(encryptedAmount, inputProof));
    }

    function transferFor(
        address player,
        address to,
        uint256 id,
        externalEuint64 encryptedAmount,
        bytes calldata inputProof,
        Auth calldata auth
    ) external returns (euint64) {
        _authorise(player, ACTION_TRANSFER, keccak256(abi.encode(to, id, encryptedAmount)), auth);
        return _transfer(player, to, id, _fromExternal(encryptedAmount, inputProof));
    }

    function confidentialTransferFrom(address from, address to, uint256 id, euint64 amount)
        external
        returns (euint64 transferred)
    {
        if (!FHE.isAllowed(amount, msg.sender)) revert ItemsUnauthorizedUseOfEncryptedAmount(amount, msg.sender);
        if (!isOperator(from, msg.sender)) revert ItemsUnauthorizedSpender(from, msg.sender);
        transferred = _transfer(from, to, id, amount);
        FHE.allowTransient(transferred, msg.sender);
    }

    function mint(address to, uint256 id, euint64 amount) external onlyRole(GameRoles.GAME) returns (euint64 minted) {
        if (!FHE.isAllowed(amount, msg.sender)) revert ItemsUnauthorizedUseOfEncryptedAmount(amount, msg.sender);
        if (to == address(0)) revert ItemsInvalidReceiver(to);
        if (!itemInfo[id].defined) revert ItemsUndefined(id);
        minted = _update(address(0), to, id, amount);
        FHE.allowTransient(minted, msg.sender);
    }

    function seizeAll(address from, address to, uint256[] calldata ids) external onlyRole(GameRoles.GAME) {
        if (to == address(0)) revert ItemsInvalidReceiver(to);
        for (uint256 i = 0; i < ids.length; i++) {
            euint64 balance = _balances[ids[i]][from];
            if (!FHE.isInitialized(balance)) continue;
            euint64 zero = FHE.asEuint64(0);
            FHE.allowThis(zero);
            FHE.allow(zero, from);
            _balances[ids[i]][from] = zero;
            euint64 updated = FHE.add(_balances[ids[i]][to], balance);
            FHE.allowThis(updated);
            FHE.allow(updated, to);
            _balances[ids[i]][to] = updated;
            FHE.allow(balance, to);
            _report(from, to, ids[i], balance);
            emit ConfidentialTransfer(from, to, ids[i], balance);
        }
    }

    function _fromExternal(externalEuint64 encryptedAmount, bytes calldata inputProof) private returns (euint64 amount) {
        amount = FHE.fromExternal(encryptedAmount, inputProof);
        FHE.allowTransient(amount, address(this));
    }

    function _setOperator(address holder, address operator, uint48 until) private {
        _operators[holder][operator] = until;
        emit OperatorSet(holder, operator, until);
    }

    function _transfer(address from, address to, uint256 id, euint64 amount) private returns (euint64) {
        if (to == address(0)) revert ItemsInvalidReceiver(to);
        return _update(from, to, id, amount);
    }

    /// Moves up to `amount`: the whole amount if `from` holds it, otherwise zero. Mints when `from` is zero.
    function _update(address from, address to, uint256 id, euint64 amount) private returns (euint64 transferred) {
        if (from == address(0)) {
            transferred = amount;
        } else {
            (ebool success, euint64 remaining) = FHESafeMath.tryDecrease(_balances[id][from], amount);
            FHE.allowThis(remaining);
            FHE.allow(remaining, from);
            _balances[id][from] = remaining;
            transferred = FHE.select(success, amount, FHE.asEuint64(0));
            FHE.allow(transferred, from);
        }
        euint64 updated = FHE.add(_balances[id][to], transferred);
        FHE.allowThis(updated);
        FHE.allow(updated, to);
        _balances[id][to] = updated;
        FHE.allowThis(transferred);
        FHE.allow(transferred, to);
        _report(from, to, id, transferred);
        emit ConfidentialTransfer(from, to, id, transferred);
    }

    function _report(address from, address to, uint256 id, euint64 moved) private {
        ItemInfo memory info = itemInfo[id];
        euint64 value = FHE.mul(moved, info.basePrice);
        FHE.allowTransient(value, address(carried));
        carried.onMove(from, to, value, info.taxable);
    }
}
