# Item 2: light test of three methods (with the scene of item 34)

Reader: the builder (Opus), and the user who chooses. Trigger: the user starts step 3 of `docs/components-plan.md` section 2a.
Design: Opus, 2026-12-09. Needs item 34 (two joined rooms) and works best with item 28 (layer views).

## What the test must answer

Which light method reaches the pictures: strong light against dark, local bright areas, and light carried from one room into the next. The user chooses from screenshots. Each method also needs a low-cost form that still shows light against dark (`STATE.md`, effects). Water colour is tint times ambient light, so each method must give the water an ambient value.

## Darkness target (user, 2026-12-10)

- A place that sees no light source and gets only bounce light is near black: outlines and the brightest edges stay readable, nothing more. Every method must reach this, and its darkness must be an adjustable parameter.
- Measure against `pictures/pool12.jpg`, `ppool12.jpg` (dark) and `pool20.jpg` (bright): compare the brightness distribution (darkest and brightest tenth), not a fixed number.
- Water in the dark is a dark mirror: it darkens with its surroundings and still reflects bright openings, so the water's ambient value must follow the local light, not one value per room.
- Eye adaptation with a small limit comes later; judge the darkness without it.
- Method 1 has the bounce falloff (light key `bounceFalloff`, half-distance in metres, 0 = the old solver; mechanism in `workbench/README.md`, "Bounce falloff"). Its water gets the local light per vertex. Use the dark test room `dark-test` (sheets `dark-test`, `dark-test-d1`, `dark-test-d3`, `dark-test-d6`) as an extra view for every method.
- Method 1 measurements (2026-12-10, `ambientFloor` 0): linear luminance, darkest tenth / median / brightest tenth. turn-dry: off 0.023 / 0.044 / 0.38; half 1, 3, 6 m 0 / 0 / 0.05. opening-wet: off 0.028 / 0.32 / 0.76; 1 m 0.0001 / 0.020 / 0.75; 3 m 0.002 / 0.035 / 0.75; 6 m 0.004 / 0.051 / 0.75. References: pool12 0.006 / 0.041 / 0.67, ppool12 0.001 / 0.007 / 0.55, pool20 0.096 / 0.19 / 0.74. Comparison image `workbench/out/dark-test-compare.png`.
- With `ambientFloor` 0.01 at every half-distance (`workbench/out/dark-test-floor001.png`), the dark corridor's darkest tenth is 0.0015 to 0.003 and outlines show; with 0 it is 0. The lit wall by the turn keeps 0.05 to 0.08 brightest tenth against 0.23 with the falloff off, and the window's reflection in the water keeps its brightest tenth (0.68 to 0.69 against 0.72).
- Open point for the user: with the falloff on, the water body is lit only by the local bounce light. Sun on the water adds only the glint, so water over a sunlit floor (camera `sunlit`) reads dark; the sunlit floor shows through it as a lighter band.
- Method 1 cost on a desktop: load-time rebuild dark-test about 0.7 s on and off; component-gallery 5.2 s on, 5.5 s off; frame time unchanged.

## Scenes

The same four views for each method, so the pictures compare one to one.

| View | Picture | What it tests |
|---|---|---|
| A | `pool12` | Near dark; one lit wall; a small glowing mark |
| B | `pool20` | Even bright light from ceiling panels |
| C | `ppool12` | A row of bright windows against a dark hall |
| D | item 34 | Two joined rooms, looking from the dark room into the lit one |

Views A to C are small test rooms built from the components that exist; they are not rebuilds of the pictures (item 29).

## Methods

| | Method | How the light is made | Low-cost form |
|---|---|---|---|
| 1 | Today's method, extended | Sun with shadow map, plus per-vertex light gathered at load (`workbench/js/kit/indirect.js`), plus local lamps as point and rectangle lights without shadows | Lamps off; the gathered light only |
| 2 | Light map | A texture per room, filled at load by tracing rays from the sun, the openings and the lamps (more bounces than today, one value per texel, not per vertex) | Smaller texture; one bounce |
| 3 | Live light | Many lamps without shadows, computed per pixel each frame, plus screen-space shade in corners | No corner shade; fewer lamps |

Why these three: method 1 costs least to build; method 2 gives the soft dark-to-light falloff of the pictures but fixes the light at load; method 3 allows light that changes while the player walks, at a frame cost.

## Per method, record

- Screenshots of views A to D at the same camera and exposure.
- Load time and frame time in the built-in browser.
- The same, in the low-cost form.
- What the water receives as ambient.

## Output

One sheet per method under `workbench/sheets/`, and one page that puts the 4 × 3 screenshots in a table next to the pictures. The user chooses. Items 23, 25, 26, 27 and 36 follow the choice.

## Out of scope

Tuning the chosen method (items 25 to 27), water look (item 24).
