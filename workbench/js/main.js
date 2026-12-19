// Viewer entry. Reads ?sheet=<name>[&shot=1][&stage=tile|sun|water|indirect|final][&camera=<name>][&view=<layer view>]. Everything else comes from data files.
// camera: a named camera of the room (default "main").
// ?world=<seed>[&reach=<hops>] in place of ?sheet: the endless world (sheet world.json): only the rooms within `reach` hops of the player's
// room are built; walking into another room bakes the new window in the worker and swaps it in (js/world-stream.js).
import * as THREE from 'three';
import { loadSheetRoom } from './join-rooms.js';
import { buildSurfaces, buildWaterPlan, waterLevels, makeSolid } from './geometry.js';
import { createWaters } from './kit/waters.js';
import { createWalker } from './walk.js';
import { createWorld } from './move/world.js';
import { createStats } from './stats.js';
import { createTileMaterial, patchGrout, patchComponent } from './kit/tile.js';
import { glossRects, glossPatch, GLOSS_MAX, GLOSS_LOW } from './kit/gloss.js';
import { COMPONENT_DEFAULTS } from './component-finishes.js';
import { addSun } from './kit/sun.js';
import { createSunMask } from './kit/sun-mask.js';
import { createWater } from './kit/water.js';
import { createCaustics } from './kit/caustics.js';
import { createFinish } from './kit/finish.js';
import { createRoomFog, applyRoomFog, withoutRoomFog } from './kit/fog.js';
import { mergeLamps, lampSamples, effectiveLamps, splitLamps } from './kit/lamp-math.js';
import { liveLamps, lampMarks } from './kit/lamps.js';
import { checkHalfRange } from './kit/lightmap.js';
import { lightmapFor, rebindMarks } from './bake-worker.js';
import { fillLamps, ambientOf, liveWater } from './kit/live-light.js';
import { createCornerShade } from './kit/corner-shade.js';
import { computeIndirect, buildLocalIndirect, lampDirectAt } from './kit/indirect.js';
import { fillDefaults, checkPreset, checkValue, DIAGNOSTICS } from './params.js';
import { patchLayerView, surfaceView, FACE_COLORS } from './layer-views.js';
import { openWorld, decide, shiftOf, toWorld, cameraIn, windowSheet, DEFAULT_REACH } from './world-stream.js';

const q = new URLSearchParams(location.search);
const SHOT = q.has('shot');
const WORLD = q.get('world'); // the seed of the endless world, or null
const JOURNEY = q.get('journey'); // the seed of the four-zone journey, or null
const DEFAULT_FEEL = 'mid'; // used when a sheet has no "feel" key
const STAGE = q.get('stage') || 'final';
const STAGES = ['tile', 'sun', 'water', 'indirect', 'final'];
const at = (s) => STAGES.indexOf(STAGE) >= STAGES.indexOf(s);

const wb = window.__wb = { ready: false, error: null };
const getJSON = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); };
const getText = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.text(); };
const lin = (c) => { const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return [k.r, k.g, k.b]; };

function fail(e) {
  wb.error = String(e.message || e);
  const d = document.createElement('pre');
  d.style.cssText = 'position:fixed;left:8px;top:8px;margin:0;padding:8px;background:#400;color:#fff;font:13px monospace;white-space:pre-wrap;z-index:9';
  d.textContent = 'ERROR: ' + wb.error;
  document.body.append(d);
  console.error(e);
}

