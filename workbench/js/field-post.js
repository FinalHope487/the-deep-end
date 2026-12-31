// STAGE 4, showing
// What is done to the finished picture: the lens it is seen through (field-lens.js: bent, soft and coloured towards the edges,
// bright things spilling over), and what failing eyes do (the edges close in, it swims, doubles, greys and grains).
//
//   const post = new Post(renderer);   // once
//   post.render(scene, camera, view, seconds);   // instead of renderer.render(scene, camera)
//
// view: bend, soft, fringe, bloom, wet, rush, night, swim as Lens.apply() writes them, and
// vignette, blur, double, grain, warp, drain, as Dread.apply() writes them, and signs [{ x, y, w, h, k }]: the plates the eye holds on to,
// middle and half size in shares of the picture, k 0..1; there it stays sharp, single and lit. The scene is drawn to the screen exactly
// as always and the picture then copied and drawn over: the colours and the smoothing are the same with and without,
// so nothing jumps when the first effect comes in. With all of them 0 there is only the plain draw: no copy, no cost.
import * as THREE from 'three';

const LENS = ['bend', 'soft', 'fringe', 'bloom', 'wet', 'rush', 'night', 'swim', 'close'], EFFECTS = ['vignette', 'blur', 'doubled', 'grain', 'warp', 'drain', 'cold', ...LENS];
const VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
export const HELD = 4;   // signs at once
const MIDDLE = '6.5', RIM = '6.5';   // how far out of focus at blur 1, in the middle and what the corners have besides
const FRAGMENT = `
  uniform sampler2D picture;
  uniform vec2 size;
  uniform float time, vignette, blur, doubled, grain, warp, drain, cold, bend, soft, fringe, bloom, wet, rush, night, swim, close;
  uniform sampler2D glow;
  uniform vec4 plate[${HELD}];
  uniform float held[${HELD}];
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void main() {
    vec2 uv = gl_FragCoord.xy / size;
    float edge = length(uv - 0.5) * 1.414;   // 0 in the middle, 1 in the corners
    // the lens: straight lines bow outwards. (The camera sees that much more, so the middle keeps its size)
    vec2 wide = vec2(size.x / size.y, 1.0), out_ = (uv - 0.5) * wide / (0.5 * length(wide));
    float far = dot(out_, out_), k = (1.0 + bend * far) / (1.0 + bend);
    uv = 0.5 + (uv - 0.5) * k;
    if (wet > 0.0) {
      // drops running down the glass
      vec2 g = out_ * vec2(5.0, 3.2) + vec2(0.0, time * 0.22), id = floor(g), f = fract(g) - 0.5;
      float h = hash(id), r = 0.16 + 0.2 * hash(id + 7.0);
      vec2 o = f - (vec2(hash(id + 3.0), hash(id + 5.0)) - 0.5) * 0.5;
      float in_ = smoothstep(r, r * 0.3, length(o * vec2(1.0, 0.72))) * smoothstep(0.0, 0.15, wet * 0.6 - h);
      uv -= o * in_ * 0.16;
    }
    uv += (warp * 0.012 + swim * edge * 0.008) * vec2(sin(uv.y * 9.0 + time * 0.7), cos(uv.x * 7.0 + time * 0.55)) * (0.3 + edge);
    // towards the edges red and blue part a little, and it is out of focus; on a slide it is drawn outwards
    vec2 from = uv - 0.5;
    float rim = smoothstep(0.25, 1.05, sqrt(far)), lod = soft * rim * rim * 3.2 * size.y / 720.0;
    vec2 part = from * fringe * 0.009 * rim;
    vec3 c;
    if (rush > 0.01) {
      c = vec3(0.0);
      for (int i = 0; i < 7; i++) { vec2 p = uv - from * rush * rim * 0.16 * (float(i) + hash(gl_FragCoord.xy)) / 7.0; c += vec3(textureLod(picture, p - part, lod).r, textureLod(picture, p, lod).g, textureLod(picture, p + part, lod).b); }
      c /= 7.0;
    } else if (lod > 0.05) {
      // (four looks, a little apart: a single one from the smaller pictures shows their squares)
      c = vec3(0.0);
      vec2 e = (exp2(lod) - 1.0) * 0.6 / size;
      for (int i = 0; i < 4; i++) { vec2 p = uv + e * vec2(i < 2 ? 1.0 : -1.0, i == 0 || i == 3 ? 0.6 : -0.6); c += vec3(textureLod(picture, p - part, lod).r, textureLod(picture, p, lod).g, textureLod(picture, p + part, lod).b); }
      c *= 0.25;
    } else c = vec3(texture2D(picture, uv - part).r, texture2D(picture, uv).g, texture2D(picture, uv + part).b);
    if (bloom > 0.0) {
      // what is bright spills over: near it strongly, and faintly as far as a twelfth of the picture
      c = 1.0 - (1.0 - c) * exp(-texture2D(glow, uv).rgb * bloom);
    }
    // the eye holds on to a sign: how much of what fails it is kept from this place, and whether it is the plate itself
    float keep = 0.0, on = 0.0;
    for (int i = 0; i < ${HELD}; i++) if (held[i] > 0.0) {
      float off = length(max(abs(uv - plate[i].xy) - plate[i].zw, 0.0) * size) * 720.0 / size.y;
      keep = max(keep, held[i] * (1.0 - smoothstep(3.0, 26.0, off))); on = max(on, held[i] * (1.0 - smoothstep(0.0, 4.0, off)));
    }
    float lost = blur * (1.0 - 0.95 * keep), twice = doubled * (1.0 - keep);
    if (lost > 0.0) {
      // (in pixels of a picture 720 high; all of it is out of focus, the middle a little less, so that a sign can still be read. Looks
      // so far apart are taken from the smaller pictures, or each would be seen by itself)
      float wide_ = lost * (${MIDDLE} + ${RIM} * edge * edge) * size.y / 720.0, small = max(0.0, log2(wide_ * 0.5));
      vec2 r = wide_ / size;
      vec3 sum = textureLod(picture, uv, small).rgb;
      for (int i = 0; i < 8; i++) { float a = float(i) * 2.399963; sum += textureLod(picture, uv + vec2(cos(a), sin(a)) * r * sqrt((float(i) + 0.5) / 8.0), small).rgb; }
      // (what shines goes on spilling over)
      c = sum / 9.0;
      if (bloom > 0.0) c = 1.0 - (1.0 - c) * exp(-texture2D(glow, uv).rgb * bloom);
    }
    if (twice > 0.0) c = mix(c, texture2D(picture, uv + vec2(0.016 + 0.004 * sin(time * 0.9), 0.003) * (0.4 + doubled)).rgb, twice * 0.7);
    c = mix(c, 1.0 - exp(-c * 2.2), on * min(1.0, blur * 1.5));
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), drain);
    if (cold > 0.0) c = mix(c, c * vec3(0.82, 0.94, 1.09) + vec3(0.0, 0.008, 0.022) * (1.0 - c), cold);
    c *= 1.0 - min(0.72, vignette + close * 0.45) * smoothstep(0.3, 1.0, edge);
    float grit = (grain + night * 0.5) * (1.0 - 0.8 * keep);
    if (grit > 0.0) c += (hash(gl_FragCoord.xy + 61.0 * floor(time * 24.0)) - 0.5) * grit * 0.13;
    gl_FragColor = vec4(c, 1.0);
  }`;

