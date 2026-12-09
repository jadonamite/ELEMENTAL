// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {GameRoles} from "./lib/GameRoles.sol";

/// @notice Each player's carried value as one running encrypted number: carried coin, plus items at their
/// public base price, plus notes at face value. A second number counts taxable goods only. Chroma, Items
/// and Notes report every move, so a robber scan or a gate inspection compares one handle instead of
/// summing every holding. Nobody can read these values directly, the player included; game contracts
/// receive them for one transaction only.
///
/// Every move is reported with the exact amount that moved, and item prices never change once set, so
/// the running value always equals the sum of holdings and a decrease never goes below zero.
contract Carried is ZamaEthereumConfig, AccessControl {
    /// Chroma, Items and Notes.
    bytes32 public constant SOURCE = keccak256("elemental.role.carried-source");

    mapping(address account => euint64) private _value;
    mapping(address account => euint64) private _taxable;
    /// Contracts and game wallets that hold value but never travel: the counting house, the treasury,
    /// keepers' tills. Their moves are not counted.
    mapping(address account => bool) public untracked;

    event UntrackedSet(address indexed account, bool untracked);

    error CarriedUnauthorizedUseOfEncryptedAmount(euint64 amount, address user);

    constructor(address admin) {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    /// Set only before the account holds anything, or the running value drifts from its holdings.
    function setUntracked(address account, bool value) external onlyRole(DEFAULT_ADMIN_ROLE) {
        untracked[account] = value;
        emit UntrackedSet(account, value);
    }

    /// Source only: `value` moved from `from` to `to` (zero address for a mint or burn).
    function onMove(address from, address to, euint64 value, bool taxable) external onlyRole(SOURCE) {
        if (!FHE.isAllowed(value, msg.sender)) revert CarriedUnauthorizedUseOfEncryptedAmount(value, msg.sender);
        if (from != address(0) && !untracked[from]) {
            _value[from] = _keep(FHE.sub(_value[from], value));
            if (taxable) _taxable[from] = _keep(FHE.sub(_taxable[from], value));
        }
        if (to != address(0) && !untracked[to]) {
            _value[to] = _keep(FHE.add(_value[to], value));
            if (taxable) _taxable[to] = _keep(FHE.add(_taxable[to], value));
        }
    }

    /// Game role only: the player's carried and taxable values, usable by the caller for this transaction.
    /// A player who never held anything gets encrypted zeros.
    function carriedOf(address player) external onlyRole(GameRoles.GAME) returns (euint64 value, euint64 taxable) {
        value = _orZero(_value[player]);
        taxable = _orZero(_taxable[player]);
        FHE.allowTransient(value, msg.sender);
        FHE.allowTransient(taxable, msg.sender);
    }

    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        return v;
    }

    function _orZero(euint64 v) private returns (euint64) {
        if (FHE.isInitialized(v)) return v;
        return _keep(FHE.asEuint64(0));
    }
}
