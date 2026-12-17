# One fight simulation (stages 3, 4 and 5)

The robbers' fight now has one home: `shared/src/fight-sim/`. The server will run it (stage 4) and the browser will
only draw what it reports (stage 5). It holds no drawing or browser code, and it builds no world of its own: whoever
runs it hands it a Rapier world (the server's room shape, or the browser's scene) and the Rapier module itself.

It is reached as `@elements/shared/fight-sim`, apart from the main `@elements/shared`, so nothing that only wants the
rules loads it.

## What the browser robber does today, all of which the shared one keeps

Read from `client/src/enemy.ts` and `client/src/fight.ts` (the rich copy) and `server/src/net/enemies.ts` and
`server/src/net/world.ts` (the thin copy). Each line says where it lives now.

Body and movement (`mover.ts`)
- A real body: a capsule on a kinematic body moved by Rapier's character controller, so walls, roofs, trunks and
  other bodies stop it. Same capsule, skin, gravity, step-up, slope limits and snap to ground as the hero.
- Walk and run speeds per kind; turning eases toward the way the feet go (turn rate from balance).
- A lunge carries the body along its facing (swing wind-up, fake swing step-in).
- Slows scale walk and run speed; the strongest slow wins while two overlap.

States (`robber.ts`)
- Spawn: husks climb out of the ground; people stand ready for half a second. Cannot be hit while spawning.
- Challenge: walk up to talking distance (2.8 m) and stand facing the hero without attacking; engage starts the fight.
- Chase: close at a run when holding a turn; otherwise run only to reach the ring.
- Circle: hold its place on the ring, sway slowly across it, back off a little when too close, face the hero.
- Fake swing: settled in its ring place, every 2.2 to 3.5 s it steps in with the wind-up of a real swing, then backs out.
  No warning glow.
- Swing: picks one of the kind's swings at random; tracks the hero for the first 30%, closing to sword range (never into
  the hero's body); the blow lands at the clip's hit moment if the hero is in range and in front; then a cooldown.
- Cast (benders): from 3.5 to 7.5 m, faces the hero until the release, throws a bolt that flies as a real projectile
  (moving off its line dodges it, a wall stops it), then cast cooldown and swing cooldown.
- Benders hold further out (keep distance 6.5 m) instead of the ring.
- Stagger and standing: flinch or get-up clips run their length, then back to chase.
- Flee: run straight away from the quarry.
- Dead: the body stops blocking at once, still slides on its last knock, sinks after the corpse time.

Taking a blow (`reactions.ts`, `robber.ts`)
- Damage comes from the shared combat rules; the robber turns to face the attacker.
- Weight of the blow picks the knock: light flinch, a heavy mid-chain rocks without carrying out of reach, a chain's
  last blow (light 5, heavy 4) reels back hard, uppercut throws straight up, ground pound blasts back and up, dash
  strike sends flying; lit (fire-lit) blows push harder; a fatal heavy throws the body.
- Which reaction: side (left, right, front) and height (head, body, legs) of where the blow met the body; light 3 and
  4 rock the head harder; chain heavies stagger on the spot; a chain's last blow knocks down and the foe gets up after.
- Launched bodies fly with extra gravity, land, then play the standing get-up.
- Hero move effects: slow, stun, shove, launch, parry. A parry or stun cancels a swing or cast before it lands.
- Burning: a burn ticks damage and a light flinch every quarter second.
- Hit flash and the swing's warning glow are drawing; the simulation reports the moments, the browser draws them.

Group fighting (`fight.ts`, kept `shared/src/combat/attack-director.ts`)
- One attack director per player being fought: one turn at a time with a gap, a second turn only from a clearly
  different side once four or more are fighting, a turn passes on if not used in 2.5 s.
- An even ring of places round the player, in the order the foes already stand.
- Only foes within their reach of the player may be handed a turn.
- A chasing foe that cannot reach the player in a straight line (a wall between, or stuck under 0.3 m/s for 0.6 s) is
  given the next corner of a way round from the walk map, refreshed every 0.6 s, followed to its last corner.

