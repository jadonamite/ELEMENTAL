# The build list: from the Zama port to the full game

Written 11 December 2026. `docs/GAME-DESIGN.md`, `docs/LORE.md` and `docs/GAME-LOOP.md` hold the whole game; this file is the order the rest of it gets built in, and what each step finds already there. Each chunk lands with its tests and keeps every suite green.

## Where things stand

| Part of the game | In the game now | Missing |
| --- | --- | --- |
| Sindr and the IGNIS nation | Town, streamed national map, roads, settlements, shrines, gorge, barrens, fort | Nothing for this list |
| Combat | Four elements, weapons, bending, parry, combos, tiers 1 to 7 through the master's climb | Nothing for this list |
| Economy in Sindr | Loot on the ground, satchel, stalls with readable prices, counting houses and notes, notice board, red flags and bounties, player-owned shops, night closure, caravans, world director, rival clan trading | Gear wear and repair (needs gear as an item) |
| On chain (Zama) | Coin, items, notes, the Drawing, loot chests, sealed haggling, road bands, the gate | Rumours and maps in play (contracts exist, no game hooks) |
| Missions | Mission 1 (arrival, the meal and the search) and 1a (the invitation, the spar) | Everything after the invitation |
| Chromara | Named on the atlas as "not playable", a merchant row in the database, a zone law in `social/fights.ts` | The city itself |
| Hush and crafting | The Hush exist at the Drawing | The forge, crafting, craft tiers, Shapers merging, repair |
| Vakna | Named in the lore | Awakening |
| World boss | Nothing | All of it |
| Building and establishing | Shop ownership with upkeep | Plots, structures, mines, decay, guilds |
| NPC agents | Merchants with minds, masters (fees only, no students), sentries, rival clan (trades only) | Masters with students, rival guild at the boss, sentries enforcing the Edict in Chromara |
| Other nations | AQUES, TERRA and AURA exist in combat and the Drawing | Their home towns |
| The Allborn | Rumour lines in dialogue | The sealed statue and the legend trail |

## The order

1. **Chromara, the city.** A zone of its own: the Edict plaza, the Lord's treasury, the main market (the Chromara merchant), the Lord's Sentries, the counting house, the sealed statue of the Allborn, the road gate toward the boss grounds. Its law: speaking a banished name in chat costs an Edict fine to the treasury. Travel: the coach at Sindr's East Gate takes a player to Chromara and back.
2. **Mission 2: the road to Chromara.** The invitation names the Arena in Chromara. Kellan sends the player on; the coach road, an ambush that hunts the invitation, arrival under the Edict, the Arena's registrar, and the first trace of Tarin. Journal steps, server flags and encounters, like mission 1.
3. **The forge.** Gear becomes an item in the satchel. The Hush craft relics and gear from shards and materials at the forge, with a timing mini-game that decides quality; craft tiers unlock better pieces. Shapers merge crafted pieces. Gear wears and the Hush repair it for a fee.
4. **The world boss.** One shared health bar near Chromara for the whole world; it shifts element every few days; every hit counts toward a share of the treasury's reward, with a bonus for the final blow; it returns stronger. The rival guild of AI agents fights it and races players for the final blow.
5. **Building and establishing.** Plots in limited supply per nation (home cheapest, outsiders pay more), structures on a grid (forge, dojo, stall, shard mine, walls), upkeep and decay, mines producing shards, and guilds lite (a shared plot and a pooled purse).
6. **Masters, the Vakna and the Allborn.** Masters keep students and move their fees by them; a Hush can attempt awakening by burning CHROMA (0.5%, shrinking with the population); the Allborn's statue and legend trail in Chromara.
7. **Rumours and maps in play.** Rumours on the notice board (sealed before they happen, applied by the world director when they open); treasure maps from chests, read and dug.
8. **The other nations' home towns.** AQUES, TERRA and AURA, each a small town with its own master, market and arrival, so a player drawn there starts at home.

## Calls made for this list

- Chromara is a zone of its own reached by coach, not part of the IGNIS national map: it is neutral ground between all four nations, and a coach keeps the IGNIS map unchanged.
- The forge comes before the boss because the Hush are 15% of players and have no loop of their own yet.
- Rumours and maps wait until Chromara and the boss exist, because their events need places to happen.
