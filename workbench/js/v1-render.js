// Workbench playable mode: v1 continuous-region World (clean terrain, no scatter pillars)
// rendered with workbench tiles/grout, planar reflection water, lighting, fog, and finish pass.
// Reuses original v1 chunkmesh geometry, streaming, Player/Input collision, items, facilities, slides, and landmarks.
import * as THREE from 'three';
import { createTileMaterial, patchGrout } from './kit/tile.js';
import { createFinish } from './kit/finish.js';
import { createRoomFog, applyRoomFog } from './kit/fog.js';
import { CAUSTIC_MEAN } from './kit/caustics.js';
import { fillDefaults, checkPreset } from './params.js';
import { createStats } from './stats.js';
import { createV1WaterSystem } from './v1-water.js';
import { loadPipes, addPipes } from './v1-landmarks.js';

import { World, SPAWN, ZONE_NAMES, ZONE_COLORS, EXIT_COLOR } from '/v1js/world.js';
import { CHUNK, FLOOR, WALL, SHALLOW, DEEP, LEVEL_H, FORM_CYL } from '/v1js/tiles.js';
import { buildChunkSteps, SURF_FLOOR, SURF_WALL, SURF_CEIL, SURF_POOL, SURF_METAL, SURF_TUBE, SURF_BOARD } from '/v1js/chunkmesh.js';
import { Player } from '/v1js/player.js';
import { Input } from '/v1js/input.js';
import { ItemSet } from '/v1js/items.js';
import { JUMP_TARGETS } from '/v1js/jump.js';
import { makeRippleTexture, makeBeamTexture, makeGlowTexture, makeSignAtlas } from '/v1js/textures.js';
import { guideKey, staleGuideChunks, floorVisible } from '/v1js/guides.js';
import { tensionTarget } from '/v1js/atmosphere.js';
import { MEGA_FOG } from '/v1js/mega.js';
import { AudioSys } from '/v1js/audio.js';
import { loadGame, saveGame, clearGame, loadSettings, saveSettings } from '/v1js/save.js';
import { Quality, QUALITY_LEVELS } from '/v1js/quality.js';
import { mountV1UI } from './v1-ui.js';
import { WetScreen } from '/v1js/wet.js';
import { Presence } from '/v1js/presence.js';
import { lightAt, lampFloods } from '/v1js/lighting.js';
import { buildGuidePath, sampleGuideBeads, GUIDE_MAX_BEADS, GUIDE_REFRESH_SEC } from '/v1js/path-guide.js';
import { patchOf, PATCH } from '/v1js/levelmap.js';

const DEFAULT_SEED = 28;
const STREAM_RADIUS = 4;
const BUILD_BUDGET_MS = 3;
const POINT_POOL = 4;
const EXIT_RADIUS = 1.4;
const SAVE_NS = 'v1render';
const END_FADE = 2.0;
// The colour the whole view leans to in each landmark zone, taken from the cream-sun, sunset-glow,
// teal-glow and night-blue-lamps light presets.
const ZONE_VIEW_TINT = [[1.0, 0.97, 0.9], [1.0, 0.72, 0.6], [0.6, 0.95, 0.9], [0.7, 0.85, 1.0]];
// Ceiling height over the region floor (m), in long straight bands. stepFreq 0 to 100 sets how often the height steps;
// 0 gives one flat height, halfway between min and max. Landmarks and special rooms keep their own ceilings.
const CEIL_NORMAL = { min: 3, max: 8, stepFreq: 100 };
const CEIL_B1 = { min: 2.2, max: 3, stepFreq: 100 };
// more stair rooms (with their slides) and more basement than default v1; nothing inside a region changes
const MORE_HEIGHT = { stairShare: 0.2, levelShare: 0.9, b1Share: 0.75 };
const FOG_GREY = 0.22, FOG_DARK = 0;   // fog colour for lit halls / dark zones; it only darkens, and the finish pass lifts it on screen
const TOY_COLORS = [0xe8463a, 0xf2c230, 0x3aa0e8, 0x46c06a];
const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping };

// Reference base colours used by js/chunkmesh.js so we can recover its baked light field cleanly.
const V1_REF = {
  [SURF_FLOOR]: [1, 0.985, 0.955],
  [SURF_WALL]: [0.85, 0.86, 0.86],
  [SURF_CEIL]: [0.74, 0.77, 0.79],
  [SURF_POOL]: [0.52, 0.78, 0.94],
};
const ZONE_TINT_INV = [[1.06, 1.05, 1.0], [1.04, 1.0, 0.92], [0.7, 0.88, 0.85], [0.3, 0.34, 0.45]];

