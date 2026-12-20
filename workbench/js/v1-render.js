// Workbench playable mode: v1 continuous-region World (clean terrain, no scatter pillars)
// rendered with workbench tiles/grout, planar reflection water, lighting, fog, and finish pass.
// Reuses original v1 chunkmesh geometry, streaming, Player/Input collision, items, facilities, slides, and landmarks.
import * as THREE from 'three';
import { loadLandmarks, addLandmarks } from './v1-landmarks.js';
import { createTileMaterial, patchGrout } from './kit/tile.js';
import { createFinish } from './kit/finish.js';
import { createRoomFog, applyRoomFog } from './kit/fog.js';
import { CAUSTIC_MEAN } from './kit/caustics.js';
import { fillDefaults, checkPreset } from './params.js';
import { createStats } from './stats.js';
import { createV1WaterSystem } from './v1-water.js';
import { createV1SunSystem, validateClerestoryOpening, WORKBENCH_SUN_DIR } from './v1-sun.js';
import { referenceLight } from '/v1js/reference-room.js';
import { mountV1UI } from './v1-ui.js';
import { loadHalls, createRoomLayer, cutRooms } from './v1-halls.js';

import { World, SPAWN, ZONE_NAMES, ZONE_COLORS, EXIT_COLOR } from '/v1js/world.js';
import { CHUNK, FLOOR, SHALLOW, DEEP, RAMP, WALL, FORM_CYL, LEVEL_H } from '/v1js/tiles.js';
import { buildChunkSteps, SURF_FLOOR, SURF_WALL, SURF_CEIL, SURF_POOL, SURF_METAL, SURF_TUBE, SURF_BOARD } from '/v1js/chunkmesh.js';
import { Player } from '/v1js/player.js';
import { Input } from '/v1js/input.js';
import { ItemSet } from '/v1js/items.js';
import { JUMP_TARGETS } from '/v1js/jump.js';
import { WetScreen } from '/v1js/wet.js';
import { buildGuidePath, sampleGuideBeads, GUIDE_MAX_BEADS, GUIDE_REFRESH_SEC } from '/v1js/path-guide.js';
import { lightAt, lampFloods } from '/v1js/lighting.js';
import { makeRippleTexture, makeGlowTexture, makeSignAtlas } from '/v1js/textures.js';
import { guideKey, staleGuideChunks, floorVisible } from '/v1js/guides.js';
import { tensionTarget } from '/v1js/atmosphere.js';
import { AudioSys } from '/v1js/audio.js';
import { loadGame, saveGame, clearGame, loadSettings, saveSettings } from '/v1js/save.js';
import { Quality, QUALITY_LEVELS } from '/v1js/quality.js';
import { MEGA_FOG } from '/v1js/mega.js';
import { PATCH, patchOf } from '/v1js/levelmap.js';
import { resolveRegionLook, scopeOfChunk, sanitizeOverrides, validateCeilOverrides } from '/v1js/region-looks.js';
import { buildDefaultSnapshotPayload, resolveStartupSnapshot } from '/v1js/default-snapshot.js';

const DEFAULT_SEED = 28;
const STREAM_RADIUS = 4;
const FOG_GREY = 0.22, FOG_DARK = 0;   // fog colour for lit halls / dark zones; it only darkens, and the finish pass lifts it on screen
const BUILD_BUDGET_MS = 3;
const POINT_POOL = 4;
const EXIT_RADIUS = 1.4;
const SAVE_NS = 'v1render';
const END_FADE = 2.0;
const TOY_COLORS = [0xe8463a, 0xf2c230, 0x3aa0e8, 0x46c06a];
const TONE = { aces: THREE.ACESFilmicToneMapping, agx: THREE.AgXToneMapping, neutral: THREE.NeutralToneMapping };

// Reference base colours used by js/chunkmesh.js so we can recover its baked light field cleanly.
const POOL_FLOOR_REF = [0.55, 0.82, 0.97];
const V1_REF = {
  [SURF_FLOOR]: [1, 0.985, 0.955],
  [SURF_WALL]: [0.85, 0.86, 0.86],
  [SURF_CEIL]: [0.74, 0.77, 0.79],
  [SURF_POOL]: [0.52, 0.78, 0.94],
};
const ZONE_TINT_INV = [[1.06, 1.05, 1.0], [1.04, 1.0, 0.92], [0.7, 0.88, 0.85], [0.3, 0.34, 0.45]];

const getJSON = async (u) => { const r = await fetch(u); if (!r.ok) throw new Error(`${u}: HTTP ${r.status}`); return r.json(); };
const linRGB = (c) => { const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return [k.r, k.g, k.b]; };
const srgbToLin = (v) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
const clamp = (v, lo, hi) => (v < lo ? lo : v > hi ? hi : v);

function parseSeed(raw) {
  if (raw === null || raw === '') return DEFAULT_SEED;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new Error(`v1render seed must be an integer 1..2147483647, got "${raw}"`);
  return n;
}

// Resolve workbench linear finishes for v1 surface classes (honoring per-region overrides & optional split wall/floor/pool finishes).
function resolveV1Finishes(matP, regionLook = null) {
  const base = (rgb, tileSize = matP.tileSize, groutWidth = matP.groutWidth, groutColor = matP.groutColor, tileVar = 0.16) => ({
    colour: linRGB(rgb),
    tileSize,
    groutWidth,
    groutColour: linRGB(groutColor),
    tileVar,
  });
  const fins = matP.finishes || {};
  const splitWall = fins.v1Wall || null;
  const splitFloor = fins.v1Floor || null;
  const floorRgb = regionLook ? regionLook.floorColor : (splitFloor ? splitFloor.colour : matP.floor);
  const wallRgb = regionLook ? regionLook.wallColor : (splitWall ? splitWall.colour : matP.wall);
  const ceilRgb = regionLook ? regionLook.ceilColor : matP.ceiling;
  const floorFinish = base(
    floorRgb,
    splitFloor?.tileSize ?? matP.tileSize,
    splitFloor?.groutWidth ?? matP.groutWidth,
    splitFloor?.groutColour ?? matP.groutColor,
    splitFloor?.tileVariation ?? 0.14,
  );
  const wallFinish = base(
    wallRgb,
    splitWall?.tileSize ?? matP.tileSize,
    splitWall?.groutWidth ?? matP.groutWidth,
    splitWall?.groutColour ?? matP.groutColor,
    splitWall?.tileVariation ?? 0.16,
  );
  return {
    [SURF_FLOOR]: floorFinish,
    [SURF_WALL]: wallFinish,
    [SURF_CEIL]: base(ceilRgb, Math.max(0.45, matP.tileSize * 2), matP.groutWidth * 0.8, matP.groutColor, 0.08),
    [SURF_POOL]: wallFinish,
  };
}

// Sample world-position local indoor light (lamp brightness, region lamp tint, bounceGain, ambientFloor, skyScale).
// Shared by slide tubes, metal rails, and dynamic floating props so objects match the room around them across chunks.
function sampleLocalLightRGB(world, fallbackL, wx, wz, lightP, getRegionLook, floodCache) {
  const cx = Math.floor(wx / CHUNK), cz = Math.floor(wz / CHUNK);
  const vL = world ? world.layout(cx, cz) : fallbackL;
  const ck = `${cx},${cz}`;
  let entry = floodCache.get(ck);
  if (!entry) {
    const lamps = vL.glow || vL.lamps || [];
    const floods = lamps.length ? lampFloods(lamps, (tx, tz) => {
      if (tx >= 0 && tz >= 0 && tx < CHUNK && tz < CHUNK) return vL.tiles[tz * CHUNK + tx] !== WALL;
      if (!world) return true;
      const [M, j] = world.cellOf(vL.ox + tx, vL.oz + tz);
      return M.tiles[j] !== WALL;
    }) : [];
    entry = { lamps, floods };
    floodCache.set(ck, entry);
  }
  const rl = getRegionLook ? getRegionLook(vL) : null;
  const gain = 0.44 * clamp(lightP.bounceGain, 0, 4.0);
  const lampEff = rl ? rl.lampGain : lightP.lampGain;
  const lampScale = lightP.lampGain > 1e-4 ? lampEff / lightP.lampGain : lampEff;
  const floorMin = vL.zone === 3 ? 0.28 : vL.cold ? 0.28 : 0.16;
  const amb = Math.max(0, rl ? rl.ambientFloor : lightP.ambientFloor);
  const skyEff = Math.max(0, rl ? rl.skyStrength : lightP.skyStrength);
  const lx = wx - vL.ox, lz = wz - vL.oz;
  const m = entry.lamps.length ? lightAt(entry.lamps, lx, lz, entry.floods) : 0;
  const luma = clamp(floorMin + (1 - floorMin) * Math.pow(clamp(0.4 + 1.15 * m, 0, 2.0), 1.15), floorMin, 1.8);
  const base = luma * gain * lampScale;
  return {
    r: base + amb,
    g: base + amb,
    b: base + amb,
    sky: skyEff,
  };
}

// Convert v1 chunkmesh static BufferGeometry into a PBR workbench-tiled BufferGeometry.
function adaptStaticGeometry(geo, L, finishes, lightP, regionLook = null, world = null, getRegionLook = null) {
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
  const aSkyScale = new Float32Array(n);
  const aGrout = new Float32Array(n);
  const aGroutCol = new Float32Array(n * 3);
  const aTileVar = new Float32Array(n);
  const aTileSeed = new Float32Array(n);

  const zt = L.zone >= 0 ? ZONE_TINT_INV[L.zone] : [1, 1, 1];
  const gain = 0.44 * clamp(lightP.bounceGain, 0, 4.0);
  const lampEff = regionLook ? regionLook.lampGain : lightP.lampGain;
  const lampScale = lightP.lampGain > 1e-4 ? lampEff / lightP.lampGain : lampEff;
  const floorMin = L.zone === 3 ? 0.28 : L.cold ? 0.28 : 0.16;
  const amb = Math.max(0, regionLook ? regionLook.ambientFloor : lightP.ambientFloor);
  const skyEff = Math.max(0, regionLook ? regionLook.skyStrength : lightP.skyStrength);
  aSkyScale.fill(skyEff);
  const floodCache = new Map();

  for (let i = 0; i < n; i++) {
    const tag = cls ? Math.round(cls.getX(i)) : SURF_WALL;
    const cr = col.getX(i), cg = col.getY(i), cb = col.getZ(i);
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);

    if (tag === SURF_METAL || tag === SURF_TUBE || tag === SURF_BOARD) {
      // Untiled prop (railing, ladder, bars, slide tube): sample true world-space lighting per vertex
      // so long cross-region slides reflect each end's room lamps, tint, ambientFloor, and sky openings.
      const boost = tag === SURF_TUBE ? 1.05 : 1.0;
      nextCol[i * 3] = srgbToLin(clamp(cr * boost, 0, 1));
      nextCol[i * 3 + 1] = srgbToLin(clamp(cg * boost, 0, 1));
      nextCol[i * 3 + 2] = srgbToLin(clamp(cb * boost, 0, 1));
      nextUv[i * 2] = 0.5; nextUv[i * 2 + 1] = 0.5;
      aGrout[i] = 0;
      aGroutCol[i * 3] = 1; aGroutCol[i * 3 + 1] = 1; aGroutCol[i * 3 + 2] = 1;
      aTileVar[i] = 0; aTileSeed[i] = 0;
      const wx = pos.getX(i), wz = pos.getZ(i);
      const sl = sampleLocalLightRGB(world, L, wx, wz, lightP, getRegionLook, floodCache);
      const shadeK = tag === SURF_TUBE ? (0.86 + 0.14 * Math.max(0, ny)) : 0.96;
      aInd[i * 3] = sl.r * shadeK;
      aInd[i * 3 + 1] = sl.g * shadeK;
      aInd[i * 3 + 2] = sl.b * shadeK;
      aSkyScale[i] = sl.sky;
      continue;
    }

    // Submerged floors and treads inherit the dry floor. Vertical faces inherit the wall finish.
    const poolFloor = tag === SURF_POOL && ny > 0.5;
    const fin = poolFloor ? finishes[SURF_FLOOR] : finishes[tag] || finishes[SURF_WALL];
    const ref = poolFloor ? POOL_FLOOR_REF : V1_REF[tag] || V1_REF[SURF_WALL];
    // Recover v1 baked light intensity (un-multiplying v1 reference base and zone tint).
    const lr = cr / Math.max(0.08, ref[0] * zt[0]);
    const lg = cg / Math.max(0.08, ref[1] * zt[1]);
    const lb = cb / Math.max(0.08, ref[2] * zt[2]);
    // Preserve sculpted bright/shadow contrast while lifting deep darks so B1/Zone 4 stay readable.
    const lift = (v) => clamp(floorMin + (1 - floorMin) * Math.pow(clamp(v, 0, 2.0), 1.15), floorMin, 1.8);
    // Carry only intensity from the legacy baked colours. The live palette supplies hue.
    const indirect = lift(0.2126 * lr + 0.7152 * lg + 0.0722 * lb) * gain * lampScale + amb;

    // Gentle directional shading across ceiling/wall/floor for crisp depth readability.
    const shadeK = ny < -0.5 ? 0.82 : ny > 0.5 ? 1.0 : 0.94;
    nextCol[i * 3] = fin.colour[0];
    nextCol[i * 3 + 1] = fin.colour[1];
    nextCol[i * 3 + 2] = fin.colour[2];
    aInd[i * 3] = indirect * shadeK;
    aInd[i * 3 + 1] = indirect * shadeK;
    aInd[i * 3 + 2] = indirect * shadeK;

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
  geo.setAttribute('aSkyScale', new THREE.BufferAttribute(aSkyScale, 1));
  geo.setAttribute('aGrout', new THREE.BufferAttribute(aGrout, 1));
  geo.setAttribute('aGroutCol', new THREE.BufferAttribute(aGroutCol, 3));
  geo.setAttribute('aTileVar', new THREE.BufferAttribute(aTileVar, 1));
  geo.setAttribute('aTileSeed', new THREE.BufferAttribute(aTileSeed, 1));
  return geo;
}

