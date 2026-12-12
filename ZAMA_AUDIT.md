# ELEMENTAL: Zama Season 5 audit (11 Dec 2026)

Audit for the Zama Developer Program Mainnet Season 5 Confidential Gaming entry. It covers
branch `lane/chance` at `6ad6eac`, the branch with the most work. The repo is
https://github.com/jadonamite/ELEMENTAL (public). The project is called ELEMENTAL; players still see
the game as ELEMENTS.

## Branches at the time of this audit

| Branch | Commit | On origin |
|---|---|---|
| `lane/chance` | `6ad6eac` | yes, same commit |
| `main` | `df3ff6e` | origin/main is `807f5c6`; local main is 8 commits ahead |
| `lane/contracts` | `6e443aa` | no branch on origin |
| `lane/platform` | `48eec1c` | no branch on origin |
| `lane/port` | `c2f0e6b` | no branch on origin |

Every local commit is already reachable from `origin/lane/chance`. None of the lanes are merged into main.

## Contracts (`contracts/src`)

Solidity 0.8.27, `@fhevm/solidity` 0.13.4, `@openzeppelin/confidential-contracts` 0.5.3.

| Contract | What it does |
|---|---|
| `Chroma.sol` | CHROMA, the coin. ERC-7984 confidential token, 0 decimals, fixed supply minted once to the treasury. Relayed transfers (`transferFor`) and `seizeAll` for death drops. Reports every move to Carried. |
| `Items.sol` | Every item kind, with an encrypted balance per item id in ERC-7984's shape. Base price and taxable flag are public and fixed. A move larger than the balance moves 0 and does not revert. |
| `Carried.sol` | A running encrypted carried value per player (coin, items at base price, notes) and a taxable-only value. Only game contracts can read it, through `carriedOf()`, for one transaction. This is the input for the planned robber and gate checks. |
| `Notes.sol` | The counting house: encrypted banked coin, and bearer notes whose holder is public and whose value is encrypted. Covers bank, withdraw, issue, hand over, redeem and seize. |
| `Drawing.sol` | Rolls each player's nation once, on chain, sealed so only the player can read it. A guest key can hand the roll to the player's wallet. Opening the result publicly checks the decryption proof with `FHE.checkSignatures`. |
| `Loot.sol` | Loot chests: public drop tables, rolls encrypted until opened. Chests can be handed on unopened, claimed, opened, or seized from a fallen player without being read. Unclaimed seized goods go back to the treasury through `reclaim`. |
| `lib/PlayerAuth.sol` | EIP-712 signed player actions (nonce and deadline) for relayed calls. |
| `lib/GameRoles.sol` | The GAME and OPERATOR roles. |

## Sepolia deployment (`deployments/sepolia.json`, chain id 11155111)

| Contract | Address |
|---|---|
| Chroma (ERC-7984 coin, CHROMA) | `0xD1A84ED292BD74b0C275E061d3bc61a4083a1624` |
| Items | `0xD76E7df85158e2B8358A1d648548F2489BdB257C` |
| Notes | `0x25E7424B69b3666810a3ae632ef3744F0fDD2904` |
| Carried | `0x47A2BCD18a81d10dB7220f98F15f57D3D0B99bb6` |
| Drawing | `0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B` |
| Loot | `0xC7245fD0E08df6840D70cB98c1D12A623331fb8A` |
| Treasury wallet | `0xF64915f951Ef8a8307783B7feF702F856aDc01eB` |
| Retired Loot | `0x5D84912FF01db86b27294cEa75D4EAEb552e7628`, `0xa8a83172581E041E6D09f2AE4a0A97d611c37857` |

- `sepolia.json` also records each deploy transaction and block. The genesis supply is 100,000,000 CHROMA.
- `deployments/items.json` lists 18 items, all defined on chain.
- `deployments/loot-tables.json` holds 29 drop tables.
- No Etherscan source verification step exists in the scripts.

## Deploy scripts and network config

- `contracts/hardhat.config.ts`:
  - Network `sepolia` has chain id 11155111 and no accounts in the config. Scripts sign through `scripts/lib/live.ts`, which prices each transaction and refuses fees above a ceiling.
  - The RPC address comes from `SEPOLIA_RPC_URL`. If unset, it uses the local failover proxy `scripts/rpc-proxy.mjs` on port 8547.
- `npm run deploy:sepolia` runs `scripts/deploy.ts`: it deploys Carried, Chroma, Items and Notes, wires them, mints the genesis supply and defines the items.
- `npm run deploy:features` runs `scripts/deploy-features.ts`: it deploys Drawing and Loot, grants roles and defines the loot tables. Re-running it only fills in what is missing.
- Other scripts:
  - `scripts/define-items.ts` defines the item catalogue.
  - `scripts/retire.ts` takes roles back from a retired contract.
  - `scripts/live-smoke.ts` is a live check on Sepolia.
  - `scripts/fee-check.ts` checks network fees.

## Frontend and relayer server

