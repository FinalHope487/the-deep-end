// Unified sun, shadow, occluded sky light, and one-bounce sunlight system for ?v1render=<seed>.
// Shares a 2D occupancy/BFS DataTexture (sky light in R, one-bounce sun in G) across tiles, props, and water
// so sky and bounce stop strictly at solid walls and floor/ceiling slabs without leaking into sealed rooms.
import * as THREE from 'three';
import { CHUNK, WALL, VOID, FORM_CYL } from '/v1js/tiles.js';

export const WORKBENCH_SUN_DIR = new THREE.Vector3(-0.32, -0.88, -0.35).normalize();
export const MAX_SUN_SKY = 32;
export const MAX_SUN_WIN = 12;
const SHADOW_HALF = 32;          // 64x64 m coverage around player (3.1 cm texels at 2048px)
const RECENTER_DIST = 8;         // recenter shadow box only when player moves > 8 m (no swimming)
const WIN_HW = 0.6;              // matches js/chunkmesh.js window half-width
const WIN_HH = 0.45;             // matches js/chunkmesh.js rectangular window half-height
const SKY_GATHER_DIST = 56;
const WIN_GATHER_DIST = 40;
const FIELD_SIZE = 96;           // 96x96 m occupancy/light field at 1 m resolution
const FIELD_HALF = FIELD_SIZE >> 1;
const SKY_DECAY = 0.80;
const BOUNCE_DECAY = 0.78;
const WALL_TILE = WALL;
const VOID_TILE = VOID;
const CHUNK_SZ = CHUNK;

export const SUN_MASK_GLSL = /* glsl */`
uniform vec3 uSunDir;
uniform float uSunExact;
uniform float uSunStrength;
uniform float uSkyStrength;
uniform vec3 uSkyColor;
uniform vec3 uSunLightColor;
uniform int uSkyCount;
uniform vec4 uSkyRect[${MAX_SUN_SKY}];
uniform float uSkyTop[${MAX_SUN_SKY}];
uniform float uSkyBase[${MAX_SUN_SKY}];
uniform int uWinCount;
uniform vec4 uWinCenter[${MAX_SUN_WIN}]; // xyz = center, w = 1 if active
uniform vec4 uWinNorm[${MAX_SUN_WIN}];   // xz = inward room normal
uniform sampler2D tSkyField;
uniform vec2 uFieldOrigin;
uniform float uFieldSize;
uniform float uFieldActive;
uniform float uSunBounce;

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

vec2 v1SampleLightField(vec3 p, vec3 n) {
  if (uFieldActive < 0.5 || (uSkyCount == 0 && uWinCount == 0)) return vec2(0.0);
  // Nudge wall/floor samples slightly toward the open side along face normal so boundary faces never read wall=0.
  vec2 q = p.xz + n.xz * 0.22;
  vec2 uv = (q - uFieldOrigin) / uFieldSize;
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return vec2(0.0);
  return texture2D(tSkyField, uv).rg;
}

// Occluded local sky bounce reaching only cells connected by open space to a real opening on the same floor.
float v1OuterSkyAmount(vec3 p, vec3 n) {
  return v1SampleLightField(p, n).r * 0.34;
}

// One-bounce indirect sunlight propagated from direct sun hit cells through open space on the same floor.
float v1SunBounceAmount(vec3 p, vec3 n) {
  if (uSunBounce < 0.5 || uSunStrength <= 0.001) return 0.0;
  return v1SampleLightField(p, n).g * 0.28 * uSunStrength;
}
`;

