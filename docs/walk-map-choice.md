# Walk map choice: Recast

How robbers will find their way round buildings once the server runs fights (stage 3). Two ways were measured on
the server's own Sindr world (the same walls, ground and trunks the browser stands on):

- **Today's walk map** (`client/src/life/walk-map.ts`): the ground cut into 1.5 m squares, spread out from the street,
  two squares joined when a ball 1 m above the floor can pass between them.
- **Recast** (npm `recast-navigation` 0.44.0): a "navigation mesh", the walkable floor turned into a set of flat
  shapes, built from the world's triangles, and shrunk away from walls by the body's width.

Measured with `server/scripts/walk-map-vs-recast.ts` (how to run it is in its header), Dec 16.

## The test

- 200 routes in town (the walk map's own area, `SINDR_WALK`), 200 on open land west of the walls (260 m square).
  Start and end are spots where people stand (walk map squares), at least 25 m apart; both ways get the same ones.
- **Found**: the route ends within 1.2 m of the end point.
- **Clear of walls**: the route is walked in 0.5 m steps by the body robbers will move with, the character
  controller in open zones (`balance.world.walk`): it climbs a step of 0.25 m or a 40 degree slope, stays on its feet
  over a drop of up to 1.2 m, and three balls of radius 0.35 m stacked from just above a step to head height
  (1.8 m) touch nothing solid.

## Results

| way | area | build | routes found | clear of walls | time per route |
|---|---|---|---|---|---|
| walk map | town | 0.7 s | 198 / 200 | 55 / 200 | 9.9 ms |
| Recast, 0.1 m cells | town | 83 s | 188 / 200 | 143 / 200 | 0.18 ms |
| **Recast, 0.15 m cells** | town | 39 s | 188 / 200 | **186 / 200** | 0.15 ms |
| Recast, 0.25 m cells | town | 15 s | 72 / 200 | 72 / 200 | 0.06 ms |
| walk map | open land | 0.8 s | 200 / 200 | 200 / 200 | 13 ms |
| Recast, 0.1 m cells | open land | 129 s | 200 / 200 | 200 / 200 | 0.03 ms |
| **Recast, 0.15 m cells** | open land | 57 s | 200 / 200 | 200 / 200 | 0.03 ms |
| Recast, 0.25 m cells | open land | 21 s | 200 / 200 | 200 / 200 | 0.03 ms |

Recast settings for all three: body radius 0.35 m, height 1.8 m, step 0.25 m, slope 40 degrees (the controller's own),
floor height measured in 5 cm layers, the world cut into 32 m tiles.

## Why Recast failed before, and what changed

The earlier measuring code was not in the repo, so these are the causes found while setting this try up; the first
one is measured, the others are settings that would cut routes short.

- **Stairs vanished at coarse cells** (measured). Recast throws away any floor where the height changes more than one
  step across two neighbouring cells. Sindr's stairs climb at about 27 degrees, so at 0.25 m cells two cells rise
  0.26 m, just over the 0.25 m step, and every stair was dropped: the terraces were cut off from the low town (the
  0.25 m row above). At 0.15 m cells the stair from the market bridge up to the first terrace is on the mesh end to end.
- **Route length.** Recast's route search stops after 256 floor shapes unless told otherwise; long town routes need
  more (now 4,096), or they stop part way.
- **Body sizes in the right unit.** Recast takes the body's width, height and step in cells, not metres; given metres,
  a 0.35 m width becomes nothing and routes hug the walls.
- **Tiles.** The world is built as 32 m tiles, each its own small mesh, instead of one mesh for the whole area.

## Why the walk map keeps fewer routes clear

Its routes are found, but the body could not walk most of them in town:

- 97 touch something low: crates, stall counters, parapets 0.4 to 1.1 m high. The walk map tests only a ball at
  1 m, so it passes over anything lower than 0.65 m and steps onto things up to 1.26 m high.
- 26 climb a step higher than the body can (its step allowance is 1.26 m per square; the controller's is 0.25 m).
- 19 drop off a ledge higher than 1.2 m, where a straightened route cuts the corner of a terrace.

On open land, with nothing to bump into, both ways keep every route clear.

## The 12 town routes Recast does not reach

Their end points are walk map squares on top of things the body cannot step onto: the ones checked were a 0.4 m
platform, a 0.5 m step up to a terrace edge, and areas behind them. A robber with the controller's body could not
reach them either.

## Choice

**Recast, 0.15 m cells.** In town it keeps 186 of 200 routes walkable against 55 for the walk map, and a route takes
0.15 ms instead of about 10 ms, which matters when the server reroutes many robbers each tick.

What it costs, for stage 3 to plan for:

- **Building is slow**: about 0.5 s per 32 m tile (39 s for the town, 57 s for the open land square), far too slow
  for the game tick. The world's shape is fixed code, so tiles can be built ahead of time, when the game is deployed,
  and loaded; only tiles that change at run time (TERRA bending walls, plot buildings) need rebuilding, off the tick
  (in a worker thread), or Recast's moving-obstacle tiles can be used for them.
- **Water is not in the mesh.** The walk map refuses floor more than 0.3 m under water; Recast does not know about
  water, so stage 3 marks water areas (Recast can label areas and leave them out of routes).
- **The body's step must match.** 0.25 m is the open-zone controller's step; if robbers get another body, rebuild
  with its numbers.
- **Not wired into the game.** `recast-navigation` is not in any package.json yet; stage 3 adds it (0.44.0) to the
  package that runs the simulation.

Leave Recast's floor at least 0.45 m from walls (0.15 m cells round the 0.35 m body up to three cells): at 0.1 m cells
the margin is only 0.4 m and more routes graze walls (143 of 200 clear).
