import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { buildSurfaces, makeSolid, buildWaterPlan, FACE } from '../js/geometry.js';
import { computeIndirect, buildLocalIndirect, MAX_LOCAL_LINKS, makeRoomExit, localRayCount } from '../js/kit/indirect.js';
import { PARAMS as P, checkPreset as chk, fillDefaults as fill } from '../js/params.js';
import { buildLightmap, buildLightmapAsync, chartSurfaces, LIGHTMAP_FORMS } from '../js/kit/lightmap.js';
import { lampSamples } from '../js/kit/lamp-math.js';
import { here, near } from './fixtures.mjs';

const MAT = { floor: [0.8, 0.8, 0.8], wall: [0.7, 0.7, 0.7], ceiling: [0.6, 0.6, 0.6], tileSize: 0.3 };
const LIGHT = (o = {}) => fill('light', { sunColor: [1, 1, 1], sunStrength: 2, skyTop: [0.5, 0.7, 1], skyHorizon: [0.8, 0.9, 1], skyStrength: 1, bounceGain: 1.5, ambientFloor: 0, ...o });

let dark;
function darkRoom() {
  if (!dark) {
    const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'dark-test.room.json'), 'utf8')), surf = buildSurfaces(r, MAT), sd = makeSolid(r);
    let reference;
    dark = { r, sd, surf, get R3() {
      return reference ??= buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3 }), MAT);
    } };
  }
  return dark;
}

