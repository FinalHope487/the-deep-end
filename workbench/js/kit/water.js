// K2: water. Planar reflection (mirror camera + clip plane), see-through to the tiled floor by depth absorption,
// animated ripples that bend the reflection and break up the sun glint.
import * as THREE from 'three';
import { applyRoomFog } from './fog.js';

const VERT = /* glsl */`
varying vec3 vW;
#ifdef DEEP_TINT
attribute float aDepth;
varying float vDepth;
#endif
#ifdef LOCAL_WATER_LIGHT
attribute vec4 aLocalLight;
varying vec4 vLocalLight;
#endif
void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz;
#ifdef DEEP_TINT
  vDepth = aDepth; // signed: interpolated first, clamped per fragment
#endif
#ifdef LOCAL_WATER_LIGHT
  vLocalLight = aLocalLight;
#endif
  gl_Position = projectionMatrix * viewMatrix * w; }`;

const FRAG = /* glsl */`
uniform sampler2D tRefl; uniform mat4 texMat;
uniform sampler2D tWet; uniform vec2 wetSize; uniform mat3 uvToPlane; // where the water is (1 per cell), and reflection uv -> water-plane x, z
uniform vec3 tint, bodyLight, sunCol, sunToward;
uniform int rStyle;
uniform float lowCost, absorb, reflStrength, f0, depth, time, rScale, rSpeed, rAmp, distort, distortFalloff, glint, glintSize, tintWeight, haze, ambientTint;
uniform float rAngle, rStretch, reflBlur; // ripple direction (rad) and crest stretch (1 = round); reflection blur radius in uv (0 = off)
varying vec3 vW;
#ifdef DEEP_TINT
uniform vec3 deepTint;
uniform float deepStrength, deepDepth;
varying float vDepth;
#endif
#ifdef LOCAL_WATER_LIGHT
varying vec4 vLocalLight; // rgb: local light at this point of the water (item 2 method 1), a: 1 where the sun reaches it
uniform float sunScatter, floorPathCap; // sunlit water: sunScatter 0 and floorPathCap 16 leave the picture as it was
#endif
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
// 2D value noise: returns vec3(value, d/dx, d/dy), quintic smoothing, one hash fetch of 4 corners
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
// one sine of the warped style: phase = dot(q,k) + w*t + b*(n-0.5); slope = a*cos(phase)*(k + b*dn/dq)
vec2 wv(vec2 q, vec2 k, float w, float t, float a, float b, vec3 n){
  return a * cos(dot(q, k) + w*t + b*(n.x - 0.5)) * (k + b*n.yz);
}
// warped (3) and warped-low (4): the sines of wh() with their phase bent by two slow noise fields, analytic slope.
// low keeps the 3 largest sines and the same bending.
vec2 warpedSlope(vec2 q, float t, bool low){
  vec3 n1 = vnoise(q * 0.55 + vec2( 0.13, -0.21) * t);       n1.yz *= 0.55; // chain rule of the noise scale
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
// 1 where the reflection uv looks at a point of the water plane that is over water, else 0 (see main)
float wetAt(vec2 uv){
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThanEqual(uv, vec2(1.0)))) return 0.0;
  vec3 q = uvToPlane * vec3(uv, 1.0);
  if (q.z <= 0.0) return 0.0;
  vec2 pc = q.xy / q.z / wetSize;
  if (any(lessThan(pc, vec2(0.0))) || any(greaterThanEqual(pc, vec2(1.0)))) return 0.0;
  return texture2D(tWet, pc).r;
}
void main(){
  float t = time * rSpeed;
  vec2 g = vec2(0.0);
  // the ripples are made in a turned and stretched copy of the water plane: P = M x; the slope goes back with M transposed
  // (angle 0 and stretch 1 give M = identity exactly, so the picture is as before)
  float ca = cos(rAngle), sa = sin(rAngle);
  mat2 M = mat2(1.0, 0.0, 0.0, 1.0 / rStretch) * mat2(ca, sa, -sa, ca);
  vec2 P = M * vW.xz;
  if (rStyle == 3 || rStyle == 4) {
    g = warpedSlope(P * rScale, t, rStyle == 4) * rScale;
  } else {
  if (rStyle != 1) { // noise (0) and the fine detail of mixed (2)
    vec2 q = P * rScale;
    // two layers: different frequency, direction and drift; small, broken, multi-directional
    vec3 n1 = vnoise(q * 1.0 + vec2( 0.8, 0.5) * t);
    vec3 n2 = vnoise(mat2(0.8,-0.6,0.6,0.8) * q * 2.3 + vec2(-0.6, 0.9) * t * 1.4 + 17.0);
    g = (n1.yz + 0.6*n2.yz) * rScale;
    if (rStyle == 2) g *= 0.25;
  }
  if (rStyle != 0) { // waves (1) and the base of mixed (2): 5 summed sines, finite-difference slope
    float e = 0.04; float h0 = wh(P, t);
    g += vec2(wh(P+vec2(e,0.0), t)-h0, wh(P+vec2(0.0,e), t)-h0) / e;
  }
  }
  g = vec2(dot(M[0], g), dot(M[1], g));
  vec3 N = normalize(vec3(-g.x*rAmp, 1.0, -g.y*rAmp));
  vec3 V = normalize(cameraPosition - vW);
  float nv = max(dot(N,V), 0.0);
  float F = f0 + (1.0-f0)*pow(1.0-nv, 5.0);
  F = clamp(F*reflStrength + (reflStrength-1.0)*0.0, 0.0, 1.0);
  vec4 tc = texMat * vec4(vW,1.0);
  // artistic, not physical: keep the offset up to 1 / distortFalloff metres from the camera, then shrink it with 1 / distance (0 = off, the old offset)
  float uvDistort = distort;
  if (distortFalloff > 0.0) uvDistort /= max(1.0, length(cameraPosition - vW) * distortFalloff);
  vec2 uv = tc.xy/tc.w + N.xz*uvDistort;
  // the rippled sample reflects another point of the water plane; if that point is not over water (inside a wall), the mirror pass saw through
  // the wall cut away by the clip plane (sky, the next room): take the undistorted sample instead
  // (a rippled uv outside the reflection texture, or a plane point outside the room, also falls back)
  vec2 base = tc.xy/tc.w;
  vec3 refl = lowCost > 0.5 ? vec3(0.0) : texture2D(tRefl, wetAt(uv) > 0.5 ? uv : base).rgb;
  // rough water: 8 more samples on a disc twice as tall as wide (a rippled mirror smears up and down the screen), turned per pixel;
  // each tap that falls off the water takes the undistorted sample, like the one above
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
  float path = depth / max(V.y, 0.06);
#ifdef LOCAL_WATER_LIGHT
  // sunlit floor shows through: where the sun reaches the water, a cap below 16 shortens the slanted path (16 = off, keeps the 0.06 above)
  if (floorPathCap < 16.0 && any(greaterThan(sunCol, vec3(0.0)))) {
    float sunMask = clamp(vLocalLight.a, 0.0, 1.0);
    if (sunMask > 0.0) path = depth / max(V.y, mix(0.06, 1.0 / floorPathCap, sunMask));
  }
#endif
  float T = exp(-absorb*path) * (1.0 - haze);                 // light from the floor that survives the water
  float bodyA = (1.0-F)*(1.0-T);               // water body colour weight; alpha = 1-(1-F)*T
#ifdef LOCAL_WATER_LIGHT
  vec3 ambient = vLocalLight.rgb;
#else
  vec3 ambient = bodyLight;
#endif
  vec3 bl = mix(vec3(dot(ambient, vec3(0.2126,0.7152,0.0722))), ambient, ambientTint);
  vec3 body = mix(bl, bl*tint, tintWeight);
#ifdef DEEP_TINT
  // item 22: tint by the vertical depth to the floor; absorption, alpha and reflection keep the constant depth
  float deepK = deepStrength * smoothstep(0.0, deepDepth, max(vDepth, 0.0));
  body = mix(body, bl*deepTint, deepK);
#endif
#ifdef LOCAL_WATER_LIGHT
  // sun scattered inside the water, where the sun reaches it; not view dependent (it still goes through bodyA, so Fresnel weighs it)
  if (sunScatter > 0.0) body += tint * sunCol * sunScatter * clamp(vLocalLight.a, 0.0, 1.0);
#endif
  vec3 R = reflect(-sunToward, N);
  float sp = pow(max(dot(R, V), 0.0), glintSize) * glint;
#ifdef LOCAL_WATER_LIGHT
  sp *= clamp(vLocalLight.a, 0.0, 1.0); // no sun glint where the sun does not reach the water
#endif
  float wave = 1.0 + lowCost*clamp((N.x + N.z)*1.5, -0.25, 0.25); // low-cost form: the ripples shade the tint
  vec3 prem = refl*F + body*wave*bodyA + sunCol*sp;
  float a = F + bodyA;
  gl_FragColor = vec4(prem, clamp(a + sp*0.2, 0.0, 1.0));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CLIP_SKIRT = 0.03;
export function createWater(room, plan, preset, light, renderer, size, fog = null, localLight = null) {
  const maxTex = renderer.capabilities.maxTextureSize;
  if (room.w > maxTex || room.d > maxTex) throw new Error(`room "${room.id}": water mask ${room.w} x ${room.d} is larger than this device's texture limit ${maxTex}`);
  if (localLight !== null) { // RGBA per vertex from buildLocalIndirect().sampleWater: finite RGB >= 0, sun visibility 0 or 1
    const m = plan.pos.length / 3; let ok = localLight instanceof Float32Array && localLight.length === m * 4;
    for (let i = 0; ok && i < m; i++) ok = [0, 1, 2].every((k) => Number.isFinite(localLight[i * 4 + k]) && localLight[i * 4 + k] >= 0) && (localLight[i * 4 + 3] === 0 || localLight[i * 4 + 3] === 1);
    if (!ok) throw new Error(`room "${room.id}": local water light needs finite RGB and sun visibility per vertex`);
  }
  const deep = preset.deepStrength > 0; // off: no define, no attribute, no uniforms, the shader is the same as before item 22
  if (deep) { // a plain loop: every() skips holes, and Math.fround alone accepts null and numeric text
    const d = plan.depth, fail = () => { throw new Error(`room "${room.id}": deep tint needs one finite Float32 depth per water vertex`); };
    if (!Array.isArray(d) || d.length !== plan.pos.length / 3) fail();
    for (let i = 0; i < d.length; i++) if (!Number.isFinite(d[i]) || !Number.isFinite(Math.fround(d[i]))) fail();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(plan.pos, 3));
  if (deep) geo.setAttribute('aDepth', new THREE.Float32BufferAttribute(plan.depth, 1));
  if (localLight !== null) geo.setAttribute('aLocalLight', new THREE.BufferAttribute(localLight, 4));
  geo.setIndex(plan.idx);
  const sun = room.sources.find((s) => s.type === 'sun');
  const sd = sun ? new THREE.Vector3(...sun.dir).normalize() : new THREE.Vector3(0, -1, 0);
  const mirrorSize = (w, h) => [w, h].map((v) => Math.max(64, Math.floor(v * preset.reflectionScale)));
  let viewSize = [size.x, size.y]; // the last size the mirror was made for
  const rt = new THREE.WebGLRenderTarget(...mirrorSize(size.x, size.y), { type: THREE.HalfFloatType, samples: 0 });
  rt.texture.colorSpace = THREE.LinearSRGBColorSpace;
  const lin = (c) => { const k = new THREE.Color().setRGB(c[0], c[1], c[2], THREE.SRGBColorSpace); return new THREE.Vector3(k.r, k.g, k.b); };
  const texMat = new THREE.Matrix4(), uvToPlane = new THREE.Matrix3();
  // one texel per cell, 255 where a water quad has its centre (outside the grid: no water, clamped to the edge cells, which are walls)
  const wet = new Uint8Array(room.w * room.d);
  for (let q = 0; q < plan.pos.length / 3; q += 4) { const cx = Math.floor((plan.pos[q * 3] + plan.pos[(q + 3) * 3]) / 2 / room.unit), cz = Math.floor((plan.pos[q * 3 + 2] + plan.pos[(q + 3) * 3 + 2]) / 2 / room.unit); if (cx >= 0 && cx < room.w && cz >= 0 && cz < room.d) wet[cz * room.w + cx] = 255; }
  const wetTex = new THREE.DataTexture(wet, room.w, room.d, THREE.RedFormat, THREE.UnsignedByteType, THREE.UVMapping, THREE.ClampToEdgeWrapping, THREE.ClampToEdgeWrapping, THREE.NearestFilter, THREE.NearestFilter);
  wetTex.colorSpace = THREE.NoColorSpace; wetTex.generateMipmaps = false; wetTex.needsUpdate = true;
  const mat = new THREE.ShaderMaterial({
    ...(deep || localLight !== null ? { defines: { ...(deep ? { DEEP_TINT: 1 } : {}), ...(localLight !== null ? { LOCAL_WATER_LIGHT: 1 } : {}) } } : {}),
    vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneMinusSrcAlphaFactor,
    uniforms: {
      tRefl: { value: rt.texture }, texMat: { value: texMat }, tWet: { value: wetTex }, wetSize: { value: new THREE.Vector2(room.w * room.unit, room.d * room.unit) }, uvToPlane: { value: uvToPlane },
      tint: { value: lin(preset.tint) },
      bodyLight: { value: new THREE.Vector3(...lin(light.skyHorizon).lerp(lin(light.skyTop), preset.skyMix).toArray().map((c) => c * 0.5 * light.skyStrength + light.ambientFloor)) },
      sunCol: { value: lin(light.sunColor).multiplyScalar(light.sunStrength) },
      sunToward: { value: sd.clone().negate() },
      rStyle: { value: { noise: 0, waves: 1, mixed: 2, warped: 3, 'warped-low': 4 }[preset.rippleStyle] ?? 0 },
      absorb: { value: preset.absorption }, tintWeight: { value: preset.tintWeight }, haze: { value: preset.haze }, ambientTint: { value: preset.ambientTint }, reflStrength: { value: preset.reflection }, lowCost: { value: 0 }, f0: { value: preset.f0 },
      depth: { value: room.waterLevel }, time: { value: 0 },
      rScale: { value: preset.rippleScale }, rSpeed: { value: preset.rippleSpeed }, rAmp: { value: preset.rippleAmp },
      rAngle: { value: ((preset.rippleAngle ?? 0) * Math.PI) / 180 }, rStretch: { value: preset.rippleStretch ?? 1 }, reflBlur: { value: preset.reflectionBlur ?? 0 },
      distort: { value: preset.distort }, distortFalloff: { value: preset.distortFalloff ?? 0 }, glint: { value: preset.glint }, glintSize: { value: preset.glintSize },
      ...(localLight !== null ? { sunScatter: { value: preset.sunScatter ?? 0 }, floorPathCap: { value: preset.floorPathCap ?? 16 } } : {}),
      ...(deep ? { deepTint: { value: lin(preset.deepTint) }, deepStrength: { value: preset.deepStrength }, deepDepth: { value: preset.deepDepth } } : {}),
    },
  });
  applyRoomFog(mat, fog, 'gl_Position = projectionMatrix * viewMatrix * w;', '(viewMatrix * w).xyz'); // no-op without fog
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 5;
  mesh.frustumCulled = false;

  const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(room.waterLevel - CLIP_SKIRT)); // keeps 3 cm of wall under the waterline in the mirror, so filtering at a wall's foot does not pick up what lies behind it
  const virt = new THREE.PerspectiveCamera();
  const rp = new THREE.Vector3(0, room.waterLevel, 0), nrm = new THREE.Vector3(0, 1, 0);
  const bias = new THREE.Matrix4().set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1);
  const v1 = new THREE.Vector3(), v2 = new THREE.Vector3(), rot = new THREE.Matrix4();

  function renderReflection(scene, camera) {
    camera.updateMatrixWorld();
    v1.setFromMatrixPosition(camera.matrixWorld);
    v1.sub(rp).reflect(nrm).add(rp); // mirrored eye
    rot.extractRotation(camera.matrixWorld);
    v2.set(0, 0, -1).applyMatrix4(rot).add(camera.position);
    v2.sub(rp).reflect(nrm).add(rp); // mirrored target
    virt.position.copy(v1);
    virt.up.set(0, 1, 0).applyMatrix4(rot).reflect(nrm);
    virt.lookAt(v2);
    virt.fov = camera.fov; virt.aspect = camera.aspect; virt.near = camera.near; virt.far = camera.far;
    virt.updateProjectionMatrix(); virt.updateMatrixWorld();
    texMat.copy(bias).multiply(virt.projectionMatrix).multiply(virt.matrixWorldInverse);
    { // on the plane y = waterLevel: (u w, v w, w) = H (x, z, 1); uvToPlane = H^-1
      const e = texMat.elements, y = room.waterLevel, row = (i) => [e[i], e[8 + i], e[4 + i] * y + e[12 + i]];
      uvToPlane.set(...row(0), ...row(1), ...row(3)).invert();
    }
    mesh.visible = false;
    const prevT = renderer.getRenderTarget();
    const prevClip = renderer.clippingPlanes;
    renderer.clippingPlanes = [plane];
    renderer.setRenderTarget(rt);
    renderer.clear();
    renderer.render(scene, virt);
    renderer.setRenderTarget(prevT);
    renderer.clippingPlanes = prevClip;
    mesh.visible = true;
  }

  // setReflect(false) is the low-cost form (item 4): tint and ripples, no mirror pass
  return { mesh, renderReflection, setReflect(on) { mat.uniforms.reflStrength.value = on ? preset.reflection : 0; mat.uniforms.lowCost.value = on ? 0 : 1; }, setTime(t) { mat.uniforms.time.value = t; }, resize(w, h) { viewSize = [w, h]; rt.setSize(...mirrorSize(w, h)); },
    // The panel moved a value: every value of the water preset and of the light it reads is a uniform, so set them again instead of making
    // the water anew. False when the change is one of structure (deep tint switched on or off): then the water has to be made again.
    update(p, l) {
      if ((p.deepStrength > 0) !== deep) return false;
      const u = mat.uniforms;
      u.tint.value.copy(lin(p.tint));
      u.bodyLight.value.set(...lin(l.skyHorizon).lerp(lin(l.skyTop), p.skyMix).toArray().map((c) => c * 0.5 * l.skyStrength + l.ambientFloor));
      u.sunCol.value.copy(lin(l.sunColor)).multiplyScalar(l.sunStrength);
      u.rStyle.value = { noise: 0, waves: 1, mixed: 2, warped: 3, 'warped-low': 4 }[p.rippleStyle] ?? 0;
      u.absorb.value = p.absorption; u.tintWeight.value = p.tintWeight; u.haze.value = p.haze; u.ambientTint.value = p.ambientTint; u.f0.value = p.f0;
      if (u.lowCost.value === 0) u.reflStrength.value = p.reflection;
      u.rScale.value = p.rippleScale; u.rSpeed.value = p.rippleSpeed; u.rAmp.value = p.rippleAmp;
      u.rAngle.value = ((p.rippleAngle ?? 0) * Math.PI) / 180; u.rStretch.value = p.rippleStretch ?? 1; u.reflBlur.value = p.reflectionBlur ?? 0;
      u.distort.value = p.distort; u.distortFalloff.value = p.distortFalloff ?? 0; u.glint.value = p.glint; u.glintSize.value = p.glintSize;
      if (u.sunScatter) { u.sunScatter.value = p.sunScatter ?? 0; u.floorPathCap.value = p.floorPathCap ?? 16; }
      if (deep) { u.deepTint.value.copy(lin(p.deepTint)); u.deepStrength.value = p.deepStrength; u.deepDepth.value = p.deepDepth; }
      rt.setSize(...mirrorSize(...viewSize)); // reflectionScale; the same size costs nothing
      return true;
    }, dispose() { rt.dispose(); wetTex.dispose(); mat.dispose(); geo.dispose(); } };
}
