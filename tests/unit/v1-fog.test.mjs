import test from 'node:test';
import assert from 'node:assert/strict';
import { createRoomFog, applyRoomFog } from '../../workbench/js/kit/fog.js';

const compile = (extra) => {
  const shader = { vertexShader: '#include <project_vertex>', fragmentShader: '#include <colorspace_fragment>', uniforms: {} };
  applyRoomFog(shader, createRoomFog({ color: [0.4, 0.4, 0.4], near: 1, far: 2, strength: 1, mode: 'radial', ...extra }), '#include <project_vertex>', 'mvPosition.xyz');
  return shader.fragmentShader;
};

test('darkenOnly fog can only take light away; room fog is unchanged without it', () => {
  assert.match(compile({ darkenOnly: true }), /gl_FragColor\.rgb = min\(gl_FragColor\.rgb, mix\(gl_FragColor\.rgb, uRoomFogColor \* gl_FragColor\.a, roomFogAmount\)\);/);
  assert.match(compile({}), /gl_FragColor\.rgb = mix\(gl_FragColor\.rgb, uRoomFogColor \* gl_FragColor\.a, roomFogAmount\);/);
});
