# ELEMENTS: Zama Developer Program, Season 5, Confidential Gaming

ELEMENTS is a third-person action RPG that runs in the browser. You fight with a sword and with your element, take loot from whoever you beat, haggle with shopkeepers, and carry your coin across roads where robbers are watching. Every secret a real economy needs is kept on chain with Zama's FHE: what you are, what a chest holds, a keeper's lowest price, what you carry, what you declare at the gate, where a treasure is buried, and what is about to happen in the world.

- **Live demo:** https://elemental-swart.vercel.app
- **Pitch video (3 min):** **[FILL: video link]**
- **X thread:** **[FILL: link to the thread]**
- **Code:** https://github.com/jadonamite/ELEMENTAL (contracts in `contracts/src`)
- **Network:** Ethereum Sepolia (chain id 11155111)

## The game in one minute

You are pulled into the world of ELEMENTS through a glitch in your own console, and you want to get home. The only one who might send you back is the Allborn, who commands all four elements, and nobody is sure the Allborn is real.

When you arrive, the world decides what you become. This is the Drawing. 85% come down as Shapers, who bend one of four elements: IGNIS (fire), AQUES (water), TERRA (earth) or AURA (air). 15% come down as the Hush, who never bend but are the only ones who can forge. You don't pick. The roll is made on chain and sealed, so nobody, the game included, knows your result before you do.

The world has Chromara, the Lord's city, at its centre and the four nations around it. You start in your nation's home town (Sindr for IGNIS, Varda for AQUES, Halda for TERRA, Naust for AURA), train with your master, then take the coach out. Fighting is real time: combos, heavy attacks, block, parry, dodge, lock-on and bending. When a fight ends the loser's loot drops in a chest where they fell, and you walk over to claim it. Die, and what you carried stays on the ground.

The economy runs on CHROMA, a confidential ERC-7984 coin. Fifteen keepers in Sindr's market each have a purse, stock and a memory of you. Counting houses bank your coin and give you notes. The town watch, the gate, the robbers on the road, the rumour board and the treasure maps all work off values nobody can read.

## How to play a round

A full round on Sepolia, start to finish. Keys: WASD to move, mouse to attack, R to block, E to interact, I for the satchel, M for maps.

1. **Rise.** Make your character and watch the Drawing. The contract rolls your result sealed; your browser decrypts it for you, then the opening is proven on chain.
2. **Fight and loot.** Beat a foe on the road (a robber, a deserter, an ember hound). A sealed chest is rolled from a public drop table. Walk over to it and open it: only then do you, and only you, see what it holds.
3. **Haggle.** Walk up to a keeper's stall and offer a price. Your offer is encrypted in your browser. The contract compares it with the keeper's hidden floor or ceiling and settles in the same transaction. All you hear back is the keeper's answer: deal, close, far, short, or "come back tomorrow".
4. **Bank or carry.** Bank coin at a counting house for an encrypted note, or carry it.
5. **Leave by the gate.** Hand in your papers: the value of your taxable goods, encrypted. The watch waves you through (duty on what you declared) or inspects you, comparing your declaration with what you really carry. Only "honest", "caught" or "caught, couldn't pay" is ever opened.
6. **Walk the road.** As you leave, the road takes your measure: empty, modest or rich. Robbers go for the rich. The band is opened, never the number.
7. **Rumours and maps.** Pay 25 CHROMA at the notice board to read a sealed rumour early (a firestorm, a rich caravan, a cache), or take a treasure map from a chest and dig where it points. The contract judges the dig and opens only "found" or "not found".

Players never see a wallet screen. Privy signs you in with Google or email and makes an embedded wallet. Your wallet signs each action, and the game's relayers send it, so you pay no gas.

## What is confidential, and why it has to be

Eleven contracts in `contracts/src`, Solidity 0.8.27, `@fhevm/solidity` 0.13.4 and `@openzeppelin/confidential-contracts` 0.5.3.