const getJSON = async (u) => {
  const embedded = globalThis.__DEEPEND_ASSETS__?.json;
  if (embedded && Object.hasOwn(embedded, u)) return JSON.parse(JSON.stringify(embedded[u]));
  const r = await fetch(u);
  if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`);
  return r.json();
};
const linRGB = (c) => { const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return [k.r, k.g, k.b]; };
const srgbToLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function parseSeed(raw) {
  if (raw === null || raw === '') return DEFAULT_SEED;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new Error(`v1render seed must be an integer 1..2147483647, got "${raw}"`);
  return n;
}

// Resolve workbench linear finishes for v1 surface classes.
function resolveV1Finishes(matP) {
  const base = (rgb, tileSize = matP.tileSize, groutWidth = matP.groutWidth, groutColor = matP.groutColor, tileVar = 0.16) => ({
    colour: linRGB(rgb),
    tileSize,
    groutWidth,
    groutColour: linRGB(groutColor),
    tileVar,
  });
  const floorFinish = base(matP.floor, matP.tileSize, matP.groutWidth, matP.groutColor, 0.14);
  return {
    [SURF_FLOOR]: floorFinish,
    [SURF_WALL]: base(matP.wall, matP.tileSize, matP.groutWidth, matP.groutColor, 0.16),
    [SURF_CEIL]: base(matP.ceiling, Math.max(0.45, matP.tileSize * 2), matP.groutWidth * 0.8, matP.groutColor, 0.08),
    // Keep SURF_POOL classification for water shading/caustics, using the floor tile finish.
    [SURF_POOL]: floorFinish,
  };
}

// Convert v1 chunkmesh static BufferGeometry into a PBR workbench-tiled BufferGeometry.
function adaptStaticGeometry(geo, L, finishes, lightP) {
  geo.computeVertexNormals();
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  const uv = geo.attributes.uv;
  const col = geo.attributes.color;
  const cls = geo.attributes.surfaceClass;
  const n = pos.count;

  // Repair zero/degenerate normals on quads where a sloped edge meets a floor (e.g., stair sides).
  for (let q = 0; q + 3 < n; q += 4) {
    let gx = 0, gy = 1, gz = 0, found = false;
    for (let k = 0; k < 4; k++) {
      const ix = q + k, nx = nor.getX(ix), ny = nor.getY(ix), nz = nor.getZ(ix);
      if (nx * nx + ny * ny + nz * nz > 0.25) { gx = nx; gy = ny; gz = nz; found = true; break; }
    }
    if (!found) continue;
    for (let k = 0; k < 4; k++) {
      const ix = q + k, nx = nor.getX(ix), ny = nor.getY(ix), nz = nor.getZ(ix);
      if (nx * nx + ny * ny + nz * nz <= 0.25) nor.setXYZ(ix, gx, gy, gz);
    }
  }
  nor.needsUpdate = true;

  const nextCol = new Float32Array(n * 3);
  const nextUv = new Float32Array(n * 2);
  const aInd = new Float32Array(n * 3);
  const aGrout = new Float32Array(n);
  const aGroutCol = new Float32Array(n * 3);
  const aTileVar = new Float32Array(n);
  const aTileSeed = new Float32Array(n);

  const zt = L.zone >= 0 ? ZONE_TINT_INV[L.zone] : [1, 1, 1];
  const zoneAtmosphere = L.zone === 3 ? [0.68, 0.78, 0.94] : L.zone === 2 ? [0.76, 0.94, 0.9] : L.zone === 0 ? [1.03, 1.0, 0.94] : [1, 1, 1];
  const coldTint = L.cold ? [0.74, 0.92, 1.06] : [1, 1, 1];
  const gain = 0.44 * clamp(lightP.bounceGain, 0.25, 3.0);
  const floorMin = L.zone === 3 ? 0.28 : L.cold ? 0.28 : 0.16;
  const amb = Math.max(0.04, lightP.ambientFloor);

  for (let i = 0; i < n; i++) {
    const tag = cls ? Math.round(cls.getX(i)) : SURF_WALL;
    const cr = col.getX(i), cg = col.getY(i), cb = col.getZ(i);
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);

    if (tag === SURF_METAL || tag === SURF_TUBE || tag === SURF_BOARD) {
      // Untiled prop (railing, ladder, bars, slide tube): keep vibrant colour, no grout.
      const boost = tag === SURF_TUBE ? 1.05 : 1.0;
      nextCol[i * 3] = srgbToLin(clamp(cr * boost, 0, 1));
      nextCol[i * 3 + 1] = srgbToLin(clamp(cg * boost, 0, 1));
      nextCol[i * 3 + 2] = srgbToLin(clamp(cb * boost, 0, 1));
      nextUv[i * 2] = 0.5; nextUv[i * 2 + 1] = 0.5;
      aGrout[i] = 0;
      aGroutCol[i * 3] = 1; aGroutCol[i * 3 + 1] = 1; aGroutCol[i * 3 + 2] = 1;
      aTileVar[i] = 0; aTileSeed[i] = 0;
      const indP = (tag === SURF_TUBE ? 0.52 : 0.44) * gain + amb;
      aInd[i * 3] = indP * coldTint[0]; aInd[i * 3 + 1] = indP * coldTint[1]; aInd[i * 3 + 2] = indP * coldTint[2];
      continue;
    }

    const fin = finishes[tag] || finishes[SURF_WALL];
    const ref = V1_REF[tag] || V1_REF[SURF_WALL];
    // Recover v1 baked light intensity (un-multiplying v1 reference base and zone tint).
    const lr = cr / Math.max(0.08, ref[0] * zt[0]);
    const lg = cg / Math.max(0.08, ref[1] * zt[1]);
    const lb = cb / Math.max(0.08, ref[2] * zt[2]);
    // Preserve sculpted bright/shadow contrast while lifting deep darks so B1/Zone 4 stay readable.
    const lift = (v) => clamp(floorMin + (1 - floorMin) * Math.pow(clamp(v, 0, 2.0), 1.15), floorMin, 1.8);
    const ir = lift(lr) * gain * zoneAtmosphere[0] * coldTint[0] + amb;
    const ig = lift(lg) * gain * zoneAtmosphere[1] * coldTint[1] + amb;
    const ib = lift(lb) * gain * zoneAtmosphere[2] * coldTint[2] + amb;

    // Gentle directional shading across ceiling/wall/floor for crisp depth readability.
    const shadeK = ny < -0.5 ? 0.82 : ny > 0.5 ? 1.0 : 0.94;
    nextCol[i * 3] = fin.colour[0];
    nextCol[i * 3 + 1] = fin.colour[1];
    nextCol[i * 3 + 2] = fin.colour[2];
    aInd[i * 3] = ir * shadeK;
    aInd[i * 3 + 1] = ig * shadeK;
    aInd[i * 3 + 2] = ib * shadeK;

    const inv = 1 / fin.tileSize;
    nextUv[i * 2] = uv.getX(i) * inv;
    nextUv[i * 2 + 1] = uv.getY(i) * inv;
    aGrout[i] = fin.groutWidth * inv;
    aGroutCol[i * 3] = fin.groutColour[0];
    aGroutCol[i * 3 + 1] = fin.groutColour[1];
    aGroutCol[i * 3 + 2] = fin.groutColour[2];
    aTileVar[i] = fin.tileVar;

    // Stable per-plane seed for tile shade variation (mirrors workbench finishes.js planeSeed).
    const px = pos.getX(i), py = pos.getY(i), pz = pos.getZ(i);
    let seed = 0;
    if (Math.abs(ny) > 0.95) seed = (Math.imul(Math.round(py * 100), 0x9e3779b1) ^ 0x85ebca6b) & 0xffffff;
    else if (Math.abs(nx) > 0.95) seed = Math.imul(Math.round(px * 100), 0x9e3779b1) & 0xffffff;
    else if (Math.abs(nz) > 0.95) seed = (Math.imul(Math.round(pz * 100), 0x9e3779b1) ^ 0xc2b2ae35) & 0xffffff;
    aTileSeed[i] = seed;
  }

  geo.setAttribute('color', new THREE.BufferAttribute(nextCol, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(nextUv, 2));
  geo.setAttribute('aInd', new THREE.BufferAttribute(aInd, 3));
  geo.setAttribute('aGrout', new THREE.BufferAttribute(aGrout, 1));
  geo.setAttribute('aGroutCol', new THREE.BufferAttribute(aGroutCol, 3));
  geo.setAttribute('aTileVar', new THREE.BufferAttribute(aTileVar, 1));
  geo.setAttribute('aTileSeed', new THREE.BufferAttribute(aTileSeed, 1));
  return geo;
}

// Match random wall signs/graffiti brightness to adaptStaticGeometry so distant decals never glow through fog.
function adaptSignGeometry(geo, L, lightP) {
  const col = geo.attributes.color;
  const zoneAtmosphere = L.zone === 3 ? [0.68, 0.78, 0.94] : L.zone === 2 ? [0.76, 0.94, 0.9] : L.zone === 0 ? [1.03, 1.0, 0.94] : [1, 1, 1];
  const coldTint = L.cold ? [0.74, 0.92, 1.06] : [1, 1, 1];
  const gain = 0.44 * clamp(lightP.bounceGain, 0.25, 3.0);
  const floorMin = L.zone === 3 ? 0.28 : L.cold ? 0.28 : 0.16;
  const amb = Math.max(0.04, lightP.ambientFloor);
  const lift = (v) => clamp(floorMin + (1 - floorMin) * Math.pow(clamp(v, 0, 2.0), 1.15), floorMin, 1.8);
  for (let i = 0; i < col.count; i++) {
    const r = lift(col.getX(i)) * gain * zoneAtmosphere[0] * coldTint[0] + amb;
    const g = lift(col.getY(i)) * gain * zoneAtmosphere[1] * coldTint[1] + amb;
    const b = lift(col.getZ(i)) * gain * zoneAtmosphere[2] * coldTint[2] + amb;
    col.setXYZ(i, r * 0.94, g * 0.94, b * 0.94);
  }
  col.needsUpdate = true;
}

function makeSignMaterial(atlas, fog, atmos) {
  const mat = new THREE.MeshBasicMaterial({
    map: atlas,
    vertexColors: true,
    alphaTest: 0.5,
    side: THREE.FrontSide,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: -2,
    polygonOffsetUnits: -4,
  });
  mat.onBeforeCompile = (sh) => {
    Object.assign(sh.uniforms, atmos);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uAtmosMul;')
      .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uAtmosMul;');
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
  };
  mat.customProgramCacheKey = () => `v1r-sign|fog:${fog ? fog.mode : 'none'}`;
  return mat;
}

function makeWorkbenchStaticMaterial(matP, waterP, fog, causticTime, atmos) {
  const tile = createTileMaterial(matP, true);
  tile.defines.TILE_VAR = '';
  const causticUniforms = {
    uV1CausTime: causticTime,
    uV1CausAmt: { value: Math.max(0.28, waterP.caustics || 0) },
    uV1CausScale: { value: waterP.causticScale || 0.9 },
    uV1CausSpeed: { value: waterP.causticSpeed || 0.35 },
    uV1CausFade: { value: waterP.causticFade || 2.5 },
    uV1CausMean: { value: CAUSTIC_MEAN },
  };
  tile.userData.causticUniforms = causticUniforms;
  tile.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aInd;
attribute float wetDepth;
attribute float surfaceClass;
flat varying float vSurface;
varying vec3 vInd;
varying float vWetD;
varying vec3 vWpos;
varying vec3 vWNorm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vInd = aInd;
vWNorm = normalize(mat3(modelMatrix) * objectNormal);
vWetD = wetDepth;
vSurface = surfaceClass;
vWpos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vInd;
varying float vWetD;
flat varying float vSurface;
varying vec3 vWpos;
varying vec3 vWNorm;
uniform float uV1CausTime, uV1CausAmt, uV1CausScale, uV1CausSpeed, uV1CausFade, uV1CausMean;
uniform vec3 uAtmosMul;
vec2 v1cHash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float v1cLayer(vec2 x, float ph) {
  vec2 n = floor(x), f = fract(x); float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 o = 0.5 + 0.35 * sin(ph + 6.2831853 * v1cHash2(n + g)); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  float v = 1.0 - smoothstep(0.0, 0.18, sqrt(d2) - sqrt(d1)); return v * v * v;
}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
// Matte aggregate on the diving board. Fade the grains before they become subpixel.
if (vSurface == ${SURF_BOARD}.0 && vWNorm.y > 0.9) {
  vec2 p = vWpos.xz * 95.0;
  vec3 h = fract(floor(p).xyx * vec3(0.1031, 0.1030, 0.0973));
  h += dot(h, h.yzx + 33.33);
  float grain = fract((h.x + h.y) * h.z) - 0.5;
  float coverage = 1.0 - smoothstep(0.35, 1.5, length(fwidth(p)));
  diffuseColor.rgb *= 1.0 + 0.32 * grain * coverage;
  roughnessFactor = 0.86;
}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
vec3 indLit = diffuseColor.rgb * vInd;
// Caustics belong on submerged, level surfaces only; on walls they smear into a stretched cyan band (A11).
if (vWetD > 0.0 && abs(vWNorm.y) >= 0.45 && uV1CausAmt > 0.001) {
  float tt = uV1CausTime * uV1CausSpeed;
  vec2 q = vWpos.xz / max(uV1CausScale, 0.15);
  float c = 0.5 * (v1cLayer(q + vec2(0.31, 0.17) * tt, tt * 1.7) + v1cLayer(q / 0.73 + vec2(-0.23, 0.29) * tt, tt * 1.3 + 2.0));
  float fade = smoothstep(0.0, 0.08, vWetD) * exp(-vWetD / max(uV1CausFade, 0.2));
  indLit += diffuseColor.rgb * vec3(0.45, 0.85, 0.95) * (c / uV1CausMean) * 0.18 * uV1CausAmt * fade;
}
reflectedLight.indirectDiffuse += indLit;
reflectedLight.directDiffuse *= uAtmosMul;
reflectedLight.indirectDiffuse *= uAtmosMul;`);
    Object.assign(sh.uniforms, causticUniforms, atmos);
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
    patchGrout(sh, matP.bump);
  };
  tile.customProgramCacheKey = () => `v1r-tile|bump:${matP.bump.toFixed(2)}|fog:${fog ? fog.mode : 'none'}`;
  return tile;
}

