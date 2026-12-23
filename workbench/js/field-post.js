// What is done to the finished picture: the lens it is seen through (field-lens.js: bent, soft and coloured towards the edges,
// bright things spilling over), and what failing eyes do (the edges close in, it swims, doubles, greys and grains).
//
//   const post = new Post(renderer);   // once
//   post.render(scene, camera, view, seconds);   // instead of renderer.render(scene, camera)
//
// view: bend, soft, fringe, bloom, wet, rush, night, swim as Lens.apply() writes them, and
// vignette, blur, double, grain, warp, drain, as Dread.apply() writes them. The scene is drawn to the screen exactly
// as always and the picture then copied and drawn over: the colours and the smoothing are the same with and without,
// so nothing jumps when the first effect comes in. With all of them 0 there is only the plain draw: no copy, no cost.
import * as THREE from 'three';

const LENS = ['bend', 'soft', 'fringe', 'bloom', 'wet', 'rush', 'night', 'swim', 'close'], EFFECTS = ['vignette', 'blur', 'doubled', 'grain', 'warp', 'drain', ...LENS];
const VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAGMENT = `
  uniform sampler2D picture;
  uniform vec2 size;
  uniform float time, vignette, blur, doubled, grain, warp, drain, bend, soft, fringe, bloom, wet, rush, night, swim, close;
  uniform sampler2D glow;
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
    uv += (warp + swim * edge) * 0.008 * vec2(sin(uv.y * 9.0 + time * 0.7), cos(uv.x * 7.0 + time * 0.55)) * (0.3 + edge);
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
      vec3 spill = textureLod(glow, uv, 0.7).rgb * 0.3 + textureLod(glow, uv, 2.3).rgb * 0.5 + textureLod(glow, uv, 3.6).rgb * 0.7 + textureLod(glow, uv, 4.8).rgb * 0.8;
      c = 1.0 - (1.0 - c) * exp(-spill * bloom);
    }
    if (blur > 0.0) {
      // (in pixels of a picture 720 high; the middle stays the clearest, so the way can still be read)
      vec2 r = blur * (1.2 + 5.0 * edge * edge) * (size.y / 720.0) / size;
      vec3 sum = c;
      for (int i = 0; i < 8; i++) { float a = float(i) * 2.399963; sum += texture2D(picture, uv + vec2(cos(a), sin(a)) * r * sqrt((float(i) + 0.5) / 8.0)).rgb; }
      c = sum / 9.0;
    }
    if (doubled > 0.0) c = mix(c, texture2D(picture, uv + vec2(0.016 + 0.004 * sin(time * 0.9), 0.003) * (0.4 + doubled)).rgb, doubled * 0.7);
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), drain);
    c *= 1.0 - min(0.95, vignette + close * 0.55) * smoothstep(0.3, 1.0, edge);
    float grit = grain + night * 0.5;
    if (grit > 0.0) c += (hash(gl_FragCoord.xy + 61.0 * floor(time * 24.0)) - 0.5) * grit * 0.09;
    gl_FragColor = vec4(c, 1.0);
  }`;

// only what shines: lamps, windows and what mirrors them
const BRIGHT = `
  uniform sampler2D picture;
  uniform vec2 size;
  void main() { vec3 c = textureLod(picture, gl_FragCoord.xy / size, 1.6).rgb; gl_FragColor = vec4(c * smoothstep(0.84, 0.97, min(c.r, c.g)), 1.0); }`;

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
    this.bright = new THREE.ShaderMaterial({ vertexShader: VERTEX, fragmentShader: BRIGHT, depthTest: false, depthWrite: false, uniforms: { picture: { value: null }, size: { value: new THREE.Vector2() } } });
    this.glow = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.material.uniforms.glow = { value: this.glow.texture };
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
    if (u.soft.value > 0 || u.bloom.value > 0) {
      const gl = renderer.getContext();
      renderer.state.bindTexture(gl.TEXTURE_2D, renderer.properties.get(this.picture).__webglTexture);
      gl.generateMipmap(gl.TEXTURE_2D);
      renderer.state.unbindTexture();
    }
    u.time.value = calm ? 0 : time;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    if (u.bloom.value > 0) {
      const w = Math.max(4, this.size.x >> 2), h = Math.max(4, this.size.y >> 2);
      this.glow.setSize(w, h);
      this.bright.uniforms.picture.value = this.picture; this.bright.uniforms.size.value.set(w, h);
      this.quad.material = this.bright;
      renderer.setRenderTarget(this.glow); renderer.render(this.quad, this.camera); renderer.setRenderTarget(null);
      this.quad.material = this.material;
    }
    renderer.render(this.quad, this.camera);
    renderer.autoClear = clear;
  }

  dispose() { this.picture?.dispose(); this.glow.dispose(); this.bright.dispose(); this.material.dispose(); this.quad.geometry.dispose(); }
}
