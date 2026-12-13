# Components plan: items, tiers and order (sample-room track)

Date: 2026-11-11, changed 2026-11-17 (items 33 to 35 added). Status: user direction. Owner: user.

No item starts before the user says so in chat. Method and stop rule: `STATE.md`, the row for components first.

Rules for this file:

- An item number does not change and is not used again. Other files point to an item by its number.
- The order of work is section 2a only. To change the order, edit section 2a and no other place.
- The state of an item (open, done) is in `ROADMAP.md` only.

## 1. Tiers

| Tier | Meaning | Who takes part |
|---|---|---|
| A | Build directly | Builder only |
| B | ChatGPT writes the plan, then the builder builds. A drift does no harm. | Builder and ChatGPT |
| C | Test or discuss before the build | User, Fable, or both |

## 2. Items

Each shape component is one object type: a coordinate plus parameters (reference, not a firm rule).

Who builds (user, 2026-12-09: split by how abstract the work is):

- Opus: the work still has open design choices that other items depend on, or it must be judged against the reference pictures. ChatGPT reads images through the connector as metadata only, so it cannot judge a picture.
- Sonnet + ChatGPT: the inputs and the check are already written (an object type with parameters, a collision test, a named effect). ChatGPT writes the plan; Sonnet builds and runs the checks.
- While agents-with-chatgpt is on, a hook blocks subagents, so Sonnet runs in its own session. The user starts that session.

| # | Item | Tier | Who decides | Who builds |
|---|---|---|---|---|
| | **Foundations** | | | |
| 1 | Phone frame time measurement. Not a gate from 2026-11-17: the user can measure at any time, and no item waits for it. | C | User measures | — (user measures) |
| 2 | Light system: a test of 2 or 3 methods for light against dark and local bright areas. It must cover a near-dark room (`pool12`) and an evenly bright room (`pool20`). | C | Fable tests, user chooses | Opus |
| 3 | Material for each surface (wall, floor, ceiling, pool): colour, tile size and grout per surface, and trim bands (a strip of other tiles along a wall base, a coping or a pool rim; `pool12`, `pool20`) | C | Fable designs | Opus |
| 4 | More than one water body, each with its own level | C | Fable designs, then a test | Opus |
| 5 | Face class tag on each component (for materials and layer views) | A | | Opus sets the classes, then Sonnet + ChatGPT |
| 6 | Component gallery room and its contact sheet | A | | Sonnet + ChatGPT |
| 7 | The advisory items of the reviews: doorway top collision, ramp below a lintel, doorway higher than the ceiling | A | | Sonnet + ChatGPT |
| | **Shape components** | | | |
| 8 | Columns: round, square, funnel | A | | Sonnet + ChatGPT |
| 9 | Window rows and niches | A | | Sonnet + ChatGPT |
| 10 | Arch opening | A | | Sonnet + ChatGPT |
| 11 | Platforms and islands | A | | Sonnet + ChatGPT |
| 12 | Sunken pool | B | | Sonnet + ChatGPT (after 4) |
| 13 | Stairs into water | A | | Sonnet + ChatGPT |
| 14 | Railings | A | | Sonnet + ChatGPT |
| 15 | Pool ladder | A | | Sonnet + ChatGPT |
| 16 | Curved and slanted walls, and rounded wall ends (`pool12`, front left) | B | | Opus |
| 17 | Ceiling and floor openings | A | | Sonnet + ChatGPT |
| 18 | Spiral stair | B | | Sonnet + ChatGPT |
| 19 | Water shaft | B | | Sonnet + ChatGPT (after 4) |
| 20 | Small props | B | | Sonnet + ChatGPT |
| | **Water** | | | |
| 21 | Ripple styles (the current `waves` style is too regular) | B | | Sonnet + ChatGPT |
| 22 | Deep water tint | B | | Sonnet + ChatGPT |
| 23 | Caustics | B | | Opus |
| 24 | Final water look, tuned with the sidebar | C | User | — (user) |
| | **Light, after item 2** | | | |
| 25 | Glowing panels, local lamps, contact shade, and small glowing marks that light nothing (`pool12`: a red dot) | C, then B | Follows the choice of item 2 | Opus designs, then Sonnet + ChatGPT |
| 26 | Fog | B | | Sonnet + ChatGPT |
| 27 | Exposure, colour grade, anti-aliasing | B | | Sonnet + ChatGPT |
| | **Tools and assembly** | | | |
| 28 | Layer views (show which factor makes an effect) | B | | Sonnet + ChatGPT (after 5) |
| 29 | Rebuild the pictures with the components | B | User judges each result | Opus |
| 30 | Early assembly of one simple picture. It tests the component vocabulary and the room format. No look tuning. (User, 2026-11-17) | B | Fable chooses the picture | Opus |
| 31 | Document check script and the pre-commit hook that runs it (`ROADMAP.md`) | A | | Sonnet + ChatGPT |
| 32 | Analyse `pool12` and `pool20` for components and format needs that are not in this list | C | Fable | Opus |
| 33 | Connection ports and room footprint in the room file. A port records facts only: position, size, direction, floor level, water level. The view through a connection is computed from these facts and is not stored as a type. (User, 2026-11-17) | C | Fable designs | Opus |
| 34 | A light test scene: two joined rooms with a view from one room into the other. Item 2 uses this scene. (User, 2026-11-17) | C | Part of item 2 | Sonnet + ChatGPT (after 2 is designed) |
| 35 | Join two or three pre-made rooms and walk through them. It tests if pre-made rooms alone are sufficient. (User, 2026-11-17) | B | User judges | Sonnet + ChatGPT |
| 36 | Gloss on tiled walls and ceilings: they reflect bright openings (`ppool12`: the window row in the ceiling). Today only water reflects. | C | | Opus |
| 38 | Pool ladder grab rails that curve over the pool edge (`pool1`). Today's `ladder` has straight uprights that stop at `handHeight`. Found by item 30. | A | | Sonnet + ChatGPT |
| 39 | Screenshot framing: `shots.mjs` renders 888 × 900, so a 16:9 picture (`pool1`) cannot be framed the same. Add a sheet or camera key for the aspect and the field of view. Found by item 30. | A | | Sonnet + ChatGPT |
| 40 | Colour variation per tile in a finish (`pool12`: a mosaic where each tile has its own shade; `pool20`: a slight variation). A key of a named finish in the material preset, for example `tileVariation` 0 to 1, default 0 (the picture does not change). The shade comes from the integer tile coordinate of the UV, so one tile keeps one shade across triangles, camera moves and reflections. Found by item 32. | A | After 3 | Sonnet + ChatGPT |
| 41 | Bloom: a glow around very bright areas (`ppool12`: the windows and their reflections; `pool20`: the ceiling panels). A post effect with a threshold and a strength, off by default. It uses the post pass of item 27 (`workbench/js/kit/finish.js`), runs on the displayed picture after water and reflections, and adds no pass when off. Found by item 32. | B | After 2 | Sonnet + ChatGPT |
| 42 | Camera look: film grain, colour fringes at the frame edge, vignette (`pool12`). Post effects, each off by default. Found by item 32. Not in the order: only `pool12` shows it, and it does not serve buildings, water or reflection. Decide after item 29. | B | After 29 | Sonnet + ChatGPT |
| 37 | Material for component meshes (`spiralStair`, `railing`, `ladder`, `stairs`, `prop`): today they take the room's tile look, so a spiral stair is all tile. Each component type gets a default finish (stone, metal, wood, plain colour without grout) that a room can override. Item 3 covers only grid faces by class; this item extends it to the component meshes. (User, 2026-12-09) | C | Part of item 3 | Opus designs, then Sonnet + ChatGPT |