function toyGeometry(kind, color) {
  const base = new THREE.Color(TOY_COLORS[color]), white = new THREE.Color(0xf4f2ea), faded = kind === 'ring';
  let g;
  if (kind === 'ring' || kind === 'swim') g = new THREE.TorusGeometry(0.34, 0.12, 6, 16).rotateX(Math.PI / 2);
  else if (kind === 'board') g = new THREE.BoxGeometry(0.4, 0.05, 0.62);
  else g = new THREE.SphereGeometry(0.2, 10, 8).translate(0, 0.1, 0);
  g = g.toNonIndexed();
  const p = g.attributes.position, col = [];
  for (let i = 0; i < p.count; i += 3) {
    const x = (p.getX(i) + p.getX(i + 1) + p.getX(i + 2)) / 3;
    const y = (p.getY(i) + p.getY(i + 1) + p.getY(i + 2)) / 3;
    const z = (p.getZ(i) + p.getZ(i + 1) + p.getZ(i + 2)) / 3;
    const a = Math.atan2(z, x);
    const stripe = kind === 'board' ? Math.abs(z) > 0.2 : Math.floor((a + Math.PI) / (Math.PI / 2)) % 2 === 0;
    const c = faded
      ? (stripe ? white : base).clone().lerp(white, 0.45).multiplyScalar(0.65 + 0.3 * Math.max(0, y / 0.2))
      : (stripe ? white : base).clone().multiplyScalar(0.72 + 0.28 * Math.max(0, y / 0.2));
    for (let k = 0; k < 3; k++) col.push(c.r, c.g, c.b);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

// Streaming chunk manager for v1-render: uses v1 chunkmesh geometry adapted to workbench PBR tiles + planar water.
class V1RenderChunkManager {
  constructor(scene, mats, ctxFn, waterSys, getFinishes, getLight) {
    this.scene = scene;
    this.mats = mats;
    this.ctxFn = ctxFn;
    this.waterSys = waterSys;
    this.getFinishes = getFinishes;
    this.getLight = getLight;
    this.loaded = new Map();
    this.queue = [];
    this.stale = [];
    this.job = null;
    this.world = null;
    this.pcx = NaN; this.pcz = NaN; this.radius = -1;
    this.playerLv = 0;
    this.toys = {};
  }

  setWorld(world) {
    for (const c of this.loaded.values()) this.dispose(c);
    this.loaded.clear();
    this.waterSys.clear();
    this.queue = [];
    this.stale = [];
    this.job = null;
    this.world = world;
    this.pcx = NaN;
  }

  dispose(c) {
    this.scene.remove(c.group);
    this.waterSys.removeChunk(`${c.cx},${c.cz}`);
    for (const m of c.group.children) if (!m.userData.shared) m.geometry.dispose();
  }

  rebuildAllStatic() {
    for (const c of this.loaded.values()) this.stale.push(c);
  }

  get count() { return this.loaded.size; }

  update(px, pz, radius, budget = BUILD_BUDGET_MS) {
    const pcx = Math.floor(px / CHUNK), pcz = Math.floor(pz / CHUNK);
    if (pcx !== this.pcx || pcz !== this.pcz || radius !== this.radius) {
      this.pcx = pcx; this.pcz = pcz; this.radius = radius;
      const r2 = (radius + 0.5) ** 2, keep2 = (radius + 1.5) ** 2;
      for (const [k, c] of this.loaded) {
        const d2 = (c.cx - pcx) ** 2 + (c.cz - pcz) ** 2;
        if (d2 > keep2) { this.dispose(c); this.loaded.delete(k); }
        else c.group.visible = d2 <= r2 && floorVisible(c.layout.lv, this.playerLv);
      }
      if (this.job && (this.job.cx - pcx) ** 2 + (this.job.cz - pcz) ** 2 > keep2) this.job = null;
      this.queue = [];
      for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
        const d2 = dx * dx + dz * dz;
        const k = `${pcx + dx},${pcz + dz}`;
        if (d2 <= r2 && !this.loaded.has(k) && !(this.job && this.job.cx === pcx + dx && this.job.cz === pcz + dz)) this.queue.push([d2, pcx + dx, pcz + dz]);
      }
      this.queue.sort((a, b) => b[0] - a[0]);
    }
    if (!budget) return;
    let generated = false;
    if (!this.job && this.queue.length) {
      const [, cx, cz] = this.queue[this.queue.length - 1];
      if (this.generateOne(cx, cz)) generated = true;
      else { this.queue.pop(); this.start(cx, cz); }
    }
    if (!this.job && !generated && !this.queue.length && this.stale.length) {
      this.stale.sort((a, b) => ((b.cx - pcx) ** 2 + (b.cz - pcz) ** 2) - ((a.cx - pcx) ** 2 + (a.cz - pcz) ** 2));
      const c = this.stale.pop();
      if (this.loaded.get(`${c.cx},${c.cz}`) === c) this.start(c.cx, c.cz, c.ceil, c);
    }
    if (this.job) this.advance(budget);
  }

  generateOne(cx, cz) {
    for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
      if (this.world.hasLayout(cx + dx, cz + dz)) continue;
      if (!this.world.prepare(cx + dx, cz + dz)) this.world.layout(cx + dx, cz + dz);
      return true;
    }
    return false;
  }

  refreshGuides() {
    this.stale = staleGuideChunks(this.loaded.values(), this.ctxFn);
  }

  setLevel(lv) {
    if (lv === this.playerLv) return;
    this.playerLv = lv;
    for (const c of this.loaded.values()) c.group.visible = ((c.cx - this.pcx) ** 2 + (c.cz - this.pcz) ** 2 <= (this.radius + 0.5) ** 2) && floorVisible(c.layout.lv, lv);
  }

  start(cx, cz, keepCeil, replace) {
    const L = this.world.layout(cx, cz);
    const ctx = { ...this.ctxFn(cx, cz, L), rich: true };
    if (keepCeil !== undefined) ctx.ceil = keepCeil;
    this.job = { cx, cz, L, ctx, replace, steps: buildChunkSteps(this.world, L, ctx) };
  }

  advance(budget) {
    const j = this.job, end = performance.now() + budget;
    let r;
    do r = j.steps.next(); while (!r.done && performance.now() < end);
    if (!r.done) return false;
    this.job = null;
    this.finish(j, r.value);
    return true;
  }

  finish({ cx, cz, L, ctx, replace }, geo) {
    const k = `${cx},${cz}`;
    if (replace) {
      if (this.loaded.get(k) !== replace) return;
      this.dispose(replace);
    }
    const group = new THREE.Group();
    if (geo.static) {
      adaptStaticGeometry(geo.static, L, this.getFinishes(), this.getLight());
      const m = new THREE.Mesh(geo.static, this.mats.static);
      m.receiveShadow = true;
      group.add(m);
    }
    if (geo.lamps) group.add(new THREE.Mesh(geo.lamps, this.mats.lamp));
    if (geo.signs) {
      adaptSignGeometry(geo.signs, L, this.getLight());
      const sm = new THREE.Mesh(geo.signs, this.mats.sign);
      group.add(sm);
    }
    if (geo.abyss) group.add(new THREE.Mesh(geo.abyss, this.mats.abyss));
    if (geo.water) { const m = new THREE.Mesh(geo.water, this.mats.wetOverlay); m.renderOrder = 2; group.add(m); }
    if (geo.sun) { const m = new THREE.Mesh(geo.sun, this.mats.sun); m.renderOrder = 6; group.add(m); }
    for (const m of group.children) m.matrixAutoUpdate = false;
    if (L.zone === 3) this.addPilot(group, L);   // after the freeze: it has a position of its own
    addPipes(this, group, L, ctx.ceil);
    const toys = geo.floaters.map((f) => {
      const tk = f.kind + f.color;
      this.toys[tk] ||= toyGeometry(f.kind, f.color);
      const m = new THREE.Mesh(this.toys[tk], this.mats.litProp(this.mats.prop, this.mats.lightLevel(f.x, f.z)));
      m.userData = { shared: true, f };
      m.position.set(f.x, f.y, f.z);
      group.add(m);
      return m;
    });
    group.matrixAutoUpdate = false;
    this.scene.add(group);
    const vis = replace ? replace.group.visible : floorVisible(L.lv, this.playerLv);
    group.visible = vis;
    this.waterSys.setChunk(k, this.world, L);

    // Collect world-space light anchor points for nearby dynamic point lights.
    const lampAnchors = [];
    for (const l of L.lamps) {
      const lx = L.ox + l.x + l.w / 2, lz = L.oz + l.z + l.d / 2;
      const ly = (l.y !== undefined ? l.y : (ctx.ceil + L.baseY) - 0.15);
      lampAnchors.push({ x: lx, y: ly, z: lz, k: l.k });
    }
    for (const s of L.suns) {
      if (s.own === false) continue;
      lampAnchors.push({ x: s.wx, y: (ctx.ceil + L.baseY) - 0.25, z: s.wz, k: 1 });
    }

    this.loaded.set(k, {
      cx, cz, group, layout: L, ceil: ctx.ceil, toys, lampAnchors,
      guideZone: ctx.guide && geo.guide ? ctx.guide.zone : null, guideKey: guideKey(ctx.guide),
    });
  }

  animate(t) {
    for (const c of this.loaded.values()) {
      if (!c.group.visible) continue;
      for (const m of c.toys) {
        const f = m.userData.f, a = t * 0.12 + f.phase;
        m.position.set(f.x + Math.cos(a) * 0.18, f.y + 0.02 + Math.sin(t * 1.4 + f.phase) * 0.025, f.z + Math.sin(a) * 0.18);
        m.rotation.set(Math.sin(t * 0.9 + f.phase) * 0.06, f.phase + t * 0.07, Math.cos(t * 1.1 + f.phase) * 0.06);
      }
    }
  }

  // One small positioning lamp per black-pool chunk, on a pier side that faces the middle of the pool.
  addPilot(group, L) {
    const pilot = this.pilot;
    if (!pilot) return;
    for (let i = 0; i < L.tiles.length; i++) {
      const x = i % CHUNK, z = Math.floor(i / CHUNK);
      if (L.tiles[i] !== WALL || L.form[i] & FORM_CYL || L.low[i] || !x || !z || x === CHUNK - 1 || z === CHUNK - 1) continue;
      const sides = [CHUNK, -CHUNK, 1, -1];
      if (sides.some((d) => L.tiles[i + d] === WALL)) continue;   // isolated square piers only
      for (const d of sides) {
        const j = i + d;
        if (L.tiles[j] !== DEEP || L.low[j] || L.form[j]) continue;
        const dx = Math.abs(d) === 1 ? d : 0, dz = dx ? 0 : Math.sign(d);
        const wx = L.ox + x + 0.5 + dx * 0.5, wz = L.oz + z + 0.5 + dz * 0.5;
        if (dz !== Math.sign(this.world.zones[3].z - wz)) continue;
        const g = new THREE.SphereGeometry(pilot.size, 12, 8);
        g.setAttribute('color', new THREE.Float32BufferAttribute(Array(g.attributes.position.count).fill(pilot.rgb).flat(), 3));
        const m = new THREE.Mesh(g, this.mats.pilot);
        m.position.set(wx, L.baseY + pilot.y, wz);
        group.add(m);
        return;
      }
    }
  }

  flush(px, pz, radius) {
    this.update(px, pz, radius, 0);
    while (this.queue.length || this.job) this.update(px, pz, radius, Infinity);
  }
}