// Validate a candidate clerestory (high-wall) window at a high/low roof junction.
// Returns { ok, reasons, highCeil, lowCeil, dotSun } without mutating world geometry.
export function validateClerestoryOpening(world, { wx, wy, wz, nx, nz, sunDir = WORKBENCH_SUN_DIR, blockedOutside = false }) {
  const reasons = [];
  const inX = Math.floor(wx + nx * 0.5), inZ = Math.floor(wz + nz * 0.5);
  const outX = Math.floor(wx - nx * 0.5), outZ = Math.floor(wz - nz * 0.5);
  const [inL, inI] = world.cellOf(inX, inZ);
  const [outL, outI] = world.cellOf(outX, outZ);
  if (inL.tiles[inI] === WALL_TILE || inL.tiles[inI] === VOID_TILE) reasons.push('indoor-not-open');
  const highCeil = inL.baseY + (inL.ceilT ? inL.ceilT[inI] : (inL.ceilFixed || 5));
  const lowCeil = outL.baseY + (outL.ceilT ? outL.ceilT[outI] : (outL.ceilFixed || 5));
  const hasRoofAboveOut = Boolean(outL.up && outL.up.tiles[outI] !== VOID_TILE);
  if (blockedOutside || hasRoofAboveOut) reasons.push('outside-obstructed');
  if (outL.tiles[outI] === WALL_TILE) {
    // Wall outside above window sill blocks sky.
    if (lowCeil >= wy - WIN_HH - 0.1) reasons.push('outside-wall-blocks');
  }
  if (wy - WIN_HH < lowCeil + 0.15) reasons.push('sill-below-neighbor-roof');
  if (wy + WIN_HH > highCeil - 0.15) reasons.push('head-above-high-ceiling');
  if (highCeil - lowCeil < 1.5) reasons.push('insufficient-height-diff');
  const l = { x: -sunDir.x, y: -sunDir.y, z: -sunDir.z };
  const dotSun = l.x * nx + l.z * nz;
  if (dotSun >= -0.05) reasons.push('facing-away-from-sun');
  return { ok: reasons.length === 0, reasons, highCeil, lowCeil, dotSun };
}