async function boot() {
  if (q.has('v1render')) {
    const { bootV1Render } = await import('./v1-render.js');
    await bootV1Render(q, wb, fail);
    return;
  }
  const viewEntry = DIAGNOSTICS.find((e) => e.key === 'view');
  const checkView = (v) => {
    const bad = checkValue(viewEntry, v);
    if (bad.length) throw new Error(bad[0]);
    if (v !== 'final' && !at('final')) throw new Error(`a layer view needs stage=final, not stage=${STAGE}`);
  };
  let view = q.get('view') ?? 'final';
  checkView(view);
  if (WORLD !== null && JOURNEY !== null) throw new Error('use either ?world= or ?journey=, not both');
  const sheetId = WORLD !== null ? 'world' : JOURNEY !== null ? 'journey' : q.get('sheet');
  const sheet = await getJSON(`/sheets/${encodeURIComponent(sheetId)}.json`);
  const readRoom = (id) => getText(`/rooms/${encodeURIComponent(id)}.room.json`);
  // the endless world or four-zone journey: `world` holds the gen and the built window; `roomSheet` is what loadSheetRoom and the bake worker read
  let world = null, journey = null, roomSheet = sheet;
  if (WORLD !== null) {
    const reach = Number(q.get('reach') ?? DEFAULT_REACH);
    if (!Number.isInteger(reach) || reach < 1 || reach > 4) throw new Error(`reach must be a whole number from 1 to 4, got "${q.get('reach')}"`); // 0 would close every way out
    const { gen, current, win, sun } = await openWorld(WORLD, sheet, readRoom, reach);
    world = { seed: WORLD, gen, reach, sun, current, members: win.members, origin: win.origin, swaps: 0, pending: null, lastSwap: null, isJourney: false };
    roomSheet = windowSheet(win, sun);
  } else if (JOURNEY !== null) {
    const [{ createJourneyGen, parseJourneyReach, parseJourneyPace, journeyBakeCacheKey }, { createJourneyState }] = await Promise.all([import('./journey-gen.js'), import('./journey-state.js')]);
    const reach = parseJourneyReach(q.get('reach'), sheet.journey?.reach);
    const pace = parseJourneyPace(q.get('pace'), sheet.journey?.pace);
    const gen = createJourneyGen(JOURNEY, { pace });
    const win = gen.window(gen.startIndex, reach);
    world = { seed: gen.seed, pace: gen.pace, gen, reach, sun: gen.sun, current: gen.startIndex, members: win.members, origin: win.origin, swaps: 0, pending: null, lastSwap: null, isJourney: true, bakeCacheKey: journeyBakeCacheKey };
    roomSheet = windowSheet(win, gen.sun);
    const hud = SHOT ? null : (await import('./journey-hud.js')).createJourneyHUD(gen.seed, gen.pace);
    journey = { seed: gen.seed, pace: gen.pace, gen, state: createJourneyState(gen), hud, history: [] };
  }
  // the room and what is made from it: replaced together when the world/journey swaps its window
  let room = await loadSheetRoom(roomSheet, readRoom);
  let fog = createRoomFog(room.fog); // null keeps every shader as it was
  // The look presets live in `look`. The loader and the panel use the same two functions: loadPreset and build.
  const finishId = Object.hasOwn(sheet, 'finish') ? sheet.finish : 'neutral'; // a sheet without finish gets the neutral one
  if (typeof finishId !== 'string' || finishId.length === 0) throw new Error('sheet: key "finish" must be a non-empty preset id');
  const ids = { light: sheet.light, water: sheet.water, material: sheet.material, finish: finishId, feel: sheet.feel || DEFAULT_FEEL };
  const loadPreset = async (kind, id) => {
    const raw = await getJSON(`/looks/${kind}/${encodeURIComponent(id)}.json`);
    const bad = checkPreset(kind, raw);
    if (bad.length) throw new Error(`${kind} preset "${id}": ${bad.slice(0, 3).join('; ')}`);
    return fillDefaults(kind, raw);
  };
  const look = {};
  for (const kind of Object.keys(ids)) look[kind] = await loadPreset(kind, ids[kind]);
  const checkLight = (l = look.light, r = room) => {
    if (l.sunStrength > 0 && !r.sources.some((s) => s.type === 'sun')) throw new Error('light preset has a sun but the room declares no object of type "sun"');
    if (l.skyStrength > 0 && !r.sources.some((s) => s.type === 'opening') && r.ceilingOpeningCells.size === 0 && !(journey && r.lamps.length > 0)) throw new Error('light preset has sky light but the room declares no object of type "opening" and no ceiling surfaceOpening');
  };
  checkLight();

  // item 2 (light test): the method and its low-cost form; "legacy" (the default) is the bench as it always was
  let method = q.get('method') ?? sheet.method ?? 'legacy'; // switchable while running (setMethod)
  const quality = q.get('quality') ?? sheet.quality ?? 'full';
  const helperQuality = quality === 'full' ? 'full' : 'low';
  if (!['legacy', 'm1', 'm2', 'm3'].includes(method)) throw new Error(`light method must be "legacy", "m1", "m2" or "m3", got "${method}"`);
  if (quality !== 'full' && quality !== 'low' && quality !== 'fast') throw new Error(`light quality must be "full", "low" or "fast", got "${quality}"`);
  let lamps = mergeLamps(sheet.lamps, room.lamps); // item 25: sheet and room together; every one has its mark
  let lightingLamps = lamps.filter((l) => l.lights);
  const aspect = sheet.view?.aspect; // item 39: same limits as shots.mjs
  if (aspect !== undefined && !(typeof aspect === 'number' && aspect >= 0.5 && aspect <= 2.4)) throw new Error('sheet: "view.aspect" must be a number from 0.5 to 2.4');
  const size = SHOT ? { x: aspect === undefined ? 888 : Math.round(900 * aspect), y: 900 } : { x: innerWidth, y: innerHeight };
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(1);
  renderer.setSize(size.x, size.y);
  const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping };
  const setTone = (l) => { renderer.toneMapping = TONE[l.toneMapping] ?? THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = l.exposure; }; // three.js swaps the shaders itself when this changes
  setTone(look.light);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false; // the sun and the room are static
  document.body.append(renderer.domElement);
  renderer.domElement.id = 'view';

  const scene = new THREE.Scene();
  const fov = sheet.view?.fov ?? 70; // item 39: a sheet may frame like its reference picture ("view": { "aspect", "fov" })
  if (!(typeof fov === 'number' && fov >= 20 && fov <= 110)) throw new Error('sheet: "view.fov" must be a number from 20 to 110');
  const camera = new THREE.PerspectiveCamera(fov, size.x / size.y, 0.05, 500);

  // build(kinds): (re)builds what depends on the preset kinds in `kinds`.
  //   light: sky, room light, sun, water. material: room surfaces and light. water: water.
  const mesh = { sky: null, room: null, shell: null, sun: null, water: null, tile: null, vertices: 0 };
  let lampStats = null; // item 25: method 1's shadowed and per-vertex lamps
  let localIndirect = null; // the local bounce field of the last surface build, or null (bounceFalloff 0)
  const sunMask = createSunMask(); // exact sun through the ceiling and outer-wall openings (user, 2026-12-13); its uniforms live across rebuilds too
  let caustics = createCaustics(room); // item 23: its uniforms live across rebuilds of the tile material (a new room gets new ones)
  const matLinOf = (matP) => ({ tileSize: matP.tileSize, wall: lin(matP.wall), ceiling: lin(matP.ceiling), floor: lin(matP.floor), groutWidth: matP.groutWidth, groutColor: lin(matP.groutColor),
    componentFinish: matP.componentFinish, gloss: matP.gloss, glossRoughness: matP.glossRoughness,
    finishes: Object.fromEntries(Object.entries({ ...COMPONENT_DEFAULTS, ...matP.finishes }).map(([n, f]) => [n, { ...f, colour: lin(f.colour), ...(f.groutColour ? { groutColour: lin(f.groutColour) } : null) }])) });
  const shadeOn = (light) => (method === 'm1' || method === 'm2') && quality === 'full' && at('indirect') && light.cornerShade > 0;
  // `pre`: the light texture of method 2, baked beforehand by applyLater from the same preset values
  function splitFor(light, tile, shade, litNow, r = room) {
    if (method !== 'm1' || !at('sun')) return null;
    const gl = renderer.getContext();
    const used = (r.sources.some((s) => s.type === 'sun') ? 1 : 0) + (tile.map ? 1 : 0) + (tile.bumpMap ? 1 : 0) + (shade ? 1 : 0);
    const units = Math.min(gl.getParameter(gl.MAX_TEXTURE_IMAGE_UNITS), gl.getParameter(gl.MAX_COMBINED_TEXTURE_IMAGE_UNITS));
    return splitLamps(litNow, { quality: helperQuality, freeUnits: units - used, maxTextureSize: renderer.capabilities.maxTextureSize, shadowSize: light.lampShadowSize });
  }
  let failMidBuild = false; // test hook (world.failNextBuild = 'mid'): the next build throws once the room's new mesh and textures exist
  function build(kinds, pre = null) {
    // what the bake worker made (see requestBake), in the shape the code below gets from the modules itself
    const fromBake = (r) => r && { ...r, sampleWater: (plan) => { const w = pre.water[plan.pos[1]]; if (!w) throw new Error('the bake worker made no water light for this level'); return w; } };
    const lightChanged = kinds.has('light'), matChanged = kinds.has('material');
    const { light, material: matP, water: waterP } = look;
    setTone(light);
    if (caustics.set(waterP) && mesh.tile) mesh.tile.needsUpdate = true; // turned on or off: recompile; the other caustic values are uniforms
    if (lightChanged) {
      // sky dome: gradient from the light preset, same radiance the indirect gather assumes
      const skyMat = new THREE.ShaderMaterial({
        side: THREE.BackSide, depthWrite: false,
        uniforms: { top: { value: new THREE.Vector3(...lin(light.skyTop).map((c) => c * light.skyStrength)) }, hor: { value: new THREE.Vector3(...lin(light.skyHorizon).map((c) => c * light.skyStrength)) } },
        vertexShader: 'varying vec3 vD; void main(){ vD = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: 'uniform vec3 top, hor; varying vec3 vD; void main(){ float k = smoothstep(0.0,1.0,max(vD.y,0.0)); gl_FragColor = vec4(mix(hor, top, k),1.0);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
      });
      if (mesh.sky) { scene.remove(mesh.sky); mesh.sky.geometry.dispose(); mesh.sky.material.dispose(); }
      mesh.sky = new THREE.Mesh(new THREE.SphereGeometry(300, 24, 12), skyMat);
      mesh.sky.position.set(room.w * room.unit / 2, 0, room.d * room.unit / 2);
      mesh.sky.renderOrder = -1; mesh.sky.frustumCulled = false;
      scene.add(mesh.sky);
    }
    if (lightChanged || matChanged) {
      // room surfaces (K1) + indirect (K5)
      const matLin = matLinOf(matP);
      // the bake worker's copy is the same arrays, made from the same room and material; its marks get this page's room objects back
      const surf = (pre?.surf && rebindMarks(pre.surf, pre.surfRefs, room)) ?? buildSurfaces(room, matLin);
      const solid = makeSolid(room);
      const nVert = surf.pos.length / 3;
      // bounceFalloff > 0: the local bounce (item 2, method 1); the water reads the same light field
      if ((method === 'm1' || method === 'm2') && !(light.bounceFalloff > 0)) throw new Error('this light method needs a light preset with bounceFalloff above 0');
      const perFace = !!surf.grout; // item 3 and 37: grout width and colour come with each vertex
      const tile = createTileMaterial(matP, perFace); // made first: its maps take texture units from the lamp shadows
      // item 25: the lamps at this preset's gain; the corner shade of methods 1 and 2 (full form only; method 3 has its own)
      const litNow = effectiveLamps(lightingLamps, light.lampGain);
      const shade = shadeOn(light);
      const split = splitFor(light, tile, shade, litNow); // method 1: which lamps are live and cast shadows; the others are lit per vertex
      const baked = split ? lampSamples(split.perVertex, helperQuality) : [];
      const lightmap = method === 'm2' && at('indirect') ? fromBake(pre?.lightmap) ?? lightmapFor(room, solid, surf, light, lampSamples(litNow), quality, shade, world !== null) : null;
      window.__lightStats = lightmap?.stats; // none after a switch away from the light texture
      // method 3: no gather at all; every light is live, one ambient value stands for the bounces
      let live = null;
      if (method === 'm3') {
        const samples = [...lampSamples(litNow, helperQuality), ...fillLamps(room, light, helperQuality)];
        live = { samples, ambient: ambientOf(room, surf, light, samples) };
        live.sampleWater = liveWater(room, solid, surf, light, samples, live.ambient);
      }
      localIndirect = live ? (at('indirect') ? live : null) : lightmap ?? (at('indirect') && light.bounceFalloff > 0 ? fromBake(pre?.local) ?? buildLocalIndirect(room, solid, surf, light, matLin, method === 'm1' ? lampSamples(litNow) : [], baked) : null);
      if (localIndirect) { // a water-only rebuild (the deep tint crossing zero) reuses the light a level already got: the gather runs once per bake
        const raw = localIndirect.sampleWater, memo = new Map();
        localIndirect = { ...localIndirect, sampleWater: (plan) => { const k = plan.pos[1]; if (!memo.has(k)) memo.set(k, raw(plan)); return memo.get(k); } };
      }
      // before the "indirect" stage there is no gather, but the per-vertex lamps are part of the direct light
      const lampDirect = localIndirect?.lampDirect ?? (split && !at('indirect') ? lampDirectAt(surf, baked) : null);
      const ind = at('indirect') ? (live ? Float32Array.from({ length: nVert * 3 }, (_, i) => live.ambient[i % 3] + light.ambientFloor) : lightmap ? new Float32Array(nVert * 3) : localIndirect ? localIndirect.indirect : pre?.ind ?? computeIndirect(room, solid, surf, light, matLin)) : new Float32Array(nVert * 3).fill(at('sun') ? 0.08 : 0.55);
      let geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(surf.pos, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(surf.nor, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(surf.uv, 2));
      geo.setAttribute('color', new THREE.Float32BufferAttribute(surf.col, 3));
      geo.setAttribute('aInd', new THREE.BufferAttribute(ind, 3));
      geo.setAttribute('aFace', new THREE.Float32BufferAttribute(surf.cls, 1));
      if (lampDirect) geo.setAttribute('aLampDirect', new THREE.BufferAttribute(lampDirect, 3));
      if (perFace) {
        geo.setAttribute('aGrout', new THREE.Float32BufferAttribute(surf.grout, 1));
        geo.setAttribute('aGroutCol', new THREE.Float32BufferAttribute(surf.groutCol, 3));
        geo.setAttribute('aWaterLevel', new THREE.Float32BufferAttribute(surf.water, 1));
      }
      const painted = !!surf.rough && surf.rough.some((r) => r >= 0); // item 37: a component with its own roughness or mottle
      if (painted) for (const [a, v] of [['aRough', surf.rough], ['aMottle', surf.mottle], ['aMottleSize', surf.mottleSize]]) geo.setAttribute(a, new THREE.Float32BufferAttribute(v, 1));
      const varied = !!surf.tileVar?.some((v) => v > 0); // item 40: a shade per tile
      if (varied) for (const [a, v] of [['aTileVar', surf.tileVar], ['aTileSeed', surf.tileSeed]]) geo.setAttribute(a, new THREE.Float32BufferAttribute(v, 1));
      // item 36: glazed tiles reflect the bright openings; no shader code while every gloss is 0 or there is nothing to reflect (sky off and no lamp panel)
      const rects = perFace && at('indirect') && surf.gloss?.some((g) => g > 0) ? glossRects(room, light, lin, helperQuality === 'low' ? GLOSS_LOW : GLOSS_MAX, method === 'm1' || method === 'm2' ? lamps : []) : [];
      if (rects.length) for (const [a, v] of [['aGloss', surf.gloss], ['aGlossRough', surf.glossRough]]) geo.setAttribute(a, new THREE.Float32BufferAttribute(v, 1));
      geo.setIndex(surf.idx);
      let lightTex = null, directTex = null;
      if (lightmap) { // method 2: every triangle corner gets its own place in the light texture
        const indexed = geo;
        geo = indexed.toNonIndexed(); indexed.dispose();
        geo.setAttribute('aLm', new THREE.BufferAttribute(lightmap.uv, 2));
        const halfTexture = (data, name) => {
          checkHalfRange(data, room.id, name);
          const half = new Uint16Array(data.length);
          for (let i = 0; i < half.length; i++) half[i] = THREE.DataUtils.toHalfFloat(data[i]);
          const t = new THREE.DataTexture(half, lightmap.width, lightmap.height, THREE.RGBAFormat, THREE.HalfFloatType);
          t.magFilter = t.minFilter = THREE.LinearFilter;
          t.needsUpdate = true;
          return t;
        };
        lightTex = halfTexture(lightmap.data, 'the light texture');
        if (lightmap.direct) directTex = halfTexture(lightmap.direct, 'the lamp direct texture');
      }
      if (varied) tile.defines.TILE_VAR = '';
      if (mesh.live) { scene.remove(mesh.live); mesh.live.traverse((o) => o.dispose?.()); mesh.live = null; }
      if (live && at('sun')) { mesh.live = liveLamps(live.samples); scene.add(mesh.live); }
      mesh.corner?.dispose();
      const drawing = () => renderer.getDrawingBufferSize(new THREE.Vector2());
      const corner = live && quality === 'full' && at('indirect') ? createCornerShade(renderer, camera, drawing(), geo)
        : shade ? createCornerShade(renderer, camera, drawing(), geo, { strength: light.cornerShade, radius: light.cornerRadius }) : null;
      mesh.corner = corner;
      sunMask.set(room, light.sunEdges === 'exact');
      tile.onBeforeCompile = (sh) => {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aInd; varying vec3 vInd;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvInd = aInd;');
        sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vInd;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.indirectDiffuse += diffuseColor.rgb * vInd;');
        if (lightTex) { // the gathered light comes from the texture instead of the vertices
          sh.uniforms.lmMap = { value: lightTex };
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aLm; varying vec2 vLm;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLm = aLm;');
          sh.fragmentShader = sh.fragmentShader.replace('varying vec3 vInd;', 'uniform sampler2D lmMap; varying vec2 vLm;').replace('diffuseColor.rgb * vInd;', 'diffuseColor.rgb * texture2D(lmMap, vLm).rgb;');
        }
        if (lampDirect) { // item 25: the per-vertex lamps are direct light, so the layer views keep them apart from the gathered part
          sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 aLampDirect; varying vec3 vLampDirect;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLampDirect = aLampDirect;');
          sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLampDirect;').replace('#include <aomap_fragment>', '#include <aomap_fragment>\nreflectedLight.directDiffuse += diffuseColor.rgb * vLampDirect;');
        }
        // item 23: the code only while the water preset has caustics > 0. The uniforms always: three.js keeps one uniform list per material and
        // does not call onBeforeCompile again when a toggle goes back to a cached program, so a list without them would leave them unset.
        Object.assign(sh.uniforms, caustics.uniforms);
        if (caustics.on) caustics.patch(sh, THREE.ShaderChunk.lights_fragment_begin, perFace);
        Object.assign(sh.uniforms, sunMask.uniforms);
        if (sunMask.on) sunMask.patch(sh, THREE.ShaderChunk.lights_fragment_begin);
        if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
        if (perFace) patchGrout(sh, matP.bump);
        if (rects.length) glossPatch(sh, rects, helperQuality !== 'low', THREE);
        if (painted) patchComponent(sh);
        if (corner && directTex) { // method 2: shade only what is not the lamps' direct light
          sh.uniforms.lmDirect = { value: directTex };
          sh.fragmentShader = sh.fragmentShader.replace('uniform sampler2D lmMap;', 'uniform sampler2D lmMap, lmDirect;');
          corner.patch(sh, 'diffuseColor.rgb * texture2D(lmMap, vLm).rgb;', 'diffuseColor.rgb * (max(texture2D(lmMap, vLm).rgb - texture2D(lmDirect, vLm).rgb, vec3(0.0)) * cornerShade() + texture2D(lmDirect, vLm).rgb);');
        } else if (corner) corner.patch(sh);
        patchLayerView(sh, view); // item 28: only the surface views change the shader
      };
      const baseKey = tile.customProgramCacheKey();
      tile.customProgramCacheKey = () => `${baseKey}${lightTex ? '|lightmap' : ''}${corner ? '|corner' : ''}${directTex ? '|lmdirect' : ''}${lampDirect ? '|lampdirect' : ''}${caustics.on ? '|caustics' : ''}${sunMask.on ? `|sunmask${sunMask.key}` : ''}${fog !== null ? `|room-fog:${fog.mode}` : ''}${surfaceView(view) ? `|layer:${view}` : ''}${perFace ? `|grout:${matP.bump}` : ''}${painted ? '|component' : ''}${varied ? '|tilevar' : ''}${rects.length ? `|gloss:${rects.length}:${quality}` : ''}`;
      if (mesh.room) { scene.remove(mesh.room); mesh.room.geometry.dispose(); mesh.tile.map?.dispose(); mesh.tile.bumpMap?.dispose(); mesh.lightTex?.dispose(); mesh.directTex?.dispose(); mesh.tile.dispose(); }
      mesh.tile = tile; mesh.vertices = nVert; mesh.lightTex = lightTex; mesh.directTex = directTex;
      mesh.room = new THREE.Mesh(geo, tile);
      mesh.room.castShadow = mesh.room.receiveShadow = true;
      scene.add(mesh.room);
      if (failMidBuild) { failMidBuild = false; throw new Error('a build failure injected by a test, halfway through the build'); }
      // With the sun mask, in the sun's shadow pass only, nothing at or above the ceiling casts (the ceiling, the light wells' walls): the mask
      // does their work. The lamps' passes are unchanged. (three 0.170 tests an object's layers against the viewing camera, not the shadow camera.)
      const sunCam = () => mesh.sun?.shadow.camera;
      mesh.sunDepth?.forEach((m) => m.dispose()); mesh.sunDepth = [];
      const sunOwn = sunMask.on ? sunMask.owned(surf) : null; // the boxes' objects (sunBoxes): the shell's vertices are the same, in the same order
      const roomOwn = sunOwn && !mesh.room.geometry.index ? Float32Array.from(surf.idx, (i) => sunOwn[i]) : sunOwn; // method 2 draws a corner per triangle
      if (sunMask.on) mesh.sunDepth.push(sunMask.castFor(mesh.room, sunCam, false, roomOwn));
      // shadow-only shell: every surface again, pushed back along its normal into the solid behind it. The shadow map holds only the room's
      // inner surfaces, so the soft-shadow filter next to a wall almost parallel to the sun sampled the empty space behind it and lit a strip
      // along the corner (a bright line in the dark). The shell fills that space; it keeps the openings' holes, and the push stays inside a
      // one-cell wall. Drawn into the shadow map only, like the sun's lid.
      const push = Math.min(0.3, room.unit * 0.45), shellPos = new Float32Array(surf.pos.length);
      for (let i = 0; i < shellPos.length; i++) shellPos[i] = surf.pos[i] - surf.nor[i] * push;
      // ceilings are left out: above them the lid already fills the shadow map, and a pushed-up ceiling would make a skylight a thick shaft
      const notCeiling = (k) => surf.nor[surf.idx[k] * 3 + 1] > -0.5;
      const shellIdx = []; for (let k = 0; k < surf.idx.length; k += 3) if (notCeiling(k)) shellIdx.push(surf.idx[k], surf.idx[k + 1], surf.idx[k + 2]);
      const shellGeo = new THREE.BufferGeometry(); shellGeo.setAttribute('position', new THREE.BufferAttribute(shellPos, 3)); shellGeo.setIndex(shellIdx);
      if (mesh.shell) { scene.remove(mesh.shell); mesh.shell.geometry.dispose(); mesh.shell.material.dispose(); }
      mesh.shell = new THREE.Mesh(shellGeo, new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
      mesh.shell.castShadow = true; mesh.shell.receiveShadow = false; mesh.shell.renderOrder = -2;
      scene.add(mesh.shell);
      if (sunMask.on) mesh.sunDepth.push(sunMask.castFor(mesh.shell, sunCam, false, sunOwn));
      // method 1: the chosen lamps as live lights with shadows; the low form takes one sample per rect lamp (user, 2026-12-10: keep the lamps)
      lampStats = split && { shadowed: split.shadowed.length, samples: split.units, atlasPixels: split.pixels, perVertex: split.perVertex.length };
      if (mesh.lamps) { scene.remove(mesh.lamps); mesh.lamps.traverse((o) => o.dispose?.()); mesh.lamps = null; }
      if (split?.shadowed.length) { mesh.lamps = liveLamps(lampSamples(split.shadowed, helperQuality), { size: light.lampShadowSize }); scene.add(mesh.lamps); }
    }
    if (lightChanged && at('sun')) {
      if (mesh.sun) { scene.remove(mesh.sun, mesh.sun.target, mesh.sun.userData.lid); mesh.sun.shadow.map?.dispose(); mesh.sun.userData.lid.geometry.dispose(); mesh.sun.userData.lid.material.dispose(); }
      mesh.sun = addSun(scene, room, light);
      mesh.lidDepth?.dispose(); mesh.lidDepth = mesh.sun && sunMask.ceilingOn ? sunMask.castFor(mesh.sun.userData.lid, () => mesh.sun?.shadow.camera, true) : null; // the lid still casts for the lamps
    }
    if ((lightChanged || kinds.has('water') || (matChanged && localIndirect !== null)) && at('water')) {
      if (mesh.water) { scene.remove(mesh.water.mesh); mesh.water.dispose(); mesh.water = null; } // a failed rebuild leaves no disposed water in the frame loop
      mesh.water = createWaters(waterLevels(room).map((level) => {
        const plan = buildWaterPlan(room, waterP.deepStrength > 0, level);
        return { level, plan, water: createWater({ ...room, waterLevel: level }, plan, waterP, light, renderer, size, fog, localIndirect ? localIndirect.sampleWater(plan) : null) };
      }));
      scene.add(mesh.water.mesh);
    }
    if (lightChanged || matChanged) renderer.shadowMap.needsUpdate = true; // the shadow map is drawn once per change
  }
  build(new Set(['light', 'water', 'material']));
  // the light preset as it was built, without exposure and tone mapping: they only change the finished picture, so a change of them alone must not bake again
  const bakedLight = () => JSON.stringify({ ...look.light, exposure: 0, toneMapping: 0 });
  let bakedKey = bakedLight();
  let marks = lamps.length ? lampMarks(lamps) : null;
  if (marks) scene.add(marks);
  // The completed picture, then the finish pass over it (nothing at all while the finish is neutral).
  const finish = createFinish(renderer);
  function renderMain() {
    const bare = surfaceView(view) !== null; // room surfaces only
    const off = bare ? [mesh.sky, mesh.water?.mesh, marks] : view === 'no-water' ? [mesh.water?.mesh] : [];
    const hidden = off.filter((m) => m && m.visible);
    for (const m of hidden) m.visible = false;
    try {
      mesh.corner?.render();
      if (bare || view === 'no-fog') withoutRoomFog(fog, () => renderer.render(scene, camera)); else renderer.render(scene, camera);
      if (!bare && view !== 'no-finish') finish.render(look.finish, helperQuality);
      else finish.dispose();
    } finally {
      for (const m of hidden) m.visible = true;
    }
  }
  let panel = null;
  function setView(next) {
    checkView(next);
    const recompile = surfaceView(view) !== surfaceView(next);
    view = next;
    panel?.setDiag('view', next); // set from outside the panel (window.__wb.setView)
    if (recompile && mesh.tile) mesh.tile.needsUpdate = true;
    const url = new URL(location.href);
    url.searchParams.set('view', view);
    history.replaceState(null, '', url);
  }

  // One entry for the panel: apply the preset kinds in `look`. Feel and finish need nothing: the walker and renderMain read the live objects.
  const checkMethodFits = (l) => { if ((method === 'm1' || method === 'm2') && !(l.bounceFalloff > 0)) throw new Error('this light method needs a light preset with bounceFalloff above 0'); };
  // the panel asks before it puts a loaded preset into `look`: a preset that cannot be built is refused with nothing changed
  const fits = (kind, preset) => { if (kind === 'light' || kind === 'material') { const l = kind === 'light' ? preset : look.light; checkLight(l); checkMethodFits(l); } }; // the state after the change must be buildable
  let generation = 0; // each apply makes a pending applyLater out of date
  function apply(kinds, pre = null) {
    const t0 = performance.now();
    const rebuild = new Set([...kinds].filter((k) => k === 'light' || k === 'water' || k === 'material')); // feel and finish are read live
    const keptKey = bakedKey; // every build below reads look.light as it is now: the key holds afterwards only if that is the light it stands for
    if (rebuild.size === 1 && rebuild.has('light') && bakedLight() === bakedKey) setTone(look.light);
    else if (rebuild.size === 1 && rebuild.has('water') && mesh.water?.update(look.water, look.light)) { if (caustics.set(look.water) && mesh.tile) mesh.tile.needsUpdate = true; if (keptKey !== bakedLight()) bakedKey = null; } // water values are uniforms: no rebuild
    else if (rebuild.size) {
      if (rebuild.has('light') || rebuild.has('material')) generation++; // only these make a pending applyLater out of date: a water build leaves the baked numbers as they were
      checkLight();
      checkMethodFits(look.light);
      bakedKey = null; // a build that stops halfway leaves the scene mixed: nothing may take the exposure shortcut until one has worked
      build(rebuild, pre);
      if (rebuild.has('light') || rebuild.has('material')) owed.clear();
      bakedKey = rebuild.has('light') || keptKey === bakedLight() ? bakedLight() : null; // a light build bakes what it read; any other build keeps the key only if the light it read is the one the key stands for
      if (rebuild.has('light') || rebuild.has('material')) renderMain(); // draws the new shadow map before the reflection pass
    }
    return performance.now() - t0;
  }

  // The panel's way to apply a light or material change while the settings stay alive (user, 2026-12-12: settings and picture run
  // apart). The light is computed in a worker (js/bake-worker.js); this thread keeps drawing the old picture and answering the panel, then
  // builds the new one from the worker's numbers. A newer change ends the worker at once. Returns the cost in ms, or null when this change
  // was overtaken. Method 3 and a page without workers apply in one go, as before.
  const heavy = (kind) => typeof Worker !== 'undefined' && method !== 'm3' && (kind === 'light' || kind === 'material');
  let job = null;
  const cancelLater = () => { job?.stop(); job = null; };
  const keyNow = () => JSON.stringify([look.light, look.material, method, quality]); // the water's own values do not change the light the bake makes
  // kinds asked for whose picture is not built yet (a newer input stopped their worker): the next build covers them all
  const owed = new Set();
  // one bake on a worker of its own, for the room of `forSheet`: { done: Promise of the answer (null once stopped), stop() }
  function startBake(forSheet, request) {
    let stop = null;
    const done = new Promise((resolve, reject) => {
      const worker = new Worker(new URL('./bake-worker.js', import.meta.url), { type: 'module' });
      let over = false;
      const end = (fn) => (v) => { if (over) return; over = true; worker.terminate(); fn(v); };
      stop = end(() => resolve(null));
      worker.onmessage = end(({ data }) => (data.error ? reject(new Error(data.error)) : resolve(data.out)));
      worker.onerror = end((e) => reject(new Error(e.message || 'the bake worker failed')));
      worker.onmessageerror = end(() => reject(new Error('the bake worker sent an answer that could not be read')));
      try { worker.postMessage({ sheet: forSheet, request }); } catch (err) { end(reject)(err); }
    });
    return { done, stop };
  }
  function bakeInWorker(request) {
    cancelLater();
    const mine = startBake(roomSheet, request);
    job = mine;
    return mine.done.finally(() => { if (job === mine) job = null; });
  }
  // what the worker needs to bake the light of room r with the look and method of now
  function bakeRequest(r) {
    const { light, material: matP } = look;
    const matLin = matLinOf(matP), litNow = effectiveLamps(mergeLamps(sheet.lamps, r.lamps).filter((l) => l.lights), light.lampGain);
    let baked = [];
    if (method === 'm1' && at('sun')) { // the split of the lamps needs the texture units of the tile material: a probe, then gone
      const surf = buildSurfaces(r, matLin), tile = createTileMaterial(matP, !!surf.grout);
      const split = splitFor(light, tile, shadeOn(light), litNow, r);
      tile.map?.dispose(); tile.bumpMap?.dispose(); tile.dispose();
      baked = split ? lampSamples(split.perVertex, helperQuality) : [];
    }
    return { method, indirect: at('indirect'), quality, light, matLin, lamps: method === 'm1' || method === 'm2' ? lampSamples(litNow) : [], baked, shade: shadeOn(light), water: at('water') && { deep: look.water.deepStrength > 0 }, fallback: world !== null };
  }
  async function applyLater(kinds, cancelled) {
    const t0 = performance.now();
    for (const k of kinds) if (heavy(k)) owed.add(k);
    if (kinds.size !== 1 || ![...kinds].every(heavy) || !at('indirect')) { const ms = apply(new Set([...kinds, ...owed])); return ms; }
    if (owed.size === 1 && owed.has('light') && bakedLight() === bakedKey) { owed.clear(); return apply(kinds); } // the exposure alone: no bake
    const g = generation, key = keyNow(), r = room;
    const out = await bakeInWorker(bakeRequest(r));
    if (!out || cancelled() || g !== generation || key !== keyNow() || r !== room) return null; // a swap of the world's window builds everything itself
    apply(new Set(owed), out); // what an overtaken input left undone is built now too
    return performance.now() - t0;
  }

  // The light method, switched in place: the room, its light data and the water are built again. A method that does not fit the
  // light preset leaves the old one on screen.
  function setMethod(next) {
    if (!['legacy', 'm1', 'm2', 'm3'].includes(next)) throw new Error(`light method must be "legacy", "m1", "m2" or "m3", got "${next}"`);
    if (next === method) return 0;
    // the one known misfit is refused before anything is touched
    if ((next === 'm1' || next === 'm2') && !(look.light.bounceFalloff > 0)) throw new Error('this light method needs a light preset with bounceFalloff above 0');
    const prev = method;
    method = next;
    bakedKey = null; // the new method needs its own light
    cancelLater();
    let ms;
    try { ms = apply(new Set(['light'])); } catch (err) {
      method = prev;
      try { apply(new Set(['light'])); } catch (again) { throw new Error(`light method ${next} failed (${err.message}); going back to ${prev} failed too (${again.message}): reload the page`, { cause: err }); }
      throw err;
    }
    const url = new URL(location.href);
    url.searchParams.set('method', method);
    history.replaceState(null, '', url);
    return ms;
  }

  const walker = createWalker(camera, renderer.domElement, room, look.feel);
  const cameraName = q.get('camera') ?? 'main';
  if (!Object.hasOwn(room.cameras, cameraName)) throw new Error(`room "${room.id}": unknown camera "${cameraName}" (known: ${Object.keys(room.cameras).join(', ')})`);
  const cam = world && !q.has('camera') ? cameraIn(room, world.gen, world.current, world.origin) : room.cameras[cameraName]; // the world starts in its start room
  walker.lookFrom(cam.pos, cam.look);
  if (!SHOT && at('final')) walker.enable();

  // The endless world's swap: the next window's light is baked in a worker of its own while this one keeps drawing and walking; then
  // everything made from the room is built again from the worker's numbers, with the look and method of that moment, and the body moves
  // into the new window's coordinates. A newer swap stops an older one; a look or method change during the bake bakes again.
  let swapJob = null, worldTick = null;
  const journeyBakeCache = new Map(); // LRU cache (journey only): backtracking into a recent window swaps with zero re-bake
  const BAKE_CACHE_MAX = 10;
  // a swap that failed or was put off is tried again after 1 s, then 2, 4 ... up to 30 s: a lasting fault does not bake every tick
  const RETRY_FIRST = 1000, RETRY_MAX = 30000;
  if (world) Object.assign(world, { retryAt: 0, retryDelay: RETRY_FIRST, failures: 0, blocked: false });
  const backOff = () => { world.retryAt = performance.now() + world.retryDelay; world.retryDelay = Math.min(world.retryDelay * 2, RETRY_MAX); };
  const swapKey = () => JSON.stringify([{ ...look.light, exposure: 0, toneMapping: 0 }, look.material, look.water.deepStrength > 0, method, quality]);
  const stopSwap = () => { swapJob?.stop(); swapJob = null; world.pending = null; };
  // the body is in a room of the window, on its floor, and its whole body fits there: the new window's walls would push it nowhere (a body
  // half in a doorway the window closes would be shoved out of the new wall at the next step)
  const standsIn = (win, made) => {
    const s = walker.state, f = look.feel, [dx, dz] = shiftOf(world.origin, win.origin, room.unit), x = s.x + dx, z = s.z + dz;
    if (!win.members.includes(world.gen.roomAt(...toWorld(s.x, s.z, world.origin, room.unit))) || !Number.isFinite(made.groundHeight(x, z))) return false;
    const r = made.resolve(x, z, s.y, f.radius, f.stepHeight, f.eyeHeight);
    return Math.abs(r.x - x) < 1e-6 && Math.abs(r.z - z) < 1e-6;
  };
  async function swapTo(win) {
    swapJob?.stop();
    const mine = { stopped: false, bake: null, stop() { mine.stopped = true; mine.bake?.stop(); } };
    swapJob = mine; world.pending = win.members;
    const t0 = performance.now();
    try {
      const forSheet = windowSheet(win, world.sun), next = await loadSheetRoom(forSheet, readRoom);
      if (mine.stopped) return;
      checkLight(look.light, next);
      const made = createWorld(next);
      let out = null, prep = performance.now() - t0, key;
      for (;;) {
        key = swapKey();
        const cacheId = world.isJourney ? world.bakeCacheKey(win.members, key, world.pace) : null;
        if (cacheId && journeyBakeCache.has(cacheId) && !world.failNextBuild) {
          out = journeyBakeCache.get(cacheId);
          journeyBakeCache.delete(cacheId);
          journeyBakeCache.set(cacheId, out);
        } else {
          const tp = performance.now(), request = bakeRequest(next);
          prep += performance.now() - tp;
          mine.bake = world.failNextBuild === 'bake' ? { done: Promise.reject(new Error('a bake failure injected by a test')), stop() {} } : startBake(forSheet, request);
          if (world.failNextBuild === 'bake') world.failNextBuild = false;
          out = await mine.bake.done;
          if (mine.stopped || !out) return;
          if (cacheId) {
            journeyBakeCache.set(cacheId, out);
            if (journeyBakeCache.size > BAKE_CACHE_MAX) journeyBakeCache.delete(journeyBakeCache.keys().next().value);
          }
        }
        while (!mine.stopped && !standsIn(win, made)) { world.blocked = true; await new Promise((ok) => setTimeout(ok, 100)); }
        world.blocked = false;
        if (mine.stopped) return;
        if (key === swapKey()) break;
      }
      // the look of this moment must still build (a panel change during the bake may not): if not, no swap; the next tick asks again
      try { checkLight(look.light, next); checkMethodFits(look.light); } catch (err) { console.warn(`world: swap put off: ${err.message}`); backOff(); return; }
      swapJob = null; world.pending = null;
      const t1 = performance.now(), before = toWorld(walker.state.x, walker.state.z, world.origin, room.unit);
      const [dx, dz] = shiftOf(world.origin, win.origin, room.unit);
      cancelLater(); // a panel bake of the old window has nothing left to draw on
      // One commit: everything made from the room changes together. A build that fails puts the old window back, body and picture.
      const prev = { room, roomSheet, fog, lamps, lightingLamps, caustics, marks };
      const take = (v) => { ({ room, roomSheet, fog, lamps, lightingLamps, caustics } = v); };
      if (marks) scene.remove(marks);
      take({ room: next, roomSheet: forSheet, fog: createRoomFog(next.fog), lamps: mergeLamps(sheet.lamps, next.lamps), lightingLamps: null, caustics: createCaustics(next) });
      lightingLamps = lamps.filter((l) => l.lights);
      marks = lamps.length ? lampMarks(lamps) : null;
      if (marks) scene.add(marks);
      walker.setRoom(room, dx, dz, made);
      try {
        if (world.failNextBuild === 'before') { world.failNextBuild = false; throw new Error('a build failure injected by a test'); }
        failMidBuild = world.failNextBuild === 'mid'; world.failNextBuild = false;
        apply(new Set(['light', 'water', 'material']), out);
      } catch (err) {
        if (marks) { scene.remove(marks); marks.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); }); }
        take(prev); marks = prev.marks;
        if (marks) scene.add(marks);
        walker.setRoom(room, -dx, -dz);
        try { apply(new Set(['light', 'water', 'material'])); } catch (again) { throw Object.assign(new Error(`world: the swap failed (${err.message}) and the old rooms could not be built again (${again.message}): reload the page`, { cause: err }), { fatal: true }); }
        console.error(`world: swap failed, the old rooms are back: ${err.message}`);
        world.lastError = err.message; world.failures++;
        backOff();
        return;
      }
      world.retryAt = 0; world.retryDelay = RETRY_FIRST;
      prev.marks?.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
      Object.assign(world, { members: win.members, origin: win.origin, swaps: world.swaps + 1 });
      world.lastSwap = { members: win.members, prepMs: prep, bakeMs: out.ms, swapMs: performance.now() - t1, totalMs: performance.now() - t0, before, after: toWorld(walker.state.x, walker.state.z, world.origin, room.unit) };
    } catch (err) {
      // loading the rooms, the first light check or the bake failed: nothing of the old window was touched, so it stays and the swap is
      // tried again later. Only old rooms that cannot be built again end the page (and the world's tick).
      if (mine.stopped) return;
      if (err.fatal) { clearInterval(worldTick); fail(err); return; }
      console.error(`world: swap failed, the old rooms stay: ${err.message}`);
      world.lastError = err.message; world.failures++;
      backOff();
    } finally {
      if (swapJob === mine) { swapJob = null; world.pending = null; }
    }
  }
  function syncJourney() {
    if (!journey) return null;
    const s = walker.state;
    const [wx, wz] = toWorld(s.x, s.z, world.origin, room.unit);
    const events = journey.state.update(wx, s.y, wz);
    if (events.length) journey.history.push(...events);
    const snap = journey.state.snapshot();
    journey.hud?.render(snap, events, world.pending !== null);
    return snap;
  }

  // about every 0.25 s: the room the body is in, and the window that goes with it
  function tickWorld() {
    const s = walker.state, d = decide({ ...world, unit: room.unit, pendingMembers: world.pending }, s.x, s.z);
    world.current = d.room;
    if (d.act === 'swap' && performance.now() >= world.retryAt) swapTo(d.win);
    else if (d.act === 'cancel') stopSwap();
    syncJourney();
  }
  syncJourney();

  let simTime = 0;
  const frame = (dt) => {
    walker.update(dt);
    if (journey) syncJourney();
    caustics.uniforms.uCausticTime.value = simTime;
    if (mesh.water) { mesh.water.setTime(simTime); if (surfaceView(view) === null && view !== 'no-water') withoutRoomFog(fog, () => mesh.water.renderReflection(scene, camera)); }
    renderMain();
  };
  renderer.shadowMap.needsUpdate = true;
  renderMain(); // builds the shadow map once, before the reflection pass

  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const sync = () => gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  const dbg = gl.getExtension('WEBGL_debug_renderer_info');

  Object.assign(wb, {
    sheet, stage: STAGE, camera, walker, look, apply, applyLater, cancelLater, heavy, bakePending: () => job !== null, ids, loadPreset, setView, setMethod,
    glRenderer: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : 'unknown',
    // render cost per frame, measured back to back with a GPU sync (not capped by the display refresh)
    measure(n = 300, warm = 30) {
      const ts = [];
      for (let i = 0; i < warm + n; i++) {
        const t0 = performance.now(); simTime += 1 / 60; frame(1 / 60); sync();
        if (i >= warm) ts.push(performance.now() - t0);
      }
      ts.sort((a, b) => a - b);
      return { mean: ts.reduce((a, b) => a + b, 0) / ts.length, p99: ts[Math.min(ts.length - 1, Math.ceil(ts.length * 0.99) - 1)], min: ts[0], max: ts[ts.length - 1], n };
    },
    still(t = 4.0) { simTime = t; frame(0); sync(); return renderer.domElement.toDataURL('image/png'); },
  });
  // defined here, not in the object above: Object.assign would copy the value a getter had at that moment
  if (world) {
    wb.world = Object.defineProperties({ tick: tickWorld, gen: world.gen, seed: world.seed, reach: world.reach }, Object.fromEntries(['current', 'members', 'origin', 'swaps', 'lastSwap', 'lastError', 'failures', 'blocked'].map((k) => [k, { get: () => world[k], enumerable: true }])));
    Object.defineProperty(wb.world, 'pending', { get: () => world.pending !== null, enumerable: true });
    Object.defineProperty(wb.world, 'pendingMembers', { get: () => world.pending, enumerable: true });
    Object.defineProperty(wb.world, 'failNextBuild', { set: (v) => { world.failNextBuild = v === 'mid' || v === 'bake' ? v : v ? 'before' : false; }, enumerable: false }); // test hook: the next swap fails: its bake ('bake'), its build before it starts, or ('mid') halfway
    if (!SHOT) worldTick = setInterval(tickWorld, 250);
  }
  if (journey) {
    wb.journey = Object.defineProperties({
      seed: journey.seed,
      gen: journey.gen,
      zones: journey.gen.zones,
      exitTrigger: journey.gen.exitTrigger,
      tick: tickWorld,
      sync: syncJourney,
      snapshot: () => journey.state.snapshot(),
      worldPos: () => {
        const s = walker.state;
        const [wx, wz] = toWorld(s.x, s.z, world.origin, room.unit);
        return [wx, s.y, wz];
      },
    }, {
      state: { get: () => journey.state.snapshot(), enumerable: true },
      events: { get: () => [...journey.history], enumerable: true },
      cacheSize: { get: () => journeyBakeCache.size, enumerable: true },
    });
  }
  wb.memory = () => ({ ...renderer.info.memory, programs: renderer.info.programs?.length ?? 0 });
  Object.defineProperties(wb, { room: { get: () => room }, vertices: { get: () => mesh.vertices }, view: { get: () => view }, method: { get: () => method }, lampStats: { get: () => lampStats } });
  wb.ready = true;

  if (!SHOT) {
    const fit = () => {
      size.x = innerWidth; size.y = innerHeight; // a later rebuild of the water reads this
      renderer.setSize(size.x, size.y); camera.aspect = size.x / size.y; camera.updateProjectionMatrix();
      mesh.corner?.resize(size.x, size.y); mesh.water?.resize(size.x, size.y);
    };
    addEventListener('resize', fit);
    fit(); // the window may have changed while the room was loading; registered before the panel loads for the same reason
    let last = performance.now();
    const stats = createStats();
    if (q.has('panel')) {
      // The panel gets only these hooks: it knows no key, preset id or room id (W-02).
      const walkWanted = at('final');
      const { createPanel } = await import('./panel.js');
      panel = await createPanel({
        look, ids, apply, applyLater, cancelLater, heavy, fits, loadPreset,
        listPresets: () => getJSON('/presets.json'),
        // the user keeps methods 1 and 2 (2026-12-10); the method the page started with stays selectable
        choices: [{ kind: 'light', label: 'light method', get: () => method, set: setMethod, options: [...new Set([method, 'm1', 'm2'])].map((id) => [id, { legacy: 'legacy', m1: '1 (live lamps)', m2: '2 (light texture)', m3: '3 (all live)' }[id]]) }],
        diag: { stats: stats.visible, ...(at('final') ? { view } : {}) }, onDiag: (key, v) => { if (key === 'stats') stats.setVisible(v); else if (key === 'view') setView(v); },
        legend: Object.entries(FACE_COLORS),
        setActive: (on) => { if (walkWanted) (on ? walker.enable() : walker.disable()); },
      });
    }
    const loop = (now) => { stats.tick(now); const dt = Math.max(0, Math.min(0.1, (now - last) / 1000)); last = now; /* the first frame after a long load can carry a time stamp older than `last` */ simTime += dt; frame(dt); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
    const help = document.createElement('div');
    help.style.cssText = 'position:fixed;left:8px;bottom:8px;color:#fff;background:#0008;padding:4px 8px;font:12px sans-serif';
    help.textContent = ('ontouchstart' in window) ? 'touch: left half = walk (drag), right half = look (drag)' : 'drag with the left button to look (or click to lock the mouse, Esc to free it); W A S D to walk';
    document.body.append(help);
  }
}

boot().catch(fail);