// The spill is made small: what shines is taken at a quarter of the size, halved again and again, and put together into one
// smooth picture, which is all the full-size pass reads. Each step looks at more than it hands on (and overlaps its neighbour),
// so a lamp that slides by hands its light over gradually; whole squares averaged would jump from one to the next
// (how much of each size: from a quarter of the picture down to a sixty-fourth. The nearer, the tighter)
const SPILL = [0.27, 0.18, 0.35, 0.7, 0.8];
// only what shines: lamps, windows and what mirrors them (four looks which together cover all the sixteen pixels)
const BRIGHT = `
  uniform sampler2D picture;
  uniform vec2 size;
  vec3 shines(vec2 p) { vec3 c = textureLod(picture, p, 1.0).rgb; return c * smoothstep(0.84, 0.97, min(c.r, c.g)); }
  void main() {
    vec2 uv = gl_FragCoord.xy / size, e = 1.0 / vec2(textureSize(picture, 0));
    gl_FragColor = vec4(0.25 * (shines(uv + e * vec2(-1.0, -1.0)) + shines(uv + e * vec2(1.0, -1.0)) + shines(uv + e * vec2(-1.0, 1.0)) + shines(uv + e)), 1.0);
  }`;

// half the size: four looks between the texels, which weigh the four in a row as 1 3 3 1
const HALF = `
  uniform sampler2D picture;
  uniform vec2 size;
  void main() {
    vec2 uv = gl_FragCoord.xy / size, e = 0.75 / vec2(textureSize(picture, 0));
    gl_FragColor = 0.25 * (texture2D(picture, uv - e) + texture2D(picture, uv + e) + texture2D(picture, uv + vec2(e.x, -e.y)) + texture2D(picture, uv + vec2(-e.x, e.y)));
  }`;

