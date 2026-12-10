# Items 12 and 19: sunken pool and water shaft

Reader: the builder (Sonnet), and ChatGPT writing the step plan (tier B). Trigger: the user starts item 12 or 19 of `docs/components-plan.md`. Both need item 4 (more than one water body: `docs/handoff/room-format-2-items-3-4-33-2026-12-09.md`).
Design: Opus, 2026-12-10. Pictures: `pool13` (sunken pools in a deck, the water below the deck), `pool6`; `pool11` (a deep shaft of water below a raised edge, stairs and a ladder into it).

## Item 12: sunken pool — no new object type

A sunken pool is already a set of facts the format holds: a deck that is higher than the pool floor, and a water body whose level is below the deck.

- Deck: the `floor` grid (raise `floorStep` when the deck needs more than 9 steps) or a `platform` with an exact `top`.
- Water: a body of its own in the `water` grid (item 4), with `level` below the deck by the freeboard (`pool13`: about 0.15 m).
- Pool walls: the risers between the deck and the pool floor, which the grid already builds.
- Coping: the `rim` finish of item 3.
- Ways in: `stairs` (item 13) or a ramp; a `ladder` (item 15) is not climbable. No parse rule enforces a way out: a water body is not a pool type, a shallow pool can be stepped out of, and a show room may not need one. The gallery example must have a way out.

The build is a gallery example and the checks below. No new parser code. If the example shows a gap the format cannot express, record it in `docs/components-plan.md` instead of adding a type.

Checks: the gallery gets a 4 × 3 m pool in the dry zone (deck 0.6 m, pool floor 0, level 0.45 m) with stairs, cameras `pool-dry` (from the deck) and `pool-wet` (from the water). `feel-check`, with the real mover: dry on the deck → down the stairs → wet in the pool (`waterDepth` about 0.45 m, the head above water) → up the stairs → dry on the deck; the water mesh does not cover the deck.

## Item 19: water shaft — a depth for a floor opening

A shaft is a floor `surfaceOpening` that has a bottom and holds water. Today a floor hole is bottomless: its side walls run from the floor down to 0 and nothing is built below (`workbench/js/geometry.js`, `buildSurfaces`, the floor hole walls).

- Add the key `depth` (metres, above 0 and at most 20, default null) to `surfaceOpening`, valid only with `surface: "floor"`. Null keeps today's hole. The limit keeps the wall subdivision (one quad per 0.5 m in `quad`) bounded; a larger value fails to parse and names the object.
- The parser computes `bottomY = floorY - depth` once per opening and stores it. Geometry, `makeSolid` and `buildWaterPlan` read that value. Movement (`groundHeight`, the hole collision) does not change.
- With `depth`: the side walls run from the local floor down to `bottomY`, and a bottom quad closes the shaft there. The bottom may be below 0. Face classes: side walls `wall`, bottom `floor`.
- `makeSolid`: inside a shaft, empty down to `bottomY` and solid below it (today `y < 0` returns "not solid" for any hole). `verticalBoundaryCrossing` in `workbench/js/kit/indirect.js` returns "void" for a floor opening: for a shaft with `depth` it must not, so the old indirect path sees the bottom. The local path (`buildLocalIndirect`) limits each ray by `makeRoomExit`, whose box starts at y = 0 and returns `t: 0` for an origin below it: lower the box to `min(0, every shaft bottomY)`. A room without a shaft keeps the old box.
- Water: the shaft cells take the body id written in the `water` grid of item 4, like any cell; all cells of one shaft must be the same body. The water plane covers the shaft when the level is above `bottomY`. `buildWaterPlan` reads `bottomY` for the cells of a shaft, so the `aDepth` of item 22 measures down to the shaft bottom and a deep shaft reads dark blue as in `pool11`.
- A body still cannot enter the opening (as today). Swimming down a shaft is movement work, which is paused.
- The edge of a shaft counts as an edge that drops for item 3's `rim` finish. A raised lip is out of scope: a floor opening may not touch a platform (`parseRoom`), and that rule stays.

Checks: the gallery gets a 1.5 × 1.5 m shaft, depth 4 m, in the wet zone, with cameras `shaft-wet` (looking down into it) and `shaft-dry`. `feel-check`: `depth` needs format 2, a finite positive number, and `surface: "floor"`; the geometry has a bottom quad at `bottomY`, below 0; `makeSolid` is solid below it and empty above it inside the shaft; `verticalBoundaryCrossing` is not "void" there; with `bounceFalloff` > 0 the shaft bottom below 0 gets light and is hit by rays (`buildLocalIndirect`); `depth` 20.01 fails; `aDepth` over the shaft equals level - `bottomY`; the player cannot enter the shaft; a hole without `depth` gives the same geometry as before.

## Out of scope

Curved pool edges (item 16), the final water look (item 24), swimming down.
