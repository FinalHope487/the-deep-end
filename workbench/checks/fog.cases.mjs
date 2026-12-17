import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, buildWaterPlan } from '../js/geometry.js';
import { computeIndirect } from '../js/kit/indirect.js';
import { parseFog, createRoomFog, applyRoomFog, withoutRoomFog } from '../js/kit/fog.js';
import { here, feelRoom, near } from './fixtures.mjs';

const FOG = { color: [0.2, 0.4, 0.6], near: 2, far: 10, strength: 0.8, mode: 'radial' };
const FOG_UNIFORMS = ['uRoomFogColor', 'uRoomFogNear', 'uRoomFogFar', 'uRoomFogStrength'];
const F = (patch) => ({ ...FOG, ...patch }), without = (k) => { const f = { ...FOG }; delete f[k]; return f; };
const mock = () => ({ vertexShader: '\nvoid main() {\n  #include <project_vertex>\n}\n', fragmentShader: '\nvoid main() {\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}\n', uniforms: { existing: { value: 123 } } });

export default [
  ['fog-parser', (report) => {
    const base = () => JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'feel-test.room.json'), 'utf8'));
    const withFog = (f) => { const j = base(); j.id = 'fog-test'; if (f !== undefined) j.fog = f; return JSON.stringify(j); };
    const okRoom = (name, f, check = () => true) => { let r, msg; try { r = parseRoom(withFog(f)); } catch (e) { msg = e.message; } report('fog', `${name} loads`, !!r && check(r), msg || 'loads'); };
    const badRoom = (name, raw, ...needles) => { let msg = null; try { parseRoom(raw); } catch (e) { msg = e.message; } report('fog', `${name} is rejected, naming the room and "${needles.join('", "')}"`, msg !== null && msg.startsWith('room "fog-test"') && needles.every((n) => msg.includes(n)), msg || 'LOADED'); };

    okRoom('a room without fog', undefined, (r) => r.fog === null);
    const hasFog = (r, f) => r.fog !== null && f(r.fog);
    okRoom('a complete fog block keeps every value', FOG, (r) => hasFog(r, (f) => JSON.stringify(f) === JSON.stringify(FOG)));
    okRoom('a fog block without mode defaults to radial', without('mode'), (r) => hasFog(r, (f) => f.mode === 'radial'));
    okRoom('mode depth', F({ mode: 'depth' }), (r) => hasFog(r, (f) => f.mode === 'depth'));
    okRoom('strength 0 (valid, the runtime is off)', F({ strength: 0 }), (r) => hasFog(r, (f) => f.strength === 0) && createRoomFog(r.fog) === null);
    okRoom('strength 1', F({ strength: 1 }));
    okRoom('near 0', F({ near: 0 }));
    okRoom('far 500', F({ far: 500 }));
    okRoom('far exactly 0.001 m above near', F({ near: 2, far: 2.001 }));
    okRoom('colour with 0 and 1 components', F({ color: [0, 1, 0] }));
    for (const [name, v, needle] of [['fog null', null, '"fog"'], ['fog an array', [1], '"fog"'], ['fog a string', 'mist', '"fog"']]) badRoom(name, withFog(v), needle);
    badRoom('an unknown field', withFog(F({ density: 1 })), '"fog": unknown field "density"');
    for (const k of ['color', 'near', 'far', 'strength']) badRoom(`a fog block without ${k}`, withFog(without(k)), `missing necessary field "${k}"`);
    for (const [name, c] of [['colour with 2 numbers', [0.1, 0.2]], ['colour with 4 numbers', [0.1, 0.2, 0.3, 0.4]], ['a text colour component', [0.1, '0.2', 0.3]], ['a colour component under 0', [-0.01, 0.2, 0.3]], ['a colour component over 1', [0.1, 1.01, 0.3]], ['colour not a list', 'blue']]) badRoom(name, withFog(F({ color: c })), '"fog.color"');
    for (const [name, v] of [['negative near', -1], ['text near', '2'], ['null near', null]]) badRoom(name, withFog(F({ near: v })), '"fog.near"');
    for (const [name, v] of [['far over 500', 500.01], ['text far', '10'], ['null far', null]]) badRoom(name, withFog(F({ far: v })), '"fog.far"');
    badRoom('a non-finite near written as 1e309', withFog(F({ near: 0 })).replace('"near":0', '"near":1e309'), '"fog.near"');
    badRoom('a non-finite far written as 1e309', withFog(F({ far: 10 })).replace('"far":10', '"far":1e309'), '"fog.far"');
    badRoom('near equal to far', withFog(F({ near: 5, far: 5 })), '"fog.near" and "fog.far"');
    badRoom('near above far', withFog(F({ near: 10, far: 5 })), '"fog.near" and "fog.far"');
    badRoom('a gap of 0.0005 m', withFog(F({ near: 2, far: 2.0005 })), '"fog.near" and "fog.far"');
    for (const [name, v] of [['negative strength', -0.1], ['strength over 1', 1.01], ['text strength', '0.5']]) badRoom(name, withFog(F({ strength: v })), '"fog.strength"');
    for (const [name, v] of [['an unknown mode', 'volumetric'], ['null mode', null]]) badRoom(name, withFog(F({ mode: v })), '"fog.mode"');
    { let threw = false; try { parseFog({ ...FOG, near: Infinity }); } catch { threw = true; } report('fog', 'parseFog rejects an infinite near directly', threw); }
  }],

  ['fog-runtime', (report) => {
    const dep = createRoomFog(F({ mode: 'depth' }));
    const rad = createRoomFog(FOG);
    report('fog', 'the runtime is null without fog or with strength 0, and a real object otherwise', createRoomFog(null) === null && createRoomFog(F({ strength: 0 })) === null && rad !== null && rad.mode === 'radial' && dep.mode === 'depth');
    { const m = mock(), before = JSON.stringify(m); applyRoomFog(m, null, '#include <project_vertex>', 'mvPosition.xyz');
      report('fog', 'without fog the shader strings and uniforms are untouched', JSON.stringify(m) === before); }
  }],

  ['fog-radial', (report) => {
    const rad = createRoomFog(FOG);
    { const m = mock(); applyRoomFog(m, rad, '#include <project_vertex>', 'mvPosition.xyz');
      const fi = m.fragmentShader.indexOf('roomFogAmount'), ci = m.fragmentShader.indexOf('#include <colorspace_fragment>');
      report('fog', 'radial fog uses the length of a view vector, the mix comes after the colour space chunk, every old chunk and uniform stays', m.fragmentShader.includes('length(vRoomFogView)') && !m.vertexShader.includes('vRoomFogDepth') && ci >= 0 && fi > ci && m.fragmentShader.includes('#include <tonemapping_fragment>') && m.vertexShader.includes('#include <project_vertex>') && m.uniforms.existing.value === 123 && m.uniforms.uRoomFogStrength === rad.uniforms.uRoomFogStrength);
      report('fog', 'the fog mix is premultiplied: the colour is scaled by the fragment alpha', m.fragmentShader.includes('uRoomFogColor * gl_FragColor.a')); }
  }],

  ['fog-depth', (report) => {
    const dep = createRoomFog(F({ mode: 'depth' }));
    { const m = mock(); applyRoomFog(m, dep, '#include <project_vertex>', 'mvPosition.xyz');
      report('fog', 'depth fog uses a scalar varying interpolated signed (no max in the vertex shader), clamps it per fragment and has no length()', m.fragmentShader.includes('max(vRoomFogDepth, 0.0)') && !m.fragmentShader.includes('length(') && !m.vertexShader.includes('vRoomFogView') && m.vertexShader.includes('vRoomFogDepth = -(mvPosition.xyz).z;') && !m.vertexShader.includes('max(')); }
  }],

  ['fog-uniforms', (report) => {
    const bound = (want) => {
      const config = structuredClone(want);
      const fog = createRoomFog(config);
      if (fog === null || fog.mode !== want.mode) return false;
      config.color[0] = 0.99; // mutating caller config after creation must not alter fog uniforms
      const sh = mock(), existing = sh.uniforms.existing;
      applyRoomFog(sh, fog, '#include <project_vertex>', 'mvPosition.xyz');
      const u = sh.uniforms;
      return u.existing === existing && existing.value === 123
        && FOG_UNIFORMS.every((k) => fog.uniforms[k] !== undefined && u[k] === fog.uniforms[k])
        && Array.isArray(u.uRoomFogColor?.value) && u.uRoomFogColor.value.length === 3
        && want.color.every((c, i) => u.uRoomFogColor.value[i] === c)
        && u.uRoomFogNear?.value === want.near
        && u.uRoomFogFar?.value === want.far
        && u.uRoomFogStrength?.value === want.strength;
    };
    const radialWant = { color: [0.3, 0.5, 0.7], near: 3, far: 11, strength: 0.6, mode: 'radial' };
    const depthWant = { color: [0, 0.35, 1], near: 0, far: 18, strength: 0.45, mode: 'depth' };
    for (const want of [radialWant, depthWant]) {
      report('fog', want.mode + ' binds live color, near, far and strength without replacing existing uniforms', bound(want));
    }

    const radial = createRoomFog(radialWant), depth = createRoomFog(depthWant);
    const a = mock(), b = mock();
    applyRoomFog(a, radial, '#include <project_vertex>', 'mvPosition.xyz');
    applyRoomFog(b, depth, '#include <project_vertex>', 'mvPosition.xyz');
    const isolated = withoutRoomFog(radial, () =>
      a.uniforms.uRoomFogStrength?.value === 0 && b.uniforms.uRoomFogStrength?.value === depthWant.strength);
    report('fog', 'disabling radial fog leaves depth strength intact and restores radial strength',
      isolated && a.uniforms.uRoomFogStrength?.value === radialWant.strength);
  }],

  ['fog-shared', (report) => {
    const rad = createRoomFog(FOG);
    { const a = mock(), b = mock(); applyRoomFog(a, rad, '#include <project_vertex>', 'mvPosition.xyz'); applyRoomFog(b, rad, '#include <project_vertex>', 'x');
      report('fog', 'two materials share one strength uniform object', a.uniforms.uRoomFogStrength === b.uniforms.uRoomFogStrength); }
  }],

  ['fog-anchors', (report) => {
    for (const [name, mut] of [['a missing vertex anchor', (m) => { m.vertexShader = 'void main() {}'; }], ['a duplicated vertex anchor', (m) => { m.vertexShader += '\n#include <project_vertex>'; }], ['a missing fragment anchor', (m) => { m.fragmentShader = 'void main() {}'; }], ['a duplicated fragment anchor', (m) => { m.fragmentShader += '\n#include <colorspace_fragment>'; }]]) {
      const m = mock(); mut(m); const before = JSON.stringify(m); let msg = null; try { applyRoomFog(m, createRoomFog(FOG), '#include <project_vertex>', 'mvPosition.xyz'); } catch (e) { msg = e.message; }
      report('fog', `${name} stops with a clear error and leaves the shader untouched`, msg !== null && msg.includes('expected exactly one shader anchor') && JSON.stringify(m) === before, msg || 'no error'); }
  }],

  ['fog-reflection', (report) => {
    { const f = createRoomFog(FOG); let seen = -1; const r = withoutRoomFog(f, () => { seen = f.uniforms.uRoomFogStrength.value; return 'x'; });
      report('fog', 'withoutRoomFog runs the callback with strength 0, returns its result and restores the strength', seen === 0 && r === 'x' && f.uniforms.uRoomFogStrength.value === 0.8); }
    { const f = createRoomFog(FOG); let err = null; try { withoutRoomFog(f, () => { throw new Error('boom'); }); } catch (e) { err = e; }
      report('fog', 'a failing reflection render still restores the strength and the error propagates', err && err.message === 'boom' && f.uniforms.uRoomFogStrength.value === 0.8); }
    report('fog', 'withoutRoomFog with no fog just calls the callback', withoutRoomFog(null, () => 7) === 7);
  }],

  ['fog-geometry', (report) => {
    const base = () => JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'feel-test.room.json'), 'utf8'));
    // geometry, water, ground and light do not change with fog
    { const j = base(); j.id = 'fog-test'; const plain = parseRoom(JSON.stringify(j)); const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
      const sig = (r) => { const m = buildSurfaces(r, mat), wp = buildWaterPlan(r), sd = makeSolid(r), w = createWorld(r); const probes = []; for (let x = 0.5; x < 12; x += 1.5) for (let z = 0.5; z < 12; z += 1.5) probes.push([sd(x, 1.0, z) ? 1 : 0, w.groundHeight(x, z), w.waterDepth(x, z), w.blocked(x, z, 0, 0.25, 0.3, 1.6) ? 1 : 0, w.resolve(x + 0.1, z + 0.1, 0, 0.25, 0.3, 1.6)]); const li = { sunColor: [1, 0.9, 0.8], sunStrength: 2, skyTop: [0.5, 0.7, 1], skyHorizon: [0.8, 0.9, 1], skyStrength: 1, ambientFloor: 0.05, bounceGain: 1 }, ind = Array.from(computeIndirect(r, sd, { pos: [3.5, 0.5, 3.5, 6.5, 1.2, 4.5], nor: [0, 1, 0, 0, 0, 1] }, li, mat)); return crypto.createHash('sha256').update(JSON.stringify([m.pos, m.nor, m.uv, m.col, m.idx, wp, probes, ind])).digest('hex'); };
      const h0 = sig(plain);
      for (const [name, f] of [['radial fog', FOG], ['depth fog', F({ mode: 'depth' })], ['a fog block with strength 0', F({ strength: 0 })]]) { j.fog = f; report('fog', `${name}: surfaces, water plan, solid, ground, water depth, collision, resolve and indirect light are the same as without fog`, sig(parseRoom(JSON.stringify(j))) === h0); } }
  }],

  ['fog-gallery', (report) => {
    const room = feelRoom();
    // the gallery
    { const fg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'fog-gallery.room.json'), 'utf8')), cg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gw = createWorld(fg);
      const d = fg.cameras['fog-dry'], w = fg.cameras['fog-wet'];
      report('fog', 'the fog gallery has radial fog and the camera pair fog-dry / fog-wet, 8 m apart in x and 0.6 m apart in height, with the same view direction', fg.fog !== null && fg.fog.mode === 'radial' && fg.fog.strength > 0 && !!d && !!w && near(w.pos[0] - d.pos[0], 8, 1e-9) && near(w.pos[1] - d.pos[1], -0.6, 1e-9) && near(w.look[0] - d.look[0], 8, 1e-9) && near(w.look[1] - d.look[1], -0.6, 1e-9) && w.pos[2] === d.pos[2] && w.look[2] === d.look[2]);
      report('fog', 'both fog cameras stand on a legal floor 1.6 m up (dry floor 0.6 and no water, wet floor 0 and 0.6 m of water); the fog range spans the columns (3 to 20 m)', !!d && !!w && near(d.pos[1] - gw.groundHeight(d.pos[0], d.pos[2]), 1.6, 1e-6) && near(w.pos[1] - gw.groundHeight(w.pos[0], w.pos[2]), 1.6, 1e-6) && near(gw.groundHeight(d.pos[0], d.pos[2]), 0.6, 1e-6) && near(gw.groundHeight(w.pos[0], w.pos[2]), 0, 1e-6) && near(gw.waterDepth(d.pos[0], d.pos[2]), 0, 1e-9) && near(gw.waterDepth(w.pos[0], w.pos[2]), 0.6, 1e-9) && !gw.blocked(d.pos[0], d.pos[2], gw.groundHeight(d.pos[0], d.pos[2]), 0.25, 0.3, 1.6) && !gw.blocked(w.pos[0], w.pos[2], gw.groundHeight(w.pos[0], w.pos[2]), 0.25, 0.3, 1.6) && fg.columns.length === 6 && fg.fog !== null && fg.fog.near <= 3 && fg.fog.far >= 20);
      report('fog', 'the component gallery and the three older rooms have no fog', cg.fog === null && room.fog === null && ['pool15', 'pool15-doorways'].every((n) => parseRoom(fs.readFileSync(path.join(here, 'rooms', `${n}.room.json`), 'utf8')).fog === null) && Object.keys(cg.cameras).length === 37); }
  }],
];