// Scale & tint indoor lamp emissive quads while keeping bright skylight/window panes tied to region skyStrength/sun.
function adaptLampGeometry(geo, lightP, regionLook) {
  if (!regionLook) return;
  const col = geo.attributes.color;
  const scale = lightP.lampGain > 1e-4 ? regionLook.lampGain / lightP.lampGain : regionLook.lampGain;
  const outerOn = (regionLook.skyStrength > 0.001 || lightP.sunStrength > 0.001) ? 1 : 0;
  const tint = regionLook.lampColor;
  for (let i = 0; i < col.count; i++) {
    const r = col.getX(i), g = col.getY(i), b = col.getZ(i);
    if (r >= 1.1) {
      if (!outerOn) col.setXYZ(i, 0, 0, 0);
      continue;
    }
    if (r <= 0.26 && g <= 0.26 && b <= 0.26) {
      if (scale <= 1e-4 && !outerOn) col.setXYZ(i, 0, 0, 0);
      continue;
    }
    col.setXYZ(i, clamp(r * scale * tint[0], 0, 1.5), clamp(g * scale * tint[1], 0, 1.5), clamp(b * scale * tint[2], 0, 1.5));
  }
  col.needsUpdate = true;
}

// Match random wall signs/graffiti brightness to adaptStaticGeometry so distant decals never glow in dark rooms.
function adaptSignGeometry(geo, L, lightP, regionLook = null) {
  const col = geo.attributes.color;
  const gain = 0.44 * clamp(lightP.bounceGain, 0, 4.0);
  const lampEff = regionLook ? regionLook.lampGain : lightP.lampGain;
  const lampScale = lightP.lampGain > 1e-4 ? lampEff / lightP.lampGain : lampEff;
  const floorMin = L.zone === 3 ? 0.28 : L.cold ? 0.28 : 0.16;
  const amb = Math.max(0, regionLook ? regionLook.ambientFloor : lightP.ambientFloor);
  const lift = (v) => clamp(floorMin + (1 - floorMin) * Math.pow(clamp(v, 0, 2.0), 1.15), floorMin, 1.8);
  for (let i = 0; i < col.count; i++) {
    const r = lift(col.getX(i)) * gain * lampScale + amb;
    const g = lift(col.getY(i)) * gain * lampScale + amb;
    const b = lift(col.getZ(i)) * gain * lampScale + amb;
    col.setXYZ(i, r * 0.94, g * 0.94, b * 0.94);
  }
  col.needsUpdate = true;
}

// Attenuate unlit wet-ripple overlay vertices with the local region's lighting so dark rooms stay pitch black.
function adaptWetOverlayGeometry(geo, L, lightP, regionLook) {
  const col = geo.attributes.color;
  if (!col) return;
  const lampEff = regionLook ? regionLook.lampGain : lightP.lampGain;
  const skyEff = regionLook ? regionLook.skyStrength : lightP.skyStrength;
  const ambEff = regionLook ? regionLook.ambientFloor : lightP.ambientFloor;
  const lampOn = clamp(lampEff * clamp(lightP.bounceGain, 0, 4.0), 0, 1);
  const outerOn = L.suns.length > 0 ? clamp(Math.max(skyEff, lightP.sunStrength * 0.5), 0, 1) : 0;
  const ambOn = clamp(Math.max(0, ambEff) * 8, 0, 1);
  const mul = Math.max(lampOn, outerOn, ambOn);
  if (mul >= 0.999) return;
  for (let i = 0; i < col.count; i++) {
    col.setXYZ(i, col.getX(i) * mul, col.getY(i) * mul, col.getZ(i) * mul);
  }
  col.needsUpdate = true;
}

function makeSignMaterial(atlas, fog, offset = -2, atmosUniforms = null) {
  const mat = new THREE.MeshBasicMaterial({
    map: atlas,
    vertexColors: true,
    alphaTest: 0.5,
    side: THREE.FrontSide,
    depthTest: true,
    depthWrite: true,
    polygonOffset: true,
    polygonOffsetFactor: offset,
    polygonOffsetUnits: 2 * offset,
  });
  mat.onBeforeCompile = (sh) => {
    if (atmosUniforms) {
      Object.assign(sh.uniforms, atmosUniforms);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nuniform vec3 uAtmosMul;')
        .replace('#include <color_fragment>', '#include <color_fragment>\ndiffuseColor.rgb *= uAtmosMul;');
    }
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
  };
  mat.customProgramCacheKey = () => `v1r-sign|fog:${fog ? fog.mode : 'none'}|at:${atmosUniforms ? 1 : 0}`;
  return mat;
}

