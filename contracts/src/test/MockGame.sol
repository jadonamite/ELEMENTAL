// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Items} from "../Items.sol";
import {ICarried} from "../interfaces/ICarried.sol";

/// @notice Test stand-in for a game contract holding the game role.
contract MockGame is ZamaEthereumConfig {
    Items public immutable items;
    ICarried public immutable carried;
    euint64 public lastValue;
    euint64 public lastTaxable;

    constructor(Items items_, ICarried carried_) {
        items = items_;
        carried = carried_;
    }

    function mint(address to, uint256 id, uint64 amount) external {
        euint64 a = FHE.asEuint64(amount);
        FHE.allowTransient(a, address(items));
        items.mint(to, id, a);
    }

    /// Reads a player's carried values and lets the caller decrypt them (tests only).
    function peekCarried(address player) external {
        (lastValue, lastTaxable) = carried.carriedOf(player);
        FHE.allowThis(lastValue);
        FHE.allowThis(lastTaxable);
        FHE.allow(lastValue, msg.sender);
        FHE.allow(lastTaxable, msg.sender);
    }
}