- **Client (`client/`):** Vite, TypeScript and Three.js. `npm run dev` serves it on 127.0.0.1:5173. Chain code is in `client/src/zama/`. Privy creates an embedded wallet for each player; the Zama SDK encrypts and decrypts in the browser.
- **Server (`server/`):** the Colyseus game server, which also runs the relayer. `npm run dev` runs it in development; a production build runs `npm start`.
  - Chain code is in `server/src/zama/`: the relayer pool, the send queue (survives restarts), the indexer, the Drawing desk and the Loot desk.
  - Routes are under `/api/zama/`.
- **Holdings client (`contracts/holdings`, `@elemental/holdings`):** the typed client both sides use for relayed coin, item and note actions.
- The root `npm run dev` starts client and server together.

## Live demo URL

None. ELEMENTAL has no Vercel or Railway project of its own. The GitHub repo shows no deployments, statuses or check runs. `elements.namite.xyz` is the older ELEMENTS game, from a different repo. Do not deploy ELEMENTAL there.

## Tests

All tests below run offline, on Zama's FHE mock, without deploying. Run on 11 Dec 2026 at `6ad6eac`:

| Suite | Files | Result |
|---|---|---|
| Contracts (`cd contracts && npx hardhat test`) | `test/core.ts`, `catalogue.ts`, `holdings.ts`, `drawing.ts`, `loot.ts` | 32 passing |
| Shared (`npm test` in `shared/`) | `shared/tests/*.test.ts` | 200 / 200 |
| Server (`npm test` in `server/`) | `server/tests/*.test.ts`, including `zama.test.ts`, `zama-store`, `zama-drawing`, `zama-loot` | 210 / 210 |
| Client (`npm test` in `client/`) | `client/tests/*.test.mjs` | 304 / 304 |

Live Sepolia end-to-end runs (`chain-e2e.mts`, `drawing-e2e.mts`, `loot-e2e.mts`) live in the gitignored `workbench/scripts/`. They were not run for this audit. The logs record a live pass for each on 9 Dec.

## Built vs only planned

| Feature | State | How it works today |
|---|---|---|
| Encrypted holdings (coin, items, bank, notes) | Built, on Sepolia | Chroma, Items, Notes and Carried |
| Onchain randomness: the Drawing | Built, on Sepolia | `FHE.randEuint16(1024)`: below 154 means Hush (15.04%). `FHE.randEuint8(4)` picks the nation. The result is sealed until opened, and the opening is proven on chain. |
| Onchain randomness: loot chests | Built, on Sepolia | One `FHE.randEuint16(1024)` per table group. Encrypted range checks pick the item, so contents stay sealed until the owner opens the chest. |
| Hidden shop prices (haggling) | **Planned only** | No `Market.sol` on any branch. Prices are plain numbers computed on the server by `shared/src/economy/merchantRules.ts`. |
| Rich-or-poor robber check | **Planned only** | No `Roads.sol`. Its input, `Carried.carriedOf()`, is deployed. Today `server/src/net/outlaws.ts` targets whoever carries the most coin, read as a plain number on the server. |
| Gate cargo check | **Planned only** | No `Gate.sol` and no cargo check of any kind. `shared/src/economy/sentries.ts` only fines or arrests players with red flags or a bounty. |

Other open items:
- Armour won from a chest can't be worn yet.
- Selling sealed chests at stalls waits on the shop contract.
- A real Privy sign-in run by hand has not been done.
- The README does not yet describe the Zama side: contracts, addresses, what stays encrypted, and how to verify.

## Environment variable names (values are never stored in the repo)

**Server, chain** (chain mode is off unless the first three are set):
`ZAMA_RPC_URL`, `ZAMA_SERVER_MNEMONIC`, `ZAMA_TREASURY_KEY`, `ZAMA_NETWORK`, `ZAMA_RELAYER_COUNT`,
`ZAMA_MIN_TIP_WEI`, `ZAMA_MAX_FEE_GWEI`

**Server, other:**
`PORT`, `HOST`, `NODE_ENV`, `ALLOWED_ORIGINS`, `ELEMENTS_DB_PATH`, `ECONOMY_CLOCK_SPEED`, `ELEMENTS_DEV_AUTH`,
`ELEMENTS_CLIENT_KILLS`, `PRIVY_APP_ID`, `PRIVY_APP_SECRET`, `NVIDIA_API_KEY`, `GROQ_API_KEY`,
`GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `CLOUDFLARE_ACCOUNT_ID`, `CLOUDFLARE_API_TOKEN`, `RAID_PORT`,
`RAID_DB`, `RAID_DEV_AUTH`

**Client (build time):** `VITE_PRIVY_APP_ID`, `VITE_SERVER_URL`, `VITE_NO_SERVER`

**Contracts:** `MNEMONIC` (a Hardhat var, set with `npx hardhat vars set MNEMONIC`), `SEPOLIA_RPC_URL`, `TREASURY`,
`GENESIS_SUPPLY`, `MIN_TIP_WEI`, `MAX_FEE_GWEI`, `ZAMA_RELAYER_COUNT`, `RELAYER_KEY_FILE`, `RETIRE`,
`PROXY_PORT`, `PROXY_UPSTREAMS`, `PROXY_ATTEMPTS`, `PROXY_TIMEOUT`
