# Item 16: curved and slanted walls, rounded wall ends

Reader: the builder (Opus). Trigger: the user starts item 16 (step 7 of `docs/components-plan.md` section 2a). Needs items 5 (face classes) and 6 (gallery room).
Design: Opus, 2026-12-09. Pictures: `pool12` (rounded wall end, front left), arches and curved rooms in the other pictures.

## Why one new type, not new plan symbols

The plan grid holds axis-aligned cells. A curve or a slant drawn in cells shows stairs at every size. So these walls are objects with exact shapes, standing on floor cells. The grid stays as it is.

## Object `wallPath` (format 2)

| field | kind | meaning |
|---|---|---|
| `points` | list of [x, z] in metres, 2 or more | the centre line |
| `bulge` | list of numbers, one per segment, default all 0 | 0 = straight; otherwise tan(arc angle / 4), positive bends to the left. One number gives every arc, from a slight bend to a half circle. |
| `thickness` | positive | wall thickness in metres |
| `height` | positive, default the room ceiling | top of the wall above the local floor |
| `caps` | `flat` or `round`, default `flat` | the two ends; `round` gives the `pool12` wall end |

A closed ring (first point = last point) makes a round column or a curved room. A ring with `caps` set is an error.

## Parts that change

- `workbench/js/room.js`: the `OBJECTS` entry; parse checks: every point inside the plan, every cell under the path is floor.
- `workbench/js/move/world.js`: the player circle collides with the path: distance to the centre line < player radius + thickness / 2. For an arc, use the distance to the circle and clamp to the arc's angle range. Collision is horizontal only; the path is solid from the floor up to `height`.
- `workbench/js/geometry.js` `makeSolid`: the same distance test, so the indirect light (`workbench/js/kit/indirect.js`) sees the wall. Its ray step must stay below thickness / 2: check the step and shorten it near paths if needed.
- `workbench/js/geometry.js` `buildSurfaces`: two side faces offset by ± thickness / 2, a top face if `height` is below the ceiling, end caps. Split an arc into segments of at most 0.25 m. Class `wall` for the sides and caps, `floor` for the top face (it faces up). Normals of an arc are smooth (per vertex, from the centre), so the tiles read as one curved surface.
- Tile UVs run along the path length, so the tiles follow the curve with no seam.

## Checks

- `feel-check`: the player cannot pass through a straight path, an arc, a ring or a round cap. A player walking along a curved wall slides along it without sticking (same test as the grid walls).
- Gallery room (item 6): a slanted wall, a quarter arc, a ring column, a round wall end, each dry and in water. Screenshots go next to `pool12`.
- Frame time in the built-in browser with the gallery room, before and after.

## Out of scope

Curved floors and ceilings, domes, arches (item 10).