// Find a representative spot in a normal continuous region (clean pool or regular pillar hall),
// a 2-floor stair room, or B1 basement for quick inspection.
function findRegionSpot(world, canStand, matchFn) {
  for (let rr = 1; rr <= 12; rr++) {
    for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) !== rr) continue;
      const L = world.layout(dx, dz);
      if (!matchFn(L)) continue;
      const cx = L.ox + 8, cz = L.oz + 8;
      for (let r = 0; r <= 7; r++) for (let z = 1; z < 15; z++) for (let x = 1; x < 15; x++) {
        if (Math.max(Math.abs(x - 8), Math.abs(z - 8)) !== r) continue;
        const wx = L.ox + x, wz = L.oz + z;
        const t = L.tiles[z * 16 + x];
        if (t !== FLOOR && t !== SHALLOW) continue;
        const h = L.h[z * 16 + x];
        if (canStand(wx + 0.5, wz + 0.5, h)) {
          return { x: wx + 0.5, z: wz + 0.5, h, yaw: Math.atan2(-(cx - wx - 0.5), -(cz - wz - 0.5)) };
        }
      }
    }
  }
  return null;
}

function createV1HUD(seed, targets, onJump) {
  const style = document.createElement('style');
  style.textContent = `
    .v1r-hud { position:fixed; left:50%; top:10px; transform:translateX(-50%); z-index:9;
      display:flex; align-items:center; gap:10px; padding:7px 14px; border-radius:20px;
      background:rgba(15,19,22,0.82); color:#f2f6f6; backdrop-filter:blur(10px);
      border:1px solid rgba(255,255,255,0.16); font:500 13px/1.3 system-ui,sans-serif;
      max-width:calc(100vw - 140px); pointer-events:none; }
    .v1r-tag { font:600 12px/1 ui-monospace,monospace; color:#95e4df; white-space:nowrap; }
    .v1r-loc { white-space:nowrap; overflow:hidden; text-overflow:ellipsis; }
    .v1r-dots { display:inline-flex; gap:5px; align-items:center; }
    .v1r-dot { width:8px; height:8px; border-radius:50%; background:rgba(255,255,255,0.22); }
    .v1r-dot.done { background:#95e4df; }
    .v1r-dot.now { box-shadow:0 0 0 2px rgba(149,228,223,0.55); }
    .v1r-jump { position:fixed; left:8px; top:48px; z-index:9; display:flex; flex-direction:column; gap:4px;
      padding:8px; border-radius:10px; background:rgba(15,19,22,0.82); border:1px solid rgba(255,255,255,0.16);
      backdrop-filter:blur(10px); font:500 12px/1.2 system-ui,sans-serif; color:#e6f0ef; max-height:calc(100vh - 110px); overflow-y:auto; }
    .v1r-jump.collapsed .v1r-jlist { display:none; }
    .v1r-jhead { display:flex; align-items:center; justify-content:space-between; gap:8px; background:none; border:0;
      color:#95e4df; font:600 12px/1 system-ui,sans-serif; cursor:pointer; padding:2px 4px; text-align:left; }
    .v1r-jlist { display:flex; flex-direction:column; gap:4px; margin-top:4px; }
    .v1r-jbtn { display:flex; align-items:center; justify-content:space-between; gap:8px; padding:5px 8px; border-radius:6px;
      border:1px solid rgba(255,255,255,0.14); background:rgba(255,255,255,0.06); color:#eef5f4; cursor:pointer; text-align:left; font:inherit; }
    .v1r-jbtn:hover, .v1r-jbtn:focus-visible { background:rgba(149,228,223,0.2); border-color:#95e4df; outline:none; }
    .v1r-jbtn kbd { font:11px ui-monospace,monospace; color:#95e4df; opacity:.85; }
    .v1r-toast { position:fixed; left:50%; top:56px; transform:translateX(-50%); z-index:9;
      padding:8px 16px; border-radius:14px; background:rgba(15,19,22,0.88); color:#fff;
      border:1px solid rgba(149,228,223,0.4); font:600 14px/1.3 system-ui,sans-serif;
      opacity:0; pointer-events:none; transition:opacity .25s ease; }
    .v1r-toast.show { opacity:1; }
    .v1r-help { position:fixed; left:8px; bottom:8px; z-index:8; color:#fff; background:#0009; padding:5px 10px;
      border-radius:6px; font:12px/1.3 system-ui,sans-serif; pointer-events:none; }
  `;
  document.head.append(style);

  const hud = document.createElement('div');
  hud.className = 'v1r-hud';
  const tagEl = document.createElement('span'); tagEl.className = 'v1r-tag'; tagEl.textContent = `v1render #${seed} · 1F`;
  const locEl = document.createElement('span'); locEl.className = 'v1r-loc'; locEl.textContent = '起點';
  const dotsEl = document.createElement('span'); dotsEl.className = 'v1r-dots';
  const dots = ZONE_NAMES.map((name) => {
    const d = document.createElement('span'); d.className = 'v1r-dot'; d.title = name; dotsEl.append(d); return d;
  });
  const itemEl = document.createElement('span'); itemEl.className = 'v1r-tag'; itemEl.textContent = '0/12';
  hud.append(tagEl, locEl, dotsEl, itemEl);

  const jumpBox = document.createElement('aside');
  jumpBox.className = 'v1r-jump';
  jumpBox.setAttribute('aria-label', '快速直達傳送');
  const headBtn = document.createElement('button');
  headBtn.type = 'button';
  headBtn.className = 'v1r-jhead';
  headBtn.textContent = '直達核對 ▾';
  headBtn.addEventListener('click', () => {
    const c = jumpBox.classList.toggle('collapsed');
    headBtn.textContent = c ? '直達核對 ▸' : '直達核對 ▾';
  });
  const list = document.createElement('div');
  list.className = 'v1r-jlist';
  for (const t of targets) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'v1r-jbtn';
    b.dataset.jump = t.id;
    const span = document.createElement('span'); span.textContent = t.label;
    b.append(span);
    if (t.key) { const k = document.createElement('kbd'); k.textContent = t.key; b.append(k); }
    b.addEventListener('click', () => onJump(t.id));
    list.append(b);
  }
  jumpBox.append(headBtn, list);

  const toast = document.createElement('div');
  toast.className = 'v1r-toast';
  let timer = null;
  const showToast = (msg) => {
    if (timer) clearTimeout(timer);
    toast.textContent = msg;
    toast.classList.add('show');
    timer = setTimeout(() => { toast.classList.remove('show'); timer = null; }, 2800);
  };

  const help = document.createElement('div');
  help.className = 'v1r-help';
  help.textContent = ('ontouchstart' in window)
    ? '觸控：左半拖曳移動、右半拖曳轉視角｜點物件拾取'
    : 'WASD 移動 · Shift 跑 · 左鍵拖曳/點擊鎖定轉視角 · E 拾取 · 1–8 快速直達 · R 選房';

  document.body.append(hud, jumpBox, toast, help);
  return {
    update(floorLabel, locText, visited, zoneNow, foundCount, totalItems) {
      tagEl.textContent = `v1render #${seed} · ${floorLabel}`;
      locEl.textContent = locText;
      dots.forEach((d, i) => {
        d.classList.toggle('done', visited[i]);
        d.classList.toggle('now', zoneNow === i);
      });
      itemEl.textContent = `${foundCount}/${totalItems}`;
    },
    // zone = true marks the "entered a new main-line area" text, the one message that stays visible when H hides the rest.
    toast: (msg, zone = false) => { toast.classList.toggle('zone', zone); showToast(msg); },
    dispose() {
      if (timer) clearTimeout(timer);
      hud.remove(); jumpBox.remove(); toast.remove(); help.remove(); style.remove();
    },
  };
}

// H hides every on-screen element except the 3D view (plus the film grain and fade, which are part of the picture) and the
// text shown on entering a new main-line area (zone toast); H again restores it.
// Pure CSS on <html>, so panels, HUD, menus, toasts and the FPS box added later are covered without each one knowing about it.
function installUiToggle() {
  if (document.getElementById('v1r-bare-style')) return;
  const style = document.createElement('style');
  style.id = 'v1r-bare-style';
  style.textContent = `
    html.v1r-bare body > :not(#view):not(script):not(style):not(link),
    html.v1r-bare body > :not(#view):not(script):not(style):not(link) * { visibility:hidden !important; }
    html.v1r-bare body #v1r-ui-root #grain,
    html.v1r-bare body #v1r-ui-root #fade,
    html.v1r-bare body #v1r-ui-root #toast-zone,
    html.v1r-bare body > div.v1r-toast.zone:not(#view) { visibility:visible !important; }
  `;
  document.head.append(style);
  addEventListener('keydown', (e) => {
    if (e.code !== 'KeyH' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t instanceof HTMLInputElement || t instanceof HTMLTextAreaElement || t instanceof HTMLSelectElement || t?.isContentEditable) return;
    document.documentElement.classList.toggle('v1r-bare');
  }, true);
}

