import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, buildWaterPlan, waterLevels } from '../js/geometry.js';
import { verticalBoundaryCrossing } from '../js/kit/indirect.js';
import { step, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, presets, FWD, near } from './fixtures.mjs';

// createWater runs in node with a stand-in renderer: the dark-test room's water, the light-test-sky light
async function makeWaterRig() {
  const THREE = await import('three');
  const { createWater } = await import('../js/kit/water.js'), { fillDefaults } = await import('../js/params.js');
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
  const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'dark-test.room.json'), 'utf8')), light = fillDefaults('light', read('looks/light/light-test-sky.json'));
  const plan = buildWaterPlan(room, true, room.waterLevel), preset = read('looks/water/env-haze.json');
  const make = (p, { localLight = null, waterPlan = plan } = {}) => createWater(room, waterPlan, p, light, { capabilities: { maxTextureSize: 4096 } }, new THREE.Vector2(64, 64), null, localLight).mesh;
  return { room, plan, preset, make };
}

export default [
  ['tint', async (report) => {
    const THREE = await import('three');
    const waterRig = await makeWaterRig();
    // ---- 29: deep water tint (item 22) ----
    const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('../js/params.js');
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    const eq = (a, b) => a.length === b.length && a.every((v, i) => near(v, b[i], 1e-6));
    // a small room: interior x 1..w-2, z 1..d-2; floor digits per row (one string per row)
    const mk = (floorRows, { waterLevel = 0.6, floorStep = 0.15, objects = [] } = {}) => {
      const w = floorRows[0].length, d = floorRows.length;
      const plan = Array.from({ length: d }, (_, z) => (z === 0 || z === d - 1) ? '#'.repeat(w) : '#' + '.'.repeat(w - 2) + '#');
      return parseRoom(JSON.stringify({ id: 'deep-test', unit: 1, ceiling: 4, waterLevel, floorStep, grids: { plan, floor: floorRows }, objects: [{ type: 'sun', dir: [0.8, -0.25, 0.35] }, { type: 'camera', name: 'main', pos: [1.5, 1.6, 1.5], look: [2.5, 1.6, 2.5] }, ...objects] }));
    };
    // depth of the quad of cell (cx, cz): the 4 values in the plan's vertex order (x0z0, x1z0, x0z1, x1z1); null when the cell has no water
    const quad = (plan, cx, cz) => { for (let v = 0; v < plan.pos.length / 3; v += 4) if (plan.pos[v * 3] === cx && plan.pos[v * 3 + 2] === cz) return plan.depth.slice(v, v + 4); return null; };

    { const pl = buildWaterPlan(mk(['00000', '00000', '00000', '00000', '00000']), true);
      report('deep', 'flat floor 0 under 0.6 m of water: 9 wet cells, 36 depths, all 0.6', pl.depth.length === 36 && pl.pos.length === 108 && pl.depth.every((v) => near(v, 0.6, 1e-9))); }
    { const pl = buildWaterPlan(mk(['000000', '000220', '000220', '000220', '000000'], { floorStep: 0.15 }), true);
      const a = quad(pl, 2, 2), b = quad(pl, 3, 2);
      report('deep', 'neighbour cells at 0 and 0.3 m: depths 0.6 and 0.3, and the shared edge has two depths (vertices are not merged)', !!a && !!b && eq(a, [0.6, 0.6, 0.6, 0.6]) && eq(b, [0.3, 0.3, 0.3, 0.3])); }
    { const pl = buildWaterPlan(mk(['00000', '00000', '00000', '00000', '00000'], { objects: [{ type: 'platform', x: [2, 2], z: [2, 2], top: 0.45 }] }), true);
      report('deep', 'a platform with top 0.45 m under 0.6 m of water: depth 0.15 at its four corners, 0.6 beside it', eq(quad(pl, 2, 2) || [], [0.15, 0.15, 0.15, 0.15]) && eq(quad(pl, 1, 1) || [], [0.6, 0.6, 0.6, 0.6])); }
    { const pl = buildWaterPlan(mk(['00000', '00000', '00000', '00000', '00000', '33333', '33333', '00000'].map((r, z) => z === 7 ? '00000' : r), { objects: [{ type: 'stairs', x: [1, 3], z: [2, 4], dir: 'S', from: 0, to: 0.45, steps: 3 }] }), true);
      report('deep', 'three stair treads from 0 to 0.45 m: depths 0.45, 0.3, 0.15; the high landing (0.45 m) 0.15; the low landing 0.6', eq(quad(pl, 2, 2) || [], [0.45, 0.45, 0.45, 0.45]) && eq(quad(pl, 2, 3) || [], [0.3, 0.3, 0.3, 0.3]) && eq(quad(pl, 2, 4) || [], [0.15, 0.15, 0.15, 0.15]) && eq(quad(pl, 2, 5) || [], [0.15, 0.15, 0.15, 0.15]) && eq(quad(pl, 2, 1) || [], [0.6, 0.6, 0.6, 0.6])); }
    for (const [dir, want] of [['E', [0.4, -0.4, 0.4, -0.4]], ['W', [-0.4, 0.4, -0.4, 0.4]], ['S', [0.4, 0.4, -0.4, -0.4]], ['N', [-0.4, -0.4, 0.4, 0.4]]]) {
      const pl = buildWaterPlan(mk(['00000', '00000', '00000', '00000', '00000'], { objects: [{ type: 'ramp', x: [2, 2], z: [2, 2], dir, from: 0.2, to: 1.0 }] }), true);
      report('deep', `a ramp ${dir} from 0.2 to 1.0 m that rises out of 0.6 m of water: signed corner depths ${JSON.stringify(want)} (the dry corners stay negative)`, eq(quad(pl, 2, 2) || [], want), JSON.stringify(quad(pl, 2, 2)));
    }
    { const dry = buildWaterPlan(mk(['00000', '00000', '00000', '00000', '00000'], { waterLevel: 0 }), true), high = buildWaterPlan(mk(['00000', '05550', '05550', '05550', '00000']), true);
      report('deep', 'a room without water has no vertices and an empty depth list; cells above the water get no quad', dry.pos.length === 0 && Array.isArray(dry.depth) && dry.depth.length === 0 && high.pos.length === 0 && high.depth.length === 0); }
    { const bad = [];
      for (const f of fs.readdirSync(path.join(here, 'rooms')).filter((n) => n.endsWith('.room.json'))) {
        const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', f), 'utf8')), off = buildWaterPlan(r), on = buildWaterPlan(r, true);
        if (Object.keys(off).join() !== 'pos,idx') bad.push(`${f}: off keys ${Object.keys(off)}`);
        if (JSON.stringify(off.pos) !== JSON.stringify(on.pos) || JSON.stringify(off.idx) !== JSON.stringify(on.idx)) bad.push(`${f}: pos or idx differ`);
        if (on.depth.length !== on.pos.length / 3 || !on.depth.every(Number.isFinite)) bad.push(`${f}: depth length or value`);
      }
      report('deep', 'every room file: the plan without depth is {pos, idx} only; with depth, pos and idx are the same and there is one finite depth per vertex', bad.length === 0, bad.join('; ')); }

    // parameters and presets
    const ent = (k) => P.water.find((e) => e.key === k);
    report('deep', 'water table: deepTint colour default [0.1,0.24,0.6]; deepStrength 0..1 default 0; deepDepth 0.1..10 default 2', !!ent('deepTint') && ent('deepTint').kind === 'colour' && JSON.stringify(ent('deepTint').default) === '[0.1,0.24,0.6]' && !!ent('deepStrength') && ent('deepStrength').min === 0 && ent('deepStrength').max === 1 && ent('deepStrength').default === 0 && !!ent('deepDepth') && ent('deepDepth').min === 0.1 && ent('deepDepth').max === 10 && ent('deepDepth').default === 2);
    { const presets = fs.readdirSync(path.join(here, 'looks', 'water')).filter((n) => n.endsWith('.json')).map((n) => readJson(`looks/water/${n}`)), omitted = presets.filter((p) => !Object.hasOwn(p, 'deepStrength'));
      report('deep', `every water preset without deepStrength (${omitted.length}) is filled with 0, so its picture is unchanged; a preset that sets it keeps its value`, omitted.length > 0 && omitted.every((p) => fill('water', p).deepStrength === 0) && fill('water', { deepStrength: 0.35 }).deepStrength === 0.35); }
    { const demo = readJson('looks/water/deep-demo.json'), eh = readJson('looks/water/env-haze.json'), rest = { ...demo }, base = { ...eh }; for (const k of ['deepTint', 'deepStrength', 'deepDepth']) { delete rest[k]; delete base[k]; }
      report('deep', 'deep-demo is valid and is env-haze plus deepTint, deepStrength 0.8, deepDepth 2', chk('water', demo).length === 0 && JSON.stringify(rest) === JSON.stringify(base) && demo.deepStrength === 0.8 && demo.deepDepth === 2 && JSON.stringify(demo.deepTint) === '[0.1,0.24,0.6]'); }
    for (const [key, lo, hi] of [['deepStrength', 0, 1], ['deepDepth', 0.1, 10]]) {
      const named = (v) => chk('water', { [key]: v }).some((m) => m.startsWith(key));
      report('deep', `${key}: ${lo} and ${hi} are valid; below, above, text, null, NaN and Infinity are rejected naming the key`, chk('water', { [key]: lo }).length === 0 && chk('water', { [key]: hi }).length === 0 && [lo - 0.01, hi + 0.01, String(hi), null, NaN, Infinity].every(named));
    }
    { const named = (v) => chk('water', { deepTint: v }).some((m) => m.startsWith('deepTint'));
      report('deep', 'deepTint: [0,1,0.5] is valid; 2 components, a text component, NaN, below 0 and above 1 are rejected naming the key', chk('water', { deepTint: [0, 1, 0.5] }).length === 0 && [[1, 1], [1, '1', 1], [NaN, 1, 1], [-0.01, 1, 1], [1, 1.01, 1], 'blue', null].every(named)); }

    // createWater: off = no define, no attribute, no uniforms; on = all of them; a plan without one finite depth per vertex is refused
    { const { room, plan, preset, make } = waterRig, KEYS = ['deepTint', 'deepStrength', 'deepDepth'], tint = [0.17, 0.42, 0.73];
      const on = { ...preset, deepTint: tint, deepStrength: 0.5, deepDepth: 3.7 };
      const flat = { pos: plan.pos, idx: plan.idx }, localLight = new Float32Array((plan.pos.length / 3) * 4), offs = [null, localLight].map((l) => make({ ...on, deepStrength: 0 }, { waterPlan: flat, localLight: l })), signed = { ...plan, depth: plan.depth.map((d, i) => (i < 4 ? -0.3 : d)) }, ons = [null, localLight].map((l) => make(on, { waterPlan: signed, localLight: l }));
      report('deep', 'createWater at deepStrength 0: no DEEP_TINT define, no aDepth attribute, no deep uniforms (with or without a local light), and a plan without depth is enough', offs.every((off) => !('DEEP_TINT' in (off.material.defines ?? {})) && !off.geometry.getAttribute('aDepth') && KEYS.every((k) => !(k in off.material.uniforms))));
      const lin = new THREE.Color().setRGB(...tint, THREE.SRGBColorSpace), good = (deep) => { const u = deep.material.uniforms, a = deep.geometry.getAttribute('aDepth');
      return deep.material.defines?.DEEP_TINT === 1 && !!a && a.count === plan.pos.length / 3 && signed.depth.every((d, i) => near(a.array[i], d, 1e-6)) && !!u.deepTint && eq(u.deepTint.value.toArray(), lin.toArray()) && u.deepStrength?.value === 0.5 && u.deepDepth?.value === 3.7; };
      report('deep', 'createWater above 0 (with or without a local light): DEEP_TINT, one aDepth per vertex with the signed plan depth, deepTint in linear colour, deepStrength and deepDepth as given', ons.every(good));
      const withDepth = (v) => ({ ...plan, depth: plan.depth.map((d, i) => (i === 0 ? v : d)) });
      const holed = plan.depth.slice(); delete holed[0];
      const bad = [{ ...plan, depth: holed }, { pos: plan.pos, idx: plan.idx }, { ...plan, depth: plan.depth.slice(1) }, withDepth(NaN), withDepth(null), withDepth('1'), withDepth(1e39)];
      const msgs = bad.map((waterPlan) => { try { make(on, { waterPlan }); return ''; } catch (e) { return e.message; } });
      report('deep', 'createWater refuses a missing, short, holed, NaN, null, text or too large depth with an error naming the room', msgs.every((m) => m.includes(`room "${room.id}"`) && m.includes('depth')), msgs.join(' | ')); }

    // the evidence room
    { const dg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'deep-gallery.room.json'), 'utf8')), gw = createWorld(dg), d = dg.cameras['deep-dry'], wt = dg.cameras['deep-wet'];
      const pl = buildWaterPlan(dg, true), mx = Math.max(...pl.depth);
      report('deep', 'deep gallery: water 2.4 m over a floor that steps from 0 to 2.7 m; the deepest water is 2.4 m and the shallowest wet row 0.3 m', dg.waterLevel === 2.4 && near(mx, 2.4, 1e-6) && near(Math.min(...pl.depth), 0.3, 1e-6));
      report('deep', 'deep gallery cameras: deep-dry stands 1.6 m above a dry 2.7 m floor, deep-wet 1.6 m above a 2.1 m floor in 0.3 m of water; neither is blocked and both heads are below the ceiling', !!d && !!wt && near(gw.groundHeight(d.pos[0], d.pos[2]), 2.7, 1e-6) && near(d.pos[1] - 2.7, 1.6, 1e-6) && near(gw.waterDepth(d.pos[0], d.pos[2]), 0, 1e-9) && near(gw.groundHeight(wt.pos[0], wt.pos[2]), 2.1, 1e-6) && near(wt.pos[1] - 2.1, 1.6, 1e-6) && near(gw.waterDepth(wt.pos[0], wt.pos[2]), 0.3, 1e-6) && !gw.blocked(d.pos[0], d.pos[2], 2.7, 0.25, 0.3, 1.6) && !gw.blocked(wt.pos[0], wt.pos[2], 2.1, 0.25, 0.3, 1.6) && d.pos[1] < dg.ceiling && wt.pos[1] < dg.ceiling);
      const a = readJson('sheets/deep-gallery.json'), b = readJson('sheets/deep-gallery-demo.json');
      report('deep', 'the two deep gallery sheets differ only by water: env-haze and deep-demo', a.water === 'env-haze' && b.water === 'deep-demo' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k === 'water' || a[k] === b[k])); }
  }],

  ['sun', async (report) => {
    const waterRig = await makeWaterRig();
    // ---- 31: sunlit water (sunScatter, floorPathCap; user 2026-12-10, docs/handoff/sunlit-water-2026-12-10.md) ----
    const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('../js/params.js');
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    const ent = (k) => P.water.find((e) => e.key === k);
    const SPEC = [['sunScatter', 0, 2, 0], ['floorPathCap', 1, 16, 16]];
    report('sunwater', 'water table: sunScatter 0..2 default 0; floorPathCap 1..16 default 16 (16 = off)', SPEC.every(([k, lo, hi, d]) => !!ent(k) && ent(k).kind === 'range' && ent(k).min === lo && ent(k).max === hi && ent(k).default === d));
    for (const [key, lo, hi] of SPEC) {
      const named = (v) => chk('water', { [key]: v }).some((m) => m.startsWith(key));
      report('sunwater', `${key}: ${lo} and ${hi} are valid; below, above, text, null, NaN and Infinity are rejected naming the key`, chk('water', { [key]: lo }).length === 0 && chk('water', { [key]: hi }).length === 0 && [lo - 0.01, hi + 0.01, String(hi), null, NaN, Infinity].every(named));
    }
    { const presets = fs.readdirSync(path.join(here, 'looks', 'water')).filter((n) => n.endsWith('.json')).map((n) => readJson(`looks/water/${n}`)), omitted = presets.filter((p) => !Object.hasOwn(p, 'sunScatter') && !Object.hasOwn(p, 'floorPathCap'));
      report('sunwater', `every water preset without the new keys (${omitted.length}) is filled with 0 and 16, so its picture is unchanged; a preset that sets them keeps its values`, omitted.length > 0 && omitted.every((p) => fill('water', p).sunScatter === 0 && fill('water', p).floorPathCap === 16) && fill('water', { sunScatter: 0.4, floorPathCap: 3 }).sunScatter === 0.4 && fill('water', { sunScatter: 0.4, floorPathCap: 3 }).floorPathCap === 3); }
    { const demo = readJson('looks/water/sunwater-demo.json'), eh = readJson('looks/water/env-haze.json'), rest = { ...demo }, base = { ...eh }; for (const k of ['sunScatter', 'floorPathCap']) { delete rest[k]; delete base[k]; }
      report('sunwater', 'sunwater-demo is valid and is env-haze plus sunScatter 0.25 and floorPathCap 2', chk('water', demo).length === 0 && JSON.stringify(rest) === JSON.stringify(base) && demo.sunScatter === 0.25 && demo.floorPathCap === 2); }
    { const a = readJson('sheets/dark-test-d3.json'), b = readJson('sheets/dark-test-d3-sunwater.json');
      report('sunwater', 'sheet dark-test-d3-sunwater differs from dark-test-d3 only by water: sunwater-demo', a.water === 'env-haze' && b.water === 'sunwater-demo' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k === 'water' || a[k] === b[k])); }
    { const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'dark-test.room.json'), 'utf8')), c = r.cameras['south-to-window'];
      report('sunwater', 'dark-test has the camera south-to-window at [4.5, 1.4, 12.5] looking at [3.5, 2.6, 0.5], with no -dry/-wet suffix (the gallery pairs ignore it)', !!c && JSON.stringify(c.pos) === '[4.5,1.4,12.5]' && JSON.stringify(c.look) === '[3.5,2.6,0.5]'); }
    { const { plan, preset, make } = waterRig, n = plan.pos.length / 3, localLight = Float32Array.from({ length: n * 4 }, () => 1), bare = { ...preset };
      delete bare.sunScatter; delete bare.floorPathCap;
      const without = make({ ...preset, sunScatter: 0.25, floorPathCap: 2 }).material.uniforms, set = make({ ...preset, sunScatter: 0.25, floorPathCap: 2 }, { localLight }).material.uniforms, unset = make(bare, { localLight }).material.uniforms;
      report('sunwater', 'createWater adds the sunScatter and floorPathCap uniforms only with a local light (values as given, 0 and 16 when the preset has none)', !('sunScatter' in without) && !('floorPathCap' in without) && set.sunScatter?.value === 0.25 && set.floorPathCap?.value === 2 && unset.sunScatter?.value === 0 && unset.floorPathCap?.value === 16); }
    { const { preset, make } = waterRig, bare = { ...preset }; for (const k of ['rippleAngle', 'rippleStretch', 'reflectionBlur']) delete bare[k];
      const u0 = make(bare).material.uniforms, u1 = make({ ...preset, rippleAngle: 90, rippleStretch: 3, reflectionBlur: 0.02 }).material.uniforms, f = fill('water', {});
      report('sunwater', 'ripple direction keys: rippleAngle 0, rippleStretch 1 and reflectionBlur 0 by default (the identity turn and no blur, so the picture is as before); a preset that sets them reaches the shader (angle in radians)', f.rippleAngle === 0 && f.rippleStretch === 1 && f.reflectionBlur === 0 && u0.rAngle.value === 0 && u0.rStretch.value === 1 && u0.reflBlur.value === 0 && Math.abs(u1.rAngle.value - Math.PI / 2) < 1e-12 && u1.rStretch.value === 3 && u1.reflBlur.value === 0.02); }
  }],

  ['distortion', async (report) => {
    const waterRig = await makeWaterRig();
    // ---- distortion distance falloff ----
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    const P = (await import('../js/params.js')).PARAMS, ent = P.water.find((e) => e.key === 'distortFalloff'), dEnt = P.water.find((e) => e.key === 'distort');
    const { checkPreset: chk, fillDefaults: fill } = await import('../js/params.js'), fillW = (p) => fill('water', p), chkW = (p) => chk('water', p);
    report('distfalloff', 'water table: distortFalloff is a range 0..1, step 0.01, default 0, group reflection, advanced; distort itself is unchanged (0..0.3, default 0.07)', !!ent && ent.kind === 'range' && ent.min === 0 && ent.max === 1 && ent.step === 0.01 && ent.default === 0 && ent.group === 'reflection' && ent.level === 'advanced' && !!dEnt && dEnt.min === 0 && dEnt.max === 0.3 && dEnt.default === 0.07);
    report('distfalloff', 'distortFalloff: 0 and 1 are valid; below, above, text, null, NaN and Infinity are rejected naming the key', chkW({ distortFalloff: 0 }).length === 0 && chkW({ distortFalloff: 1 }).length === 0 && [-0.01, 1.01, '1', null, NaN, Infinity].every((v) => chkW({ distortFalloff: v }).some((m) => m.startsWith('distortFalloff'))));
    { const presets = fs.readdirSync(path.join(here, 'looks', 'water')).filter((n) => n.endsWith('.json')).map((n) => readJson(`looks/water/${n}`)), omitted = presets.filter((p) => !Object.hasOwn(p, 'distortFalloff'));
      report('distfalloff', `every water preset without the key (${omitted.length}) is filled with 0, so its picture is unchanged; a preset that sets it keeps its value`, omitted.length > 0 && omitted.every((p) => fillW(p).distortFalloff === 0) && fillW({ distortFalloff: 0.25 }).distortFalloff === 0.25); }
    { const { preset, make } = waterRig, bare = { ...preset }; delete bare.distortFalloff;
      const got = [make(bare), make({ ...preset, distortFalloff: 0.25 })].map((m) => m.material.uniforms.distortFalloff?.value);
      report('distfalloff', 'createWater gives the distortFalloff uniform 0 without the key and the preset value with it', got[0] === 0 && got[1] === 0.25, `${got}`); }
  }],

  ['caustics', async (report) => {
    const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
    const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('../js/params.js');
    const { createCaustics, causticMean, causticPattern } = await import('../js/kit/caustics.js');
    const { ShaderChunk } = await import(new URL('../../tools/vendor/three-0.170.0.module.min.js', import.meta.url).href);
    const ent = (k) => P.water.find((e) => e.key === k);
    const SPEC = [['caustics', 0, 1, 0], ['causticScale', 0.2, 3, 0.9], ['causticSpeed', 0, 2, 0.35], ['causticFade', 0.2, 10, 2.5]];
    report('caustics', 'water table: caustics 0..1 default 0, causticScale 0.2..3 default 0.9, causticSpeed 0..2 default 0.35, causticFade 0.2..10 default 2.5', SPEC.every(([k, lo, hi, d]) => !!ent(k) && ent(k).kind === 'range' && ent(k).min === lo && ent(k).max === hi && ent(k).default === d));
    report('caustics', 'each key: its two ends are valid; below, above, text, null, NaN and Infinity are rejected naming the key', SPEC.every(([k, lo, hi]) => chk('water', { [k]: lo }).length === 0 && chk('water', { [k]: hi }).length === 0 && [lo - 0.01, hi + 0.01, String(hi), null, NaN, Infinity].every((v) => chk('water', { [k]: v }).some((m) => m.startsWith(k)))));
    { const presets = fs.readdirSync(path.join(here, 'looks', 'water')).filter((n) => n.endsWith('.json')).map((n) => readJson(`looks/water/${n}`)), omitted = presets.filter((p) => !Object.hasOwn(p, 'caustics'));
      report('caustics', `every water preset without the key (${omitted.length}) is filled with caustics 0 (off: the tile shader has no caustic code, the pictures are unchanged)`, omitted.length > 0 && omitted.every((p) => fill('water', p).caustics === 0)); }
    { const demo = readJson('looks/water/caustics-demo.json'), base = readJson('looks/water/h3-teal-light.json'), rest = { ...demo }; for (const k of ['caustics', 'causticScale', 'absorption', 'haze']) delete rest[k];
      const baseRest = { ...base }; delete baseRest.absorption; delete baseRest.haze;
      report('caustics', 'caustics-demo is valid and is h3-teal-light with caustics 1, causticScale 0.55, and clearer water (absorption 0.2, haze 0.05) so the floor shows', chk('water', demo).length === 0 && JSON.stringify(rest) === JSON.stringify(baseRest) && demo.caustics === 1 && demo.causticScale === 0.55 && demo.absorption === 0.2 && demo.haze === 0.05); }
    { const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'pool1.room.json'), 'utf8')), c = createCaustics(room);
      const on = { caustics: 0.8, causticScale: 0.5, causticSpeed: 0.3, causticFade: 2 }, off = { ...on, caustics: 0 };
      const t1 = c.set(off), t2 = c.set(on), t3 = c.set({ ...on, causticScale: 0.7 }), scale3 = c.uniforms.uCausticScale.value, t4 = c.set(off);
      report('caustics', 'set(): true only when caustics turns on or off; other values only change uniforms', t1 === false && t2 === true && t3 === false && t4 === true && scale3 === 0.7);
      c.set(on);
      const sh = { uniforms: {}, vertexShader: '#include <common>\n#include <begin_vertex>\n', fragmentShader: '#include <common>\n#include <lights_fragment_begin>\n' };
      c.patch(sh, ShaderChunk.lights_fragment_begin);
      const f = sh.fragmentShader, iDir = f.indexOf('NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )'), iMul = f.indexOf('directLight.color *= cK;'), iCall = f.indexOf('RE_Direct( directLight', iDir);
      report('caustics', 'patch(): the sun scale sits exactly once, inside the directional light loop, right before its RE_Direct; point and spot lights are untouched; the vertex shader passes the world position', f.split('directLight.color *= cK;').length === 2 && iDir > 0 && iMul > iDir && iCall > iMul && f.indexOf('NUM_POINT_LIGHTS > 0') < iDir && f.includes('float cK = causticK(vCWorld);') && sh.vertexShader.includes('vCWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;'));
      let threw = false; try { c.patch({ ...sh, fragmentShader: '' }, 'no lights here'); } catch { threw = true; }
      report('caustics', 'patch() throws when the directional light loop is not found (a three.js update must not drop the effect silently)', threw);
      const sunDir = room.sources.find((s) => s.type === 'sun').dir, l = Math.hypot(...sunDir), u = c.uniforms.uCausticSun.value;
      report('caustics', 'uniforms: water level from the room, sun direction normalised from the room sun, mean from causticMean()', c.uniforms.uCausticLevel.value === room.waterLevel && Math.abs(u.x - sunDir[0] / l) < 1e-12 && Math.abs(u.y - sunDir[1] / l) < 1e-12 && c.uniforms.uCausticMean.value === causticMean()); }
    { const M = causticMean(); let s = 0, n = 0, seed = 4242; const rnd = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
      for (let i = 0; i < 60000; i++) { s += causticPattern(rnd() * 300 + 700, rnd() * 300, rnd() * 80 + 5) / M; n++; }
      report('caustics', 'the pattern keeps the mean: c / mean(c) over an independent sample is within 3 % of 1, so k = mix(1, c/mean, a) keeps the sun light on average', Math.abs(s / n - 1) < 0.03, `ratio ${(s / n).toFixed(4)}`); }
  }],
  ['shaft', async (report) => {
    const { verticalBoundaryCrossing, buildLocalIndirect, makeRoomExit } = await import('../js/kit/indirect.js');
      const src = fs.readFileSync(path.join(here, 'rooms', 'pool-shaft.room.json'), 'utf8'), room = parseRoom(src), wd = createWorld(room);
      const hole = room.floorOpeningCells.get(11 * room.w + 21);
      report('shaft', 'a floor opening with depth has a bottom 4 m below the floor', hole?.bottomY === -4, String(hole?.bottomY));
      const bad = (change) => { const j = JSON.parse(src); change(j.objects.find((o) => o.depth !== undefined), j); try { parseRoom(JSON.stringify(j)); return ''; } catch (e) { return e.message; } };
      const errors = [bad((o) => { o.depth = 20.01; }), bad((o) => { o.depth = -1; }), bad((o, j) => { j.format = 1; })];
      report('shaft', 'depth is refused above 20 m, when not positive and in format 1', /at most 20/.test(errors[0]) && /depth/.test(errors[1]) && /format 2/.test(errors[2]), errors.join(' | ').slice(0, 220));
      { // a ceiling hole with depth is a light well (user, 2026-12-13): walls from the ceiling up to ceiling + depth on the hole's edges, none without depth
        const well = (depth) => { const j = JSON.parse(src); const o = j.objects.find((q) => q.depth !== undefined); o.surface = 'ceiling'; o.x = [12, 12]; if (depth === null) delete o.depth; else o.depth = depth; return parseRoom(JSON.stringify(j)); };
        const deep = well(0.8), flat = well(null), cell = [...deep.ceilingOpeningCells.values()][0];
        const above = (r) => { const p = buildSurfaces(r, { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 }).pos; let n = 0; for (let i = 1; i < p.length; i += 3) if (p[i] > r.ceiling + 1e-6) n++; return n; };
        report('shaft', 'a ceiling hole with depth 0.8 m has its top at ceiling + 0.8 and wall vertices above the ceiling; without depth it has none', cell?.topY === deep.ceiling + 0.8 && above(deep) > 0 && above(flat) === 0, `topY ${cell?.topY}, above ${above(deep)} / ${above(flat)}`);
        const exit = makeRoomExit(deep), mid = [(cell.bounds.x0 + cell.bounds.x1) / 2, deep.ceiling + 0.4, (cell.bounds.z0 + cell.bounds.z1) / 2], up = exit(mid, [0, 1, 0]);
        report('shaft', 'a ray straight up from inside the light well leaves at the well top as sky (the room box reaches the well top)', up.sky === true && Math.abs(up.t - 0.4) < 1e-9, JSON.stringify(up));
        // a plain skylight in a room that also has a deeper well: a slanted ray through it is sky where it crosses the ceiling, not judged at the well top (cold review 2026-12-13)
        const plain = [...deep.ceilingOpeningCells.values()].find((q) => q.topY === undefined), slant = plain && exit([plain.bounds.x1 - 0.5, deep.ceiling - 0.1, (plain.bounds.z0 + plain.bounds.z1) / 2], [Math.SQRT1_2, Math.SQRT1_2, 0]);
        report('shaft', 'beside a deeper well, a slanted ray through a plain skylight is sky where it crosses the ceiling', !!plain && slant.sky === true && Math.abs(slant.t - 0.1 * Math.SQRT2) < 1e-9, JSON.stringify(slant));
      }
      const solid = makeSolid(room);
      report('shaft', 'inside the shaft it is empty down to the bottom and solid below, and solid beside it below the floor', !solid(10.5, -3.9, 5.5) && solid(10.5, -4.1, 5.5) && solid(9.5, -1, 5.5));
      report('shaft', 'a ray into the shaft does not end in a void at the floor plane', verticalBoundaryCrossing(room, [10.5, 0.2, 5.5], [10.5, -0.2, 5.5]) === null && makeRoomExit(room)([10.5, -2, 5.5], [0, -1, 0]).t === 2);
  }],

  ['shaft-mesh', async (report) => {
    const src = fs.readFileSync(path.join(here, 'rooms', 'pool-shaft.room.json'), 'utf8'), room = parseRoom(src), wd = createWorld(room);
    const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 });
    const verts = Array.from({ length: surf.pos.length / 3 }, (_, i) => [surf.pos[i * 3], surf.pos[i * 3 + 1], surf.pos[i * 3 + 2], surf.nor[i * 3 + 1], i]);
    const bottom = verts.filter((v) => Math.abs(v[1] + 4) < 1e-6 && v[3] > 0.9);
    report('shaft', 'the geometry has a bottom face at the bottom and walls down to it', bottom.length >= 4 && verts.every((v) => v[1] >= -4 - 1e-6), `${bottom.length} bottom vertices`);
    const { applyFinishes } = await import('../js/finishes.js');
    const fin = applyFinishes(room, surf, JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'pool-coping.json'), 'utf8')));
    const named = fin.finish.map((name, i) => [name, fin.pos[i * 3], fin.pos[i * 3 + 1], fin.pos[i * 3 + 2]]).filter((v) => v[0] === 'border');
    report('shaft', 'the rim copes the pool and the shaft edge, not the shaft bottom', named.some((v) => Math.abs(v[1] - 10) < 1e-6 && v[2] === 0) && named.every((v) => v[2] > -0.1), `${named.length} rim vertices, lowest ${Math.min(...named.map((v) => v[2]))}`);
  }],

  ['shaft-light', async (report) => {
    const { verticalBoundaryCrossing, buildLocalIndirect, makeRoomExit } = await import('../js/kit/indirect.js');
      const src = fs.readFileSync(path.join(here, 'rooms', 'pool-shaft.room.json'), 'utf8'), room = parseRoom(src), wd = createWorld(room);
      const solid = makeSolid(room);
      const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 });
      const verts = Array.from({ length: surf.pos.length / 3 }, (_, i) => [surf.pos[i * 3], surf.pos[i * 3 + 1], surf.pos[i * 3 + 2], surf.nor[i * 3 + 1], i]);
      const bottom = verts.filter((v) => Math.abs(v[1] + 4) < 1e-6 && v[3] > 0.9);
      const lit = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-sky.json'), 'utf8'));
      const ind = buildLocalIndirect(room, solid, surf, lit, { floor: [0.5, 0.5, 0.5] });
      const value = (v) => ind.indirect[v[4] * 3] + ind.indirect[v[4] * 3 + 1] + ind.indirect[v[4] * 3 + 2];
      report('shaft', 'the shaft bottom below the floor gets bounced light', bottom.length > 0 && bottom.every((v) => Number.isFinite(value(v))) && bottom.some((v) => value(v) > 3 * lit.ambientFloor + 1e-5), bottom.slice(0, 3).map((v) => value(v).toFixed(5)).join());
  }],

  ['shaft-water', (report) => {
    const src = fs.readFileSync(path.join(here, 'rooms', 'pool-shaft.room.json'), 'utf8'), room = parseRoom(src), wd = createWorld(room);
    const plan = buildWaterPlan(room, true, 0.4);
    const over = Array.from({ length: plan.pos.length / 3 }, (_, i) => i).filter((i) => plan.pos[i * 3] >= 10 && plan.pos[i * 3] <= 11 && plan.pos[i * 3 + 2] >= 5 && plan.pos[i * 3 + 2] <= 6);
    report('shaft', 'the water covers the shaft and its depth reaches the bottom (level - bottom)', over.some((i) => Math.abs(plan.depth[i] - 4.4) < 1e-6), `${Math.max(...over.map((i) => plan.depth[i]))}`);
    const deckLevels = waterLevels(room).flatMap((level) => { const p = buildWaterPlan(room, false, level); return Array.from({ length: p.pos.length / 12 }, (_, q) => [Math.floor((p.pos[q * 12] + p.pos[q * 12 + 3]) / 2 / room.unit), Math.floor((p.pos[q * 12 + 2] + p.pos[q * 12 + 8]) / 2 / room.unit)]); });
    report('shaft', 'the water does not cover the deck', deckLevels.length > 0 && deckLevels.every(([x, z]) => wd.cellHeight(x, z, (x + 0.5) * room.unit, (z + 0.5) * room.unit) < 0.4), `${deckLevels.length} cells`);
  }],

  ['shaft-walk', (report) => {
    const src = fs.readFileSync(path.join(here, 'rooms', 'pool-shaft.room.json'), 'utf8'), room = parseRoom(src), wd = createWorld(room);
    const feel = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', 'mid.json'), 'utf8'));
    const go = (s, x, z) => { for (let i = 0; i < 12 * 120 && Math.hypot(x - s.x, z - s.z) > 0.2; i++) s = step({ ...s, yaw: Math.atan2(s.x - x, s.z - z) }, FWD, feel, wd, FIXED_DT); return s; };
    const at = (x, z) => initialState(wd, x, z, wd.groundHeight(x, z) + feel.eyeHeight, 0, 0);
    const deck = at(5, 8.5), down = go(deck, 5, 4.5), up = go(down, 5, 8.5);
    report('shaft', 'a body walks dry from the deck down the stairs into the sunken pool and back up', deck.waterDepth === 0 && Math.abs(down.waterDepth - 0.45) < 0.01 && down.eye > 0.45 && up.waterDepth === 0 && Math.abs(up.y - 0.6) < 1e-6, `${down.waterDepth.toFixed(2)} at ${down.x.toFixed(2)}, ${down.z.toFixed(2)}; back ${up.y.toFixed(2)}`);
    const edge = go(at(9, 5.5), 10.5, 5.5);
    report('shaft', 'a body cannot enter the shaft', edge.x < 10, edge.x.toFixed(2));
  }],

  ['bodies', (report) => {
    // item 4: water bodies (format 2)
    { const r = parseRoom(JSON.stringify({ id: 'f32', unit: 1, ceiling: 4, waterLevel: 0.7, grids: { plan: ['###', '#.#', '###'], floor: ['000', '010', '000'] }, floorStep: 0.7, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1.5, 1.6, 1.2], look: [1.5, 1.6, 1.8] }] }));
      report('water', 'format 1: a floor stored a hair under the level (Float32) still has its water quad, as before item 4', buildWaterPlan(r).pos.length === 12, `${buildWaterPlan(r).pos.length / 12} quads`); }
    { const base = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'two-pools.room.json'), 'utf8'));
      const load = (f) => { const j = JSON.parse(JSON.stringify(base)); f?.(j); try { return { room: parseRoom(JSON.stringify(j)), msg: '' }; } catch (e) { return { room: null, msg: e.message }; } };
      const r = load().room, w = createWorld(r), pa = buildWaterPlan(r, true, 0.3), pb = buildWaterPlan(r, true, 1.1);
      report('water', 'two bodies: levels 0.3 and 1.1, each plan holds only its own 16 cells at its level, with their depths', JSON.stringify(waterLevels(r)) === '[0.3,1.1]' && pa.pos.length === 16 * 12 && pb.pos.length === 16 * 12 && pa.pos.every((v, i) => i % 3 !== 1 || v === 0.3) && pb.pos.every((v, i) => i % 3 !== 1 || v === 1.1) && near(Math.max(...pa.depth), 0.3, 1e-6) && near(Math.max(...pb.depth), 0.95, 1e-6), `${waterLevels(r)} ${pa.pos.length / 12} ${pb.pos.length / 12}`);
      report('water', 'walking: the depth is that of the pool under the feet, none on the deck, none outside the plan', near(w.waterDepth(2.5, 1.5), 0.3, 1e-6) && near(w.waterDepth(8.5, 1.5), 0.95, 1e-6) && w.waterDepth(3.5, 3.5) === 0 && w.waterDepth(-5, -5) === 0 && near(initialState(w, 8.5, 1.5, 1.75, 0, 0).waterDepth, 0.95, 1e-6), `${w.waterDepth(2.5, 1.5)} ${w.waterDepth(8.5, 1.5)}`);
      const errs = [
        [(j) => { j.format = 1; delete j.objects; j.objects = base.objects.filter((o) => o.type !== 'water'); }, /grid "water" needs format 2/],
        [(j) => { j.objects.push({ type: 'water', id: 'b', level: 0.5 }); }, /used twice/],
        [(j) => { j.objects.push({ type: 'water', id: 'ab', level: 0.5 }); }, /one letter/],
        [(j) => { j.grids.water[1] = '.aaaa..cccc.'; }, /letter "c" has no object/],
        [(j) => { j.grids.water.pop(); }, /grid "water" must have/],
        [(j) => { j.grids.floor[1] = '800000001118'; j.grids.water[1] = '.aaaabbbbbb.'; j.grids.plan[1] = '#..........#'; }, /bodies "a" and "b"/],
      ].map(([f, re]) => { const m = load(f).msg; return re.test(m) ? null : `${re} <- ${m}`; }).filter(Boolean);
      report('water', 'bodies: format 1, a doubled or long id, a letter without object, a short grid and two levels side by side without a wall are errors', errs.length === 0, errs.join('; '));
      // window openings: water inside a niche between sill and head
      const win = (sill, head) => load((j) => { j.objects.push({ type: 'windowRow', cell: [1, 0], side: 'S', mode: 'niche', count: 1, width: 2, sill, head, depth: 0.5 }); });
      const half = win(0.15, 0.9), high = win(0.6, 0.9), under = win(0.1, 0.2);
      const ap = (x) => x.room?.windowApertures[0], quads = (x) => (x.room ? buildWaterPlan(x.room, true, 0.3).pos.length / 12 - 16 : null);
      report('water', 'window niche: water inside only when the level is between sill and head (none above the sill, none when the opening is under water)', !!ap(half)?.water && ap(half).water.level === 0.3 && quads(half) > 0 && !!high.room && ap(high).water === null && quads(high) === 0 && !!under.room && ap(under).water === null && quads(under) === 0, `${half.msg}|${high.msg}|${under.msg}|${quads(half)} ${quads(high)} ${quads(under)}`);
      const uw = (x, z, eyeAbove) => initialState(w, x, z, w.groundHeight(x, z) + eyeAbove, 0, 0).underwater;
      report('water', 'underwater is judged by the pool under the eye: in the high pool at 0.9 m yes, in the low one and on a dry floor no', uw(8.5, 1.5, 0.75) === true && uw(2.5, 1.5, 0.75) === false && uw(3.5, 3.5, 0.1) === false, `${uw(8.5, 1.5, 0.75)} ${uw(2.5, 1.5, 0.75)} ${uw(3.5, 3.5, 0.1)}`);
      for (const [label, sill, head] of [['partly', 0.15, 0.9], ['fully', 0.1, 0.2]]) { const x = win(sill, head).room, s = x && buildSurfaces(x, { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.25 }); let n = 0; for (let t = 0; s && t < s.idx.length; t += 3) { const i = [s.idx[t], s.idx[t + 1], s.idx[t + 2]], c = [0, 1, 2].map((k) => i.reduce((a, v) => a + s.pos[3 * v + k], 0) / 3); if (c[2] < 0.999 && c[1] < Math.min(0.3, head) - 1e-3 && i.every((v) => s.finish[v] === 'pool')) n++; } report('water', `window niche ${label} under water: its submerged faces take the pool finish`, n > 0, `${n} triangles`); }
      report('water', 'two-pool room: every wet face carries the level of its own pool, dry faces none', (() => { const s = buildSurfaces(r, { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.25 }); const lv = new Set(s.water); const wrong = s.water.filter((l, i) => l > -1000 && (s.pos[3 * i] < 5.001 ? l !== 0.3 : s.pos[3 * i] > 6.999 ? l !== 1.1 : false)).length; return lv.size === 3 && wrong === 0; })(), '');
    }
  }],
];
