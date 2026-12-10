# Item 40: colour variation per tile

Reader: the builder (Sonnet + ChatGPT, step 4 of `docs/components-plan.md`), and a reviewer. Trigger: the user starts step 4.
Design: Opus, 2026-12-10, reviewed by ChatGPT. Needs item 3 (finishes, done). Pictures: `pool12` (a mosaic where every tile has its own shade), `pool20` (a slight variation).

## Goal

Each tile of a finish gets its own fixed shade. One tile keeps one shade across triangles, camera moves, water reflections and reloads. With the key absent or 0 the picture does not change, pixel for pixel.

## Key

| where | key | range | default |
|---|---|---|---|
| a tile finish in the material preset `finishes` (item 3) | `tileVariation` | 0–1 | 0 |

- `workbench/js/params.js`, the `finishes` check: a tile finish accepts the existing required keys, the optional `kind: "tile"`, and a shared list of optional tile keys. `tileVariation`, when present, must be a finite number in 0–1. Keep the flat-finish check (`plain`, `metal`, `stone`) as it is; a flat finish with `tileVariation` fails, as any unknown key does. Item 36 adds `gloss` and `glossRoughness` to the same optional list.
- The built-in finishes (`wall`, `floor`, `ceiling` from the old keys; `pool`) have no variation. `resolveFinishes` keeps the key when a preset finish of that name sets it.
- Format 1: item 37 can send a format 1 room through `applyFinishes` (`workbench/js/geometry.js`, `room.format === 2 || ownTile`). Item 40 gives no variation in format 1, on that path too: the variation is 0 for every vertex when `room.format !== 2`.

## Data path

1. `applyFinishes` (`workbench/js/finishes.js`): compute the seed once per polygon, before calling `vertex`. For an axis-aligned planar face (all polygon vertices share the same coordinate on one axis within 1e-6 m, and the mean normal points along that axis; a gentle ramp is not one), with `axis` 0, 1 or 2 the unsigned axis and `q = Math.round(p[axis] * 1e5)` for a point `p` of the polygon, `seed = (Math.imul(q, 0x9e3779b1) ^ Math.imul(axis, 0x85ebca6b)) & 0xffffff`. Wrapped (columns), curved and slanted faces use seed 0; two separate columns at the same heights may repeat a pattern, accepted. Pass the seed and the finish's variation into `vertex`, and add the seed to the dedup key only when the variation is above 0. Create `out.tileVar` and `out.tileSeed` only when the first vertex with variation above 0 is emitted, filling zeros for the earlier vertices; from then on push both values for every new vertex. Flat finishes always have variation 0.
2. `workbench/js/main.js`: only when `surf.tileVar?.some((v) => v > 0)`: set `aTileVar` (1 float) and `aTileSeed` (1 float, integer value) on the geometry before method 2 calls `toNonIndexed()` (so they are carried over), set `tile.defines.TILE_VAR = ''`, and add `|tilevar` to `customProgramCacheKey`. When none is above 0: no new array, no change to dedup, no attribute, no define, no new shader code.
3. Shader, in `patchGrout` (`workbench/js/kit/tile.js`), only under `#ifdef TILE_VAR`:
   - Vertex: `flat out` the two values (`vTileVar`, `vTileSeed`).
   - Fragment: `ivec2 cell = ivec2(floor(vUv))`; hash `uvec3(uint(cell.x), uint(cell.y), uint(int(vTileSeed)))` with the PCG 3D hash (multiplier 1664525, increment 1013904223, the standard cross-component mixing and a 16-bit xor shift); `float r = float(h.x & 0xffffu) / 65535.0`. Negative cells go through `int` to `uint`.
   - `float shade = 1.0 + vTileVar * (r - 0.5)`. The mean of `r - 0.5` is 0, so the mean colour of a wall stays the same.
   - Far away, fade the variation out as the grout mask turns into its mean: `vec2 fw = fwidth(vUv); shade = mix(shade, 1.0, clamp(max(fw.x, fw.y) - 0.5, 0.0, 1.0))`. This stops tiles smaller than a pixel from flickering.
   - Tile only, not grout: replace `mix(vGroutCol, vec3(1.0), tileM)` by `mix(vGroutCol, vec3(shade), tileM)`.
4. The water reflection draws the same mesh and material, so the reflected tiles keep their shades. The caustics change nothing here.

## Checks

- `feel-check`: `tileVariation` 1.01, -0.01 and a string fail; on a `metal` finish it fails; `kind: "tile"` with the key passes.
- Seed: opposite-facing parallel walls get different seeds; adjacent polygons on one plane get the same seed; a column gets 0; negative UV cells hash without error.
- Method 2: `aTileVar` and `aTileSeed` survive `toNonIndexed()`.
- Toggles: absent, 0, on, then 0 again. With absent or 0 the vertex arrays, the defines and the program key equal the absent-key case in the new code.
- Format 1 with an item 37 tile override: no variation.
- The same 33 existing pictures are unchanged (no preset sets the key).
- Picture: the gallery room with the `pool` finish at `tileVariation` 0.4, dry and in water, from a near and a far camera; two frames of a slow camera move show no flicker.
- Record the frame time with the key on and off.
