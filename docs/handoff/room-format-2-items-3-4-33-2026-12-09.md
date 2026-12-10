# Room format 2: material per surface, water bodies, ports (items 3, 4, 33)

Reader: the builder (Opus), and a reviewer. Trigger: the user starts step 4 of `docs/components-plan.md` section 2a.
Design: Opus, 2026-12-09. Needs item 5 built (face classes: `docs/handoff/item-05-face-classes-2026-12-09.md`).
Pictures behind it: `pool12` (tile size differs per surface), `pool20` (base band, pool rim, next room at another water level), `pool15` (doorways in a row).

## Rules for the whole change

- Add the scalar `format` to `SCALARS` in `workbench/js/room.js`: `1` or `2`, default `1`. A format 1 file parses exactly as today.
- The new keys below are errors in a format 1 file. The message names the key and says "needs format 2". An old loader then fails loudly instead of drawing a wrong room.
- Types and keys only grow (`STATE.md`, room file contract). Keep `waterLevel`: in format 2 it is the level of the default water body.
- Add one line to `DECISIONS.md` for the format change, as `ROADMAP.md` asks.

## Item 3: material per surface

Split "what" from "where". The room says where each finish goes. The look preset (`workbench/looks/material/*.json`) says what each finish looks like. A room can then change its look without editing the room.

**Finish names.** A finish is a name, for example `wall`, `floor`, `trim`. The default finish of a face comes from its class:

| Face classes | Default finish |
|---|---|
| `floor`, `ramp` | `floor` |
| `wall`, `riser`, `lintel`, `reveal` | `wall` |
| `ceiling`, `soffit` | `ceiling` |
| any class, below the level of its water body | `pool` |

**Room objects (format 2).**

| type | fields | effect |
|---|---|---|
| `finish` | `x` range, `z` range, `classes` (list of class names), `name` | faces of these classes in these cells take this finish |
| `band` | `classes`, `from`, `to` (m above the local floor), `name` | the part of these faces between the two heights takes this finish (`pool20`: dark band at the wall base) |
| `rim` | `width` (m), `name` | floor faces within `width` of an edge that drops to a lower floor or into water take this finish (`pool20`: pool border) |

Later objects win over earlier ones; `band` and `rim` win over `finish`; `pool` wins over the class default only.

**Look preset.** The material preset gains `finishes`: name -> `{ colour, tileSize, groutWidth, groutColour }`. The old keys `wall`, `floor`, `ceiling`, `tileSize`, `groutWidth`, `groutColour` stay and fill the finishes `wall`, `floor`, `ceiling` when `finishes` lacks them. `pool` falls back to `floor`; an unknown finish name falls back to `wall` with one console warning.

**Geometry.** `quad` in `workbench/js/geometry.js` splits a face at each band height, so one sub-quad has one finish. UVs are in tile units (position / tileSize of that finish), so the shader needs no per-finish tile size uniform. Per vertex: colour (as today), grout width in tile units and grout colour (new attributes). `workbench/js/kit/tile.js` reads the grout values from the attributes, not from uniforms.

**Checks.** Format 1 rooms give the same picture as before (screenshot `?sheet=m1-pool15-doorways` before and after). A test room with a band and a rim shows both (new sheet). `feel-check` tests: every vertex has a finish; band heights split the quads; unknown finish falls back.

## Item 4: more than one water body

**Room keys (format 2).**

- Grid `water`: one character per cell. `.` = no water body; any letter = the body with that id. Without the grid, every floor cell belongs to body `a`.
- Object `water`: `id` (one letter), `level` (m). Body `a` defaults to `waterLevel`. A letter in the grid without an object is an error.
- A cell has water when its body's level is above its lowest floor point (as `buildWaterPlan` does today, per body).

**Rule across the room.** Two floor cells next to each other with water in different bodies at different levels: error, unless the floor between them is at or above the higher level. Otherwise the picture shows a cliff of water. A wall or doorway between them is fine.

