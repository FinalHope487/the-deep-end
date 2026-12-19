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
import { createV1SunSystem } from './v1-sun.js';

import { World, SPAWN, ZONE_NAMES, ZONE_COLORS, EXIT_COLOR } from '/v1js/world.js';
import { CHUNK, FLOOR, SHALLOW, DEEP, RAMP, WALL, FORM_CYL, LEVEL_H } from '/v1js/tiles.js';
import { buildChunkSteps, SURF_FLOOR, SURF_WALL, SURF_CEIL, SURF_POOL, SURF_METAL, SURF_TUBE } from '/v1js/chunkmesh.js';
import { Player } from '/v1js/player.js';
import { Input } from '/v1js/input.js';
import { ItemSet } from '/v1js/items.js';
import { JUMP_TARGETS } from '/v1js/jump.js';
import { WetScreen } from '/v1js/wet.js';
import { makeRippleTexture, makeGlowTexture, makeSignAtlas } from '/v1js/textures.js';
import { guideKey, staleGuideChunks, floorVisible } from '/v1js/guides.js';
import { tensionTarget } from '/v1js/atmosphere.js';
import { MEGA_FOG } from '/v1js/mega.js';
import { PATCH, patchOf } from '/v1js/levelmap.js';
import { resolveRegionLook, scopeOfChunk, sanitizeOverrides, validateCeilOverrides } from '/v1js/region-looks.js';

const DEFAULT_SEED = 28;
const STREAM_RADIUS = 4;
const BUILD_BUDGET_MS = 3;
const POINT_POOL = 4;
const EXIT_RADIUS = 1.4;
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

// Resolve workbench linear finishes for v1 surface classes (honoring per-region overrides).
function resolveV1Finishes(matP, regionLook = null) {
  const base = (rgb, tileSize = matP.tileSize, groutWidth = matP.groutWidth, groutColor = matP.groutColor, tileVar = 0.16) => ({
    colour: linRGB(rgb),
    tileSize,
    groutWidth,
    groutColour: linRGB(groutColor),
    tileVar,
  });
  const floorRgb = regionLook ? regionLook.floorColor : matP.floor;
  const wallRgb = regionLook ? regionLook.wallColor : matP.wall;
  const ceilRgb = regionLook ? regionLook.ceilColor : matP.ceiling;
  const floorFinish = base(floorRgb, matP.tileSize, matP.groutWidth, matP.groutColor, 0.14);
  return {
    [SURF_FLOOR]: floorFinish,
    [SURF_WALL]: base(wallRgb, matP.tileSize, matP.groutWidth, matP.groutColor, 0.16),
    [SURF_CEIL]: base(ceilRgb, Math.max(0.45, matP.tileSize * 2), matP.groutWidth * 0.8, matP.groutColor, 0.08),
    // Pool bottom & underwater pool walls keep floor tile finish and follow shared arch base color (never water tint).
    [SURF_POOL]: floorFinish,
  };
}

