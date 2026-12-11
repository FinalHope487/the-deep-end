// Item 27: finish the already-composited display image (after tone mapping, fog and water blending).
// No offscreen scene rendering, no extra tone mapping or colour-space conversion.
// Disabled means no extra pass and no allocation. Order: edge smoothing, then bloom (item 41), then grade, then shadow lift.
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
uniform sampler2D tB0, tB1, tB2;
uniform float uBloom, uRadius, uLift;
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
  if (uBloom > 0.0) {
    float r = uRadius;
    vec3 b = (texture2D(tB0, vUv).rgb + r * texture2D(tB1, vUv).rgb + r * r * texture2D(tB2, vUv).rgb) / (1.0 + r + r * r);
    c = 1.0 - (1.0 - c) * (1.0 - clamp(uBloom * b, 0.0, 1.0));
  }
  if (uGradeStrength > 0.0) {
    vec3 saturated = mix(vec3(luma(c)), c, uSaturation);
    vec3 graded = ((saturated - 0.5) * uContrast + 0.5) * uTint;
    c = clamp(mix(c, graded, uGradeStrength), 0.0, 1.0);
  }
  c = pow(c, vec3(1.0 / uLift));
  gl_FragColor = vec4(c, source.a);
}`;

// Item 41: bloom on the displayed picture. Bright parts into small targets, blurred, added back in the composite above.
const COPY_HEAD = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel;
uniform float uThreshold;
varying vec2 vUv;
vec3 bright(vec2 uv) {
  vec3 c = texture2D(tSrc, uv).rgb;
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  return c * clamp((l - uThreshold) / max(1.0 - uThreshold, 0.05), 0.0, 1.0);
}`;
// the threshold is applied to every sample before the average, so small bright marks survive
const boxShader = (n, take) => `${COPY_HEAD}
void main() {
  vec3 sum = vec3(0.0);
  for (int i = 0; i < ${n}; i++) for (int j = 0; j < ${n}; j++) sum += ${take}(vUv + (vec2(float(i), float(j)) - ${((n - 1) / 2).toFixed(1)}) * uTexel);
  gl_FragColor = vec4(sum / ${(n * n).toFixed(1)}, 1.0);
}`;
const plain = 'texture2D(tSrc, uv).rgb';
const DOWN = boxShader(2, 'plainAt').replace('void main', `vec3 plainAt(vec2 uv) { return ${plain}; }\nvoid main`);
const BLUR = /* glsl */`
uniform sampler2D tSrc;
uniform vec2 uTexel; // one source texel along the blur axis
varying vec2 vUv;
void main() {
  vec3 sum = texture2D(tSrc, vUv).rgb * 70.0;
  sum += (texture2D(tSrc, vUv - uTexel).rgb + texture2D(tSrc, vUv + uTexel).rgb) * 56.0;
  sum += (texture2D(tSrc, vUv - 2.0 * uTexel).rgb + texture2D(tSrc, vUv + 2.0 * uTexel).rgb) * 28.0;
  sum += (texture2D(tSrc, vUv - 3.0 * uTexel).rgb + texture2D(tSrc, vUv + 3.0 * uTexel).rgb) * 8.0;
  sum += texture2D(tSrc, vUv - 4.0 * uTexel).rgb + texture2D(tSrc, vUv + 4.0 * uTexel).rgb;
  gl_FragColor = vec4(sum / 256.0, 1.0);
}`;

export const bloomEnabled = (p) => p.bloomStrength > 0 && p.bloomThreshold < 1;
// level k of the picture: half, quarter, eighth
export const bloomSize = (w, h, k) => [Math.max(1, Math.floor(w / 2 ** k)), Math.max(1, Math.floor(h / 2 ** k))];

