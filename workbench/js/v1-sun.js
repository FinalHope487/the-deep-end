// Unified sun & shadow system for playable v1-render mode (?v1render=<seed>).
// Mirrors workbench/js/kit/sun.js & sun-mask.js: real PCFSoftShadowMap directional light,
// analytical ceiling skylight & arched wall window mask shared by walls/floors/pool bottoms and water,
// texel-snapped shadow camera anchor to prevent swimming when moving, and dynamic depth-pass cutouts.
import * as THREE from 'three';

export const WORKBENCH_SUN_DIR = new THREE.Vector3(-0.32, -0.88, -0.35).normalize();
export const MAX_SUN_SKY = 32;
export const MAX_SUN_WIN = 12;
const SHADOW_HALF = 32;          // 64x64 m coverage around player (3.1 cm texels at 2048px)
const RECENTER_DIST = 8;         // recenter shadow box only when player moves > 8 m (no swimming)
const WIN_HW = 0.6;              // matches js/chunkmesh.js window half-width
const WIN_HH = 0.45;             // matches js/chunkmesh.js rectangular window half-height
const SKY_GATHER_DIST = 56;
const WIN_GATHER_DIST = 40;

export const SUN_MASK_GLSL = /* glsl */`
uniform vec3 uSunDir;
uniform float uSunExact;
uniform float uSunStrength;
uniform float uSkyStrength;
uniform vec3 uSkyColor;
uniform int uSkyCount;
uniform vec4 uSkyRect[${MAX_SUN_SKY}];
uniform float uSkyTop[${MAX_SUN_SKY}];
uniform float uSkyBase[${MAX_SUN_SKY}];
uniform int uWinCount;
uniform vec4 uWinCenter[${MAX_SUN_WIN}]; // xyz = center, w = 1 if active
uniform vec4 uWinNorm[${MAX_SUN_WIN}];   // xz = inward room normal

float v1SunCover(float d) {
  float exact = clamp(0.5 + d / max(fwidth(d), 1e-6), 0.0, 1.0);
  float soft = smoothstep(-0.35, 0.35, d);
  return mix(soft, exact, uSunExact);
}

float v1SunArchDist(vec2 q) {
  float hw = ${WIN_HW.toFixed(2)}, hh = ${WIN_HH.toFixed(2)};
  float rectSide = min(hw - abs(q.x), q.y + hh);
  if (q.y <= hh) return min(rectSide, hh - q.y + hw);
  return min(hw - abs(q.x), hw - length(vec2(q.x, q.y - hh)));
}

float v1SunMask(vec3 p) {
  if (uSkyCount == 0 && uWinCount == 0) return 0.0;
  vec3 l = -uSunDir;
  float m = 0.0;
  if (l.y > 0.05) {
    for (int i = 0; i < ${MAX_SUN_SKY}; i++) {
      if (i >= uSkyCount) break;
      float topY = uSkyTop[i];
      if (p.y > topY + 0.05 || p.y < uSkyBase[i] - 3.5) continue;
      float t = (topY - p.y) / l.y;
      if (t < 0.0) continue;
      vec2 q = p.xz + l.xz * t;
      vec4 r = uSkyRect[i];
      float d = min(min(q.x - r.x, r.z - q.x), min(q.y - r.y, r.w - q.y));
      m = max(m, v1SunCover(d));
    }
  }
  for (int i = 0; i < ${MAX_SUN_WIN}; i++) {
    if (i >= uWinCount) break;
    vec3 wc = uWinCenter[i].xyz;
    vec3 wn = vec3(uWinNorm[i].x, 0.0, uWinNorm[i].y);
    float denom = dot(l, wn);
    if (denom >= -1e-4) continue; // window faces away from sun
    float t = dot(wc - p, wn) / denom;
    if (t < -0.04 || t > 28.0) continue;
    vec3 q = p + l * t - wc;
    vec3 tangent = vec3(wn.z, 0.0, -wn.x);
    float d = v1SunArchDist(vec2(dot(q, tangent), q.y));
    m = max(m, v1SunCover(d));
  }
  return m;
}

// Local ambient sky bounce reaching only near real skylight/window openings (zero inside sealed rooms).
// Per-surface region skyStrength is multiplied in the tile shader (vSkyScale), so regions never jump together.
float v1OuterSkyAmount(vec3 p) {
  if (uSkyCount == 0 && uWinCount == 0) return 0.0;
  float s = 0.0;
  for (int i = 0; i < ${MAX_SUN_SKY}; i++) {
    if (i >= uSkyCount) break;
    float topY = uSkyTop[i];
    if (p.y > topY + 0.15 || p.y < uSkyBase[i] - 3.5) continue;
    vec4 r = uSkyRect[i];
    vec2 c = 0.5 * (r.xy + r.zw);
    vec2 he = 0.5 * (r.zw - r.xy);
    vec2 dxy = max(abs(p.xz - c) - he, vec2(0.0));
    float d = length(vec3(dxy.x, max(0.0, topY - p.y) * 0.45, dxy.y));
    float att = pow(clamp(1.0 - d / 14.0, 0.0, 1.0), 1.7);
    s = max(s, att * 0.22);
  }
  for (int i = 0; i < ${MAX_SUN_WIN}; i++) {
    if (i >= uWinCount) break;
    vec3 wc = uWinCenter[i].xyz;
    vec3 wn = vec3(uWinNorm[i].x, 0.0, uWinNorm[i].y);
    vec3 rel = p - wc;
    if (abs(rel.y) > 3.6 || dot(rel, wn) < -0.25) continue;
    float d = length(rel);
    float att = pow(clamp(1.0 - d / 13.0, 0.0, 1.0), 1.8);
    s = max(s, att * 0.2);
  }
  return s;
}
`;