function makeWorkbenchStaticMaterial(matP, waterP, fog, causticTime, v1Sun, atmosUniforms = null) {
  const tile = createTileMaterial(matP, true);
  tile.defines.TILE_VAR = '';
  const causticUniforms = {
    uV1CausTime: causticTime,
    uV1CausAmt: { value: waterP.caustics || 0 },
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
attribute float aSkyScale;
attribute float wetDepth;
attribute float surfaceClass;
flat varying float vSurface;
varying vec3 vInd;
varying float vSkyScale;
varying float vWetD;
varying vec3 vWpos;
varying vec3 vWNorm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vInd = aInd;
vSkyScale = aSkyScale;
vWetD = wetDepth;
vSurface = surfaceClass;
vWpos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vInd;
varying float vSkyScale;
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
// Continuous damp waterline transition on wet vertical walls only (dry walls have vWetD <= -90).
if (abs(vWNorm.y) < 0.45 && vWetD > -0.18 && vWetD < 0.08) {
  float damp = smoothstep(-0.16, 0.01, vWetD) * (1.0 - smoothstep(0.02, 0.08, vWetD));
  diffuseColor.rgb *= mix(1.0, 0.84, damp);
}
vec3 outerSky = ${v1Sun ? 'v1OuterSkyAmount(vWpos, vWNorm) * vSkyScale * uSkyColor' : 'vec3(0.0)'};
vec3 sunBounce = ${v1Sun ? 'v1SunBounceAmount(vWpos, vWNorm) * uSunLightColor' : 'vec3(0.0)'};
vec3 indLit = diffuseColor.rgb * (vInd + outerSky + sunBounce);
float litGate = clamp(max(vInd.r, max(vInd.g, vInd.b)) * 3.0 + ${v1Sun ? 'v1OuterSkyAmount(vWpos, vWNorm) * vSkyScale * 4.0 + v1SunBounceAmount(vWpos, vWNorm) * 4.0 + v1SunMask(vWpos) * step(0.001, uSunStrength)' : '0.0'}, 0.0, 1.0);
if (vWetD > 0.0 && abs(vWNorm.y) >= 0.45 && uV1CausAmt > 0.001 && litGate > 0.001) {
  float tt = uV1CausTime * uV1CausSpeed;
  vec2 q = vWpos.xz / max(uV1CausScale, 0.15);
  float c = 0.5 * (v1cLayer(q + vec2(0.31, 0.17) * tt, tt * 1.7) + v1cLayer(q / 0.73 + vec2(-0.23, 0.29) * tt, tt * 1.3 + 2.0));
  float fade = smoothstep(0.0, 0.08, vWetD) * exp(-vWetD / max(uV1CausFade, 0.2));
  indLit += diffuseColor.rgb * vec3(0.45, 0.85, 0.95) * (c / uV1CausMean) * 0.18 * uV1CausAmt * fade * litGate;
}
reflectedLight.indirectDiffuse += indLit;
reflectedLight.directDiffuse *= uAtmosMul;
reflectedLight.indirectDiffuse *= uAtmosMul;`);
    Object.assign(sh.uniforms, causticUniforms, atmosUniforms || { uAtmosMul: { value: new THREE.Vector3(1, 1, 1) } });
    if (v1Sun) v1Sun.patchTileShader(sh, THREE.ShaderChunk.lights_fragment_begin);
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
    patchGrout(sh, matP.bump);
  };
  tile.customProgramCacheKey = () => `v1r-tile|bump:${matP.bump.toFixed(2)}|fog:${fog ? fog.mode : 'none'}|sun:${v1Sun ? 1 : 0}|wl:1|at:1`;
  return tile;
}

function makeWorkbenchPropMaterial(v1Sun, fog, atmosUniforms = null) {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.42, metalness: 0.05 });
  mat.onBeforeCompile = (sh) => {
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', `#include <common>
attribute vec3 aInd;
attribute float aSkyScale;
varying vec3 vInd;
varying float vSkyScale;
varying vec3 vWpos;
varying vec3 vWNorm;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vInd = aInd;
vSkyScale = aSkyScale;
vWpos = (modelMatrix * vec4(transformed, 1.0)).xyz;
vWNorm = normalize(mat3(modelMatrix) * objectNormal);`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vInd;
varying float vSkyScale;
varying vec3 vWpos;
varying vec3 vWNorm;
uniform vec3 uAtmosMul;`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
vec3 outerSky = ${v1Sun ? 'v1OuterSkyAmount(vWpos, vWNorm) * vSkyScale * uSkyColor' : 'vec3(0.0)'};
vec3 sunBounce = ${v1Sun ? 'v1SunBounceAmount(vWpos, vWNorm) * uSunLightColor' : 'vec3(0.0)'};
reflectedLight.indirectDiffuse += diffuseColor.rgb * (vInd + outerSky + sunBounce);
reflectedLight.directDiffuse *= uAtmosMul;
reflectedLight.indirectDiffuse *= uAtmosMul;`);
    Object.assign(sh.uniforms, atmosUniforms || { uAtmosMul: { value: new THREE.Vector3(1, 1, 1) } });
    if (v1Sun) v1Sun.patchTileShader(sh, THREE.ShaderChunk.lights_fragment_begin);
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
  };
  mat.customProgramCacheKey = () => `v1r-prop|fog:${fog ? fog.mode : 'none'}|sun:${v1Sun ? 1 : 0}|occ:1|at:1`;
  return mat;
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
  constructor(scene, mats, ctxFn, waterSys, v1Sun, getMat, getLight, getRegionLook, getVisState) {
    this.scene = scene;
    this.mats = mats;
    this.ctxFn = ctxFn;
    this.waterSys = waterSys;
    this.v1Sun = v1Sun;
    this.getMat = getMat;
    this.getLight = getLight;
    this.getRegionLook = getRegionLook;
    this.getVisState = getVisState;
    this.loaded = new Map();
    this.queue = [];
    this.stale = [];
    this.job = null;
    this.world = null;
    this.pcx = NaN; this.pcz = NaN; this.radius = -1;
    this.playerLv = 0;
    this.toys = {};
    this.floodCache = new Map();
    this.lampSkip = null;
    this.pureGeoMode = false;
  }

  applyComponentVisibility() {
    const vis = this.getVisState ? this.getVisState() : { floaters: true, signs: true };
    for (const c of this.loaded.values()) {
      for (const m of c.toys) m.visible = vis.floaters !== false;
      if (c.signMesh) c.signMesh.visible = vis.signs !== false;
    }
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
    this.floodCache.clear();
  }

  dispose(c) {
    this.scene.remove(c.group);
    this.waterSys.removeChunk(`${c.cx},${c.cz}`);
    this.v1Sun.markDirty();
    for (const m of c.group.children) if (!m.userData.shared) m.geometry.dispose();
  }

  rebuildAllStatic() {
    this.stale = [...this.loaded.values()];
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
    const ctx = {
      ...this.ctxFn(cx, cz, L),
      rich: true,
      sunExternal: true,
      hideLampFaces: this.getRegionLook(L).lampGain === 0,
      lampSkip: this.lampSkip || undefined,
    };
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
    const curLight = this.getLight();
    const regionLook = this.getRegionLook(L);
    if (this.world.roomPack) {
      const rooms = this.world.hallsIn(L.ox, L.oz, L.ox + CHUNK, L.oz + CHUNK).filter((h) => h.kind === 'room');
      for (const g of [geo.static, geo.lamps, geo.signs, geo.guideSigns, geo.water]) cutRooms(g, rooms);
    }
    const visState = this.getVisState ? this.getVisState() : { floaters: true, signs: true };
    if (geo.static) {
      adaptStaticGeometry(geo.static, L, resolveV1Finishes(this.getMat(), regionLook), curLight, regionLook, this.world, this.getRegionLook);
      const m = new THREE.Mesh(geo.static, this.mats.static);
      m.receiveShadow = true;
      m.castShadow = true;
      m.customDepthMaterial = this.v1Sun.depthMat;
      group.add(m);
    }
    if (geo.lamps) {
      adaptLampGeometry(geo.lamps, curLight, regionLook);
      group.add(new THREE.Mesh(geo.lamps, this.mats.lamp));
    }
    let signMesh = null;
    if (geo.signs) {
      adaptSignGeometry(geo.signs, L, curLight, regionLook);
      signMesh = new THREE.Mesh(geo.signs, this.mats.sign);
      signMesh.visible = visState.signs !== false;
      group.add(signMesh);
    }
    let guideSignMesh = null;
    if (geo.guideSigns) {
      // Guide signs are decoupled from ceiling lamp emissives & wall decal visibility toggle;
      // they follow ambient/local lighting and fog, and stay dark when all light sources are off.
      adaptSignGeometry(geo.guideSigns, L, curLight, regionLook);
      guideSignMesh = new THREE.Mesh(geo.guideSigns, this.mats.sign);
      guideSignMesh.visible = true;
      group.add(guideSignMesh);
    }
    let lampFaces = 0;
    if (geo.lamps && geo.lamps.index) lampFaces = geo.lamps.index.count / 6;
    if (geo.abyss) group.add(new THREE.Mesh(geo.abyss, this.mats.abyss));
    if (geo.water) {
      adaptWetOverlayGeometry(geo.water, L, curLight, regionLook);
      const m = new THREE.Mesh(geo.water, this.mats.wetOverlay);
      m.renderOrder = 2;
      group.add(m);
    }
    for (const m of group.children) m.matrixAutoUpdate = false;
    addLandmarks(this, group, L, ctx.ceil, regionLook);
    const toys = geo.floaters.map((f) => {
      const tk = f.kind + f.color;
      this.toys[tk] ||= toyGeometry(f.kind, f.color);
      const g = this.toys[tk].clone();
      const vn = g.attributes.position.count;
      const aInd = new Float32Array(vn * 3);
      const aSky = new Float32Array(vn);
      g.setAttribute('aInd', new THREE.BufferAttribute(aInd, 3));
      g.setAttribute('aSkyScale', new THREE.BufferAttribute(aSky, 1));
      const m = new THREE.Mesh(g, this.mats.prop);
      m.userData = { shared: false, f, lastLx: NaN, lastLz: NaN, layout: L };
      m.position.set(f.x, f.y, f.z);
      m.castShadow = true;
      m.receiveShadow = true;
      m.visible = visState.floaters !== false;
      this.updateToyLight(m, curLight);
      group.add(m);
      return m;
    });
    group.matrixAutoUpdate = false;
    this.scene.add(group);
    const vis = replace ? replace.group.visible : floorVisible(L.lv, this.playerLv);
    group.visible = vis;
    const lampScale = curLight.lampGain > 1e-4 ? regionLook.lampGain / curLight.lampGain : regionLook.lampGain;
    this.waterSys.setChunk(k, this.world, L, {
      tint: regionLook.waterColor,
      deepTint: regionLook.waterDeepColor,
      lampScale,
      ambientFloor: regionLook.ambientFloor,
      skyStrength: regionLook.skyStrength,
    });
    this.v1Sun.markDirty();

    // Collect world-space light anchor points for nearby indoor lamps only (sun comes from v1Sun).
    const lampAnchors = [];
    for (const l of L.lamps) {
      const lx = L.ox + l.x + l.w / 2, lz = L.oz + l.z + l.d / 2;
      const ly = (l.y !== undefined ? l.y : (ctx.ceil + L.baseY) - 0.15);
      lampAnchors.push({ x: lx, y: ly, z: lz, k: l.k, L });
    }

    this.loaded.set(k, {
      cx, cz, group, layout: L, ceil: ctx.ceil, toys, signMesh, guideSignMesh, lampAnchors, lampFaces,
      guideZone: ctx.guide && geo.guide ? ctx.guide.zone : null, guideKey: guideKey(ctx.guide),
    });
  }

  updateToyLight(m, lightP) {
    const sl = sampleLocalLightRGB(this.world, m.userData.layout, m.position.x, m.position.z, lightP, this.getRegionLook, this.floodCache);
    const indAttr = m.geometry.attributes.aInd;
    const skyAttr = m.geometry.attributes.aSkyScale;
    const ia = indAttr.array, sa = skyAttr.array;
    for (let i = 0; i < sa.length; i++) {
      ia[i * 3] = sl.r;
      ia[i * 3 + 1] = sl.g;
      ia[i * 3 + 2] = sl.b;
      sa[i] = sl.sky;
    }
    indAttr.needsUpdate = true;
    skyAttr.needsUpdate = true;
    m.userData.lastLx = m.position.x;
    m.userData.lastLz = m.position.z;
  }

  refreshAllToyLights() {
    this.floodCache.clear();
    const lightP = this.getLight();
    for (const c of this.loaded.values()) {
      for (const m of c.toys) this.updateToyLight(m, lightP);
    }
  }

  animate(t) {
    const lightP = this.getLight();
    for (const c of this.loaded.values()) {
      if (!c.group.visible) continue;
      for (const m of c.toys) {
        const f = m.userData.f, a = t * 0.12 + f.phase;
        m.position.set(f.x + Math.cos(a) * 0.18, f.y + 0.02 + Math.sin(t * 1.4 + f.phase) * 0.025, f.z + Math.sin(a) * 0.18);
        m.rotation.set(Math.sin(t * 0.9 + f.phase) * 0.06, f.phase + t * 0.07, Math.cos(t * 1.1 + f.phase) * 0.06);
        if (!(Math.hypot(m.position.x - m.userData.lastLx, m.position.z - m.userData.lastLz) < 0.06)) {
          this.updateToyLight(m, lightP);
        }
      }
    }
  }

  flush(px, pz, radius) {
    this.update(px, pz, radius, 0);
    while (this.queue.length || this.stale.length || this.job) this.update(px, pz, radius, Infinity);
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

export async function bootV1Render(q, wb, fail) {
  try {
    const seed = parseSeed(q.get('v1render'));
    const SHOT = q.has('shot');
    const DEV_MODE = q.has('panel');
    const fallbackIds = {
      light: 'light-test-sky',
      water: 'deep-demo',
      material: 'split-pool-wall',
      finish: 'neutral',
      feel: 'mid',
    };
    const loadPreset = async (kind, id) => {
      const raw = await getJSON(`/looks/${kind}/${encodeURIComponent(id)}.json`);
      const bad = checkPreset(kind, raw);
      if (bad.length) throw new Error(`${kind} preset "${id}": ${bad.slice(0, 3).join('; ')}`);
      return fillDefaults(kind, raw);
    };
    let savedSnapshot = null;
    let snapshotWarning = null;
    try {
      const snapResp = await fetch('/looks-api/default-snapshot');
      if (snapResp.ok) {
        const snapData = await snapResp.json();
        if (snapData && snapData.exists && snapData.snapshot) savedSnapshot = snapData.snapshot;
      } else {
        snapshotWarning = `Default snapshot load failed (HTTP ${snapResp.status}): ${await snapResp.text()}`;
        console.warn(snapshotWarning);
      }
    } catch (err) {
      snapshotWarning = `Default snapshot unreadable: ${err.message || err}`;
      console.warn(snapshotWarning);
    }
    const startup = await resolveStartupSnapshot({
      snapshot: savedSnapshot,
      urlParams: q,
      fallbackIds,
      loadPreset,
      fillPreset: fillDefaults,
    });
    const { ids, look } = startup;

    const settings = loadSettings();
    let touchMode = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
    const quality = new Quality(settings.quality, touchMode);
    let lastNonZeroVol = settings.volume > 0 ? settings.volume : 0.8;
    const qualityLabel = () => `${QUALITY_LEVELS[quality.level].name}・解析度 ×${quality.pixelRatio.toFixed(1)}`;
    let ui = null;
    let panelOpen = false;
    let mode = SHOT ? 'playing' : 'title';
    let endTimer = 0;
    let runs = 0;
    let saveTimer = 0;
    let redraw = 2;

    const size = SHOT ? { x: 1280, y: 720 } : { x: innerWidth, y: innerHeight };
    const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(SHOT ? Math.min(window.devicePixelRatio || 1, 1.5) : quality.pixelRatio);
    renderer.setSize(size.x, size.y);
    const setTone = (l) => {
      renderer.toneMapping = TONE[l.toneMapping] ?? THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = l.exposure;
    };
    setTone(look.light);
    document.body.append(renderer.domElement);
    renderer.domElement.id = 'view';

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(72, size.x / size.y, 0.05, 160);
    camera.rotation.order = 'YXZ';

    // Atmospheric fog using workbench kit/fog.js (integrated into both tiles and planar water).
    // Far fog, picked in the panel and kept in this browser: grey (dark halls stay dark) or v1's black.
    const FOG_KEY = 'wb-v1-fog';
    let fogMode = 'grey';
    try { if (localStorage.getItem(FOG_KEY) === 'black') fogMode = 'black'; } catch { /* storage blocked */ }
    const setFogMode = (mode) => {
      fogMode = mode === 'black' ? 'black' : 'grey';
      try { localStorage.setItem(FOG_KEY, fogMode); } catch { /* lasts for this page */ }
      frame(0);
    };
    const fog = createRoomFog({ color: [FOG_GREY, FOG_GREY, FOG_GREY], near: 12, far: 54, strength: 1, mode: 'radial', darkenOnly: true });
    scene.background = new THREE.Color(0x000000);

    // Ambient floor is resolved cleanly via resolveStartupSnapshot (keeps saved values and explicit zeros).

    // Workbench lighting: unified shadowed sun + localized sky bounce (v1-sun.js) + dynamic pool of local indoor PointLights.
    // Global HemisphereLight stays at 0 so skylight never leaks through walls into sealed rooms.
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x5c727d, 0);
    scene.add(hemi);
    const v1Sun = createV1SunSystem(renderer, scene, look.light);

    const pointLights = [];
    const pointSlots = [];
    for (let i = 0; i < POINT_POOL; i++) {
      const pl = new THREE.PointLight(0xfff4e0, 0, 14, 2);
      scene.add(pl);
      pointLights.push(pl);
      pointSlots.push({ key: null, x: 0, y: 0, z: 0, r: 1, g: 1, b: 1, intensity: 0, target: 0 });
    }
    const atmosUniforms = { uAtmosMul: { value: new THREE.Vector3(1, 1, 1) } };
    const sceneTint = new THREE.Vector3(1, 1, 1);
    const targetTint = new THREE.Vector3();
    const atmosState = {
      fogK: 1,
      fogGrey: FOG_GREY,
      megaK: 0,
      zoneK: 1,
      lampMul: [1, 1, 1],
      waterMul: [1, 1, 1],
      sunMul: [1, 1, 1],
      causticsMul: 1,
      fogFar: 54,
      manualVisited: null,
      manualElapsed: null,
    };

    const causticTime = { value: 0 };
    const rippleTex = makeRippleTexture();
    const glowTex = makeGlowTexture();
    let regionOverrides = startup.regionOverrides;
    if (!startup.fromSnapshot) {
      try {
        const ovResp = await fetch('/looks-api/region-overrides');
        if (ovResp.ok) regionOverrides = sanitizeOverrides(await ovResp.json());
      } catch { regionOverrides = {}; }
    }
    const [landmarks, referenceRoom] = await Promise.all([
      loadLandmarks(getJSON, loadPreset, look.material),
      getJSON('/rooms/pool15.room.json'),
    ]);
    const regionBase = () => ({ ...look, landmarkColours: landmarks.colours });
    const getRegionLook = (L) => resolveRegionLook(regionOverrides, L, regionBase());

    const signAtlas = makeSignAtlas();
    const mats = {
      static: makeWorkbenchStaticMaterial(look.material, look.water, fog, causticTime, v1Sun, atmosUniforms),
      lamp: makeSignMaterial(signAtlas, fog, -1, atmosUniforms),
      pilot: makeSignMaterial(null, fog, 0),
      sign: makeSignMaterial(signAtlas, fog, -2, atmosUniforms),
      wetOverlay: new THREE.MeshBasicMaterial({ map: rippleTex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      prop: makeWorkbenchPropMaterial(v1Sun, fog, atmosUniforms),
      abyss: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    };

    // World generation options (applied on reload with same seed) and live component visibility toggles.
    const genState = { ...startup.genState };
    const appliedGenState = { ...startup.genState };
    const visState = { ...startup.visState };
    const wetState = { ...startup.wetState };
    const makeWorldOpts = () => {
      const ov = regionOverrides || {};
      const hasCeilKey = (sc) => ov[sc] && (ov[sc].ceilMin !== undefined || ov[sc].ceilMax !== undefined || ov[sc].ceilStepFreq !== undefined);
      const rn = resolveRegionLook(ov, 'normal', look);
      const rb = resolveRegionLook(ov, 'b1', look);
      const ceilZones = {};
      for (const zi of [0, 1, 2, 3]) {
        const sc = `z${zi}`;
        if (hasCeilKey(sc) || hasCeilKey('global') || hasCeilKey(zi === 3 ? 'b1' : 'normal')) {
          const rz = resolveRegionLook(ov, sc, look);
          ceilZones[sc] = { min: rz.ceilMin, max: rz.ceilMax };
        }
      }
      return {
        referenceRoom,
        cleanTerrain: true,
        noScatterPillars: true,
        noShortWalls: !genState.shortWalls,
        noWallStubs: !new URLSearchParams(location.search).has('stubs'),   // &stubs=1 keeps them, to compare
        reuseWallSpace: new URLSearchParams(location.search).has('reuse') && !new URLSearchParams(location.search).has('stubs'),   // &reuse=1 trial
        poolFreq: clamp(genState.poolFreqPct / 100, 0, 1),
        poolShare: clamp(genState.poolSharePct / 100, 0, 1),
        ceilNormal: { min: rn.ceilMin, max: rn.ceilMax, stepFreq: rn.ceilStepFreq },
        ceilB1: { min: rb.ceilMin, max: rb.ceilMax, stepFreq: rb.ceilStepFreq },
        ceilZones: Object.keys(ceilZones).length ? ceilZones : undefined,
      };
    };

    // Instantiate latest v1 World with opt-in clean terrain, no scatter pillars, default no short walls,
    // and independent pool frequency/share (default v1 untouched).
    // plan=1: whole-room water and compositions, plus the authored rooms (room=<file key> puts one by the spawn)
    const PLAN = q.has('plan') || q.has('room') || q.has('hall');
    const halls = PLAN ? await loadHalls(getJSON, async (u) => (await fetch(u)).text(), q.get('room'), q.get('hall')) : null;
    const makeWorld = () => {
      const w = new World(seed, halls ? { ...makeWorldOpts(), plan: halls.plan } : makeWorldOpts());
      if (halls) w.roomPack = halls.pack;
      w.stepUp = look.feel.climbUp;
      w.stepDown = look.feel.climbDown;
      return w;
    };
    let world = makeWorld();
    const player = new Player();
    player.walkSpeedOverride = look.feel.walkSpeed;
    const waterSys = createV1WaterSystem(renderer, scene, look.water, look.light, size, fog, v1Sun);
    const finish = createFinish(renderer);
    const wet = new WetScreen();
    const items = new ItemSet(scene, glowTex);
    const audio = new AudioSys();
    audio.volume = settings.volume;
    const audioState = { muted: settings.volume <= 0, bgm: settings.bgm };

    const state = {
      visited: [false, false, false, false],
      found: new Set(),
      exitUnlocked: false,
      exitReached: false,
      zoneNow: -1,
      lastZone: -1,
      elapsed: 0,
      T: 0,
      wayKey: '',
      lastInWater: false,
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

    // Overhead guide beads: a trail of small depth-tested ceiling-clamped points along the walkable path ahead.
    const guideGroup = new THREE.Group();
    scene.add(guideGroup);
    const guideBeads = [];
    for (let i = 0; i < GUIDE_MAX_BEADS; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({
        map: glowTex, transparent: true, depthTest: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0,
      }));
      sp.renderOrder = 10;
      guideGroup.add(sp);
      guideBeads.push(sp);
    }
    const guide = guideBeads[0];
    const guideCache = { key: '', px: NaN, pz: NaN, pts: [], nextAt: -Infinity };

    const stairSpots = (pi, pj) => [[-1, 1], [3, 1], [1, -1], [1, 3]].map(([a, b]) => ({ x: (pi * PATCH + a) * CHUNK + 8, z: (pj * PATCH + b) * CHUNK + 8 }));
    const nearestSpot = (spots) => spots.reduce((a, b) => (Math.hypot(b.x - player.x, b.z - player.z) < Math.hypot(a.x - player.x, a.z - player.z) ? b : a));
    const currentTarget = () => {
      if (!world.zones.length || state.exitReached) return null;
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
      if (!tgt) return { ceil, T: state.T, guide: null };
      const c = new THREE.Color(tgt.color);
      const near = Math.hypot((cx + 0.5) * CHUNK - tgt.x, (cz + 0.5) * CHUNK - tgt.z) < 95;
      return { ceil, T: state.T, guide: near ? { x: tgt.x, z: tgt.z, zone: tgt.zone, color: [c.r, c.g, c.b] } : null };
    };

    const chunks = new V1RenderChunkManager(scene, mats, chunkContext, waterSys, v1Sun, () => look.material, () => look.light, getRegionLook, () => visState);
    chunks.landmarks = landmarks;
    chunks.setWorld(world);

    function measureLoadedPoolStats(r = 5) {
      const regWater = new Map();
      let openFloor = 0, poolWater = 0;
      const wetSet = new Set();
      const k2 = (x, z) => `${x},${z}`;
      const minX = -r * CHUNK, maxX = (r + 1) * CHUNK - 1;
      const minZ = -r * CHUNK, maxZ = (r + 1) * CHUNK - 1;
      for (let cz = -r; cz <= r; cz++) for (let cx = -r; cx <= r; cx++) {
        const L = world.layout(cx, cz);
        if (L.kind !== 'region' || L.lv !== 0) continue;
        for (let lz = 0; lz < CHUNK; lz++) for (let lx = 0; lx < CHUNK; lx++) {
          const wx = L.ox + lx, wz = L.oz + lz;
          const rid = world.regions.tileId(wx, wz);
          if (!regWater.has(rid)) {
            const P = world.regions.region(rid);
            if (!P.arche) regWater.set(rid, P.water);
          }
          const i = lz * CHUNK + lx, t = L.tiles[i];
          if (t === WALL) {
            if ((L.form[i] & FORM_CYL) && L.wet[i] === 1 && L.h[i] <= -0.39) wetSet.add(k2(wx, wz));
            continue;
          }
          if (t === SHALLOW || t === DEEP || (t === RAMP && L.wet[i] === 1)) {
            poolWater++; openFloor++; wetSet.add(k2(wx, wz));
          } else if (t === FLOOR || t === RAMP) openFloor++;
        }
      }
      const hMap = new Map(), vMap = new Map();
      let totalLen = 0;
      const push = (map, line, pos) => { let a = map.get(line); if (!a) { a = []; map.set(line, a); } a.push(pos); totalLen++; };
      for (let z = minZ; z <= maxZ; z++) for (let x = minX; x <= maxX; x++) {
        if (!wetSet.has(k2(x, z))) continue;
        if (!wetSet.has(k2(x + 1, z))) push(vMap, x + 1, z);
        if (!wetSet.has(k2(x - 1, z))) push(vMap, x, z);
        if (!wetSet.has(k2(x, z + 1))) push(hMap, z + 1, x);
        if (!wetSet.has(k2(x, z - 1))) push(hMap, z, x);
      }
      let segs = 0, shortSegs = 0;
      const scan = (map) => {
        for (const arr of map.values()) {
          arr.sort((a, b) => a - b);
          let run = 1;
          for (let i = 1; i < arr.length; i++) {
            if (arr[i] === arr[i - 1] + 1) run++;
            else { segs++; if (run < 4) shortSegs++; run = 1; }
          }
          if (arr.length) { segs++; if (run < 4) shortSegs++; }
        }
      };
      scan(hMap); scan(vMap);
      let totalRegs = 0, poolRegs = 0;
      for (const wt of regWater.values()) { totalRegs++; if (wt === 'pools') poolRegs++; }
      return {
        poolRegPct: +(100 * poolRegs / Math.max(1, totalRegs)).toFixed(1),
        waterPct: +(100 * poolWater / Math.max(1, openFloor)).toFixed(1),
        turnsPer100m: +(100 * segs / Math.max(1, totalLen)).toFixed(1),
        shortEdgePct: +(100 * shortSegs / Math.max(1, segs)).toFixed(1),
      };
    }

    let lastReloadReport = null;
    function snapshotArea(w, cx0, cz0, halfR, lv) {
      const map = new Map();
      for (let wz = cz0 - halfR; wz <= cz0 + halfR; wz++) {
        for (let wx = cx0 - halfR; wx <= cx0 + halfR; wx++) {
          const L = w.layout(Math.floor(wx / CHUNK), Math.floor(wz / CHUNK));
          if (L.lv !== lv) continue;
          const lx = wx - L.ox, lz = wz - L.oz;
          const i = lz * CHUNK + lx;
          const ceil = L.baseY + (L.ceilT ? L.ceilT[i] : (L.ceilFixed || 5));
          map.set(`${wx},${wz}`, {
            t: L.tiles[i],
            h: Math.round(L.h[i] * 100),
            wet: L.wet[i],
            c: Math.round(ceil * 100),
            kind: L.kind,
          });
        }
      }
      return map;
    }

    function applyReload(nextGen = {}) {
      const issues = validateCeilOverrides(regionOverrides, look);
      if (issues.length) {
        return { ok: false, issues, message: `Ceiling conflict: ${issues.map((i) => `${i.label} ${i.reason}`).join('; ')}` };
      }
      const prevGen = { ...genState };
      const px = player.x, pz = player.z, pyaw = player.yaw, ph = player.floorH;
      const pLv = Math.round(ph / LEVEL_H);
      const ptx = Math.floor(px), ptz = Math.floor(pz);
      const curLBefore = world.layout(Math.floor(px / CHUNK), Math.floor(pz / CHUNK));
      const sameSettings = (nextGen.shortWalls === undefined || Boolean(nextGen.shortWalls) === prevGen.shortWalls)
        && (nextGen.poolFreqPct === undefined || Number(nextGen.poolFreqPct) === prevGen.poolFreqPct)
        && (nextGen.poolSharePct === undefined || Number(nextGen.poolSharePct) === prevGen.poolSharePct);

      // Snapshot player's immediate 17x17 area and wider 64 m search band for change reporting.
      const beforeNear = snapshotArea(world, ptx, ptz, 8, pLv);
      const beforeWide = snapshotArea(world, ptx, ptz, 48, pLv);

      if (nextGen.shortWalls !== undefined) genState.shortWalls = Boolean(nextGen.shortWalls);
      if (nextGen.poolFreqPct !== undefined) genState.poolFreqPct = clamp(Number(nextGen.poolFreqPct), 0, 100);
      if (nextGen.poolSharePct !== undefined) genState.poolSharePct = clamp(Number(nextGen.poolSharePct), 0, 90);
      Object.assign(appliedGenState, genState);
      roomLayer?.clear();
      world = makeWorld();
      world.tension = state.T;
      guideCache.key = '';
      chunks.setWorld(world);
      items.setItems(world.items, state.found);

      let localTerrainChanged = 0, localCeilChanged = 0;
      for (const [k, a] of beforeNear) {
        const [wx, wz] = k.split(',').map(Number);
        const L = world.layout(Math.floor(wx / CHUNK), Math.floor(wz / CHUNK));
        if (L.lv !== pLv) continue;
        const i = (wz - L.oz) * CHUNK + (wx - L.ox);
        const c = Math.round((L.baseY + (L.ceilT ? L.ceilT[i] : (L.ceilFixed || 5))) * 100);
        if (L.tiles[i] !== a.t || Math.round(L.h[i] * 100) !== a.h || L.wet[i] !== a.wet) localTerrainChanged++;
        if (c !== a.c) localCeilChanged++;
      }

      // Find nearest changed walkable tile in wider neighborhood so player can optionally jump inspect it.
      let totalWideChanged = 0;
      let changedSpot = null, bestD = Infinity;
      for (const [k, a] of beforeWide) {
        const [wx, wz] = k.split(',').map(Number);
        const L = world.layout(Math.floor(wx / CHUNK), Math.floor(wz / CHUNK));
        if (L.lv !== pLv) continue;
        const i = (wz - L.oz) * CHUNK + (wx - L.ox);
        const c = Math.round((L.baseY + (L.ceilT ? L.ceilT[i] : (L.ceilFixed || 5))) * 100);
        const diff = L.tiles[i] !== a.t || Math.round(L.h[i] * 100) !== a.h || L.wet[i] !== a.wet || c !== a.c;
        if (!diff) continue;
        totalWideChanged++;
        const d = Math.hypot(wx + 0.5 - px, wz + 0.5 - pz);
        if (d < bestD && (L.tiles[i] === FLOOR || L.tiles[i] === SHALLOW) && player.canStand(world, wx + 0.5, wz + 0.5, L.h[i])) {
          bestD = d;
          changedSpot = { x: wx + 0.5, z: wz + 0.5, h: L.h[i], yaw: pyaw };
        }
      }

      const localChanged = localTerrainChanged + localCeilChanged;
      const inFixedLandmark = curLBefore.kind !== 'region';
      let reason = 'changed';
      let summary = `Local changes (17 × 17) · Terrain/water ${localTerrainChanged} · Ceiling ${localCeilChanged}`;
      if (localChanged === 0) {
        if (inFixedLandmark) {
          reason = 'fixed-landmark';
          summary = `Fixed room unchanged. ${totalWideChanged} cells changed nearby.`;
        } else if (sameSettings && totalWideChanged === 0) {
          reason = 'unchanged-settings';
          summary = 'Same settings. No changes nearby.';
        } else {
          reason = 'same-sample';
          summary = `Local area unchanged. ${totalWideChanged} cells changed nearby.`;
        }
      }
      lastReloadReport = {
        localTerrainChanged,
        localCeilChanged,
        localChanged,
        totalWideChanged,
        inFixedLandmark,
        sameSettings,
        reason,
        summary,
        changedSpot,
        returnSpot: { x: px, z: pz, h: ph, yaw: pyaw },
      };

      if (player.canStand(world, px, pz, ph)) {
        player.teleport(world, px, pz, pyaw, ph);
      } else {
        player.reset(SPAWN.x, SPAWN.z, pyaw, 0);
        player.settle(world, 0);
      }
      chunks.setLevel(Math.round(player.floorH / LEVEL_H));
      chunks.flush(player.x, player.z, STREAM_RADIUS);
      syncCamera();
      frame(0);
      return { ok: true, report: lastReloadReport };
    }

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

    const explorePct = () => state.visited.filter(Boolean).length * 15 + state.found.size * (40 / Math.max(1, world.items.length));
    const statsData = () => ({
      explore: explorePct(),
      distance: player.distance,
      elapsed: state.elapsed,
      found: state.found.size,
      zones: state.visited.map((v, i) => (v ? ZONE_NAMES[i] : null)).filter(Boolean),
    });
    function persist() {
      saveTimer = 0;
      if ((mode !== 'playing' && mode !== 'paused') || !world || player.riding) return;
      saveGame({
        seed: world.seed, x: player.x, z: player.z, h: player.floorH, yaw: player.yaw,
        visited: state.visited, found: [...state.found], elapsed: state.elapsed,
        distance: player.distance, last: state.lastZone, gen: 1,
      }, SAVE_NS);
    }

    function jumpTo(id, resumeAfter = false) {
      const site = world.reference;
      if (site && id === site.room.id) {
        const { pos, look: target } = site.camera;
        const dx = target[0] - pos[0], dz = target[2] - pos[2];
        player.teleport(world, site.x1 - pos[0], site.z1 - pos[2], Math.atan2(dx, dz), 0);
        player.pitch = Math.atan2(target[1] - pos[1], Math.hypot(dx, dz));
        chunks.setLevel(0);
        chunks.flush(player.x, player.z, STREAM_RADIUS);
        syncCamera();
        if (resumeAfter && !SHOT) { ui?.hideMenu(); beginPlaying(); }
        return true;
      }
      const entry = jumpEntries.find((t) => t.id === id);
      if (!entry) return false;
      const spot = entry.spot(world, canStand);
      if (!spot) { ui?.toast('item', `找不到 ${entry.label}`); return false; }
      player.teleport(world, spot.x, spot.z, spot.yaw, spot.h);
      chunks.setLevel(Math.round(player.floorH / LEVEL_H));
      chunks.flush(player.x, player.z, STREAM_RADIUS);
      syncCamera();
      if (resumeAfter && !SHOT) { ui?.hideMenu(); beginPlaying(); }
      ui?.toast('item', entry.label);
      return true;
    }

    function pickup(m) {
      const it = m.userData.item;
      if (state.found.has(it.id) || mode !== 'playing') return;
      state.found.add(it.id);
      m.visible = false;
      ui?.toast('item', it.name);
      audio.pickup();
      persist();
    }

    function beginPlaying() {
      mode = 'playing';
      door.visible = state.exitUnlocked;
      ui?.showPlaying();
      if (!panelOpen) input.setEnabled(true);
      audio.unlock();
      audio.resume();
      if (!touchMode && !SHOT && !panelOpen) input.requestLock();
    }

    function resetProgress() {
      state.visited = [false, false, false, false];
      state.found = new Set();
      state.lastZone = -1;
      state.elapsed = 0;
      state.exitUnlocked = false;
      state.exitReached = false;
      state.zoneNow = -1;
      state.T = 0;
      state.lastInWater = false;
      door.visible = false;
      wet.wet = 0;
      player.reset(SPAWN.x, SPAWN.z, 0, 0);
      player.settle(world, 0);
      items.setItems(world.items, state.found);
      chunks.setLevel(0);
      chunks.flush(player.x, player.z, STREAM_RADIUS);
    }

    function startNew() {
      resetProgress();
      beginPlaying();
      runs++;
      clearGame(SAVE_NS);
      persist();
    }

    function continueGame() {
      const s = loadGame(1, SAVE_NS);
      if (!s) { ui?.showTitle(false); return; }
      resetProgress();
      state.visited = s.visited;
      state.found = new Set(s.found);
      state.lastZone = s.last;
      state.elapsed = s.elapsed;
      items.setItems(world.items, state.found);
      const standing = () => canStand(player.x, player.z, player.floorH);
      const p = s.pos;
      if (p) player.teleport(world, p.x, p.z, p.yaw, p.h);
      if (!p || !standing()) {
        player.reset(SPAWN.x, SPAWN.z, 0, 0);
        player.settle(world, 0);
      }
      player.distance = s.distance;
      state.exitUnlocked = Boolean(world.exit) && state.visited.every(Boolean);
      door.visible = state.exitUnlocked;
      state.T = tensionTarget(state.visited.filter(Boolean).length, state.elapsed);
      runs++;
      chunks.setLevel(Math.round(player.floorH / LEVEL_H));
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
      ui?.showMenu(true, statsData());
      redraw = 2;
    }

    function resume() {
      if (mode === 'title') { ui?.hideMenu(); return; }
      if (mode !== 'paused') return;
      ui?.hideMenu();
      beginPlaying();
    }

    function toTitle() {
      persist();
      mode = 'title';
      input.setEnabled(false);
      audio.suspend();
      ui?.showTitle(Boolean(loadGame(1, SAVE_NS)));
    }

    function startEnding() {
      mode = 'ending';
      endTimer = 0;
      input.setEnabled(false);
      input.exitLock();
      clearGame(SAVE_NS);
      ui?.startEnding();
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
        if (panelOpen) return;
        if (mode === 'playing') pause();
        else if (mode === 'paused' && ui?.menuInGame) resume();
      },
      onLockLost: () => { if (mode === 'playing' && !panelOpen) pause(); },
      onClickCanvas: () => { if (mode === 'playing' && !touchMode && !SHOT && !panelOpen) input.requestLock(); },
    });
    input.setEnabled(SHOT);

    if (!SHOT) {
      const menuJumpEntries = world.reference
        ? [...jumpEntries, { id: world.reference.room.id, label: `${world.reference.room.id} 參考房` }]
        : jumpEntries;
      ui = mountV1UI({
        onStart: startNew,
        onContinue: continueGame,
        onPause: pause,
        onResume: resume,
        onToTitle: toTitle,
        onAgain: startNew,
        onSettings: (patch) => changeSettings(patch),
      }, {
        devMode: DEV_MODE,
        jumpTargets: menuJumpEntries,
        onJump: (id) => jumpTo(id, true),
      });
      ui.setHint(touchMode);
      ui.applySettings(settings);
      ui.setQualityLabel(qualityLabel());
      ui.setGrainVisible(quality.cfg.grain);
      ui.showTitle(Boolean(loadGame(1, SAVE_NS)));
      ui.enableStart();
      if (snapshotWarning) ui.toast('item', snapshotWarning);
      if (settings.showFps) ui.setFps(`-- fps · ${QUALITY_LEVELS[quality.level].name}`);

      const setTouchMode = (on) => {
        if (on === touchMode) return;
        touchMode = on;
        ui.setHint(on);
      };
      addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse' && (e.movementX || e.movementY)) setTouchMode(false); }, true);
      addEventListener('pointerdown', (e) => setTouchMode(e.pointerType === 'touch'), true);
      addEventListener('keydown', () => setTouchMode(false), true);

      const wakeAudio = () => { if (mode === 'playing') audio.resume(); };
      addEventListener('pointerdown', wakeAudio, true);
      addEventListener('keydown', wakeAudio, true);
      document.addEventListener('visibilitychange', () => {
        if (!document.hidden) return;
        if (mode === 'playing') pause();
        else persist();
      });
      if (DEV_MODE) {
        addEventListener('keydown', (e) => {
          if (e.ctrlKey || e.metaKey || e.altKey || /INPUT|SELECT|TEXTAREA/.test(e.target?.tagName || '')) return;
          const match = jumpEntries.find((t) => t.key === e.key);
          if (match) jumpTo(match.id, mode === 'paused');
        });
      }
    }

    function updateAudioGuide(tgt) {
      if (tgt) {
        if (!audioState.bgm) audio.setGuide('', 1);
        else if (tgt.zone < 0) audio.setGuide('music', 0.75);
        else if (tgt.zone < 2) audio.setGuide('music', 1);
        else audio.setGuide('sad', 0.85);
      } else {
        audio.setGuide('', 1);
      }
    }

    function applyQuality() {
      if (!SHOT) {
        renderer.setPixelRatio(quality.pixelRatio);
        renderer.setSize(size.x, size.y);
        waterSys.resize(size.x, size.y);
      }
      ui?.setGrainVisible(quality.cfg.grain);
      ui?.setQualityLabel(qualityLabel());
    }

    function changeSettings(patch, persistSettings = true) {
      if (!patch || typeof patch !== 'object') return { ...settings };
      if ('volume' in patch) {
        const vol = clamp(Number(patch.volume) || 0, 0, 1);
        settings.volume = vol;
        audioState.muted = vol <= 0;
        if (vol > 0) lastNonZeroVol = vol;
        audio.setVolume(vol);
      }
      if ('bgm' in patch) {
        settings.bgm = Boolean(patch.bgm);
        audioState.bgm = settings.bgm;
        updateAudioGuide(currentTarget());
      }
      if ('quality' in patch && ['auto', 'high', 'mid', 'low'].includes(patch.quality)) {
        settings.quality = patch.quality;
        quality.set(settings.quality);
        applyQuality();
      }
      if ('showFps' in patch) {
        settings.showFps = Boolean(patch.showFps);
        if (settings.showFps && ui) ui.setFps(`-- fps · ${QUALITY_LEVELS[quality.level].name}`);
      }
      if (persistSettings) saveSettings(settings);
      ui?.applySettings(settings);
      ui?.setQualityLabel(qualityLabel());
      redraw = 2;
      return { ...settings };
    }

    function toggleMute() {
      if (settings.volume > 0) changeSettings({ volume: 0 });
      else changeSettings({ volume: lastNonZeroVol > 0 ? lastNonZeroVol : 0.8 });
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
    const roomLayer = halls ? createRoomLayer(scene, () => mats.static, waterSys, halls.pack, (geo, cls, FACE, w, h) => {
      const tagOf = (f) => (f === FACE.floor || f === FACE.ramp || f === FACE.riser ? SURF_FLOOR : f === FACE.ceiling || f === FACE.soffit ? SURF_CEIL : f === FACE.railing || f === FACE.ladder || f === FACE.spiralStair ? SURF_METAL : SURF_WALL);
      const tags = Float32Array.from(cls, tagOf), col = new Float32Array(cls.length * 3);
      tags.forEach((t, i) => col.set(V1_REF[t] || V1_REF[SURF_WALL], i * 3));
      geo.setAttribute('surfaceClass', new THREE.BufferAttribute(tags, 1));
      geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
      geo.setAttribute('wetDepth', new THREE.BufferAttribute(new Float32Array(cls.length), 1));
      const L = w.layout(Math.floor((h.x - 1) / CHUNK), Math.floor((h.z - 1) / CHUNK)), regionLook = getRegionLook(L);
      adaptStaticGeometry(geo, L, resolveV1Finishes(look.material, regionLook), look.light, regionLook, w, getRegionLook);
    }) : null;
    // stand just outside the asked-for room's or composition's entrance, facing in
    const goToHall = () => {
      const h = world.forcedHall();
      if (!h) return false;
      let ax, az, nx, nz;
      if (h.kind === 'comp') {
        const [side, a, b] = halls.compositions[h.id].doors[0], mid = (a + b) / 2;
        [ax, az, nx, nz] = side === 'N' ? [mid, -2.5, 0, -1] : side === 'S' ? [mid, h.d + 2.5, 0, 1] : side === 'W' ? [-2.5, mid, -1, 0] : [h.w + 2.5, mid, 1, 0];
      } else {
        const P = halls.pack.rooms.get(h.id), [du, dv] = [...P.door][0].split(',').map(Number), mid = (P.door.size - 1) / 2;
        [ax, az, nx, nz] = P.side === 'N' ? [du + mid + 0.5, -2.5, 0, -1] : P.side === 'S' ? [du + mid + 0.5, Math.ceil(P.d) + 2.5, 0, 1]
          : P.side === 'W' ? [-2.5, dv + mid + 0.5, -1, 0] : [Math.ceil(P.w) + 2.5, dv + mid + 0.5, 1, 0];
      }
      player.teleport(world, h.ix + ax, h.iz + az, Math.atan2(nx, nz), 0);
      chunks.setLevel(0);
      chunks.flush(player.x, player.z, STREAM_RADIUS);
      return true;
    };
    if (q.has('jump')) jumpTo(q.get('jump'));
    if (q.get('room') || q.get('hall')) goToHall();
    syncCamera();

    // Deduplicated, wall-occluded, hysteresis-stabilized dynamic PointLights (keeps POINT_POOL=4 budget, no hard swaps).
    function hasLampLOS(px, pz, ax, az, lv) {
      const dist = Math.hypot(ax - px, az - pz);
      if (dist <= 1.2) return true;
      const steps = Math.min(28, Math.ceil(dist / 0.5));
      for (let s = 1; s < steps; s++) {
        const f = s / steps;
        const wx = Math.floor(px + (ax - px) * f), wz = Math.floor(pz + (az - pz) * f);
        const [M, idx] = world.cellOf(wx, wz);
        if (M.lv !== lv) return false;
        if (M.tiles[idx] === WALL && !(M.form[idx] & FORM_CYL)) return false;
      }
      return true;
    }
    const smoothstep = (e0, e1, x) => {
      const t = clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    };
    function updatePointLights(dt = 0) {
      const pLv = Math.round(player.floorH / LEVEL_H);
      const activeKeySet = new Set(pointSlots.map((s) => s.key).filter(Boolean));
      const dedup = new Map();
      for (const c of chunks.loaded.values()) {
        if (!c.group.visible || c.layout.lv !== pLv) continue;
        for (const a of c.lampAnchors) {
          const d2 = (a.x - player.x) ** 2 + (a.y - player.y) ** 2 + (a.z - player.z) ** 2;
          if (d2 >= 196) continue; // 14 m hard range matches PointLight distance
          const key = `${Math.round(a.x * 2)},${Math.round(a.y * 2)},${Math.round(a.z * 2)}`;
          if (dedup.has(key)) continue;
          const dist = Math.sqrt(d2);
          if (!hasLampLOS(player.x, player.z, a.x, a.z, pLv)) continue;
          const rl = getRegionLook(a.L);
          const baseInt = (a.k === 1 ? 1.15 : 0.75) * rl.lampGain;
          if (baseInt <= 0.001) continue;
          const fade = 1 - smoothstep(9.0, 14.0, dist);
          const rawScore = (baseInt * fade) / (1 + d2 * 0.08);
          // 1.35x hysteresis prevents micro-movement jitter from swapping equal-distance lamps.
          const score = activeKeySet.has(key) ? rawScore * 1.35 : rawScore;
          let r = 0.98, g = 0.98, b = 1.0;
          if (a.k === 2) { r = 0.55; g = 0.92; b = 0.96; }
          else if (a.k === 1) { r = 1.0; g = 0.97; b = 0.9; }
          if (rl.hasLampColor) {
            const lt = linRGB(rl.lampColor);
            r *= lt[0]; g *= lt[1]; b *= lt[2];
          }
          dedup.set(key, {
            key, x: a.x, y: a.y - 0.15, z: a.z,
            r: r * atmosState.lampMul[0], g: g * atmosState.lampMul[1], b: b * atmosState.lampMul[2],
            target: baseInt * fade, score,
          });
        }
      }
      const best = [...dedup.values()].sort((p, q2) => q2.score - p.score || p.key.localeCompare(q2.key)).slice(0, POINT_POOL);
      const bestMap = new Map(best.map((b) => [b.key, b]));
      const assigned = new Set();
      const blend = dt > 0 ? Math.min(1, dt * 6) : 1;

      // Pass 1: retain existing slot assignments smoothly.
      for (const s of pointSlots) {
        if (s.key && bestMap.has(s.key)) {
          const item = bestMap.get(s.key);
          assigned.add(s.key);
          s.x = item.x; s.y = item.y; s.z = item.z;
          s.r = item.r; s.g = item.g; s.b = item.b;
          s.target = item.target;
          s.intensity += (s.target - s.intensity) * blend;
        } else {
          s.target = 0;
          s.intensity += (0 - s.intensity) * blend;
          if (s.intensity < 0.015 || dt <= 0) { s.intensity = 0; s.key = null; }
        }
      }
      // Pass 2: assign incoming lamps into free slots (fade up cleanly from 0).
      for (const item of best) {
        if (assigned.has(item.key)) continue;
        const free = pointSlots.find((s) => s.key === null);
        if (!free) break;
        free.key = item.key;
        free.x = item.x; free.y = item.y; free.z = item.z;
        free.r = item.r; free.g = item.g; free.b = item.b;
        free.target = item.target;
        free.intensity = dt > 0 ? item.target * blend : item.target;
      }
      for (let i = 0; i < POINT_POOL; i++) {
        const pl = pointLights[i], s = pointSlots[i];
        pl.position.set(s.x, s.y, s.z);
        pl.color.setRGB(s.r, s.g, s.b);
        pl.intensity = s.intensity;
      }
    }

    // The reference room keeps its authored low sun; colour and strength still follow the region.
    let roomSun = null;
    function updateRoomSun() {
      const site = world.reference;
      const next = site && Math.round(player.floorH / LEVEL_H) === 0 ? referenceLight(site, player.x, player.z) : null;
      const key = next ? `${next.portal.wx},${next.portal.wz}` : null;
      if (key === roomSun) return;
      roomSun = key;
      v1Sun.setSunDir(next ? next.dir : WORKBENCH_SUN_DIR.toArray());
      v1Sun.setExtraSkies(next ? [next.portal] : []);
    }

    function updateAtmosphere(dt) {
      updateRoomSun();
      const vc = atmosState.manualVisited !== null ? atmosState.manualVisited : state.visited.filter(Boolean).length;
      const elap = atmosState.manualElapsed !== null ? atmosState.manualElapsed : state.elapsed;
      const targetT = tensionTarget(vc, elap);
      if (dt > 0) {
        state.T += (targetT - state.T) * Math.min(1, dt * 0.5);
        if (Math.abs(targetT - state.T) < 1e-4) state.T = targetT;
      } else if (atmosState.manualVisited !== null || atmosState.manualElapsed !== null) {
        state.T = targetT;
      }
      const T = state.T;
      world.tension = T;

      // One smoothly changing palette for the whole view, independent of mesh ownership.
      const pcx = Math.floor(player.x / CHUNK), pcz = Math.floor(player.z / CHUNK);
      const curL = world.layout(pcx, pcz);
      const palette = getRegionLook(curL).lampColor;
      // A black lamp setting may disable lamps, but must never black out daylight.
      targetTint.fromArray(palette).multiplyScalar(0.65).addScalar(0.35);
      sceneTint.lerp(targetTint, 1 - Math.exp(-2 * dt));
      const sky = look.light.skyTop;
      const grade = sceneTint.toArray().map((v, i) => v * (1 + (sky[i] - 1) * T));
      const dim = (amount) => grade.map(v => v * (1 - amount * T));
      const waterMul = dim(0.65);
      const sunMul = sky.map(v => 1 + (v - 1) * T);
      atmosUniforms.uAtmosMul.value.fromArray(dim(0.6));
      atmosState.lampMul = sunMul;
      atmosState.waterMul = waterMul;
      atmosState.sunMul = sunMul;
      atmosState.causticsMul = 1 - 0.7 * T;
      waterSys.setAtmosMul(waterMul[0], waterMul[1], waterMul[2]);
      if (mats.static.userData.causticUniforms) {
        mats.static.userData.causticUniforms.uV1CausAmt.value = (look.water.caustics || 0) * atmosState.causticsMul;
      }
      // Keep explicit zeros intact while cooling/dimming sun when sunStrength > 0.
      if (look.light.sunStrength > 0.001) {
        v1Sun.light.intensity = look.light.sunStrength * (1 - 0.65 * T);
        v1Sun.light.color.setRGB(
          look.light.sunColor[0] * sunMul[0],
          look.light.sunColor[1] * sunMul[1],
          look.light.sunColor[2] * sunMul[2],
          THREE.SRGBColorSpace,
        );
      }

      // Smooth regional fog transitions matching v1 fogK (B1=0.6) and megaK (mega=40m) plus black pool (z3=36m).
      const inMega = curL.kind === 'mega';
      const inB1 = curL.lv < 0;
      const inZ4 = curL.zone === 3;
      const fogBlend = dt > 0 ? Math.min(1, dt * 1.5) : 1;
      atmosState.fogK += ((inB1 ? 0.6 : 1.0) - atmosState.fogK) * fogBlend;
      atmosState.megaK += ((inMega ? 1.0 : 0.0) - atmosState.megaK) * fogBlend;
      atmosState.zoneK += ((inZ4 ? 0.667 : 1.0) - atmosState.zoneK) * fogBlend;
      const baseFar = (54 - 18 * T) * atmosState.fogK * atmosState.zoneK * quality.cfg.fogMul;
      const fogFar = baseFar + (Math.min(baseFar, MEGA_FOG) - baseFar) * atmosState.megaK;
      atmosState.fogFar = fogFar;
      // Distance settles to a grey in the lit halls, stays near black in the black pool and the basement.
      atmosState.fogGrey += ((inB1 || inZ4 || fogMode === 'black' ? FOG_DARK : FOG_GREY * (1 - T)) - atmosState.fogGrey) * fogBlend;
      if (fog) {
        fog.uniforms.uRoomFogColor.value.fill(atmosState.fogGrey);
        // where nothing is drawn the clear colour shows through, and the fog shader never touches it
        scene.background.setRGB(atmosState.fogGrey, atmosState.fogGrey, atmosState.fogGrey, THREE.SRGBColorSpace);
        fog.uniforms.uRoomFogFar.value = fogFar;
        fog.uniforms.uRoomFogNear.value = fogFar * 0.22;
      }

      // Update zone arrival: big centered title ONLY on first entry when player floor matches zone level.
      // Queue exit-unlock notice after the 4th zone big title finishes so they never overwrite each other.
      const z = world.zoneAtChunk(pcx, pcz);
      const zi = z ? z.index : -1;
      const pLv = Math.round(player.floorH / LEVEL_H);
      const zKey = z && pLv === z.level ? zi : -1;
      if (zKey !== state.zoneNow) {
        state.zoneNow = zKey;
        if (zKey >= 0) {
          state.lastZone = zKey;
          if (!state.visited[zKey]) {
            state.visited[zKey] = true;
            const unlocked = !state.exitUnlocked && state.visited.every(Boolean);
            if (unlocked) { state.exitUnlocked = true; door.visible = true; }
            chunks.refreshGuides();
            ui?.toast('zone', ZONE_NAMES[zKey], unlocked ? '出口已解鎖' : null);
            persist();
          }
        }
      }
      if (mode === 'playing' && state.exitUnlocked && !state.exitReached && Math.hypot(player.x - world.exit.x, player.z - world.exit.z) < EXIT_RADIUS && Math.abs(player.floorH - world.exit.level * LEVEL_H) < 1.5) {
        state.exitReached = true;
        startEnding();
      }

      // Sync doorway signs & overhead walkable path guide beads to shared currentTarget() (cross-floor stair routing).
      const tgt = currentTarget();
      const wayKey = tgt ? `${tgt.x},${tgt.z}` : '';
      if (wayKey !== state.wayKey) { state.wayKey = wayKey; chunks.refreshGuides(); }
      updateAudioGuide(tgt);
      audio.update(dt, player, state.T, tgt);
      if (tgt) {
        const gKey = `${tgt.x.toFixed(1)},${tgt.z.toFixed(1)},${tgt.zone},${Math.round(player.floorH / LEVEL_H)}`;
        if (guideCache.key !== gKey || simTime >= guideCache.nextAt) {
          // Refresh the trail every GUIDE_REFRESH_SEC (3 s), or immediately on target/floor/reload change.
          guideCache.key = gKey;
          guideCache.nextAt = simTime + GUIDE_REFRESH_SEC;
          guideCache.px = player.x;
          guideCache.pz = player.z;
          guideCache.pts = buildGuidePath(world, player.x, player.z, tgt);
          const beads = sampleGuideBeads(world, guideCache.pts, player.x, player.z, player.y, tgt, GUIDE_MAX_BEADS);
          for (let i = 0; i < guideBeads.length; i++) {
            const sp = guideBeads[i];
            const b = beads[i];
            if (!b) { sp.material.opacity = 0; sp.userData.baseOpacity = 0; continue; }
            sp.position.set(b.x, b.y, b.z);
            sp.scale.set(b.scale, b.scale, 1);
            sp.material.color.setHex(tgt.color);
            sp.userData.baseOpacity = b.opacity;
            sp.material.opacity = b.opacity;
          }
        }
        // Only hide a bead once the player passes right through it; positions stay completely fixed.
        for (const sp of guideBeads) {
          if (!sp.userData.baseOpacity) continue;
          const d = Math.hypot(sp.position.x - player.x, sp.position.z - player.z);
          sp.material.opacity = d < 1.2 ? 0 : sp.userData.baseOpacity;
        }
      } else {
        for (const sp of guideBeads) { sp.material.opacity = 0; sp.userData.baseOpacity = 0; }
      }
    }

    function apply(kinds) {
      const t0 = performance.now();
      setTone(look.light);
      if (kinds.has('feel')) {
        player.walkSpeedOverride = look.feel.walkSpeed;
        world.stepUp = look.feel.climbUp;
        world.stepDown = look.feel.climbDown;
      }
      hemi.intensity = 0;
      v1Sun.applyPreset(look.light);
      if (kinds.has('material') || kinds.has('light')) {
        const nextStatic = makeWorkbenchStaticMaterial(look.material, look.water, fog, causticTime, v1Sun, atmosUniforms);
        for (const c of chunks.loaded.values()) {
          for (const m of c.group.children) if (m.material === mats.static) m.material = nextStatic;
        }
        mats.static.dispose();
        mats.static = nextStatic;
        if (mats.sign) {
          const nextSign = makeSignMaterial(signAtlas, fog, -2, atmosUniforms);
          for (const c of chunks.loaded.values()) {
            for (const m of c.group.children) if (m.material === mats.sign) m.material = nextSign;
          }
          mats.sign.dispose();
          mats.sign = nextSign;
        }
        chunks.rebuildAllStatic();
        chunks.flush(player.x, player.z, STREAM_RADIUS);
        chunks.refreshAllToyLights();
      }
      if (kinds.has('water') || kinds.has('light')) {
        waterSys.update(look.water, look.light);
        if (mats.static.userData.causticUniforms) {
          const cu = mats.static.userData.causticUniforms;
          cu.uV1CausAmt.value = look.water.caustics || 0;
          cu.uV1CausScale.value = look.water.causticScale || 0.9;
          cu.uV1CausSpeed.value = look.water.causticSpeed || 0.35;
          cu.uV1CausFade.value = look.water.causticFade || 2.5;
        }
      }
      return performance.now() - t0;
    }

    let simTime = 0;
    let waterHidden = false;
    let reflEnabled = true;
    const pureGeoMat = new THREE.MeshNormalMaterial({ side: THREE.DoubleSide });
    function frame(dt) {
      if (dt > 0 && !wetState.paused) {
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
        } else if (mode === 'title') {
          player.yaw += dt * 0.04;
          wet.update(dt, 0, false, false);
        } else if (mode === 'ending') {
          endTimer += dt;
          wet.update(dt, 0, false, false);
          if (endTimer >= END_FADE) {
            mode = 'ended';
            audio.suspend();
            ui?.showEnd(statsData());
          }
        }
      }
      const lv = Math.round(player.floorH / LEVEL_H);
      chunks.setLevel(lv);
      chunks.update(player.x, player.z, STREAM_RADIUS, BUILD_BUDGET_MS);
      roomLayer?.update(world, player.x, player.z, look.material);
      chunks.animate(simTime);
      items.update(simTime, player.x, player.z, player.floorH);
      syncCamera();
      updateAtmosphere(dt);
      updatePointLights(dt);
      v1Sun.sync(chunks.loaded.values(), lv, player.x, player.y, player.z);
      causticTime.value = simTime;
      waterSys.setTime(simTime);
      waterSys.group.visible = !waterHidden;
      guideGroup.visible = false;
      if (!waterHidden) waterSys.renderReflections(camera);
      guideGroup.visible = true;
      renderer.render(scene, camera);
      finish.render(look.finish, 'full');
      wet.renderOverlay(renderer, wetState.distort && quality.cfg.distort);
    }

    frame(0);

    const api = {
      seed,
      get world() { return world; },
      player,
      chunks,
      waterSys,
      wet,
      genState,
      visState,
      wetState,
      appliedGenState,
      fromSnapshot: startup.fromSnapshot,
      snapshotWarning,
      jumpTo,
      applyReload,
      getLastReloadReport: () => lastReloadReport,
      measurePools: measureLoadedPoolStats,
      saveDefaultSnapshot: async () => {
        const payload = buildDefaultSnapshotPayload({
          ids,
          look,
          regionOverrides,
          genState: appliedGenState,
          visState,
          wetState,
        });
        const r = await fetch('/looks-api/default-snapshot', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(payload),
        });
        if (!r.ok) throw new Error(await r.text() || `HTTP ${r.status}`);
        return r.json();
      },
      setBounceEnabled: (on) => { v1Sun.setBounceEnabled(on); frame(0); },
      setSunDir: (dir) => { v1Sun.setSunDir(dir); frame(0); },
      setExtraWindows: (list) => { v1Sun.setExtraWindows(list); frame(0); },
      setExtraSkies: (list) => { v1Sun.setExtraSkies(list); frame(0); },
      setDoorBlocked: (wx, wz, lv, blocked) => { v1Sun.setDoorBlocked(wx, wz, lv, blocked); frame(0); },
      clearDoorOverrides: () => { v1Sun.clearDoorOverrides(); frame(0); },
      sampleFieldAt: (wx, wz) => v1Sun.sampleFieldAt(wx, wz),
      validateClerestory: (spec) => validateClerestoryOpening(world, { ...spec, sunDir: v1Sun.dir }),
      setSunlitLampSkip: (fn) => { chunks.lampSkip = fn || null; chunks.rebuildAllStatic(); chunks.flush(player.x, player.z, STREAM_RADIUS); frame(0); },
      setWaterHidden: (on) => { waterHidden = Boolean(on); frame(0); },
      setReflectionEnabled: (on) => {
        reflEnabled = Boolean(on);
        waterSys.update({ ...look.water, reflection: reflEnabled ? look.water.reflection : 0 }, look.light);
        frame(0);
      },
      setPureGeoMode: (on) => {
        chunks.pureGeoMode = Boolean(on);
        for (const c of chunks.loaded.values()) {
          for (const m of c.group.children) {
            if (m.userData.origMat) {
              if (!on) { m.material = m.userData.origMat; delete m.userData.origMat; }
            } else if (on && m.material === mats.static) {
              m.userData.origMat = m.material;
              m.material = pureGeoMat;
            }
          }
        }
        frame(0);
      },
      measureSceneStats: () => {
        let lampFaces = 0;
        for (const c of chunks.loaded.values()) if (c.group.visible) lampFaces += c.lampFaces || 0;
        const activePointLights = pointLights.filter((pl) => pl.intensity > 0.001).length;
        return { lampFaces, activePointLights, visibleChunks: [...chunks.loaded.values()].filter((c) => c.group.visible).length };
      },
      setComponentVisible: (kind, on) => {
        if (kind === 'floaters' || kind === 'signs') {
          visState[kind] = Boolean(on);
          chunks.applyComponentVisibility();
          frame(0);
        }
      },
      setWetDistort: (on) => { wetState.distort = Boolean(on); frame(0); },
      setPaused: (on) => { wetState.paused = Boolean(on); },
      stepWet: (dt, depth, moving, running) => {
        if (!wetState.paused) wet.update(dt, depth, moving, running);
        frame(0);
        return wet.wet;
      },
      setLightParam: (key, val) => {
        look.light[key] = val;
        apply(new Set(['light']));
        frame(0);
      },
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
      unlockAudio: () => { audio.unlock(); audio.resume(); },
      setAudioVolume: (v) => { changeSettings({ volume: v }); },
      setBgmEnabled: (on) => { changeSettings({ bgm: on }); },
      setSettings: (patch) => changeSettings(patch),
      toggleMute: () => { toggleMute(); return settings.volume; },
      start: startNew,
      pause,
      resume,
      toTitle,
      pointLightInfo: () => pointSlots.map((s) => ({
        key: s.key, pos: [Number(s.x.toFixed(2)), Number(s.y.toFixed(2)), Number(s.z.toFixed(2))],
        intensity: Number(s.intensity.toFixed(3)), target: Number(s.target.toFixed(3)),
      })),
      setFogMode,
      atmosphereInfo: () => ({
        T: Number(state.T.toFixed(4)),
        sceneTint: sceneTint.toArray(),
        fogFar: Number(atmosState.fogFar.toFixed(2)),
        fogK: Number(atmosState.fogK.toFixed(3)),
        fogGrey: Number(atmosState.fogGrey.toFixed(3)),
        megaK: Number(atmosState.megaK.toFixed(3)),
        zoneK: Number(atmosState.zoneK.toFixed(3)),
        causticsMul: Number(atmosState.causticsMul.toFixed(3)),
        statMul: atmosUniforms.uAtmosMul.value.toArray().map((n) => Number(n.toFixed(3))),
        lampMul: atmosState.lampMul.map((n) => Number(n.toFixed(3))),
        waterMul: atmosState.waterMul.map((n) => Number(n.toFixed(3))),
        sunMul: atmosState.sunMul.map((n) => Number(n.toFixed(3))),
      }),
      setTensionState: ({ visitedCount = null, elapsedSec = null } = {}) => {
        atmosState.manualVisited = visitedCount;
        atmosState.manualElapsed = elapsedSec;
        frame(0);
      },
      status: () => ({
        seed,
        mode,
        panelOpen,
        settings: { ...settings },
        quality: {
          setting: quality.setting,
          level: quality.level,
          pixelRatio: quality.pixelRatio,
          fogMul: quality.cfg.fogMul,
          grain: quality.cfg.grain,
          distort: quality.cfg.distort,
          label: qualityLabel(),
        },
        audio: {
          ready: audio.ready,
          sounds: Object.keys(audio.buf).length,
          failed: audio.failed,
          state: audio.ctx ? audio.ctx.state : 'none',
          volume: audio.volume,
          bgm: audioState.bgm,
          guide: audio.guideName,
          loadedKeys: Object.keys(audio.buf).sort(),
        },
        fromSnapshot: startup.fromSnapshot,
        snapshotWarning,
        ids: { ...ids },
        ambientFloor: look.light.ambientFloor,
        walkSpeed: player.walkSpeedOverride,
        genState: { ...appliedGenState },
        visState: { ...visState },
        wetDistort: wetState.distort,
        regionOverrides: JSON.parse(JSON.stringify(regionOverrides)),
        pos: [Number(player.x.toFixed(2)), Number(player.y.toFixed(2)), Number(player.z.toFixed(2))],
        floorH: Number(player.floorH.toFixed(2)),
        inWater: player.inWater,
        chunks: chunks.count,
        water: waterSys.stats(),
        sun: v1Sun.info(),
        visited: [...state.visited],
        exitUnlocked: state.exitUnlocked,
        exitReached: state.exitReached,
        beacon: { opacity: Number(guide.material.opacity.toFixed(3)), y: Number(guide.position.y.toFixed(2)), scale: Number(guide.scale.x.toFixed(2)) },
        guideBeads: guideBeads.filter((s) => s.material.opacity > 0.01).map((s) => ({ x: +s.position.x.toFixed(2), y: +s.position.y.toFixed(2), z: +s.position.z.toFixed(2), opacity: +s.material.opacity.toFixed(2) })),
        causticsAmt: mats.static.userData.causticUniforms ? mats.static.userData.causticUniforms.uV1CausAmt.value : 0,
        target: currentTarget(),
        regionScope: scopeOfChunk(world.layout(Math.floor(player.x / CHUNK), Math.floor(player.z / CHUNK))),
        found: state.found.size,
        zones: world.zones.map((z) => ({ index: z.index, name: ZONE_NAMES[z.index], x: z.x, z: z.z, level: z.level })),
      }),
      getRegionOverrides: () => JSON.parse(JSON.stringify(regionOverrides)),
      setRegionOverride: (scope, key, val) => {
        regionOverrides[scope] ||= {};
        regionOverrides[scope][key] = val;
        const clean = sanitizeOverrides(regionOverrides);
        for (const k of Object.keys(regionOverrides)) delete regionOverrides[k];
        Object.assign(regionOverrides, clean);
        chunks.rebuildAllStatic();
        chunks.flush(player.x, player.z, STREAM_RADIUS);
        chunks.refreshAllToyLights();
        frame(0);
      },
      resetRegionOverride: (scope) => {
        delete regionOverrides[scope];
        chunks.rebuildAllStatic();
        chunks.flush(player.x, player.z, STREAM_RADIUS);
        chunks.refreshAllToyLights();
        frame(0);
      },
      saveRegionOverrides: async () => {
        const r = await fetch('/looks-api/region-overrides', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(sanitizeOverrides(regionOverrides)),
        });
        if (!r.ok) throw new Error(`HTTP ${r.status}`);
        const clean = sanitizeOverrides(await r.json());
        for (const k of Object.keys(regionOverrides)) delete regionOverrides[k];
        Object.assign(regionOverrides, clean);
        return regionOverrides;
      },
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
        renderer.setPixelRatio(quality.pixelRatio);
        renderer.setSize(size.x, size.y);
        camera.aspect = size.x / size.y;
        camera.updateProjectionMatrix();
        waterSys.resize(size.x, size.y);
      };
      addEventListener('resize', fit);
      addEventListener('storage', (ev) => {
        if (ev.key === 'deepend.settings.v1') changeSettings(loadSettings(), false);
      });
      fit();

      const stats = createStats();
      if (q.has('panel')) {
        const { createPanel } = await import('./panel.js');
        await createPanel({
          worldPanel: true,
          look,
          ids,
          apply,
          loadPreset,
          listPresets: () => getJSON('/presets.json'),
          diag: { stats: stats.visible },
          onDiag: (key, v) => { if (key === 'stats') stats.setVisible(v); },
          setActive: (on) => { panelOpen = !on; if (mode === 'playing') input.setEnabled(on); },
        });
        const wbp = document.getElementById('wbp');
        if (wbp) {
          const { createWorldPanel } = await import('./region-panel.js');
          const panel = createWorldPanel(wbp);
          panel.mountDefaultAction(() => api.saveDefaultSnapshot());
          panel.mountScene({ fog: fogMode, onFog: setFogMode });
          panel.mountRegions({
            overrides: regionOverrides,
            getBaseLook: regionBase,
            onChange: () => {
              const clean = sanitizeOverrides(regionOverrides);
              for (const k of Object.keys(regionOverrides)) delete regionOverrides[k];
              Object.assign(regionOverrides, clean);
              chunks.rebuildAllStatic();
              chunks.flush(player.x, player.z, STREAM_RADIUS);
              frame(0);
            },
            onSave: () => api.saveRegionOverrides(),
          });
          panel.mountWorld({
            genState,
            visState,
            wetState,
            getStats: () => measureLoadedPoolStats(5),
            onApplyReload: (nextGen) => applyReload(nextGen),
            onJumpSpot: (spot) => {
              if (!spot) return;
              player.teleport(world, spot.x, spot.z, spot.yaw ?? player.yaw, spot.h ?? player.floorH);
              chunks.setLevel(Math.round(player.floorH / LEVEL_H));
              chunks.flush(player.x, player.z, STREAM_RADIUS);
              syncCamera();
              frame(0);
            },
            onVisChange: (kind, on) => api.setComponentVisible(kind, on),
            onWetChange: (key, on) => { if (key === 'distort') api.setWetDistort(on); },
          });
        }
      }

      let last = performance.now(), fpsTimer = 0, fpsFrames = 0;
      const loop = (now) => {
        stats.tick(now);
        const raw = (now - last) / 1000;
        const dt = Math.max(0, Math.min(0.1, raw));
        last = now;
        if ((mode === 'paused' || mode === 'ended') && !panelOpen && redraw <= 0) {
          requestAnimationFrame(loop);
          return;
        }
        if (redraw > 0) redraw--;
        if (mode === 'playing' && !wetState.paused && quality.sample(raw)) applyQuality();
        simTime += dt;
        frame(dt);
        if (raw > 0 && raw < 10) { fpsTimer += raw; fpsFrames++; }
        if (fpsTimer >= 0.5) {
          if (settings.showFps && ui) ui.setFps(`${Math.round(fpsFrames / fpsTimer)} fps · ${QUALITY_LEVELS[quality.level].name}`);
          fpsTimer = 0; fpsFrames = 0;
        }
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  } catch (e) {
    fail(e);
  }
}
