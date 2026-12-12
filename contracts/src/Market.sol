// SPDX-License-Identifier: MIT
pragma solidity ^0.8.27;

import {FHE, ebool, euint8, euint16, euint64, externalEuint64} from "@fhevm/solidity/lib/FHE.sol";
import {ZamaEthereumConfig} from "@fhevm/solidity/config/ZamaConfig.sol";
import {AccessControl} from "@openzeppelin/contracts/access/AccessControl.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {PlayerAuth} from "./lib/PlayerAuth.sol";
import {GameRoles} from "./lib/GameRoles.sol";
import {IChroma} from "./interfaces/IChroma.sol";
import {IItems} from "./interfaces/IItems.sol";

/// @notice The market's keepers, and haggling with them. Each keeper keeps its purse and stock here,
/// encrypted. Each game day the keeper's lowest selling price (floor) and highest buying price
/// (ceiling) for every item it trades are rolled on chain from the item's public base price, so
/// nobody, the game server included, knows them. A keeper's patience with each player is rolled the
/// same way, once a day.
///
/// A player leaves an offer (an encrypted price per unit). The contract compares it with the hidden
/// floor or ceiling and settles in the same transaction: coin and goods move only on a deal, and a
/// failed move moves nothing. The answer is one of five codes, made public, and nothing else is:
///   0 FAR     no deal, and the offer is not close
///   1 CLOSE   no deal, but within the close band ("you'll have to do better")
///   2 DEAL    settled
///   3 WALKED  the keeper's patience with this player ran out for the day ("not today")
///   4 SHORT   the price was right, but the stock, the keeper's purse or the player's coin was short
/// A deal never costs patience; every refused offer does.
///
/// The daily purse check opens only "below the broke line: yes or no".
contract Market is ZamaEthereumConfig, PlayerAuth, AccessControl {
    bytes32 public constant ACTION_BUY = keccak256("market.buy");
    bytes32 public constant ACTION_SELL = keccak256("market.sell");

    uint8 public constant FAR = 0;
    uint8 public constant CLOSE = 1;
    uint8 public constant DEAL = 2;
    uint8 public constant WALKED = 3;
    uint8 public constant SHORT = 4;

    uint16 public constant ROLL_RANGE = 1024;
    /// The most units one offer may name. With it, every price the contract accepts can be multiplied by the
    /// count and by 100 without wrapping (FHE arithmetic wraps silently).
    uint64 public constant MAX_COUNT = 1_000_000;

    struct Bands {
        /// Floor in [base * sellFrom%, base * (sellFrom + sellSpan)%).
        uint16 sellFromPct;
        uint16 sellSpanPct;
        /// Ceiling in [base * buyFrom%, base * (buyFrom + buySpan)%).
        uint16 buyFromPct;
        uint16 buySpanPct;
        /// A buy offer within this % of the floor (or a sell ask within this % above the ceiling) is CLOSE.
        uint16 closePct;
        /// Patience is PATIENCE_MIN + a roll in [0, patienceSpan), refused offers per keeper per player per day.
        uint8 patienceMin;
        uint8 patienceSpan;
    }

    struct Keeper {
        bool defined;
        euint64 purse;
        /// Game day of the last purse check that came back below the line; 0 when solvent.
        uint64 brokeSince;
        bool checking;
        ebool lastCheck;
    }

    struct Price {
        uint64 day;
        euint64 floor;
        euint64 ceiling;
    }

    struct Mood {
        uint64 day;
        euint8 patience;
        euint8 refused;
    }

    struct Offer {
        bytes32 keeper;
        address player;
        uint256 itemId;
        uint64 count;
        bool buying;
        euint8 answer;
        bool answered;
        uint8 openAnswer;
    }

    IChroma public immutable chroma;
    IItems public immutable items;
    /// Funds keepers and receives a closed keeper's goods.
    address public treasury;
    /// Reads keepers' purses and stock; set to the server's reading key.
    address public house;
    uint64 public dayLength = 1 days;
    uint64 public brokeBelow = 1000;
    Bands public bands = Bands({sellFromPct: 90, sellSpanPct: 60, buyFromPct: 40, buySpanPct: 50, closePct: 85, patienceMin: 2, patienceSpan: 4});

    mapping(bytes32 keeper => Keeper) private _keepers;
    mapping(bytes32 keeper => mapping(uint256 itemId => euint64)) private _stock;
    mapping(bytes32 keeper => mapping(uint256 itemId => Price)) private _prices;
    mapping(bytes32 keeper => mapping(address player => Mood)) private _moods;
    mapping(uint256 offerId => Offer) private _offers;
    uint256 public offerCount;

    event KeeperDefined(bytes32 indexed keeper);
    event KeeperFunded(bytes32 indexed keeper, euint64 moved);
    event KeeperPaidOut(bytes32 indexed keeper, address indexed to, euint64 moved);
    event Stocked(bytes32 indexed keeper, uint256 indexed itemId, euint64 added);
    event Destocked(bytes32 indexed keeper, uint256 indexed itemId, euint64 moved);
    event PricesRolled(bytes32 indexed keeper, uint64 indexed day, uint256[] itemIds);
    event OfferMade(uint256 indexed offerId, bytes32 indexed keeper, address indexed player, uint256 itemId, uint64 count, bool buying, euint8 answer);
    event OfferAnswered(uint256 indexed offerId, uint8 answer);
    event PurseCheckAsked(bytes32 indexed keeper, ebool below);
    event PurseChecked(bytes32 indexed keeper, bool below, uint64 day);

    error UnknownKeeper(bytes32 keeper);
    error KeeperExists(bytes32 keeper);
    error UnknownItem(uint256 itemId);
    error NotPricedToday(bytes32 keeper, uint256 itemId);
    error BadCount();
    error BadBands();
    error NoOffer(uint256 offerId);
    error AlreadyAnswered(uint256 offerId);
    error NoCheckPending(bytes32 keeper);

    constructor(address admin, IChroma chroma_, IItems items_, address treasury_) EIP712("ELEMENTAL Market", "1") {
        _grantRole(DEFAULT_ADMIN_ROLE, admin);
        chroma = chroma_;
        items = items_;
        treasury = treasury_;
    }

    // Settings.

    function setBands(Bands calldata b) external onlyRole(DEFAULT_ADMIN_ROLE) {
        if (b.sellSpanPct == 0 || b.buySpanPct == 0 || b.closePct == 0 || b.closePct > 100 || b.patienceSpan == 0) revert BadBands();
        if (uint32(b.buyFromPct) + b.buySpanPct > b.sellFromPct) revert BadBands();
        bands = b;
    }

    function setDayLength(uint64 seconds_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        dayLength = seconds_;
    }

    function setBrokeBelow(uint64 coin) external onlyRole(DEFAULT_ADMIN_ROLE) {
        brokeBelow = coin;
    }

    function setTreasury(address treasury_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        treasury = treasury_;
    }

    function setHouse(address house_) external onlyRole(DEFAULT_ADMIN_ROLE) {
        house = house_;
    }

    function today() public view returns (uint64) {
        return uint64(block.timestamp / dayLength) + 1;
    }

    // Keepers.

    function defineKeeper(bytes32 keeper) external onlyRole(GameRoles.GAME) {
        Keeper storage k = _keepers[keeper];
        if (k.defined) revert KeeperExists(keeper);
        k.defined = true;
        k.purse = _keep(FHE.asEuint64(0));
        emit KeeperDefined(keeper);
    }

    function keeperOf(bytes32 keeper) external view returns (bool defined, uint64 brokeSince, bool checking) {
        Keeper storage k = _keepers[keeper];
        return (k.defined, k.brokeSince, k.checking);
    }

    /// The house reads purses and stock (keepers are its agents); players never do.
    function purseOf(bytes32 keeper) external view returns (euint64) {
        return _keepers[keeper].purse;
    }

    function stockOf(bytes32 keeper, uint256 itemId) external view returns (euint64) {
        return _stock[keeper][itemId];
    }

    function priceDayOf(bytes32 keeper, uint256 itemId) external view returns (uint64) {
        return _prices[keeper][itemId].day;
    }

    /// Moves coin from the treasury into a keeper's purse. The treasury must have made this contract its operator.
    function fund(bytes32 keeper, uint64 amount) external onlyRole(GameRoles.GAME) {
        Keeper storage k = _known(keeper);
        euint64 a = FHE.asEuint64(amount);
        FHE.allowTransient(a, address(chroma));
        euint64 moved = chroma.confidentialTransferFrom(treasury, address(this), a);
        _setPurse(k, FHE.add(k.purse, moved));
        emit KeeperFunded(keeper, moved);
    }

    /// Pays from a keeper's purse: a shop owner's takings, tribute to the treasury. Moves nothing if short.
    function payOut(bytes32 keeper, address to, uint64 amount) external onlyRole(GameRoles.GAME) {
        Keeper storage k = _known(keeper);
        euint64 want = FHE.asEuint64(amount);
        ebool enough = FHE.ge(k.purse, want);
        euint64 pay = FHE.select(enough, want, FHE.asEuint64(0));
        FHE.allowTransient(pay, address(chroma));
        euint64 moved = chroma.confidentialTransfer(to, pay);
        _setPurse(k, FHE.sub(k.purse, moved));
        _allowHouse(moved);
        emit KeeperPaidOut(keeper, to, moved);
    }

    /// New goods for a keeper's shelf, minted to the market.
    function restock(bytes32 keeper, uint256 itemId, uint64 count) external onlyRole(GameRoles.GAME) {
        _known(keeper);
        (, , bool defined) = items.itemInfo(itemId);
        if (!defined) revert UnknownItem(itemId);
        euint64 c = FHE.asEuint64(count);
        FHE.allowTransient(c, address(items));
        euint64 minted = items.mint(address(this), itemId, c);
        _setStock(keeper, itemId, FHE.add(_stockOrZero(keeper, itemId), minted));
        emit Stocked(keeper, itemId, minted);
    }

    /// Takes up to `count` off a keeper's shelf into the treasury, so the shelf on chain can follow the town's
    /// shelf down (goods sold or spoiled off chain). Never more than the shelf holds.
    function destock(bytes32 keeper, uint256 itemId, uint64 count) external onlyRole(GameRoles.GAME) {
        _known(keeper);
        euint64 have = _stockOrZero(keeper, itemId);
        euint64 take = FHE.min(have, FHE.asEuint64(count));
        FHE.allowTransient(take, address(items));
        euint64 moved = items.confidentialTransferFrom(address(this), treasury, itemId, take);
        _setStock(keeper, itemId, FHE.sub(have, moved));
        emit Destocked(keeper, itemId, moved);
    }

    /// Rolls today's hidden floor and ceiling for each item. Once per item per game day.
    function rollPrices(bytes32 keeper, uint256[] calldata itemIds) external onlyRole(GameRoles.GAME) {
        _known(keeper);
        uint64 day = today();
        Bands memory b = bands;
        for (uint256 i = 0; i < itemIds.length; i++) {
            Price storage p = _prices[keeper][itemIds[i]];
            if (p.day == day) continue;
            (uint64 base, , bool defined) = items.itemInfo(itemIds[i]);
            if (!defined) revert UnknownItem(itemIds[i]);
            p.day = day;
            // Nobody is allowed to read these, the house included: only this contract compares with them.
            p.floor = _keep(_inBand(base, b.sellFromPct, b.sellSpanPct));
            p.ceiling = _keep(_inBand(base, b.buyFromPct, b.buySpanPct));
        }
        emit PricesRolled(keeper, day, itemIds);
    }

    // Haggling.

    /// The player offers `encryptedPrice` per unit for `count` of the keeper's `itemId`.
    /// The player must have made this contract an operator of their coin.
    function offerToBuy(
        address player,
        bytes32 keeper,
        uint256 itemId,
        uint64 count,
        externalEuint64 encryptedPrice,
        bytes calldata inputProof,
        Auth calldata auth
    ) external returns (uint256 offerId) {
        _authorise(player, ACTION_BUY, keccak256(abi.encode(keeper, itemId, count, encryptedPrice)), auth);
        Haggle memory h = Haggle(keeper, player, itemId, count, FHE.fromExternal(encryptedPrice, inputProof));
        offerId = _record(h, true, _buy(h));
    }

    /// The player asks `encryptedPrice` per unit to sell `count` of `itemId` to the keeper.
    /// The player must have made this contract an operator of their items.
    function offerToSell(
        address player,
        bytes32 keeper,
        uint256 itemId,
        uint64 count,
        externalEuint64 encryptedPrice,
        bytes calldata inputProof,
        Auth calldata auth
    ) external returns (uint256 offerId) {
        _authorise(player, ACTION_SELL, keccak256(abi.encode(keeper, itemId, count, encryptedPrice)), auth);
        Haggle memory h = Haggle(keeper, player, itemId, count, FHE.fromExternal(encryptedPrice, inputProof));
        offerId = _record(h, false, _sell(h));
    }

    struct Haggle {
        bytes32 keeper;
        address player;
        uint256 itemId;
        uint64 count;
        euint64 price;
    }

    /// Whether the keeper is still patient, whether the price meets the hidden floor (buying) or ceiling
    /// (selling), and whether a refused price was close. Nothing here moves.
    struct Verdict {
        ebool patient;
        ebool priceOk;
        ebool close;
    }

    function _judge(Haggle memory h, bool buying) private returns (Verdict memory v, Mood storage m) {
        _known(h.keeper);
        Price storage p = _priced(h.keeper, h.itemId, h.count);
        m = _mood(h.keeper, h.player);
        v.patient = FHE.lt(m.refused, m.patience);
        uint64 closePct = bands.closePct;
        // A price so large that price * count or price * 100 would wrap is no offer at all: it answers FAR and moves
        // nothing. Without this, 2 units at 2^63 + 1 each would cost 2 CHROMA in all.
        ebool sane = FHE.le(h.price, FHE.asEuint64(type(uint64).max / (h.count * 100)));
        if (buying) {
            v.priceOk = FHE.and(sane, FHE.and(v.patient, FHE.ge(h.price, p.floor)));
            // price * 100 >= floor * closePct
            v.close = FHE.and(sane, FHE.ge(FHE.mul(h.price, 100), FHE.mul(p.floor, closePct)));
        } else {
            v.priceOk = FHE.and(sane, FHE.and(v.patient, FHE.le(h.price, p.ceiling)));
            // price * 100 <= ceiling * (200 - closePct): within closePct's distance above the ceiling
            v.close = FHE.and(sane, FHE.le(FHE.mul(h.price, 100), FHE.mul(p.ceiling, 200 - closePct)));
        }
    }

    function _buy(Haggle memory h) private returns (euint8) {
        (Verdict memory v, Mood storage m) = _judge(h, true);
        ebool settle = FHE.and(v.priceOk, FHE.ge(_stockOrZero(h.keeper, h.itemId), FHE.asEuint64(h.count)));
        ebool deal = _takeCoin(h, settle);
        _giveGoods(h, deal);
        _refuse(m, deal, v.patient);
        return _answer(deal, v);
    }

    function _sell(Haggle memory h) private returns (euint8) {
        (Verdict memory v, Mood storage m) = _judge(h, false);
        euint64 total = FHE.mul(h.price, h.count);
        ebool settle = FHE.and(v.priceOk, FHE.ge(_known(h.keeper).purse, total));
        ebool deal = _takeGoods(h, settle);
        _payPlayer(h, deal, total);
        _refuse(m, deal, v.patient);
        return _answer(deal, v);
    }

    /// Buying: the player's coin into the keeper's purse, all or nothing.
    function _takeCoin(Haggle memory h, ebool settle) private returns (ebool deal) {
        Keeper storage k = _keepers[h.keeper];
        euint64 want = FHE.select(settle, FHE.mul(h.price, h.count), FHE.asEuint64(0));
        FHE.allowTransient(want, address(chroma));
        euint64 paid = chroma.confidentialTransferFrom(h.player, address(this), want);
        deal = FHE.and(settle, FHE.eq(paid, want));
        _setPurse(k, FHE.add(k.purse, paid));
    }

    /// Buying: the goods off the keeper's shelf, on a deal only.
    function _giveGoods(Haggle memory h, ebool deal) private {
        euint64 give = FHE.select(deal, FHE.asEuint64(h.count), FHE.asEuint64(0));
        FHE.allowTransient(give, address(items));
        euint64 given = items.confidentialTransferFrom(address(this), h.player, h.itemId, give);
        _setStock(h.keeper, h.itemId, FHE.sub(_stock[h.keeper][h.itemId], given));
    }

    /// Selling: the player's goods onto the keeper's shelf, all or nothing.
    function _takeGoods(Haggle memory h, ebool settle) private returns (ebool deal) {
        euint64 want = FHE.select(settle, FHE.asEuint64(h.count), FHE.asEuint64(0));
        FHE.allowTransient(want, address(items));
        euint64 moved = items.confidentialTransferFrom(h.player, address(this), h.itemId, want);
        deal = FHE.and(settle, FHE.eq(moved, want));
        _setStock(h.keeper, h.itemId, FHE.add(_stockOrZero(h.keeper, h.itemId), moved));
    }

    /// Selling: the keeper pays from its purse, on a deal only.
    function _payPlayer(Haggle memory h, ebool deal, euint64 total) private {
        Keeper storage k = _keepers[h.keeper];
        euint64 pay = FHE.select(deal, total, FHE.asEuint64(0));
        FHE.allowTransient(pay, address(chroma));
        euint64 paid = chroma.confidentialTransfer(h.player, pay);
        _setPurse(k, FHE.sub(k.purse, paid));
    }

    function offerOf(uint256 offerId)
        external
        view
        returns (bytes32 keeper, address player, uint256 itemId, uint64 count, bool buying, euint8 answer, bool answered, uint8 openAnswer)
    {
        Offer storage o = _offers[offerId];
        return (o.keeper, o.player, o.itemId, o.count, o.buying, o.answer, o.answered, o.openAnswer);
    }

    /// Anyone posts the public decryption of an offer's answer; the contract checks the proof and records it.
    function confirmAnswer(uint256 offerId, uint8 answer, bytes calldata decryptionProof) external {
        Offer storage o = _offers[offerId];
        if (o.player == address(0)) revert NoOffer(offerId);
        if (o.answered) revert AlreadyAnswered(offerId);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(o.answer);
        FHE.checkSignatures(handles, abi.encode(answer), decryptionProof);
        o.answered = true;
        o.openAnswer = answer;
        emit OfferAnswered(offerId, answer);
    }

    // The purse check.

    /// Opens only whether the keeper's purse is below the broke line.
    function checkPurse(bytes32 keeper) external onlyRole(GameRoles.GAME) {
        Keeper storage k = _known(keeper);
        ebool below = FHE.lt(k.purse, FHE.asEuint64(brokeBelow));
        FHE.allowThis(below);
        FHE.makePubliclyDecryptable(below);
        k.lastCheck = below;
        k.checking = true;
        emit PurseCheckAsked(keeper, below);
    }

    function confirmPurse(bytes32 keeper, bool below, bytes calldata decryptionProof) external {
        Keeper storage k = _known(keeper);
        if (!k.checking) revert NoCheckPending(keeper);
        bytes32[] memory handles = new bytes32[](1);
        handles[0] = FHE.toBytes32(k.lastCheck);
        FHE.checkSignatures(handles, abi.encode(below), decryptionProof);
        k.checking = false;
        uint64 day = today();
        if (!below) k.brokeSince = 0;
        else if (k.brokeSince == 0) k.brokeSince = day;
        emit PurseChecked(keeper, below, day);
    }

    // Internals.

    /// base * from% + roll * (base * span%) / 1024, the roll in [0, 1024). Rounded down; never below 1.
    function _inBand(uint64 base, uint16 fromPct, uint16 spanPct) private returns (euint64) {
        uint64 low = (base * fromPct) / 100;
        uint64 span = (base * spanPct) / 100;
        if (low == 0) low = 1;
        euint64 r = FHE.asEuint64(FHE.randEuint16(ROLL_RANGE));
        return FHE.add(FHE.div(FHE.mul(r, span), ROLL_RANGE), low);
    }

    function _answer(ebool deal, Verdict memory v) private returns (euint8) {
        euint8 refused = FHE.select(v.close, FHE.asEuint8(CLOSE), FHE.asEuint8(FAR));
        euint8 notDeal = FHE.select(v.priceOk, FHE.asEuint8(SHORT), refused);
        euint8 tired = FHE.select(v.patient, notDeal, FHE.asEuint8(WALKED));
        return FHE.select(deal, FHE.asEuint8(DEAL), tired);
    }

    /// Counts a refused offer only while the keeper is still patient, so the count stops at the limit and never
    /// wraps back to a patient keeper (256 refusals would otherwise reopen the haggle for endless probing).
    function _refuse(Mood storage m, ebool deal, ebool patient) private {
        ebool counts = FHE.and(patient, FHE.not(deal));
        m.refused = FHE.add(m.refused, FHE.select(counts, FHE.asEuint8(1), FHE.asEuint8(0)));
        FHE.allowThis(m.refused);
    }

    function _record(Haggle memory h, bool buying, euint8 answer) private returns (uint256 offerId) {
        offerId = ++offerCount;
        FHE.allowThis(answer);
        FHE.allow(answer, h.player);
        FHE.makePubliclyDecryptable(answer);
        _offers[offerId] = Offer({keeper: h.keeper, player: h.player, itemId: h.itemId, count: h.count, buying: buying, answer: answer, answered: false, openAnswer: 0});
        emit OfferMade(offerId, h.keeper, h.player, h.itemId, h.count, buying, answer);
    }

    /// Today's patience for this player at this keeper, rolled at their first offer of the day.
    function _mood(bytes32 keeper, address player) private returns (Mood storage m) {
        m = _moods[keeper][player];
        uint64 day = today();
        if (m.day == day) return m;
        m.day = day;
        Bands memory b = bands;
        m.patience = FHE.add(FHE.randEuint8(_pow2AtLeast(b.patienceSpan)), b.patienceMin);
        // A span that is not a power of two is clamped to its top, so patience stays within min + span - 1.
        m.patience = FHE.min(m.patience, uint8(b.patienceMin + b.patienceSpan - 1));
        m.refused = FHE.asEuint8(0);
        FHE.allowThis(m.patience);
        FHE.allowThis(m.refused);
    }

    function _pow2AtLeast(uint8 n) private pure returns (uint8 p) {
        p = 1;
        while (p < n) p <<= 1;
    }

    function _known(bytes32 keeper) private view returns (Keeper storage k) {
        k = _keepers[keeper];
        if (!k.defined) revert UnknownKeeper(keeper);
    }

    function _priced(bytes32 keeper, uint256 itemId, uint64 count) private view returns (Price storage p) {
        if (count == 0 || count > MAX_COUNT) revert BadCount();
        p = _prices[keeper][itemId];
        if (p.day != today()) revert NotPricedToday(keeper, itemId);
    }

    function _stockOrZero(bytes32 keeper, uint256 itemId) private returns (euint64 s) {
        s = _stock[keeper][itemId];
        if (!FHE.isInitialized(s)) {
            s = _keep(FHE.asEuint64(0));
            _stock[keeper][itemId] = s;
        }
    }

    function _setStock(bytes32 keeper, uint256 itemId, euint64 v) private {
        _stock[keeper][itemId] = _keep(v);
        _allowHouse(v);
    }

    function _setPurse(Keeper storage k, euint64 v) private {
        k.purse = _keep(v);
        _allowHouse(v);
    }

    /// The house (the game server's reading key) may read purses and stock: keepers are its agents.
    /// It is never allowed a floor, a ceiling or a patience.
    function _allowHouse(euint64 v) private {
        if (house != address(0)) FHE.allow(v, house);
    }

    function _keep(euint64 v) private returns (euint64) {
        FHE.allowThis(v);
        return v;
    }
}
