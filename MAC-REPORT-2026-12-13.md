# Mac report, 13 Dec 2026 (00:00 to 01:00 UTC)

Branch `claude/mac-integration`. Nothing was pushed to `main`. `elements-server`, the ELEMENTS Vercel project and elements.namite.xyz were not touched.

## Live

| What | Where |
|---|---|
| Game (Vercel project `elemental`) | https://elemental-swart.vercel.app |
| Game server (Railway service `elemental-server`, project `elements`) | https://elemental-server-production.up.railway.app (`/healthz` answers `{"ok":true,"chain":true}`) |

Checked in a real browser: the landing page loads, Play Now starts the intro film, and the hosted server answered `/api/zama/public` and rolled a guest Drawing on Sepolia (`/api/zama/drawing/rise` 200). CORS lets the Vercel origin through.

## Contracts on Sepolia

Deployed tonight (`deploy:features`): Market, Roads, Gate, Rumours, Maps. Re-used: the six already live, checked byte for byte against today's build (immutables masked), all the same.

| Contract | Address |
|---|---|
| Chroma | `0xD1A84ED292BD74b0C275E061d3bc61a4083a1624` |
| Items | `0xD76E7df85158e2B8358A1d648548F2489BdB257C` |
| Notes | `0x25E7424B69b3666810a3ae632ef3744F0fDD2904` |
| Carried | `0x47A2BCD18a81d10dB7220f98F15f57D3D0B99bb6` |
| Drawing | `0x95Fc929c373ea4ba96Deb6E2EDb2fab1456A511B` |
| Loot | `0xC7245fD0E08df6840D70cB98c1D12A623331fb8A` |
| Market (new) | `0x3f2a90945DB4D25A0Fa835801508f2f8DCFdE10d` |
| Roads (new) | `0xD6D2c0f55177707c5979cf983E0217eD98e5b015` |
| Gate (new) | `0x0847a4f6B2870d7EeDF4A6b70f8AF2a0b53b90f9` |
| Rumours (new) | `0x4890b57143a881bE8cfFa06b7DFb16171aA5D4de` |
| Maps (new) | `0x45E1248b3CF2783fc8A2f3CB90f77Fa93585DAF6` |
| Treasury / deployer | `0xF64915f951Ef8a8307783B7feF702F856aDc01eB` |

Wallets after everything: deployer 0.00798 ETH; relayers 0.00699 each (topped up from about 0.004 to 0.007 from the deployer). The deploy itself cost about 0.0001 ETH at 0.001 gwei.

## Done

1. Backup: the untracked `ZAMA_AUDIT.md` committed to `backup/mac-2026-12-13` and pushed.
2. `claude/mac-integration` = `project-thread-7tvok6` + `project-thread-cnlfj3` (a fast-forward, no conflicts), later merged again with the latest `cnlfj3` (world work), `project-thread-ktltw6` (hosting fixes) and `submission-docs`. No conflicts.
3. Tests on the final merge, all green: shared 291, server 332, client 393, contracts 51.
4. Sepolia deploy, relayer top-ups, `deployments/sepolia.json` updated, item catalogue re-checked (all defined).
5. One full round on Sepolia through the game server (chain on), as a fresh wallet player: wallet bound, Drawing rolled, revealed and opened, registered at Sindr's desk, arrival pouch 1,000, a fight won (20 coin paid on chain), a sealed offer to a keeper on Market.sol (answer: deal), 100 banked. The player's own decryption read purse 720 and bank 100, which matches. Every transaction is listed in `SUBMISSION.md`. The script is `workbench/sepolia-round.ts` (not committed).
6. `SUBMISSION.md`: the five new addresses and the round's transactions filled in.
7. Hosting: Railway service `elemental-server` built from this branch with the Dockerfile, a volume at `/data`, and these variables. `ZAMA_SERVER_MNEMONIC` and `ZAMA_TREASURY_KEY` are set as Railway variables only. `PRIVY_*` and the model keys are references to `elements-server`'s values, so they were never copied. Also `ZAMA_RPC_URL` (publicnode) and `ALLOWED_ORIGINS`. Vercel project `elemental`: `VITE_SERVER_URL`, `VITE_PRIVY_APP_ID`, production deploy from this checkout.
8. Fixes committed: `client/scripts/shots.mjs` checked for the loader before the page had made it, so every shot was the loading screen; it now waits for the loader to appear and then leave, and draws on the GPU (software drawing timed out at 30 s a frame). `.vercelignore` dropped all of `contracts/`, so a Vercel build could not find `contracts/holdings`; now only holdings ships.
9. Screenshots: 134 town views (day and dusk) and 15 extra views (march roads, moat bridge, Delta Road, Cliff Road, five wild isles, the world map from three places).

