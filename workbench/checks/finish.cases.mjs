import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { buildSurfaces, FACE } from '../js/geometry.js';
import { here } from './fixtures.mjs';

export default [
  ['finish', async (report) => {
    // ---- 28: image finish (item 27) ----
    const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('../js/params.js');
    const NEUTRAL = { gradeStrength: 0, gradeContrast: 1, gradeSaturation: 1, gradeTint: [1, 1, 1], bloomStrength: 0, bloomThreshold: 0.9, bloomRadius: 0.5, shadowLift: 1.4, postAA: 'off' }; // shadowLift 1.4 in every scene (user, 2026-12-13)
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    const FIN = P.finish, keys = FIN ? FIN.map((e) => e.key) : [];
    report('finish', 'PARAMS.finish has the nine keys, each once', !!FIN && keys.length === 9 && new Set(keys).size === 9 && ['shadowLift', 'gradeStrength', 'gradeContrast', 'gradeSaturation', 'gradeTint', 'bloomStrength', 'bloomThreshold', 'bloomRadius', 'postAA'].every((k) => keys.includes(k)));
    report('finish', 'an empty finish preset is valid and fillDefaults gives the neutral values; the input is not changed', !!FIN && chk('finish', {}).length === 0 && JSON.stringify(fill('finish', {})) === JSON.stringify(NEUTRAL) && (() => { const i = {}; fill('finish', i); return Object.keys(i).length === 0; })());
    report('finish', 'neutral.json equals the defaults; demo.json is valid', JSON.stringify(readJson('looks/finish/neutral.json')) === JSON.stringify(NEUTRAL) && chk('finish', readJson('looks/finish/demo.json')).length === 0);
    report('finish', 'a partial preset keeps the given value and gets the neutral defaults for the rest', (() => { const f = fill('finish', { gradeContrast: 1.3 }); return f.gradeContrast === 1.3 && Object.keys(NEUTRAL).every((k) => k === 'gradeContrast' || JSON.stringify(f[k]) === JSON.stringify(NEUTRAL[k])); })());
    report('finish', 'the light preset keeps its exposure entry (0.2 to 3, default 1) and e5-aqua-glass still has 1.1', (() => { const e = P.light.find((x) => x.key === 'exposure'); return !!e && e.min === 0.2 && e.max === 3 && e.default === 1; })() && readJson('looks/light/e5-aqua-glass.json').exposure === 1.1);
    for (const [name, v] of [['null', null], ['an array', []], ['a string', 'neutral'], ['a number', 3]]) { let got; try { got = chk('finish', v).join(';'); } catch (e) { got = 'threw ' + e.message; } report('finish', `${name} as a preset is rejected: "finish preset must be an object"`, got === 'finish preset must be an object', got); }
    report('finish', 'an unknown key is rejected and named', chk('finish', { fxaa: 1 }).some((m) => m.includes('"fxaa"')));
    for (const [key, lo, hi] of [['gradeStrength', 0, 1], ['gradeContrast', 0, 2], ['gradeSaturation', 0, 2], ['bloomStrength', 0, 2], ['bloomThreshold', 0, 1], ['bloomRadius', 0, 1], ['shadowLift', 1, 3]]) {
      const named = (v) => chk('finish', { [key]: v }).some((m) => m.startsWith(key));
      report('finish', `${key}: ${lo} and ${hi} are valid; below, above, text, null, NaN and Infinity are rejected naming the key`, chk('finish', { [key]: lo }).length === 0 && chk('finish', { [key]: hi }).length === 0 && [lo - 0.01, hi + 0.01, String(hi), null, NaN, Infinity, -Infinity].every(named));
    }
    { const named = (v) => chk('finish', { gradeTint: v }).some((m) => m.startsWith('gradeTint'));
      report('finish', 'gradeTint: [0,1,0.5] is valid; 2 or 4 components, a text component, NaN, Infinity, below 0 and above 1 are rejected naming the key', chk('finish', { gradeTint: [0, 1, 0.5] }).length === 0 && [[1, 1], [1, 1, 1, 1], [1, '1', 1], [NaN, 1, 1], [Infinity, 1, 1], [-0.01, 1, 1], [1, 1.01, 1], 'white', null].every(named)); }
    { const named = (v) => chk('finish', { postAA: v }).some((m) => m.startsWith('postAA'));
      report('finish', 'postAA: off and edge are valid; fxaa, true and null are rejected naming the key', chk('finish', { postAA: 'off' }).length === 0 && chk('finish', { postAA: 'edge' }).length === 0 && ['fxaa', true, null].every(named)); }
    { const a = readJson('sheets/fog-gallery.json'), b = readJson('sheets/fog-gallery-finish.json');
      report('finish', 'the fog gallery sheet has no finish; the finish sheet differs only by finish demo', a.finish === undefined && b.finish === 'demo' && ['room', 'light', 'water', 'material', 'feel'].every((k) => a[k] === b[k]) && Object.keys(b).length === Object.keys(a).length + 1);
      const cg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), fg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'fog-gallery.room.json'), 'utf8'));
      report('finish', 'the component gallery still has 36 views and the fog gallery its dry/wet pair', Object.keys(cg.cameras).filter((n) => /-(dry|wet)$/.test(n)).length === 36 && !!fg.cameras['fog-dry'] && !!fg.cameras['fog-wet']); }
  }],

  ['shadow-lift', async (report) => {
    // ---- shadow lift (user, 2026-12-12): brighten the dark parts, black and white stay ----
    const { liftEnabled } = await import('../js/kit/finish.js');
    report('lift', 'off at 1 (the framebuffer stays as drawn), on above it', typeof liftEnabled === 'function' && !liftEnabled({ shadowLift: 1 }) && liftEnabled({ shadowLift: 1.8 }), '');
  }],

  ['bloom', async (report) => {
    // ---- item 41: bloom ----
    const { bloomEnabled, bloomSize } = await import('../js/kit/finish.js');
    const p = { bloomStrength: 0.6, bloomThreshold: 0.85 };
    report('bloom', 'off at strength 0 and at threshold 1, on otherwise', bloomEnabled(p) && !bloomEnabled({ ...p, bloomStrength: 0 }) && !bloomEnabled({ ...p, bloomThreshold: 1 }), '');
    report('bloom', 'level sizes are floor(size / 2^k) and never below 1', JSON.stringify([bloomSize(887, 901, 1), bloomSize(887, 901, 3), bloomSize(3, 1, 3)]) === '[[443,450],[110,112],[1,1]]', '');
  }],

  ['layers', async (report) => {
    // item 28: layer views
    const VIEWS = ['final', 'faces', 'surface', 'direct', 'indirect', 'no-water', 'no-fog', 'no-finish'];
    const { FACE_COLORS, patchLayerView, surfaceView } = await import('../js/layer-views.js');
    const { DIAGNOSTICS, PARAMS, checkValue } = await import('../js/params.js');
    const e = DIAGNOSTICS.find((d) => d.key === 'view');
    report('view', 'the diagnostics entry offers exactly the eight views, default final, and rejects another name; no preset has a view key', !!e && JSON.stringify(e.options) === JSON.stringify(VIEWS) && VIEWS.length === 8 && e.default === 'final' && checkValue(e, 'nope').length > 0 && !Object.values(PARAMS).some((t) => t.some((x) => x.key === 'view')), '');
    const cols = Object.values(FACE_COLORS).map((c) => c.join());
    report('view', 'one distinct colour in 0..1 for each of the face classes', JSON.stringify(Object.keys(FACE_COLORS)) === JSON.stringify(Object.keys(FACE)) && new Set(cols).size === cols.length && Object.values(FACE_COLORS).every((c) => c.every((x) => x >= 0 && x <= 1)), `${cols.length} colours`);
    const make = () => ({ vertexShader: '#include <common>\n#include <begin_vertex>\n', fragmentShader: '#include <common>\n#include <opaque_fragment>\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n' });
    const run = (v) => { const sh = make(); patchLayerView(sh, v); return sh; };
    const same = ['final', 'no-water', 'no-fog', 'no-finish'].every((v) => surfaceView(v) === null && JSON.stringify(run(v)) === JSON.stringify(make()));
    report('view', 'final and the switch views leave the shader as it was', same, '');
    const d = run('direct').fragmentShader, i = run('indirect').fragmentShader, u = run('surface').fragmentShader;
    const before = (f, term) => f.indexOf(term) >= 0 && f.indexOf(term) < f.indexOf('#include <opaque_fragment>');
    report('view', 'direct and indirect write their own light term before the output; surface writes the colour and drops tone mapping', before(d, 'reflectedLight.directDiffuse') && !d.includes('indirectDiffuse') && before(i, 'reflectedLight.indirectDiffuse') && !i.includes('.directDiffuse') && before(u, 'outgoingLight = diffuseColor.rgb') && !u.includes('tonemapping') && d.includes('tonemapping') && i.includes('tonemapping'), '');
    const f = run('faces');
    const picks = Object.entries(FACE).every(([n, id]) => f.fragmentShader.includes(`abs(vLayerFace - ${id}.0) < 0.5) faceCol = vec3(${FACE_COLORS[n].map((c) => c.toFixed(2)).join(', ')});`));
    report('view', 'faces reads aFace and picks every class colour after the colour space conversion', picks && f.vertexShader.includes('vLayerFace = aFace;') && f.fragmentShader.indexOf('gl_FragColor = vec4(faceCol') > f.fragmentShader.indexOf('#include <colorspace_fragment>'), '');
    const threw = (sh) => { try { patchLayerView(sh, 'direct'); return false; } catch (err) { return /direct/.test(err.message) && /opaque_fragment/.test(err.message); } };
    report('view', 'a missing or repeated shader anchor is an error that names the view and the anchor', threw({ vertexShader: '', fragmentShader: '' }) && threw({ vertexShader: '', fragmentShader: '#include <opaque_fragment>#include <opaque_fragment>' }), '');
    report('view', 'room.js and geometry.js do not import layer-views', ['room.js', 'geometry.js'].every((n) => !fs.readFileSync(path.join(here, 'js', n), 'utf8').includes('layer-views')), '');
  }],

  ['gloss', async (report) => {
    // item 36: gloss on tiled surfaces (bright rectangles reflected by glazed tiles)
    const { checkPreset, fillDefaults } = await import('../js/params.js');
    const { glossRects, glossPatch, GLOSS_LOW } = await import('../js/kit/gloss.js');
    const id = (c) => c;
    const sky = { skyTop: [0.5, 0.75, 0.9], skyHorizon: [0.75, 0.9, 0.95], skyStrength: 1.2 };
    const into = (r, room) => { const mid = [room.w * room.unit / 2, room.ceiling / 2, room.d * room.unit / 2]; return r.n.reduce((a, v, k) => a + v * (mid[k] - r.c[k]), 0) > 0; };
    const gal = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8'));
    const rects = glossRects(gal, sky, id);
    const kinds = { wall: rects.filter((r) => r.n[1] === 0).length, sky: rects.filter((r) => r.n[1] === -1).length };
    report('gloss', 'component-gallery: 8 bright rectangles (2 openings, 4 through windows, 2 skylights; niches none), every normal into the room', rects.length === 8 && kinds.wall === 6 && kinds.sky === 2 && rects.every((r) => into(r, gal)), JSON.stringify(kinds));
    const windows = rects.filter((r) => r.n[2] === -1);
    report('gloss', 'a window row is counted once and lies on the inner face of its wall', windows.length === 4 && new Set(windows.map((r) => r.c.join())).size === 4 && windows.every((r) => Math.abs(r.c[2] - 20) < 1e-9), windows.map((r) => r.c.join(' ')).join('; '));
    report('gloss', 'skyStrength 0 gives no rectangle', glossRects(gal, { ...sky, skyStrength: 0 }, id).length === 0, '');
    const low = glossRects(gal, sky, id, GLOSS_LOW);
    report('gloss', 'the low form keeps the 4 largest, in the order of the full list', low.length === 4 && low.every((r, i) => JSON.stringify(r) === JSON.stringify(rects[i])) && Math.min(...low.map((r) => r.area)) >= Math.max(...rects.slice(4).map((r) => r.area)), low.map((r) => r.area.toFixed(2)).join(' '));
    const tileF = { colour: [0.5, 0.5, 0.5], tileSize: 0.3, groutWidth: 0.01, groutColour: [1, 1, 1] };
    const ok = (f) => checkPreset('material', { finishes: { a: f } }).length === 0;
    report('gloss', 'gloss 0..5 and glossRoughness 0.01..0.5 on a tile finish; out of range, a misspelt key or gloss on metal fail', ok({ ...tileF, gloss: 0.6, glossRoughness: 0.2 }) && ok({ ...tileF, gloss: 0 }) && ok({ ...tileF, gloss: 5 }) && !ok({ ...tileF, gloss: 5.1 }) && !ok({ ...tileF, glossRoughness: 0 }) && !ok({ ...tileF, glossRoughness: 0.6 }) && !ok({ ...tileF, glos: 0.5 }) && !ok({ kind: 'metal', colour: [1, 1, 1], roughness: 0.4, gloss: 0.5 }) && checkPreset('material', { gloss: 6 }).length === 1, '');
    const src = fs.readFileSync(path.join(here, 'rooms', 'finish-demo.room.json'), 'utf8');
    const fmat = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'finish-demo.json'), 'utf8'));
    const room2 = parseRoom(src);
    const none = buildSurfaces(room2, fillDefaults('material', fmat));
    report('gloss', 'no gloss anywhere: no gloss arrays', !none.gloss && !none.glossRough, '');
    const mixed = buildSurfaces(room2, { ...fmat, gloss: 0.3, glossRoughness: 0.1, finishes: { ...fmat.finishes, base: { ...fmat.finishes.base, gloss: 0.8, glossRoughness: 0.02 }, pool: { ...fmat.finishes.pool, gloss: 0 } } });
    const want = (n) => (n === 'base' ? [0.8, 0.02] : n === 'pool' ? [0, 0.1] : [0.3, 0.1]);
    const n2 = mixed.pos.length / 3;
    report('gloss', 'per vertex: the finish value wins (an explicit 0 too), the preset fills the rest, nothing leaks between finishes', mixed.gloss?.length === n2 && mixed.glossRough?.length === n2 && mixed.finish.every((f, i) => mixed.gloss[i] === want(f)[0] && mixed.glossRough[i] === want(f)[1]) && mixed.idx.length === none.idx.length, `${n2} vertices`);
    const plain = JSON.parse(src); delete plain.format; plain.objects = plain.objects.filter((o) => !['finish', 'band', 'rim'].includes(o.type));
    report('gloss', 'a format 1 room gets no gloss', !buildSurfaces(parseRoom(JSON.stringify(plain)), { ...fmat, gloss: 0.6 }).gloss, '');
    const V3 = class { constructor(...a) { this.a = a; } };
    const shader = () => ({ uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>', fragmentShader: '#include <common>\n#include <lights_fragment_end>' });
    const full = shader(); glossPatch(full, rects, true, { Vector3: V3 });
    report('gloss', 'the patch adds 5 uniform arrays of the rectangle count, the parallel-ray and behind-the-plane guards, the grout mask, and the stretch in the full form', ['glossC', 'glossA', 'glossB', 'glossN', 'glossL'].every((k) => full.uniforms[k].value.length === 8) && full.fragmentShader.includes('#define GLOSS_N 8') && full.fragmentShader.includes('abs(rn) < 1e-3') && full.fragmentShader.includes('if (gt <= 0.0) continue;') && full.fragmentShader.includes('max(abs(rn), 0.2)') && full.fragmentShader.includes('* tileM;'), '');
    const lowSh = shader(); glossPatch(lowSh, low, false, { Vector3: V3 });
    report('gloss', 'the low form has no stretch', !lowSh.fragmentShader.includes('max(abs(rn), 0.2)') && lowSh.fragmentShader.includes('#define GLOSS_N 4'), '');
    const withCol = JSON.parse(src); withCol.objects.push({ type: 'column', shape: 'square', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 });
    const cs = buildSurfaces(parseRoom(JSON.stringify(withCol)), { ...fmat, gloss: 0.6, componentFinish: { column: 'wall' } });
    const colV = cs.cls.map((c, i) => [c, i]).filter(([c]) => c === FACE.column);
    report('gloss', 'a column with a tile finish gets no gloss while the preset gloss is 0.6 (component meshes are out of scope)', colV.length > 0 && colV.every(([, i]) => cs.gloss[i] === 0) && cs.gloss.some((g) => g === 0.6), `${colV.length} column vertices`);
    const post = (objs, plan) => parseRoom(JSON.stringify({ id: 'g', format: 2, unit: 1, ceiling: 3, grids: { plan: plan ?? ['#==#==#', '#.....#', '#.....#', '#######'] }, objects: [...objs, { type: 'camera', name: 'main', pos: [3, 1.6, 2], look: [3, 1.6, 1] }] }));
    const split = glossRects(post([{ type: 'opening', wall: 'N', from: 1, to: 6, sill: 0.5, head: 2.5 }]), sky, id);
    report('gloss', 'one opening declared over a solid post gives one rectangle per run of open cells, on the inner wall face', split.length === 2 && JSON.stringify(split.map((r) => [r.c[0], r.a[0], r.c[2]]).sort()) === '[[2,1,1],[5,1,1]]', JSON.stringify(split.map((r) => r.c)));
    const op = (from, to) => ({ type: 'opening', wall: 'N', from, to, sill: 0.5, head: 2.5 });
    const cellsOf = (objs) => JSON.stringify(glossRects(post(objs), sky, id).map((r) => [r.c[0] - r.a[0], r.c[0] + r.a[0]]).sort((p, q) => p[0] - q[0]));
    const t0 = Date.now(), huge = cellsOf([op(-1e20, 1e20)]);
    report('gloss', 'a declaration with huge finite from/to walks only the wall and gives its "=" runs', huge === '[[1,3],[4,6]]' && Date.now() - t0 < 1000, huge);
    report('gloss', 'overlapping declarations count each "=" cell once; one that owns no cell gives nothing', cellsOf([op(1, 6), op(2, 5)]) === '[[1,3],[4,6]]' && cellsOf([op(1, 3), op(4, 6), op(3.2, 3.8)]) === '[[1,3],[4,6]]', `${cellsOf([op(1, 6), op(2, 5)])} ${cellsOf([op(1, 3), op(4, 6), op(3.2, 3.8)])}`);
    report('gloss', 'fractional from/to: the rectangle covers the whole "=" cells, as the mesh hole does', cellsOf([op(0.6, 3.4), op(3.5, 6)]) === '[[1,3],[4,6]]', cellsOf([op(0.6, 3.4), op(3.5, 6)]));
    report('gloss', 'derived window openings are marked derived; declared ones are not', gal.sources.filter((s) => s.derived).length === 4 && gal.sources.filter((s) => s.type === 'opening' && !s.derived).length === 2, '');
    const wide = ['#' + '='.repeat(40) + '#', ...Array(5).fill('#' + '.'.repeat(40) + '#'), '#'.repeat(42)];
    const many = post(Array.from({ length: 20 }, (_, k) => ({ type: 'opening', wall: 'N', from: 1 + 2 * k, to: 3 + 2 * k, sill: 0.5, head: 0.6 + 0.05 * k })), wide);
    const big = glossRects(many, sky, id), small = glossRects(many, sky, id, GLOSS_LOW);
    report('gloss', 'more than 16 rectangles: full keeps the 16 largest, low the 4 largest', big.length === 16 && small.length === 4 && Math.min(...big.map((r) => r.area)) > 2 * 0.05 * 4 && small.every((r, i) => r.area === big[i].area) && small[0].area > small[3].area, `${big.length} / ${small.length}`);
  }],
];