// all the sizes into one, each drawn large again along a smooth curve (a cubic B-spline, in four looks)
const TOGETHER = `
  uniform sampler2D level0, level1, level2, level3, level4;
  uniform vec2 size;
  vec3 smoothly(sampler2D t, vec2 uv) {
    vec2 n = vec2(textureSize(t, 0)), p = uv * n - 0.5, i = floor(p), f = p - i, f2 = f * f, f3 = f2 * f;
    vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (3.0 * f3 - 6.0 * f2 + 4.0) / 6.0, w3 = f3 / 6.0, g0 = w0 + w1, g1 = 1.0 - g0;
    vec2 a = (i - 0.5 + w1 / g0) / n, b = (i + 1.5 + w3 / g1) / n;
    return g0.y * (g0.x * texture2D(t, a).rgb + g1.x * texture2D(t, vec2(b.x, a.y)).rgb) + g1.y * (g0.x * texture2D(t, vec2(a.x, b.y)).rgb + g1.x * texture2D(t, b).rgb);
  }
  void main() {
    vec2 uv = gl_FragCoord.xy / size;
    gl_FragColor = vec4(smoothly(level0, uv) * ${SPILL[0].toFixed(2)} + smoothly(level1, uv) * ${SPILL[1].toFixed(2)} + smoothly(level2, uv) * ${SPILL[2].toFixed(2)} + smoothly(level3, uv) * ${SPILL[3].toFixed(2)} + smoothly(level4, uv) * ${SPILL[4].toFixed(2)}, 1.0);
  }`;