## Screenshots

On this Mac, not in git: `~/Projects/jadonamite/ELEMENTAL/screens/` (towns) and `screens/extra/` (roads, isles, world map). Re-make with `npm run shots` and `node workbench/shots-extra.mjs` while the client dev server runs.

Broken, bare or unfinished next to Sindr:

- **The open world** (roads, bridges, isles) is the furthest behind: flat untextured hills, march roads that are dark walled channels, a white void past the moat bridge walls instead of water, isles of sand with a few trees. The walker lands mid-fall in most shots because the script sets them down at height 0. The open world's 40 townsfolk all start at one point, the walker's own spot (`wildsWalkAround` in `client/src/world/wilds.ts` gives the crowd a single seed), so a bridge or a bare isle opens with a packed crowd around the player.
- **Varda, Halda, Naust** are dense and full of people but built from Sindr's kit: the same houses, red trim and lanterns. Varda has no water and Naust has no height. Halda's arrival and master's post have blue awning planes tilted up into the sky. Varda's south quarter is a flat grey slab in front of a row of houses.
- **Sindr:** the Great Forge view is an empty dirt field, the Allborn master's-hall view sits inside a wooden wall facing a flat water plane, and the east-gate coach stop shows no coach.
- **Chromara** holds up best. The treasury view has a floating slab overhead; the Allborn statue reads as a blue box on a cone.
- **The Hollow:** a blocky boss on a bare floor.
- **World map:** the IGNIS island has a square local-map tile pasted over it. The place badge says "SINDR / IGNIS NATION" when opened in Chromara.

## Left for a live demo

- **Signing in on the live site has not been tried.** Privy has to allow https://elemental-swart.vercel.app as an origin (Privy dashboard, same app as ELEMENTS). No CLI could do that. Guests play now; wallet players need that one setting.
- The Vercel project is not connected to GitHub, so a push does not redeploy the client: run `vercel deploy --prod` from a checkout of this branch, or connect the repo and set its production branch. Railway redeploys `elemental-server` on every push to `claude/mac-integration` that touches the server.
- Search and share basics are missing on the live site: `robots.txt` (404), sitemap, Open Graph image, favicon set check.
- `SUBMISSION.md` has the live demo URL; it still needs the pitch video and the X thread.
- No `hosting-steps.md` exists on the `ktltw6` branch or in history; I followed that branch's commit notes, `railway.json`, `Dockerfile` and `.env.example` instead.
- The local game server and RPC proxy that ran tonight's round stop with this Mac; nothing depends on them.

## Update: live at elements.namite.xyz

- main is the deploy branch. A push to main builds the client on Vercel project `elemental` (which now holds elements.namite.xyz) and the server on Railway `elemental-server`.
- The old Vercel project `elements` (from the ELEMENTS repo) keeps elements-olive-six.vercel.app and is otherwise untouched; moving the domain back reverses this.
- Still behind Sindr after the world merge: Varda's grand canal is a dry dark slab, Halda is flat orange blocks, Naust is a bare square under blank towers; the wilds hills are untextured, the moat bridge view looks into a rock face over a void, and townsfolk still bunch round the walker.