export function createV1SunSystem(renderer, scene, lightPreset) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  const dirLight = new THREE.DirectionalLight(
    new THREE.Color().setRGB(...lightPreset.sunColor, THREE.SRGBColorSpace),
    lightPreset.sunStrength,
  );
  dirLight.castShadow = true;
  const sh = dirLight.shadow;
  sh.mapSize.set(lightPreset.shadowMapSize, lightPreset.shadowMapSize);
  sh.camera.left = -SHADOW_HALF;
  sh.camera.right = SHADOW_HALF;
  sh.camera.top = SHADOW_HALF;
  sh.camera.bottom = -SHADOW_HALF;
  sh.camera.near = 1;
  sh.camera.far = 140;
  sh.radius = lightPreset.shadowSoftness;
  scene.add(dirLight, dirLight.target);

  // Light-space orthonormal frame for texel-snapped anchoring (eliminates shadow swimming).
  const toSun = WORKBENCH_SUN_DIR.clone().negate();
  const worldUp = new THREE.Vector3(0, 1, 0);
  const lRight = new THREE.Vector3().crossVectors(worldUp, toSun).normalize();
  const lUp = new THREE.Vector3().crossVectors(toSun, lRight).normalize();

  const skyAvg = new THREE.Color().setRGB(...lightPreset.skyHorizon, THREE.SRGBColorSpace)
    .lerp(new THREE.Color().setRGB(...lightPreset.skyTop, THREE.SRGBColorSpace), 0.35);
  const uniforms = {
    uSunDir: { value: WORKBENCH_SUN_DIR.clone() },
    uSunExact: { value: lightPreset.sunEdges === 'exact' ? 1 : 0 },
    uSunStrength: { value: lightPreset.sunStrength },
    uSkyStrength: { value: lightPreset.skyStrength },
    uSkyColor: { value: new THREE.Vector3(skyAvg.r, skyAvg.g, skyAvg.b) },
    uSkyCount: { value: 0 },
    uSkyRect: { value: Array.from({ length: MAX_SUN_SKY }, () => new THREE.Vector4()) },
    uSkyTop: { value: new Float32Array(MAX_SUN_SKY) },
    uSkyBase: { value: new Float32Array(MAX_SUN_SKY) },
    uWinCount: { value: 0 },
    uWinCenter: { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector4()) },
    uWinNorm: { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector4()) },
  };
  const cutMin = { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector3(1e9, 1e9, 1e9)) };
  const cutMax = { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector3(-1e9, -1e9, -1e9)) };
  const cutCount = { value: 0 };

  // Depth material for static chunk meshes: drop ceiling tiles (handled by exact mask) and window cut-boxes.
  const depthMat = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  depthMat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uWinCutCount: cutCount,
      uWinCutMin: cutMin,
      uWinCutMax: cutMax,
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>
attribute float surfaceClass;
varying vec3 vSWorld;
varying float vSClass;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
vSWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
vSClass = surfaceClass;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vSWorld;
varying float vSClass;
uniform int uWinCutCount;
uniform vec3 uWinCutMin[${MAX_SUN_WIN}];
uniform vec3 uWinCutMax[${MAX_SUN_WIN}];`)
      .replace('void main() {', `void main() {
  if (abs(vSClass - 2.0) < 0.25) discard; // SURF_CEIL: skylight mask handles ceiling occlusion
  for (int i = 0; i < ${MAX_SUN_WIN}; i++) {
    if (i >= uWinCutCount) break;
    if (all(greaterThanEqual(vSWorld, uWinCutMin[i])) && all(lessThanEqual(vSWorld, uWinCutMax[i]))) discard;
  }`);
  };
  depthMat.customProgramCacheKey = () => `v1r-sun-depth:${MAX_SUN_WIN}`;

  let curLight = lightPreset;
  let lastAnchor = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastOpenKey = '';
  let dirty = true;

  function applyBias() {
    const texel = (SHADOW_HALF * 2) / curLight.shadowMapSize;
    sh.normalBias = 1.5 * texel;
    sh.bias = (-0.35 * texel) / (sh.camera.far - sh.camera.near);
  }
  applyBias();

  function updateAnchor(px, py, pz, force = false) {
    const dist = Math.hypot(px - lastAnchor.x, py - lastAnchor.y, pz - lastAnchor.z);
    if (!force && dist < RECENTER_DIST) return false;
    const texel = (SHADOW_HALF * 2) / curLight.shadowMapSize;
    const raw = new THREE.Vector3(px, py, pz);
    const ru = Math.round(raw.dot(lRight) / texel) * texel;
    const rv = Math.round(raw.dot(lUp) / texel) * texel;
    const rw = Math.round(raw.dot(toSun) / texel) * texel;
    const snapped = new THREE.Vector3()
      .addScaledVector(lRight, ru)
      .addScaledVector(lUp, rv)
      .addScaledVector(toSun, rw);
    lastAnchor.copy(raw);
    dirLight.target.position.copy(snapped);
    dirLight.position.copy(snapped).addScaledVector(toSun, 70);
    dirLight.target.updateMatrixWorld();
    dirLight.updateMatrixWorld();
    return true;
  }

  function gatherOpenings(loadedChunks, playerLv, px, pz) {
    const skies = [];
    const wins = [];
    for (const c of loadedChunks) {
      if (!c.group.visible) continue;
      const L = c.layout;
      if (L.lv !== playerLv || !L.suns.length) continue;
      for (const s of L.suns) {
        if (s.own === false) continue;
        const d = Math.hypot(s.wx - px, s.wz - pz);
        if (s.sky) {
          if (d > SKY_GATHER_DIST) continue;
          const lx = Math.max(0, Math.min(15, Math.floor(s.wx - L.ox)));
          const lz = Math.max(0, Math.min(15, Math.floor(s.wz - L.oz)));
          const ceilY = (L.ceilT ? L.ceilT[lz * 16 + lx] : c.ceil) + L.baseY;
          skies.push({ d, s, ceilY, baseY: L.baseY });
        } else {
          if (d > WIN_GATHER_DIST) continue;
          wins.push({ d, s });
        }
      }
    }
    skies.sort((a, b) => a.d - b.d);
    wins.sort((a, b) => a.d - b.d);
    const ns = Math.min(MAX_SUN_SKY, skies.length);
    const nw = Math.min(MAX_SUN_WIN, wins.length);
    uniforms.uSkyCount.value = ns;
    for (let i = 0; i < ns; i++) {
      const { s, ceilY, baseY } = skies[i];
      uniforms.uSkyRect.value[i].set(s.wx - s.w / 2, s.wz - s.d / 2, s.wx + s.w / 2, s.wz + s.d / 2);
      uniforms.uSkyTop.value[i] = ceilY;
      uniforms.uSkyBase.value[i] = baseY;
    }
    uniforms.uWinCount.value = nw;
    cutCount.value = nw;
    for (let i = 0; i < nw; i++) {
      const { s } = wins[i];
      uniforms.uWinCenter.value[i].set(s.wx, s.wy, s.wz, 1);
      uniforms.uWinNorm.value[i].set(s.nx, s.nz, 0, 0);
      const halfX = Math.abs(s.nz) * (WIN_HW + 0.14) + Math.abs(s.nx) * 0.45;
      const halfZ = Math.abs(s.nx) * (WIN_HW + 0.14) + Math.abs(s.nz) * 0.45;
      cutMin.value[i].set(s.wx - halfX, s.wy - WIN_HH - 0.08, s.wz - halfZ);
      cutMax.value[i].set(s.wx + halfX, s.wy + WIN_HH + WIN_HW + 0.12, s.wz + halfZ);
    }
    const key = `${ns}:${nw}:` + skies.slice(0, ns).map((x) => `${x.s.wx.toFixed(1)},${x.s.wz.toFixed(1)}`).join('|') + ':' + wins.slice(0, nw).map((x) => `${x.s.wx.toFixed(1)},${x.s.wz.toFixed(1)}`).join('|');
    if (key !== lastOpenKey) {
      lastOpenKey = key;
      return true;
    }
    return false;
  }

  return {
    light: dirLight,
    depthMat,
    uniforms,
    dir: WORKBENCH_SUN_DIR,
    markDirty() { dirty = true; },
    hasOpenings() { return uniforms.uSkyCount.value > 0 || uniforms.uWinCount.value > 0; },
    applyPreset(nextLight) {
      const sizeChanged = nextLight.shadowMapSize !== curLight.shadowMapSize;
      curLight = nextLight;
      dirLight.color.setRGB(...nextLight.sunColor, THREE.SRGBColorSpace);
      dirLight.intensity = nextLight.sunStrength;
      dirLight.castShadow = nextLight.sunStrength > 0.001;
      sh.radius = nextLight.shadowSoftness;
      uniforms.uSunExact.value = nextLight.sunEdges === 'exact' ? 1 : 0;
      uniforms.uSunStrength.value = nextLight.sunStrength;
      uniforms.uSkyStrength.value = nextLight.skyStrength;
      const nextSky = new THREE.Color().setRGB(...nextLight.skyHorizon, THREE.SRGBColorSpace)
        .lerp(new THREE.Color().setRGB(...nextLight.skyTop, THREE.SRGBColorSpace), 0.35);
      uniforms.uSkyColor.value.set(nextSky.r, nextSky.g, nextSky.b);
      if (sizeChanged) {
        sh.mapSize.set(nextLight.shadowMapSize, nextLight.shadowMapSize);
        if (sh.map) { sh.map.dispose(); sh.map = null; }
      }
      applyBias();
      lastAnchor.set(Infinity, Infinity, Infinity);
      dirty = true;
    },
    patchTileShader(shader, lightsChunk) {
      Object.assign(shader.uniforms, uniforms);
      let fs = shader.fragmentShader.replace('#include <lights_fragment_begin>', lightsChunk);
      const at = fs.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )');
      const call = at < 0 ? -1 : fs.indexOf('RE_Direct( directLight', at);
      if (call < 0) throw new Error('v1-sun: directional light loop of lights_fragment_begin not found');
      fs = `${fs.slice(0, call)}directLight.color *= v1SunMask(vWpos);\n\t\t${fs.slice(call)}`;
      shader.fragmentShader = fs.replace('#include <common>', `#include <common>\n${SUN_MASK_GLSL}`);
    },
    sync(loadedChunks, playerLv, px, py, pz) {
      const openChanged = gatherOpenings(loadedChunks, playerLv, px, pz);
      const anchorMoved = updateAnchor(px, py, pz, dirty);
      if ((dirty || openChanged || anchorMoved) && curLight.sunStrength > 0.001) {
        renderer.shadowMap.needsUpdate = true;
      }
      dirty = false;
    },
    info() {
      return {
        skyOpenings: uniforms.uSkyCount.value,
        winOpenings: uniforms.uWinCount.value,
        strength: curLight.sunStrength,
        exact: uniforms.uSunExact.value > 0.5,
        anchor: [Number(dirLight.target.position.x.toFixed(2)), Number(dirLight.target.position.y.toFixed(2)), Number(dirLight.target.position.z.toFixed(2))],
        shadowMapSize: curLight.shadowMapSize,
      };
    },
    dispose() {
      scene.remove(dirLight, dirLight.target);
      if (sh.map) sh.map.dispose();
      depthMat.dispose();
    },
  };
}
