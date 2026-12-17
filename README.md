# ELEMENTS

ELEMENTS is a third-person MMORPG that runs in the browser. You fight with a sword and with your element, take loot from whoever you beat, and trade with shopkeepers who set their own prices. Its economy is being built on the [Zama Protocol](https://www.zama.org/), so the game's chance and its players' holdings are computed on chain while staying encrypted.

## What plays today

You start with an age check and a character creator (body preset, skin tone, hair style and colour), then the Drawing rolls what you become: one of the Hush, at 15%, who never bend, or a Shaper of one of four elements. You play straight away as a guest, and you sign in with Google or email through Privy when you reach the town gate. Everything you did as a guest carries over.

The playable land is the IGNIS nation, about 16 by 18 kilometres in one piece: volcanoes with lava in their gullies, a crater lake, a coast, woods, terraced fields and roads laid onto the terrain. Its capital, Sindr, is a canal town with a market square and 180 townsfolk who walk their own routes and speak in recorded voices.

Fighting is real-time. A sword has a three-hit light combo, two heavy attacks, an uppercut, a ground pound and a dash strike, and you can block, parry, dodge and lock on. A Shaper of IGNIS throws fire, and a drawn blade carries it. Seven tiers decide which moves you're allowed to use, and you climb them by winning fights, paying your master and winning the master's trial.

You fight robbers, who come out bolder at night, army deserters on the roads, ember hounds and slag bulls in the wild, and street brawlers in Sindr who call you out and bring their gang. When a fight ends, the loser's loot drops in a chest where they fell, and you walk over to claim it. If you die, what you carried stays on the ground.

Fifteen shopkeepers trade in Sindr's market. Each one has a purse, a stock and a memory of you, and every price comes with the keeper's reason for it. A keeper whose purse drops below 1,000 CHROMA stops buying and shuts after three game days, and a player can then buy the shop, set its prices and take its takings. Counting houses hold your coin and give you a note any other counting house will honour. The town watch fines red flags on sight, and three red flags at once become a bounty that anyone who beats you can collect.

## How the server works

The game server is authoritative. It runs combat and the world in Colyseus rooms, and it keeps a ledger of every coin and item move in SQLite (`server/src/economy/ledgerService.ts`, `satchelService.ts`), so a fight or a sale never waits on anything outside the server.

Prices follow one rule file, `shared/src/economy/merchantRules.ts`: a price rises as stock runs low, a shard colour that floods the market gets cheaper, and a keeper charges more to a player who cheated it. Each keeper plans its day (what to restock, what to say) through a model router in `server/src/economy/agents/` that asks a pool of free model providers, and the second-by-second trading decisions come from fixed rules in `ruleDecider.ts`. A model can propose a restock or a line of dialogue, but the rule file decides what the purse can afford and what a price is. When no provider answers, keepers fall back to written plans and lines.

## Layout

- `client/`: the browser game, built with Vite, TypeScript and Three.js.
- `server/`: the game server (Colyseus and an HTTP API), the economy ledger and the shopkeepers' minds.
- `shared/`: rules both sides use, including pricing, loot, the ledger checks, combat, the world data and `balance.json`.
- `docs/`: game design, the game loop and asset records.
- `art/`: models, textures, effects and audio for the game.

## Configuration

The server reads these environment variables. All of them are optional for local play.

| Variable | What it does |
|---|---|
| `PORT`, `HOST` | Where the server listens. |
| `ALLOWED_ORIGINS` | Browser origins allowed to call the API. |
| `ELEMENTS_DB_PATH` | Path to the SQLite database. |
| `ELEMENTS_NAV_CACHE` | Folder for the robbers' walk map tiles (default server/nav-cache). Put it on the persistent volume so tiles built on demand survive deploys. |
| `ECONOMY_CLOCK_SPEED` | How fast the economy's day runs against real time. |
| `ELEMENTS_DEV_AUTH` | `1` enables a local sign-in for development. Ignored in production. |
| `ELEMENTS_CLIENT_KILLS` | Lets the browser report kills, for local testing. |
| `PRIVY_APP_ID`, `PRIVY_APP_SECRET` | Privy sign-in. The client reads `VITE_PRIVY_APP_ID`. |
| `NVIDIA_API_KEY`, `GROQ_API_KEY`, `GEMINI_API_KEY`, `OPENROUTER_API_KEY`, `CLOUDFLARE_ACCOUNT_ID` | The model providers for shopkeeper plans and talk. |
| `RAID_PORT`, `RAID_DB`, `RAID_DEV_AUTH` | The local raid test server (`server/src/raids/dev-server.ts`). |

## Libraries

Versions are pinned in each workspace's `package.json` and in `package-lock.json`.

- [Three.js](https://threejs.org/) for rendering and [Rapier](https://rapier.rs/) for physics and character movement.
- [Colyseus](https://docs.colyseus.io/) for multiplayer rooms and state.
- [Privy](https://www.privy.io/) for Google and email sign-in, with [React](https://react.dev/) for the sign-in panel only.
- [Vite](https://vite.dev/), [TypeScript](https://www.typescriptlang.org/), [tsx](https://tsx.is/) and [concurrently](https://github.com/open-cli-tools/concurrently) for build and development.
- [Cinzel](https://github.com/NDISCOVER/Cinzel) and [Inter](https://github.com/rsms/inter) for type, self-hosted under the SIL Open Font License 1.1.

Textures, models and animations come from Poly Haven (CC0), Quaternius (CC0), Mixamo and models made for the game. Each file's source is listed in [docs/ASSETS.md](docs/ASSETS.md). Much of the code was written with AI coding agents (Claude Code, Codex and Gemini) under a human lead, and some concept art and character sheets were generated with image models before being rebuilt as game assets.

## Legal

Terms, privacy and cookie policy are in `client/public/legal/` and linked from the game.

## License

The code is licensed under either [MIT](LICENSE-MIT) or [Apache License 2.0](LICENSE-APACHE), at your option. Art, models, textures and sounds from outside sources keep their own licenses, listed in [docs/ASSETS.md](docs/ASSETS.md).
