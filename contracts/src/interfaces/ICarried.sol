// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {euint64} from "@fhevm/solidity/lib/FHE.sol";

/// @notice Running encrypted carried value per player: coin + items at base price + notes at face value,
/// and the taxable part alone. Read by game contracts only (robber scans, the gate).
interface ICarried {
    function untracked(address account) external view returns (bool);
    /// Source contracts (Chroma, Items, Notes) only.
    function onMove(address from, address to, euint64 value, bool taxable) external;
    /// Game role only; the handles are allowed to the caller for this transaction.
    function carriedOf(address player) external returns (euint64 value, euint64 taxable);
}
