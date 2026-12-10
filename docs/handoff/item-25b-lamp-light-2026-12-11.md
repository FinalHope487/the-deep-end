# Item 25, second part: how lamps light the room, contact shade, default strengths

Reader: the builder (Sonnet + ChatGPT, step 4 of `docs/components-plan.md`), and a reviewer. Trigger: the user starts step 4.
Design: Opus, 2026-12-11, reviewed by ChatGPT (one round of findings, adopted below). Depends on: the first part (`item-25a-glow-objects-2026-12-10.md`, built), the light choice (user 2026-12-10: methods 1 and 2 both stay and are switched in the sidebar; method 3 keeps its code but is not offered), item 36 (gloss, built). Pictures: `pool20` (glowing ceiling panels that light the room), `pool12` (a red dot that lights nothing; dark corners where floor meets wall).

## What is wrong today

| Method | Direct light of a lamp | Its bounce | Fault |
|---|---|---|---|
| 1 (`m1`) | live three.js lights (`liveLamps` in `workbench/js/kit/lamps.js`; `main.js` `mesh.lamps`), no shadow | per vertex, traced with visibility (`buildLocalIndirect` in `workbench/js/kit/indirect.js`, array `lit`) | the direct light passes through walls and columns |
| 2 (`m2`) | baked into the light texture with visibility (`buildLightmap`: `data = indirect + lamp + ambientFloor`) | baked | none for lamps |

No method 1 or 2 picture has contact shade. Method 3 has a screen-space corner shade (`workbench/js/kit/corner-shade.js`) on its ambient term only, patched at the anchor `diffuseColor.rgb * vInd;`, which `m2` replaces with the light texture.

Gloss (item 36) reflects bright openings only, and `glossRects` returns nothing when `skyStrength` is 0.

Method 1 and 2 still require `bounceFalloff` > 0 (`main.js` `build()` and `setMethod()`); this item keeps that rule.

## A. Method 1: lamps cast shadows

### Which lamps get a shadow

- `LAMP_SHADOWS` is the most lamp objects that may be shadowed: `full` 4, `low` 1. It is a maximum, not a promise.
- Candidates: lighting lamps (`lights` true, effective strength > 0), sorted by effective strength, descending; ties keep the merged-list order.
- Cost of a lamp: a `rect` costs as many `SpotLight`s and shadow samplers as it has samples (4 at `full`, 1 at `low`); a `point` costs one `PointLight` and one sampler, and its shadow is six views in a 4 × 2 atlas (three.js).
- Budget: fragment texture units (the smaller of `MAX_TEXTURE_IMAGE_UNITS` and `MAX_COMBINED_TEXTURE_IMAGE_UNITS`), minus those already in use: the sun's shadow, the tile map and bump map of format 1 (`tile.js`), the light texture in `m2`, the corner-shade depth texture when on. Atlas: for view size S a spot shadow allocates S × S pixels, a point shadow (4S) × (2S) (eight cells, six used). Both sides of every allocated atlas within `renderer.capabilities.maxTextureSize`; the allocated areas of all lamp shadows together, unused point cells included, at most 16 × 1024 × 1024 pixels (the sun's map not counted; a limit set by this design, not measured).
- Take a candidate only if all its samples fit; otherwise it goes whole to the per-vertex list and the next candidate is tried. A `rect` is never partly shadowed. Zero shadowed lamps is valid.
- Diagnostics (the existing `window.__wb` report): shadowed lamp count, live sample count, shadow atlas pixels, per-vertex lamp count.

### Shadowed lamps

- `liveLamps(samples, shadowOptions = null)`: with no options it behaves as today (method 3 uses it so). For a chosen lamp's samples: `castShadow` true, `shadow.mapSize` = `lampShadowSize`, `shadow.camera.near` = min(0.01, range / 100), `shadow.camera.far` = range; cone, penumbra and decay as today; `shadow.bias` −0.00015 and `shadow.normalBias` 0.008 (the sun's values) to start.
- The maps are drawn once per change with the sun's (`renderer.shadowMap.autoUpdate` stays false; never per frame, per water reflection or per camera move). The corner-shade depth pass must not use up the pending shadow-map update before the real scene render.
- Keep the sun's shadow-only shell and lid as they are. Test ceiling panels 0.01 m under the ceiling, columns, thin walls and doorways for false blocking, acne and leaks. A lamp-only caster exclusion needs a written change that leaves the sun's shadow the same.
- Marks never cast shadows. On rebuild, remove the old lamp group and dispose every shadow map it owned.

### The other lamps (per vertex)

