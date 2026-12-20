// Planar-reflection water renderer for chunked v1 worlds (?v1render=<seed>).
// Reuses workbench water presets (rippleStyle, deepTint, absorption, reflection, glint),
// light presets, and kit/fog.js, while supporting arbitrary negative/positive world coordinates.
import * as THREE from 'three';
import { applyRoomFog, withoutRoomFog } from './kit/fog.js';
import { SUN_MASK_GLSL, WORKBENCH_SUN_DIR } from './v1-sun.js';
import { CHUNK, SHALLOW, DEEP, overPit, SHALLOW_DEPTH, visibleWater } from '/v1js/tiles.js';
import { lightAt, lampFloods } from '/v1js/lighting.js';

const CLIP_SKIRT = 0.03;
const MAX_MIRRORS = 2;

const VERT = /* glsl */`
varying vec3 vW;
attribute float aDepth;
varying float vDepth;
attribute vec4 aLocalLight;
varying vec4 vLocalLight;
attribute vec3 aTint;
varying vec3 vTint;
attribute vec3 aDeepTint;
varying vec3 vDeepTint;
void main() {
  vec4 w = modelMatrix * vec4(position, 1.0);
  vW = w.xyz;
  vDepth = aDepth;
  vLocalLight = aLocalLight;
  vTint = aTint;
  vDeepTint = aDeepTint;
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

const FRAG = /* glsl */`
uniform sampler2D tRefl;
uniform mat4 texMat;
uniform sampler2D tWet;
uniform vec2 wetOrigin, wetSize;
uniform mat3 uvToPlane;
uniform vec3 tint, deepTint, sunCol, sunToward;
uniform int rStyle;
uniform float lowCost, absorb, reflStrength, f0, time, rScale, rSpeed, rAmp, distort, distortFalloff, glint, glintSize, tintWeight, haze, ambientTint;
uniform float rAngle, rStretch, reflBlur;
uniform float deepStrength, deepDepth, sunScatter, floorPathCap;
uniform vec3 uAtmosWaterMul;
${SUN_MASK_GLSL}
varying vec3 vW;
varying float vDepth;
varying vec4 vLocalLight;
varying vec3 vTint;
varying vec3 vDeepTint;

