# Handoff: long-route trial (main line, loop, dead ends)

Date: 2026-12-12. Author: Opus. Reader: Sonnet (plans and builds) with ChatGPT (reviews). Status: skeleton done; dressing not started.
Trigger: the user says in chat to start the dressing of the long route.

## Why

The three joined demo rooms (`joined-demo`, about 35 m) test only how the pictures look, not whether a player wants to keep walking (`DECISIONS.md`, 2026-12-12). The user chose this trial: a long main line, one loop, two dead ends with a reward.
The user answers one sentence after walking it (below). Shared trial rules: `docs/handoff/keep-walking-trials-2026-11-17.md` 〈每個試作共通的形狀〉. Apply them.

## What exists (Opus, fixed)

Sheet `workbench/sheets/long-route.json` joins nine rooms `workbench/rooms/route-*.room.json`. Look presets: light `light-test-sky`, water `env-haze`, material `pale-tile`, method `m1`.

| Room | Role | Fixed by the skeleton |
|---|---|---|
| `route-entry` | start, small and dim | 9x9, port `east`, one 1-cell skylight |
| `route-corridor` | compression: 3 m wide dogleg, about 42 m | corridor shape, ports `west` `east`, skylights at the turn and at the far end |
| `route-hall` | release and junction | 20x16, ports `west` `north1` `north2` `south`, big skylight bank |
| `route-climb` | loop side A, on the main line | corridor with one jog, ports `south` `north`, skylights at the jog and the top |
| `route-return` | loop side B | long slot, ports `north` `south`, three skylights in a rhythm |
| `route-terrace` | second open room, junction | 24x11, ports `south1` `south2` `west` `east`, skylight bank |
| `route-cistern` | dead end 1, reward | narrow way in, chamber with one 1-cell skylight beam |
| `route-grotto` | dead end 2, reward | winding way in, chamber with one skylight |
| `route-outlook` | end of the main line, brightest | 14x13, port `west`, the sun, three openings in the east wall |

Main line: entry, corridor, hall, climb, terrace, outlook (112 m shortest). The return slot closes the loop hall to terrace. Everything seen once: about 240 m.
Shared by all rooms (the join requires it): `unit` 1, `ceiling` 4, `floorStep` 0.3, `waterLevel` 0.4, one sun. Rooms are only moved, never rotated.
Map and numbers: `node workbench/route-check.mjs long-route --map=<file>`.

## Do not change (the route breaks or the trial changes)

1. Room footprints (`grids` size), port objects (`name`, `wall`, `from`, `to`, `height`), the sheet's `connections`. A wrong number makes the join fail or the loop not close.
2. Floor digit `2` (0.6 m, dry) on every port cell and the cell inside it. Ports must match in floor and water on both sides.
3. The key skylights listed in the table. They are the pull from one room to the next. You may add skylights; do not remove or move these.
4. The order of rooms and which rooms are dead ends.
5. The east wall cells `=` of `route-outlook` (window cells; without them the openings stay dark).
6. Room count. At most 16 lamps in the whole route (rooms and sheet together).

## Your work (Sonnet builds, ChatGPT reviews)

Dress each room inside its footprint, one room per step. Follow its role. Use only object types that exist (`workbench/js/room.js` `OBJECTS`).

| Room | Do |
|---|---|
| all | wet floor where the role fits: floor digit `0` (water 0.4 m deep). Every way from wet back to a port needs `stairs` or a `ramp` |
| `route-corridor` | the middle part wet (wading); a few columns or a low railing; stay dark |
| `route-hall` | a pool in the middle with a dry walkway along the walls; columns; stairs into the pool |
| `route-climb`, `route-return` | make them differ: climb dry with steps, return wet with a column rhythm |
| `route-terrace` | dry deck along the walls, water below the skylight bank |
| `route-cistern`, `route-grotto` | the photo spot: the beam falls on water or a single object; at most 2 lamps each |
| `route-outlook` | wide water under the windows, a dry deck at the west |
| each room | one extra camera `<room>-photo` at the best photo spot |

After each room:

1. `node workbench/route-check.mjs long-route`. Exit 0 required: every camera stands free and is reachable, every room passable port to port both ways, every point you can reach has a way back to the start, lightmap `low` fits. Keep every walkway at least 0.75 m clear: the check may report narrower ones closed.
2. If lightmap `full` reports TOO BIG, keep going: write in the report "this route bakes method 2 at quality low". Do not shrink the skeleton.
3. Look at the room in the viewer: `node workbench/serve.mjs`, then `index.html?sheet=long-route&camera=<room>-main`.
4. `node workbench/feel-check.mjs` only if you changed anything outside `workbench/rooms/` and `workbench/sheets/`.

Then give ChatGPT the diff for review (read-only), fix what it confirms, commit one commit per room or per two rooms.

## Done

- Nine rooms dressed, `route-check` exit 0, one screenshot per room camera put beside each other for the user.
- The note to the user is at most five lines: the URL `index.html?sheet=long-route&panel=1`, the device, walk everything at least twice, and the one question:
  "Walking this route, did you want to see what was in the next room, and did you take a side way on your own?"
- The answer goes in `DECISIONS.md` as one row. At most two rounds (shared trial rules).

## Ask back (do not decide)

- A room needs a different footprint or a port moved: stop and report to Opus or the user. It changes the skeleton.
- The route needs more than 16 lamps.
- Something in the paused list of `STATE.md` would be needed (layout generator, game body, under-water look, full movement feel).