export async function bootV1Render(q, wb, fail) {
  try {
    const seed = parseSeed(q.get('v1render') ?? q.get('seed'));
    const SHOT = q.has('shot');
    const DELIVERY = Boolean(globalThis.__DEEPEND_DELIVERY__);
    // The player-facing flow (title, pause, settings, ending). ?panel=1 and screenshots keep the workbench behaviour.
    const PLAY = !SHOT && (DELIVERY || !q.has('panel'));
    const ids = {
      light: q.get('light') || 'light-test-sky',
      water: q.get('water') || 'deep-demo',
      material: q.get('material') || 'tilevar-demo',
      finish: q.get('finish') || 'neutral',
      feel: q.get('feel') || 'mid',
    };
    const loadPreset = async (kind, id) => {
      const raw = await getJSON(`/looks/${kind}/${encodeURIComponent(id)}.json`);
      const bad = checkPreset(kind, raw);
      if (bad.length) throw new Error(`${kind} preset "${id}": ${bad.slice(0, 3).join('; ')}`);
      return fillDefaults(kind, raw);
    };
    const look = {};
    for (const kind of Object.keys(ids)) look[kind] = await loadPreset(kind, ids[kind]);

    const size = SHOT ? { x: 1280, y: 720 } : { x: innerWidth, y: innerHeight };
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
    renderer.setSize(size.x, size.y);
    const setTone = (l) => {
      renderer.toneMapping = TONE[l.toneMapping] ?? THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = l.exposure;
    };
    setTone(look.light);
    document.body.append(renderer.domElement);
    renderer.domElement.id = 'view';
    installUiToggle();

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(72, size.x / size.y, 0.05, 160);
    const presence = new Presence(scene);   // the distant figure of the original game
    camera.rotation.order = 'YXZ';

    // Atmospheric fog using workbench kit/fog.js (integrated into both tiles and planar water).
    const fog = createRoomFog({ color: [FOG_GREY, FOG_GREY, FOG_GREY], near: 12, far: 54, strength: 1, mode: 'radial', darkenOnly: true });
    scene.background = new THREE.Color(0x000000);

    // Workbench lighting: Hemisphere + soft directional sun + dynamic pool of local PointLights.
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x5c727d, 0.2 * look.light.skyStrength);
    const dirLight = new THREE.DirectionalLight(0xfffaf0, 0.22 * Math.min(2.2, look.light.sunStrength));
    dirLight.position.set(18, 42, 22);
    scene.add(hemi, dirLight);

    const pointLights = [];
    for (let i = 0; i < POINT_POOL; i++) {
      const pl = new THREE.PointLight(0xfff4e0, 0, 14, 2);
      scene.add(pl);
      pointLights.push(pl);
    }

    const causticTime = { value: 0 };
    const atmos = { uAtmosMul: { value: new THREE.Vector3(1, 1, 1) } };
    const rippleTex = makeRippleTexture();
    const glowTex = makeGlowTexture();
    let finishes = resolveV1Finishes(look.material);

    const signAtlas = makeSignAtlas();
    const mats = {
      static: makeWorkbenchStaticMaterial(look.material, look.water, fog, causticTime, atmos),
      lamp: makeSignMaterial(signAtlas, fog, atmos),
      pipe: makeSignMaterial(null, fog, atmos),
      pilot: makeSignMaterial(null, fog, { uAtmosMul: { value: new THREE.Vector3(1, 1, 1) } }),   // never dims
      sign: makeSignMaterial(signAtlas, fog, atmos),
      wetOverlay: new THREE.MeshBasicMaterial({ map: rippleTex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      sun: new THREE.MeshBasicMaterial({ map: makeBeamTexture(), vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, opacity: 0.55 }),
      prop: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05 }),
      abyss: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    };

    // Instantiate latest v1 World with opt-in clean terrain & regular pillars (default v1 untouched).
    // Unlit and pale objects follow the light where they sit: one cached material per base and brightness step.
    const litMats = new Map(), tmpColor = new THREE.Color();
    function litProp(base, level) {
      const key = `${base.uuid}:${Math.round(level * 8)}`;
      let m = litMats.get(key);
      if (!m) { m = base.clone(); m.userData.base = base.color.clone(); litMats.set(key, m); }
      return m;
    }
    function lightLevel(x, z) {
      const L = world.layout(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
      const lamps = world.lampsNear(L);
      const floods = lamps.length ? lampFloods(lamps, (tx, tz) => { const [M, j] = world.cellOf(L.ox + tx, L.oz + tz); return M.tiles[j] !== WALL; }) : [];
      const m = lamps.length ? lightAt(lamps, x - L.ox, z - L.oz, floods) : 0;
      return clamp((0.35 + 1.15 * m) * (L.zone === 3 ? 0.6 : 1), 0.25, 1);
    }
    mats.litProp = litProp;
    mats.lightLevel = lightLevel;

    const world = new World(seed, { cleanTerrain: true, noScatterPillars: true, ceilNormal: CEIL_NORMAL, ceilB1: CEIL_B1, ...MORE_HEIGHT });
    const player = new Player();
    const waterSys = createV1WaterSystem(renderer, scene, look.water, look.light, size, fog);
    const finish = createFinish(renderer);
    const items = new ItemSet(scene, glowTex);

    const state = {
      visited: [false, false, false, false],
      found: new Set(),
      exitUnlocked: false,
      zoneNow: -1,
      lastZone: -1,
      lastInWater: false,
      elapsed: 0,
      T: 0,
      wayKey: '',
    };
    items.setItems(world.items, state.found);

    // Exit door (glowing portal on 2F).
    const door = new THREE.Group();
    {
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(1.4, 2.4), new THREE.MeshBasicMaterial({ color: 0xffffff, fog: false, side: THREE.DoubleSide }));
      glow.position.y = 1.2;
      const frameMat = new THREE.MeshStandardMaterial({ color: 0x9aa3a8, roughness: 0.4 });
      for (const [w, h, x, y] of [[0.15, 2.6, -0.78, 1.3], [0.15, 2.6, 0.78, 1.3], [1.71, 0.15, 0, 2.55]]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.2), frameMat);
        b.position.set(x, y, 0);
        door.add(b);
      }
      const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, color: 0xffffff, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0.85 }));
      halo.scale.set(6, 6, 1);
      halo.position.y = 1.2;
      door.add(glow, halo);
      door.position.set(world.exit.x, world.hAt(Math.floor(world.exit.x), Math.floor(world.exit.z)), world.exit.z);
      door.rotation.y = world.exit.yaw;
      scene.add(door);
    }

    // Overhead guide beads: a trail of small depth-tested points along the walkable way ahead.
    const guideBeads = Array.from({ length: GUIDE_MAX_BEADS }, () => {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, transparent: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0 }));
      sp.renderOrder = 10;
      scene.add(sp);
      return sp;
    });
    const guideCache = { key: '', pts: [], nextAt: -Infinity };
    const stairSpots = (pi, pj) => [[-1, 1], [3, 1], [1, -1], [1, 3]].map(([a, b]) => ({ x: (pi * PATCH + a) * CHUNK + 8, z: (pj * PATCH + b) * CHUNK + 8 }));
    const nearestSpot = (spots) => spots.reduce((a, b) => (Math.hypot(b.x - player.x, b.z - player.z) < Math.hypot(a.x - player.x, a.z - player.z) ? b : a));

    // The next unvisited landmark (then the exit); on another floor, the nearest way up or down comes first.
    const currentTarget = () => {
      const k = state.visited.indexOf(false);
      const g = k >= 0 ? { ...world.zones[k], zone: k, color: ZONE_COLORS[k] } : { ...world.exit, zone: -1, color: EXIT_COLOR };
      const pi = patchOf(Math.floor(player.x / CHUNK)), pj = patchOf(Math.floor(player.z / CHUNK));
      const plv = world.lm.patchLevel(pi, pj);
      let way = null;
      if (plv !== 0 && !(pi === g.pi && pj === g.pj)) way = nearestSpot(stairSpots(pi, pj));
      else if (g.level !== 0 && plv === 0) way = nearestSpot(stairSpots(g.pi, g.pj));
      if (way) return { x: way.x, z: way.z, y: 0, zone: g.zone, color: g.color };
      return { x: g.x, z: g.z, y: g.level * LEVEL_H, zone: g.zone, color: g.color };
    };
    const chunkContext = (cx, cz, L) => {
      const ceil = Math.max(L.ceilFixed || (6 - 2.0 * state.T + L.ceilVar), L.minCeil);
      const tgt = currentTarget();
      const c = new THREE.Color(tgt.color);
      const near = Math.hypot((cx + 0.5) * CHUNK - tgt.x, (cz + 0.5) * CHUNK - tgt.z) < 95;
      return { ceil, T: state.T, guide: near ? { x: tgt.x, z: tgt.z, zone: tgt.zone, color: [c.r, c.g, c.b] } : null };
    };

    const chunks = new V1RenderChunkManager(scene, mats, chunkContext, waterSys, () => finishes, () => look.light);
    chunks.pipes = await loadPipes(getJSON, look.material);
    // the pilot light's size, height and colour come from the authored pool12 room
    const pool12 = await getJSON('/rooms/pool12.room.json');
    const lamp = pool12.objects.find((o) => o.type === 'lamp' && o.kind === 'point' && o.colour[0] > o.colour[1]);
    if (lamp && look.light.lampGain > 0) chunks.pilot = { size: lamp.size[0], y: lamp.pos[1], rgb: lamp.colour.map((v) => v * lamp.strength * look.light.lampGain) };
    chunks.setWorld(world);

    const canStand = (x, z, h) => player.canStand(world, x, z, h);
    const zoneSpot = (i, fallback) => {
      const z = world.zones[i];
      const X = z.cx0 * CHUNK, Z = z.cz0 * CHUNK, base = z.level * LEVEL_H;
      if (i === 1) {
        // Zone 2 (階梯高低池): stand on the sunlit atrium rim overlooking the two-floor pool, stairs & spiral
        for (const [lx, lz, tx, tz] of [[10, 10, 18, 18], [10, 21, 18, 13], [21, 21, 13, 13]]) {
          if (world.typeAt(X + lx, Z + lz) === FLOOR && canStand(X + lx + 0.5, Z + lz + 0.5, base)) {
            return { x: X + lx + 0.5, z: Z + lz + 0.5, h: base, yaw: Math.atan2(-(tx - lx), -(tz - lz)) };
          }
        }
      }
      if (i === 2) {
        // Zone 3 (狹窄管道走廊): stand inside the 2F pipe maze looking down an open corridor
        for (let lz = 4; lz <= 24; lz += 3) for (let lx = 4; lx <= 24; lx += 3) {
          if (world.typeAt(X + lx, Z + lz) === FLOOR && canStand(X + lx + 0.5, Z + lz + 0.5, base)) {
            for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) {
              if (world.typeAt(X + lx + dx * 2, Z + lz + dz * 2) === FLOOR && world.typeAt(X + lx + dx * 4, Z + lz + dz * 4) === FLOOR) {
                return { x: X + lx + 0.5, z: Z + lz + 0.5, h: base, yaw: Math.atan2(-dx, -dz) };
              }
            }
          }
        }
      }
      return fallback(world, canStand);
    };
    const normalPoolSpot = (w, cs) => {
      // Find a clean dry rim tile right next to a continuous-region pool, facing across the water (clear of slides)
      for (let rr = 1; rr <= 6; rr++) {
        for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== rr) continue;
          const L = w.layout(dx, dz);
          if (L.kind !== 'region' || L.lv !== 0 || L.slides.length > 0) continue;
          for (let lz = 2; lz < 14; lz++) for (let lx = 2; lx < 14; lx++) {
            const wx = L.ox + lx, wz = L.oz + lz;
            if (w.typeAt(wx, wz) !== FLOOR || !cs(wx + 0.5, wz + 0.5, w.hAt(wx, wz))) continue;
            for (const [ox2, oz2] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
              if (w.typeAt(wx + ox2, wz + oz2) === SHALLOW && w.typeAt(wx + ox2 * 3, wz + oz2 * 3) === SHALLOW) {
                return { x: wx + 0.5, z: wz + 0.5, h: w.hAt(wx, wz), yaw: Math.atan2(-ox2, -oz2) };
              }
            }
          }
        }
      }
      return findRegionSpot(w, cs, (L) => L.kind === 'region' && L.lv === 0);
    };
    const jumpEntries = [
      { id: 'start', label: '起點', key: '0', spot: () => ({ x: SPAWN.x, z: SPAWN.z, h: 0, yaw: 0 }) },
      { id: 'normal', label: '普通連通區（池/柱）', key: '9', spot: normalPoolSpot },
      ...JUMP_TARGETS.map((t, idx) => ({
        ...t,
        key: String(idx + 1),
        spot: idx < 4 ? () => zoneSpot(idx, t.spot) : t.spot,
      })),
      {
        id: 'stair',
        label: '雙層樓梯房',
        key: '7',
        spot: (w, cs) => {
          // Stand in the open ground floor of a 2-floor stair room (3..5 m off center) looking toward the stairs & gallery
          for (let rr = 1; rr <= 10; rr++) {
            for (let dz = -rr; dz <= rr; dz++) for (let dx = -rr; dx <= rr; dx++) {
              if (Math.max(Math.abs(dx), Math.abs(dz)) !== rr) continue;
              const L = w.layout(dx, dz);
              if (L.kind !== 'stairs') continue;
              const cx = L.ox + 8, cz = L.oz + 8;
              for (const [lx, lz] of [[3, 4], [12, 4], [3, 12], [12, 12], [5, 5], [10, 5], [5, 10], [10, 10]]) {
                const wx = L.ox + lx, wz = L.oz + lz;
                if (w.typeAt(wx, wz) !== FLOOR) continue;
                const h = w.hAt(wx, wz);
                if (cs(wx + 0.5, wz + 0.5, h)) {
                  return { x: wx + 0.5, z: wz + 0.5, h, yaw: Math.atan2(-(cx - wx - 0.5), -(cz - wz - 0.5)) };
                }
              }
            }
          }
          return findRegionSpot(w, cs, (L) => L.kind === 'stairs');
        },
      },
      { id: 'b1', label: 'B1 地下層', key: '8', spot: (w, cs) => findRegionSpot(w, cs, (L) => L.lv === -1 && L.kind === 'region') },
    ];

    let hud = null, ui = null;
    let mode = PLAY ? 'title' : 'playing';
    let endTimer = 0, saveTimer = 0;
    const audio = new AudioSys();
    const wet = new WetScreen();
    const settings = loadSettings();
    let touchMode = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const quality = new Quality(settings.quality, touchMode);
    audio.volume = settings.volume;
    const notify = (kind, text, followUp = null) => { if (ui) ui.toast(kind, text, followUp); else hud?.toast(text, kind === 'zone'); };

    const statsData = () => ({
      explore: state.visited.filter(Boolean).length * 15 + state.found.size * (40 / Math.max(1, world.items.length)),
      distance: player.distance,
      elapsed: state.elapsed,
      found: state.found.size,
      zones: state.visited.map((v, i) => (v ? ZONE_NAMES[i] : null)).filter(Boolean),
    });
    function persist() {
      saveTimer = 0;
      if (!ui || (mode !== 'playing' && mode !== 'paused') || player.riding) return;
      saveGame({
        seed: world.seed, x: player.x, z: player.z, h: player.floorH, yaw: player.yaw,
        visited: state.visited, found: [...state.found], elapsed: state.elapsed,
        distance: player.distance, last: state.lastZone, gen: 1,
      }, SAVE_NS);
    }
    // a save only means something on the map it was made on
    const savedRun = () => { const g = loadGame(1, SAVE_NS); return g && g.seed === world.seed ? g : null; };

    function beginPlaying() {
      mode = 'playing';
      ui.showPlaying();
      input.setEnabled(true);
      audio.unlock();
      audio.resume();
      if (!touchMode) input.requestLock();
    }
    function resetProgress() {
      state.visited = [false, false, false, false];
      state.found = new Set();
      state.zoneNow = -1;
      state.lastZone = -1;
      state.elapsed = 0;
      state.T = 0;
      state.exitUnlocked = false;
      state.exitReached = false;
      state.lastInWater = false;
      wet.wet = 0;
      presence.reset();
      door.visible = false;
      player.reset(SPAWN.x, SPAWN.z, 0, 0);
      player.settle(world, 0);
      items.setItems(world.items, state.found);
      chunks.setLevel(0);
      chunks.refreshGuides();
      chunks.flush(player.x, player.z, STREAM_RADIUS);
    }
    function startNew() {
      resetProgress();
      clearGame(SAVE_NS);
      beginPlaying();
      persist();
    }
    function continueGame() {
      const s = savedRun();
      if (!s) { ui.showTitle(false); return; }
      resetProgress();
      state.visited = s.visited;
      state.found = new Set(s.found);
      state.lastZone = s.last;
      state.elapsed = s.elapsed;
      items.setItems(world.items, state.found);
      if (s.pos) player.teleport(world, s.pos.x, s.pos.z, s.pos.yaw, s.pos.h);
      if (!s.pos || !player.canStand(world, player.x, player.z, player.floorH)) {
        player.reset(SPAWN.x, SPAWN.z, 0, 0);
        player.settle(world, 0);
      }
      player.distance = s.distance;
      state.exitUnlocked = state.visited.every(Boolean);
      door.visible = state.exitUnlocked;
      state.T = tensionTarget(state.visited.filter(Boolean).length, state.elapsed);
      chunks.setLevel(Math.round(player.floorH / LEVEL_H));
      chunks.refreshGuides();
      chunks.flush(player.x, player.z, STREAM_RADIUS);
      beginPlaying();
    }
    function pause() {
      if (mode !== 'playing') return;
      mode = 'paused';
      input.setEnabled(false);
      input.exitLock();
      audio.suspend();
      persist();
      ui.showMenu(true, statsData());
    }
    function resume() {
      if (mode === 'title') { ui.hideMenu(); return; }
      if (mode === 'paused') beginPlaying();
    }
    function toTitle() {
      persist();
      mode = 'title';
      input.setEnabled(false);
      audio.suspend();
      ui.showTitle(Boolean(savedRun()));
    }
    function startEnding() {
      mode = 'ending';
      endTimer = 0;
      input.setEnabled(false);
      input.exitLock();
      clearGame(SAVE_NS);
      ui.startEnding();
    }

    function jumpTo(id) {
      const entry = jumpEntries.find((t) => t.id === id);
      if (!entry) return false;
      const spot = entry.spot(world, canStand);
      if (!spot) { hud?.toast(`找不到 ${entry.label}`); return false; }
      player.teleport(world, spot.x, spot.z, spot.yaw, spot.h);
      chunks.setLevel(Math.round(player.floorH / LEVEL_H));
      chunks.flush(player.x, player.z, STREAM_RADIUS);
      syncCamera();
      hud?.toast(`已傳送至 ${entry.label}`);
      return true;
    }

    function pickup(m) {
      const it = m.userData.item;
      if (state.found.has(it.id) || mode !== 'playing') return;
      state.found.add(it.id);
      m.visible = false;
      audio.pickup();
      notify('item', `拾取：${it.name}（${state.found.size}/${world.items.length}）`);
      persist();
    }

    const input = new Input(renderer.domElement, {
      onJoy: (j) => ui?.setJoy(j),
      onTap: (x, y) => {
        if (mode !== 'playing') return;
        const m = items.pick(camera, x, y, player.x, player.z, player.floorH);
        if (m) pickup(m);
      },
      onInteract: () => {
        if (mode !== 'playing') return;
        const m = items.nearest(player.x, player.z, player.floorH);
        if (m) pickup(m);
      },
      onPauseKey: () => {
        if (!ui) return;
        if (mode === 'playing') pause();
        else if (mode === 'paused' && ui.menuInGame) resume();
      },
      onLockLost: () => { if (ui && mode === 'playing') pause(); },
      onClickCanvas: () => { if (!SHOT && mode === 'playing' && !(ui && touchMode)) input.requestLock(); },
    });
    if (!SHOT && !PLAY) input.setEnabled(true);

    if (!SHOT && !PLAY) {
      hud = createV1HUD(seed, jumpEntries, jumpTo);
      const wake = () => { audio.unlock(); audio.resume(); };
      addEventListener('pointerdown', wake, true);
      addEventListener('keydown', wake, true);
      addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
        const match = jumpEntries.find((t) => t.key === e.key);
        if (match) jumpTo(match.id);
      });
    }

    function applyQuality() {
      renderer.setPixelRatio(quality.pixelRatio);
      renderer.setSize(size.x, size.y);
      waterSys.resize(size.x, size.y);
      ui?.setGrainVisible(quality.cfg.grain);
      ui?.setQualityLabel(`${QUALITY_LEVELS[quality.level].name}・解析度 ×${quality.pixelRatio.toFixed(1)}`);
    }
    function changeSettings(patch) {
      Object.assign(settings, patch);
      if ('volume' in patch) audio.setVolume(settings.volume);
      if ('quality' in patch) quality.set(settings.quality);
      saveSettings(settings);
      ui.applySettings(settings);
      if ('quality' in patch) { quality.consume(); applyQuality(); }
    }

    function syncCamera() {
      camera.position.set(player.x, player.y, player.z);
      camera.rotation.set(player.pitch, player.yaw, 0, 'YXZ');
    }

    // Spawn and build initial chunks synchronously so frame 1 is complete.
    player.reset(SPAWN.x, SPAWN.z, 0, 0);
    player.settle(world, 0);
    chunks.setLevel(0);
    chunks.flush(player.x, player.z, STREAM_RADIUS);
    if (q.has('jump')) jumpTo(q.get('jump'));
    syncCamera();

    // Update nearby dynamic PointLights from loaded chunks' lamp anchors.
    // Deduplicated, wall-occluded, hysteresis-stabilised lamps: no hard swaps while walking (A8).
    const lampSlots = pointLights.map(() => ({ key: null, x: 0, y: 0, z: 0, k: 0, intensity: 0, target: 0 }));
    function hasLampLOS(ax, az, lv) {
      const dist = Math.hypot(ax - player.x, az - player.z);
      if (dist <= 1.2) return true;
      const steps = Math.min(28, Math.ceil(dist / 0.5));
      for (let s = 1; s < steps; s++) {
        const f = s / steps;
        const [M, i] = world.cellOf(Math.floor(player.x + (ax - player.x) * f), Math.floor(player.z + (az - player.z) * f));
        if (M.lv !== lv) return false;
        if (M.tiles[i] === WALL && !(M.form[i] & FORM_CYL)) return false;
      }
      return true;
    }
    function updatePointLights(dt = 0) {
      const lv = Math.round(player.floorH / LEVEL_H), gain = look.light.lampGain;
      const active = new Set(lampSlots.map((s) => s.key).filter(Boolean));
      const found = new Map();
      for (const c of chunks.loaded.values()) {
        if (!c.group.visible || c.layout.lv !== lv) continue;
        for (const a of c.lampAnchors) {
          const d2 = (a.x - player.x) ** 2 + (a.y - player.y) ** 2 + (a.z - player.z) ** 2;
          if (d2 >= 196) continue;   // 14 m, the PointLight range
          const key = `${Math.round(a.x * 2)},${Math.round(a.y * 2)},${Math.round(a.z * 2)}`;
          if (found.has(key) || !hasLampLOS(a.x, a.z, lv)) continue;
          const t = clamp((Math.sqrt(d2) - 9) / 5, 0, 1);
          const target = (a.k === 1 ? 1.15 : 0.75) * gain * (1 - t * t * (3 - 2 * t));
          const score = target / (1 + d2 * 0.08) * (active.has(key) ? 1.35 : 1);
          found.set(key, { key, x: a.x, y: a.y - 0.15, z: a.z, k: a.k, target, score });
        }
      }
      const best = [...found.values()].sort((p, q2) => q2.score - p.score || p.key.localeCompare(q2.key)).slice(0, POINT_POOL);
      const byKey = new Map(best.map((b) => [b.key, b]));
      const blend = dt > 0 ? Math.min(1, dt * 6) : 1;
      for (const s of lampSlots) {
        const item = s.key && byKey.get(s.key);
        if (item) {
          s.target = item.target;
          s.intensity += (s.target - s.intensity) * blend;
          byKey.delete(s.key);
        } else {
          s.intensity -= s.intensity * blend;
          if (s.intensity < 0.015 || dt <= 0) { s.intensity = 0; s.key = null; }
        }
      }
      for (const item of byKey.values()) {
        const free = lampSlots.find((s) => s.key === null);
        if (!free) break;
        Object.assign(free, item, { intensity: item.target * blend });
      }
      for (let i = 0; i < POINT_POOL; i++) {
        const pl = pointLights[i], s = lampSlots[i];
        pl.position.set(s.x, s.y, s.z);
        if (s.k === 2) pl.color.setRGB(0.55, 0.92, 0.96);
        else if (s.k === 1) pl.color.setRGB(1.0, 0.97, 0.9);
        else pl.color.setRGB(0.98, 0.98, 1.0);
        pl.intensity = s.intensity;
      }
    }

    const tint = new THREE.Vector3(), viewTint = new THREE.Vector3(1, 1, 1);
    const fogState = { fogK: 1, megaK: 0, zoneK: 1, grey: FOG_GREY };


    function lightItems() {
      for (const m of items.meshes) if (m.material === items.mat) m.material = litProp(items.mat, lightLevel(m.position.x, m.position.z));
    }
    function updateAtmosphere(dt) {
      const vc = state.visited.filter(Boolean).length;
      const targetT = tensionTarget(vc, state.elapsed);
      state.T += (targetT - state.T) * Math.min(1, dt * 0.5);
      world.tension = state.T;

      const pcx = Math.floor(player.x / CHUNK), pcz = Math.floor(player.z / CHUNK);
      const curL = world.layout(pcx, pcz);
      // Regional fog distance eases in; the grey only darkens, so dark zones stay dark.
      const inB1 = curL.lv < 0, inZ4 = curL.zone === 3;
      const blend = dt > 0 ? Math.min(1, dt * 1.5) : 1;
      fogState.fogK += ((inB1 ? 0.6 : 1) - fogState.fogK) * blend;
      fogState.megaK += ((curL.kind === 'mega' ? 1 : 0) - fogState.megaK) * blend;
      fogState.zoneK += ((inZ4 ? 0.667 : 1) - fogState.zoneK) * blend;
      const T = state.T;
      fogState.grey += ((inB1 || inZ4 ? FOG_DARK : FOG_GREY * (1 - T)) - fogState.grey) * blend;
      const baseFar = (54 - 18 * T) * fogState.fogK * fogState.zoneK * quality.cfg.fogMul;
      const fogFar = baseFar + (Math.min(baseFar, MEGA_FOG) - baseFar) * fogState.megaK;
      fog.uniforms.uRoomFogFar.value = fogFar;
      fog.uniforms.uRoomFogNear.value = fogFar * 0.22;
      fog.uniforms.uRoomFogColor.value.fill(fogState.grey);
      // where nothing is drawn the clear colour shows through
      scene.background.setRGB(fogState.grey, fogState.grey, fogState.grey, THREE.SRGBColorSpace);

      // The longer the run, the dimmer and cooler the whole view.
      const grade = look.light.skyTop.map((v) => 1 + (v - 1) * T);
      tint.fromArray(ZONE_VIEW_TINT[curL.zone] ?? [1, 1, 1]).multiplyScalar(0.65).addScalar(0.35);
      viewTint.lerp(tint, 1 - Math.exp(-2 * dt));
      const dim = (amount) => viewTint.toArray().map((v, i) => v * grade[i] * (1 - amount * T));
      atmos.uAtmosMul.value.fromArray(dim(0.6));
      waterSys.setAtmosMul(...dim(0.65));
      for (const [key, m] of litMats) {
        const level = Number(key.split(':')[1]) / 8;
        m.color.copy(m.userData.base).multiply(tmpColor.setRGB(...dim(0.6))).multiplyScalar(level);
      }
      if (mats.static.userData.causticUniforms) mats.static.userData.causticUniforms.uV1CausAmt.value = Math.max(0.28, look.water.caustics || 0) * (1 - 0.7 * T);

      // Update zone arrival & HUD.
      const z = world.zoneAtChunk(pcx, pcz);
      const prevZ = state.zoneNow;
      state.zoneNow = z ? z.index : -1;
      if (z) state.lastZone = z.index;
      if (z && !state.visited[z.index]) {
        state.visited[z.index] = true;
        const unlocked = !state.exitUnlocked && state.visited.every(Boolean);
        if (unlocked) { state.exitUnlocked = true; door.visible = true; }
        chunks.refreshGuides();
        if (ui) notify('zone', ZONE_NAMES[z.index], unlocked ? '出口已解鎖' : null);
        else notify('zone', unlocked ? '四個地標已全數探索，2F 發光出口已解鎖' : `抵達區域 ${z.index + 1}・${ZONE_NAMES[z.index]}`);
        persist();
      } else if (z && prevZ !== z.index) {
        hud?.toast(`區域 ${z.index + 1}・${ZONE_NAMES[z.index]}`, true);
      }
      if (state.exitUnlocked && Math.hypot(player.x - world.exit.x, player.z - world.exit.z) < EXIT_RADIUS && Math.abs(player.floorH - world.exit.level * LEVEL_H) < 1.5) {
        if (!ui) hud?.toast('已抵達發光出口，可繼續自由探索');
        else if (mode === 'playing' && !state.exitReached) { state.exitReached = true; startEnding(); }
      }

      // Door signs and the bead trail share one target; the trail is rebuilt every 3 s and on a new target or floor.
      const tgt = currentTarget();
      const wayKey = `${tgt.x},${tgt.z}`;
      if (wayKey !== state.wayKey) { state.wayKey = wayKey; chunks.refreshGuides(); }
      const gKey = `${wayKey},${tgt.zone},${Math.round(player.floorH / LEVEL_H)}`;
      if (mode === 'title' || state.exitReached) {
        guideCache.key = '';
        for (const sp of guideBeads) { sp.material.opacity = 0; sp.userData.base = 0; }
      } else {
        if (guideCache.key !== gKey || simTime >= guideCache.nextAt) {
          guideCache.key = gKey;
          guideCache.nextAt = simTime + GUIDE_REFRESH_SEC;
          guideCache.pts = buildGuidePath(world, player.x, player.z, tgt);
          const beads = sampleGuideBeads(world, guideCache.pts, player.x, player.z, player.y, tgt, GUIDE_MAX_BEADS);
          guideBeads.forEach((sp, i) => {
            const bead = beads[i];
            sp.userData.base = bead ? bead.opacity : 0;
            if (!bead) return;
            sp.position.set(bead.x, bead.y, bead.z);
            sp.scale.set(bead.scale, bead.scale, 1);
            sp.material.color.setHex(tgt.color);
          });
        }
        // a bead disappears only once the player walks through it
        for (const sp of guideBeads) sp.material.opacity = Math.hypot(sp.position.x - player.x, sp.position.z - player.z) < 1.2 ? 0 : sp.userData.base || 0;
      }

      if (hud) {
        const fl = curL.lv < 0 ? 'B1' : `${curL.lv + 1}F`;
        const loc = z ? `區域 ${z.index + 1}・${ZONE_NAMES[z.index]}`
          : curL.kind === 'mega' ? '巨大房間'
            : curL.kind === 'stairs' ? '雙層樓梯房'
              : curL.kind === 'exit' ? '2F 發光出口'
                : curL.kind === 'start' ? '起點大廳'
                  : '連續探索區';
        hud.update(fl, loc, state.visited, state.zoneNow, state.found.size, world.items.length);
      }
    }

    function apply(kinds) {
      const t0 = performance.now();
      setTone(look.light);
      hemi.intensity = 0.2 * look.light.skyStrength;
      dirLight.intensity = 0.22 * Math.min(2.2, look.light.sunStrength);
      dirLight.color.setRGB(...look.light.sunColor, THREE.SRGBColorSpace);
      if (kinds.has('material') || kinds.has('light')) {
        finishes = resolveV1Finishes(look.material);
        const nextStatic = makeWorkbenchStaticMaterial(look.material, look.water, fog, causticTime, atmos);
        for (const c of chunks.loaded.values()) {
          for (const m of c.group.children) if (m.material === mats.static) m.material = nextStatic;
        }
        mats.static.dispose();
        mats.static = nextStatic;
        if (mats.sign) {
          const nextSign = makeSignMaterial(signAtlas, fog, atmos);
          for (const c of chunks.loaded.values()) {
            for (const m of c.group.children) if (m.material === mats.sign) m.material = nextSign;
          }
          mats.sign.dispose();
          mats.sign = nextSign;
        }
        chunks.rebuildAllStatic();
        chunks.flush(player.x, player.z, STREAM_RADIUS);
      }
      if (kinds.has('water') || kinds.has('light')) {
        waterSys.update(look.water, look.light);
        if (mats.static.userData.causticUniforms) {
          const cu = mats.static.userData.causticUniforms;
          cu.uV1CausAmt.value = Math.max(0.28, look.water.caustics || 0);
          cu.uV1CausScale.value = look.water.causticScale || 0.9;
          cu.uV1CausSpeed.value = look.water.causticSpeed || 0.35;
          cu.uV1CausFade.value = look.water.causticFade || 2.5;
        }
      }
      return performance.now() - t0;
    }

    let simTime = 0;
    function frame(dt) {
      if (dt > 0) {
        if (mode === 'playing') {
          state.elapsed += dt;
          saveTimer += dt;
          if (saveTimer > 8) persist();
          const [lx, ly] = input.consumeLook();
          if (lx || ly) player.look(lx, ly);
          player.update(world, dt, input.move());
          if (player.inWater && !state.lastInWater) audio.splash();
          state.lastInWater = player.inWater;
          wet.update(dt, player.waterDepth, player.moving, player.running);
          const tgt = currentTarget();
          if (!settings.bgm) audio.setGuide('', 1);
          else if (tgt.zone >= 2) audio.setGuide('sad', 0.85);
          else audio.setGuide('music', tgt.zone < 0 ? 0.75 : 1);
          audio.update(dt, player, state.T, tgt);
        } else if (mode === 'title') {
          player.yaw += dt * 0.04;
          wet.update(dt, 0, false, false);
        } else if (mode === 'ending') {
          endTimer += dt;
          wet.update(dt, 0, false, false);
          if (endTimer >= END_FADE) { mode = 'ended'; audio.suspend(); ui.showEnd(statsData()); }
        }
      }
      const lv = Math.round(player.floorH / LEVEL_H);
      chunks.setLevel(lv);
      chunks.update(player.x, player.z, STREAM_RADIUS, BUILD_BUDGET_MS);
      chunks.animate(simTime);
      lightItems();
      items.update(simTime, player.x, player.z, player.floorH);
      syncCamera();
      updateAtmosphere(dt);
      if (mode === 'playing' && dt > 0) {   // only once the run has turned tense; twice as often after the third landmark
        const hFovHalf = Math.atan(Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect);
        presence.update(dt, world, player, state.T >= 0.5, state.visited.filter(Boolean).length >= 3 ? 2 : 1, hFovHalf);
      }
      updatePointLights(dt);
      causticTime.value = simTime;
      waterSys.setTime(simTime);
      waterSys.renderReflections(camera);
      renderer.render(scene, camera);
      finish.render(look.finish, 'full');
      wet.renderOverlay(renderer, quality.cfg.distort);
    }

    frame(0);

    const api = {
      seed,
      world,
      player,
      chunks,
      waterSys,
      jumpTo,
      forcePresence: () => { presence.cooldown = 0; },   // test hook: show up at the next chance (still needs tension)
      jumpIds: () => jumpEntries.map((t) => t.id),
      teleport: (x, z, yaw = player.yaw, h = player.floorH) => {
        player.teleport(world, x, z, yaw, h);
        chunks.setLevel(Math.round(player.floorH / LEVEL_H));
        chunks.flush(player.x, player.z, STREAM_RADIUS);
        syncCamera();
        frame(0);
      },
      stepMove: (move, seconds = 0.5) => {
        const steps = Math.max(1, Math.ceil(seconds / (1 / 60)));
        const dt = seconds / steps;
        for (let i = 0; i < steps; i++) {
          player.update(world, dt, move);
          simTime += dt;
        }
        chunks.setLevel(Math.round(player.floorH / LEVEL_H));
        chunks.flush(player.x, player.z, STREAM_RADIUS);
        frame(0);
        return { x: player.x, y: player.y, z: player.z, floorH: player.floorH, inWater: player.inWater };
      },
      status: () => ({
        seed,
        mode,
        guideBeads: guideBeads.filter((sp) => sp.material.opacity > 0.01).length,
        wet: Number(wet.wet.toFixed(3)),
        audio: { ready: audio.ready, loaded: Object.keys(audio.buf).length, failed: audio.failed, state: audio.ctx?.state ?? 'none' },
        pos: [Number(player.x.toFixed(2)), Number(player.y.toFixed(2)), Number(player.z.toFixed(2))],
        floorH: Number(player.floorH.toFixed(2)),
        inWater: player.inWater,
        chunks: chunks.count,
        water: waterSys.stats(),
        visited: [...state.visited],
        found: state.found.size,
        presence: { count: presence.appearances, active: presence.active, pos: presence.mesh.position.toArray().map((v) => Number(v.toFixed(1))), opacity: Number(presence.mesh.material.opacity.toFixed(2)) },
        zones: world.zones.map((z) => ({ index: z.index, name: ZONE_NAMES[z.index], x: z.x, z: z.z, level: z.level })),
      }),
    };
    window.__v1render = api;
    Object.assign(wb, {
      mode: 'v1render',
      seed,
      camera,
      look,
      ids,
      apply,
      loadPreset,
      v1: api,
      still(t = 2.0) { simTime = t; frame(0); return renderer.domElement.toDataURL('image/png'); },
      ready: true,
    });

    if (!SHOT) {
      const fit = () => {
        size.x = innerWidth; size.y = innerHeight;
        renderer.setSize(size.x, size.y);
        camera.aspect = size.x / size.y;
        camera.updateProjectionMatrix();
        waterSys.resize(size.x, size.y);
      };
      addEventListener('resize', fit);
      fit();

      if (PLAY) {
        ui = mountV1UI({
          onStart: startNew, onContinue: continueGame, onPause: pause, onResume: resume, onToTitle: toTitle,
          onAgain: startNew, onSettings: changeSettings,
        });
        door.visible = false;
        ui.setHint(touchMode);
        ui.applySettings(settings);
        applyQuality();
        ui.showTitle(Boolean(savedRun()));
        ui.enableStart();
        addEventListener('pointerdown', (e) => { touchMode = e.pointerType === 'touch'; ui.setHint(touchMode); }, true);
        document.addEventListener('visibilitychange', () => { if (document.hidden) pause(); });
        addEventListener('pagehide', persist);
      }

      const stats = createStats();
      if (!DELIVERY && q.has('panel')) {
        const { createPanel } = await import('./panel.js');
        await createPanel({
          look,
          ids,
          apply,
          loadPreset,
          listPresets: () => getJSON('/presets.json'),
          diag: { stats: stats.visible },
          onDiag: (key, v) => { if (key === 'stats') stats.setVisible(v); },
          setActive: (on) => input.setEnabled(on),
        });
      }

      let last = performance.now(), fpsTime = 0, fpsFrames = 0;
      const loop = (now) => {
        stats.tick(now);
        const raw = (now - last) / 1000;
        const dt = Math.max(0, Math.min(0.1, raw));
        last = now;
        simTime += dt;
        if (ui && mode === 'playing' && quality.sample(raw)) applyQuality();
        frame(dt);
        if (raw > 0 && raw < 1) { fpsTime += raw; fpsFrames++; }
        if (fpsTime >= 0.5) {
          if (ui && settings.showFps) ui.setFps(`${Math.round(fpsFrames / fpsTime)} fps`);
          fpsTime = 0; fpsFrames = 0;
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  } catch (e) {
    fail(e);
  }
}