**Consumers.**

- `workbench/js/move/world.js`: replace `waterLevel` with `waterLevelAt(x, z)` (level or `-Infinity`). Keep `waterLevel` as the level of body `a` until no caller reads it.
- `workbench/js/move/mover.js`: read `waterLevelAt` at the player's position.
- `buildWaterPlan`: one mesh per body, each at its level.
- `workbench/js/kit/water.js`: one planar reflection per distinct level. Render reflections for at most 2 levels per frame: the level under the camera, then the level with the most water cells in the view. Other bodies use the low-cost form: tint and ripples, no reflection (the user's example of a low-cost form).

**Window openings below the water level** (format 2 only; format 1 rooms parse as before; left open by item 9; `ppool12` has windows down to the water). Read `L` as the level of a body; a mouth is a floor cell in front of an aperture (`room.js` `windowRows`, `exitFloor` / `exterior`).

- Every mouth cell along one side of an aperture must belong to the same body (or all to none). Otherwise: parse error naming the window.
- `L` at or below `sill`: no water in the aperture.
- `L` at or above `head`: the aperture is fully under water; no water quad inside it (it would run through solid wall).
- `niche`, `sill` < `L` < `head`: a water quad across the niche depth at `L`, part of the body, no seam with the floor cell.
- `through` to another floor cell inside the room (`exitFloor`): take the level on each side (none = no water). Both at or below `sill`: allowed, no quad. Either above `sill`: both mouths must be in the same body, otherwise parse error naming the window; then the `head` rule above decides, and the quad belongs to that one body. The check is the same whichever side the window is declared from.
- `through` to the outside (`exterior`), `sill` < `L`: parse error naming the window (the water would end in a cliff at the outer face).

Checks: a niche with its sill 0.2 m below the level gets water flush with the room's water; a sill equal to the level parses with no aperture water; a niche with `head` below the level has no aperture quad; an inside through window between two cells of one body joins them; the same window between bodies at 0.3 m and 1.1 m fails, and so does one with water above the sill on one side only; declaring that window from the other side gives the same result; an outside through window with its sill below the level fails; mouths of one aperture in two bodies fail; a format 1 room with a low sill parses as today.

**Checks.** A test room with two bodies at 0.3 m and 1.1 m, a doorway between them, sill above 1.1 m. The player is wet in each body at its own depth (`feel-check`). A room that breaks the cross-room rule fails to parse with the two cell positions in the message. Screenshot with both bodies in view. Frame time in the built-in browser before and after.

## Item 33: ports and footprint

**Port object (format 2).** `port`: `name`, `wall` (N E S W), `from`, `to` (cells along that wall, `to` excluded), `height` (m above the local floor). It cuts through the outer wall like a `doorway`: the cells become floor, and `room.doorHeights` holds the height.

**Facts computed at parse time, not stored in the file.** The parsed port holds: centre position and width in metres, direction (outward normal), floor level (floor height of the inside cell), water level (`waterLevelAt` of the inside cell, or none). The user's rule (2026-11-17): a port records facts only, and the view through it is computed from the facts. Computing the floor and water levels keeps them from disagreeing with the grids.

**Footprint.** The parsed room gets `footprint`: the outer rectangle in metres and the list of outer wall cells. Item 35 uses it to check that joined rooms do not overlap.

**Matching rule for item 35.** Two ports join when width, height and floor level are equal within 1 cm, the directions face each other, and the water levels are equal or both absent. Write the rule as a pure function `portsMatch(a, b) -> { ok, reasons }` in `workbench/js/room.js`, with tests. Joining rooms is item 35, not this item.

**Checks.** A port on a wall cell that is not outer wall fails to parse. A port reports the right floor and water level in a room with a floor step and two water bodies (`feel-check`). `portsMatch` tests: match, each kind of mismatch.

## Out of scope

Gloss (item 36), light (item 2), joining rooms (item 35), new shape components.