| Contract | What stays encrypted | Why it has to be private | What is ever opened |
|---|---|---|---|
| `Chroma.sol` | Every CHROMA balance and transfer (ERC-7984) | Robbers, rivals and keepers would read who is worth robbing or squeezing | Nothing |
| `Items.sol` | Every item balance, per item id | Same: a pack full of rare shards is a target | Nothing. Base price and taxable flag are public and fixed |
| `Notes.sol` | Banked coin and the value of each bearer note | A note is a cheque; its holder is public, its value is not | Nothing |
| `Carried.sol` | A running value of everything you carry, and its taxable part | It is the input the road and the gate judge; only game contracts can read it, for one transaction | Nothing |
| `Drawing.sol` | Your result: Shaper or Hush, and your nation | If it leaked or could be peeked at, players would throw away accounts until they drew the nation they wanted | Only the result, by you, with a proof checked on chain |
| `Loot.sol` | What each chest holds | A chest can be handed on or seized unopened. Nobody, the game included, can pick out the good ones | Nothing; the owner decrypts on opening |
| `Market.sol` | Each keeper's purse, stock, daily floor and ceiling per item, and patience with each player. Your offer | Haggling only means something if nobody knows the keeper's real price, the game server included | One answer code per offer: far, close, deal, walked or short. Once a day, "is this keeper below the broke line: yes or no" |
| `Roads.sol` | Your carried value | Banking first or carrying cheap decoys changes how rich you look without anyone learning what you carry | One band: empty, modest or rich |
| `Gate.sol` | Your declaration, your real cargo value, the duty and the fine | A customs check that reads your pack would tell the server and the chain your wealth | One verdict: honest, caught, or caught and unpaid. Duty and fines pool in the Gate's own strongbox and reach the treasury only after at least 20 passages, so not even the treasury key reads one traveller's fine |
| `Rumours.sol` | What, where and when a world event will happen | A rumour you can read early is worth paying for; one the server could read would be insider trading | Read early by buyers who paid. Opened for everyone when it falls, with a proof that it was sealed before |
| `Maps.sol` | Where each cache is buried, and where each digger stands | A map is the right to read the spot. Watchers of the chain learn neither the spot nor where anyone dug | "Found: yes or no" per dig. The spot, once claimed |

Two lines in `Market.sol` show the design best. The game server holds a reading key (the "house") so it can show a keeper's purse and stock in the game, but the contract never allows it a floor, a ceiling or a patience:

```solidity
// Nobody is allowed to read these, the house included: only this contract compares with them.
p.floor = _keep(_inBand(base, b.sellFromPct, b.sellSpanPct));
p.ceiling = _keep(_inBand(base, b.buyFromPct, b.buySpanPct));
```

Other details worth a look:

- **Failures move nothing.** FHE operations can't revert on a secret, so every move uses `FHE.select`: a buy with too little coin, a sale to a keeper with an empty purse, or a gate fine you can't cover moves 0 and returns a code that says so.
- **Overflow is refused.** FHE arithmetic wraps silently, so an offer whose price times count would wrap is refused as "far", and one offer is capped at 1,000,000 units (`Market.MAX_COUNT`).
- **Signed actions.** `lib/PlayerAuth.sol` checks an EIP-712 signature with a nonce and a deadline on every relayed player action, so a relayer can't act for a player who didn't sign.
- **Only the game rolls.** Drawing, Loot, Rumours and Maps rolls need the GAME role, so every roll passes the server's per-address limits. The server decides when to roll; it can't see or steer the result.

## How the randomness is verifiable

Every roll that matters is made inside a contract call with Zama's encrypted random functions (`FHE.randEuint8`, `FHE.randEuint16`, `FHE.randEuint32`). From that transaction on, the result exists only as an encrypted handle on chain. Nobody holds a key to read it except the addresses the contract allows, and the game server is never one of them.

When a result is opened, the clear value is posted with the decryption proof, and the contract checks it with `FHE.checkSignatures` against the handle it stored when it rolled. A value that wasn't the one rolled is refused. So anyone can check three things on Sepolia:

1. **The odds were public.** The Drawing's odds are constants (`HUSH_BELOW = 154` of 1024, so 15.04% Hush; the nation an even draw of four). Loot tables, the rumour table and each cache's square are defined on chain and readable with `tableOf` and the contracts' views.
2. **The roll came first.** The rolling transaction and its block are public, before anyone could know the result.
3. **The opening is the roll.** The opened value is accepted only with a valid proof against the sealed handle.

