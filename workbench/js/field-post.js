// What failing eyes do to the finished picture: the edges close in, it swims, doubles, greys and grains.
//
//   const post = new Post(renderer);   // once
//   post.render(scene, camera, view, seconds);   // instead of renderer.render(scene, camera)
//
// view: vignette, blur, double, grain, warp, drain, as Dread.apply() writes them. The scene is drawn to the screen exactly
// as always and the picture then copied and drawn over: the colours and the smoothing are the same with and without,
// so nothing jumps when the first effect comes in. With all of them 0 there is only the plain draw: no copy, no cost.
import * as THREE from 'three';

const VERTEX = 'void main() { gl_Position = vec4(position.xy, 0.0, 1.0); }';
const FRAGMENT = `
  uniform sampler2D picture;
  uniform vec2 size;
  uniform float time, vignette, blur, doubled, grain, warp, drain;
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  void main() {
    vec2 uv = gl_FragCoord.xy / size;
    float edge = length(uv - 0.5) * 1.414;   // 0 in the middle, 1 in the corners
    uv += warp * 0.008 * vec2(sin(uv.y * 9.0 + time * 0.7), cos(uv.x * 7.0 + time * 0.55)) * (0.3 + edge);
    vec3 c = texture2D(picture, uv).rgb;
    if (blur > 0.0) {
      // (in pixels of a picture 720 high; the middle stays the clearest, so the way can still be read)
      vec2 r = blur * (1.2 + 5.0 * edge * edge) * (size.y / 720.0) / size;
      vec3 sum = c;
      for (int i = 0; i < 8; i++) { float a = float(i) * 2.399963; sum += texture2D(picture, uv + vec2(cos(a), sin(a)) * r * sqrt((float(i) + 0.5) / 8.0)).rgb; }
      c = sum / 9.0;
    }
    if (doubled > 0.0) c = mix(c, texture2D(picture, uv + vec2(0.016 + 0.004 * sin(time * 0.9), 0.003) * (0.4 + doubled)).rgb, doubled * 0.7);
    c = mix(c, vec3(dot(c, vec3(0.3, 0.55, 0.15))), drain);
    c *= 1.0 - vignette * smoothstep(0.3, 1.0, edge);
    if (grain > 0.0) c += (hash(gl_FragCoord.xy + 61.0 * floor(time * 24.0)) - 0.5) * grain * 0.09;
    gl_FragColor = vec4(c, 1.0);
  }`;

export class Post {
  constructor(renderer) {
    this.renderer = renderer;
    this.calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.size = new THREE.Vector2();
    this.picture = null;
    this.material = new THREE.ShaderMaterial({
      vertexShader: VERTEX, fragmentShader: FRAGMENT, depthTest: false, depthWrite: false,
      uniforms: Object.fromEntries(['picture', 'size', 'time', 'vignette', 'blur', 'doubled', 'grain', 'warp', 'drain'].map((n) => [n, { value: n === 'size' ? this.size : 0 }])),
    });
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this.material);
    this.quad.frustumCulled = false;
    this.camera = new THREE.Camera();
  }

  render(scene, camera, view, time) {
    const { renderer, calm } = this, u = this.material.uniforms;
    renderer.render(scene, camera);
    u.vignette.value = view.vignette ?? 0;
    u.blur.value = view.blur ?? 0;
    u.doubled.value = calm ? 0 : view.double ?? 0;
    u.grain.value = calm ? 0 : view.grain ?? 0;
    u.warp.value = calm ? 0 : view.warp ?? 0;
    u.drain.value = view.drain ?? 0;
    if (!['vignette', 'blur', 'doubled', 'grain', 'warp', 'drain'].some((n) => u[n].value > 0.001)) return;
    // the window or the pixel ratio may have changed: the copy is as large as what is on the screen
    renderer.getDrawingBufferSize(this.size);
    if (!this.picture || this.picture.image.width !== this.size.x || this.picture.image.height !== this.size.y) {
      this.picture?.dispose();
      this.picture = new THREE.FramebufferTexture(this.size.x, this.size.y);
      this.picture.minFilter = this.picture.magFilter = THREE.LinearFilter;
      u.picture.value = this.picture;
    }
    renderer.copyFramebufferToTexture(this.picture);
    u.time.value = calm ? 0 : time;
    const clear = renderer.autoClear;
    renderer.autoClear = false;
    renderer.render(this.quad, this.camera);
    renderer.autoClear = clear;
  }

  dispose() { this.picture?.dispose(); this.material.dispose(); this.quad.geometry.dispose(); }
}
