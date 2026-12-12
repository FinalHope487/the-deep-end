# Handoff: remove source-text tests from feel-check (2026-12-12)

Reader: the Sonnet session given the `ROADMAP.md` item "[now] 清掉 `feel-check.mjs` 裡測實作細節的測試". Follow the steps in order.

## Rule

A test that reads JS source (`fs.readFileSync(path.join(here, 'js', ...))`) and checks text with `includes`, `indexOf`, a regex or line order tests how the code is written, not what it does (`docs/procedures/verification.md`〈寫測試時〉1). For each one: rewrite it to call the public function and check its output, or delete it. Change only `workbench/feel-check.mjs` (plus the docs in step 6). Do not touch game code, `workbench/route-check.mjs`, or files you did not create.

## Decisions (by report id and the start of its text; line numbers drift)

| Report | Action |
|---|---|
| `lift` block: unused `const src = ...finish.js` | remove the line |
| `bloom` "the frame copy selects texture unit 0 first" | delete |
| `method` (3 reports, `main.js` `build`) | delete the block |
| `deep` "every deep-tint line of the shaders is inside #ifdef DEEP_TINT..." | delete |
| `deep` "createWater adds the define, the attribute and the uniforms only when deepStrength > 0..." | rewrite, see below |
| `falloff` (3 reports: shader ifdef, reflection fallback text, shadow shell in `main.js`) | delete |
| `sunwater` "the old path line stays exactly once..." and "the scatter term sits after..." | delete |
| `sunwater` "every sunScatter / floorPathCap line ... and the uniforms are added only when the local light exists" | rewrite: keep only the uniform part, see below |
| `distfalloff` "fragment shader: uvDistort starts as distort..." and "the old offset line is gone..." with the `frag`/`iDecl`.. lines | delete; add one rewrite, see below |
| `caustics` "main.js: uniforms always in the tile shader..." | delete |
| `face` "main.js puts the classes on the room geometry as aFace" | delete |
| `walk` "main.js clamps the frame time step to zero or more" | delete |
| `view` "main.js: the shader patch runs, ..., and neither rooms nor components import the module" | keep only "`room.js` and `geometry.js` do not import `layer-views`" (a boundary of the 工作臺定位 contract in `STATE.md`); reword the text to say only that |
| `lamp`: unused `const mainSrc = ...` | remove the line |
| `gloss` "main.js adds the gloss code only when..." | delete |
| `lamp2` "corner shade: nothing is made in methods 1 and 2 at 0, and the patch refuses a missing anchor" | rewrite: keep only the anchor part, see below |

After the table, grep again for `readFileSync(path.join(here, 'js'`, `toString()` on functions, and `index.html` reads. Apply the same rule to anything left.

## Rewrites (checked to run in node on 2026-12-12)

- `import * as THREE from 'three'` works in node. `createWater(room, plan, preset, light, renderer, size, fog, localLight)` (`js/kit/water.js`) runs with `renderer = { capabilities: { maxTextureSize: 4096 } }` and `size = new THREE.Vector2(64, 64)`. It returns `{ ..., setTime, resize, update, dispose }`; find the material on the returned object. Use `rooms/dark-test.room.json`, `buildWaterPlan(room, includeDepth, room.waterLevel)` from `js/geometry.js`, and `looks/water/env-haze.json` plus `looks/light/light-test-sky.json`.
- With `deepStrength: 0.5` it threw `Cannot read properties of undefined (reading '0')`. Likely cause: the preset has no `deepTint`. Pass one and confirm.
- `deep`: at `deepStrength` 0, no `DEEP_TINT` define, no `aDepth` attribute, no `deepTint`/`deepStrength`/`deepDepth` uniforms. Above 0, all present. A plan whose `depth` has the wrong length, or a NaN or `null` entry, throws an error naming the room.
- `sunwater`: `sunScatter` and `floorPathCap` uniforms only when `localLight` is not `null`. Build a valid `localLight` as a `Float32Array` of 4 per water vertex: RGB ≥ 0, alpha 0 or 1.
- `distfalloff`: a preset without `distortFalloff` gives uniform value 0. A preset with 0.25 gives 0.25.
- `lamp2`: `createCornerShade(renderer, new THREE.PerspectiveCamera(), new THREE.Vector2(8, 8), new THREE.BufferGeometry()).patch({ fragmentShader: 'x' })` throws `corner shade: the shader does not have exactly one ...`. Also check that a shader with the anchor twice throws, and with it once does not.
- If a rewrite cannot run in node, delete the test instead, and list it in your report.

## Steps

1. Run `node workbench/feel-check.mjs`. Note the PASS/total line.
2. Apply the table and the rewrites.
3. Run `node workbench/feel-check.mjs`. Every test must pass. The total goes down; give the before and after counts and the number deleted, rewritten and kept.
4. Get a cold review of the diff from ChatGPT (skill `agents-with-chatgpt`, workspace `the-deep-end`, fresh chat), per `docs/cold-review.md`: at most 3 rounds. Fix blocking findings.
5. In `ROADMAP.md`, move the item to〈已做完，等 user 驗收〉the way the other done items are written. Do not mark anything as accepted.
6. Commit only the files you changed (`git add <paths>`). **Do not push.** The other session has local commits on `main` that are not reviewed yet; it pushes them and yours together.
7. Report in your own session, in Traditional Chinese, per `AGENTS.md`〈回報〉. Do not message the other session unless you are seriously blocked.
