import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { buildSurfaces, makeSolid, buildWaterPlan, waterLevels } from '../js/geometry.js';
import { here, near } from './fixtures.mjs';
import { lampSamples, lampIrradiance } from '../js/kit/lamp-math.js';
import { buildLocalIndirect } from '../js/kit/indirect.js';
import { fillDefaults } from '../js/params.js';

let scene, split;
function lampScene() {
  if (!scene) {
    const parsed = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-a.room.json'), 'utf8'));
    const mat = { tileSize: 0.3, wall: [0.5, 0.5, 0.5], floor: [0.4, 0.4, 0.4], ceiling: [0.6, 0.6, 0.6], groutWidth: 0.01, groutColor: [0.1, 0.1, 0.1], componentFinish: {}, finishes: {} };
    const surf = buildSurfaces(parsed, mat), solid = makeSolid(parsed);
    const light = fillDefaults('light', JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-lamps.json'), 'utf8')));
    const lamp = { type: 'point', pos: [2, 2, 2], colour: [1, 1, 1], strength: 6, range: 8 };
    const samples = lampSamples([lamp]);
    scene = { parsed, solid, surf, light, mat, samples };
  }
  return scene;
}

function splitLighting() {
  if (!split) {
    const { parsed, solid, surf, light, mat, samples } = lampScene();
    const one = buildLocalIndirect(parsed, solid, surf, light, mat, samples, samples), none = buildLocalIndirect(parsed, solid, surf, light, mat, samples);
    split = { one, none };
  }
  return split;
}

export default [
  ['lamp-math', async (report) => {
    // item 2 (light test): local lamps
    { const { checkLamps, lampSamples, lampIrradiance } = await import('../js/kit/lamp-math.js');
      const rect = { type: 'rect', pos: [0, 3, 0], dir: [0, -1, 0], size: [1, 0.6], colour: [1, 1, 1], strength: 8, range: 9 };
      const msg = (l) => { try { checkLamps(l); return ''; } catch (e) { return e.message; } };
      const bad = [msg([]), msg([{ ...rect, strength: 0 }]), msg([{ ...rect, dir: [0, 0, 0] }]), msg([{ ...rect, type: 'spot' }])];
      report('light', 'lamps: a bad list is an error naming "lamps"', msg([rect]) === '' && bad.every((x) => /"lamps"/.test(x)), bad.join(' | '));
      const full = lampSamples([rect]), low = lampSamples([rect], 'low');
      report('light', 'lamps: a rect lamp is 4 samples (1 in the low form) with the same total strength', full.length === 4 && low.length === 1 && Math.abs(full.reduce((a, q) => a + q.strength, 0) - low[0].strength) < 1e-9, `${full.length} ${low.length}`);
      const up = [0, 1, 0], near = lampIrradiance([0, 2, 0], up, full)[0], far = lampIrradiance([0, 0, 0], up, full)[0];
      report('light', 'lamps: irradiance falls with distance, is one-sided, stops at the range and when blocked', near > far && far > 0 && lampIrradiance([0, 5, 0], [0, -1, 0], full)[0] === 0 && lampIrradiance([0, -20, 0], up, full)[0] === 0 && lampIrradiance([0, 0, 0], up, full, () => false)[0] === 0, `${near} ${far}`);
    }
  }],

  ['lamp-parser', async (report) => {
    // item 25 (first part): lamps in the room file
    const { mergeLamps, MAX_LAMPS } = await import('../js/kit/lamp-math.js');
    const { joinRooms } = await import('../js/join-rooms.js');
    const src = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'finish-demo.room.json'), 'utf8'));
    const rect = { type: 'lamp', kind: 'rect', pos: [2, 3, 2], colour: [1, 0.9, 0.7], strength: 9, range: 9, dir: [0, -1, 0], size: [1, 0.6] };
    const point = { type: 'lamp', kind: 'point', pos: [3, 2, 3], colour: [1, 0, 0], strength: 1, range: 4 };
    const parse = (objects, edit) => { const r = JSON.parse(JSON.stringify(src)); r.objects.push(...objects); edit?.(r); return parseRoom(JSON.stringify(r)); };
    const msg = (o, edit) => { try { parse([o], edit); return ''; } catch (e) { return e.message; } };
    const bad = [{ ...rect, kind: 'disc' }, { ...rect, pos: [1, 2] }, { ...rect, colour: [2, 0, 0] }, { ...rect, strength: 1001 }, { ...rect, range: 101 }, { ...rect, dir: [0, 0, 0] }, { ...rect, dir: undefined }, { ...rect, size: [1] }, { ...rect, size: [1, 21] }, { ...rect, glow: 21 }, { ...rect, glow: -1 }, { ...rect, lights: 1 }, { ...point, dir: [0, -1, 0] }, { ...point, size: [0.1, 0.1] }, { ...point, size: [1, 1, 1] }];
    const quiet = bad.filter((o) => !/object \d+/.test(msg(o)));
    report('lamp', 'every bad lamp is an error that names the object', quiet.length === 0 && msg(rect) === '' && msg(point) === '', quiet.map((o) => JSON.stringify(o)).join(' '));
    report('lamp', 'a lamp needs format 2', msg(rect, (r) => { delete r.format; r.objects = r.objects.filter((o) => !['finish', 'band', 'rim'].includes(o.type)); }).includes('needs format 2'), '');
    const none = parse([]), two = parse([rect, point]);
    report('lamp', 'no lamp gives an empty list; a point without a size is 0.1 m; glow 2.5 and lights true by default', Array.isArray(none.lamps) && none.lamps.length === 0 && two.lamps[1].size[0] === 0.1 && two.lamps[0].glow === 2.5 && two.lamps[0].lights === true && two.lamps[0].type === 'rect' && !('dir' in two.lamps[1]), JSON.stringify(two.lamps[1]));
    const sheetPoint = { type: 'point', pos: [1, 1, 1], colour: [1, 1, 1], strength: 1, range: 3, size: [0.14, 0.14] };
    const sixteen = Array(MAX_LAMPS - two.lamps.length).fill(sheetPoint);
    let over = '';
    try { mergeLamps([...sixteen, sheetPoint], two.lamps); } catch (e) { over = e.message; }
    report('lamp', 'sheet and room lamps join up to 16; 17 is an error with both counts; a sheet point lamp keeps its two sizes', mergeLamps(sixteen, two.lamps).length === MAX_LAMPS && over.includes('15 in the sheet') && over.includes('2 in the room') && mergeLamps([sheetPoint])[0].size.length === 2, over);
    const sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'joined-demo.json'), 'utf8'));
    const texts = sheet.assembly.rooms.map((r) => ({ id: r.id, text: fs.readFileSync(path.join(here, 'rooms', `${r.room}.room.json`), 'utf8') }));
    const last = JSON.parse(texts.at(-1).text), eye = last.objects.find((o) => o.type === 'camera' && o.name === 'main');
    last.objects.push({ ...point, pos: eye.pos });
    texts.at(-1).text = JSON.stringify(last);
    const joined = parseRoom(joinRooms('j', texts, sheet.assembly.connections));
    const moved = joined.cameras[`${texts.at(-1).id}-main`].pos;
    report('lamp', 'a joined room moves its lamps with it', joined.lamps.length === 1 && joined.lamps[0].pos.every((v, i) => Math.abs(v - moved[i]) < 1e-9) && Math.abs(moved[0] - eye.pos[0]) + Math.abs(moved[2] - eye.pos[2]) > 1, `${joined.lamps[0]?.pos} ${moved}`);
    const half = (port, more) => JSON.stringify({ id: `half-${port.wall}`, format: 2, unit: 0.5, ceiling: 3, grids: { plan: ['########', '#......#', '#......#', '#......#', '#......#', '########'] }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [2, 1.6, 1.5], look: [3, 1.6, 1.5] }, { type: 'port', name: 'p', from: 2, to: 4, height: 2, ...port }, ...more] });
    const small = parseRoom(joinRooms('h', [{ id: 'a', text: half({ wall: 'E' }, []) }, { id: 'b', text: half({ wall: 'W' }, [{ ...point, pos: [1, 2, 1] }]) }], [['a.p', 'b.p']]));
    report('lamp', 'with a cell of 0.5 m the lamp moves 8 cells by 4 m, not 8 m, and keeps its height', JSON.stringify(small.lamps[0].pos) === '[5,2,1]', JSON.stringify(small.lamps[0].pos));
    const gallery = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'lamp-gallery.room.json'), 'utf8'));
    report('lamp', 'the show room has two panels that light and one red dot that does not', gallery.lamps.filter((l) => l.lights && l.type === 'rect').length === 2 && gallery.lamps.filter((l) => !l.lights).length === 1, '');
  }],

  ['lamp-split', async (report) => {
    const { splitLamps, effectiveLamps, lampSamples, lampIrradiance, LAMP_SHADOWS, MAX_SHADOW_PIXELS } = await import('../js/kit/lamp-math.js');
    const rect = (strength, n = 0) => ({ type: 'rect', pos: [n, 4, 2], dir: [0, -2, 0], size: [1.2, 0.8], colour: [1, 0.5, 0.25], strength, range: 9, glow: 2, lights: true });
    const point = (strength) => ({ type: 'point', pos: [2, 2, 2], colour: [1, 1, 1], strength, range: 4, size: [0.1], glow: 2, lights: true });
    const free = { freeUnits: 32, maxTextureSize: 16384, shadowSize: 512 };
    const four = [rect(1, 0), rect(5, 1), rect(3, 2), rect(4, 3), rect(2, 4)];
    const a = splitLamps(four, free);
    report('lamp2', 'the 4 strongest of 5 rect lamps cast shadows (16 samples), the weakest is per vertex, both lists keep the input order', a.shadowed.map((l) => l.strength).join() === '5,3,4,2' && a.perVertex.map((l) => l.strength).join() === '1' && a.units === 16 && a.pixels === 16 * 512 * 512, `${a.shadowed.map((l) => l.strength)} ${a.units}`);
    const equal = [point(2), point(2), point(2), point(2), point(2)];
    const tie = splitLamps(equal, free);
    report('lamp2', 'of five equal lamps the first four are the shadowed ones', tie.shadowed.every((l, i) => l === equal[i]) && tie.perVertex[0] === equal[4], '');
    report('lamp2', 'equal strengths are taken in the input order; low takes at most 1; 16 lamps give 4', tie.perVertex.length === 1 && tie.units === 4 && splitLamps(four, { ...free, quality: 'low' }).shadowed.length === LAMP_SHADOWS.low && splitLamps(four, { ...free, quality: 'low' }).units === 1 && splitLamps(Array.from({ length: 16 }, () => point(1)), free).shadowed.length === 4, `${tie.units}`);
    const few = splitLamps([rect(9), point(3), rect(2), point(1)], { ...free, freeUnits: 5 });
    report('lamp2', 'a rect is never partly shadowed: with 5 free units the first rect and a point fit, the second rect goes whole to the per-vertex list', few.shadowed.map((l) => l.strength).join() === '9,3' && few.perVertex.map((l) => l.strength).join() === '2,1' && few.units === 5 && splitLamps(four, { ...free, freeUnits: 0 }).shadowed.length === 0, `${few.units}`);
    const big = splitLamps([point(2), rect(1)], { ...free, maxTextureSize: 4096, shadowSize: 2048 });
    const budget = splitLamps([rect(2), rect(1), point(1)], { ...free, shadowSize: 1024 });
    report('lamp2', 'atlas limits: a point atlas wider than the maximum is skipped, and all shadow pixels stay within the budget', big.shadowed.map((l) => l.type).join() === 'rect' && budget.pixels <= MAX_SHADOW_PIXELS && budget.shadowed.length === 3 && splitLamps([rect(1), rect(1), rect(1)], { ...free, shadowSize: 2048 }).shadowed.length === 1, `${big.units} ${budget.pixels}`);
    const base = [rect(3), point(1)];
    const gains = [1, 2, 0, 1].map((g) => effectiveLamps(base, g).map((l) => l.strength).join());
    report('lamp2', 'lamp gain 1, 2, 0, 1 is derived from the unchanged list each time', gains.join('|') === '3,1|6,2||3,1' && base[0].strength === 3, gains.join('|'));
  }],

  ['lamp-direct', async (report) => {
    const { parsed, solid, surf, light, mat, samples } = lampScene();
    const { one, none } = splitLighting();
    const { createSurfaceTracer } = await import('../js/kit/surface-trace.js');
    const tracer = createSurfaceTracer(surf), seen = (p, d, r) => tracer.trace(p, d, r - 1e-3) === null;
    let best = 0;
    for (let v = 1; v < surf.pos.length / 3; v++) if (one.lampDirect[v * 3] > one.lampDirect[best * 3]) best = v;
    const nm = [0, 1, 2].map((k) => surf.nor[best * 3 + k]), want = lampIrradiance([0, 1, 2].map((k) => surf.pos[best * 3 + k] + nm[k] * 1e-3), nm, samples, seen)[0] / Math.PI;
    report('lamp2', 'the per-vertex direct light is the visible lamp irradiance / pi, and is not part of the gathered light', want > 0 && Math.abs(one.lampDirect[best * 3] - want) < 1e-6 && none.lampDirect === null && one.indirect.every((x, i) => x === none.indirect[i]), `${one.lampDirect[best * 3]} ${want}`);
    const other = buildLocalIndirect(parsed, solid, surf, { ...light, bounceGain: light.bounceGain * 2, bounceFalloff: light.bounceFalloff * 2 }, mat, samples, samples);
    report('lamp2', 'bounce gain and half-distance change the gathered light but not the per-vertex direct light', other.lampDirect.every((x, i) => x === one.lampDirect[i]) && other.indirect.some((x, i) => x !== one.indirect[i]), '');
  }],

  ['lamp-water', (report) => {
    const { parsed } = lampScene();
    const { one, none } = splitLighting();
    const plan = buildWaterPlan(parsed, false, waterLevels(parsed)[0]);
    const wetOne = one.sampleWater(plan), wetNone = none.sampleWater(plan); // once each: a call solves the whole water surface
    const want = plan.pos.length / 3 * 4; // RGBA per water vertex
    report('lamp2', 'the water gets the same lamp light whatever the split', want > 0 && wetOne.length === want && wetNone.length === want && wetOne.every((x, i) => x === wetNone[i]), `${wetOne.length} ${wetNone.length} of ${want}`);
  }],

  ['lamp-map', async (report) => {
    const { buildLightmap, checkHalfRange, LIGHTMAP_FORMS } = await import('../js/kit/lightmap.js');
    const { parsed, solid, surf, light, samples } = lampScene();
    const form = { ...LIGHTMAP_FORMS.low, rays: 16 };
    const lm = buildLightmap(parsed, solid, surf, light, samples, form, true), plain = buildLightmap(parsed, solid, surf, light, samples, form);
    report('lamp2', 'method 2: the separate lamp texture is below the total everywhere, adds light somewhere, and is made only when asked', plain.direct === null && lm.data.every((x, i) => x === plain.data[i]) && lm.direct.every((x, i) => i % 4 === 3 || x <= lm.data[i] + 1e-5) && lm.direct.some((x, i) => i % 4 !== 3 && x > 0), '');
    const throws = (v) => { try { checkHalfRange([1, v], 'r', 't'); return ''; } catch (e) { return e.message; } };
    report('lamp2', 'a value outside a half float is an error naming the room and the texture, never clamped', throws(65504) === '' && throws(70000).includes('room "r": t') && throws(Infinity) !== '' && throws(NaN) !== '', '');
  }],

  ['lamp-gloss', async (report) => {
    const { glossRects, GLOSS_MAX } = await import('../js/kit/gloss.js');
    const { PARAMS, fillDefaults } = await import('../js/params.js');
    const rect = (strength, n = 0) => ({ type: 'rect', pos: [n, 4, 2], dir: [0, -2, 0], size: [1.2, 0.8], colour: [1, 0.5, 0.25], strength, range: 9, glow: 2, lights: true });
    const point = (strength) => ({ type: 'point', pos: [2, 2, 2], colour: [1, 1, 1], strength, range: 4, size: [0.1], glow: 2, lights: true });
    const parsed = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-a.room.json'), 'utf8'));
    const light = fillDefaults('light', JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-lamps.json'), 'utf8')));
    const L = (extra) => ({ ...light, skyStrength: 0, lampGloss: false, ...extra }), id = (c) => c;
    const lamps = [rect(1, 0), point(1), { ...rect(1, 1), glow: 0 }, { ...rect(1, 2), lights: false, size: [2, 2] }];
    const off = glossRects(parsed, L(), id, GLOSS_MAX, lamps), on = glossRects(parsed, L({ lampGloss: true }), id, GLOSS_MAX, lamps);
    report('lamp2', 'lampGloss off keeps the list; on with no sky it holds the glowing rect panels only (lit or not), largest first', off.length === 0 && on.length === 2 && on[0].area === 4 && on[1].area === 0.96, `${off.length} ${on.length}`);
    report('lamp2', 'a panel in the list: unit normal from a non-unit dir, half axes, linear colour x glow', on[1].n.join() === '0,-1,0' && Math.abs(Math.hypot(...on[1].a) - 0.6) < 1e-9 && Math.abs(Math.hypot(...on[1].b) - 0.4) < 1e-9 && on[1].L.join() === '2,1,0.5', `${on[1]?.L}`);
    report('lamp2', 'the cap holds for openings and panels together', glossRects(parsed, L({ lampGloss: true, skyStrength: 1 }), id, 1, lamps).length === 1, '');
  }],

  ['lamp-defaults', async (report) => {
    const { PARAMS, fillDefaults } = await import('../js/params.js');
    const key = (k) => PARAMS.light.find((e) => e.key === k);
    report('lamp2', 'the new light keys and their defaults', key('lampGain').default === 1 && key('lampGain').max === 8 && key('lampShadowSize').default === 512 && key('lampGloss').default === false && key('cornerShade').default === 0 && key('cornerRadius').default === 0.35, '');
  }],

  ['lamp-corner', async (report) => {
    const THREE = await import('three');
    const { createCornerShade } = await import('../js/kit/corner-shade.js');
    const cs = createCornerShade(null, new THREE.PerspectiveCamera(), new THREE.Vector2(8, 8), new THREE.BufferGeometry()), anchor = 'diffuseColor.rgb * vInd;';
    const patched = (fragmentShader) => { const sh = { fragmentShader, uniforms: {} }; try { cs.patch(sh); return sh.fragmentShader; } catch (e) { return `error: ${e.message}`; } };
    report('lamp2', 'corner shade patch: a missing or repeated anchor is an error, a single one is shaded', ['x', anchor + anchor].every((f) => patched(f).startsWith('error: corner shade: the shader does not have exactly one')) && ((out) => out.includes('float cornerShade()') && out.includes('diffuseColor.rgb * vInd * cornerShade();'))(patched(`#include <common>\n${anchor}`)), patched('x'));
  }],
];