const pass = (fragmentShader, textures) => new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader, depthTest: false, depthWrite: false, uniforms: Object.fromEntries([...textures.map((n) => [n, { value: null }]), ['size', { value: new THREE.Vector2() }]]) });
// (half floats: the faint far spill would step visibly in bytes)
const small = () => new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, type: THREE.HalfFloatType });

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.size = new THREE.Vector2();
    this.picture = null;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(['picture', 'size', 'time', ...EFFECTS].map((n) => [n, { value: n === 'size' ? this.size : 0 }])),
    });
    this.bright = pass(BRIGHT, ['picture']);
    this.half = pass(HALF, ['picture']);
    this.together = pass(TOGETHER, SPILL.map((_, i) => `level${i}`));
    this.levels = SPILL.map(small);
    this.glow = small();
    this.levels.forEach((l, i) => { this.together.uniforms[`level${i}`].value = l.texture; });
    this.material.uniforms.glow = { value: this.glow.texture };
    this.material.uniforms.plate = { value: Array.from({ length: HELD }, () => new THREE.Vector4()) };
    this.material.uniforms.held = { value: new Array(HELD).fill(0) };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.camera = new THREE.Camera();
  }

  render(scene, camera, view, time) {
    const { renderer, calm } = this, u = this.material.uniforms;
    // as much more is seen as the lens then bends away
    const bend = view.bend ?? 0, fov = this.fov ??= camera.fov, seen = (Math.atan(Math.tan((fov * Math.PI) / 360) * (1 + bend)) * 360) / Math.PI;
    if (Math.abs(camera.fov - seen) > 0.005) { camera.fov = seen; camera.updateProjectionMatrix(); }
    renderer.render(scene, camera);
    for (const n of LENS) u[n].value = view[n] ?? 0;
    if (calm) u.night.value = 0;
    u.vignette.value = view.vignette ?? 0;
    u.blur.value = view.blur ?? 0;
    u.doubled.value = calm ? 0 : view.double ?? 0;
    u.grain.value = calm ? 0 : view.grain ?? 0;
    u.warp.value = calm ? 0 : view.warp ?? 0;
    u.drain.value = view.drain ?? 0;
    u.cold.value = view.cold ?? 0;
    for (let i = 0; i < HELD; i++) { const s = view.signs?.[i]; u.held.value[i] = s?.k ?? 0; if (s) u.plate.value[i].set(s.x, s.y, s.w, s.h); }
    if (!EFFECTS.some((n) => u[n].value > 0.001)) return;
    // the window or the pixel ratio may have changed: the copy is as large as what is on the screen
    renderer.getDrawingBufferSize(this.size);
    if (!this.picture || this.picture.image.width !== this.size.x || this.picture.image.height !== this.size.y) {
      this.picture?.dispose();
      this.picture = new THREE.FramebufferTexture(this.size.x, this.size.y);
      this.picture.minFilter = THREE.LinearMipmapLinearFilter; this.picture.magFilter = THREE.LinearFilter; this.picture.generateMipmaps = true;   // (the smaller ones are the blurred ones)
      u.picture.value = this.picture;
    }
    renderer.copyFramebufferToTexture(this.picture);
    // (three.js copies the picture only: the smaller ones have to be asked for)
    if (u.soft.value > 0 || u.bloom.value > 0 || u.blur.value > 0) {
      const gl = renderer.getContext();
      renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(this.picture).__webglTexture);
      gl.generateMipmap(gl.TEXTURE_2D);
      renderer.state.unbindTexture();
    }
    u.time.value = calm ? 0 : time;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    if (u.bloom.value > 0) this.spill();
    renderer.render(this.quad, this.camera);
    renderer.autoClear = clear;
  }

  // the glow from the picture just copied
  spill() {
    const { renderer, levels } = this;
    const into = (target, material) => {
      material.uniforms.size.value.set(target.width, target.height);
      this.quad.material = material;
      renderer.setRenderTarget(target); renderer.render(this.quad, this.camera);
    };
    levels.forEach((l, i) => l.setSize(Math.max(1, this.size.x >> (i + 2)), Math.max(1, this.size.y >> (i + 2))));
    this.glow.setSize(levels[0].width, levels[0].height);
    this.bright.uniforms.picture.value = this.picture;
    into(levels[0], this.bright);
    for (let i = 1; i < levels.length; i++) { this.half.uniforms.picture.value = levels[i - 1].texture; into(levels[i], this.half); }
    into(this.glow, this.together);
    renderer.setRenderTarget(null);
    this.quad.material = this.material;
  }

  dispose() {
    this.picture?.dispose(); this.glow.dispose(); for (const l of this.levels) l.dispose();
    for (const m of [this.bright, this.half, this.together, this.material]) m.dispose();
    this.quad.geometry.dispose();
  }
}