Only items 2, 24 and 35 need the user in person.

## 2a. Order of work

One step = one owner. The next step starts when the step before it is done. This order has the fewest handoffs (user, 2026-12-10). Done items are listed in `STATE.md`.

| Step | Owner | Items, in order | Why here |
|---|---|---|---|
| 1 | Sonnet + ChatGPT | 5; 28; 3, 4, 33 (one format change); 37; 38, 39; the item 2 test (three methods, four views) with the item 34 scene; 35; 12, 19 | Every design exists. 28, 3, 4 and 33 need 5. 37 needs 3. 12 and 19 need 4. 35 needs 33. The light test needs 28 for the layer views. |
| 2 | User | Choose the light (2); judge the joined rooms (35) | Only the user chooses and accepts. |
| 3 | Opus | 32; 16; 36; the design of 25 | 16 needs 5. 36 needs 3 and the light. 25 follows the light choice. 32 can also run in parallel with step 1. |
| 4 | Sonnet + ChatGPT | 25; 40, 41 | 25 is built from the step 3 design. 40 needs 3; 41 needs the light choice. |
| 5 | User | Tune the final water look (24) | The water colour depends on the light and the lamps. |
| 6 | Opus | 29 | All pictures, with every component. The user judges each one. |

Item 1 (phone frame time) is not in the order: the user measures it at any time.

## 3. Evidence for a component

- A picture of the component in the gallery room, dry and in water.
- Its collision check via `node workbench/feel-check.mjs --case <id>`. Reuse an existing check when it covers the behavior. See [adding cases](testing.md#怎麼新增案例).
- No check of a picture against a 90 % mark.

## 4. Basis and reverse cost

Basis: Fable made the list on 2026-11-11 from the component counts of the old picture plan (`archive/docs/handoff/picture-scenes-plan-summary.md`) and the gaps seen in the `pool15` rooms. `pool12`, `ppool12` and `pool20` were analysed on 2026-12-09 (item 32): they changed items 2, 3, 16 and 25 and added item 36. A second pass on 2026-12-10 added items 40 (tile shade), 41 (bloom) and 42 (camera look), and the water in window openings below the water level to item 4. Their other parts (arches, square columns, sunken pool, ladder, window row, ceiling panels, a wall vent, a next room at another water level) were already in the list. Section 2a is Fable's order from the user's two changes of 2026-11-17; the user did not approve each step.

Reverse: edit this file and `ROADMAP.md`. No code depends on this file.
