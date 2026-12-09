# Item 2: light test of three methods (with the scene of item 34)

Reader: the builder (Opus), and the user who chooses. Trigger: the user starts step 3 of `docs/components-plan.md` section 2a.
Design: Opus, 2026-12-09. Needs item 34 (two joined rooms) and works best with item 28 (layer views).

## What the test must answer

Which light method reaches the pictures: strong light against dark, local bright areas, and light carried from one room into the next. The user chooses from screenshots. Each method also needs a low-cost form that still shows light against dark (`STATE.md`, effects). Water colour is tint times ambient light, so each method must give the water an ambient value.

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