| Roll | Where | Range |
|---|---|---|
| Shaper or Hush, and nation | `Drawing.rise` | `randEuint16(1024) < 154`, then `randEuint8(4)` |
| Chest contents | `Loot.roll` | One `randEuint16(1024)` per group, matched against the table's ranges under encryption |
| Keeper floor and ceiling | `Market.rollPrices` | `randEuint16(1024)` inside a public band around the item's base price, once per game day |
| Keeper patience with a player | `Market` (daily mood) | `randEuint8` added to a public minimum, once per game day |
| World event: kind, target, timing | `Rumours` | `randEuint16(1024)` against the table, `randEuint32(window)` for the time |
| Buried spot | `Maps.bury` | `randEuint16(size)` on each axis inside a public square |

## Contracts on Sepolia

Chain id 11155111. Addresses are also in `deployments/sepolia.json`.

| Contract | Address |
|---|---|
| Chroma (CHROMA, ERC-7984) | `0xD1A84ED292BD74b0C275E061d3bc61a4083a1624` |
| Items | `0xD76E7df85158e2B8358A1d648548F2489BdB257C` |
| Notes | `0x25E7424B69b3666810a3ae632ef3744F0fDD2904` |
| Carried | `0x47A2BCD18a81d10dB7220f98F15f57D3D0B99bb6` |
| Drawing | `0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B` |
| Loot | `0xC7245fD0E08df6840D70cB98c1D12A623331fb8A` |
| Market | `0x3f2a90945DB4D25A0Fa835801508f2f8DCFdE10d` |
| Roads | `0xD6D2c0f55177707c5979cf983E0217eD98e5b015` |
| Gate | `0x0847a4f6B2870d7EeDF4A6b70f8AF2a0b53b90f9` |
| Rumours | `0x4890b57143a881bE8cfFa06b7DFb16171aA5D4de` |
| Maps | `0x45E1248b3CF2783fc8A2f3CB90f77Fa93585DAF6` |
| Treasury | `0xF64915f951Ef8a8307783B7feF702F856aDc01eB` |

Supporting data: `deployments/items.json` (18 items), `deployments/loot-tables.json` (drop tables, including the treasure cache table), `deployments/rumour-tables.json` (the world event table).

One full round on Sepolia (13 Dec 2026), a fresh wallet from sign-in to the counting house. Its purse ended at 720 and its bank at 100, read back by the player's own decryption:

