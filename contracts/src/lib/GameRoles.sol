// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice Roles shared by every ELEMENTAL contract.
library GameRoles {
    /// Game contracts (Loot, Market, Roads, ...) allowed to mint items and seize holdings on a death drop.
    bytes32 internal constant GAME = keccak256("elemental.role.game");
    /// The server's attesting key: kills, positions, inspections.
    bytes32 internal constant OPERATOR = keccak256("elemental.role.operator");
}
