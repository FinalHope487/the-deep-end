# Item 23: caustics (sunlight patterns under water)

Reader: the builder (Opus), and a reviewer. Trigger: the user starts item 23 of `docs/components-plan.md`.
Design: Opus, 2026-12-10. Pictures: `pool1` (bright net of lines on the pool floor and the column bases), `pool14`, `pool16`.

## Goal

Where the sun reaches a surface under the water, its direct light forms a moving net of bright lines instead of a flat patch. The average brightness stays the same; only the distribution changes.

## Rules

- A mechanism, off by default. With `caustics` 0 the shader has no new code (use a `#define` added only when the value is above 0, the way `deepStrength` works in `workbench/js/kit/water.js`). Every existing picture stays identical.
- It changes only the direct sun term of the tile material (`workbench/js/kit/tile.js`). Bounce light, sky light, the water body colour and `sunScatter` are not changed. Shadowed points get nothing, because the sun term is already 0 there.
- It works with method 1 of item 2. If the user picks a method that bakes the sun into a light map, keep the sun's direct term live and apply caustics to it; record that in `DECISIONS.md`.

## Parameters (water preset, `workbench/js/params.js` water section)

| key | range | default | meaning |
|---|---|---|---|
| `caustics` | 0–1 | 0 | share of the sun light that follows the pattern; 0 = off |
| `causticScale` | 0.2–3 | 0.9 | size of one cell of the net, metres |
| `causticSpeed` | 0–2 | 0.35 | how fast the net moves; 0 = still |
| `causticFade` | 0.2–10 | 2.5 | depth in metres at which the contrast falls to 1/e |

The tile material reads these values. `workbench/js/main.js` already sets `tile.onBeforeCompile` (indirect light, then fog) and `customProgramCacheKey`: add the caustic hook to that same chain, after the indirect hook and before the fog hook, and put "caustics on/off" into the cache key. When the user edits the water preset, `build()` rebuilds only the water: also copy the four values into the tile uniforms there, and recompile only when `caustics` moves between 0 and above 0. Time: the existing `simTime`, set before the reflection pass.

Low-cost form: off. `causticSpeed` 0 stops the motion but costs the same.

## Shader

1. Add a varying `vWorldPos` (world position) to the tile material through `onBeforeCompile`.
2. Water level `L`: a uniform from `room.waterLevel`. After item 4 (more than one water body), read the level per fragment from a small data texture with one texel per cell (nearest filter, `-1e9` where there is no water), at the cell of the fragment pushed 1 cm along its normal, so a wall takes the level of the side it faces. Never interpolate a level between vertices.
3. Skip unless `vWorldPos.y < L`. Blend in over 0.02 m below `L`, so the waterline has no seam.
4. Refract the sun direction at the surface: `r = refract(sunDir, vec3(0,1,0), 1.0/1.33)` (`sunDir` points from the sun into the room, y < 0). Find where the light entered the water: `t = (L - p.y) / -r.y`, `s = p.xz - r.xz * t`.
5. Pattern `c(s, time)` in [0, 1]: cellular noise, value `1 - smoothstep(0.0, 0.18, F2 - F1)` (bright on the cell borders), cubed. Two layers: scale `causticScale` and `causticScale * 0.73`, moving in different directions at `causticSpeed`, each with its cell points drifting on small circles. `c = 0.5 * (c1 + c2)`.
6. Keep the mean: find the mean `cMean` of `c` once by sampling (a constant in the code). `a = caustics * exp(-(L - p.y) / causticFade) * waterlineBlend` (in 0–1), `k = mix(1.0, c / cMean, a)`. `k` is never negative and its mean is 1, so no clamp changes the average.
7. Multiply the direct light of the sun by `k`. In three.js r170 that is the `directLight.color` of the directional light inside the `lights_fragment_begin` chunk; patch only the directional light loop.

## Demo and checks

- New look `workbench/looks/water/caustics-demo.json` (copy of `h3-teal-light`, plus `caustics` 1, `causticScale` 0.55, and clearer water, `absorption` 0.2 and `haze` 0.05, so the floor shows through) and sheet `workbench/sheets/pool1-caustics.json` on room `pool1` (item 30).
- `node workbench/feel-check.mjs`: the four keys exist with these ranges and defaults; the shader source has the caustic code only when `caustics` > 0, and it compiles and renders.
- Mean: in linear light, before tone mapping, the direct sun on a sunlit underwater floor patch with `caustics` 0.8 and 1 is within 5 % of the same patch with 0, at three different times.
- No change where it must not act: a dry floor, a shadowed underwater floor, a room without sun.
- Panel: 0 → 0.8 → 0 in the sidebar gives the first picture again.
- Every existing sheet gives the same picture as before (the pixel comparison used for `distortFalloff`).
- Frame time in the built-in browser on `pool1-caustics`, with 0 and with 0.8.

## Out of scope

Caustics reflected up onto walls and ceilings above the water, caustics from lamps (item 25), the water's own look (item 24).
