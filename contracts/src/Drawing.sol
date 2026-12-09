// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint16} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";

/// @notice The Drawing: each address rises once, with a result rolled under encryption that only the
/// player can read. The result stays sealed until the player walks into the world and opens it; then
/// anyone can post the decryption proof and the contract records it publicly.
///
/// Result code: 0-3 Shaper of IGNIS, AQUES, TERRA, AURA; 4-7 Hush of the same nations.
/// Odds: Hush when a roll in [0, 1024) is below 154 (154/1024 = 15.04%); the nation is an even draw of
/// four, separately rolled, so each Shaper nation is 870/4096 = 21.24%.
///
/// Only the game may roll, so every roll passes the server's per-address limits: a key that could roll
/// for itself could be thrown away until it drew the nation its owner wanted. A guest's roll is made
/// on a key the browser holds, then moved by that key's signature to the player's own wallet.
contract Drawing is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_MOVE = keccak256("drawing.move");
    bytes32 public constant ACTION_REVEAL = keccak256("drawing.reveal");

    uint16 public constant ROLL_RANGE = 1024;
    uint16 public constant HUSH_BELOW = 154;
    uint8 public constant HUSH = 4;

    enum Stage {
        None,
        Rolled,
        Moved,
        Opening,
        Open
    }

    mapping(address player => Stage) public stageOf;
    mapping(address player => euint8) private _result;
    mapping(address player => uint8) private _open;

    event Rose(address indexed player, euint8 result);
    event RisingMoved(address indexed from, address indexed to);
    event OpeningAsked(address indexed player, euint8 result);
    event Opened(address indexed player, uint8 result);

    error WrongStage(address player, Stage stage);

    constructor(address admin) EIP712("ELEMENTAL Drawing", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
    }

    function resultOf(address player) external view returns (euint8) {
        return _result[player];
    }

    /// @notice The opened result; reverts until the player has opened it and the proof was posted.
    function openResultOf(address player) external view returns (uint8) {
        if (stageOf[player] != Stage.Open) revert WrongStage(player, stageOf[player]);
        return _open[player];
    }

    function rise(address player) external onlyRole(GameRoles.GAME) returns (euint8 result) {
        _need(player, Stage.None);
        ebool hush = FHE.lt(FHE.randEuint16(ROLL_RANGE), HUSH_BELOW);
        euint8 nation = FHE.randEuint8(4);
        result = FHE.add(nation, FHE.select(hush, FHE.asEuint8(HUSH), FHE.asEuint8(0)));
        _keep(player, result);
        stageOf[player] = Stage.Rolled;
        emit Rose(player, result);
    }

    /// @notice A guest key hands its sealed result to the player's wallet; the guest key is spent.
    function move(address from, address to, Auth calldata auth) external {
        _authorise(from, ACTION_MOVE, keccak256(abi.encode(to)), auth);
        _need(from, Stage.Rolled);
        _need(to, Stage.None);
        _keep(to, _result[from]);
        stageOf[from] = Stage.Moved;
        stageOf[to] = Stage.Rolled;
        _result[from] = euint8.wrap(0);
        emit RisingMoved(from, to);
    }

    /// @notice The player walks in: their result becomes publicly decryptable.
    function reveal(address player, Auth calldata auth) external {
        _authorise(player, ACTION_REVEAL, keccak256(""), auth);
        _need(player, Stage.Rolled);
        FHE.makePubliclyDecryptable(_result[player]);
        stageOf[player] = Stage.Opening;
        emit OpeningAsked(player, _result[player]);
    }

    /// @notice Anyone posts the decryption proof; the contract checks it against the stored result.
    function confirmReveal(address player, uint8 result, bytes calldata decryptionProof) external {
        _need(player, Stage.Opening);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(_result[player]);
        FHE.checkSignatures(handles, abi.encode(result), decryptionProof);
        _open[player] = result;
        stageOf[player] = Stage.Open;
        emit Opened(player, result);
    }

    function _keep(address player, euint8 result) private {
        _result[player] = result;
        FHE.allowThis(result);
        FHE.allow(result, player);
    }

    function _need(address player, Stage stage) private view {
        if (stageOf[player] != stage) revert WrongStage(player, stageOf[player]);
    }
}
