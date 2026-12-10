# Item 5: face class tag on each surface (handoff)

Reader: the builder (Sonnet), with ChatGPT writing the step plan. Trigger: the user starts item 5 of `docs/components-plan.md`.
Design: Opus, 2026-12-09. Items 3 (material per surface) and 28 (layer views) read these tags. Do not change a class id after this lands.

## Goal

Every vertex that `buildSurfaces` in `workbench/js/geometry.js` emits carries one face class. Item 3 picks a material from the class. Item 28 colours a view by class. Today the colour comes from the normal only (`colorFor`): up = floor, down = ceiling, else wall.

## Classes

Store the class as an integer. Ids only grow; a new class takes the next free id. Export the table from `workbench/js/geometry.js` as `FACE`.

| id | name | Faces in today's geometry |
|---|---|---|
| 0 | `floor` | Flat floor quad of a `.` cell |
| 1 | `ramp` | Floor quad of a cell where `world.isRamp(cx, cz)` is true |
| 2 | `wall` | Vertical face toward a `#` cell; the wall parts above and below an outer `=` opening |
| 3 | `ceiling` | Top quad of a `.` cell whose top is `room.ceiling` |
| 4 | `riser` | Vertical face between two floor heights (the "riser toward a lower flat neighbour") |
| 5 | `soffit` | Down-facing quad below the ceiling: top quad of a doorway cell (`room.doorHeights` has the cell); tunnel ceiling of an `=` cell |
| 6 | `lintel` | Vertical face where a cell is higher than its doorway neighbour (the "lintel face") |
| 7 | `reveal` | Side faces inside an `=` tunnel (toward `#`); the tunnel floor of an `=` cell (the sill) |
| 8 | `column` | Every face of a `column` (round, square, funnel) |
| 9 | `railing` | Every face of a `railing` (posts and bar) |
| 10 | `ladder` | Every face of a `ladder` (side rails, rungs, brackets) |
| 11 | `spiralStair` | Every face of a `spiralStair` (core and treads) |
| 12 | `prop` | Every face of a `prop` (`block` and `grille`) |

Components that compile into the height grid or carve cells (`platform`, `stairs`, `windowRow`, `doorway` with `archRise`, `surfaceOpening`) emit grid faces and take classes 0 to 7 by the rules above (user, 2026-12-10). Item 37 picks a component's default finish from classes 8 to 12.

Settled at build time (2026-12-10):

- Classes 8 to 12 cover every face of the component, whatever its normal (a column top is `column`, not `floor`). Wall or floor colour stays as before.
- Floor-hole edge walls and window or niche jambs and sills: `reveal`. Cavity top: `soffit`. Niche back wall: `wall`.
- Arch: curved head `soffit` (its normal may be steep near the spring line), the wall above a mouth `lintel`, side walls of the passage `reveal`.
- Faces come from `quad`, `vert` and `flatTri`; all three take the class.
- Check for the vertex counts: add one component type at a time to the gallery; the added vertices are all of that class and the earlier mesh stays a prefix.

Wet or dry is not a class. Derive it from height in the shader or the material: with item 4 the water level differs per water body, and a tag would go stale.

## Steps

1. Add `const FACE = { floor: 0, ramp: 1, wall: 2, ceiling: 3, riser: 4, soffit: 5, lintel: 6, reveal: 7, column: 8, railing: 9, ladder: 10, spiralStair: 11, prop: 12 }` and export it.
2. Give `quad(o, a, b, n)` a fifth argument `cls`. Push `cls` once per vertex into a new array `cls`; `vert` and `flatTri` take the class too. Return `{ pos, nor, uv, col, idx, cls }`.
3. Pass the class at each `quad` call, per the table. A doorway cell's top quad is `soffit`; any other top quad is `ceiling`.
4. Keep `colorFor` and `col` as they are. Item 3 replaces them. This item must not change a single pixel.
5. In `workbench/js/main.js`, add `geo.setAttribute('aFace', new THREE.Float32BufferAttribute(surf.cls, 1))` next to `aInd`. Nothing reads it yet.
6. A future object type that emits faces must pass one of these ids. Write that rule as a comment above `FACE`.

## Checks

- Add to `workbench/feel-check.mjs`: build `buildSurfaces` for `workbench/rooms/pool15-doorways.room.json` and check:
  - `cls.length === pos.length / 3`;
  - every value is a known id;
  - every `floor` vertex has normal y > 0.5, and every `ceiling` and `soffit` vertex has normal y < -0.5;
  - at least one `soffit` and one `lintel` vertex exist (the room has doorways);
  - `ramp` exists only if the room has a ramp.
  - for `workbench/rooms/component-gallery.room.json`: each of classes 8 to 12 exists, and the vertex count per class equals the vertex count that component's mesh code emits.
- `node workbench/feel-check.mjs` passes, with the old count plus the new checks.
- Screenshot `?sheet=m1-pool15-doorways` before and after. The two pictures are the same.

## Out of scope

Materials (item 3), layer views (item 28), any new object type, room format changes.
