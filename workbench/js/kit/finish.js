// Item 27: finish the already-composited display image (after tone mapping, fog and water blending).
// No offscreen scene rendering, no extra tone mapping or colour-space conversion.
// Disabled means no extra pass and no allocation. Order: edge smoothing, then grade.
import * as THREE from 'three';

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const FRAG = /* glsl */`
uniform sampler2D tFrame;
uniform vec2 uTexel;
uniform int uEdgeAA;
uniform float uGradeStrength, uContrast, uSaturation;
uniform vec3 uTint;
varying vec2 vUv;
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
// A contrast-gated, directional five-tap filter. It adds to native AA; it is not FXAA.
vec3 smoothEdge(vec3 c) {
  vec3 west = texture2D(tFrame, vUv - vec2(uTexel.x, 0.0)).rgb, east = texture2D(tFrame, vUv + vec2(uTexel.x, 0.0)).rgb;
  vec3 south = texture2D(tFrame, vUv - vec2(0.0, uTexel.y)).rgb, north = texture2D(tFrame, vUv + vec2(0.0, uTexel.y)).rgb;
  float lc = luma(c), lw = luma(west), le = luma(east), ls = luma(south), ln = luma(north);
  float low = min(lc, min(min(lw, le), min(ls, ln))), high = max(lc, max(max(lw, le), max(ls, ln)));
  float threshold = max(0.03125, high * 0.125);
  if (high - low < threshold) return c;
  float dx = abs(le - lw), dy = abs(ln - ls);
  vec3 adjacent = dx >= dy ? (west + east) * 0.5 : (south + north) * 0.5;
  return mix(c, adjacent, 0.5);
}
void main() {
  vec4 source = texture2D(tFrame, vUv);
  vec3 c = source.rgb;
  if (uEdgeAA == 1) c = smoothEdge(c);
  if (uGradeStrength > 0.0) {
    vec3 saturated = mix(vec3(luma(c)), c, uSaturation);
    vec3 graded = ((saturated - 0.5) * uContrast + 0.5) * uTint;
    c = clamp(mix(c, graded, uGradeStrength), 0.0, 1.0);
  }
  gl_FragColor = vec4(c, source.a);
}`;

export function gradeEnabled(p) {
  return p.gradeStrength > 0 && (p.gradeContrast !== 1 || p.gradeSaturation !== 1 || p.gradeTint.some((v) => v !== 1));
}

export function createFinish(renderer) {
  const size = new THREE.Vector2();
  let pass = null;
  const makeTexture = (w, h) => {
    const t = new THREE.FramebufferTexture(w, h);
    t.colorSpace = THREE.NoColorSpace; // the copy holds display values as they are
    t.minFilter = t.magFilter = THREE.NearestFilter;
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.generateMipmaps = false;
    return t;
  };
  function makePass(w, h) {
    const texture = makeTexture(w, h);
    const material = new THREE.ShaderMaterial({
      vertexShader: VERT, fragmentShader: FRAG, toneMapped: false, depthTest: false, depthWrite: false, transparent: false, blending: THREE.NoBlending,
      uniforms: { tFrame: { value: texture }, uTexel: { value: new THREE.Vector2(1 / w, 1 / h) }, uEdgeAA: { value: 0 }, uGradeStrength: { value: 0 }, uContrast: { value: 1 }, uSaturation: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
    });
    const geometry = new THREE.PlaneGeometry(2, 2), quad = new THREE.Mesh(geometry, material);
    quad.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(quad);
    return { width: w, height: h, texture, material, geometry, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }
  function dispose() {
    if (!pass) return;
    pass.texture.dispose(); pass.material.dispose(); pass.geometry.dispose(); pass = null;
  }
  // p: a finish preset. Call after the main scene render, on the default framebuffer.
  function render(p) {
    const grading = gradeEnabled(p), edge = p.postAA === 'edge';
    if (!grading && !edge) { dispose(); return; } // the legacy framebuffer stays exactly as drawn
    if (renderer.getRenderTarget() !== null) throw new Error('finish: expected the completed default framebuffer');
    renderer.getDrawingBufferSize(size);
    const w = size.x, h = size.y, max = renderer.capabilities.maxTextureSize;
    if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1 || w > max || h > max) throw new Error(`finish: invalid framebuffer size ${w}x${h} (maximum texture dimension ${max})`);
    if (!pass) pass = makePass(w, h);
    else if (pass.width !== w || pass.height !== h) {
      const next = makeTexture(w, h); pass.texture.dispose(); pass.texture = next; pass.width = w; pass.height = h;
      pass.material.uniforms.tFrame.value = next; pass.material.uniforms.uTexel.value.set(1 / w, 1 / h);
    }
    const u = pass.material.uniforms;
    u.uEdgeAA.value = edge ? 1 : 0;
    u.uGradeStrength.value = grading ? p.gradeStrength : 0;
    u.uContrast.value = p.gradeContrast; u.uSaturation.value = p.gradeSaturation; u.uTint.value.set(...p.gradeTint);
    renderer.copyFramebufferToTexture(pass.texture); // a separate texture: no feedback loop
    renderer.render(pass.scene, pass.camera);
  }
  return { render, dispose, get active() { return pass !== null; } };
}