- `buildLocalIndirect(room, solid, surf, light, matLin, lamps, bakedDirectSamples = [])`: `lamps` (and `lit`) stay the bounce source of ALL lighting lamps, at the sampling they have today. New: an RGB array `lampDirect`, one value per vertex, from `bakedDirectSamples` (the per-vertex lamps' samples at the chosen quality), with the same `lampAt` visibility test, normal and origin offset, divided by π.
- `lampDirect` is not put into `base`, the previous pass or the bounce passes. It is returned beside the indirect result. It is not divided by the ray count, not attenuated by `bounceFalloff`, not multiplied by `bounceGain`, and gets no extra `ambientFloor`.
- Shader: a separate attribute `aLampDirect`; the surface is `diffuseColor.rgb * (indirect + lampDirect)`, albedo once, split into the two accumulators as below. Only the indirect part takes contact shade (C).
- Live and per-vertex direct light are exclusive: a lamp is in exactly one of them. Every lighting lamp still feeds the bounce.
- Water: `sampleWater` keeps the direct light of ALL lighting lamps once, as today. Do not add `lampDirect` to it.
- Stages: move the visibility-tested per-vertex lamp-direct calculation into a helper in `indirect.js` that `buildLocalIndirect` and the earlier stages both call. `stage=tile`: no lamp light. `stage=sun` and `water`: only `lampDirect` (from the helper), `localIndirect` stays null, the diagnostic ambient constant and today's water lighting path stay, no bounce links are made. `stage=indirect` and `final`: `buildLocalIndirect` as usual; contact shade only at these two stages.
- Accumulators: in `m1` the per-vertex lamp term goes into `reflectedLight.directDiffuse`, the gathered term into `reflectedLight.indirectDiffuse` (so `workbench/js/layer-views.js` still splits direct and indirect). With no per-vertex lamps, declare no `aLampDirect` / `vLampDirect` and keep today's shader; whether they exist goes into `customProgramCacheKey`.
- Limits to state: visibility is tested at vertices, so a shadow edge inside a triangle can leak; per-vertex lamps lose the per-pixel highlight and bump response of a live light.

Lower bound (`low`): at most one shadowed lamp (zero is valid), the rest per vertex.

## B. Lamps in the gloss list

- Light preset key `lampGloss` (toggle, default false). Off: the list is exactly today's. Existing sheets on `lamp-gallery` with gloss (`gloss-demo`, `gloss-strong`) stay the same.
- On (`m1`, `m2`): `skyStrength` 0 removes only the opening rectangles. Every `rect` lamp with `glow` > 0, lighting or not, is appended after the openings: `c` = `pos`, `n` = `unit(dir)`, `[ta, tb]` = `tangents(unit(dir))`, `a` = ta × `size[0]` / 2, `b` = tb × `size[1]` / 2, `L` = linear `colour × glow`, `area` = `size[0] × size[1]`. Then the existing stable area sort and the `GLOSS_MAX` / `GLOSS_LOW` cap on the combined list. Points and `glow` 0 are left out; `lampGain` and `lights` do not change gloss.
- Gloss stays one-sided and unoccluded.

## C. Contact shade in methods 1 and 2

- Light preset keys `cornerShade` (0–1, default 0) and `cornerRadius` (0.1–1 m, default 0.35). `cornerShade` 0 in `m1`/`m2`: no depth pass, no shader change, no extra texture.
- Multiplier: `1.0 - 0.45 * csStrength * min(1.0, occ / 2.5)`; strength 1 is method 3's darkest. `csRadius` is a uniform used in all three places that use `CORNER_RADIUS` today (screen radius, foreground rejection, occlusion weight). Method 3 keeps strength 1 and 0.35 m whatever the preset says.
- `m1`: shade only the indirect attribute: `diffuseColor.rgb * (vInd * cornerShade() + vLampDirect)`.
- `m2`: the light texture holds indirect + lamp direct + ambient floor. When corner shade is on, build a second RGB texture with lamp direct only, with the same charts, texel ownership, gutter growth and filtering, and no smoothing of the direct term; the surface is `diffuseColor.rgb * (max(total - direct, vec3(0.0)) * cornerShade() + direct)`. Off: no second texture; the shader path and `m2`'s layer-view split are today's. The second texture has the light texture's format (RGBA `HalfFloatType`, alpha unused) and filtering. Before uploading either texture, throw a message naming the room, the texture and the value if any value is not finite or is above the HalfFloat maximum 65504; never clamp silently or upload an infinity.
- `createCornerShade.patch` must replace the anchor it is given and throw if the anchor is not found exactly once. New variants go into `customProgramCacheKey`. Dispose the second texture on every rebuild.
- The depth pass holds the room mesh only (it already contains columns, props, stairs and wall paths), not the shadow-only shell, lid, water, sky or marks. Shade only the room surfaces in the main camera; not in the water's mirror pass, not on the water.
- Lower bound (`low`): off.

## D. Default strengths

- Light preset key `lampGain` (0–8, step 0.05, default 1).
- Validate the raw sheet and room lamps first (as today). Then, at every light or material rebuild, derive the effective strengths from an unchanged base list and the CURRENT `lampGain`; never scale an already scaled list; never send effective strengths back through the raw validator (they may be 0–8000). Lamp objects from the sheet and room are not mutated.
- `lampGain` 0: no lamp light and no live lamps; the marks and lamp gloss stay. `legacy` stays marks only.
- Starting values (recorded in `workbench/LOOKS.md`, not enforced). Measured in `rooms/lamp-gallery.room.json` under the sheet `lamp-gallery` (light preset `light-test-lamps`, `exposure` 1.1): ceiling panel 1.2 × 0.8 m, `strength` 9, `range` 9; red dot `size` [0.05], `glow` 2, `lights` false. LOOKS.md says which values the user has seen and which are only starting values.
- Do not change `lamp-gallery` or its sheets (bloom, gloss and lamp sheets share it). A new room and sheet `lamp-light` holds the lighting point lamp, the column shadow and the shadow-budget stress case.

## Keys in `params.js`

| Key | Kind | Values | Default | Level |
|---|---|---|---|---|
| `lampGain` | range | 0–8, step 0.05 | 1 | common |
| `lampShadowSize` | select | 256, 512, 1024, 2048 (one view; a point lamp's atlas is 4 × 2 views) | 512 | advanced |
| `cornerShade` | range | 0–1, step 0.05 | 0 | common |
| `cornerRadius` | range | 0.1–1, step 0.05 | 0.35 | advanced |
| `lampGloss` | toggle | true, false | false | common |

Use the existing `PARAMS`, `fillDefaults`, `checkPreset` and the sidebar export.

## Order in `main.js`

1. Keep the validated merged lamp list unchanged (marks and raw strengths).
2. At each light or material rebuild: effective strengths from the current `lampGain`; lighting candidates; corner-shade on or off; texture units in use; the `m1` split into shadowed and per-vertex lamps. A material change can change the units in use, so the split is redone on material changes too.
3. Build the bounce field, `lampDirect` and the light textures with that split.
4. Build geometry, textures, shader variants and corner-shade resources.
5. Replace the room mesh, shadow-only shell, lamp group and sun.
6. Rebuild the water from the new light field.
7. One shadow-map update after the scene is complete, before the first water reflection.

Keep the stage meanings (`tile`, `sun`, `water`, `indirect`, `final`).

## Checks

`feel-check`:

| Check | Must show |
|---|---|
| Direct-only per vertex | at a fixed receiver, `lampDirect` = `lampIrradiance(..., seen) / π` |
| Split | a shadowed lamp is not in `lampDirect`; every lighting lamp is in the bounce source |
| Bounce independence | changing `bounceGain` or `bounceFalloff` leaves `lampDirect` the same |
| Water | the water's direct lamp light is the same whatever the split |
| Budget | 4 rects at `full`; mixed points and rects; 16 lamps; a faked low texture-unit limit; ties in input order; `low` takes at most 1 |
| Gloss | `lampGloss` off gives today's list; on: `skyStrength` 0, a non-unit `dir`, equal areas, the combined cap, points and glow 0 left out |
| Corner shade | 0 creates nothing in `m1`/`m2`; the patch throws on a missing anchor |
| Gain | 1 → 2 → 0 → 1 does not multiply up; marks unchanged; raw validation unchanged |
| Keys | ranges and defaults in `params.js` |
| HalfFloat guard | `lampGain` 8 with a close receiver and overlapping lamps: either within range, with the separated `m2` terms equal to the total within HalfFloat rounding, or a clear error |

In the browser:

- Leak test: two rooms joined by a wall, sun, sky and ambient floor off, lamp in one room. Under `m1` the old build lights a receiver behind the wall; the new build (shadowed lamp, and the same lamp forced per vertex) does not. Under `m2` the same receiver stays unlit. An open doorway may pass light.
- Point lamp shadows block in all six directions; atlas within limits.
- Shader stress: the most live shadowed samples the budget allows, together with format 2 grout, component finishes, tile variation, gloss, caustics, fog, corner shade and per-vertex lamps; and format 1 `map` and `bumpMap` with lamp shadows. Record `MAX_VERTEX_ATTRIBS`, `MAX_VARYING_VECTORS`, `MAX_VERTEX_UNIFORM_VECTORS`, `MAX_FRAGMENT_UNIFORM_VECTORS` and the texture-unit limits; the program links, there are no WebGL errors, the picture is not empty. Report the lamp and sample counts actually chosen: four shadowed lamps is a target, not a requirement.
- `cornerShade` 0.6: indirect light darker in corners, direct light the same, dry and wet, next to `pool12`.
- `lampGloss` on: a panel shows in the wet tiles.
- Method switches m1 → m2 → m1 several times, walking, reflection and resize: no old lamps, textures or shader errors; shadow maps not redrawn per frame.
- Existing pictures: compare decoded pixels at the same camera, time, method and quality, with the new keys at their defaults. The one planned change is `m1` with lamps (light through walls goes; lamps past the budget become per vertex).
- Frame time in the built-in browser: first build and shadow drawing time, then mean and p99 after warm-up, with 4 shadowed lamps and with `cornerShade` on.

## Not in this item

- Method 2's per-triangle patches on curved surfaces (`ROADMAP/later.md`).
- Method 1 with `bounceFalloff` 0.
- Lamp flicker, coloured fog around lamps, eye adaptation (`ROADMAP.md`).
- Method 3.
