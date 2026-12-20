// Item 26: room-distance fog, applied after the existing tone mapping and output colour conversion.
// Pure: no THREE, DOM or I/O, so room.js and feel-check.mjs can import it.

const KEYS = new Set(['color', 'near', 'far', 'strength', 'mode']);
const finite = (v) => typeof v === 'number' && Number.isFinite(v);

export function parseFog(value) {
  const fail = (message) => { throw new Error(message); };
  if (!value || typeof value !== 'object' || Array.isArray(value)) fail('key "fog" must be an object');
  for (const key of Object.keys(value)) if (!KEYS.has(key)) fail(`key "fog": unknown field "${key}"`);
  for (const key of ['color', 'near', 'far', 'strength']) if (!Object.hasOwn(value, key)) fail(`key "fog": missing necessary field "${key}"`);
  const { color, near, far, strength, mode = 'radial' } = value;
  if (!Array.isArray(color) || color.length !== 3 || !color.every((v) => finite(v) && v >= 0 && v <= 1)) fail('key "fog.color" must be a list of 3 finite sRGB numbers from 0 to 1');
  if (!finite(near) || near < 0) fail('key "fog.near" must be a finite number >= 0 m');
  if (!finite(far) || far > 500) fail('key "fog.far" must be a finite number <= 500 m');
  if (!(far - near >= 0.001 - 1e-9)) fail('keys "fog.near" and "fog.far": far must be at least 0.001 m above near');
  if (!finite(strength) || strength < 0 || strength > 1) fail('key "fog.strength" must be a finite number from 0 to 1');
  if (mode !== 'radial' && mode !== 'depth') fail('key "fog.mode" must be "radial" or "depth"');
  return { color: [...color], near, far, strength, mode };
}

// null means the material must keep its original shader. darkenOnly (not a room-file field): the fog may
// only take light away, so a grey fog never makes a dark place glow at a distance.
export function createRoomFog(config) {
  if (config === null || config.strength === 0) return null;
  return {
    mode: config.mode,
    darkenOnly: Boolean(config.darkenOnly),
    uniforms: {
      uRoomFogColor: { value: [...config.color] },
      uRoomFogNear: { value: config.near },
      uRoomFogFar: { value: config.far },
      uRoomFogStrength: { value: config.strength },
    },
  };
}

function insertAfter(source, anchor, code) {
  const i = source.indexOf(anchor);
  if (i < 0 || source.indexOf(anchor, i + anchor.length) >= 0) throw new Error(`room fog: expected exactly one shader anchor "${anchor}"`);
  const end = i + anchor.length;
  return source.slice(0, end) + '\n' + code + '\n' + source.slice(end);
}

// Depth is interpolated signed (a triangle may cross the camera plane) and clamped per fragment.
// `shader` exposes vertexShader, fragmentShader and uniforms (onBeforeCompile's object, or a ShaderMaterial).
export function applyRoomFog(shader, fog, vertexAnchor, viewExpression) {
  if (fog === null) return;
  const radial = fog.mode === 'radial';
  const varying = radial ? 'varying vec3 vRoomFogView;' : 'varying float vRoomFogDepth;';
  const vertexAssign = radial ? `vRoomFogView = ${viewExpression};` : `vRoomFogDepth = -(${viewExpression}).z;`;
  const distance = radial ? 'length(vRoomFogView)' : 'max(vRoomFogDepth, 0.0)';
  const fragmentDecl = `\n${varying}\nuniform vec3 uRoomFogColor;\nuniform float uRoomFogNear;\nuniform float uRoomFogFar;\nuniform float uRoomFogStrength;\n`;
  const fogged = 'mix(gl_FragColor.rgb, uRoomFogColor * gl_FragColor.a, roomFogAmount)';
  const result = fog.darkenOnly ? `min(gl_FragColor.rgb, ${fogged})` : fogged;
  const fragmentApply = `\nif (uRoomFogStrength > 0.0) {\n  float roomFogDistance = ${distance};\n  float roomFogAmount = uRoomFogStrength * clamp((roomFogDistance - uRoomFogNear) / (uRoomFogFar - uRoomFogNear), 0.0, 1.0);\n  gl_FragColor.rgb = ${result};\n}\n`;
  // both anchors are checked before the shader is touched
  const vertexShader = varying + '\n' + insertAfter(shader.vertexShader, vertexAnchor, vertexAssign);
  const fragmentShader = fragmentDecl + '\n' + insertAfter(shader.fragmentShader, '#include <colorspace_fragment>', fragmentApply);
  shader.vertexShader = vertexShader;
  shader.fragmentShader = fragmentShader;
  Object.assign(shader.uniforms, fog.uniforms);
}

// The reflection target keeps the unfogged radiance; the final water surface applies the fog once.
export function withoutRoomFog(fog, render) {
  if (fog === null) return render();
  const uniform = fog.uniforms.uRoomFogStrength, previous = uniform.value;
  uniform.value = 0;
  try { return render(); } finally { uniform.value = previous; }
}
