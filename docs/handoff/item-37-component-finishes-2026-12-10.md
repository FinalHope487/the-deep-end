# Item 37: material for component meshes (handoff)

Reader: the builder (Sonnet), with ChatGPT writing the step plan. Trigger: the user starts item 37 of `docs/components-plan.md`.
Design: Opus, 2026-12-10, from the user's answers of 2026-12-10 (`DECISIONS.md`). Needs item 5 (classes 8 to 12: `docs/handoff/item-05-face-classes-2026-12-09.md`) and item 3 (finishes: `docs/handoff/room-format-2-items-3-4-33-2026-12-09.md`) built first.

## Goal

A component mesh no longer takes the room's tile look by default. Each component class has a default finish; one object can override it.

## Finish kinds

Item 3's finish entry in the material preset (`finishes`: name -> entry) gains `kind`. Missing `kind` means `tile`, so item 3 presets keep working.

| kind | keys | look |
|---|---|---|
| `tile` | item 3 keys: `colour`, `tileSize`, `groutWidth`, `groutColour` | today's look |
| `plain` | `colour`, `roughness` | one colour, no grout |
| `stone` | `colour`, `roughness`, `mottle` (0 to 1), `mottleSize` (m) | colour with a procedural mottle in world space, no grout |
| `metal` | `colour`, `roughness` | one colour, no grout; gloss waits for item 36 |

No image files (the game builds into one HTML file). The mottle is a noise function in `workbench/js/kit/tile.js`.

## Defaults

The material preset gains `componentFinish`: class name -> finish name. Default values, used when the preset lacks the key:

| class | finish | finish entry used when the preset has none |
|---|---|---|
| `column` | `wall` | item 3's `wall` |
| `prop` (`block`) | `wall` | item 3's `wall` |
| `prop` (`grille`) | `metal` | `{ kind: metal, colour: [0.55, 0.57, 0.6], roughness: 0.4 }` |
| `spiralStair` | `plain` | `{ kind: plain, colour: [0.78, 0.76, 0.72], roughness: 0.8 }` |
| `railing` | `metal` | as `grille` |
| `ladder` | `metal` | as `grille` |

`prop` has two defaults: the builder looks at the prop's `kind` field. `platform` and `stairs` are grid floor and take item 3's floor rules.

## Override

Each object of type `column`, `railing`, `ladder`, `spiralStair`, `prop` gains an optional field `finish` (a finish name). It needs room format 2 (item 3's rule: a new key in a format 1 file is an error that names the key). An unknown name falls back as item 3 says (to `wall`, one console warning).

## Geometry and shader

- Per vertex, item 3 adds finish attributes. Add `aKind` (0 tile, 1 plain, 2 stone, 3 metal) and `aRough`, `aMottle`, `aMottleSize`.
- For `kind` other than `tile`, grout width is 0. The tile shader skips grout and bump where grout width is 0.
- Roughness per vertex replaces the material-wide `roughness` uniform only for non-tile vertices.

## Checks

- `feel-check`: every vertex of classes 8 to 12 in `component-gallery` gets the default finish of its class; an object with `finish` gets that one; `finish` in a format 1 room fails to parse naming the key; a preset without `componentFinish` gives the table's defaults; a preset entry without `kind` is `tile`.
- Rooms without components: the picture is the same as before (pixel compare with HEAD).
- Contact sheet of `component-gallery` before and after; the user judges the look.

## Out of scope

Gloss and reflections on metal (item 36), wood, image textures, per-part finishes inside one component.
