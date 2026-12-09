# Sample-room workbench

## Pictures
`node workbench/shots.mjs <sheet> --stage=final --out=<name>` writes `workbench/out/<name>.png`
(render left, benchmark right, frame time in the footer).

## Phone test (frame time and touch walk)
1. On the PC run: `node workbench/serve.mjs --lan`
2. Put the phone on the same Wi-Fi. Open the `phone:` URL that the command prints, for example
   `http://192.168.1.20:8080/index.html?sheet=m1-pool15-e5&stats=1`
3. Change `sheet=` to any file name in `workbench/sheets/` (without `.json`).
4. Touch: drag on the left half to walk, drag on the right half to look.
5. Read the numbers at the top left: `mean`, `p99` (ms per frame) and fps. They refresh once per second from the last 300 frames.
   Without `&stats=1` nothing shows.

The stats number is the time between two screen frames, so it cannot go below the screen refresh (16.7 ms at 60 Hz).
The `shots.mjs` number is the render cost with a GPU sync and no refresh limit, so it is smaller. Do not compare them directly.
The stop limit is 33 ms on the phone (blueprint section 10).
Without `--lan` the server listens on 127.0.0.1 only.

## Room files
One room is one JSON file: `workbench/rooms/<id>.room.json`. Scalars (`unit`, `ceiling`, `waterLevel`, `floorStep`), `grids` (`plan`, `floor`: one string per row, readable as a map) and `objects` (`sun`, `opening`, `camera`, `ramp`, `platform`, `stairs`, `railing`, `doorway`, `column`, `windowRow`). Picture of doorways in a row: `node workbench/shots.mjs m1-pool15-doorways --stage=final --out=pool15-doorways`.
Column (item 8): `{"type": "column", "center": [6.2, 13.25], "shape": "funnel", "baseSize": 0.9, "topSize": 1.9, "height": 3.6}`. Sizes are full diameters (round, funnel) or side lengths (square); round and square need topSize = baseSize, a funnel needs topSize > baseSize; `height` is above the local floor; each size is at least 0.001 m. It stands on one flat floor, clear of walls, doorways, ramps and other columns. Gallery cameras: `column-round`, `column-square`, `column-funnel` (dry and wet).
Window row (item 9): `{"type": "windowRow", "cell": [2, 40], "side": "N", "mode": "niche", "count": 2, "width": 1.0, "gap": 0.5, "sill": 1.05, "head": 3.15, "depth": 0.8}`. The wall stays `#` and cannot be entered. `cell` is the first wall cell, `side` the face you look at (as for `doorway`); the row runs toward +x for N/S, +z for E/W. `width` and `gap` are whole cells (a row of several needs a gap of at least one cell); `sill` and `head` are heights from 0; "through" runs through the wall (to the far floor or the outside), "niche" needs `depth` and keeps a solid back wall (0.35 m on an outside wall). The wall behind every opening must be equally thick. Gallery cameras: `window-row`, `niche-row` (dry and wet). Minimum sizes: `width` and `depth` at least 0.001 m; `gap` at least one cell when `count` is above 1 (a single window has gap 0). The floor in front of an opening (and on the far side of a "through" opening) must be flat, not a ramp. A "through" opening that leaves the building also declares an `opening` light source on the outer wall, so a room can be lit by its windows alone; niches and inner openings declare none. Not done yet: water inside a cavity that is below the water level (item 4).
Arch (item 10): add `"archRise": 1.0` to a `doorway` for a curved head. `height` is then the crown height, `archRise` the rise from the spring line (`height - archRise`) to the crown: `archRise = width / 2` is a semicircle, less is a shallower arc; 0 (default) is the flat top. `archRise` is 0 or at least 0.001 m, `height - archRise` at least 0.001 m. The wall must be equally thick across the arch, the floor under it flat, both mouths plain floor (no ramp) and a solid wall on both sides. A body passes where its head is lower than the curve (the circle of the body counts, not only its centre); where the clear width at the head is narrower than the body, nobody gets in. Gallery cameras: `arch-round`, `arch-segmental` (dry and wet). Pointed arches are not made.
Platform (item 11): `{"type": "platform", "x": [10, 13], "z": [2, 3], "top": 1.42}`. `x` and `z` are inclusive cell ranges; `top` is the absolute height of the top face in metres (any value, not a multiple of `floorStep`), at least 0.001 m above every floor cell covered and 0.001 m under the ceiling. It is solid floor: mesh, solid query, water and walking all read the lifted height, so a platform and the same block written as floor digits give identical geometry. A platform whose top is above the water is an island (the water stops at its edge); whether the body can step up is the feel preset's step height. Rules: plain floor cells only, not on the outermost plan cells, no overlap, no doorway or `=` cell under or beside it, no ramp under or beside it (meeting at a corner is fine), columns and window rows read the lifted floor. Not yet: rounded or floating platforms, a coping band (item 3), ramps that join a platform.
Stairs (item 13): `{"type": "stairs", "x": [8, 10], "z": [16, 18], "dir": "S", "from": 0.9, "to": 1.35, "steps": 3}`. `x` and `z` (inclusive cells) cover the treads only; `dir` is always the way UP; `from` is the height of the low landing, a row of floor across the width just beyond the low end (not the first tread); `to` is the height of the high landing and of the last tread. Each tread rises (to - from) / steps (at least 0.001 m) and is (cells along dir / steps) whole cells deep, so the cell count must divide by `steps`. The two landings must already be floor of that height (plain floor from the grid, or a `platform`), across the full width; a landing may not be a tread of another flight. Stairs share the rules and the height map of `platform` (only raise floor, not on the outermost cells, no overlap, nothing doorway/`=`/ramp under or beside them). Water simply stops at the treads that stand above it. Whether a body can climb is the feel preset's step height against the rise, and a very shallow step against the body's width. Not yet: spiral or turning flights, floating treads, a flight that meets a ramp or doorway directly.
Railing (item 14): `{"type": "railing", "from": [7.1, 17.5], "to": [7.1, 19.5], "height": 1.0, "thickness": 0.08, "postSpacing": 0.65}`. A straight open rail: a square top bar on square posts. `from` and `to` are the two outer end faces in metres and must differ in exactly one coordinate (the rail runs along x or along z, either order). `thickness` is the square section of bar and posts, centred on the line; `height` is from the floor to the top of the bar; `postSpacing` is the most the post centres may be apart (the posts are spread evenly, one at each end, so the real spacing is a little less). The rail stands on one flat height of floor (plain floor, a `platform` or a single stairs tread, never across two heights, a ramp, a doorway or a wall). It may not overlap another railing or a column. Light passes between the posts (the gaps are free space); a walking body does not: collision is the whole bar-high rectangle, so a body cannot slip between posts, and a body whose feet are above the top is not stopped. Not yet: turning or sloped rails, one rail over several stair treads (use several short ones), automatic rails at drops, a metal material (the existing tile material is used). The thin posts can be missed by the indirect-light ray steps (0.3 m); the point query is exact. Gallery pair `railing-dry/wet`, 28 views.
Doorway rules: `height` is the clear height above the local floor; the top may not be above the ceiling (a parser error names the object and the cell); a ramp may stand next to a doorway but not cover its cells; the walker passes only when its eye height (the feel preset's `eyeHeight`) fits under the top.
The list of object types is the table `OBJECTS` in `workbench/js/room.js`. A broken file fails with the room, the object index and the field in the message.
Format and surface address: `docs/handoff/sample-room-workbench-blueprint-2026-11-11.md` section 5.

## Component gallery
`rooms/component-gallery.room.json` (sheet `component-gallery`) is the evidence room for each shape component: the left zone is dry, the right zone is in water, and every component stands in both, 16 cells apart.
- Walk in it: `?sheet=component-gallery`. Open one view: add `&camera=ramp-wet` (any named camera of the room; an unknown name is an error that lists the known ones).
- Contact sheet: `node workbench/shots.mjs component-gallery --gallery --stage=final --out=component-gallery` writes `workbench/out/component-gallery.png`, one row per camera pair, dry left, wet right. The row names come from the camera names.
- A new component needs three things: one object in each zone, a camera pair `<name>-dry` and `<name>-wet`, and a check in `feel-check.mjs` (section "component gallery").

## Feel test room (M2)
Three sheets use the test room with one feel preset each: `m2-feel-heavy`, `m2-feel-mid`, `m2-feel-light`.
The room has a 0.15 m step, a 0.45 m block, a ramp, a 0.75 m door, a pool edge and pools 0.3, 0.6 and 0.9 m deep.

- Desktop: `node workbench/serve.mjs`, open `http://127.0.0.1:8080/index.html?sheet=m2-feel-mid&stats=1`. Drag with the left mouse button to look, W A S D to walk. Or click the picture once (no drag) to lock the mouse, then move it to look; Esc frees it. The Claude app's built-in browser refuses the lock: use the drag there.
- Phone: `node workbench/serve.mjs --lan`, open the printed `phone:` URL but with `sheet=m2-feel-mid` (or `-heavy`, `-light`). Left half drag = walk, right half drag = look.
- Preset files: `workbench/looks/feel/*.json`. A sheet picks one with a `"feel"` key. Without the key the viewer uses `mid`.
- Check without a browser: `node workbench/feel-check.mjs` (prints PASS or FAIL per rule and preset).
- Design: `docs/handoff/m2-movement-architecture-2026-11-11.md`.

## Parameter panel
Open `http://127.0.0.1:8080/index.html?sheet=m1-pool15-e5&panel=1` (add `&panel=1` to any sheet URL). A button at the top right (or the key P) opens the side panel. On a phone it is a drawer; touch walk and look are off while it is open.

- One section for each preset kind: light, water, material, feel. Entries are grouped. The switch "advanced" shows the rare entries.
- A change applies at once. A changed entry is yellow and has a reset button. "reset all" resets one kind. The select in each section loads another preset of that kind.
- "keep as A", then hold "hold: show A" to see A. Release to see the current values.
- Save a look: press "download JSON" (or "copy JSON") in the section. Put the file in `workbench/looks/<kind>/` with no edit. The file name is the preset id.
- Material changes take about 2 s (the bounce light is computed again). Light and material changes in the panel wait until you stop moving the control.
- Add a parameter: add ONE entry to the table in `workbench/js/params.js` and use the value in the place that reads it. The panel needs no change.
