// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

/// @notice The slice of Loot that other game contracts call.
interface ILoot {
    /// Game role only: roll a sealed chest from a public table for `owner`.
    function roll(uint256 chestId, bytes32 table, address owner) external;
}