| Step | Transaction |
|---|---|
| The Drawing rolled for the wallet | [0x186c86c8...](https://sepolia.etherscan.io/tx/0x186c86c8f99a77cfe087405ad684d6d458f211adb9a89c3c025535e703f1faf8) |
| The player reveals it | [0x85471f9c...](https://sepolia.etherscan.io/tx/0x85471f9c69dddbadd12214f33bd13d745c83176d57a561e92305d6a7325ea93b) |
| The opening proven on chain | [0xb3326d47...](https://sepolia.etherscan.io/tx/0xb3326d477a5e01c04df869a135f3b5c1e142d74978afa0510fa7ec69644975a5) |
| Arrival pouch from the treasury (1,000) | [0x7756c547...](https://sepolia.etherscan.io/tx/0x7756c54728f1aef2832fae5ba1c48b3732fbd22da8ef3995874817ed024bc0bd) |
| Coin from a won fight (20) | [0x5752c192...](https://sepolia.etherscan.io/tx/0x5752c192875b5c4c1d32f6436d528987f2af66635ba520202bb19e0a54f15e2d) |
| A sealed offer to a keeper | [0xbdab77b2...](https://sepolia.etherscan.io/tx/0xbdab77b2def3abb4c96a711cc01dfb9e4a84954b5eb6a1b43b76388e44a6a819) |
| The keeper's answer opened (a deal) | [0x784f0e51...](https://sepolia.etherscan.io/tx/0x784f0e5193849ad1de30620d6ec5e8624e77195447b8db42c31a6ec2087c5014) |
| Coin into the counting house (100) | [0x387cee9e...](https://sepolia.etherscan.io/tx/0x387cee9ef48497968cd060d04adc9f6add1288dc88ff0db845bda101b23047d3) |

## Architecture

```
Browser (client/)                 Game server (server/)                Sepolia (contracts/src)
Three.js game, Rapier physics     Colyseus rooms, authoritative        Chroma, Items, Notes, Carried
Privy embedded wallet       ───►  combat and world                ───► Drawing, Loot
Zama SDK: encrypts offers and     Relayer pool (4 keys) sends          Market, Roads, Gate
declarations, decrypts what       players' signed actions              Rumours, Maps
the player may read               Desks per contract, send queue
                                  that survives restarts, indexer
                                  SQLite ledger for off-chain play
```

- **Client (`client/`):** Vite, TypeScript and Three.js. Chain code in `client/src/zama/`. The browser encrypts the player's own inputs (an offer, a declaration) and decrypts only what the contracts allow the player.
- **Server (`server/`):** Colyseus game server and HTTP API. Chain code in `server/src/zama/`: the relayer pool, a desk for each contract (Drawing, Loot, Market, Gate, Rumours, Maps), a send queue that retries and survives restarts, and an indexer. Routes under `/api/zama/`.
- **Holdings client (`contracts/holdings`, `@elemental/holdings`):** the typed client both sides use for relayed coin, item, note, market and gate actions.
- **Shared (`shared/`):** rules both sides use: pricing, loot, the haggle answers, the gate and combat.

With chain settings off, the same game runs on the server's own ledger, so it can be played and tested without Sepolia.

## Run it locally

You need Node 24 or newer.

```bash
git clone https://github.com/jadonamite/ELEMENTAL.git
cd ELEMENTAL
npm ci
npm run dev          # client on http://127.0.0.1:5173, game server alongside
```

That runs the game on the server ledger with no chain. To play against Sepolia, set these for the server before `npm run dev`:

| Variable | What it is |
|---|---|
| `ZAMA_RPC_URL` | A Sepolia RPC URL |
| `ZAMA_SERVER_MNEMONIC` | The mnemonic the relayers and keepers derive from |
| `ZAMA_TREASURY_KEY` | The treasury's private key |
| `VITE_PRIVY_APP_ID` | Privy app id for sign-in (client) |

To deploy your own copy of the contracts:

```bash
cd contracts
npm ci
npx hardhat vars set MNEMONIC
npm run deploy:sepolia     # Carried, Chroma, Items, Notes; mints the supply; defines the items
npm run deploy:features    # Drawing, Loot, Market, Roads, Gate, Rumours, Maps; roles and tables
```

`deploy:features` is safe to run again: it fills in only what is missing.

## Tests

All tests run offline. The contract tests run on Zama's FHE mock through `@fhevm/hardhat-plugin`.

| Suite | Command | Result (12 Dec 2026) |
|---|---|---|
| Contracts | `cd contracts && npm ci && npm test` | 51 passing |
| Shared rules | `npm test --workspace @elements/shared` | 253 passing |
| Server | `npm test --workspace @elements/server` | 320 passing |
| Client | `npm test --workspace @elements/client` | 368 passing |

The contract tests cover each feature end to end: `core.ts` and `holdings.ts` (coin, items, notes, carried value, relayed actions), `drawing.ts`, `loot.ts`, `market.ts` (haggling, every answer code, the overflow case), `roads-gate.ts` (bands, honest and caught declarations, the strongbox), and `rumours-maps.ts` (sealing, early reads, opening proofs, digs and claims).

## Known limits

- The Vakna awakening roll (a Hush who gains an element) uses the server's secure random numbers, not the chain.
- The first-hour lock on a new player's 1,000 starting CHROMA is enforced by the game and the relayers, not by the coin contract.
- Contract sources are not yet verified on a block explorer.

## Credits

Built by Jadon. Much of the code was written with AI coding agents under my lead. Art sources and licences are listed in `docs/ASSETS.md`. Code is MIT or Apache 2.0, at your option.
