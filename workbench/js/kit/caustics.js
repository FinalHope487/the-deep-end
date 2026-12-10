// Item 23: caustics. Where the sun reaches a surface under the water, its direct light becomes a moving net of bright lines
// (docs/handoff/item-23-caustics-2026-12-10.md). Only the sun's direct term of the tile material changes, and its mean stays 1:
// k = mix(1, c / mean(c), a) with a in 0..1. With `caustics` 0 the tile shader gets no code from here (patch is not called).
// Water preset keys: caustics (0..1), causticScale (m), causticSpeed, causticFade (m).

const GLSL_PATTERN = /* glsl */ `
uniform float uCaustics, uCausticScale, uCausticSpeed, uCausticFade, uCausticLevel, uCausticMean, uCausticTime;
uniform vec3 uCausticSun;
varying vec3 vCWorld;
vec2 cHash2(vec2 p) { p = vec2(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3))); return fract(sin(p) * 43758.5453); }
float cLayer(vec2 x, float ph) {
  vec2 n = floor(x), f = fract(x); float d1 = 8.0, d2 = 8.0;
  for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) {
    vec2 g = vec2(float(i), float(j)); vec2 o = 0.5 + 0.35 * sin(ph + 6.2831853 * cHash2(n + g)); vec2 r = g + o - f; float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  float v = 1.0 - smoothstep(0.0, 0.18, sqrt(d2) - sqrt(d1)); return v * v * v;
}
float causticK(vec3 p) {
  float depth = uCausticLevel - p.y;
  if (depth <= 0.0) return 1.0;
  vec3 r = refract(uCausticSun, vec3(0.0, 1.0, 0.0), 1.0 / 1.33);
  vec2 s = p.xz - r.xz * depth / max(-r.y, 1e-3); // where this light entered the water
  float tt = uCausticTime * uCausticSpeed;
  float c = 0.5 * (cLayer(s / uCausticScale + vec2(0.31, 0.17) * tt, tt * 1.7) + cLayer(s / (uCausticScale * 0.73) + vec2(-0.23, 0.29) * tt, tt * 1.3 + 2.0));
  float a = uCaustics * exp(-depth / uCausticFade) * smoothstep(0.0, 0.02, depth);
  return mix(1.0, c / uCausticMean, a);
}
`;

// JS copy of the pattern (float64), used once to find the mean the shader divides by, and by feel-check.
const fract = (x) => x - Math.floor(x);
const hash2 = (x, y) => [fract(Math.sin(x * 127.1 + y * 311.7) * 43758.5453), fract(Math.sin(x * 269.5 + y * 183.3) * 43758.5453)];
const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function layer(x, y, ph) {
  const nx = Math.floor(x), ny = Math.floor(y), fx = x - nx, fy = y - ny; let d1 = 8, d2 = 8;
  for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
    const h = hash2(nx + i, ny + j), ox = 0.5 + 0.35 * Math.sin(ph + 6.2831853 * h[0]), oy = 0.5 + 0.35 * Math.sin(ph + 6.2831853 * h[1]);
    const rx = i + ox - fx, ry = j + oy - fy, d = rx * rx + ry * ry;
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  const v = 1 - smooth(0, 0.18, Math.sqrt(d2) - Math.sqrt(d1)); return v * v * v;
}
export function causticPattern(sx, sz, tt) { return 0.5 * (layer(sx + 0.31 * tt, sz + 0.17 * tt, tt * 1.7) + layer(sx / 0.73 - 0.23 * tt, sz / 0.73 + 0.29 * tt, tt * 1.3 + 2)); }
// Mean of the pattern: 2,000,000 samples of causticPattern over x, z in 0..2000 and tt in 0..500 (seed 20261210, Park-Miller 48271).
// A constant, so turning caustics on costs nothing at load; feel-check compares it with an independent sample.
export const CAUSTIC_MEAN = 0.12692;
export const causticMean = () => CAUSTIC_MEAN;

export function createCaustics(room) {
  const sun = room.sources.find((s) => s.type === 'sun');
  const d = sun ? sun.dir : [0, -1, 0], len = Math.hypot(...d);
  const uniforms = {
    uCaustics: { value: 0 }, uCausticScale: { value: 0.9 }, uCausticSpeed: { value: 0.35 }, uCausticFade: { value: 2.5 },
    uCausticLevel: { value: room.waterLevel }, uCausticMean: { value: 1 }, uCausticTime: { value: 0 },
    uCausticSun: { value: { x: d[0] / len, y: d[1] / len, z: d[2] / len } },
  };
  const state = {
    uniforms, on: false,
    // copies the water preset into the uniforms; returns true when the shader must be rebuilt (caustics turned on or off)
    set(waterP) {
      const was = state.on;
      state.on = waterP.caustics > 0;
      uniforms.uCaustics.value = waterP.caustics; uniforms.uCausticScale.value = waterP.causticScale;
      uniforms.uCausticSpeed.value = waterP.causticSpeed; uniforms.uCausticFade.value = waterP.causticFade;
      if (state.on) uniforms.uCausticMean.value = causticMean();
      return was !== state.on;
    },
    // adds the pattern to a MeshStandardMaterial shader and scales the directional (sun) light by it. `lightsChunk` is
    // THREE.ShaderChunk.lights_fragment_begin; the scale goes in front of the first RE_Direct after the directional-light #if.
    patch(sh, lightsChunk, perVertex = false) { // perVertex: the water level is the geometry attribute aWaterLevel (item 4)
      const at = lightsChunk.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), call = at < 0 ? -1 : lightsChunk.indexOf('RE_Direct( directLight', at);
      if (call < 0) throw new Error('caustics: the directional light loop of lights_fragment_begin was not found');
      const lights = `${lightsChunk.slice(0, call)}directLight.color *= cK;\n\t\t${lightsChunk.slice(call)}`;
      sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vCWorld;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;');
      let pattern = GLSL_PATTERN;
      if (perVertex) {
        sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nattribute float aWaterLevel; varying float vCLevel;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvCLevel = aWaterLevel;');
        pattern = `varying float vCLevel;\n${GLSL_PATTERN.replace('float depth = uCausticLevel - p.y;', 'float depth = vCLevel - p.y;')}`;
      }
      sh.fragmentShader = sh.fragmentShader.replace('#include <common>', `#include <common>\n${pattern}`).replace('#include <lights_fragment_begin>', `float cK = causticK(vCWorld);\n${lights}`);
    },
  };
  return state;
}