export default [
  ['bake-worker', async (report) => {
    { // the light is computed in a worker (user, 2026-12-12: the settings and the picture run apart): the same numbers as the page's own call, and the file needs no page
      const { bake } = await import('../js/bake-worker.js');
      const wr = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-c.room.json'), 'utf8')), lt = LIGHT({ bounceFalloff: 3 });
      const direct = buildLocalIndirect(wr, makeSolid(wr), buildSurfaces(wr, MAT), lt, MAT), got = bake(wr, { method: 'm1', indirect: true, quality: 'low', light: lt, matLin: MAT, lamps: [], baked: [], shade: false, water: false });
      report('worker', 'the bake worker gives the same local light as the page thread', got.local.indirect.length === direct.indirect.length && got.local.indirect.every((v, i) => v === direct.indirect[i]), `${got.local.indirect.findIndex((v, i) => v !== direct.indirect[i])}`);
      const none = bake(wr, { method: 'm1', indirect: false, quality: 'low', light: lt, matLin: MAT, lamps: [], baked: [], shade: false, water: false });
      report('worker', 'with no indirect light the bake worker makes nothing', none.local === undefined && none.lightmap === undefined && none.ind === undefined, '');
    }
  }],

  ['bounce-presets', (report) => {
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    // parameter
    const e = P.light.find((x) => x.key === 'bounceFalloff');
    report('falloff', 'light table: bounceFalloff 0..14 m, default 0 (off)', !!e && e.min === 0 && e.max === 14 && e.default === 0);
    { const named = (v) => chk('light', { bounceFalloff: v }).some((m) => m.startsWith('bounceFalloff'));
      report('falloff', 'bounceFalloff: 0 and 14 are valid; below, above, text, NaN and Infinity are rejected naming the key', chk('light', { bounceFalloff: 0 }).length === 0 && chk('light', { bounceFalloff: 14 }).length === 0 && [-0.01, 14.01, '3', NaN, Infinity, null].every(named)); }
    { const files = fs.readdirSync(path.join(here, 'looks', 'light')).filter((n) => n.endsWith('.json')), presets = files.map((n) => readJson(`looks/light/${n}`)), omitted = presets.filter((x) => !Object.hasOwn(x, 'bounceFalloff'));
      report('falloff', `every light preset without bounceFalloff (${omitted.length}) is filled with 0; the dark-test presets are e5-aqua-glass with ambientFloor 0 and falloff 0, 1, 3, 6`, omitted.length > 0 && omitted.every((x) => fill('light', x).bounceFalloff === 0) && ['off', 'd1', 'd3', 'd6'].every((k, i) => { const a = readJson(`looks/light/dark-test-${k}.json`), b = readJson('looks/light/e5-aqua-glass.json'); return a.bounceFalloff === [0, 1, 3, 6][i] && a.ambientFloor === 0 && Object.keys(b).every((key) => key === 'ambientFloor' || JSON.stringify(a[key]) === JSON.stringify(b[key])); })); }
  }],

  ['bounce-off', (report) => {
    const sha = (a) => crypto.createHash('sha256').update(Buffer.from(a.buffer)).digest('hex');
    { const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'pool15.room.json'), 'utf8')), surf = buildSurfaces(r, MAT), sd = makeSolid(r);
      const a = computeIndirect(r, sd, surf, { ...LIGHT(), bounceFalloff: undefined }, MAT), b = computeIndirect(r, sd, surf, LIGHT({ bounceFalloff: 0 }), MAT);
      report('falloff', 'off: bounceFalloff 0 and an absent key give the same indirect light, bit for bit (the old solver)', sha(a) === sha(b)); }
  }],

  ['tracer', async (report) => {
    const { createSurfaceTracer } = await import('../js/kit/surface-trace.js');
    // the tracer
    { const tri = (z) => [0, 0, z, 1, 0, z, 0, 1, z]; const pos = [...tri(1), ...tri(2)], nor = Array(6).fill([0, 0, -1]).flat();
      const tr = createSurfaceTracer({ pos, nor, idx: [0, 1, 2, 3, 4, 5] });
      const h1 = tr.trace([0.25, 0.5, 0], [0, 0, 1], 10), h2 = tr.trace([0.25, 0.5, 1.5], [0, 0, 1], 10), hb = tr.trace([0.25, 0.5, 3], [0, 0, -1], 10);
      report('falloff', 'tracer: the nearest triangle wins (t 1, triangle 0), barycentric u 0.25 / v 0.5, front face', !!h1 && h1.triangle === 0 && near(h1.t, 1, 1e-9) && near(h1.u, 0.25, 1e-9) && near(h1.v, 0.5, 1e-9) && h1.front === true);
      report('falloff', 'tracer: from between the two, the far one at t 0.5; from behind, the back face is hit (front false)', !!h2 && h2.triangle === 1 && near(h2.t, 0.5, 1e-9) && !!hb && hb.triangle === 1 && hb.front === false);
      report('falloff', 'tracer: a ray parallel to the triangles, one past their edge and one cut short by maxDistance all miss', tr.trace([0.25, 0.5, 1.5], [1, 0, 0], 10) === null && tr.trace([2, 2, 0], [0, 0, 1], 10) === null && tr.trace([0.25, 0.5, 0], [0, 0, 1], 0.9) === null); }
    // tracer precision and the distance limit; a BVH with inner nodes (20 triangles)
    { const one = (z) => createSurfaceTracer({ pos: [0, 0, z, 1, 0, z, 0, 1, z], nor: [0, 0, -1, 0, 0, -1, 0, 0, -1], idx: [0, 1, 2] });
      const h03 = one(0.3).trace([0.25, 0.25, 0], [0, 0, 1], 0.300000005), h1 = one(1).trace([0.25, 0.25, 0], [0, 0, 1], 1);
      report('falloff', 'tracer: a triangle at z 0.3 is hit with maxDistance 0.300000005 (the BVH box is not rounded to Float32), one at z 1 with maxDistance exactly 1; 0.999 misses', !!h03 && !!h1 && one(1).trace([0.25, 0.25, 0], [0, 0, 1], 0.999) === null);
      const pos = [], nor = [], idx = []; for (let i = 0; i < 20; i++) { pos.push(i, 0, 1 + i * 0.1, i + 1, 0, 1 + i * 0.1, i, 1, 1 + i * 0.1); nor.push(0, 0, -1, 0, 0, -1, 0, 0, -1); idx.push(i * 3, i * 3 + 1, i * 3 + 2); }
      const tr = createSurfaceTracer({ pos, nor, idx }), hits = [3, 11, 17].map((i) => tr.trace([i + 0.25, 0.25, 0], [0, 0, 1], 10));
      report('falloff', 'tracer: 20 triangles (inner BVH nodes): rays at triangles 3, 11 and 17 hit exactly those, at their distance', hits.every((h, k) => h && h.triangle === [3, 11, 17][k] && near(h.t, 1 + [3, 11, 17][k] * 0.1, 1e-9))); }
  }],

  ['room-exit', (report) => {
    // room exits: opening "to" is exclusive, ceiling cells are bounds-checked, an outside origin or a blocked face at a corner is no sky
    { const r = { unit: 1, w: 6, d: 6, ceiling: 3, sources: [{ type: 'opening', wall: 'N', from: 2, to: 4, sill: 0, head: 3 }], ceilingOpeningCells: new Set([2 * 6 + 0]) }, ex = makeRoomExit(r);
      const n = (x) => ex([x, 1, 3], [0, 0, -1]);
      report('falloff', 'room exit: north opening from 2 to 4 is sky at x 2 and 3.99, not at x 4 (to is exclusive) or 1.99', n(2).sky && n(3.99).sky && !n(4).sky && !n(1.99).sky && near(n(3).t, 3, 1e-12));
      report('falloff', 'room exit: a ray already on the wall plane leaves at t 0 through the opening; an origin outside the box is no sky', ex([3, 1, 0], [0, 0, -1]).sky && ex([3, 1, 0], [0, 0, -1]).t === 0 && !ex([3, 1, -0.5], [0, 0, -1]).sky);
      report('falloff', 'room exit: straight up from the east plane (cell column 6, outside the grid) is no sky although the index would wrap to the ceiling opening at cell (0, 2); that opening itself is sky', !ex([6, 2.5, 1.5], [0, 1, 0]).sky && ex([0.5, 2.5, 2.5], [0, 1, 0]).sky);
      report('falloff', 'room exit: a ray leaving through the corner of the opening wall and the closed floor is no sky', !ex([3, 1, 1], [0, -1, -1]).sky); }
  }],

  ['bounce-paths', (report) => {
    const local = (r, o) => buildLocalIndirect(r, makeSolid(r), buildSurfaces(r, MAT), LIGHT(o), MAT);
    const mk = (plan, objects, extra = {}) => parseRoom(JSON.stringify({ id: 'falloff-test', unit: 1, ceiling: 3, grids: { plan }, objects: [{ type: 'camera', name: 'main', pos: [1.5, 1.6, 1.5], look: [2.5, 1.6, 2.5] }, ...objects], ...extra }));
    const box = (w, d, row0 = null) => [row0 ?? '#'.repeat(w), ...Array(d - 2).fill('#' + '.'.repeat(w - 2) + '#'), '#'.repeat(w)];
    // light paths
    { const r = mk(box(6, 6), [{ type: 'sun', dir: [0.3, -1, 0.2] }]);
      const z0 = local(r, { bounceFalloff: 3 }).indirect, z2 = local(r, { bounceFalloff: 3, ambientFloor: 0.02 }).indirect, f = Math.fround(0.02);
      report('falloff', 'a closed room (sun but no opening): every value is 0; with ambientFloor 0.02 every value is exactly 0.02 (added once, not bounced)', z0.every((v) => v === 0) && z2.every((v) => v === f)); }
    { const two = ['###=######', ...Array(4).fill('#....#...#'), '##########'];
      const r = mk(two, [{ type: 'sun', dir: [0.2, -0.6, 1] }, { type: 'opening', wall: 'N', from: 3, to: 4, sill: 0.3, head: 2.5 }]);
      const surf = buildSurfaces(r, MAT), L = buildLocalIndirect(r, makeSolid(r), surf, LIGHT({ bounceFalloff: 3 }), MAT).indirect;
      let lit = 0, shut = 0; for (let v = 0; v < surf.pos.length / 3; v++) { const x = surf.pos[v * 3]; if (x > 1.01 && x < 4.99) lit += L[v * 3]; if (x > 6.01 && x < 8.99) shut = Math.max(shut, L[v * 3]); }
      report('falloff', 'two compartments split by a wall: the one with the window is lit, the closed one gets nothing through the wall (no room mean)', lit > 0 && shut === 0, `lit sum ${lit.toFixed(2)}, closed max ${shut}`); }
    { const sky = mk(box(6, 6), [{ type: 'surfaceOpening', surface: 'ceiling', x: [2, 3], z: [2, 3] }]), hole = mk(box(6, 6), [{ type: 'sun', dir: [0.3, -1, 0.2] }, { type: 'surfaceOpening', surface: 'floor', x: [2, 3], z: [2, 3] }]);
      report('falloff', 'a ceiling opening lets sky in; a floor hole lets none in', local(sky, { bounceFalloff: 3 }).indirect.some((v) => v > 0) && local(hole, { bounceFalloff: 3 }).indirect.every((v) => v === 0)); }
  }],

  ['ray-budget', (report) => {
    { let msg = null; try { buildLocalIndirect({ id: 'big' }, () => false, { pos: new Float32Array((MAX_LOCAL_LINKS / 40 + 1) * 3), nor: [], col: [], idx: [] }, LIGHT({ bounceFalloff: 3 }), MAT); } catch (x) { msg = x.message; }
      report('falloff', 'a mesh with more than 4,000,000 ray links is refused with the room id and both numbers', MAX_LOCAL_LINKS === 4000000 && !!msg && msg.includes('"big"') && msg.includes('4000040') && msg.includes('4000000'), msg || 'no error'); }
    { const rays = (n) => localRayCount(n, 'pol'), table = [[0, 400], [1, 400], [4695, 400], [10000, 400], [10001, 399], [25000, 160], [50000, 80], [100000, 40]];
      let refused = null; try { rays(100001); } catch (x) { refused = x.message; }
      report('falloff', 'local ray policy: 400 up to 10,000 vertices, then floor(4,000,000 / n), 40 at 100,000, refused above (room id and both numbers in the message)', table.every(([n, w]) => rays(n) === w) && !!refused && refused.includes('"pol"') && refused.includes('4000040') && refused.includes('4000000'), refused || 'no error');
      let ok = true; for (const n of [1, 7, 4695, 9999, 10001, 33333, 99999, 100000]) { const q = rays(n); if (!(q >= 40 && q <= 400 && Number.isInteger(q) && n * q <= MAX_LOCAL_LINKS)) ok = false; }
      report('falloff', 'local ray policy: for every affordable mesh the count is an integer in 40..400 and vertices x rays stays within the 4,000,000 links', ok);
      const bad = [-1, 1.5, NaN, Infinity, '5'].map((n) => { try { rays(n); return false; } catch { return true; } });
      report('falloff', 'local ray policy: a negative, fractional, NaN, infinite or text vertex count is refused', bad.every(Boolean)); }
  }],

  // Dark room solves are expensive. Only create the requested inputs.
  ['bounce-distance', (report) => {
    const { r, sd, surf, R3 } = darkRoom();
    const run = (d) => buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: d }), MAT), R1 = run(1), R6 = run(6);
    let mono = true, s1 = 0, s6 = 0; for (let i = 0; i < R1.indirect.length; i++) { if (R1.indirect[i] > R3.indirect[i] + 1e-6 || R3.indirect[i] > R6.indirect[i] + 1e-6) mono = false; s1 += R1.indirect[i]; s6 += R6.indirect[i]; }
    report('falloff', 'dark-test: a shorter half-distance never gives more light at any vertex (1 <= 3 <= 6 m), and 6 m gives more in total than 1 m', mono && s6 > s1, `sum d1 ${s1.toFixed(1)}, d6 ${s6.toFixed(1)}`);
    { const nv = surf.pos.length / 3, { rays, links, capacity, bytes } = R3.stats;
      report('falloff', 'local bounce on dark-test uses the 400-ray target; the link buffers are n x rays (32 bytes a slot plus the start index) and the solver filled some of them', rays === 400 && capacity === nv * rays && links > 0 && links <= capacity && bytes === capacity * 32 + (nv + 1) * 4, `n ${nv}, rays ${rays}, links ${links}, bytes ${bytes}`); }
  }],

  ['bounce-albedo', (report) => {
    const { r, sd, surf } = darkRoom();
    const half = { ...MAT, floor: MAT.floor.map((c) => c / 2), wall: MAT.wall.map((c) => c / 2), ceiling: MAT.ceiling.map((c) => c / 2) };
    const sunOnly = (m) => buildLocalIndirect(r, sd, buildSurfaces(r, m), LIGHT({ bounceFalloff: 3, bounceGain: 0, skyStrength: 0 }), m).indirect;
    const A = sunOnly(MAT), B = sunOnly(half); let lin = A.some((v) => v > 0); for (let i = 0; i < A.length; i++) if (Math.abs(B[i] - A[i] / 2) > 1e-6 * Math.max(1, A[i])) lin = false;
    report('falloff', 'albedo: halving every surface colour halves the sun bounce at every vertex', lin);
    const c1 = (m) => { const run = (g) => buildLocalIndirect(r, sd, buildSurfaces(r, m), LIGHT({ bounceFalloff: 3, bounceGain: g, skyStrength: 0 }), m).indirect; const [a, b, c] = [0, 1, 2].map(run); let t = 0; for (let i = 0; i < a.length; i++) t += (-3 * a[i] + 4 * b[i] - c[i]) / 2; return t; };
    const k1 = c1(half) / c1(MAT);
    report('falloff', 'albedo on every bounce: the twice-bounced sunlight (linear term in bounceGain) falls to 1/4 when all colours are halved', Math.abs(k1 - 0.25) < 1e-4, `ratio ${k1.toFixed(5)}`);
  }],

  ['bounce-ambient', (report) => {
    const { r, sd, surf, R3 } = darkRoom();
    const F = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, ambientFloor: 0.02 }), MAT).indirect; let off = true; for (let i = 0; i < F.length; i++) if (Math.abs(F[i] - R3.indirect[i] - 0.02) > 1e-6) off = false;
    report('falloff', 'ambientFloor 0.02 raises every vertex by exactly 0.02 (it never bounces)', off);
  }],

  ['bounce-gain', (report) => {
    const { r, sd, surf } = darkRoom();
    const G = [0, 1, 2, 3].map((g) => buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceGain: g }), MAT).indirect); let d3 = 0, top = 0;
    for (let i = 0; i < G[0].length; i++) { d3 = Math.max(d3, Math.abs(G[3][i] - 3 * G[2][i] + 3 * G[1][i] - G[0][i])); top = Math.max(top, G[3][i]); }
    report('falloff', 'three passes, each reading only the previous pass: the light is a degree-2 polynomial in bounceGain (third difference 0)', d3 <= 1e-5 * Math.max(1, top), `third difference ${d3.toExponential(2)}, max ${top.toFixed(3)}`);
  }],

  ['bounce-mix', (report) => {
    const { r, sd, surf, R3 } = darkRoom();
    const same = (x, y) => x.length === y.length && x.every((v, i) => v === y[i]);
    const z = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceMix: 0 }), MAT), m = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceMix: 0.5 }), MAT);
    const wp = buildWaterPlan(r), w0 = R3.sampleWater(wp), wz = z.sampleWater(wp), wm = m.sampleWater(wp);
    report('falloff', 'bounceMix 0 gives the same surface and water light as no bounceMix key (method 1)', same(z.indirect, R3.indirect) && same(wz, w0), `${z.indirect.length} surface values`);
    let up = true, farLo = 0, farHi = 0;
    for (let i = 0; i < m.indirect.length; i++) if (m.indirect[i] < R3.indirect[i] - 1e-6) up = false;
    for (let v = 0; v < surf.pos.length / 3; v++) if (surf.pos[v * 3] > 14) { farLo += R3.indirect[v * 3 + 1]; farHi += m.indirect[v * 3 + 1]; }
    report('falloff', 'bounceMix 0.5 only adds light (method 1), and lifts the dark end of the corridor (x > 14 m) that the local bounce barely reaches', up && farHi > farLo * 1.5 && wm.every((v, j) => j % 4 === 3 || v >= w0[j] - 1e-6), `dark end ${farLo.toFixed(3)} -> ${farHi.toFixed(3)}`);
    const form = { ...LIGHTMAP_FORMS.low, rays: 24 }, map = (mix) => buildLightmap(r, sd, surf, LIGHT({ bounceFalloff: 3, ...(mix === undefined ? {} : { bounceMix: mix }) }), [], form).data;
    const L0 = map(undefined), Lz = map(0), Lm = map(0.5), sum = (x) => x.reduce((n, v, i) => n + (i % 4 === 3 ? 0 : v), 0);
    report('falloff', 'lightmap (method 2): bounceMix 0 changes nothing, 0.5 only adds light and adds some', same(Lz, L0) && Lm.every((v, i) => v >= L0[i] - 1e-6) && sum(Lm) > sum(L0) * 1.02, `${sum(L0).toFixed(1)} -> ${sum(Lm).toFixed(1)}`);
  }],

  ['bounce-sky', (report) => {
    const { r, sd, surf } = darkRoom();
    const g0 = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceGain: 0, sunStrength: 0 }), MAT).indirect;
    let far = 0; for (let v = 0; v < surf.pos.length / 3; v++) if (surf.pos[v * 3] > 14) far = Math.max(far, g0[v * 3], g0[v * 3 + 1], g0[v * 3 + 2]);
    report('falloff', 'dark-test: the far end of the corridor (x > 14 m) sees no sky (0 with the sun off and bounceGain 0)', far === 0, `max ${far}`);
    { const SK = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceGain: 0, sunStrength: 0, skyStrength: 1, skyTop: [1, 1, 1], skyHorizon: [1, 1, 1] }), MAT), wp = buildWaterPlan(r), sw = SK.sampleWater(wp);
      let sMax = 0, wMax = 0; for (let i = 0; i < SK.indirect.length; i++) sMax = Math.max(sMax, SK.indirect[i]); for (let j = 0; j < sw.length; j++) if (j % 4 !== 3) wMax = Math.max(wMax, sw[j]);
      report('falloff', 'dark-test: with the sun off, bounceGain 0 and a white sky of strength 1, no surface or water value exceeds 1 (a share of rays that reach the sky, divided by the ray count that was gathered) and some is above 0.2', sMax <= 1 + 1e-6 && wMax <= 1 + 1e-6 && sMax > 0.2 && wMax > 0.2, `surface max ${sMax.toFixed(4)}, water max ${wMax.toFixed(4)}`); }
  }],

  ['bounce-water', (report) => {
    const { r, sd, surf, R3 } = darkRoom();
    const plan = buildWaterPlan(r), wl = R3.sampleWater(plan), m = plan.pos.length / 3;
    let ok = wl instanceof Float32Array && wl.length === m * 4, hall = [0, 0], end = [0, 0];
    for (let j = 0; ok && j < m; j++) { if (![0, 1, 2].every((k) => Number.isFinite(wl[j * 4 + k]) && wl[j * 4 + k] >= 0) || !(wl[j * 4 + 3] === 0 || wl[j * 4 + 3] === 1)) ok = false; const x = plan.pos[j * 3], z = plan.pos[j * 3 + 2]; if (z < 6) { hall[0] += wl[j * 4 + 1]; hall[1]++; } if (x > 14) { end[0] += wl[j * 4 + 1]; end[1]++; if (wl[j * 4 + 3] !== 0) ok = false; } }
    report('falloff', 'dark-test water: one finite RGB >= 0 and a 0/1 sun flag per vertex; the water at the dark end gets no direct sun and less light than near the window', ok && hall[1] > 0 && end[1] > 0 && end[0] / end[1] < hall[0] / hall[1], `hall ${(hall[0] / hall[1]).toFixed(3)}, end ${(end[0] / end[1]).toFixed(4)}`);
  }],

  ['lightmap', (report) => {
    const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-a.room.json'), 'utf8'));
    const sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'light-test-a.json'), 'utf8'));
    const light = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-lamps.json'), 'utf8'));
    const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 }), solid = makeSolid(room);
    const c = chartSurfaces(surf, 0.5);
    const inside = c.charts.every((a) => a.tris.every((tr) => [0, 1, 2].every((k) => { const x = c.uvPx[tr.t * 6 + k * 2], y = c.uvPx[tr.t * 6 + k * 2 + 1]; return x >= a.x + 1 - 1e-3 && x <= a.x + a.w - 1 + 1e-3 && y >= a.y + 1 - 1e-3 && y <= a.y + a.h - 1 + 1e-3; })));
    const apart = c.charts.every((a, i) => c.charts.every((b, j) => i >= j || a.x + a.w <= b.x || b.x + b.w <= a.x || a.y + a.h <= b.y || b.y + b.h <= a.y));
    report('light', 'lightmap: every triangle lies inside its chart, one gutter texel from the edge, and no two charts overlap', inside && apart && c.charts.reduce((n, a) => n + a.tris.length, 0) === surf.idx.length / 3, `${c.charts.length} charts, ${c.width}x${c.height}`);
    const form = { ...LIGHTMAP_FORMS.low, rays: 24 }, lamps = lampSamples(sheet.lamps);
    const a = buildLightmap(room, solid, surf, light, lamps, form), b = buildLightmap(room, solid, surf, light, lamps, form), dark = buildLightmap(room, solid, surf, light, [], form);
    const sum = (x) => x.data.reduce((n, v, i) => n + (i % 4 === 3 ? 0 : v), 0); // colour only
    const plan = buildWaterPlan(room, false), w = a.sampleWater(plan), at = new Map();
    let seam = 0, top = 0;
    for (let j = 0; j < plan.pos.length / 3; j++) { const k = `${plan.pos[j * 3].toFixed(2)},${plan.pos[j * 3 + 2].toFixed(2)}`, v = w[j * 4] + w[j * 4 + 1] + w[j * 4 + 2]; if (v === 0) continue; top = Math.max(top, v); if (at.has(k)) seam = Math.max(seam, Math.abs(at.get(k) - v)); else at.set(k, v); }
    report('light', 'lightmap: water vertices at one point get about the same light', w.every(Number.isFinite) && seam < 0.05 * top, `largest step ${seam.toFixed(4)} of brightest ${top.toFixed(3)}`);
    report('light', 'lightmap: the same input gives the same texture, and the lamps add light', a.data.every((v, i) => v === b.data[i]) && a.data.every(Number.isFinite) && sum(a) > sum(dark) * 1.2 && a.uv.every((v) => v >= 0 && v <= 1), `${sum(a).toFixed(1)} vs ${sum(dark).toFixed(1)}`);
  }],

  ['map-columns', (report) => {
    const light = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-lamps.json'), 'utf8'));
    // a faceted round column lies a few mm inside its true circle: its texels must not be dropped as "inside the column" (they stayed black)
    for (const shape of ['round', 'funnel']) {
      const json = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'lamp-light.room.json'), 'utf8'));
      Object.assign(json.objects.find((o) => o.type === 'column'), shape === 'funnel' ? { shape, baseSize: 0.6, topSize: 1.6 } : { shape });
      const cr = parseRoom(JSON.stringify(json)), cs = buildSurfaces(cr, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 });
      const lm = buildLightmap(cr, makeSolid(cr), cs, light, lampSamples(cr.lamps), { ...LIGHTMAP_FORMS.low, rays: 8 });
      let tris = 0, black = 0, got = 0;
      for (let t = 0; t < cs.idx.length / 3; t++) {
        if (cs.cls[cs.idx[t * 3]] !== FACE.column) continue;
        const [u, v] = [0, 1].map((q) => (lm.uv[t * 6 + q] + lm.uv[t * 6 + 2 + q] + lm.uv[t * 6 + 4 + q]) / 3);
        const k = Math.floor(v * lm.height) * lm.width + Math.floor(u * lm.width);
        const sum3 = lm.data[k * 4] + lm.data[k * 4 + 1] + lm.data[k * 4 + 2];
        tris++; got += sum3 / 3; if (!(sum3 > 0)) black++;
      }
      report('light', `lightmap: no triangle of a ${shape} column is left black, and the lamps light it`, black === 0 && light.ambientFloor > 0 && got / tris > 2 * light.ambientFloor, `${black} of ${tris} black, mean ${(got / tris).toFixed(3)}`);
    }
  }],

  ['map-floor', (report) => {
    const light = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-lamps.json'), 'utf8'));
    // the 1 cm step is for column faces only: floor under a 5 mm block stays covered (its texels must not climb on top of it into the lamp light)
    { const json = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'lamp-light.room.json'), 'utf8'));
      json.objects.push({ type: 'prop', kind: 'block', center: [5, 3], width: 3, depth: 3, height: 0.005 });
      const br = parseRoom(JSON.stringify(json)), bs = buildSurfaces(br, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 });
      const lm = buildLightmap(br, makeSolid(br), bs, light, lampSamples(br.lamps), { ...LIGHTMAP_FORMS.low, rays: 8 });
      let under = null;
      for (let t = 0; t < bs.idx.length / 3 && under === null; t++) {
        if (bs.cls[bs.idx[t * 3]] !== FACE.floor) continue;
        const [a, b, c] = [0, 1, 2].map((k) => { const v = bs.idx[t * 3 + k]; return [bs.pos[v * 3], bs.pos[v * 3 + 2]]; });
        const det = (b[0] - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (b[1] - a[1]);
        const w1 = ((5 - a[0]) * (c[1] - a[1]) - (c[0] - a[0]) * (3 - a[1])) / det, w2 = ((b[0] - a[0]) * (3 - a[1]) - (5 - a[0]) * (b[1] - a[1])) / det;
        if (w1 < 0 || w2 < 0 || w1 + w2 > 1) continue;
        const [u, v] = [0, 1].map((q) => (1 - w1 - w2) * lm.uv[t * 6 + q] + w1 * lm.uv[t * 6 + 2 + q] + w2 * lm.uv[t * 6 + 4 + q]);
        const k = Math.floor(v * lm.height) * lm.width + Math.floor(u * lm.width);
        under = lm.data[k * 4] + lm.data[k * 4 + 1] + lm.data[k * 4 + 2];
      }
      report('light', 'lightmap: floor under a 5 mm block gets no light', under === 0, `${under}`);
    }
  }],

  ['map-corners', async (report) => {
    { // synthetic meshes: covered corners, and slivers
      const cr = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-c.room.json'), 'utf8'));
      const dim = { ambientFloor: 0.2, skyStrength: 0, sunStrength: 0, sunColor: [0, 0, 0], skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], bounceFalloff: 3, bounceGain: 1 };
      const mesh = (verts, n, idx) => ({ pos: Float32Array.from(verts.flat()), nor: Float32Array.from(verts.flatMap(() => n)), col: new Float32Array(verts.length * 3).fill(0.5), idx: Uint32Array.from(idx), cls: new Uint8Array(verts.length).fill(FACE.wall) });
      // A B C is small and all three corners are covered; B A D has finer samples along its other edges
      const V = [[2, 2, 2], [2.2, 2.2, 2], [2, 2, 2.2], [2, 2, 0]], r = Math.SQRT1_2;
      const covered = (x, y, z) => V.slice(0, 3).some((v) => Math.hypot(x - v[0], y - v[1], z - v[2]) < 0.005);
      const args = [cr, covered, mesh(V, [r, -r, 0], [0, 1, 2, 1, 0, 3]), dim, [], { texel: 0.5, rays: 4, bounces: 1 }];
      const lm = buildLightmap(...args);
      // the panel bakes in slices: the same numbers as the straight run, and a cancel stops it
      const sliced = await buildLightmapAsync(() => false, ...args), stopped = await buildLightmapAsync(() => true, ...args);
      report('light', 'lightmap: the sliced bake gives the same light texture, and a cancel returns null', sliced.data.length === lm.data.length && sliced.data.every((v, i) => v === lm.data[i]) && stopped === null, `${sliced.data.findIndex((v, i) => v !== lm.data[i])} of ${lm.data.length}, ${sliced.data.length}`);
      const read = (u, v) => { const x = u * lm.width - 0.5, y = v * lm.height - 0.5, i = Math.floor(x), j = Math.floor(y); let s = 0; for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const w = (di ? x - i : 1 - x + i) * (dj ? y - j : 1 - y + j); if (w > 1e-9) s += w * lm.data[((j + dj) * lm.width + i + di) * 4]; } return s; };
      const uv = (t, k) => [lm.uv[t * 6 + k * 2], lm.uv[t * 6 + k * 2 + 1]];
      const got = [0.25, 0.5, 0.75].map((f) => [[uv(0, 0), uv(0, 1)], [uv(1, 1), uv(1, 0)]].map(([a, b]) => read(a[0] * (1 - f) + b[0] * f, a[1] * (1 - f) + b[1] * f)));
      report('light', 'lightmap: a visible edge between covered corners is lit the same on both triangles', got.every(([a, b]) => a > 0.19 && Math.abs(a - b) <= 0.01 * Math.max(a, b)), got.map((g) => g.map((v) => v.toFixed(3)).join('/')).join(' '));
      // 106 slivers, 20 m long and 14 mm wide: the cost of a chart must not grow with the square of the longest edge without limit
      const slivers = [];
      for (let k = 0; k < 106; k++) slivers.push([0, 0, k * 0.1], [20, 0, k * 0.1], [0, 0.014, k * 0.1 + 0.014]);
      let out = '';
      try {
        const big = buildLightmap(cr, () => false, mesh(slivers, [0, -r, r], slivers.map((_, i) => i)), dim, [], LIGHTMAP_FORMS.full);
        if (!big.data.every(Number.isFinite)) out = 'a value is not finite';
      } catch (e) { out = e.message; }
      report('light', 'lightmap: a mesh of long slivers stays inside both limits', out === '', out);
    }
  }],

  ['map-curves', (report) => {
    // curved surfaces: both sides of a shared edge read the same light (each triangle used to sample for itself: patches)
    for (const [id, classes] of [['wall-paths', ['wall']], ['component-gallery', ['column', 'ramp', 'soffit', 'spiralStair']]]) {
      const cr = parseRoom(fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8')), cs = buildSurfaces(cr, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 });
      const sky = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-sky.json'), 'utf8'));
      const lm = buildLightmap(cr, makeSolid(cr), cs, sky, lampSamples(cr.lamps), { ...LIGHTMAP_FORMS.low, rays: 24 });
      // what the GPU reads: linear filter between texel centres
      const read = (u, v) => { const x = u * lm.width - 0.5, y = v * lm.height - 0.5, i = Math.floor(x), j = Math.floor(y), s = [0, 0, 0]; for (const [di, dj] of [[0, 0], [1, 0], [0, 1], [1, 1]]) { const w = (di ? x - i : 1 - x + i) * (dj ? y - j : 1 - y + j), k = ((j + dj) * lm.width + i + di) * 4; if (w > 1e-9) for (let q = 0; q < 3; q++) s[q] += w * lm.data[k + q]; } return s; };
      const curved = (t) => ![0, 1, 2].some((a) => [0, 1, 2].every((k) => Math.abs(cs.nor[cs.idx[t * 3 + k] * 3 + a]) > 0.999));
      const edges = new Map(), steps = Object.fromEntries(classes.map((c) => [c, []]));
      for (let t = 0; t < cs.idx.length / 3; t++) {
        if (!curved(t)) continue;
        for (let e = 0; e < 3; e++) {
          const ends = [e, (e + 1) % 3].map((k) => { const v = cs.idx[t * 3 + k]; return { at: [0, 1, 2].map((a) => cs.pos[v * 3 + a].toFixed(4)).join(), n: [0, 1, 2].map((a) => cs.nor[v * 3 + a]), uv: [lm.uv[t * 6 + k * 2], lm.uv[t * 6 + k * 2 + 1]], cls: cs.cls[v] }; }).sort((p, q) => (p.at < q.at ? -1 : 1));
          const key = `${ends[0].at}|${ends[1].at}`, o = edges.get(key);
          if (!o) { edges.set(key, ends); continue; }
          const name = classes.find((c) => FACE[c] === ends[0].cls);
          if (!name || ends.some((p, i) => p.cls !== o[i].cls || p.n[0] * o[i].n[0] + p.n[1] * o[i].n[1] + p.n[2] * o[i].n[2] < 0.95)) continue; // a real corner may step
          for (let f = 1 / 16; f < 1; f += 1 / 16) {
            const [a, b] = [ends, o].map((q) => read(q[0].uv[0] * (1 - f) + q[1].uv[0] * f, q[0].uv[1] * (1 - f) + q[1].uv[1] * f));
            steps[name].push(Math.max(...[0, 1, 2].map((q) => Math.abs(a[q] - b[q]) / Math.max(a[q], b[q], 0.02))));
          }
        }
      }
      for (const c of classes) {
        const worst = steps[c].reduce((m, v) => Math.max(m, v), 0); // the largest, not a percentile: triangles of different sizes are the minority
        report('light', `lightmap: no light step across the edges of the curved ${c} triangles (${id})`, steps[c].length > 100 && worst <= 0.01, `largest ${(100 * worst).toFixed(1)}% of ${steps[c].length}`);
      }
    }
  }],

  ['live', async (report) => {
    // item 2 method 3: live lights only
    { const { fillLamps, ambientOf, liveWater } = await import('../js/kit/live-light.js');
      const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-c.room.json'), 'utf8'));
      const light = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-sky.json'), 'utf8'));
      const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 }), solid = makeSolid(room);
      const full = fillLamps(room, light), low = fillLamps(room, light, 'low'), sum = (l) => l.reduce((a, s) => a + s.strength, 0);
      report('light', 'live: one fill light per opening, fewer in the low form with the same total strength', full.length === 7 && low.length === 4 && Math.abs(sum(full) - sum(low)) < 1e-9 && fillLamps(room, { ...light, skyStrength: 0 }).length === 0, `${full.length} ${low.length} ${sum(full).toFixed(2)}`);
      { const sky = await (await import('../js/join-rooms.js')).loadSheetRoom({ room: 'join-hall' }, async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8'));
        const tops = fillLamps(sky, light);
        report('light', 'live: each ceiling opening cell gives one fill light at that cell', tops.length === sky.ceilingOpeningCells.size && tops.length === 4 && tops.every((s) => s.pos.every(Number.isFinite) && s.pos[1] === sky.ceiling - 0.05), JSON.stringify(tops.map((s) => s.pos))); }
      const a = ambientOf(room, surf, light, full), darker = ambientOf(room, surf, { ...light, bounceFalloff: 1 }, full);
      report('light', 'live: the ambient value is positive and a shorter bounceFalloff darkens it', a.every((v) => v > 0) && darker.every((v, i) => v < a[i]), `${a.map((v) => v.toFixed(4))} / ${darker.map((v) => v.toFixed(4))}`);
      const noSun = ambientOf(room, surf, { ...light, sunStrength: 0 }, full), sunOnly = ambientOf(room, surf, light, []);
      report('light', 'live: the sun through the openings counts in the ambient value', sunOnly.every((v) => v > 0) && noSun.every((v, i) => v < a[i]), `${sunOnly.map((v) => v.toFixed(4))}`);
      const plan = buildWaterPlan(room, false), w = liveWater(room, solid, surf, light, full, a)(plan);
      report('light', 'live: the water gets a light value per vertex, at least the ambient, and the sun gate 0 or 1', w.length === (plan.pos.length / 3) * 4 && w.every((v, i) => Number.isFinite(v) && (i % 4 === 3 ? v === 0 || v === 1 : v >= a[i % 4] - 1e-9)), `${w.length / 4} vertices`);
    }
  }],
];
