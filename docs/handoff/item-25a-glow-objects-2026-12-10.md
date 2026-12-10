# Item 25, first part: lamps and glowing marks in the room file

Reader: the builder (Sonnet + ChatGPT, step 4 of `docs/components-plan.md`), and a reviewer. Trigger: the user starts step 4.
Design: Opus, 2026-12-10, reviewed by ChatGPT. Pictures: `pool20` (glowing ceiling panels that light the room), `pool12` (a small red dot that lights nothing).

The second part (how lamps light the room under the chosen method, contact shade, the defaults for strength and range) is written after the user chooses the light (item 2). This part does not depend on that choice: the three test methods already take lamp samples (`lampSamples` in `workbench/js/kit/lamp-math.js`).

## Goal

A room file can hold lamps: glowing panels and points that light the room, and glowing marks that only glow. Today lamps exist only in a sheet (`sheet.lamps`, item 2), so a room cannot carry its own.

## New object type `lamp` (format 2)

`OBJECTS.lamp` in `workbench/js/room.js`: `format: 2`, `store: 'lamps'`. The object's `type` is `"lamp"` (it picks the entry in `OBJECTS`), so the shape goes in `kind`. The builder maps `kind` to the internal lamp `type` (`point`, `rect`) that `lampSamples` and `lampMarks` read. Coordinates in metres in room space, as the sheet lamps.

```json
{ "type": "lamp", "kind": "rect", "pos": [2, 3.99, 2], "colour": [1, 0.93, 0.7], "strength": 9, "range": 9, "dir": [0, -1, 0], "size": [1, 0.6] }
```

| key | field kind | required / default | meaning |
|---|---|---|---|
| `kind` | `lampKind`: `"point"`, `"rect"` | required | shape |
| `pos` | `vec3` | required | centre |
| `colour` | `colour`: three numbers 0–1 | required | linear, as the sheet lamp |
| `strength` | `positive`, at most 1000 | required | as the sheet lamp |
| `range` | `positive`, at most 100 | required | as the sheet lamp |
| `dir` | `vec3` | required for `rect`, absent for `point` | the side that lights faces this way |
| `size` | `lampSize`: one or two finite numbers | `rect`: required, two numbers above 0, at most 20; `point`: one number above 0, at most 20, default `[0.1]` | panel size, or the point's diameter |
| `glow` | `number`, 0–20 | 2.5 | the shape's colour is `colour × glow` (2.5 is today's fixed value in `lampMarks`) |
| `lights` | `boolean`, strictly true or false | true | false: the shape glows but lights nothing (the red dot) |

Parser:

- Initialise `room.lamps = []`. A room without lamps now has this one extra empty array; nothing else in its parsed form changes.
- Add `lampKind`, `colour`, `lampSize` and `boolean` to both the check table and `EXPECT`.
- After the field checks and before pushing, run the cross-field rules (`rect`: `dir` with length above 1e-6 and two sizes; `point`: no `dir`, one size), using the existing `fail` with the context `object ${i} (lamp)`.

Shared checks: move the single-lamp checks out of `checkLamps` into one function in `lamp-math.js` that both the sheet and the room call. Keep the sheet format and the list check as they are. A sheet point lamp may have a two-number `size` (`sheets/light-test-a.json` has `[0.14, 0.14]`): keep that, the first number is the diameter.

## Joining with the sheet lamps

- A pure `mergeLamps(sheetLamps, roomLamps)` in `lamp-math.js`: check the sheet lamps as before, give each `glow: 2.5` and `lights: true`, append the room lamps, and fail above `MAX_LAMPS` (16) with both counts in the message.
- `workbench/js/main.js`: build `lamps = mergeLamps(...)` once the room is parsed, and `lightingLamps = lamps.filter((l) => l.lights)` once. Use `lightingLamps` at all four `lampSamples` calls (method 2 light texture, method 3 samples, method 1 local bounce, method 1 full live lights), with their method, quality and stage conditions as they are. The `legacy` method shows the marks and gains no lamp light.
- Marks: pass all `lamps` to `lampMarks` (`workbench/js/kit/lamps.js`); it uses `l.glow` instead of the fixed 2.5. Keep `MeshBasicMaterial`, `DoubleSide`, the sphere tessellation and tone mapping: the mark is visible from both sides; `dir` sets the panel's orientation and the side that lights. `glow: 0` gives a black mark. Marks take no part in collision, the solid test or shadows.
- Joined rooms (item 35): add to `MOVE` in `workbench/js/join-rooms.js`:

```js
lamp: (k, o, u) => ({ ...k, pos: [k.pos[0] + o[0] * u, k.pos[1], k.pos[2] + o[1] * u] }),
```

## For later items

- Item 36 (gloss): every `rect` lamp with `glow` above 0 joins the bright-rectangle list, whether or not it lights: its normalised `dir`, its tangents, half its size, radiance `colour × glow`. Item 36's limits by area apply to the combined list; equal areas keep their input order.
- Item 41 (bloom) needs nothing: bright shapes glow on the picture.

## Checks

- `feel-check`: each key out of range fails and names the object; `rect` without `dir`, `point` with `dir`, a three-number `size` fail; format 1 rejects `lamp`; a room without lamps parses with `lamps: []` and is otherwise the same.
- The sheet point lamp with `size` `[0.14, 0.14]` still loads; a room point lamp without `size` gets `[0.1]`.
- `mergeLamps`: 16 together pass, 17 fail with both counts.
- Joined rooms with `unit` other than 1: the lamp moves by the cell offset × unit.
- `lights: false` gives no sample under `m1` (full and low), `m2`, `m3`; the mark still shows.
- The same 33 existing pictures are unchanged.
- Show room: a new format 2 copy of `component-gallery` (the existing room and sheet stay untouched), with its own sheet, light preset `light-test-lamps` and no sheet lamps. It gets two ceiling panels (`rect`, `lights` true) and one red dot on a wall (`point`, `size` [0.05], `glow` 6, `lights` false). Pictures dry and in water, under `m1`, `m2` and `m3`, so the user sees the panels in the water reflection and the dot lighting nothing.