export function createV1SunSystem(renderer, scene, lightPreset) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.shadowMap.autoUpdate = false;

  let sunDir = WORKBENCH_SUN_DIR.clone();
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

  const lRight = new THREE.Vector3();
  const lUp = new THREE.Vector3();
  const toSun = new THREE.Vector3();
  function updateBasis() {
    toSun.copy(sunDir).negate();
    lRight.crossVectors(new THREE.Vector3(0, 1, 0), toSun).normalize();
    lUp.crossVectors(toSun, lRight).normalize();
  }
  updateBasis();

  // 96x96 RGBA8 DataTexture: R = occluded sky light, G = one-bounce sun light, B = passable mask.
  const fieldData = new Uint8Array(FIELD_SIZE * FIELD_SIZE * 4);
  const fieldTex = new THREE.DataTexture(fieldData, FIELD_SIZE, FIELD_SIZE, THREE.RGBAFormat, THREE.UnsignedByteType);
  fieldTex.minFilter = THREE.NearestFilter;
  fieldTex.magFilter = THREE.NearestFilter;
  fieldTex.wrapS = THREE.ClampToEdgeWrapping;
  fieldTex.wrapT = THREE.ClampToEdgeWrapping;
  fieldTex.generateMipmaps = false;
  fieldTex.colorSpace = THREE.NoColorSpace;
  fieldTex.needsUpdate = true;

  const skyAvg = new THREE.Color().setRGB(...lightPreset.skyHorizon, THREE.SRGBColorSpace)
    .lerp(new THREE.Color().setRGB(...lightPreset.skyTop, THREE.SRGBColorSpace), 0.35);
  const sunColLin = new THREE.Color().setRGB(...lightPreset.sunColor, THREE.SRGBColorSpace);
  const uniforms = {
    uSunDir: { value: sunDir.clone() },
    uSunExact: { value: lightPreset.sunEdges === 'exact' ? 1 : 0 },
    uSunStrength: { value: lightPreset.sunStrength },
    uSkyStrength: { value: lightPreset.skyStrength },
    uSkyColor: { value: new THREE.Vector3(skyAvg.r, skyAvg.g, skyAvg.b) },
    uSunLightColor: { value: new THREE.Vector3(sunColLin.r, sunColLin.g, sunColLin.b) },
    uSkyCount: { value: 0 },
    uSkyRect: { value: Array.from({ length: MAX_SUN_SKY }, () => new THREE.Vector4()) },
    uSkyTop: { value: new Float32Array(MAX_SUN_SKY) },
    uSkyBase: { value: new Float32Array(MAX_SUN_SKY) },
    uWinCount: { value: 0 },
    uWinCenter: { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector4()) },
    uWinNorm: { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector4()) },
    tSkyField: { value: fieldTex },
    uFieldOrigin: { value: new THREE.Vector2(-FIELD_HALF, -FIELD_HALF) },
    uFieldSize: { value: FIELD_SIZE },
    uFieldActive: { value: 0 },
    uSunBounce: { value: 1 },
  };
  const cutMin = { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector3(1e9, 1e9, 1e9)) };
  const cutMax = { value: Array.from({ length: MAX_SUN_WIN }, () => new THREE.Vector3(-1e9, -1e9, -1e9)) };
  const cutCount = { value: 0 };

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
  if (abs(vSClass - 2.0) < 0.25) discard;
  for (int i = 0; i < ${MAX_SUN_WIN}; i++) {
    if (i >= uWinCutCount) break;
    if (all(greaterThanEqual(vSWorld, uWinCutMin[i])) && all(lessThanEqual(vSWorld, uWinCutMax[i]))) discard;
  }`);
  };
  depthMat.customProgramCacheKey = () => `v1r-sun-depth:${MAX_SUN_WIN}`;

  let curLight = lightPreset;
  let lastAnchor = new THREE.Vector3(Infinity, Infinity, Infinity);
  let lastOpenKey = '';
  let lastFieldKey = '';
  let dirty = true;
  let extraWindows = [];
  let extraSkies = [];
  let doorOverrides = new Map(); // "wx,wz,lv" -> boolean (true = blocked/closed, false = open)
  let doorVersion = 0;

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
    for (const ex of extraSkies) {
      if (ex.lv !== playerLv) continue;
      const d = Math.hypot(ex.wx - px, ex.wz - pz);
      if (d <= SKY_GATHER_DIST) skies.push({ d, s: ex, ceilY: ex.ceilY, baseY: ex.baseY ?? 0 });
    }
    for (const ew of extraWindows) {
      if (ew.lv !== playerLv) continue;
      const d = Math.hypot(ew.wx - px, ew.wz - pz);
      if (d <= WIN_GATHER_DIST) wins.push({ d, s: ew });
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
    // A portal may name the space outside its opening; geometry there casts no sun shadow.
    for (const { s } of skies.slice(0, ns)) {
      if (!s.outside || cutCount.value >= MAX_SUN_WIN) continue;
      cutMin.value[cutCount.value].set(...s.outside.min);
      cutMax.value[cutCount.value].set(...s.outside.max);
      cutCount.value++;
    }
    const key = `${ns}:${nw}:` + skies.slice(0, ns).map((x) => `${x.s.wx.toFixed(1)},${x.s.wz.toFixed(1)}`).join('|') + ':' + wins.slice(0, nw).map((x) => `${x.s.wx.toFixed(1)},${x.s.wz.toFixed(1)},${x.s.nx},${x.s.nz}`).join('|');
    if (key !== lastOpenKey) {
      lastOpenKey = key;
      return { changed: true, skies: skies.slice(0, ns), wins: wins.slice(0, nw) };
    }
    return { changed: false, skies: skies.slice(0, ns), wins: wins.slice(0, nw) };
  }

  function rebuildLightField(loadedChunks, playerLv, px, pz, skies, wins) {
    const ox = Math.floor(px / 8) * 8 - FIELD_HALF;
    const oz = Math.floor(pz / 8) * 8 - FIELD_HALF;
    const chunkList = [];
    const chunkMap = new Map();
    for (const c of loadedChunks) {
      if (!c.group.visible || c.layout.lv !== playerLv) continue;
      chunkList.push(`${c.cx},${c.cz}`);
      chunkMap.set(`${c.cx},${c.cz}`, c.layout);
    }
    chunkList.sort();
    const fKey = `${playerLv}|${ox},${oz}|${lastOpenKey}|${doorVersion}|${sunDir.x.toFixed(2)},${sunDir.z.toFixed(2)}|${chunkList.join(';')}`;
    if (fKey === lastFieldKey && !dirty) return;
    lastFieldKey = fKey;

    const total = FIELD_SIZE * FIELD_SIZE;
    const passable = new Uint8Array(total);
    const sky = new Float32Array(total);
    const bounce = new Float32Array(total);

    for (let gz = 0; gz < FIELD_SIZE; gz++) {
      const wz = oz + gz;
      const cz = Math.floor(wz / CHUNK_SZ);
      const lz = wz - cz * CHUNK_SZ;
      for (let gx = 0; gx < FIELD_SIZE; gx++) {
        const wx = ox + gx;
        const ov = doorOverrides.get(`${wx},${wz},${playerLv}`);
        if (ov === true) continue;
        if (ov === false) { passable[gz * FIELD_SIZE + gx] = 1; continue; }
        const cx = Math.floor(wx / CHUNK_SZ);
        const L = chunkMap.get(`${cx},${cz}`);
        if (!L) continue;
        const lx = wx - cx * CHUNK_SZ;
        const i = lz * CHUNK_SZ + lx;
        const t = L.tiles[i];
        // Round columns (FORM_CYL) are narrower than 1 m and sit on paved floor; let sky/bounce flow past their base.
        if ((t !== WALL_TILE && t !== VOID_TILE) || (t === WALL_TILE && (L.form[i] & FORM_CYL))) passable[gz * FIELD_SIZE + gx] = 1;
      }
    }

    const skyQ = [];
    const bounceQ = [];
    const seedSky = (wx, wz, val) => {
      const gx = wx - ox, gz = wz - oz;
      if (gx < 0 || gz < 0 || gx >= FIELD_SIZE || gz >= FIELD_SIZE) return;
      const idx = gz * FIELD_SIZE + gx;
      if (!passable[idx] || val <= sky[idx]) return;
      sky[idx] = val;
      skyQ.push(idx);
    };
    const seedBounce = (wx, wz, val) => {
      const gx = wx - ox, gz = wz - oz;
      if (gx < 0 || gz < 0 || gx >= FIELD_SIZE || gz >= FIELD_SIZE) return;
      const idx = gz * FIELD_SIZE + gx;
      if (!passable[idx] || val <= bounce[idx]) return;
      bounce[idx] = val;
      bounceQ.push(idx);
    };

    const lxDir = -sunDir.x, lyDir = -sunDir.y, lzDir = -sunDir.z;
    for (const sk of skies) {
      const s = sk.s;
      if (s.directOnly) continue; // lets direct sun through only; adds no sky fill or bounce
      const x0 = Math.floor(s.wx - s.w / 2), x1 = Math.ceil(s.wx + s.w / 2) - 1;
      const z0 = Math.floor(s.wz - s.d / 2), z1 = Math.ceil(s.wz + s.d / 2) - 1;
      for (let wz = z0; wz <= z1; wz++) for (let wx = x0; wx <= x1; wx++) {
        seedSky(wx, wz, 1.0);
        // Project direct sun hit from skylight down to floor level (baseY).
        if (lyDir > 0.05) {
          const tHit = (sk.ceilY - sk.baseY) / lyDir;
          const hx = Math.floor(wx + 0.5 - lxDir * tHit);
          const hz = Math.floor(wz + 0.5 - lzDir * tHit);
          seedBounce(hx, hz, 1.0);
        }
      }
    }
    for (const wn of wins) {
      const s = wn.s;
      const ix = Math.floor(s.wx + s.nx * 0.55);
      const iz = Math.floor(s.wz + s.nz * 0.55);
      seedSky(ix, iz, 0.9);
      const dotSun = lxDir * s.nx + lzDir * s.nz;
      if (dotSun < -0.05 && lyDir > 0.05) {
        const tHit = Math.max(0.5, Math.min(8, (s.wy - (playerLv * 4.5)) / lyDir));
        const hx = Math.floor(s.wx - lxDir * tHit);
        const hz = Math.floor(s.wz - lzDir * tHit);
        seedBounce(hx, hz, Math.min(1.0, Math.abs(dotSun)));
        seedBounce(ix, iz, Math.min(0.85, Math.abs(dotSun) * 0.85));
      }
    }

    const flood = (arr, queue, decay, minVal) => {
      let head = 0;
      while (head < queue.length) {
        const idx = queue[head++];
        const val = arr[idx] * decay;
        if (val < minVal) continue;
        const gx = idx % FIELD_SIZE, gz = (idx / FIELD_SIZE) | 0;
        if (gx > 0 && passable[idx - 1] && val > arr[idx - 1]) { arr[idx - 1] = val; queue.push(idx - 1); }
        if (gx + 1 < FIELD_SIZE && passable[idx + 1] && val > arr[idx + 1]) { arr[idx + 1] = val; queue.push(idx + 1); }
        if (gz > 0 && passable[idx - FIELD_SIZE] && val > arr[idx - FIELD_SIZE]) { arr[idx - FIELD_SIZE] = val; queue.push(idx - FIELD_SIZE); }
        if (gz + 1 < FIELD_SIZE && passable[idx + FIELD_SIZE] && val > arr[idx + FIELD_SIZE]) { arr[idx + FIELD_SIZE] = val; queue.push(idx + FIELD_SIZE); }
      }
    };
    flood(sky, skyQ, SKY_DECAY, 0.015);
    flood(bounce, bounceQ, BOUNCE_DECAY, 0.02);

    for (let i = 0; i < total; i++) {
      fieldData[i * 4] = Math.min(255, Math.round(sky[i] * 255));
      fieldData[i * 4 + 1] = Math.min(255, Math.round(bounce[i] * 255));
      fieldData[i * 4 + 2] = passable[i] ? 255 : 0;
      fieldData[i * 4 + 3] = 255;
    }
    uniforms.uFieldOrigin.value.set(ox, oz);
    uniforms.uFieldActive.value = (skies.length > 0 || wins.length > 0) ? 1 : 0;
    fieldTex.needsUpdate = true;
  }

  return {
    light: dirLight,
    depthMat,
    uniforms,
    get dir() { return sunDir; },
    markDirty() { dirty = true; lastFieldKey = ''; },
    hasOpenings() { return uniforms.uSkyCount.value > 0 || uniforms.uWinCount.value > 0; },
    setBounceEnabled(on) { uniforms.uSunBounce.value = on ? 1 : 0; },
    setSunDir(vec3) {
      sunDir.set(vec3[0], vec3[1], vec3[2]).normalize();
      uniforms.uSunDir.value.copy(sunDir);
      updateBasis();
      lastAnchor.set(Infinity, Infinity, Infinity);
      lastFieldKey = '';
      dirty = true;
    },
    setExtraWindows(list) { extraWindows = Array.isArray(list) ? list : []; lastOpenKey = ''; lastFieldKey = ''; dirty = true; },
    setExtraSkies(list) { extraSkies = Array.isArray(list) ? list : []; lastOpenKey = ''; lastFieldKey = ''; dirty = true; },
    setDoorBlocked(wx, wz, lv, blocked) {
      const k = `${wx},${wz},${lv}`;
      if (blocked === null) doorOverrides.delete(k);
      else doorOverrides.set(k, Boolean(blocked));
      doorVersion++;
      lastFieldKey = '';
      dirty = true;
    },
    clearDoorOverrides() { doorOverrides.clear(); doorVersion++; lastFieldKey = ''; dirty = true; },
    sampleFieldAt(wx, wz) {
      const ox = uniforms.uFieldOrigin.value.x;
      const oz = uniforms.uFieldOrigin.value.y;
      const gx = Math.floor(wx - ox), gz = Math.floor(wz - oz);
      if (gx < 0 || gz < 0 || gx >= FIELD_SIZE || gz >= FIELD_SIZE) return { sky: 0, bounce: 0, passable: false };
      const i = (gz * FIELD_SIZE + gx) * 4;
      return { sky: fieldData[i] / 255, bounce: fieldData[i + 1] / 255, passable: fieldData[i + 2] > 127 };
    },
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
      const nextSun = new THREE.Color().setRGB(...nextLight.sunColor, THREE.SRGBColorSpace);
      uniforms.uSunLightColor.value.set(nextSun.r, nextSun.g, nextSun.b);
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
      const chunkArr = Array.isArray(loadedChunks) ? loadedChunks : [...loadedChunks];
      const { changed: openChanged, skies, wins } = gatherOpenings(chunkArr, playerLv, px, pz);
      const anchorMoved = updateAnchor(px, py, pz, dirty);
      rebuildLightField(chunkArr, playerLv, px, pz, skies, wins);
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
        bounceEnabled: uniforms.uSunBounce.value > 0.5,
        exact: uniforms.uSunExact.value > 0.5,
        anchor: [Number(dirLight.target.position.x.toFixed(2)), Number(dirLight.target.position.y.toFixed(2)), Number(dirLight.target.position.z.toFixed(2))],
        shadowMapSize: curLight.shadowMapSize,
        fieldOrigin: [uniforms.uFieldOrigin.value.x, uniforms.uFieldOrigin.value.y],
      };
    },
    dispose() {
      scene.remove(dirLight, dirLight.target);
      if (sh.map) sh.map.dispose();
      fieldTex.dispose();
      depthMat.dispose();
    },
  };
}