From the server copy, kept because the game is online with many players
- Picks the nearest living player within notice range (12 m) when it has no target; a blow makes the attacker its
  target.
- A leash: more than 30 m from home it gives up and walks home; at home it rests.
- Residents of a zone stand up again at home after their respawn time; encounter robbers stay down.
- Blows that land on a player are reported with where they came from (to judge a raised guard).

Hit judging (`judge.ts`)
- A player's claim to have struck a robber is judged only from what the server holds: the attacker's kit and recorded
  poses, the robber's recorded poses, rewound to the moment the attacker saw (at most 0.45 s back), reach to the body
  with 0.35 m of slack, in front within the strike arc unless the move reaches all round, one landing per swing per
  target, cooldowns and the damage cap from the shared rules, marks and bursts from the server's own record.
- New: a wall check. A blow is refused when something solid stood between the two chests at that moment.

## Where the pieces plug in

- Timings: `Timings` in `timings.ts`: clip lengths by clip name, and for each kind of robber its swings (length,
  turn-until, glow-until, lands-at, recovered-at), cast, cooldowns and fake-swing length. The fight takes stage 2's
  table (`ROBBER_CLIPS`, `ROBBER_TIMINGS` in shared/src/combat/robber-clips.ts) by default as `DEFAULT_TIMINGS`.
  Husks, which that table leaves out, are timed by the same rule from their own clip lengths (`HUSK_CLIPS`).
- Walk map: `Routes` in `routes.ts` (`route(from, to)` returns corners; none means walk straight). The walk map
  choice is Recast at 0.15 m cells (claude/combos-walkmap, docs/walk-map-choice.md). It plugs in as
  `routes: recastRoutes(new NavMeshQuery(navMesh))`, which asks with the measured settings (4,096 floor shapes per
  route, not Recast's 256). `recastCells()` gives the robbers' body in Recast's cells (width 3, height 36, step 5 at
  0.15 m by 0.05 m), since Recast takes cells, not metres. Shared needs no Recast package. On the server,
  `NavTiles` (server/src/net/nav-tiles.ts) holds the mesh in 32 m tiles near where robbers fight and hands
  `nav.routes` in. Tiles come from the tile store on disk (`ELEMENTS_NAV_CACHE`, on the live server the /data volume,
  so tiles built on demand survive deploys), then from the built-in store (server/nav-cache, filled for Sindr's town
  on deploy by server/scripts/prebuild-nav.ts), or else from the tile builder thread (nav-tiles-worker.ts), which saves
  them in the store. The store's folder is named from the world's shape and the builder's code, so a change to either
  never loads old tiles. The builder leaves out floors more than 0.3 m under water (a canal's bed, a river's), as the
  townsfolk's walk map does, so robbers go round by bridges rather than wade. When solid things change, `invalidate(square, solids)` has the builder build those tiles again. The game loop only adds
  finished tiles. Until a robber's tiles are in it walks straight. Today's walk map also fits, through
  `walkMapRoutes` in `client/src/sim-plugs.ts`.
- World: `FightSim` takes `{ rapier, world }`. It moves bodies, then by default steps the world once per fixed step;
  pass `stepWorld: false` when the room steps it.

## On the server (stage 4)

- Every room runs one `RoomFight` (server/src/net/room-fight.ts): a Rapier world and a `FightSim` with the timing
  table. People (brawlers, the armed, benders, robbers, deserters) live there as `Person`s
  (server/src/net/people.ts), which wear the face the rest of the server knew (`x`, `z`, `hp`, `target`, `wound`,
  `challenge`, `engage`, `flee`, `storyOwner`). `world.person(spawn)` brings one in; `world.enemies` holds people and
  beasts alike, and removing one there removes it from the fight. `ServerEnemy` keeps only beasts (hounds, the
  serpent, the boss, rival fighters).
