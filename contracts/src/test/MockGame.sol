// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, euint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {Items} from "../Items.sol";

/// @notice Test stand-in for a game contract holding the game role.
contract MockGame is ZamaEthereumConfig {
    Items public immutable items;

    constructor(Items items_) {
        items = items_;
    }

    function mint(address to, uint256 id, uint64 amount) external {
        euint64 a = FHE.asEuint64(amount);
        FHE.allowTransient(a, address(items));
        items.mint(to, id, a);
    }
}