float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
vec3 vnoise(vec2 p){
  vec2 i = floor(p), f = fract(p);
  vec2 u = f*f*f*(f*(f*6.0-15.0)+10.0), du = 30.0*f*f*(f-1.0)*(f-1.0);
  float a = hash(i), b = hash(i+vec2(1.0,0.0)), c = hash(i+vec2(0.0,1.0)), d = hash(i+vec2(1.0,1.0));
  float k = a - b - c + d;
  return vec3(a + (b-a)*u.x + (c-a)*u.y + k*u.x*u.y,
              du.x*((b-a) + k*u.y), du.y*((c-a) + k*u.x));
}
float wh(vec2 p, float t){
  float a = 0.0;
  a += sin(dot(p, vec2( 0.9, 0.4))*rScale*1.0 + t*1.00);
  a += sin(dot(p, vec2(-0.5, 0.8))*rScale*1.7 + t*1.31) * 0.7;
  a += sin(dot(p, vec2( 0.2,-1.0))*rScale*2.9 + t*1.77) * 0.5;
  a += sin(dot(p, vec2(-0.8,-0.3))*rScale*4.3 + t*2.13) * 0.3;
  a += sin(dot(p, vec2( 0.6, 0.7))*rScale*6.1 + t*2.70) * 0.18;
  return a;
}
vec2 wv(vec2 q, vec2 k, float w, float t, float a, float b, vec3 n){
  return a * cos(dot(q, k) + w*t + b*(n.x - 0.5)) * (k + b*n.yz);
}
vec2 warpedSlope(vec2 q, float t, bool low){
  vec3 n1 = vnoise(q * 0.55 + vec2( 0.13, -0.21) * t);       n1.yz *= 0.55;
  vec3 n2 = vnoise(q * 0.8  + vec2(-0.17,  0.11) * t + 31.0); n2.yz *= 0.8;
  vec2 g = wv(q, vec2( 0.9, 0.4)*1.0, 1.00, t, 1.0, 3.0, n1)
         + wv(q, vec2(-0.5, 0.8)*1.7, 1.31, t, 0.7, 2.5, n2)
         + wv(q, vec2( 0.2,-1.0)*2.9, 1.77, t, 0.5, 3.5, n1);
  if (!low) {
    g += wv(q, vec2(-0.8,-0.3)*4.3, 2.13, t, 0.3,  2.0, n2)
       + wv(q, vec2( 0.6, 0.7)*6.1, 2.70, t, 0.18, 4.0, n1);
  }
  return g;
}
float wetAt(vec2 uv){
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return 0.0;
  vec3 q = uvToPlane * vec3(uv, 1.0);
  if (q.z <= 0.0) return 0.0;
  vec2 pc = (q.xy / q.z - wetOrigin) / wetSize;
  if (any(lessThan(pc, vec2(0.0))) || any(greaterThanEqual(pc, vec2(1.0)))) return 0.0;
  return texture2D(tWet, pc).r;
}
void main(){
  float t = time * rSpeed;
  vec2 g = vec2(0.0);
  float ca = cos(rAngle), sa = sin(rAngle);
  mat2 M = mat2(1.0, 0.0, 0.0, 1.0 / rStretch) * mat2(ca, sa, -sa, ca);
  vec2 P = M * vW.xz;
  if (rStyle == 3 || rStyle == 4) {
    g = warpedSlope(P * rScale, t, rStyle == 4) * rScale;
  } else {
    if (rStyle != 1) {
      vec2 q = P * rScale;
      vec3 n1 = vnoise(q * 1.0 + vec2( 0.8, 0.5) * t);
      vec3 n2 = vnoise(mat2(0.8,-0.6,0.6,0.8) * q * 2.3 + vec2(-0.6, 0.9) * t * 1.4 + 17.0);
      g = (n1.yz + 0.6*n2.yz) * rScale;
      if (rStyle == 2) g *= 0.25;
    }
    if (rStyle != 0) {
      float e = 0.04; float h0 = wh(P, t);
      g += vec2(wh(P+vec2(e,0.0), t)-h0, wh(P+vec2(0.0,e), t)-h0) / e;
    }
  }
  g = vec2(dot(M[0], g), dot(M[1], g));
  vec3 N = normalize(vec3(-g.x*rAmp, 1.0, -g.y*rAmp));
  vec3 V = normalize(cameraPosition - vW);
  float nv = max(dot(N, V), 0.0);
  float F = clamp((f0 + (1.0 - f0) * pow(1.0 - nv, 5.0)) * reflStrength, 0.0, 1.0);
  vec4 tc = texMat * vec4(vW, 1.0);
  float uvDistort = distort;
  if (distortFalloff > 0.0) uvDistort /= max(1.0, length(cameraPosition - vW) * distortFalloff);
  vec2 base = tc.xy / max(tc.w, 1e-4);
  vec2 uv = base + N.xz * uvDistort;
  vec3 refl = lowCost > 0.5 ? vec3(0.0) : texture2D(tRefl, wetAt(uv) > 0.5 ? uv : base).rgb;
  if (reflBlur > 0.0 && lowCost <= 0.5) {
    float r0 = hash(gl_FragCoord.xy) * 6.2832;
    vec3 acc = refl;
    for (int i = 0; i < 8; i++) {
      float an = r0 + float(i) * 2.39996, rr = reflBlur * sqrt((float(i) + 0.5) / 8.0);
      vec2 u2 = uv + vec2(0.5 * cos(an), sin(an)) * rr;
      acc += texture2D(tRefl, wetAt(u2) > 0.5 ? u2 : base).rgb;
    }
    refl = acc / 9.0;
  }
  float dVert = max(vDepth, 0.05);
  float path = dVert / max(V.y, 0.08);
  float sunM = v1SunMask(vW);
  if (floorPathCap < 16.0 && any(greaterThan(sunCol, vec3(0.0)))) {
    if (sunM > 0.0) path = dVert / max(V.y, mix(0.08, 1.0 / floorPathCap, sunM));
  }
  float T = exp(-absorb * path) * (1.0 - haze);
  float bodyA = (1.0 - F) * (1.0 - T);
  vec3 ambient = vLocalLight.rgb;
  vec3 occSky = v1OuterSkyAmount(vW, vec3(0.0, 1.0, 0.0)) * vLocalLight.w * uSkyColor;
  vec3 occBounce = v1SunBounceAmount(vW, vec3(0.0, 1.0, 0.0)) * uSunLightColor;
  ambient += occSky + occBounce;
  vec3 bl = mix(vec3(dot(ambient, vec3(0.2126, 0.7152, 0.0722))), ambient, ambientTint);
  vec3 body = mix(bl, bl * vTint, tintWeight) * uAtmosWaterMul;
  if (deepStrength > 0.0) {
    float deepK = deepStrength * smoothstep(0.0, deepDepth, dVert);
    body = mix(body, bl * vDeepTint * uAtmosWaterMul, deepK);
  }
  if (sunScatter > 0.0) body += vTint * sunCol * sunScatter * sunM;
  vec3 R = reflect(-sunToward, N);
  float sp = pow(max(dot(R, V), 0.0), glintSize) * glint * sunM;
  float wave = 1.0 + lowCost * clamp((N.x + N.z) * 1.5, -0.25, 0.25);
  vec3 prem = refl * F + body * wave * bodyA + sunCol * sp;
  float a = F + bodyA;
  gl_FragColor = vec4(prem, clamp(a + sp * 0.2, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const lin = (c) => {
  const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace);
  return new THREE.Vector3(k.r, k.g, k.b);
};
const rStyleOf = (s) => ({ noise: 0, waves: 1, mixed: 2, warped: 3, 'warped-low': 4 }[s] ?? 3);

// Extract water tiles of chunk layout L grouped by quantized water level (in cm).
export function extractChunkWater(world, L, regionWater = null) {
  const ox = L.ox, oz = L.oz;
  const allLamps = L.glow || L.lamps || [];
  const floods = lampFloods(allLamps, (tx, tz) => {
    const [M, j] = tx >= 0 && tz >= 0 && tx < 16 && tz < 16 ? [L, tz * 16 + tx] : world.cellOf(ox + tx, oz + tz);
    return M.tiles[j] !== 1; // WALL === 1
  });
  const sunAt = (x, z) => {
    let s = 0;
    for (const b of L.suns) {
      const dx = Math.max(0, Math.abs(x - b.x) - b.w / 2), dz = Math.max(0, Math.abs(z - b.z) - b.d / 2);
      const t = Math.max(0, 1 - Math.hypot(dx, dz) / 1.6);
      s += t * t * (3 - 2 * t);
    }
    return Math.min(1, s);
  };
  const tintRGB = regionWater?.tint || null;
  const deepRGB = regionWater?.deepTint || null;
  const lampScale = typeof regionWater?.lampScale === 'number' ? regionWater.lampScale : 1;
  const cellAmb = typeof regionWater?.ambientFloor === 'number' ? regionWater.ambientFloor : null;
  const cellSky = typeof regionWater?.skyStrength === 'number' ? regionWater.skyStrength : null;
  const hasOuter = L.suns.length > 0;
  const byLevel = new Map();
  const pushCell = (level, x, z, depth, luma, sun, abyss) => {
    const key = Math.round(level * 100);
    let bucket = byLevel.get(key);
    if (!bucket) { bucket = { key, level, cells: [] }; byLevel.set(key, bucket); }
    bucket.cells.push({ x, z, depth, luma, sun, abyss, tint: tintRGB, deepTint: deepRGB, lampScale, cellAmb, cellSky, hasOuter });
  };
  const zoneMult = L.zone === 3 ? 0.55 : L.zone === 2 ? 0.85 : L.cold ? 0.58 : 1.0;
  for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
    const i = z * CHUNK + x;
    const lv = visibleWater(L, i);
    if (lv === lv) {
      const wx = ox + x, wz = oz + z;
      const isAbyss = overPit(L, i);
      const depth = isAbyss ? 6.0 : Math.max(0.15, lv - L.h[i]);
      const m = lightAt(allLamps, x + 0.5, z + 0.5, floods);
      const s = L.suns.length ? sunAt(wx + 0.5, wz + 0.5) : 0;
      const luma = isAbyss ? 0.06 + 0.1 * m : (0.36 + 0.45 * m) * zoneMult;
      pushCell(lv, wx, wz, depth, luma, s, isAbyss);
    }
    if (L.up && L.up.tiles[i] === SHALLOW) {
      const lvUp = L.up.h[i] + SHALLOW_DEPTH;
      const wx = ox + x, wz = oz + z;
      const m = L.upLamps.length ? lightAt(L.upLamps, x + 0.5, z + 0.5) : 0.75;
      pushCell(lvUp, wx, wz, SHALLOW_DEPTH, (0.55 + 0.55 * m) * zoneMult, 0, false);
    }
  }
  return byLevel;
}

export function createV1WaterSystem(renderer, scene, preset, light, size, fog, v1Sun = null) {
  const group = new THREE.Group();
  scene.add(group);
  let curWater = preset, curLight = light, viewSize = [size.x, size.y];
  let simTime = 0, dirty = false;
  const chunkBuckets = new Map(); // chunkKey -> Map<levelKey, bucket>
  const planes = new Map();       // levelKey -> planeObj

  const mirrorSize = (w, h) => [w, h].map((v) => Math.max(64, Math.floor(v * curWater.reflectionScale)));
  const virt = new THREE.PerspectiveCamera();
  const nrm = new THREE.Vector3(0, 1, 0);
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), rot = new THREE.Matrix4();

  function makePlane(levelKey, level) {
    const rt = new THREE.WebGLRenderTarget(...mirrorSize(...viewSize), { type: THREE.HalfFloatType, samples: 0 });
    rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
    const wetTex = new THREE.DataTexture(new Uint8Array(4), 2, 2, THREE.RedFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter);
    wetTex.colorSpace = THREE.NoColorSpace; wetTex.generateMipmaps = false; wetTex.needsUpdate = true;
    const texMat = new THREE.Matrix4(), uvToPlane = new THREE.Matrix3();
    const mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.CustomBlending,
      blendEquation: THREE.AddEquation,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendSrcAlpha: THREE.OneFactor,
      blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
      uniforms: {
        tRefl: { value: rt.texture },
        texMat: { value: texMat },
        tWet: { value: wetTex },
        wetOrigin: { value: new THREE.Vector2(0, 0) },
        wetSize: { value: new THREE.Vector2(2, 2) },
        uvToPlane: { value: uvToPlane },
        tint: { value: lin(curWater.tint) },
        deepTint: { value: lin(curWater.deepTint) },
        sunCol: { value: lin(curLight.sunColor).multiplyScalar(curLight.sunStrength * 0.55) },
        sunToward: { value: (v1Sun ? v1Sun.dir : WORKBENCH_SUN_DIR).clone().negate() },
        ...(v1Sun ? v1Sun.uniforms : {}),
        rStyle: { value: rStyleOf(curWater.rippleStyle) },
        absorb: { value: curWater.absorption },
        tintWeight: { value: curWater.tintWeight },
        haze: { value: curWater.haze },
        ambientTint: { value: curWater.ambientTint },
        reflStrength: { value: curWater.reflection },
        lowCost: { value: 0 },
        f0: { value: curWater.f0 },
        time: { value: simTime },
        rScale: { value: curWater.rippleScale },
        rSpeed: { value: curWater.rippleSpeed },
        rAmp: { value: curWater.rippleAmp },
        rAngle: { value: ((curWater.rippleAngle ?? 0) * Math.PI) / 180 },
        rStretch: { value: curWater.rippleStretch ?? 1 },
        reflBlur: { value: curWater.reflectionBlur ?? 0 },
        distort: { value: curWater.distort },
        distortFalloff: { value: curWater.distortFalloff ?? 0 },
        glint: { value: curWater.glint },
        glintSize: { value: curWater.glintSize },
        deepStrength: { value: curWater.deepStrength },
        deepDepth: { value: curWater.deepDepth },
        sunScatter: { value: curWater.sunScatter ?? 0.35 },
        floorPathCap: { value: curWater.floorPathCap ?? 16 },
        uAtmosWaterMul: { value: new THREE.Vector3(1, 1, 1) },
      },
    });
    applyRoomFog(mat, fog, 'gl_Position = projectionMatrix * viewMatrix * w;', '(viewMatrix * w).xyz');
    const geo = new THREE.BufferGeometry();
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = 5;
    mesh.frustumCulled = false;
    group.add(mesh);
    return {
      key: levelKey,
      level,
      rt,
      wetTex,
      texMat,
      uvToPlane,
      mat,
      mesh,
      clipPlane: new THREE.Plane(new THREE.Vector3(0, 1, 0), -(level - CLIP_SKIRT)),
      refPoint: new THREE.Vector3(0, level, 0),
      cellCount: 0,
      bounds: { minX: 0, maxX: 0, minZ: 0, maxZ: 0 },
    };
  }

  function disposePlane(p) {
    group.remove(p.mesh);
    p.mesh.geometry.dispose();
    p.mat.dispose();
    p.rt.dispose();
    p.wetTex.dispose();
  }

  function rebuild() {
    dirty = false;
    const grouped = new Map();
    for (const buckets of chunkBuckets.values()) {
      for (const [k, b] of buckets) {
        let g = grouped.get(k);
        if (!g) { g = { level: b.level, cells: [] }; grouped.set(k, g); }
        for (let i = 0; i < b.cells.length; i++) g.cells.push(b.cells[i]);
      }
    }
    for (const [k, p] of planes) {
      if (!grouped.has(k)) { disposePlane(p); planes.delete(k); }
    }
    const skyBase = lin(curLight.skyHorizon).lerp(lin(curLight.skyTop), curWater.skyMix);
    const bounceMul = Math.max(0, Math.min(4, curLight.bounceGain ?? 1));
    const ambFloor = Math.max(0, curLight.ambientFloor ?? 0);

    for (const [k, g] of grouped) {
      let p = planes.get(k);
      if (!p) { p = makePlane(k, g.level); planes.set(k, p); }
      const n = g.cells.length;
      p.cellCount = n;
      if (!n) { p.mesh.visible = false; continue; }
      let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
      const pos = new Float32Array(n * 12);
      const depth = new Float32Array(n * 4);
      const lightArr = new Float32Array(n * 16);
      const tintArr = new Float32Array(n * 12);
      const deepArr = new Float32Array(n * 12);
      const idx = n * 4 > 65535 ? new Uint32Array(n * 6) : new Uint16Array(n * 6);
      const y = g.level;
      const baseTint = lin(curWater.tint), baseDeep = lin(curWater.deepTint);
      // Average depth, lighting, and per-region water tints across shared integer corners so boundaries blend smoothly.
      const vKey = (vx, vz) => (vx + 1048576) * 2097152 + (vz + 1048576);
      const verts = new Map();
      const addVert = (vx, vz, d, lr, lg, lb, sun, tr, tg, tb, dr, dg, db) => {
        const key = vKey(vx, vz);
        let acc = verts.get(key);
        if (!acc) { acc = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]; verts.set(key, acc); }
        acc[0] += d; acc[1] += lr; acc[2] += lg; acc[3] += lb; acc[4] += sun; acc[5] += 1;
        acc[6] += tr; acc[7] += tg; acc[8] += tb;
        acc[9] += dr; acc[10] += dg; acc[11] += db;
      };
      for (let i = 0; i < n; i++) {
        const c = g.cells[i], x0 = c.x, z0 = c.z, x1 = x0 + 1, z1 = z0 + 1;
        const lampOn = Math.max(0, c.lampScale ?? 1) * bounceMul;
        const effSkyRaw = c.cellSky !== null && c.cellSky !== undefined ? Math.max(0, c.cellSky) : Math.max(0, curLight.skyStrength ?? 0);
        const effAmb = c.cellAmb !== null && c.cellAmb !== undefined ? Math.max(0, c.cellAmb) : ambFloor;
        const lightTerm = lampOn * 0.34 + effAmb;
        const abyssLit = Math.min(1, lampOn + effAmb * 10);
        const lr = c.abyss ? 0.02 * abyssLit : skyBase.x * lightTerm * c.luma;
        const lg = c.abyss ? 0.04 * abyssLit : skyBase.y * lightTerm * c.luma;
        const lb = c.abyss ? 0.07 * abyssLit : skyBase.z * lightTerm * c.luma;
        const ct = c.tint ? lin(c.tint) : baseTint;
        const cd = c.deepTint ? lin(c.deepTint) : baseDeep;
        addVert(x0, z0, c.depth, lr, lg, lb, effSkyRaw, ct.x, ct.y, ct.z, cd.x, cd.y, cd.z);
        addVert(x0, z1, c.depth, lr, lg, lb, effSkyRaw, ct.x, ct.y, ct.z, cd.x, cd.y, cd.z);
        addVert(x1, z1, c.depth, lr, lg, lb, effSkyRaw, ct.x, ct.y, ct.z, cd.x, cd.y, cd.z);
        addVert(x1, z0, c.depth, lr, lg, lb, effSkyRaw, ct.x, ct.y, ct.z, cd.x, cd.y, cd.z);
      }
      for (let i = 0; i < n; i++) {
        const c = g.cells[i], x0 = c.x, z0 = c.z, x1 = x0 + 1, z1 = z0 + 1;
        if (x0 < minX) minX = x0;
        if (x1 > maxX) maxX = x1;
        if (z0 < minZ) minZ = z0;
        if (z1 > maxZ) maxZ = z1;
        const po = i * 12, v0 = i * 4, io = i * 6;
        pos[po] = x0; pos[po + 1] = y; pos[po + 2] = z0;
        pos[po + 3] = x0; pos[po + 4] = y; pos[po + 5] = z1;
        pos[po + 6] = x1; pos[po + 7] = y; pos[po + 8] = z1;
        pos[po + 9] = x1; pos[po + 10] = y; pos[po + 11] = z0;
        const corners = [[x0, z0], [x0, z1], [x1, z1], [x1, z0]];
        for (let k2 = 0; k2 < 4; k2++) {
          const acc = verts.get(vKey(corners[k2][0], corners[k2][1]));
          const inv = 1 / acc[5];
          depth[v0 + k2] = acc[0] * inv;
          const lo = (v0 + k2) * 4;
          lightArr[lo] = acc[1] * inv;
          lightArr[lo + 1] = acc[2] * inv;
          lightArr[lo + 2] = acc[3] * inv;
          lightArr[lo + 3] = acc[4] * inv;
          const to = (v0 + k2) * 3;
          tintArr[to] = acc[6] * inv; tintArr[to + 1] = acc[7] * inv; tintArr[to + 2] = acc[8] * inv;
          deepArr[to] = acc[9] * inv; deepArr[to + 1] = acc[10] * inv; deepArr[to + 2] = acc[11] * inv;
        }
        idx[io] = v0; idx[io + 1] = v0 + 1; idx[io + 2] = v0 + 2;
        idx[io + 3] = v0; idx[io + 4] = v0 + 2; idx[io + 5] = v0 + 3;
      }
      const nextGeo = new THREE.BufferGeometry();
      nextGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      nextGeo.setAttribute('aDepth', new THREE.BufferAttribute(depth, 1));
      nextGeo.setAttribute('aLocalLight', new THREE.BufferAttribute(lightArr, 4));
      nextGeo.setAttribute('aTint', new THREE.BufferAttribute(tintArr, 3));
      nextGeo.setAttribute('aDeepTint', new THREE.BufferAttribute(deepArr, 3));
      nextGeo.setIndex(new THREE.BufferAttribute(idx, 1));
      nextGeo.computeBoundingSphere();
      p.mesh.geometry.dispose();
      p.mesh.geometry = nextGeo;
      p.mesh.visible = true;
      p.bounds = { minX, maxX, minZ, maxZ };

      const w = Math.max(2, maxX - minX), d = Math.max(2, maxZ - minZ);
      const mask = new Uint8Array(w * d);
      for (let i = 0; i < n; i++) {
        const c = g.cells[i];
        mask[(c.z - minZ) * w + (c.x - minX)] = 255;
      }
      const nextTex = new THREE.DataTexture(mask, w, d, THREE.RedFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter);
      nextTex.colorSpace = THREE.NoColorSpace; nextTex.generateMipmaps = false; nextTex.needsUpdate = true;
      p.wetTex.dispose();
      p.wetTex = nextTex;
      p.mat.uniforms.tWet.value = nextTex;
      p.mat.uniforms.wetOrigin.value.set(minX, minZ);
      p.mat.uniforms.wetSize.value.set(w, d);
    }
  }

  function renderMirror(p, camera) {
    camera.updateMatrixWorld();
    v1.setFromMatrixPosition(camera.matrixWorld);
    v1.sub(p.refPoint).reflect(nrm).add(p.refPoint);
    rot.extractRotation(camera.matrixWorld);
    v2.set(0, 0, -1).applyMatrix4(rot).add(camera.position);
    v2.sub(p.refPoint).reflect(nrm).add(p.refPoint);
    virt.position.copy(v1);
    virt.up.set(0, 1, 0).applyMatrix4(rot).reflect(nrm);
    virt.lookAt(v2);
    virt.fov = camera.fov; virt.aspect = camera.aspect; virt.near = camera.near; virt.far = camera.far;
    virt.updateProjectionMatrix(); virt.updateMatrixWorld();
    p.texMat.copy(bias).multiply(virt.projectionMatrix).multiply(virt.matrixWorldInverse);
    {
      const e = p.texMat.elements, y = p.level, row = (i) => [e[i], e[8 + i], e[4 + i] * y + e[12 + i]];
      p.uvToPlane.set(...row(0), ...row(1), ...row(3)).invert();
    }
    const prevVis = group.visible;
    group.visible = false;
    const prevT = renderer.getRenderTarget();
    const prevClip = renderer.clippingPlanes;
    const prevShadow = renderer.shadowMap.needsUpdate;
    renderer.shadowMap.needsUpdate = false;
    renderer.clippingPlanes = [p.clipPlane];
    renderer.setRenderTarget(p.rt);
    renderer.clear();
    withoutRoomFog(fog, () => renderer.render(scene, virt));
    renderer.setRenderTarget(prevT);
    renderer.clippingPlanes = prevClip;
    renderer.shadowMap.needsUpdate = prevShadow;
    group.visible = prevVis;
  }

  return {
    group,
    setChunk(key, world, L, regionWater = null) {
      const buckets = extractChunkWater(world, L, regionWater);
      if (buckets.size) chunkBuckets.set(key, buckets);
      else chunkBuckets.delete(key);
      dirty = true;
    },
    removeChunk(key) {
      if (chunkBuckets.delete(key)) dirty = true;
    },
    has: (key) => chunkBuckets.has(key),
    // water that is not a tile chunk (an authored room): one level per call, cells are 1 m squares
    setCells(key, level, cells) {
      const k = Math.round(level * 100);
      chunkBuckets.set(key, new Map([[k, { key: k, level, cells: cells.map((c) => ({ luma: 0.6, sun: 0, abyss: false, tint: null, deepTint: null, lampScale: 1, cellAmb: null, cellSky: null, hasOuter: false, ...c })) }]]));
      dirty = true;
    },
    clear() {
      chunkBuckets.clear();
      for (const p of planes.values()) disposePlane(p);
      planes.clear();
      dirty = false;
    },
    setTime(t) {
      simTime = t;
      for (const p of planes.values()) p.mat.uniforms.time.value = t;
    },
    setAtmosMul(r, g, b) {
      for (const p of planes.values()) p.mat.uniforms.uAtmosWaterMul.value.set(r, g, b);
    },
    renderReflections(camera) {
      if (dirty) rebuild();
      if (!planes.size) return;
      const list = [...planes.values()].filter((p) => p.cellCount > 0 && camera.position.y > p.level - 0.15);
      list.sort((a, b) => Math.abs(camera.position.y - a.level) - Math.abs(camera.position.y - b.level));
      const active = new Set(list.slice(0, MAX_MIRRORS));
      for (const p of planes.values()) {
        const useMirror = active.has(p) && curWater.reflection > 0;
        p.mat.uniforms.lowCost.value = useMirror ? 0 : 1;
        p.mat.uniforms.reflStrength.value = useMirror ? curWater.reflection : 0;
        if (useMirror) renderMirror(p, camera);
      }
    },
    update(waterP, lightP) {
      const lightChanged = curLight !== lightP
        || curLight.skyStrength !== lightP.skyStrength
        || curLight.ambientFloor !== lightP.ambientFloor
        || curLight.bounceGain !== lightP.bounceGain
        || curLight.lampGain !== lightP.lampGain
        || curLight.sunStrength !== lightP.sunStrength;
      curWater = waterP;
      curLight = lightP;
      for (const p of planes.values()) {
        const u = p.mat.uniforms;
        u.tint.value.copy(lin(waterP.tint));
        u.deepTint.value.copy(lin(waterP.deepTint));
        u.sunCol.value.copy(lin(lightP.sunColor)).multiplyScalar(lightP.sunStrength * 0.55);
        if (v1Sun) u.sunToward.value.copy(v1Sun.dir).negate();
        u.rStyle.value = rStyleOf(waterP.rippleStyle);
        u.absorb.value = waterP.absorption;
        u.tintWeight.value = waterP.tintWeight;
        u.haze.value = waterP.haze;
        u.ambientTint.value = waterP.ambientTint;
        u.f0.value = waterP.f0;
        if (u.lowCost.value === 0) u.reflStrength.value = waterP.reflection;
        u.rScale.value = waterP.rippleScale;
        u.rSpeed.value = waterP.rippleSpeed;
        u.rAmp.value = waterP.rippleAmp;
        u.rAngle.value = ((waterP.rippleAngle ?? 0) * Math.PI) / 180;
        u.rStretch.value = waterP.rippleStretch ?? 1;
        u.reflBlur.value = waterP.reflectionBlur ?? 0;
        u.distort.value = waterP.distort;
        u.distortFalloff.value = waterP.distortFalloff ?? 0;
        u.glint.value = waterP.glint;
        u.glintSize.value = waterP.glintSize;
        u.deepStrength.value = waterP.deepStrength;
        u.deepDepth.value = waterP.deepDepth;
        u.sunScatter.value = waterP.sunScatter ?? 0.35;
        u.floorPathCap.value = waterP.floorPathCap ?? 16;
        p.rt.setSize(...mirrorSize(...viewSize));
      }
      if (lightChanged) dirty = true;
    },
    resize(w, h) {
      viewSize = [w, h];
      for (const p of planes.values()) p.rt.setSize(...mirrorSize(w, h));
    },
    stats() {
      let cells = 0;
      for (const p of planes.values()) cells += p.cellCount;
      return { planes: planes.size, cells };
    },
    dispose() {
      this.clear();
      scene.remove(group);
    },
  };
}