- Ground: in Sindr the room builds its solid world (`RoomShape`) into the fight's own Rapier world, so people stand
  on the town's floors and walls stop them; while it builds, people wait where they were put. Everywhere else, and if
  Sindr's build fails, the fight lays height fields of the land (16 m squares, 2 m apart) round where people stand.
- Walk map: Sindr's room loads `NavTiles` and hands `nav.routes` to the fight; until a robber's tiles are in it walks
  straight. Both warm when the server starts.
- Each room step the fight runs with the players as quarries (a story fight's people only see their owner). Blows
  that land reach players through the usual guard, dodge and armour; a parried swing makes its robber reel. What
  everyone should draw (swings, fake swings, casts, blows, staggers, get-ups, deaths, revivals) goes out as one
  `{ type: 'fight', ev }` room event, each event with the room's clock `t` of the fixed step (or blow) it happened in
  (`FightSim.takeTimedEvents`), and each person's feet height rides at the end of its snapshot tuple.
- A player's hit on a person is judged by `FightSim.landBlow` (walls included); hits on beasts keep
  server/src/net/hit-check.ts.
- Bending chains online: the server keeps each player's own `BendMeter` (shared/src/combat/bend-meter.ts), fed by
  the hits, parries and blocks it judges and by the bending moves the browser reports as they start. It decides
  `chained` and the bending strength itself and passes them to the hit check, so a meter chain is no longer refused
  as a cooldown.
- Proof: server/tests/room-fight.test.ts (a robber sent across a house stops at its wall; in the open its blow lands
  within one fixed step of the table's moment; a parry makes it reel).

## In the browser (stage 5)

- `client/src/net/online.ts` hands each `fight` message's events to the person they name (`NetEnemy.fight`).
  `client/src/net/fight-playback.ts` turns them into clips: a swing, fake, cast, blow, stagger, get-up or death plays
  the server's clip at the server's speed, held for the server's length (a knocked-down or thrown body until the
  server stands it up, a dead one until it revives). A swing's ember warning glows until the server's `glowUntil`,
  so it ends when a raised guard stops parrying; a cast glows hotter until it lands; a fake gives no warning.
- An event shows when the browser's guess of the server clock reaches its `t` (normally on arrival), and one heard
  late starts as far into its clip as the server has run it. It is not delayed to the smoothed position's clock, so a
  swing seen on arrival lands, in the picture, as the server's word that it hurt arrives.
- Between events a person only walks, runs or stands, by its smoothed speed; a body found already dead (joined after
  the death) still lies down from its state. Beasts still draw from their state names alone.
- A person stands at the feet height the server sends, not at ground found by a ray in the browser, so a robber on
  a raised yard or a roof is drawn where the fight has it.
- Proof: client/tests/fight-playback.test.mjs; server/tests/room-fight.test.ts checks each swing carries the moment
  it began, and that a room tick of several fixed steps stamps each event with its own step.

## Deliberate differences from the browser robber (each fixes a fault)

- A blow's own push, launch and stun (finishers, bursts, bending) now survive. In the browser the generic flinch on
  the same frame overwrote them, so a launch finisher never launched.
- Landing after a knock is read from the body touching ground. The browser compared the feet to a height of 0.95 m,
  which holds only on the flat arena; anywhere higher a knocked robber never landed.

## Not covered yet

- Water areas are not yet marked on the walk map, and only Sindr has a solid world and walk map on the server.

- Hounds, the river serpent, the world boss and rival fighters (monsters are stage 9).
- The flat arena's round wall and the arena waves (the arena is removed in stage 6).
- Burning ground patches (only the burn on a robber is kept).
- A blocked swing's spark at the wall, a bolt in flight and a knocked body's arc are not drawn yet: the browser shows
  the robber's own clips only, and its position comes from snapshots.
- Stage 5 has not been watched in a browser from the cloud (it cannot reach the game); the clip logic is tested,
  the look needs a run on the Mac.