// Convert v1 chunkmesh static BufferGeometry into a PBR workbench-tiled BufferGeometry.
function adaptStaticGeometry(geo, L, finishes, lightP, regionLook = null) {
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
  const zoneAtmosphere = L.zone === 3 ? [0.68, 0.78, 0.94] : L.zone === 2 ? [0.76, 0.94, 0.9] : L.zone === 0 ? [1.03, 1.0, 0.94] : [1, 1, 1];
  const coldTint = L.cold ? [0.74, 0.92, 1.06] : [1, 1, 1];
  const gain = 0.44 * clamp(lightP.bounceGain, 0, 4.0);
  const lampEff = regionLook ? regionLook.lampGain : lightP.lampGain;
  const lampScale = lightP.lampGain > 1e-4 ? lampEff / lightP.lampGain : lampEff;
  const lampTint = regionLook ? linRGB(regionLook.lampColor) : [1, 1, 1];
  const floorMin = L.zone === 3 ? 0.28 : L.cold ? 0.28 : 0.16;
  const amb = Math.max(0, regionLook ? regionLook.ambientFloor : lightP.ambientFloor);
  const skyEff = Math.max(0, regionLook ? regionLook.skyStrength : lightP.skyStrength);
  aSkyScale.fill(skyEff);

  for (let i = 0; i < n; i++) {
    const tag = cls ? Math.round(cls.getX(i)) : SURF_WALL;
    const cr = col.getX(i), cg = col.getY(i), cb = col.getZ(i);
    const nx = nor.getX(i), ny = nor.getY(i), nz = nor.getZ(i);

    if (tag === SURF_METAL || tag === SURF_TUBE) {
      // Untiled prop (railing, ladder, bars, slide tube): keep vibrant colour, no grout.
      const boost = tag === SURF_TUBE ? 1.05 : 1.0;
      nextCol[i * 3] = srgbToLin(clamp(cr * boost, 0, 1));
      nextCol[i * 3 + 1] = srgbToLin(clamp(cg * boost, 0, 1));
      nextCol[i * 3 + 2] = srgbToLin(clamp(cb * boost, 0, 1));
      nextUv[i * 2] = 0.5; nextUv[i * 2 + 1] = 0.5;
      aGrout[i] = 0;
      aGroutCol[i * 3] = 1; aGroutCol[i * 3 + 1] = 1; aGroutCol[i * 3 + 2] = 1;
      aTileVar[i] = 0; aTileSeed[i] = 0;
      const indP = (tag === SURF_TUBE ? 0.52 : 0.44) * gain * lampScale;
      aInd[i * 3] = indP * lampTint[0] * coldTint[0] + amb;
      aInd[i * 3 + 1] = indP * lampTint[1] * coldTint[1] + amb;
      aInd[i * 3 + 2] = indP * lampTint[2] * coldTint[2] + amb;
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
    const ir = lift(lr) * gain * lampScale * lampTint[0] * zoneAtmosphere[0] * coldTint[0] + amb;
    const ig = lift(lg) * gain * lampScale * lampTint[1] * zoneAtmosphere[1] * coldTint[1] + amb;
    const ib = lift(lb) * gain * lampScale * lampTint[2] * zoneAtmosphere[2] * coldTint[2] + amb;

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
  const zoneAtmosphere = L.zone === 3 ? [0.68, 0.78, 0.94] : L.zone === 2 ? [0.76, 0.94, 0.9] : L.zone === 0 ? [1.03, 1.0, 0.94] : [1, 1, 1];
  const coldTint = L.cold ? [0.74, 0.92, 1.06] : [1, 1, 1];
  const gain = 0.44 * clamp(lightP.bounceGain, 0, 4.0);
  const lampEff = regionLook ? regionLook.lampGain : lightP.lampGain;
  const lampScale = lightP.lampGain > 1e-4 ? lampEff / lightP.lampGain : lampEff;
  const lampTint = regionLook ? linRGB(regionLook.lampColor) : [1, 1, 1];
  const floorMin = L.zone === 3 ? 0.28 : L.cold ? 0.28 : 0.16;
  const amb = Math.max(0, regionLook ? regionLook.ambientFloor : lightP.ambientFloor);
  const lift = (v) => clamp(floorMin + (1 - floorMin) * Math.pow(clamp(v, 0, 2.0), 1.15), floorMin, 1.8);
  for (let i = 0; i < col.count; i++) {
    const r = lift(col.getX(i)) * gain * lampScale * lampTint[0] * zoneAtmosphere[0] * coldTint[0] + amb;
    const g = lift(col.getY(i)) * gain * lampScale * lampTint[1] * zoneAtmosphere[1] * coldTint[1] + amb;
    const b = lift(col.getZ(i)) * gain * lampScale * lampTint[2] * zoneAtmosphere[2] * coldTint[2] + amb;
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

function makeSignMaterial(atlas, fog) {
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
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
  };
  mat.customProgramCacheKey = () => `v1r-sign|fog:${fog ? fog.mode : 'none'}`;
  return mat;
}

function makeWorkbenchStaticMaterial(matP, waterP, fog, causticTime, v1Sun) {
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
attribute float aSkyScale;
attribute float wetDepth;
varying vec3 vInd;
varying float vSkyScale;
varying float vWetD;
varying vec3 vWpos;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vInd = aInd;
vSkyScale = aSkyScale;
vWetD = wetDepth;
vWpos = (modelMatrix * vec4(transformed, 1.0)).xyz;`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vInd;
varying float vSkyScale;
varying float vWetD;
varying vec3 vWpos;
uniform float uV1CausTime, uV1CausAmt, uV1CausScale, uV1CausSpeed, uV1CausFade, uV1CausMean;
vec2 v1cHash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float v1cLayer(vec2 x, float ph) {
  vec2 n = floor(x), f = fract(x); float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 o = 0.5 + 0.35 * sin(ph + 6.2831853 * v1cHash2(n + g)); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  float v = 1.0 - smoothstep(0.0, 0.18, sqrt(d2) - sqrt(d1)); return v * v * v;
}`)
      .replace('#include <aomap_fragment>', `#include <aomap_fragment>
vec3 outerSky = ${v1Sun ? 'v1OuterSkyAmount(vWpos) * vSkyScale * uSkyColor' : 'vec3(0.0)'};
vec3 indLit = diffuseColor.rgb * (vInd + outerSky);
float litGate = clamp(max(vInd.r, max(vInd.g, vInd.b)) * 3.0 + ${v1Sun ? 'v1OuterSkyAmount(vWpos) * vSkyScale * 4.0 + v1SunMask(vWpos) * step(0.001, uSunStrength)' : '0.0'}, 0.0, 1.0);
if (vWetD > -0.35 && uV1CausAmt > 0.001 && litGate > 0.001) {
  float tt = uV1CausTime * uV1CausSpeed;
  vec2 q = vWpos.xz / max(uV1CausScale, 0.15);
  float c = 0.5 * (v1cLayer(q + vec2(0.31, 0.17) * tt, tt * 1.7) + v1cLayer(q / 0.73 + vec2(-0.23, 0.29) * tt, tt * 1.3 + 2.0));
  float fade = vWetD > 0.0
    ? smoothstep(0.0, 0.08, vWetD) * exp(-vWetD / max(uV1CausFade, 0.2))
    : 0.35 * (1.0 - smoothstep(0.0, 0.35, -vWetD));
  indLit += diffuseColor.rgb * vec3(0.45, 0.85, 0.95) * (c / uV1CausMean) * 0.18 * uV1CausAmt * fade * litGate;
}
reflectedLight.indirectDiffuse += indLit;`);
    Object.assign(sh.uniforms, causticUniforms);
    if (v1Sun) v1Sun.patchTileShader(sh, THREE.ShaderChunk.lights_fragment_begin);
    if (fog !== null) applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
    patchGrout(sh, matP.bump);
  };
  tile.customProgramCacheKey = () => `v1r-tile|bump:${matP.bump.toFixed(2)}|fog:${fog ? fog.mode : 'none'}|sun:${v1Sun ? 1 : 0}`;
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
    const ctx = { ...this.ctxFn(cx, cz, L), rich: true, sunExternal: true };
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
    const visState = this.getVisState ? this.getVisState() : { floaters: true, signs: true };
    if (geo.static) {
      adaptStaticGeometry(geo.static, L, resolveV1Finishes(this.getMat(), regionLook), curLight, regionLook);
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
    if (geo.abyss) group.add(new THREE.Mesh(geo.abyss, this.mats.abyss));
    if (geo.water) {
      adaptWetOverlayGeometry(geo.water, L, curLight, regionLook);
      const m = new THREE.Mesh(geo.water, this.mats.wetOverlay);
      m.renderOrder = 2;
      group.add(m);
    }
    for (const m of group.children) m.matrixAutoUpdate = false;
    const toys = geo.floaters.map((f) => {
      const tk = f.kind + f.color;
      this.toys[tk] ||= toyGeometry(f.kind, f.color);
      const m = new THREE.Mesh(this.toys[tk], this.mats.prop);
      m.userData = { shared: true, f };
      m.position.set(f.x, f.y, f.z);
      m.visible = visState.floaters !== false;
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
      cx, cz, group, layout: L, ceil: ctx.ceil, toys, signMesh, lampAnchors,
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
    .v1r-zone-title { position:fixed; left:50%; top:18%; transform:translateX(-50%); z-index:9;
      font:300 clamp(24px,6vw,40px)/1.2 system-ui,sans-serif; letter-spacing:0.4em; text-indent:0.4em;
      color:#fff; text-shadow:0 2px 18px rgba(0,0,0,0.45); white-space:nowrap;
      opacity:0; pointer-events:none; transition:opacity .5s ease; }
    .v1r-zone-title.show { opacity:1; }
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

  const zoneTitle = document.createElement('div');
  zoneTitle.id = 'v1r-zone-title';
  zoneTitle.className = 'v1r-zone-title';
  zoneTitle.setAttribute('aria-live', 'polite');
  let zoneTimer = null, zoneFollowTimer = null;
  const showZoneTitle = (text, followUp = null) => {
    if (zoneTimer) clearTimeout(zoneTimer);
    if (zoneFollowTimer) clearTimeout(zoneFollowTimer);
    zoneTitle.textContent = text;
    zoneTitle.classList.remove('show');
    void zoneTitle.offsetWidth;
    zoneTitle.classList.add('show');
    zoneTimer = setTimeout(() => {
      zoneTitle.classList.remove('show');
      zoneTimer = null;
      if (followUp) zoneFollowTimer = setTimeout(() => showZoneTitle(followUp), 350);
    }, 2400);
  };

  const help = document.createElement('div');
  help.className = 'v1r-help';
  help.textContent = ('ontouchstart' in window)
    ? '觸控：左半拖曳移動、右半拖曳轉視角｜點物件拾取'
    : 'WASD 移動 · Shift 跑 · 左鍵拖曳/點擊鎖定轉視角 · E 拾取 · 1–8 快速直達 · R 選房';

  document.body.append(hud, jumpBox, toast, zoneTitle, help);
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
    toast: showToast,
    zoneTitle: showZoneTitle,
    dispose() {
      if (timer) clearTimeout(timer);
      if (zoneTimer) clearTimeout(zoneTimer);
      if (zoneFollowTimer) clearTimeout(zoneFollowTimer);
      hud.remove(); jumpBox.remove(); toast.remove(); zoneTitle.remove(); help.remove(); style.remove();
    },
  };
}

export async function bootV1Render(q, wb, fail) {
  try {
    const seed = parseSeed(q.get('v1render'));
    const SHOT = q.has('shot');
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

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(72, size.x / size.y, 0.05, 160);
    camera.rotation.order = 'YXZ';

    // Atmospheric fog using workbench kit/fog.js (integrated into both tiles and planar water).
    const fog = createRoomFog({ color: [0.76, 0.84, 0.86], near: 12, far: 54, strength: 0.9, mode: 'radial' });
    scene.background = new THREE.Color().setRGB(0.76, 0.84, 0.86, THREE.SRGBColorSpace);

    // Default ambientFloor to 0 in v1render so turning lampGain to 0 inside sealed rooms goes pitch black
    // (original light-test-sky.json stays untouched for other workbench scenes).
    if (!q.has('ambientFloor')) look.light.ambientFloor = 0;

    // Workbench lighting: unified shadowed sun + localized sky bounce (v1-sun.js) + dynamic pool of local indoor PointLights.
    // Global HemisphereLight stays at 0 so skylight never leaks through walls into sealed rooms.
    const hemi = new THREE.HemisphereLight(0xeef6ff, 0x5c727d, 0);
    scene.add(hemi);
    const v1Sun = createV1SunSystem(renderer, scene, look.light);

    const pointLights = [];
    for (let i = 0; i < POINT_POOL; i++) {
      const pl = new THREE.PointLight(0xfff4e0, 0, 14, 2);
      scene.add(pl);
      pointLights.push(pl);
    }

    const causticTime = { value: 0 };
    const rippleTex = makeRippleTexture();
    const glowTex = makeGlowTexture();
    let regionOverrides = {};
    try {
      const ovResp = await fetch('/looks-api/region-overrides');
      if (ovResp.ok) regionOverrides = sanitizeOverrides(await ovResp.json());
    } catch { regionOverrides = {}; }
    const getRegionLook = (L) => resolveRegionLook(regionOverrides, L, look);

    const signAtlas = makeSignAtlas();
    const mats = {
      static: makeWorkbenchStaticMaterial(look.material, look.water, fog, causticTime, v1Sun),
      lamp: new THREE.MeshBasicMaterial({ map: signAtlas, vertexColors: true, alphaTest: 0.5, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      sign: makeSignMaterial(signAtlas, fog),
      wetOverlay: new THREE.MeshBasicMaterial({ map: rippleTex, vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }),
      prop: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.05 }),
      abyss: new THREE.MeshBasicMaterial({ vertexColors: true, fog: false }),
    };

    // World generation options (applied on reload with same seed) and live component visibility toggles.
    const genState = {
      shortWalls: false,    // default off per DECISIONS.md 2026-12-20
      poolFreqPct: 60,      // default trial 60% (original v1 was 45%)
      poolSharePct: 65,     // target share of usable open ground inside pool regions
    };
    const visState = {
      floaters: true,
      signs: true,
    };
    const wetState = {
      distort: true,
      paused: false,
    };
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
        cleanTerrain: true,
        noScatterPillars: true,
        noShortWalls: !genState.shortWalls,
        poolFreq: clamp(genState.poolFreqPct / 100, 0, 1),
        poolShare: clamp(genState.poolSharePct / 100, 0, 1),
        ceilNormal: { min: rn.ceilMin, max: rn.ceilMax, stepFreq: rn.ceilStepFreq },
        ceilB1: { min: rb.ceilMin, max: rb.ceilMax, stepFreq: rb.ceilStepFreq },
        ceilZones: Object.keys(ceilZones).length ? ceilZones : undefined,
      };
    };

    // Instantiate latest v1 World with opt-in clean terrain, no scatter pillars, default no short walls,
    // and independent pool frequency/share (default v1 untouched).
    let world = new World(seed, makeWorldOpts());
    const player = new Player();
    const waterSys = createV1WaterSystem(renderer, scene, look.water, look.light, size, fog, v1Sun);
    const finish = createFinish(renderer);
    const wet = new WetScreen();
    const items = new ItemSet(scene, glowTex);

    const state = {
      visited: [false, false, false, false],
      found: new Set(),
      exitUnlocked: false,
      exitReached: false,
      zoneNow: -1,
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

    // Overhead beacon: subtle high ceiling-mounted point of light pointing toward currentTarget()
    // (replaces the giant distant light ball; walls hide it via depthTest).
    const guide = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, transparent: true, depthTest: true, depthWrite: false, fog: false, blending: THREE.AdditiveBlending, opacity: 0,
    }));
    guide.renderOrder = 10;
    scene.add(guide);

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

    function applyReload(nextGen = {}) {
      const issues = validateCeilOverrides(regionOverrides, look);
      if (issues.length) {
        return { ok: false, issues, message: `天花板衝突：${issues.map((i) => `${i.label} ${i.reason}`).join('；')}` };
      }
      if (nextGen.shortWalls !== undefined) genState.shortWalls = Boolean(nextGen.shortWalls);
      if (nextGen.poolFreqPct !== undefined) genState.poolFreqPct = clamp(Number(nextGen.poolFreqPct), 0, 100);
      if (nextGen.poolSharePct !== undefined) genState.poolSharePct = clamp(Number(nextGen.poolSharePct), 0, 90);
      const px = player.x, pz = player.z, pyaw = player.yaw, ph = player.floorH;
      world = new World(seed, makeWorldOpts());
      world.tension = state.T;
      chunks.setWorld(world);
      items.setItems(world.items, state.found);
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
      return { ok: true };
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

    let hud = null;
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
      if (state.found.has(it.id)) return;
      state.found.add(it.id);
      m.visible = false;
      hud?.toast(`拾取：${it.name}（${state.found.size}/${world.items.length}）`);
    }

    const input = new Input(renderer.domElement, {
      onJoy: () => {},
      onTap: (x, y) => {
        const m = items.pick(camera, x, y, player.x, player.z, player.floorH);
        if (m) pickup(m);
      },
      onInteract: () => {
        const m = items.nearest(player.x, player.z, player.floorH);
        if (m) pickup(m);
      },
      onPauseKey: () => {},
      onLockLost: () => {},
      onClickCanvas: () => { if (!SHOT) input.requestLock(); },
    });
    if (!SHOT) input.setEnabled(true);

    if (!SHOT) {
      hud = createV1HUD(seed, jumpEntries, jumpTo);
      addEventListener('keydown', (e) => {
        if (e.ctrlKey || e.metaKey || e.altKey || e.target instanceof HTMLInputElement) return;
        const match = jumpEntries.find((t) => t.key === e.key);
        if (match) jumpTo(match.id);
      });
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
    function updatePointLights() {
      const anchors = [];
      for (const c of chunks.loaded.values()) {
        if (!c.group.visible) continue;
        for (const a of c.lampAnchors) {
          const d2 = (a.x - player.x) ** 2 + (a.y - player.y) ** 2 + (a.z - player.z) ** 2;
          if (d2 < 360) anchors.push({ d2, a });
        }
      }
      anchors.sort((p, q2) => p.d2 - q2.d2);
      for (let i = 0; i < POINT_POOL; i++) {
        const pl = pointLights[i];
        const hit = anchors[i];
        if (!hit) { pl.intensity = 0; continue; }
        const rl = getRegionLook(hit.a.L);
        pl.position.set(hit.a.x, hit.a.y - 0.15, hit.a.z);
        if (hit.a.k === 2) pl.color.setRGB(0.55, 0.92, 0.96);
        else if (hit.a.k === 1) pl.color.setRGB(1.0, 0.97, 0.9);
        else pl.color.setRGB(0.98, 0.98, 1.0);
        if (rl.hasLampColor) {
          const lt = linRGB(rl.lampColor);
          pl.color.setRGB(pl.color.r * lt[0], pl.color.g * lt[1], pl.color.b * lt[2]);
        }
        pl.intensity = (hit.a.k === 1 ? 1.15 : 0.75) * rl.lampGain;
      }
    }

    function updateAtmosphere(dt) {
      const vc = state.visited.filter(Boolean).length;
      const targetT = tensionTarget(vc, state.elapsed);
      state.T += (targetT - state.T) * Math.min(1, dt * 0.5);
      world.tension = state.T;

      const pcx = Math.floor(player.x / CHUNK), pcz = Math.floor(player.z / CHUNK);
      const curL = world.layout(pcx, pcz);
      const inMega = curL.kind === 'mega';
      const inB1 = curL.lv < 0;
      const inZ4 = curL.zone === 3;
      const inZ3 = curL.zone === 2;

      const rlHere = getRegionLook(curL);
      const lampOn = clamp(rlHere.lampGain * clamp(look.light.bounceGain, 0, 4.0), 0, 1);
      const hasOuterHere = curL.suns.length > 0 || v1Sun.hasOpenings();
      const outerOn = hasOuterHere ? clamp(Math.max(rlHere.skyStrength, look.light.sunStrength * 0.5), 0, 1) : 0;
      const ambOn = clamp(Math.max(0, rlHere.ambientFloor) * 8, 0, 1);
      const fogLit = Math.max(lampOn, outerOn, ambOn);
      const fogFar = inMega ? MEGA_FOG : inZ4 ? 36 : inB1 ? 30 : 54 - 18 * state.T;
      const baseFogCol = inZ4 ? [0.16, 0.22, 0.3] : inB1 ? [0.22, 0.34, 0.38] : inZ3 ? [0.46, 0.62, 0.6] : [0.76 - 0.34 * state.T, 0.84 - 0.32 * state.T, 0.86 - 0.3 * state.T];
      const fogCol = baseFogCol.map((v) => v * fogLit);
      if (fog) {
        fog.uniforms.uRoomFogFar.value = fogFar;
        fog.uniforms.uRoomFogNear.value = fogFar * 0.22;
        fog.uniforms.uRoomFogColor.value = fogCol;
      }
      scene.background.setRGB(fogCol[0], fogCol[1], fogCol[2], THREE.SRGBColorSpace);

      // Update zone arrival: big centered title ONLY on first entry when player floor matches zone level.
      // Queue exit-unlock notice after the 4th zone big title finishes so they never overwrite each other.
      const z = world.zoneAtChunk(pcx, pcz);
      const zi = z ? z.index : -1;
      const pLv = Math.round(player.floorH / LEVEL_H);
      const zKey = z && pLv === z.level ? zi : -1;
      if (zKey !== state.zoneNow) {
        state.zoneNow = zKey;
        if (zKey >= 0 && !state.visited[zKey]) {
          state.visited[zKey] = true;
          const unlocked = !state.exitUnlocked && state.visited.every(Boolean);
          if (unlocked) state.exitUnlocked = true;
          chunks.refreshGuides();
          hud?.zoneTitle(ZONE_NAMES[zKey], unlocked ? '出口已解鎖' : null);
        }
      }
      if (state.exitUnlocked && !state.exitReached && Math.hypot(player.x - world.exit.x, player.z - world.exit.z) < EXIT_RADIUS && Math.abs(player.floorH - world.exit.level * LEVEL_H) < 1.5) {
        state.exitReached = true;
        hud?.zoneTitle('已抵達發光出口');
      }

      // Sync doorway signs & overhead beacon to shared currentTarget() (cross-floor stair routing).
      const tgt = currentTarget();
      const wayKey = tgt ? `${tgt.x},${tgt.z}` : '';
      if (wayKey !== state.wayKey) { state.wayKey = wayKey; chunks.refreshGuides(); }
      if (tgt) {
        const gdx = tgt.x - player.x, gdz = tgt.z - player.z, gd = Math.hypot(gdx, gdz) || 1;
        const reach = Math.min(gd, 14);
        const bx = player.x + (gdx / gd) * reach, bz = player.z + (gdz / gd) * reach;
        const bL = world.layout(Math.floor(bx / CHUNK), Math.floor(bz / CHUNK));
        const localCeil = bL.baseY + (bL.ceilT ? bL.ceilT[Math.max(0, Math.min(15, Math.floor(bz - bL.oz))) * 16 + Math.max(0, Math.min(15, Math.floor(bx - bL.ox)))] : (bL.ceilFixed || 5));
        guide.position.set(bx, Math.max(player.floorH + 2.3, localCeil - 0.35), bz);
        guide.material.color.setHex(tgt.color);
        const fadeNear = clamp((gd - 8) / 14, 0, 1);
        guide.material.opacity = (0.48 + 0.18 * state.T) * fadeNear;
        guide.scale.set(0.7, 0.7, 1);
      } else {
        guide.material.opacity = 0;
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
      hemi.intensity = 0;
      v1Sun.applyPreset(look.light);
      if (kinds.has('material') || kinds.has('light')) {
        const nextStatic = makeWorkbenchStaticMaterial(look.material, look.water, fog, causticTime, v1Sun);
        for (const c of chunks.loaded.values()) {
          for (const m of c.group.children) if (m.material === mats.static) m.material = nextStatic;
        }
        mats.static.dispose();
        mats.static = nextStatic;
        if (mats.sign) {
          const nextSign = makeSignMaterial(signAtlas, fog);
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
      if (dt > 0 && !wetState.paused) {
        state.elapsed += dt;
        const [lx, ly] = input.consumeLook();
        if (lx || ly) player.look(lx, ly);
        player.update(world, dt, input.move());
        wet.update(dt, player.waterDepth, player.moving, player.running);
      }
      const lv = Math.round(player.floorH / LEVEL_H);
      chunks.setLevel(lv);
      chunks.update(player.x, player.z, STREAM_RADIUS, BUILD_BUDGET_MS);
      chunks.animate(simTime);
      items.update(simTime, player.x, player.z, player.floorH);
      syncCamera();
      updateAtmosphere(dt);
      updatePointLights();
      v1Sun.sync(chunks.loaded.values(), lv, player.x, player.y, player.z);
      causticTime.value = simTime;
      waterSys.setTime(simTime);
      waterSys.renderReflections(camera);
      renderer.render(scene, camera);
      finish.render(look.finish, 'full');
      wet.renderOverlay(renderer, wetState.distort);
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
      jumpTo,
      applyReload,
      measurePools: measureLoadedPoolStats,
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
      status: () => ({
        seed,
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
        frame(0);
      },
      resetRegionOverride: (scope) => {
        delete regionOverrides[scope];
        chunks.rebuildAllStatic();
        chunks.flush(player.x, player.z, STREAM_RADIUS);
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
        renderer.setSize(size.x, size.y);
        camera.aspect = size.x / size.y;
        camera.updateProjectionMatrix();
        waterSys.resize(size.x, size.y);
      };
      addEventListener('resize', fit);
      fit();

      const stats = createStats();
      if (q.has('panel')) {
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
        const wbp = document.getElementById('wbp');
        if (wbp) {
          const { mountRegionPanel, mountWorldGenPanel } = await import('./region-panel.js');
          mountRegionPanel(wbp, {
            overrides: regionOverrides,
            getBaseLook: () => look,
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
          mountWorldGenPanel(wbp, {
            genState,
            visState,
            wetState,
            getStats: () => measureLoadedPoolStats(5),
            onApplyReload: (nextGen) => applyReload(nextGen),
            onVisChange: (kind, on) => api.setComponentVisible(kind, on),
            onWetChange: (key, on) => { if (key === 'distort') api.setWetDistort(on); },
          });
        }
      }

      let last = performance.now();
      const loop = (now) => {
        stats.tick(now);
        const dt = Math.max(0, Math.min(0.1, (now - last) / 1000));
        last = now;
        simTime += dt;
        frame(dt);
        requestAnimationFrame(loop);
      };
      requestAnimationFrame(loop);
    }
  } catch (e) {
    fail(e);
  }
}