function createBloom(renderer, w, h, quality) {
  const low = quality === 'low', levels = low ? [2] : [1, 2, 3];
  const made = [];
  const keep = (x) => { made.push(x); return x; };
  const target = ([tw, th]) => keep(new THREE.WebGLRenderTarget(tw, th, { type: THREE.UnsignedByteType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, wrapS: THREE.ClampToEdgeWrapping, wrapT: THREE.ClampToEdgeWrapping, generateMipmaps: false, depthBuffer: false, stencilBuffer: false }));
  const material = (fragmentShader) => keep(new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader, toneMapped: false, depthTest: false, depthWrite: false, blending: THREE.NoBlending, uniforms: { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uThreshold: { value: 1 } } }));
  const geometry = keep(new THREE.PlaneGeometry(2, 2)), quad = new THREE.Mesh(geometry);
  quad.frustumCulled = false;
  const scene = new THREE.Scene(); scene.add(quad);
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const a = levels.map((k) => target(bloomSize(w, h, k))), scratch = levels.map((k) => target(bloomSize(w, h, k)));
  const bright = material(boxShader(low ? 4 : 2, 'bright')), down = low ? null : material(DOWN), blur = material(BLUR);
  function pass(mat, source, tx, ty, to) {
    quad.material = mat;
    mat.uniforms.tSrc.value = source; mat.uniforms.uTexel.value.set(tx, ty);
    renderer.setRenderTarget(to);
    renderer.render(scene, camera);
  }
  function run(frame, threshold) {
    try {
      bright.uniforms.uThreshold.value = threshold;
      pass(bright, frame, 1 / w, 1 / h, a[0]);
      for (let k = 1; k < a.length; k++) pass(down, a[k - 1].texture, 1 / a[k - 1].width, 1 / a[k - 1].height, a[k]);
      for (let k = 0; k < a.length; k++) {
        pass(blur, a[k].texture, 1 / a[k].width, 0, scratch[k]);
        pass(blur, scratch[k].texture, 0, 1 / a[k].height, a[k]);
      }
    } finally { renderer.setRenderTarget(null); }
  }
  return { run, textures: a.map((t) => t.texture), low, width: w, height: h, quality, dispose: () => made.forEach((x) => x.dispose()) };
}

export const liftEnabled = (p) => p.shadowLift > 1;

export function gradeEnabled(p) {
  return p.gradeStrength > 0 && (p.gradeContrast !== 1 || p.gradeSaturation !== 1 || p.gradeTint.some((v) => v !== 1));
}

export function createFinish(renderer) {
  const size = new THREE.Vector2();
  let pass = null, bloom = null;
  const dropBloom = () => { bloom?.dispose(); bloom = null; };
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
      uniforms: { tFrame: { value: texture }, uTexel: { value: new THREE.Vector2(1 / w, 1 / h) }, uEdgeAA: { value: 0 }, uGradeStrength: { value: 0 }, tB0: { value: null }, tB1: { value: null }, tB2: { value: null }, uBloom: { value: 0 }, uRadius: { value: 0 }, uLift: { value: 1 }, uContrast: { value: 1 }, uSaturation: { value: 1 }, uTint: { value: new THREE.Vector3(1, 1, 1) } },
    });
    const geometry = new THREE.PlaneGeometry(2, 2), quad = new THREE.Mesh(geometry, material);
    quad.frustumCulled = false;
    const scene = new THREE.Scene(); scene.add(quad);
    return { width: w, height: h, texture, material, geometry, scene, camera: new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1) };
  }
  function dispose() {
    dropBloom();
    if (!pass) return;
    pass.texture.dispose(); pass.material.dispose(); pass.geometry.dispose(); pass = null;
  }
  // p: a finish preset. Call after the main scene render, on the default framebuffer.
  function render(p, quality = 'full') {
    const grading = gradeEnabled(p), edge = p.postAA === 'edge', glow = bloomEnabled(p), lift = liftEnabled(p);
    if (!grading && !edge && !glow && !lift) { dispose(); return; } // the legacy framebuffer stays exactly as drawn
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
    u.uLift.value = lift ? p.shadowLift : 1;
    u.uGradeStrength.value = grading ? p.gradeStrength : 0;
    u.uContrast.value = p.gradeContrast; u.uSaturation.value = p.gradeSaturation; u.uTint.value.set(...p.gradeTint);
    // three switches the texture unit only when a binding changes; after the bloom passes another unit may be active, and the copy would go there
    renderer.state.activeTexture(renderer.getContext().TEXTURE0);
    renderer.copyFramebufferToTexture(pass.texture); // a separate texture: no feedback loop
    if (bloom && (!glow || bloom.width !== w || bloom.height !== h || bloom.quality !== quality)) dropBloom();
    u.uBloom.value = glow ? p.bloomStrength : 0;
    if (glow) {
      bloom ??= createBloom(renderer, w, h, quality);
      bloom.run(pass.texture, p.bloomThreshold);
      const [b0, b1 = b0, b2 = b0] = bloom.textures; // the low form has one level, and no radius
      u.tB0.value = b0; u.tB1.value = b1; u.tB2.value = b2; u.uRadius.value = bloom.low ? 0 : p.bloomRadius;
    } else u.tB0.value = u.tB1.value = u.tB2.value = null;
    renderer.render(pass.scene, pass.camera);
  }
  return { render, dispose, get active() { return pass !== null; }, get blooming() { return bloom !== null; } };
}
