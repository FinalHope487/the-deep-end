// Evidence script for M2 (K15). Not a test suite: one file, no framework, no browser.
//   node workbench/feel-check.mjs
// Runs scripted intents in rooms/feel-test.room.json for every preset in looks/feel/ and prints PASS or FAIL per invariant.
import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseRoom } from './js/room.js';
import { makeArchProfile, archHeadAt, archClearSpan } from './js/door-profile.js';
import { createWorld } from './js/move/world.js';
import { createWalker } from './js/walk.js';
import { buildSurfaces, makeSolid, buildWaterPlan, waterLevels, FACE } from './js/geometry.js';
import { computeIndirect, verticalBoundaryCrossing } from './js/kit/indirect.js';
import { lidTriangles } from './js/kit/lid.js';
import { parseFog, createRoomFog, applyRoomFog, withoutRoomFog } from './js/kit/fog.js';
import { step, advance, createSim, initialState, checkFeel, FIXED_DT } from './js/move/mover.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'feel-test.room.json'), 'utf8'));
const world = createWorld(room);
const feels = fs.readdirSync(path.join(here, 'looks', 'feel')).filter((f) => f.endsWith('.json')).sort()
  .map((f) => [f.slice(0, -5), checkFeel(JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', f), 'utf8')))]);

const EAST = -Math.PI / 2, WEST = Math.PI / 2, SOUTH = Math.PI;
const NONE = { moveX: 0, moveZ: 0, lookDX: 0, lookDY: 0 };
const start = (x, z, yaw) => initialState(world, x, z, world.groundHeight(x, z) + 1.6, yaw, 0);

// run fixed steps; `onStep(state, i)` may stop the run by returning true
function run(feel, s, intent, seconds, onStep) {
  const n = Math.round(seconds / FIXED_DT);
  for (let i = 0; i < n; i++) {
    s = step(s, intent, feel, world, FIXED_DT);
    if (onStep && onStep(s, i)) break;
  }
  return s;
}
const FWD = { moveX: 0, moveZ: 1, lookDX: 0, lookDY: 0 };
const near = (a, b, tol) => Math.abs(a - b) <= tol;

let fails = 0, total = 0;
const report = (preset, name, ok, detail) => { total++; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${preset.padEnd(6)} ${name}${detail ? '  (' + detail + ')' : ''}`); };

for (const [name, feel] of feels) {
  const r = feel.radius, y0 = world.groundHeight(5, 3);

  // 1. no NaN, never inside a wall: a long run that turns all the time
  {
    let s = start(4.6, 3.0, EAST), bad = null;
    const intent = { moveX: 0.3, moveZ: 1, lookDX: 0.004, lookDY: 0 };
    s = run(feel, s, intent, 60, (t) => {
      if (![t.x, t.y, t.z, t.vx, t.vz, t.vy, t.eye, t.bob].every(Number.isFinite)) { bad = 'NaN'; return true; }
      if (world.blocked(t.x, t.z, t.y, r - 1e-4, 1e9, feel.eyeHeight)) { bad = `in a wall at ${t.x.toFixed(2)},${t.z.toFixed(2)}`; return true; }
      return false;
    });
    report(name, 'no NaN and never inside a wall (60 s turning run)', !bad, bad || `end ${s.x.toFixed(2)},${s.z.toFixed(2)}`);
  }

  // 2. 45 degree run into the east wall keeps more than half of the speed along the wall
  {
    let s = start(10.4, 2.0, -3 * Math.PI / 4), touched = false, along = 0, ok = true;
    s = run(feel, s, FWD, 3, (t) => {
      if (!touched && t.x + r >= 12.25 - 0.02) touched = true;
      if (touched && t.z + r < 5.25 - 0.1) along = Math.max(along, Math.abs(t.vz));
      return t.z + r >= 5.25 - 0.1;
    });
    report(name, 'wall at 45 degrees keeps > half of the speed along the wall', touched && along > 0.5 * feel.walkSpeed, `along ${along.toFixed(2)} m/s of ${feel.walkSpeed}`);
  }

  // 2b. no gliding (user, 2026-12-12): the body goes where the keys point within 1/20 s
  {
    const ahead = run(feel, start(4.6, 2.0, EAST), FWD, 0.2, null); // facing east: forward is +x, right is +z
    const turned = run(feel, ahead, { ...NONE, moveX: 1 }, 0.05, null), stopped = run(feel, ahead, NONE, 0.05, null);
    report(name, 'forward then right: within 0.05 s no forward drift and full speed to the right', ahead.vx > 0.9 * feel.walkSpeed && Math.abs(turned.vx) < 1e-6 && turned.vz > 0.9 * feel.walkSpeed, `v ${turned.vx.toFixed(2)},${turned.vz.toFixed(2)} of ${feel.walkSpeed}`);
    const tick = run(feel, ahead, { ...NONE, moveX: 1 }, 1 / 120, null), back = run(feel, ahead, { ...NONE, moveZ: -1 }, 1 / 120, null);
    report(name, 'the first tick after a turn already goes the new way, also in reverse', Math.abs(tick.vx) < 1e-6 && tick.vz > 0 && Math.abs(tick.x - ahead.x) < 1e-9 && back.vx < 0, `${tick.vx.toFixed(3)} ${back.vx.toFixed(3)}`);
    report(name, 'releasing the keys stops the body within 0.05 s', Math.hypot(stopped.vx, stopped.vz) < 1e-6, Math.hypot(stopped.vx, stopped.vz).toFixed(2));
  }

  // 3. a low step is climbed; a high block stops the body
  {
    const s1 = run(feel, start(4.4, 3.2, EAST), FWD, 2, (t) => t.x >= 6.0); // stop when the centre is on the step
    report(name, 'step of 0.15 m is climbed', near(s1.y, y0 + 0.15, 1e-3) && s1.x >= 6.0, `y ${s1.y.toFixed(3)} x ${s1.x.toFixed(2)}`);
    const s2 = run(feel, start(7.2, 3.2, EAST), FWD, 2, null);
    report(name, 'block of 0.45 m blocks', near(s2.y, y0, 1e-3) && s2.x <= 7.75 - r + 1e-3, `y ${s2.y.toFixed(3)} x ${s2.x.toFixed(2)}`);
  }

  // 4. the ramp is climbed to the platform
  {
    const s = run(feel, start(8.5, 0.75, EAST), FWD, 5, null);
    report(name, 'ramp is climbed', near(s.y, 1.35, 1e-3) && s.x > 11.3, `y ${s.y.toFixed(3)} x ${s.x.toFixed(2)}`);
  }

  // 5. the 0.75 m door is passed
  {
    const s = run(feel, start(7.6, 4.6, SOUTH), FWD, 3, null);
    report(name, 'narrow door (0.75 m) is passed', s.z > 5.5 + r, `z ${s.z.toFixed(2)}`);
  }

  // 6. walking off the pool edge ends with the feet on the pool floor, for each depth
  for (const [label, z, depth] of [['0.3 m', 1.75, 0.3], ['0.6 m', 4.25, 0.6], ['0.9 m', 6.75, 0.9]]) {
    const s = run(feel, start(4.6, z, WEST), FWD, 3, null);
    const floor = world.groundHeight(s.x, s.z);
    report(name, `pool edge into ${label} water ends on the pool floor`, s.x < 3.5 && s.grounded && near(s.y, floor, 1e-6) && near(s.waterDepth, depth, 1e-3), `y ${s.y.toFixed(3)} depth ${s.waterDepth.toFixed(3)}`);
  }

  // 7. same result at frame times 1/30 and 1/120
  {
    const sim = (frameDt) => {
      const m = createSim(start(4.6, 6.75, EAST));
      const n = Math.round(4 / frameDt);
      for (let i = 0; i < n; i++) advance(m, { moveX: 0, moveZ: 1, lookDX: i === Math.round(1 / frameDt) ? 0.5 : 0, lookDY: 0 }, feel, world, frameDt);
      return m.state;
    };
    const a = sim(1 / 30), b = sim(1 / 120);
    const dist = Math.hypot(a.x - b.x, a.z - b.z);
    report(name, 'same result at frame time 1/30 and 1/120', dist < 0.15 && near(a.yaw, b.yaw, 1e-9), `distance ${dist.toFixed(3)} m`);
  }

  // 8. water entry and exit are reported once per frame run, at any frame time (sim.frame, not waterDepthPrev)
  {
    const count = (frameDt, from, yaw, f, seconds) => {
      const m = createSim(start(from[0], from[1], yaw));
      let entered = 0, left = 0, naive = 0;
      for (let i = 0; i < Math.round(seconds / frameDt); i++) {
        advance(m, FWD, f, world, frameDt);
        if (m.frame?.enteredWater) entered++;
        if (m.frame?.leftWater) left++;
        if (m.state.waterDepthPrev === 0 && m.state.waterDepth > 0) naive++; // what the shell would read from the state alone
      }
      return { entered, left, naive };
    };
    const a = count(1 / 30, [4.6, 1.75], WEST, feel, 3), b = count(1 / 120, [4.6, 1.75], WEST, feel, 3);
    report(name, 'walking into the pool gives exactly one enteredWater at 1/30 and at 1/120', a.entered === 1 && b.entered === 1, `1/30: ${a.entered} (state-only read: ${a.naive}), 1/120: ${b.entered}`);
    const idle = createSim(start(4.6, 1.75, WEST));
    advance(idle, FWD, feel, world, 1e-4);
    report(name, 'a frame with no step reports no water event', !!idle.frame && idle.frame.steps === 0 && !idle.frame.enteredWater && !idle.frame.leftWater, `steps ${idle.frame?.steps}`);
    // leave the pool: a step-out of 0.3 m needs stepHeight >= 0.3, so use a copy of the preset with 0.4
    const out = count(1 / 30, [1.75, 1.75], EAST, { ...feel, stepHeight: 0.4 }, 3);
    report(name, 'walking out of the pool gives exactly one leftWater', out.left === 1 && out.entered === 0, `left ${out.left} entered ${out.entered}`);
  }

  // 9. dry -> water -> dry inside ONE frame reports both events (a 0.1 m strip, crossed in one 0.1 s frame)
  {
    const strip = {
      waterLevel: 0.9, waterLevelAt: () => 0.9, ceiling: 3,
      groundHeight: (x) => (x >= 1.0 && x < 1.1 ? 0.6 : 0.9),
      resolve: (x, z) => ({ x, z, normals: [] }),
    };
    const quick = { ...feel, walkSpeed: 2, accel: 1000, decel: 1000, stepHeight: 0.25 };
    const m = createSim(initialState(strip, 0.98, 0, 2.5, EAST, 0));
    advance(m, FWD, quick, strip, 0.1);
    const f = m.frame;
    report(name, 'dry-water-dry inside one frame reports both enteredWater and leftWater', f.enteredWater && f.leftWater && f.depthBefore <= 1e-4 && f.depthAfter <= 1e-4 && m.state.x > 1.1, `entered ${f.enteredWater} left ${f.leftWater} end x ${m.state.x.toFixed(2)} steps ${f.steps}`);
  }
}

// 10. the walker gives the shell a read-only frame (no browser: stub camera, no events enabled)
{
  const cam = { position: { set() {} }, rotation: { set() {} } };
  const w = createWalker(cam, null, room, feels[0][1]);
  w.lookFrom([4.6, 1.6, 3], [4, 1.6, 3]);
  const d = Object.getOwnPropertyDescriptor(w, 'frame');
  report('all', 'walker.frame is a read-only getter that returns sim.frame', !!d && typeof d.get === 'function' && !d.set && w.frame?.steps === 0 && w.frame.enteredWater === false && w.frame.leftWater === false, `frame ${JSON.stringify(w.frame)}`);
}
// 11. room file parser: a good file loads; broken files fail with an error that names the room, the object and the field
{
  const good = () => JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'pool15.room.json'), 'utf8'));
  const tries = (name, edit, ...needles) => {
    const r = good(); edit(r);
    let msg = null;
    try { parseRoom(JSON.stringify(r)); } catch (e) { msg = e.message; }
    report('parser', name, !!msg && needles.every((n) => msg.includes(n)), msg || 'no error');
  };
  let ok = true, detail = '';
  try { const r = parseRoom(JSON.stringify(good())); ok = r.id === 'pool15' && r.w === 32 && r.d === 16 && r.cameras.main.pos.length === 3 && r.sources.length === 2 && r.openings.size === 6; detail = `${r.w}x${r.d}, ${r.sources.length} sources, ${r.openings.size} opening cells`; } catch (e) { ok = false; detail = e.message; }
  report('parser', 'a good room file loads with the expected shape', ok, detail);
  tries('unknown object type fails and names room and object index', (r) => r.objects.push({ type: 'door' }), 'pool15', 'object 3', 'door');
  tries('missing necessary field fails and names the field', (r) => delete r.objects[1].sill, 'pool15', 'object 1', 'sill');
  tries('wrong kind of field fails and names the field', (r) => { r.objects[0].dir = [1, 2]; }, 'object 0', 'dir');
  tries('unknown field in an object fails', (r) => { r.objects[0].colour = 'red'; }, 'object 0', 'colour');
  tries('unknown top-level key fails', (r) => { r.bright = 2; }, 'pool15', 'bright');
  tries('plan rows of unequal length fail', (r) => { r.grids.plan[3] = r.grids.plan[3].slice(1); }, 'plan', 'row 3');
  tries('floor grid of another size fails', (r) => { r.grids.floor = r.grids.plan.map((x) => x.slice(1).replace(/./g, '0')); }, 'floor');
  tries('"=" cell outside every opening object fails', (r) => { r.objects[1].to = 6; }, '"="', 'opening');
  tries('no light source fails', (r) => { r.objects = r.objects.filter((o) => o.type === 'camera'); }, 'light source');
  tries('no main camera fails', (r) => { r.objects = r.objects.filter((o) => o.type !== 'camera'); }, 'main');
}
// 12. doorway object: real opening (walk through), real jambs (stopped), carved cells with a door height, parser errors
{
  const text = fs.readFileSync(path.join(here, 'rooms', 'pool15-doorways.room.json'), 'utf8');
  let dr = null, err = '';
  try { dr = parseRoom(text); } catch (e) { err = e.message; }
  report('doorway', 'the pool15-doorways room loads', !!dr, err || `${dr.w}x${dr.d}, ${dr.doorways.length} doorways`);
  if (dr) {
    const dw = createWorld(dr);
    const mid = feels.find(([n]) => n === 'mid')[1];
    const go = (x, z) => { let s = initialState(dw, x, z, 1.6, -Math.PI / 2, 0); for (let i = 0; i < 6 * 120; i++) s = step(s, FWD, mid, dw, FIXED_DT); return s; };
    const through = go(5.0, 4.0), jamb = go(5.0, 2.25);
    report('doorway', 'walking through the opening passes the 1 m thick wall', through.x > 8.0, `end x ${through.x.toFixed(2)} (wall x 7 to 8)`);
    report('doorway', 'walking into the jamb stops at the wall', jamb.x <= 7.0 - mid.radius + 1e-3 && jamb.x > 6.0, `end x ${jamb.x.toFixed(2)} (wall starts at x 7)`);
    report('doorway', 'every doorway cell is floor and has a door height (8 doorways x 4 x 2 cells)', dr.doorHeights.size === 64 && [...dr.doorHeights.values()].every((h) => h === 2.6) && dr.plan[6][14] === '.' && dr.plan[5][14] === '#', `${dr.doorHeights.size} cells`);
    const water = dw.waterDepth(7.5, 4.0);
    report('doorway', 'the opening floor is floor (water covers it)', Number.isFinite(dw.groundHeight(7.5, 4.0)) && water > 0, `depth ${water.toFixed(2)} m`);
  }
  const bad = (name, edit, ...needles) => {
    const r = JSON.parse(text); edit(r);
    let msg = null; try { parseRoom(JSON.stringify(r)); } catch (e) { msg = e.message; }
    report('doorway', name, !!msg && needles.every((n) => msg.includes(n)), msg || 'no error');
  };
  const di = (r) => r.objects.findIndex((o) => o.type === 'doorway');
  bad('doorway width that is not a whole number of cells fails', (r) => { r.objects[di(r)].width = 1.2; }, 'doorway', 'width');
  bad('doorway on a floor cell fails', (r) => { r.objects[di(r)].cell = [10, 6]; }, 'doorway', 'not a wall');
  bad('doorway with a missing necessary field fails', (r) => { delete r.objects[di(r)].height; }, 'doorway', 'height');
}
// 13. js/params.js: every table entry is complete; every preset file in looks/ has only keys of its table, with valid values
{
  const { PARAMS, DIAGNOSTICS, checkValue, fillDefaults } = await import('./js/params.js');
  const entries = [...Object.entries(PARAMS).flatMap(([k, t]) => t.map((e) => [k, e])), ...DIAGNOSTICS.map((e) => ['diagnostics', e])];
  const badEntry = entries.filter(([, e]) => !e.key || !e.label || !e.group || !['range', 'colour', 'select', 'toggle', 'finishes', 'componentFinish'].includes(e.kind) || !['common', 'advanced'].includes(e.level) ||
    e.default === undefined || checkValue(e, e.default).length || (e.kind === 'range' && !(e.min < e.max && e.step > 0)) || (e.kind === 'select' && !e.options?.length));
  report('params', 'every table entry has key, label, group, kind, level and a valid default', !badEntry.length, badEntry.map(([k, e]) => `${k}.${e.key}`).join(', ') || `${entries.length} entries`);
  const dup = entries.map(([k, e]) => `${k}.${e.key}`).filter((v, i, a) => a.indexOf(v) !== i);
  report('params', 'no key appears twice in one table', !dup.length, dup.join(', '));
  for (const [kind, table] of Object.entries(PARAMS)) {
    const dir = path.join(here, 'looks', kind), keys = new Set(table.map((e) => e.key));
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort();
    const problems = [];
    for (const f of files) {
      const p = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
      for (const k of Object.keys(p)) if (!keys.has(k)) problems.push(`${f}: key "${k}" is not in the table`);
      for (const e of table) if (p[e.key] !== undefined) for (const m of checkValue(e, p[e.key])) problems.push(`${f}: ${m}`);
      if (kind === 'feel') for (const e of table) if (p[e.key] === undefined) problems.push(`${f}: missing key "${e.key}"`);
      else if (kind !== 'feel') for (const k of Object.keys(fillDefaults(kind, p))) if (!keys.has(k)) problems.push(`${f}: filled key "${k}"`);
    }
    report('params', `looks/${kind}: ${files.length} files use only table keys with valid values`, !problems.length, problems.slice(0, 4).join('; ') || 'ok');
  }
}
// 14. checkPreset (the panel validates a preset before it replaces the live one)
{
  const { checkPreset, PARAMS } = await import('./js/params.js');
  const read = (kind, id) => JSON.parse(fs.readFileSync(path.join(here, 'looks', kind, `${id}.json`), 'utf8'));
  const ok = typeof checkPreset === 'function';
  const feel = ok ? read('feel', 'mid') : null, light = ok ? read('light', 'e5-aqua-glass') : null;
  report('params', 'checkPreset accepts a valid feel preset and a valid light preset', ok && !checkPreset('feel', feel).length && !checkPreset('light', light).length, ok ? '' : 'checkPreset is missing');
  const noKey = ok ? checkPreset('feel', Object.fromEntries(Object.entries(feel).filter(([k]) => k !== 'walkSpeed'))) : [];
  report('params', 'checkPreset names a missing key of a feel preset', noKey.some((m) => m.includes('walkSpeed')), noKey.join('; '));
  const range = ok ? checkPreset('light', { ...light, sunStrength: 99 }) : [];
  report('params', 'checkPreset names a value outside its range', range.some((m) => m.includes('sunStrength')), range.join('; '));
  const part = ok ? checkPreset('water', { rippleAmp: 0.1 }) : ['x'];
  report('params', 'checkPreset accepts a water preset that leaves keys out (defaults fill them)', !part.length, part.join('; '));
  const typo = ok ? checkPreset('water', { rippleAmp: 0.1, rippleAmpp: 0.2 }) : [];
  report('params', 'checkPreset names a key that is not in the table (same rule as the preset-file check)', typo.some((m) => m.includes('rippleAmpp')), typo.join('; '));
  const styles = ['noise', 'waves', 'mixed', 'warped', 'warped-low'];
  const bad = ok ? styles.filter((s) => checkPreset('water', { rippleStyle: s }).length) : styles;
  report('params', 'checkPreset accepts every ripple style, old and new', !bad.length, bad.join(', '));
  const badStyle = ok ? checkPreset('water', { rippleStyle: 'wavy' }) : [];
  report('params', 'checkPreset names an unknown ripple style', badStyle.some((m) => m.includes('rippleStyle')), badStyle.join('; '));
  const { fillDefaults } = await import('./js/params.js');
  const filled = fillDefaults('water', {}).rippleStyle;
  report('params', 'a water preset without rippleStyle defaults to noise', filled === 'noise', `got ${filled}`);
}
// 15. component gallery (components-plan item 6): the evidence room behaves the same dry and in water
{
  let gr = null, err = '';
  try { gr = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')); } catch (e) { err = e.message; }
  report('gallery', 'the component-gallery room loads', !!gr, err || `${gr.w}x${gr.d}`);
  if (gr) {
    const gw = createWorld(gr);
    const mid = feels.find(([n]) => n === 'mid')[1];
    const NORTH = 0;
    const walk = (x, z, yaw, seconds, stop) => { let s = initialState(gw, x, z, gw.groundHeight(x, z) + 1.6, yaw, 0); const n = Math.round(seconds / FIXED_DT); for (let i = 0; i < n; i++) { s = step(s, FWD, mid, gw, FIXED_DT); if (stop && stop(s)) break; } return s; };
    const dx = 8; // the wet zone is the dry zone shifted by 16 cells = 8 m
    const names = Object.keys(gr.cameras).filter((n) => n !== 'main');
    const bases = [...new Set(names.map((n) => n.replace(/-(dry|wet)$/, '')))];
    const paired = bases.every((b) => gr.cameras[`${b}-dry`] && gr.cameras[`${b}-wet`]) && names.every((n) => /-(dry|wet)$/.test(n));
    report('gallery', 'every component camera has a dry and a wet half (opening, ramp, doorway)', paired && ['opening', 'ramp', 'doorway'].every((b) => bases.includes(b)), `pairs: ${bases.join(', ')}`);

    const bad = Object.entries(gr.cameras).filter(([, c]) => {
      const [x, z] = [c.pos[0], c.pos[2]], g = gw.groundHeight(x, z);
      return !Number.isFinite(g) || !c.pos.every(Number.isFinite) || gw.blocked(x, z, g, mid.radius, mid.stepHeight, c.pos[1] - g) || c.pos[1] < g + 1.0 || c.pos[1] > gr.ceiling - 0.3;
    }).map(([n]) => n);
    report('gallery', 'every camera stands on floor, clear of walls, 1 m or more above the floor and below the ceiling', !bad.length, bad.join(', ') || `${Object.keys(gr.cameras).length} cameras`);

    const depthOf = (n) => gw.waterDepth(gr.cameras[n].pos[0], gr.cameras[n].pos[2]);
    const wrongDepth = bases.filter((b) => depthOf(`${b}-dry`) > 1e-4 || depthOf(`${b}-wet`) <= 1e-4);
    report('gallery', 'every dry camera cell has no water and every wet camera cell has water', !wrongDepth.length, wrongDepth.join(', ') || bases.map((b) => `${b} ${depthOf(`${b}-dry`).toFixed(2)}/${depthOf(`${b}-wet`).toFixed(2)}`).join(', '));

    // the components exist (a test that only checks where the walker ends would pass without them: the ramp is lower than stepHeight)
    const rampMid = [gw.groundHeight(4.0, 3.5), gw.groundHeight(4.0 + dx, 3.5)];
    report('gallery', 'ramp objects exist: height at the middle of each ramp is the average of its ends', near(rampMid[0], 0.75, 1e-4) && near(rampMid[1], 0.15, 1e-4), `dry ${rampMid[0].toFixed(3)} (0.75), wet ${rampMid[1].toFixed(3)} (0.15)`);
    report('gallery', 'opening objects exist: 8 "=" cells, all lit by an opening', gr.openings.size === 8 && gr.plan[0][4] === '=' && gr.plan[0][20] === '=', `${gr.openings.size} opening cells`);
    report('gallery', 'doorway objects exist: 12 flat cells of 2.5 m, plus 32 arch cells (four arches of 4 x 2 cells)', (() => { const flat = [...gr.doorHeights].filter(([k]) => !gr.archCells.has(k)); return flat.length === 12 && flat.every(([, h]) => h === 2.5); })() && gr.doorHeights.size === 12 + 32 && gr.plan[13][7] === '.' && gr.plan[13][23] === '.', `${gr.doorHeights.size} cells`);
    const tilt = bases.filter((b) => { const d = gr.cameras[`${b}-dry`], w = gr.cameras[`${b}-wet`]; return !near(d.look[1] - d.pos[1], w.look[1] - w.pos[1], 1e-6) || !near(w.pos[0] - d.pos[0], dx, 1e-6) || !near(w.look[0] - d.look[0], dx, 1e-6) || !near(w.pos[2], d.pos[2], 1e-6) || !near(w.look[2], d.look[2], 1e-6); });
    report('gallery', 'each wet camera sees the same view as its dry camera (shifted 8 m, same pitch)', !tilt.length, tilt.join(', ') || `${bases.length} pairs`);

    for (const [side, x0, top] of [['dry', 4.0, 0.9], ['wet', 4.0 + dx, 0.3]]) {
      const s = walk(x0, 1.2, SOUTH, 6, (t) => t.z >= 5.0);
      report('gallery', `ramp ${side}: walking south climbs the ramp to the ${top} m platform`, s.z >= 5.0 && near(s.y, top, 5e-3), `z ${s.z.toFixed(2)} y ${s.y.toFixed(3)}`);
    }
    for (const [side, x0] of [['dry', 4.25], ['wet', 4.25 + dx]]) {
      const through = walk(x0, 5.5, SOUTH, 3, (t) => t.z >= 8.2);
      report('gallery', `doorway ${side}: walking through the opening passes the 1 m thick wall`, through.z >= 8.2, `end z ${through.z.toFixed(2)} (wall z 6.5 to 7.5)`);
    }
    for (const [side, x0] of [['dry', 3.25], ['wet', 3.25 + dx]]) {
      const z0 = 5.5, jamb = walk(x0, z0, SOUTH, 4, null);
      report('gallery', `jamb ${side}: walking into the wall beside the doorway stops at the wall`, jamb.z - z0 > 0.5 && jamb.z <= 6.5 - mid.radius + 1e-3, `end z ${jamb.z.toFixed(2)} (wall starts at z 6.5)`);
    }
    for (const [side, x0] of [['dry', 3.0], ['wet', 3.0 + dx]]) {
      const z0 = 2.0, o = walk(x0, z0, NORTH, 4, null);
      report('gallery', `opening ${side}: the window wall cannot be walked through`, z0 - o.z > 0.5 && o.z >= 0.5 + mid.radius - 1e-3, `end z ${o.z.toFixed(2)} (wall to z 0.5)`);
    }
    const there = walk(6.0, 10.75, -Math.PI / 2, 6, (t) => t.x >= 10.0);
    const back = (() => { let s = initialState(gw, there.x, there.z, gw.groundHeight(there.x, there.z) + 1.6, Math.PI / 2, 0); for (let i = 0; i < 6 * 120; i++) { s = step(s, FWD, mid, gw, FIXED_DT); if (s.x <= 6.0) break; } return s; })();
    report('gallery', 'the stepped passage joins dry and wet zones in both directions', there.x >= 10.0 && near(there.y, 0.3, 5e-3) && back.x <= 6.0 && near(back.y, 0.9, 5e-3), `dry to wet: x ${there.x.toFixed(2)} y ${there.y.toFixed(2)}; back: x ${back.x.toFixed(2)} y ${back.y.toFixed(2)}`);
  }
}
// 16. doorway advisories (components-plan item 7): ceiling, ramp in a doorway, and a doorway top lower than the body.
// Every fixture is an in-memory edit of a room file; nothing is written.
{
  const read = (f) => JSON.parse(fs.readFileSync(path.join(here, 'rooms', f), 'utf8'));
  const mid = feels.find(([n]) => n === 'mid')[1];
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const rejects = (name, json, ...needles) => { const { msg } = load(json); report('door-adv', name, !!msg && needles.every((n) => msg.includes(n)), msg || 'no error'); };
  const loads = (name, json) => { const { room: rm, msg } = load(json); report('door-adv', name, !!rm, msg || 'loads'); };
  const edit = (f, fn) => { const j = read(f); fn(j); return j; };
  const doors = (j) => j.objects.map((o, i) => [o, i]).filter(([o]) => o.type === 'doorway');
  const RAMP = (x, z) => ({ type: 'ramp', x, z, dir: 'E', from: 0, to: 0.15 });

  // parser
  rejects('doorway above the ceiling is rejected (names room, object index, type and field)', edit('pool15-doorways.room.json', (j) => { doors(j)[0][0].height = 4.1; }), 'pool15-doorways', 'object 3', 'doorway', 'height', 'ceiling');
  rejects('doorway top is measured from the local floor (floor 0.9 m + 3.7 m > 4.5 m)', edit('component-gallery.room.json', (j) => { doors(j)[0][0].height = 3.7; }), 'component-gallery', 'object 5', 'height', 'ceiling');
  loads('doorway whose top is exactly the ceiling loads', edit('pool15-doorways.room.json', (j) => { doors(j)[0][0].height = 4.0; }));
  rejects('ramp over a doorway cell is rejected (names room, object index, type and fields)', edit('pool15-doorways.room.json', (j) => { j.objects.push(RAMP([14, 15], [7, 7])); }), 'pool15-doorways', 'object 11', 'ramp', '"x" and "z"', 'doorway');
  loads('ramp next to a doorway loads', edit('pool15-doorways.room.json', (j) => { j.objects.push(RAMP([12, 13], [7, 7])); }));
  rejects('the ramp rule does not depend on the order of objects (ramp listed before the doorways)', edit('pool15-doorways.room.json', (j) => { j.objects.unshift(RAMP([14, 15], [7, 7])); }), 'object 0', 'ramp', 'doorway');

  // walking: first doorway of pool15-doorways, wall x 7 to 8 m, opening z 3 to 5 m; start west of it, walk east
  const walkEast = (json, feel) => {
    const rm = parseRoom(JSON.stringify(json)), wd = createWorld(rm);
    let s = initialState(wd, 5.0, 4.0, wd.groundHeight(5.0, 4.0) + feel.eyeHeight, -Math.PI / 2, 0);
    for (let i = 0; i < 6 * 120; i++) s = step(s, FWD, feel, wd, FIXED_DT);
    return { s, wd };
  };
  const zeros = (j) => j.grids.plan.map((r) => '0'.repeat(r.length));
  const setDigit = (rows, x0, x1, z0, z1, d) => rows.map((r, z) => (z >= z0 && z <= z1 ? r.slice(0, x0) + String(d).repeat(x1 - x0 + 1) + r.slice(x1 + 1) : r));
  const passes = (name, json, feel) => { const { s } = walkEast(json, feel); report('door-adv', name, s.x > 8.0 + feel.radius, `end x ${s.x.toFixed(2)} (wall x 7 to 8)`); };
  const stops = (name, json, feel) => { const { s } = walkEast(json, feel); report('door-adv', name, s.x > 6.0 && s.x <= 7.0 - feel.radius + 1e-3, `end x ${s.x.toFixed(2)} (wall starts at x 7)`); };
  const low = (h, grid) => edit('pool15-doorways.room.json', (j) => { doors(j)[0][0].height = h; if (grid) j.grids.floor = grid(j); });

  passes('a 2.6 m doorway is passed by the mid body (eye height 1.6 m)', low(2.6), mid);
  stops('a 1.4 m doorway stops the mid body at the wall', low(1.4), mid);
  passes('the same 1.4 m doorway is passed by a body of 1.2 m', low(1.4), { ...mid, eyeHeight: 1.2 });
  stops('a doorway on a floor raised 0.3 m (top 1.7 m above 0) stops the body', low(1.4, (j) => setDigit(zeros(j), 14, 15, 6, 9, 2)), mid);
  stops('stepping up 0.3 m before a doorway with a 1.8 m top stops the body (feet 0.3 + 1.6 m > 1.8 m)', low(1.8, (j) => setDigit(zeros(j), 10, 13, 6, 9, 2)), mid);
  passes('a doorway exactly as high as the body is passed', low(1.6), mid);
  {
    // exit floor 0.3 m higher than the doorway floor, top 1.8 m: when the feet rise onto it the head (1.9 m) is above the top.
    // The body must never be left overlapping the doorway in that state, and it still gets out.
    const json = low(1.8, (j) => setDigit(zeros(j), 16, 19, 6, 9, 2));
    const rm = parseRoom(JSON.stringify(json)), wd = createWorld(rm);
    let s = initialState(wd, 5.0, 4.0, wd.groundHeight(5.0, 4.0) + mid.eyeHeight, -Math.PI / 2, 0), bad = null;
    for (let i = 0; i < 6 * 120; i++) {
      s = step(s, FWD, mid, wd, FIXED_DT);
      if (!bad && wd.blocked(s.x, s.z, s.y, mid.radius - 1e-4, mid.stepHeight, mid.eyeHeight)) bad = `step ${i}: x ${s.x.toFixed(3)} feet ${s.y.toFixed(3)}`;
    }
    report('door-adv', 'stepping onto a higher floor at the exit never leaves the body inside a doorway it does not fit under, and the body gets out', !bad && s.x > 8.0 + mid.radius, bad || `end x ${s.x.toFixed(2)}`);
  }
  {
    const lo = parseRoom(JSON.stringify(low(1.4))), hi = parseRoom(JSON.stringify(low(2.6)));
    const a = createWorld(lo).blocked(7.5, 4.0, 0, mid.radius, mid.stepHeight, mid.eyeHeight), b = createWorld(hi).blocked(7.5, 4.0, 0, mid.radius, mid.stepHeight, mid.eyeHeight);
    const c = createWorld(lo).blocked(7.5, 4.0, 0, mid.radius, mid.stepHeight);
    report('door-adv', 'world.blocked with a body height: low doorway true, normal doorway false; without a body height the doorway top is ignored', a === true && b === false && c === false, `low ${a}, normal ${b}, no height ${c}`);
  }
}

// 17. columns (components-plan item 8): round, square and funnel. Parser, real walking, solid query, mesh. Fixtures are in-memory edits.
{
  const read = (f) => JSON.parse(fs.readFileSync(path.join(here, 'rooms', f), 'utf8'));
  const mid = feels.find(([n]) => n === 'mid')[1];
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const gal = () => read('component-gallery.room.json');
  const cols = (j) => j.objects.filter((o) => o.type === 'column');
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const gr = parseRoom(JSON.stringify(gal())), gw = createWorld(gr);
  const hit = (wd, x, z, feetY, body = BODY) => wd.blocked(x, z, feetY, R, CLIMB, body);

  report('column', 'the gallery holds six columns; the floor under each is its base', gr.columns.length === 6 && near(gr.columns[0].baseY, 0.9, 1e-6) && near(gr.columns[3].baseY, 0.3, 1e-6), gr.columns.map((c) => `${c.shape}@${c.baseY.toFixed(2)}`).join(' '));
  const broken = [];
  for (const f of fs.readdirSync(path.join(here, 'rooms')).filter((n) => n.endsWith('.room.json'))) { try { parseRoom(fs.readFileSync(path.join(here, 'rooms', f), 'utf8')); } catch (e) { broken.push(`${f}: ${e.message}`); } }
  report('column', 'every room file still loads', !broken.length, broken.join('; ') || 'all rooms load');

  // parser: the message names the room, the object's index in the file, the type and the field
  const bad = (name, n, edit, ...needles) => {
    const j = gal(), o = cols(j)[n];
    edit(o, j);
    const { msg } = load(j);
    report('column', name, !!msg && ['component-gallery', `object ${j.objects.indexOf(o)}`, '(column)', ...needles].every((x) => msg.includes(x)), msg || 'no error');
  };
  bad('unknown shape is rejected', 0, (o) => { o.shape = 'oval'; }, 'shape');
  bad('size 0 is rejected', 0, (o) => { o.baseSize = 0; }, 'baseSize');
  bad('round column with another top size is rejected', 0, (o) => { o.topSize = 1.2; }, 'topSize', 'equal');
  bad('funnel whose top is not larger than its base is rejected', 2, (o) => { o.topSize = 0.9; }, 'topSize', 'exceed');
  bad('centre that is not two numbers is rejected', 0, (o) => { o.center = [1.8, 'x']; }, 'center');
  bad('column reaching outside the plan is rejected', 0, (o) => { o.center = [0.2, 13.25]; }, 'outside');
  bad('column with a huge centre is rejected at once', 0, (o) => { o.center = [1e20, 13.25]; }, 'outside');
  bad('column with a huge size is rejected at once', 0, (o) => { o.baseSize = o.topSize = 1e20; }, 'outside');
  bad('column with a tiny size is rejected', 0, (o) => { o.baseSize = o.topSize = 1e-9; }, 'baseSize', '0.001');
  bad('column with a tiny height is rejected', 0, (o) => { o.height = 1e-9; }, 'height', '0.001');
  bad('column covering a wall is rejected', 0, (o) => { o.center = [8.0, 13.25]; }, 'not floor');
  bad('column in a doorway is rejected', 0, (o) => { o.center = [4.25, 7.0]; o.baseSize = o.topSize = 0.5; }, 'doorway');
  bad('column on a ramp is rejected', 0, (o) => { o.center = [3.0, 3.5]; o.baseSize = o.topSize = 0.5; }, 'ramp');
  bad('column over two floor heights is rejected', 0, (o) => { o.center = [7.5, 10.75]; o.baseSize = o.topSize = 1.0; }, 'two heights');
  bad('column above the ceiling is rejected (floor 0.9 + 3.7 > 4.5)', 0, (o) => { o.height = 3.7; }, 'height', 'ceiling');
  bad('column overlapping another column is rejected', 1, (o) => { o.center = [2.6, 13.25]; }, 'overlaps');
  { const j = gal(); cols(j)[0].height = 3.6; cols(j)[0].center = [1.8, 13.25]; const { msg } = load(j); report('column', 'a column whose top is exactly the ceiling loads', !msg, msg || 'loads'); }

  // real walking: from z 11.0 straight south into each column; the body stops at the section the body reaches
  const walk = (wd, x, intent, secs, z0 = 11.0, yaw = Math.PI) => { let s = initialState(wd, x, z0, wd.groundHeight(x, z0) + BODY, yaw, 0); for (let i = 0; i < Math.round(secs / FIXED_DT); i++) s = step(s, intent, mid, wd, FIXED_DT); return s; };
  gr.columns.forEach((c, k) => {
    const half = c.shape === 'funnel' ? 0.45 + (0.95 - 0.45) * (BODY / 3.6) : 0.55; // fixture constants, not the production helper
    const want = 13.25 - half - R, s = walk(gw, c.center[0], FWD, 5);
    report('column', `walking south into the ${k < 3 ? 'dry' : 'wet'} ${c.shape} column stops at its face`, Number.isFinite(s.z) && s.z > 12.0 && near(s.z, want, 1e-3), `end z ${s.z.toFixed(3)} (want ${want.toFixed(3)})`);
  });
  { // a flat face: the body slides along it when it also moves sideways
    let s = initialState(gw, 4.0, 12.3, gw.groundHeight(4.0, 12.3) + BODY, Math.PI, 0), deepest = 0, overlap = false; // 0.15 m from the face
    for (let i = 0; i < 2 * 120; i++) {
      s = step(s, { moveX: 1, moveZ: 1, lookDX: 0, lookDY: 0 }, mid, gw, FIXED_DT);
      if (Math.abs(s.x - 4.0) < 0.55) deepest = Math.max(deepest, s.z); // while beside the column's width
      if (gw.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap = true;
    }
    report('column', 'walking diagonally into the square column slides along its face: it moves sideways, never goes into it, never overlaps', Math.abs(s.x - 4.0) > 0.5 && deepest > 13.25 - 0.55 - R - 0.05 && deepest <= 13.25 - 0.55 - R + 1e-3 && !overlap, `x ${s.x.toFixed(2)} deepest z ${deepest.toFixed(3)} (face stop ${(13.25 - 0.55 - R).toFixed(3)})`);
    const t = walk(gw, 2.1, FWD, 6);
    report('column', 'walking south off-centre into the round column slides around it and passes', t.z > 14.0, `end z ${t.z.toFixed(2)} (column centre z 13.25)`);
  }

  // contact is exact: a circle against a circle, a circle against a square corner
  {
    const rc = gr.columns[0], reach = 0.55 + R, [cx, cz] = rc.center, f = rc.baseY, d = reach * 0.7071;
    report('column', 'round column: a point at 0.99 of the reach is blocked, at 1.06 (a bounding box would still block it) is free', hit(gw, cx + d * 0.99, cz + d * 0.99, f) && !hit(gw, cx + d * 1.06, cz + d * 1.06, f), '');
    const sc = gr.columns[1], [sx, sz] = sc.center;
    report('column', 'square column: the corner is round (0.15 past both edges blocked, 0.2 past free)', hit(gw, sx + 0.55 + 0.15, sz + 0.55 + 0.15, sc.baseY) && !hit(gw, sx + 0.55 + 0.2, sz + 0.55 + 0.2, sc.baseY), '');
    const fc = gr.columns[2], [fx, fz] = fc.center, fl = fc.baseY;
    report('column', 'funnel: the head section counts (0.75 m from the axis blocks a 1.6 m body, not a 0.3 m body)', hit(gw, fx + 0.75, fz, fl, BODY) && !hit(gw, fx + 0.75, fz, fl, 0.3), '');
    report('column', 'funnel: beyond the head section (1.1 m from the axis) a body is free although the top is wider', !hit(gw, fx + 1.1, fz, fl, BODY), '');
    report('column', 'a body above the column top is free, and a column is never stood on', !hit(gw, cx, cz, rc.baseY + rc.height + 0.01) && near(gw.groundHeight(cx, cz), rc.baseY, 1e-6), `ground ${gw.groundHeight(cx, cz).toFixed(2)}`);
  }
  { // resolve: from the axis, and from many points around a column that stands near a wall, the circle ends up free
    const stuck = [];
    for (const [c, x0, z0] of [[gr.columns[0], 1.8, 13.25], [gr.columns[1], 4.0, 13.25]]) {
      const r = gw.resolve(x0, z0, c.baseY, R, CLIMB, BODY);
      if (!Number.isFinite(r.x) || !Number.isFinite(r.z) || gw.blocked(r.x, r.z, c.baseY, R - 1e-4, CLIMB, BODY)) stuck.push(`${c.shape} centre`);
    }
    for (let x = 0.8; x <= 3.0; x += 0.1) for (let z = 12.4; z <= 14.2; z += 0.1) {
      const r = gw.resolve(x, z, 0.9, R, CLIMB, BODY);
      if (gw.blocked(r.x, r.z, 0.9, R - 1e-4, CLIMB, BODY)) stuck.push(`(${x.toFixed(1)},${z.toFixed(1)})`);
    }
    report('column', 'resolve pushes a circle out of a column from its axis and beside a wall, leaving no overlap', !stuck.length, stuck.slice(0, 4).join(' ') || 'clear');
  }

  // solid query (used by the indirect light)
  {
    const solid = makeSolid(gr), [, , fc, rw, , fw] = gr.columns;
    report('column', 'solid: inside each column at mid height, free outside it, and a square corner counts as inside', solid(1.8, 2.7, 13.25) && !solid(1.8 + 0.7, 2.7, 13.25) && solid(4.0 + 0.5, 2.7, 13.25 + 0.45) && solid(6.2, 2.7, 13.25) && solid(9.8, 1.5, 13.25), '');
    report('column', 'solid: the funnel is narrow low and wide high (0.7 m from the axis: free 0.1 m up, solid 3.2 m up)', !solid(6.2 + 0.7, fc.baseY + 0.1, 13.25) && solid(6.2 + 0.7, fc.baseY + 3.2, 13.25), '');
    report('column', 'solid: above the top of a wet column and below the ceiling is free', !solid(9.8, rw.baseY + rw.height + 0.1, 13.25) && !solid(14.2, fw.baseY + fw.height + 0.1, 13.25), `top ${(rw.baseY + rw.height).toFixed(2)}`);
  }

  // mesh: the columns add triangles after the grid's, and nothing else changes
  {
    const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
    const j0 = gal(); j0.objects = j0.objects.filter((o) => o.type !== 'column' && o.type !== 'railing' && o.type !== 'ladder' && o.type !== 'spiralStair' && o.type !== 'prop'); // the railings are appended after the columns
    const a = buildSurfaces(parseRoom(JSON.stringify(j0)), mat), b = buildSurfaces(gr, mat);
    const nv = b.pos.length / 3, n0 = a.pos.length / 3;
    const same = a.pos.every((v, i) => v === b.pos[i]) && a.idx.every((v, i) => v === b.idx[i]);
    report('column', 'mesh: the grid part is unchanged and the columns add vertices and triangles', same && nv > n0 && b.idx.length > a.idx.length, `${n0} -> ${nv} vertices, ${a.idx.length / 3} -> ${b.idx.length / 3} triangles`);
    const okLen = b.pos.length === b.nor.length && b.pos.length === b.col.length && b.uv.length === (2 * b.pos.length) / 3 && b.idx.every((v) => v >= 0 && v < nv) && [b.pos, b.nor, b.uv, b.col].every((arr) => arr.every(Number.isFinite));
    report('column', 'mesh: attribute lengths agree, indices are valid, every number is finite', okLen, '');
    let flat = 0, inward = 0, badN = 0;
    for (let t = a.idx.length; t < b.idx.length; t += 3) {
      const [i, j, k] = [b.idx[t], b.idx[t + 1], b.idx[t + 2]], P = (q) => b.pos.slice(3 * q, 3 * q + 3);
      const [p, q, r] = [P(i), P(j), P(k)], e1 = q.map((v, m) => v - p[m]), e2 = r.map((v, m) => v - p[m]);
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (Math.hypot(...cr) < 1e-9) { flat++; continue; }
      const n = [0, 1, 2].map((m) => b.nor[3 * i + m] + b.nor[3 * j + m] + b.nor[3 * k + m]);
      if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] <= 0) inward++;
    }
    for (let v = n0; v < nv; v++) if (!near(Math.hypot(b.nor[3 * v], b.nor[3 * v + 1], b.nor[3 * v + 2]), 1, 1e-6)) badN++;
    report('column', 'mesh: no column triangle is flat or wound against its normal, every column normal has length 1', !flat && !inward && !badN, `flat ${flat} inward ${inward} bad normals ${badN}`);
    const wet = gr.columns[5], [wx, wz] = wet.center, ring = (y) => { const d = []; for (let v = n0; v < nv; v++) if (near(b.pos[3 * v + 1], y, 1e-6) && Math.hypot(b.pos[3 * v] - wx, b.pos[3 * v + 2] - wz) < 1.2) d.push(Math.hypot(b.pos[3 * v] - wx, b.pos[3 * v + 2] - wz)); return d; };
    const lo = ring(wet.baseY), hi = ring(wet.baseY + wet.height);
    report('column', 'mesh: the wet funnel is 0.45 m wide at the foot and 0.95 m at the top', lo.length && hi.length && near(Math.max(...lo), 0.45, 1e-6) && near(Math.max(...hi), 0.95, 1e-6), `foot ${Math.max(...lo).toFixed(3)} top ${Math.max(...hi).toFixed(3)}`);
    let capsWet = 0, capsDry = 0;
    for (let v = n0; v < nv; v++) if (b.nor[3 * v + 1] === 1) { if (near(b.pos[3 * v + 1], 3.9, 1e-6)) capsWet++; if (near(b.pos[3 * v + 1], 4.5, 1e-6)) capsDry++; }
    report('column', 'mesh: a wet column has an upward top at 3.9 m; a dry column that meets the ceiling has none', capsWet > 0 && capsDry === 0, `wet cap vertices ${capsWet}, dry ${capsDry}`);
  }
}

// first hit of a ray with the mesh (two-sided Moller-Trumbore); null when nothing is hit within tmax
const rayHit = (m, o, d, tmax) => {
  let best = null;
  for (let t = 0; t < m.idx.length; t += 3) {
    const P = (k) => m.pos.slice(3 * m.idx[t + k], 3 * m.idx[t + k] + 3), a = P(0), b = P(1), c = P(2);
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
    const p = [d[1] * e2[2] - d[2] * e2[1], d[2] * e2[0] - d[0] * e2[2], d[0] * e2[1] - d[1] * e2[0]];
    const det = e1[0] * p[0] + e1[1] * p[1] + e1[2] * p[2];
    if (Math.abs(det) < 1e-12) continue;
    const s = [o[0] - a[0], o[1] - a[1], o[2] - a[2]], u = (s[0] * p[0] + s[1] * p[1] + s[2] * p[2]) / det;
    if (u < 0 || u > 1) continue;
    const q = [s[1] * e1[2] - s[2] * e1[1], s[2] * e1[0] - s[0] * e1[2], s[0] * e1[1] - s[1] * e1[0]];
    const v = (d[0] * q[0] + d[1] * q[1] + d[2] * q[2]) / det;
    if (v < 0 || u + v > 1) continue;
    const tt = (e2[0] * q[0] + e2[1] * q[1] + e2[2] * q[2]) / det;
    if (tt > 1e-6 && tt <= tmax && (best === null || tt < best)) best = tt;
  }
  return best;
};

// 18. window rows and niches (components-plan item 9): parser, solid query, mesh (ray probes), real walking. Fixtures are in-memory.
{
  const read = (f) => JSON.parse(fs.readFileSync(path.join(here, 'rooms', f), 'utf8'));
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const gal = () => read('component-gallery.room.json');
  const wrows = (j) => j.objects.filter((o) => o.type === 'windowRow');
  const gr = parseRoom(JSON.stringify(gal())), gw = createWorld(gr), solid = makeSolid(gr);
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const mesh = buildSurfaces(gr, mat);


  report('window', 'the gallery holds four window rows: eight openings, sixteen mouths', wrows(gal()).length === 4 && gr.windowApertures.length === 8 && gr.windowMouths.size === 16, `${gr.windowApertures.length} openings, ${gr.windowMouths.size} mouths`);

  // parser: the message names the room, the object's index in the file, the type and the field
  const bad = (name, n, edit, ...needles) => {
    const j = gal(), o = wrows(j)[n];
    edit(o, j);
    const { msg } = load(j);
    report('window', name, !!msg && ['component-gallery', `object ${j.objects.indexOf(o)}`, '(windowRow)', ...needles].every((x) => msg.includes(x)), msg || 'no error');
  };
  bad('unknown mode is rejected', 0, (o) => { o.mode = 'glass'; }, 'mode');
  bad('count 0 is rejected', 0, (o) => { o.count = 0; }, 'count');
  bad('count 1e20 is rejected at once', 0, (o) => { o.count = 1e20; }, 'count');
  bad('cell 1e20 is rejected at once', 0, (o) => { o.cell = [1e20, 40]; }, 'cell');
  bad('width 1e20 is rejected at once', 0, (o) => { o.width = 1e20; }, 'width');
  bad('width 1e-9 is rejected', 0, (o) => { o.width = 1e-9; }, 'width', '0.001');
  bad('width that is not whole cells is rejected', 0, (o) => { o.width = 0.75; }, 'width', 'cells');
  bad('several openings with gap 0 are rejected', 0, (o) => { o.gap = 0; }, 'gap');
  bad('head not above sill is rejected', 0, (o) => { o.head = 1.05; }, 'sill', 'head');
  bad('head above the ceiling is rejected', 0, (o) => { o.head = 4.6; }, 'head', 'ceiling');
  bad('sill below the floor is rejected', 0, (o) => { o.sill = 0.5; }, 'sill', 'floor');
  bad('niche without depth is rejected', 1, (o) => { delete o.depth; }, 'depth', 'niche');
  bad('niche that leaves no back wall is rejected (outside wall needs 0.35 m)', 1, (o) => { o.depth = 1.2; }, 'depth', 'back wall');
  bad('through opening with a depth is rejected', 0, (o) => { o.depth = 0.5; }, 'depth');
  bad('an entry that is not wall is rejected', 0, (o) => { o.cell = [2, 38]; }, 'not wall');
  bad('two rows on the same wall cell are rejected', 0, (o, j) => { j.objects.push({ ...o }); }, 'already belongs');
  bad('openings that touch are rejected (a row in the post cell)', 0, (o, j) => { j.objects.push({ type: 'windowRow', cell: [4, 40], side: 'N', mode: 'niche', count: 1, width: 0.5, sill: 1.05, head: 3.15, depth: 0.5 }); o.sill = o.sill; }, 'touches another opening');
  { const j = gal(); j.grids.plan[41] = j.grids.plan[41].slice(0, 3) + '.' + j.grids.plan[41].slice(4); const { msg } = load(j); report('window', 'a wall that is thicker behind one cell of an opening is rejected', !!msg && msg.includes('equally thick') && msg.includes('(windowRow)'), msg || 'no error'); }
  { const j = gal(); j.objects = [...wrows(j), ...j.objects.filter((o) => o.type !== 'windowRow')].reverse(); const { room: rm, msg } = load(j); report('window', 'the order of the objects does not change the result', !!rm && rm.windowApertures.length === 8, msg || 'loads'); }

  // review fixes: smallest depth, ramps at the mouths, light sources of openings that lead outside
  bad('niche depth 1e-20 is rejected', 1, (o) => { o.depth = 1e-20; }, 'depth', '0.001');
  { const j = gal(); j.objects.push({ type: 'windowRow', cell: [3, 13], side: 'N', mode: 'niche', count: 1, width: 1.0, sill: 1.05, head: 3.15, depth: 0.001 }); const { msg } = load(j); report('window', 'a niche exactly 0.001 m deep loads', !msg, msg || 'loads'); }
  { const j = gal(); const r = j.objects.find((o) => o.type === 'ramp'); r.z = [9, 12]; j.objects.push({ type: 'windowRow', cell: [3, 13], side: 'N', mode: 'through', count: 1, width: 1.0, sill: 1.05, head: 3.15 }); const { msg } = load(j); report('window', 'an opening with a ramp cell in front of it is rejected', !!msg && msg.includes('(windowRow)') && msg.includes('ramp'), msg || 'no error'); }
  { const j = gal(); j.objects = j.objects.filter((o) => o.type !== 'stairs'); const r = j.objects.find((o) => o.type === 'ramp'); r.z = [15, 16]; j.objects.push({ type: 'windowRow', cell: [3, 13], side: 'N', mode: 'through', count: 1, width: 1.0, sill: 1.05, head: 3.15 }); const { msg } = load(j); report('window', 'an opening through an inner wall that ends on a ramp is rejected', !!msg && msg.includes('(windowRow)') && msg.includes('ramp'), msg || 'no error'); }
  { const j = gal(); j.objects = j.objects.filter((o) => o.type !== 'stairs'); j.grids.floor[15] = j.grids.floor[15].slice(0, 3) + '99' + j.grids.floor[15].slice(5); j.objects.push({ type: 'windowRow', cell: [3, 13], side: 'N', mode: 'niche', count: 1, width: 1.0, sill: 1.05, head: 3.15, depth: 0.3 }); const { msg } = load(j); report('window', 'a niche in an inner wall may have higher floor behind it (it has no far mouth)', !msg, msg || 'loads'); }
  {
    const ext = gr.sources.filter((s) => s.type === 'opening' && s.wall === 'S');
    report('window', 'each through opening that leads outside declares an opening of the far wall (gallery: four, S wall, cells 2-4, 5-7, 18-20, 21-23)', ext.length === 4 && ext[0].from === 2 && ext[0].to === 4 && ext[1].from === 5 && ext[1].to === 7 && ext[2].from === 18 && ext[3].to === 23 && ext[0].sill === 1.05 && ext[0].head === 3.15 && gr.sources.length === gal().objects.filter((o) => o.type === 'sun' || o.type === 'opening').length + 4, `${ext.length} derived`);
    const j = gal(); j.objects.push({ type: 'windowRow', cell: [3, 13], side: 'N', mode: 'through', count: 1, width: 1.0, sill: 1.05, head: 3.15 });
    report('window', 'niches and openings through an inner wall declare no opening', parseRoom(JSON.stringify(j)).sources.length === gr.sources.length && gr.sources.filter((s) => s.wall === 'S').length === 4, '');
    const N = 17, rows = [];
    for (let z = 0; z < N; z++) rows.push(Array.from({ length: N }, (_, x) => (x >= 3 && x <= 13 && z >= 3 && z <= 13 ? '.' : '#')).join(''));
    const wr = (side, cell) => ({ type: 'windowRow', cell, side, mode: 'through', count: 1, width: 1.0, sill: 1.0, head: 2.0 });
    const only = parseRoom(JSON.stringify({ id: 'lit-by-windows', unit: 0.5, ceiling: 4, grids: { plan: rows }, objects: [{ type: 'camera', name: 'main', pos: [4, 1.6, 4], look: [8, 1.6, 8] }, wr('S', [6, 2]), wr('N', [6, 14]), wr('E', [2, 6]), wr('W', [14, 6])] }));
    const got = only.sources.map((s) => `${s.wall}${s.from}-${s.to}`).sort().join(' ');
    report('window', 'a room lit only by its windows loads, with an opening on the far wall of each (N, S, E, W; cells 6-8)', got === 'E6-8 N6-8 S6-8 W6-8' && only.sources.every((s) => s.type === 'opening'), got);
  }

  // solid query
  const free = (x, y, z) => !solid(x, y, z);
  report('window', 'solid: the cavity of a dry through opening is free along the whole wall, and the sill, the head wall and the post are solid', free(1.5, 2, 20.1) && free(1.5, 2, 21.4) && !free(1.5, 1.0, 20.7) && !free(1.5, 3.3, 20.7) && !free(2.25, 2, 20.7), '');
  report('window', 'solid: a niche is free to its depth (0.8 m) and solid behind it', free(5.0, 2, 20.4) && !free(5.0, 2, 20.9) && !free(5.0, 2, 21.4), '');
  report('window', 'solid: the wet openings (sill 0.45 m, below the 0.6 m water) are free inside and solid below the sill', free(9.5, 1.5, 20.7) && free(13.0, 1.5, 20.4) && !free(9.5, 0.4, 20.7) && !free(13.0, 1.5, 21.0), '');

  // mesh: rays from the floor cell in front of the wall, straight into the wall (z 19.9 -> south)
  {
    const probe = (x, y) => rayHit(mesh, [x, y, 19.9], [0, 0, 1], 3);
    const t = [['dry through, centre', probe(1.5, 2.0)], ['dry niche, centre', probe(5.0, 2.0)], ['below the sill', probe(1.5, 1.0)], ['on the post', probe(2.25, 2.0)], ['above the head', probe(1.5, 3.3)], ['wet through', probe(9.5, 1.5)], ['wet niche', probe(13.0, 1.5)]];
    const ok = t[0][1] === null && near(t[1][1], 0.9, 1e-3) && near(t[2][1], 0.1, 1e-3) && near(t[3][1], 0.1, 1e-3) && near(t[4][1], 0.1, 1e-3) && t[5][1] === null && near(t[6][1], 0.9, 1e-3);
    report('window', 'mesh: a ray through a through opening hits nothing, in a niche it hits the back wall at 0.8 m, below the sill, on the post and above the head it hits the wall face', ok, t.map(([n, v]) => `${n} ${v === null ? 'none' : v.toFixed(3)}`).join('; '));
    let flat = 0, inward = 0;
    for (let k = 0; k < mesh.idx.length; k += 3) {
      const [i, j, q] = [mesh.idx[k], mesh.idx[k + 1], mesh.idx[k + 2]], P = (v) => mesh.pos.slice(3 * v, 3 * v + 3);
      const [p0, p1, p2] = [P(i), P(j), P(q)], e1 = p1.map((v, m) => v - p0[m]), e2 = p2.map((v, m) => v - p0[m]);
      const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      if (Math.hypot(...cr) < 1e-9) { flat++; continue; }
      const n = [0, 1, 2].map((m) => mesh.nor[3 * i + m] + mesh.nor[3 * j + m] + mesh.nor[3 * q + m]);
      if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] <= 0) inward++;
    }
    report('window', 'mesh: no triangle is flat or wound against its normal, attributes agree', !flat && !inward && mesh.pos.length === mesh.nor.length && mesh.uv.length === (2 * mesh.pos.length) / 3 && mesh.idx.every((v) => v < mesh.pos.length / 3), `flat ${flat} inward ${inward}`);
  }

  // an opening that runs through an inner wall: free from both sides, and its two mouths are cut
  {
    const j = gal(); j.objects.push({ type: 'windowRow', cell: [3, 13], side: 'N', mode: 'through', count: 1, width: 1.0, sill: 1.05, head: 3.15 });
    const rm = parseRoom(JSON.stringify(j)), sd = makeSolid(rm), m = buildSurfaces(rm, mat);
    const there = rayHit(m, [2.0, 2.0, 6.4], [0, 0, 1], 2.0), back = rayHit(m, [2.0, 2.0, 7.6], [0, 0, -1], 2.0), low = rayHit(m, [2.0, 1.0, 6.4], [0, 0, 1], 2.0);
    report('window', 'an opening through an inner wall is free from end to end and cut on both faces', !sd(2.0, 2, 6.7) && !sd(2.0, 2, 7.4) && sd(2.0, 1.0, 7.0) && there === null && back === null && near(low, 0.1, 1e-3), `rays ${there} ${back} ${low}`);
  }

  // all four sides: a thick wall on each side of a small room, one through opening in each
  {
    const N = 17, rows = [];
    for (let z = 0; z < N; z++) rows.push(Array.from({ length: N }, (_, x) => (x >= 3 && x <= 13 && z >= 3 && z <= 13 ? '.' : '#')).join(''));
    const objects = [{ type: 'sun', dir: [0.3, -1, 0.2] }, { type: 'camera', name: 'main', pos: [4, 1.6, 4], look: [8, 1.6, 8] }];
    const sides = [['S', [6, 2], 'z', -1], ['N', [6, 14], 'z', 1], ['E', [2, 6], 'x', -1], ['W', [14, 6], 'x', 1]];
    for (const [side, cell] of sides) objects.push({ type: 'windowRow', cell, side, mode: 'through', count: 1, width: 1.0, sill: 1.0, head: 2.0 });
    const rm = parseRoom(JSON.stringify({ id: 'sides', unit: 0.5, ceiling: 4, grids: { plan: rows }, objects }));
    const sd = makeSolid(rm), m = buildSurfaces(rm, mat), c = N * 0.25; // plan centre 4.25 m
    const out = [];
    for (const [side, cell, axis, dir] of sides) {
      const ap = rm.windowApertures.find((a) => a.side === side);
      const mid2 = axis === 'z' ? [(cell[0] + 1) * 0.5, 1.5, dir === -1 ? 0.75 : 7.75] : [dir === -1 ? 0.75 : 7.75, 1.5, (cell[1] + 1) * 0.5];
      const behind = axis === 'z' ? [mid2[0], 1.5, mid2[2] - dir * 0.4] : [mid2[0] - dir * 0.4, 1.5, mid2[2]];
      const o = axis === 'z' ? [mid2[0], 1.5, c - dir * 0] : [c, 1.5, mid2[2]], d = axis === 'z' ? [0, 0, dir] : [dir, 0, 0];
      const origin = axis === 'z' ? [mid2[0], 1.5, dir === -1 ? 1.75 : 6.75] : [dir === -1 ? 1.75 : 6.75, 1.5, mid2[2]];
      const hitOpen = rayHit(m, origin, d, 3.0), lowO = [origin[0], 0.5, origin[2]], hitLow = rayHit(m, lowO, d, 3.0);
      if (sd(...mid2) || sd(...behind) || !sd(mid2[0], 3.0, mid2[2]) || hitOpen !== null || !(hitLow > 0 && hitLow < 0.3) || !ap) out.push(side);
    }
    report('window', 'all four sides work: free inside the cavity, solid above it, a ray through it hits nothing and a ray under the sill hits the wall face', !out.length, out.length ? `wrong: ${out.join(' ')}` : 'N E S W');
  }

  // real walking: the opening is not a doorway; the wall still blocks
  const walkTo = (x, z0, intent, secs) => { let s = initialState(gw, x, z0, gw.groundHeight(x, z0) + BODY, Math.PI, 0); for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, intent, mid, gw, FIXED_DT); if (!Number.isFinite(s.z)) break; } return s; };
  for (const [x, label] of [[1.5, 'dry through opening'], [5.0, 'dry niche'], [9.5, 'wet through opening'], [13.0, 'wet niche']]) {
    const s = walkTo(x, 18.5, FWD, 4), want = 20.0 - R;
    report('window', `walking south into the ${label} stops at the wall face`, s.z > 19.0 && near(s.z, want, 1e-3), `end z ${s.z.toFixed(3)} (want ${want.toFixed(3)})`);
  }
  {
    let s = initialState(gw, 3.0, 19.6, gw.groundHeight(3.0, 19.6) + BODY, Math.PI, 0), deepest = 0, overlap = false;
    for (let i = 0; i < 2 * 120; i++) { s = step(s, { moveX: 1, moveZ: 1, lookDX: 0, lookDY: 0 }, mid, gw, FIXED_DT); deepest = Math.max(deepest, s.z); if (gw.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap = true; }
    report('window', 'walking diagonally along the window wall slides, never enters an opening, never overlaps', Math.abs(s.x - 3.0) > 0.5 && deepest <= 20.0 - R + 1e-3 && !overlap, `x ${s.x.toFixed(2)} deepest z ${deepest.toFixed(3)}`);
    report('window', 'the cavity is not floor: no ground height inside a window cell, and blocked() stays true there', !Number.isFinite(gw.groundHeight(1.5, 20.7)) && gw.blocked(1.5, 20.7, 0.9, R, CLIMB, BODY), '');
  }
}
// 19. arch openings (components-plan item 10): profile maths, parser, solid query, mesh (ray probes), real walking, four sides, raised exit.
{
  const read = (f) => JSON.parse(fs.readFileSync(path.join(here, 'rooms', f), 'utf8'));
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const gal = () => read('component-gallery.room.json');
  const gr = parseRoom(JSON.stringify(gal())), gw = createWorld(gr), solid = makeSolid(gr);
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const mesh = buildSurfaces(gr, mat);
  const doorways = (j) => j.objects.filter((o) => o.type === 'doorway');
  // the circle of an arch from its three numbers, written out here and not taken from the code under test
  const circ = (W, H, rise) => { const a = W / 2, Rr = (a * a + rise * rise) / (2 * rise); return { a, Rr, spring: H - rise, head: (s) => H - Rr + Math.sqrt(Math.max(0, Rr * Rr - (s - a) ** 2)), half: (h) => Math.sqrt(Rr * Rr - (h - (H - Rr)) ** 2) }; };
  const ARCH = [
    { name: 'round dry', x0: 1.5, base: 0.9, W: 2, H: 2.2, rise: 1.0 }, { name: 'segmental dry', x0: 4.5, base: 0.9, W: 2, H: 2.0, rise: 0.5 },
    { name: 'round wet', x0: 9.5, base: 0.3, W: 2, H: 2.2, rise: 1.0 }, { name: 'segmental wet', x0: 12.5, base: 0.3, W: 2, H: 2.0, rise: 0.5 },
  ].map((a) => ({ ...a, c: circ(a.W, a.H, a.rise), cx: a.x0 + a.W / 2 }));

  report('arch', 'the gallery holds four arches (4 x 2 cells each); archCells holds 32 cells and each descriptor has the right bounds and floor', gr.arches.length === 4 && gr.archCells.size === 32 && gr.arches.every((a, i) => a.axis === 'x' && near(a.x0, ARCH[i].x0, 1e-9) && near(a.x1, ARCH[i].x0 + 2, 1e-9) && a.z0 === 16 && a.z1 === 17 && near(a.baseY, ARCH[i].base, 1e-6) && a.cells.length === 8), `${gr.arches.length} arches, ${gr.archCells.size} cells`);

  // profile: exact on the circle at its samples, within 5 mm in between, never above the circle, segments of at most 0.25 m
  {
    const p = makeArchProfile(2, 2.2, 1), c = circ(2, 2.2, 1), n = p.length - 1;
    report('arch', 'profile: ends at the spring line, crown exact, left-right symmetric, strictly rising in s, finite, segments of at most 0.25 m', near(p[0][1], 1.2, 1e-12) && near(p[n][1], 1.2, 1e-12) && p[0][0] === 0 && p[n][0] === 2 && p[n / 2][1] === 2.2 && p.every((q, i) => Number.isFinite(q[0]) && Number.isFinite(q[1]) && (i === 0 || q[0] > p[i - 1][0] && Math.hypot(q[0] - p[i - 1][0], q[1] - p[i - 1][1]) <= 0.25 + 1e-9)) && p.every((q, i) => near(q[0], 2 - p[n - i][0], 1e-9) && near(q[1], p[n - i][1], 1e-9)), `${n} segments`);
    // the error of a chord is measured across the curve (near the jambs the curve is steep, so the same error is larger in height)
    let worst = 0, outside = 0;
    for (let k = 0; k <= 800; k++) { const s = 2 * k / 800, h = archHeadAt(p, s), r = Math.hypot(s - 1, h - 1.2); worst = Math.max(worst, 1 - r); if (r > 1 + 1e-9) outside++; }
    report('arch', 'profile: every point of the polyline is inside the true circle and at most 5 mm from it (measured across the curve); s = 0.5 gives 2.066 m', worst <= 0.005 + 1e-9 && outside === 0 && near(archHeadAt(p, 0.5), 2.066025, 0.015), `worst ${(worst * 1000).toFixed(2)} mm, ${outside} outside`);
    const wide = archClearSpan(p, 1.0), part = archClearSpan(p, 1.6), h16 = c.half(1.6);
    report('arch', 'archClearSpan: whole width at or below the spring line, the circle\'s chord at 1.6 m, nothing at or above the crown', wide[0] === 0 && wide[1] === 2 && near(part[0], 1 - h16, 0.003) && near(part[1], 1 + h16, 0.003) && archClearSpan(p, 2.2) === null && archClearSpan(p, 3) === null, `[${part[0].toFixed(4)}, ${part[1].toFixed(4)}] (want ${(1 - h16).toFixed(4)}..${(1 + h16).toFixed(4)})`);
    const throws = (...a) => { try { makeArchProfile(...a); return false; } catch (e) { return e instanceof RangeError; } };
    report('arch', 'profile: rise above half the width, rise 0, width 1e20 and NaN are rejected before any tessellation', throws(2, 2.2, 1.5) && throws(2, 2.2, 0) && throws(1e20, 2.2, 1) && throws(2, 2.2, NaN) && throws(2, 1, 1), '');
  }

  // parser: the message names the room, the object's index in the file, the type and the field
  const bad = (name, n, edit, ...needles) => {
    const j = gal(), o = doorways(j)[n];
    edit(o, j);
    const { msg } = load(j);
    report('arch', name, !!msg && ['component-gallery', `object ${j.objects.indexOf(o)}`, '(doorway)', ...needles].every((x) => msg.includes(x)), msg || 'no error');
  };
  const rowSet = (rows, r, c, ch) => { rows[r] = rows[r].slice(0, c) + ch + rows[r].slice(c + 1); };
  const ok = (name, edit, extra = () => true) => { const j = gal(); edit(doorways(j)[2], j); const { room: rm, msg } = load(j); report('arch', name, !!rm && extra(rm), msg || 'loads'); };
  bad('archRise -0.1 is rejected', 2, (o) => { o.archRise = -0.1; }, 'archRise');
  bad('archRise 1e-20 is rejected', 2, (o) => { o.archRise = 1e-20; }, 'archRise', '0.001');
  bad('a rise above half the width is rejected', 2, (o) => { o.archRise = 1.5; }, 'archRise', 'width');
  bad('a spring line below 0.001 m (height = archRise) is rejected', 2, (o) => { o.height = 1.0; }, 'height', 'archRise');
  bad('a crown above the ceiling is rejected', 2, (o) => { o.height = 3.7; }, 'height', 'ceiling');
  bad('width 1e20 is rejected at once', 2, (o) => { o.width = 1e20; }, 'width');
  bad('cell 1e20 is rejected at once', 2, (o) => { o.cell = [1e20, 32]; }, 'cell');
  bad('a width that is not whole cells is rejected', 2, (o) => { o.width = 0.75; }, 'width', 'cells');
  bad('a wall that is thicker at one side of the arch is rejected', 2, (o, j) => rowSet(j.grids.plan, 34, 4, '#'), 'equally thick', 'fields "cell" and "width"');
  bad('a floor that is not flat under the arch is rejected', 2, (o, j) => rowSet(j.grids.floor, 33, 4, '7'), 'not flat', 'fields "cell" and "width"');
  bad('a missing jamb (floor beside the arch) is rejected', 2, (o, j) => { rowSet(j.grids.plan, 32, 2, '.'); rowSet(j.grids.plan, 33, 2, '.'); }, 'solid wall', 'fields "cell" and "width"');
  bad('a ramp cell at a mouth is rejected', 2, (o, j) => j.objects.push({ type: 'ramp', x: [3, 4], z: [31, 31], dir: 'S', from: 0.9, to: 0.9 }), 'ramp', 'fields "cell" and "side"');
  {
    const j = gal(); j.objects.push({ type: 'ramp', x: [3, 4], z: [32, 33], dir: 'S', from: 0.9, to: 0.9 }); const { msg } = load(j);
    report('arch', 'a ramp inside the arch is rejected', !!msg && msg.includes('ramp') && msg.includes('doorway'), msg || 'no error');
  }
  for (const first of [false, true]) { // another doorway that carves the jamb: the answer does not depend on the order of the objects
    const j = gal(), d = { type: 'doorway', cell: [2, 32], side: 'N', width: 0.5, height: 2.0 };
    if (first) j.objects.splice(0, 0, d); else j.objects.push(d);
    const { msg } = load(j);
    report('arch', `another doorway that carves the jamb is rejected (${first ? 'listed first' : 'listed last'})`, !!msg && msg.includes('solid wall') && msg.includes('component-gallery'), msg || 'no error');
  }
  ok('archRise 0 is the old flat doorway: three arches left, the cells stay carved', (o) => { o.archRise = 0; }, (rm) => rm.arches.length === 3 && rm.doorHeights.size === 12 + 24 + 8);
  ok('a crown exactly at the ceiling loads, and no triangle degenerates there', (o) => { o.height = 3.6; }, (rm) => {
    const m = buildSurfaces(rm, mat); let flat = 0;
    for (let t = 0; t < m.idx.length; t += 3) { const P = (k) => m.pos.slice(3 * m.idx[t + k], 3 * m.idx[t + k] + 3), a = P(0), b = P(1), c = P(2); const e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]); const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; if (Math.hypot(...cr) < 1e-10) flat++; }
    return flat === 0;
  });
  ok('two flat floors of different height at the two mouths are allowed', (o, j) => { for (const r of [34, 35]) for (const c of [3, 4, 5, 6]) rowSet(j.grids.floor, r, c, '8'); });

  // a 5 mm chord error across the curve is 0.005 / cos(angle from vertical) in height: the margin of a probe below the curve
  const vmargin = (A, s) => 0.005 / Math.max(0.05, (A.c.head(s) - (A.H - A.c.Rr)) / A.c.Rr) + 0.003;
  // solid query: free under the curve, solid above it and beside it, the same along the whole passage
  {
    let wrong = [];
    for (const A of ARCH) for (const z of [16.1, 16.5, 16.9]) {
      const at = (s, y) => solid(A.x0 + s, A.base + y, z);
      if (at(1.0, A.c.head(1.0) - 0.01) || !at(1.0, A.c.head(1.0) + 0.01) || !at(1.0, A.H + 0.2)) wrong.push(`${A.name} crown z ${z}`);
      for (const s of [0.05, 0.1, 0.3, 0.5, 0.75, 1.25, 1.5, 1.7, 1.95]) { const h = A.c.head(s); if (at(s, h - vmargin(A, s)) || !at(s, h + 0.003)) wrong.push(`${A.name} s ${s} z ${z}`); }
      if (!solid(A.x0 - 0.1, A.base + 1.0, z) || !solid(A.x0 + 2.1, A.base + 1.0, z) || !solid(A.x0 + 1, A.base - 0.1, z)) wrong.push(`${A.name} jamb/floor z ${z}`);
    }
    report('arch', 'solid query: free just under the true curve and solid just above it at nine lateral positions, in all four arches and along the passage (not the crown height)', !wrong.length, wrong.slice(0, 4).join('; ') || '4 arches x 3 depths x 9 positions');
    const A = ARCH[0];
    report('arch', 'solid query: the examples (round dry: crown 3.1 m, spring line 2.1 m, floor 0.9 m)', !solid(2.5, 2.8, 16.5) && solid(2.5, 3.2, 16.5) && solid(1.6, 2.8, 16.5) && !solid(1.6, 2.0, 16.5) && solid(1.4, 2.0, 16.5) && solid(2.5, 0.8, 16.5), '');
  }

  // mesh: a ray along the passage passes under the curve and meets the wall face above it, at every lateral position
  {
    const wrong = [];
    for (const A of ARCH) for (const s of [0.1, 0.15, 0.5, 1.0, 1.4, 1.85, 1.95]) {
      const x = A.x0 + s, y0 = A.base + A.c.head(s);
      if (y0 + 0.03 >= 4.5) continue;
      for (const [z0, d] of [[17.6, -1], [15.4, 1]]) {
        const under = rayHit(mesh, [x, y0 - 0.03, z0], [0, 0, d], 2.4), over = rayHit(mesh, [x, y0 + 0.03, z0], [0, 0, d], 2.4);
        if (under !== null) wrong.push(`${A.name} s ${s} under, hit ${under.toFixed(2)}`);
        if (over === null || !near(over, 0.6, 2e-3)) wrong.push(`${A.name} s ${s} over, ${over}`);
      }
      const up = rayHit(mesh, [x, A.base + 0.5, 16.5], [0, 1, 0], 3.5);
      if (up === null || !near(up, A.c.head(s) - 0.5, vmargin(A, s))) wrong.push(`${A.name} s ${s} soffit ${up}`);
    }
    for (const A of ARCH) { const side = rayHit(mesh, [A.x0 - 0.2, A.base + 1.0, 17.6], [0, 0, -1], 2.4); if (side === null || !near(side, 0.6, 2e-3)) wrong.push(`${A.name} jamb outside ${side}`); }
    report('arch', 'mesh rays: under the curve nothing is hit through the whole wall, 3 cm above it the wall face at 0.6 m, the soffit height matches the circle, from both sides', !wrong.length, wrong.slice(0, 4).join('; ') || '4 arches x 7 positions x 2 sides');
  }
  {
    let degenerate = 0, inward = 0, soffit = 0, soffitBad = 0, nonFinite = [m => m.pos, m => m.nor, m => m.uv, m => m.col].filter((f) => f(mesh).some((v) => !Number.isFinite(v))).length, badIdx = mesh.idx.filter((i) => i < 0 || i >= mesh.pos.length / 3).length;
    const lens = [mesh.pos.length / 3, mesh.nor.length / 3, mesh.col.length / 3, mesh.uv.length / 2];
    for (let t = 0; t < mesh.idx.length; t += 3) {
      const P = (k) => mesh.pos.slice(3 * mesh.idx[t + k], 3 * mesh.idx[t + k] + 3), a = P(0), b = P(1), c = P(2), nrm = mesh.nor.slice(3 * mesh.idx[t], 3 * mesh.idx[t] + 3);
      const e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]), cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const cen = [(a[0] + b[0] + c[0]) / 3, (a[1] + b[1] + c[1]) / 3, (a[2] + b[2] + c[2]) / 3];
      const A = ARCH.find((q) => cen[0] > q.x0 - 0.01 && cen[0] < q.x0 + 2.01 && cen[2] > 15.99 && cen[2] < 17.01);
      if (!A) continue;
      if (Math.hypot(...cr) < 1e-10) degenerate++;
      if (cr[0] * nrm[0] + cr[1] * nrm[1] + cr[2] * nrm[2] <= 0) inward++;
      if (cen[2] > 16.001 && cen[2] < 16.999 && cen[1] > A.base + A.c.spring + 0.02) { soffit++; const toCentre = [A.cx - cen[0], A.base + A.c.spring - 0.3 - cen[1], 0]; if (nrm[0] * toCentre[0] + nrm[1] * toCentre[1] <= 0) soffitBad++; }
    }
    report('arch', 'mesh: attributes agree in length, every number finite, indices valid; no flat triangle, none wound against its normal near the arches', nonFinite === 0 && badIdx === 0 && lens.every((l) => l === lens[0]) && degenerate === 0 && inward === 0, `flat ${degenerate}, inward ${inward}, non-finite ${nonFinite}, bad indices ${badIdx}`);
    report('arch', 'mesh: every soffit triangle faces into the opening', soffit > 100 && soffitBad === 0, `${soffit} soffit triangles, ${soffitBad} facing away`);
  }

  // real walking, from z 14.8 through the wall z 16-17 (the columns are at z 13 to 14)
  {
    const trip = (feel, x, z0, yaw, A, secs = 5) => {
      let s = initialState(gw, x, z0, gw.groundHeight(x, z0) + feel.eyeHeight, yaw, 0), overlap = 0, indep = 0;
      for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
        s = step(s, FWD, feel, gw, FIXED_DT);
        if (gw.blocked(s.x, s.z, s.y, feel.radius - 1e-4, feel.stepHeight, feel.eyeHeight)) overlap++;
        if (s.z >= 16 && s.z <= 17) { // independent clearance while the centre is inside the tunnel: the circle against the written-out circle of the arch
          const head = s.y - A.base + feel.eyeHeight;
          if (head > A.c.spring + 1e-6 && (head >= A.H || Math.abs(s.x - A.cx) > A.c.half(head) - feel.radius + 0.004)) indep++;
        }
      }
      return { s, overlap, indep };
    };
    const [rd, sg, rw] = [ARCH[0], ARCH[1], ARCH[2]];
    for (const [label, A, dx] of [['round dry, centre', rd, 0], ['round dry, 0.60 m off the axis', rd, 0.6], ['segmental dry, centre', sg, 0], ['round wet, centre', rw, 0]]) {
      const r = trip(mid, A.cx + dx, 14.8, Math.PI, A);
      report('arch', `walking south through the arch (${label}) gets to the other side; the circle never overlaps the curve`, r.s.z > 17 + R && r.overlap === 0 && r.indep === 0, `end z ${r.s.z.toFixed(2)} x ${r.s.x.toFixed(2)}, overlaps ${r.overlap}, clearance breaks ${r.indep}`);
    }
    const edge = rd.c.half(1.6) - R;
    // below the crown but too narrow: the clear width at the head (2 x half) is less than the body's diameter, so both sides press on the circle
    for (const [h, passes] of [[2.18, false], [2.17, false], [2.15, true]]) {
      const w2 = 2 * rd.c.half(h), r = trip({ ...mid, eyeHeight: h }, rd.cx, 14.8, Math.PI, rd);
      const finite = [r.s.x, r.s.z, r.s.y].every(Number.isFinite);
      report('arch', `a ${h} m body (clear width ${w2.toFixed(3)} m against a diameter of ${2 * R} m) ${passes ? 'passes' : 'does not get in'}: every step is clear, nothing is non-finite`, finite && r.overlap === 0 && (passes ? r.s.z > 17 + R : r.s.z < 16 && r.s.z > 15.6), `end z ${r.s.z.toFixed(3)} x ${r.s.x.toFixed(3)}, overlaps ${r.overlap}`);
    }
    { const r = trip(mid, rd.cx + 0.75, 14.8, Math.PI, rd); report('arch', 'walking in 0.75 m off the axis: the curve pushes the body in; it ends inside the clear stretch (|dx| <= 0.667 m)', r.s.z > 17 + R && Math.abs(r.s.x - rd.cx) <= edge + 0.004 && r.overlap === 0 && r.indep === 0, `end z ${r.s.z.toFixed(2)} x offset ${(r.s.x - rd.cx).toFixed(3)} (limit ${edge.toFixed(3)}), overlaps ${r.overlap}, clearance breaks ${r.indep}`); }
    { const r = trip({ ...mid, eyeHeight: 1.2 }, rd.cx + 0.7, 14.8, Math.PI, rd); report('arch', 'a 1.2 m body 0.7 m off the axis passes without being pushed (below the spring line the whole width is clear)', r.s.z > 17 + R && near(r.s.x, rd.cx + 0.7, 0.01) && r.overlap === 0, `end x offset ${(r.s.x - rd.cx).toFixed(3)}`); }
    { const r = trip({ ...mid, eyeHeight: 2.4 }, rd.cx, 14.8, Math.PI, rd); report('arch', 'a 2.4 m body (above the crown) stops at the mouth: z = 16 - radius', near(r.s.z, 16 - R, 2e-3) && r.overlap === 0, `end z ${r.s.z.toFixed(3)}`); }
    { const r = trip(mid, rd.cx, 18.5, 0, rd); report('arch', 'the way back (north through the arch) works the same', r.s.z < 16 - R && r.overlap === 0 && r.indep === 0, `end z ${r.s.z.toFixed(2)}`); }
    const F = BODY, base = rd.base;
    report('arch', 'blocked(): in the middle of one cell, 0.656 m off the axis is free and 0.676 m blocked (the cell is not blocked as a whole); a 1.2 m body and bodyHeight 0 are free at 0.9 m', !gw.blocked(rd.cx + edge - 0.01, 16.5, base, R, CLIMB, F) && gw.blocked(rd.cx + edge + 0.01, 16.5, base, R, CLIMB, F) && !gw.blocked(rd.cx + 0.4, 16.5, base, R, CLIMB, F) && !gw.blocked(rd.cx + 0.7, 16.5, base, R, CLIMB, 1.2) && !gw.blocked(rd.cx + 0.7, 16.5, base, R, CLIMB, 0), `edge ${edge.toFixed(4)}`);
  }

  // all four sides: one small room each, the arch 2 m wide, round, floor 0
  {
    const sides = { N: { cell: [5, 7], axis: 'x', b: [2.5, 4.5, 3.5, 4.5], from: (l, p) => [l, p], o: [3.0, 1, 0, 1], d: [0, 0, 1] }, S: { cell: [5, 8], axis: 'x', b: [2.5, 4.5, 3.5, 4.5], from: (l, p) => [l, p], o: [5.0, 1, 0, -1], d: [0, 0, -1] }, E: { cell: [8, 5], axis: 'z', b: [3.5, 4.5, 2.5, 4.5], from: (l, p) => [p, l], o: [5.0, 1, 0, -1], d: [-1, 0, 0] }, W: { cell: [7, 5], axis: 'z', b: [3.5, 4.5, 2.5, 4.5], from: (l, p) => [p, l], o: [3.0, 1, 0, 1], d: [1, 0, 0] } };
    const c = circ(2, 2.2, 1), out = [];
    for (const [side, S] of Object.entries(sides)) {
      const N = 15, band = side === 'N' || side === 'S' ? (x, z) => z === 7 || z === 8 : (x, z) => x === 7 || x === 8;
      const plan = Array.from({ length: N }, (_, z) => Array.from({ length: N }, (_, x) => (x === 0 || z === 0 || x === N - 1 || z === N - 1 || band(x, z) ? '#' : '.')).join(''));
      const { room: rm, msg } = load({ id: `arch-${side}`, unit: 0.5, ceiling: 4, grids: { plan }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1.5, 1.6, 1.5], look: [3.5, 1.6, 3.5] }, { type: 'doorway', cell: S.cell, side, width: 2.0, height: 2.2, archRise: 1.0 }] });
      if (!rm) { out.push(`${side}: ${msg}`); continue; }
      const a = rm.arches[0], w = createWorld(rm), sd = makeSolid(rm), m = buildSurfaces(rm, mat);
      if (!a || a.axis !== S.axis || ![a.x0, a.x1, a.z0, a.z1].every((v, i) => near(v, S.b[i], 1e-9))) { out.push(`${side} bounds ${a && [a.x0, a.x1, a.z0, a.z1]}`); continue; }
      const P = (l, p) => S.from(l, p), lat = (s) => 2.5 + s, mid2 = side === 'N' || side === 'S' ? 4.0 : 4.0;
      const sol = (s, y, p = mid2) => sd(...[P(lat(s), p)[0], y, P(lat(s), p)[1]]);
      if (sol(1.0, 2.0) || !sol(1.0, 2.3) || sol(0.1, c.head(0.1) - 0.01) || !sol(0.1, c.head(0.1) + 0.01) || !sol(-0.1, 1.0)) out.push(`${side} solid`);
      const bl = (off) => { const [x, z] = P(lat(1.0 + off), mid2); return w.blocked(x, z, 0, R, CLIMB, 1.6); };
      if (bl(0.6) || !bl(0.75) || bl(-0.6) || !bl(-0.75) || bl(0)) out.push(`${side} blocked`);
      const base = P(lat(1.0), 0), o = side === 'N' ? [base[0], 0, 3.0] : side === 'S' ? [base[0], 0, 5.0] : side === 'E' ? [5.0, 0, base[1]] : [3.0, 0, base[1]];
      const ray = (y) => rayHit(m, [o[0], y, o[2]], S.d, 1.9), up = rayHit(m, [P(lat(1.0), 4.0)[0], 0.5, P(lat(1.0), 4.0)[1]], [0, 1, 0], 3);
      if (ray(1.8) !== null || !near(ray(2.4), 0.5, 2e-3) || up === null || !near(up, 1.7, 1e-6)) out.push(`${side} mesh ${ray(1.8)} ${ray(2.4)} ${up}`);
      const lightOk = rm.sources.length === 1;
      if (!lightOk) out.push(`${side} sources`);
    }
    report('arch', 'all four sides (N S E W) work: descriptor bounds and axis, solid under/over the curve, off-axis blocking on both sides, rays through and onto the wall, soffit at the crown', !out.length, out.join('; ') || '4 sides');
  }

  // a raised exit: the body that steps up inside the arch raises its head with its feet (item 7, C8, for an arch)
  {
    const plan = ['##########', '#........#', '#........#', '##########', '##########', '#........#', '#........#', '##########'];
    const floor = ['0000000000', '0000000000', '0000000000', '0000000000', '0000000000', '2222222222', '2222222222', '2222222222'];
    const mk = () => ({ id: 'arch-step', unit: 0.5, ceiling: 4, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, { type: 'doorway', cell: [3, 3], side: 'N', width: 2.0, height: 1.8, archRise: 1.0 }] });
    const { room: rm, msg } = load(mk()), w = rm && createWorld(rm);
    if (!rm) report('arch', 'raised-exit fixture loads', false, msg);
    else {
      let s = initialState(w, 2.5, 1.0, w.groundHeight(2.5, 1.0) + BODY, Math.PI, 0), overlap = 0, past = false;
      for (let i = 0; i < 6 * 120; i++) { s = step(s, FWD, mid, w, FIXED_DT); if (w.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++; if (s.z > 2.5 + R) past = true; }
      report('arch', 'raised exit: walking through the arch onto a floor 0.3 m higher never leaves the head inside the curve (every step is clear) and the body gets out onto the higher floor', overlap === 0 && past && s.z > 2.5 + R && near(s.y, 0.3, 1e-6), `${overlap} overlapping steps, got past the wall: ${past}, end z ${s.z.toFixed(2)} y ${s.y.toFixed(2)}`);
      const open = rm.arches[0];
      report('arch', 'raised exit: the fixture really has the exit 0.3 m above the arch floor and a crown of 1.8 m', near(w.groundHeight(2.5, 3.2), 0.3, 1e-6) && near(open.baseY, 0, 1e-9) && near(archHeadAt(open.profile, 1.0), 1.8, 1e-9), '');
    }
  }
}
// 20. platforms and islands (components-plan item 11): one `platform` object lifts a block of floor to an exact height
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const N = 15;
  // 15 x 15 cells of 0.5 m, floor 0.3 m everywhere, water 0.6 m, platform x 5-8, z 5-8 (2.5-4.5 m)
  const mk = (objs = [{ type: 'platform', x: [5, 8], z: [5, 8], top: 0.62 }], tweak) => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('2'.repeat(N)); }
    const j = { id: 'plat', unit: 0.5, ceiling: 4, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const P = (top, extra = {}) => ({ type: 'platform', x: [5, 8], z: [5, 8], top, ...extra });
  const bad = (name, json, ...needles) => { const { msg } = load(json); report('plat', `${name} is rejected, naming ${needles.join(' and ')}`, !!msg && needles.every((n) => msg.includes(n)), msg || 'LOADED'); };
  const ok = (name, json) => { const { room: rm, msg } = load(json); report('plat', `${name} loads`, !!rm, msg || 'loads'); };

  // parser: what loads
  ok('a platform with a top that is no multiple of floorStep (0.62)', mk());
  ok('a platform on a room with no floor grid (raw floor 0)', mk([P(0.4)], (j) => { delete j.grids.floor; }));
  ok('a platform over floor of several heights (it lifts all of it to one top)', mk([P(0.9)], (j) => { setCell(j.grids.floor, 5, 5, '4'); setCell(j.grids.floor, 8, 8, '0'); }));
  ok('a rise of exactly 0.001 m', mk([P(0.301)]));
  ok('two platforms side by side with different tops (a riser between them)', mk([{ type: 'platform', x: [5, 6], z: [5, 8], top: 0.5 }, { type: 'platform', x: [7, 8], z: [5, 8], top: 0.7 }]));
  // parser: what does not
  bad('a platform with a reversed range', mk([P(0.62, { x: [8, 5] })]), 'object 2 (platform)', '"x"');
  bad('a range of 1e20 (rejected before any loop)', mk([P(0.62, { z: [5, 1e20] })]), 'object 2 (platform)', '"z"', 'outside the plan');
  bad('a platform on an outermost plan cell that is floor', mk([P(0.62, { x: [0, 3] })], (j) => { setCell(j.grids.plan, 0, 5, '.'); }), 'object 2 (platform)', 'outermost');
  { const j = mk([P(0.62)]); j.unit = 1e-4; j.objects[2] = { ...P(0.62), x: [5, 5], z: [5, 5] }; bad('a footprint smaller than 0.001 m', j, 'object 2 (platform)', '0.001'); }
  bad('a negative cell', mk([P(0.62, { x: [-1, 3] })]), 'object 2 (platform)', '"x"');
  bad('a range past the plan', mk([P(0.62, { z: [5, 15] })]), 'object 2 (platform)', 'outside the plan');
  bad('a top equal to the floor', mk([P(0.3)]), 'object 2 (platform)', '"top"');
  bad('a top below the floor', mk([P(0.1)]), 'object 2 (platform)', '"top"');
  bad('a rise of 0.0009 m', mk([P(0.3009)]), 'object 2 (platform)', '"top"', '0.001');
  bad('a top within 0.001 m of the ceiling', mk([P(3.9995)]), 'object 2 (platform)', '"top"', 'ceiling');
  bad('a platform over a wall', mk([P(0.62)], (j) => { setCell(j.grids.plan, 6, 6, '#'); }), 'object 2 (platform)', 'not floor');
  bad('a platform over a ramp', mk([{ type: 'ramp', x: [6, 7], z: [6, 7], dir: 'S', from: 0.3, to: 0.4 }, P(0.62)]), 'object 3 (platform)', 'ramp');
  bad('a platform beside a ramp (edge contact)', mk([{ type: 'ramp', x: [9, 10], z: [5, 8], dir: 'E', from: 0.3, to: 0.4 }, P(0.62)]), 'object 3 (platform)', 'ramp');
  ok('a platform that meets a ramp only at a corner', mk([{ type: 'ramp', x: [9, 10], z: [9, 10], dir: 'E', from: 0.3, to: 0.4 }, P(0.62)]));
  { const wall10 = (j) => { j.grids.plan[10] = '#'.repeat(N); }, door = { type: 'doorway', cell: [5, 10], side: 'N', width: 0.5, height: 2.2 };
    ok('a doorway in an inner wall with no platform near it', mk([door], wall10));
    bad('a platform over a doorway cell', mk([P(0.62, { z: [7, 10] }), door], wall10), 'object 2 (platform)', 'doorway cell');
    bad('a platform beside a doorway cell (edge contact)', mk([P(0.62, { z: [6, 9] }), door], wall10), 'object 2 (platform)', 'doorway cell'); }
  bad('a platform that overlaps another (either order)', mk([P(0.62), P(0.7, { x: [8, 9] })]), 'object 3 (platform)', 'overlap platform object 2');
  bad('the same overlap, objects swapped', mk([P(0.7, { x: [8, 9] }), P(0.62)]), 'object 3 (platform)', 'overlap platform object 2');
  { // a "=" opening beside the platform
    const j = mk([P(0.62, { x: [5, 8], z: [1, 4] }), { type: 'opening', wall: 'N', from: 2, to: 4, sill: 0.3, head: 2 }], (jj) => { for (const x of [3, 4]) jj.grids.plan[0] = jj.grids.plan[0].slice(0, x) + '=' + jj.grids.plan[0].slice(x + 1); });
    j.objects[2] = { type: 'platform', x: [4, 6], z: [1, 4], top: 0.62 };
    bad('a platform touching a "=" opening cell', j, 'object 2 (platform)', '"="');
  }

  { // the gallery itself: its four platforms and four cameras must stay (the in-memory fixtures above would pass without them)
    const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gwd = createWorld(gp);
    const at = [[1.0, 1.25, 0.92, 0], [9.0, 1.25, 0.32, 0.28], [6.0, 1.5, 1.42, 0], [14.0, 1.5, 0.82, 0]];
    report('plat', 'gallery: 4 platform objects (28 cells, each at its own top) with the tops 0.92 / 0.32 / 1.42 / 0.82 and the water depths 0 / 0.28 / 0 / 0, and the cameras platform-dry/wet, island-dry/wet', gp.platforms.length === 4 && gp.platforms.reduce((n, q) => n + (q.x1 - q.x0 + 1) * (q.z1 - q.z0 + 1), 0) === 28 && gp.platforms.every((q) => { for (let z = q.z0; z <= q.z1; z++) for (let x = q.x0; x <= q.x1; x++) if (gp.platformHeights.get(z * gp.w + x) !== q.top) return false; return true; }) && at.every(([x, z, h, dep]) => gwd.groundHeight(x, z) === h && near(gwd.waterDepth(x, z), dep, 1e-6)) && ['platform-dry', 'platform-wet', 'island-dry', 'island-wet'].every((n) => gp.cameras[n]), `${gp.platforms.length} platforms`);
  }
  // heights, occupancy, water with independent expected values
  const rm = parseRoom(JSON.stringify(mk())), w = createWorld(rm), sd = makeSolid(rm);
  report('plat', 'the platform top is exactly 0.62 m and the floor beside it stays 0.3 m (no rounding to floorStep)', w.groundHeight(3.5, 3.5) === 0.62 && near(w.groundHeight(2.0, 3.5), 0.3, 1e-6) && near(w.groundHeight(2.49, 3.5), 0.3, 1e-6) && w.groundHeight(2.51, 3.5) === 0.62 && near(w.groundHeight(4.49, 3.5), 0.62, 0) && near(w.groundHeight(4.51, 3.5), 0.3, 1e-6), `top ${w.groundHeight(3.5, 3.5)}, beside ${w.groundHeight(2.0, 3.5)}`);
  report('plat', 'the solid query agrees: solid at 0.5 m inside the block, free at 0.7 m, free at 0.5 m beside it', sd(3.5, 0.5, 3.5) && !sd(3.5, 0.7, 3.5) && !sd(2.0, 0.5, 3.5) && sd(2.0, 0.2, 3.5));
  report('plat', 'the file data is untouched: platformHeights holds 16 cells and the plan and floor grids are as written', rm.platformHeights.size === 16 && JSON.stringify(rm.floor) === JSON.stringify(mk().grids.floor) && JSON.stringify(rm.plan) === JSON.stringify(mk().grids.plan), `size ${rm.platformHeights.size}`);
  report('plat', 'water depth: 0 on a block 0.02 m above the water, 0.3 m beside it', w.waterDepth(3.5, 3.5) === 0 && near(w.waterDepth(2.0, 3.5), 0.3, 1e-6));
  { const r2 = parseRoom(JSON.stringify(mk([P(0.6)]))), w2 = createWorld(r2); report('plat', 'a top level with the water has depth exactly 0 and no water mesh over it (no Float32 sliver)', w2.waterDepth(3.5, 3.5) === 0 && buildWaterPlan(r2).pos.length / 12 === 169 - 16, `${buildWaterPlan(r2).pos.length / 12} water cells`); }
  { const r2 = parseRoom(JSON.stringify(mk([P(0.55)]))), w2 = createWorld(r2); report('plat', 'a top 0.05 m under the water has depth 0.05', near(w2.waterDepth(3.5, 3.5), 0.05, 1e-9)); }

  // mesh: rays and areas
  const m = buildSurfaces(rm, mat);
  const tri = (t) => { const g = (k) => [m.pos[3 * m.idx[t + k]], m.pos[3 * m.idx[t + k] + 1], m.pos[3 * m.idx[t + k] + 2]]; return [g(0), g(1), g(2)]; };
  const areaN = (a, b, c) => { const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; const l = Math.hypot(...n); return { area: l / 2, n: l ? n.map((v) => v / l) : [0, 0, 0] }; };
  const inBox = (v) => v[0] >= 2.5 - 1e-6 && v[0] <= 4.5 + 1e-6 && v[2] >= 2.5 - 1e-6 && v[2] <= 4.5 + 1e-6;
  let top = 0, riser = 0, other = 0;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = tri(t); if (!(inBox(a) && inBox(b) && inBox(c)) || a[1] > 3) continue; // the ceiling above is not part of the block
    const { area, n } = areaN(a, b, c);
    if (Math.abs(n[1]) > 0.999 && [a, b, c].every((v) => Math.abs(v[1] - 0.62) < 1e-6)) top += area;
    else if (Math.abs(n[1]) < 1e-6) riser += area; else other += area;
  }
  report('plat', 'mesh: the top face is 4 m2 at y 0.62 and the four risers total 2.56 m2 (0.32 m x 8 m); nothing else lies in the footprint box', near(top, 4, 1e-4) && near(riser, 2.56, 1e-4) && other < 1e-9, `top ${top.toFixed(4)}, risers ${riser.toFixed(4)}, other ${other.toFixed(4)}`);
  const down = rayHit(m, [3.5, 2, 3.5], [0, -1, 0], 3), beside = rayHit(m, [2.0, 2, 3.5], [0, -1, 0], 3);
  report('plat', 'mesh: a ray down hits the top at 0.62 m and the floor beside at 0.3 m', down !== null && near(2 - down, 0.62, 1e-5) && beside !== null && near(2 - beside, 0.3, 1e-5), `${down} ${beside}`);
  const sides = [[[1.5, 3.5], [1, 0], 1.0], [[5.5, 3.5], [-1, 0], 1.0], [[3.5, 1.5], [0, 1], 1.0], [[3.5, 5.5], [0, -1], 1.0]];
  const lowHit = sides.map(([o, d, t]) => rayHit(m, [o[0], 0.5, o[1]], [d[0], 0, d[1]], 1.5)), highHit = sides.map(([o, d]) => rayHit(m, [o[0], 0.7, o[1]], [d[0], 0, d[1]], 1.5));
  report('plat', 'mesh: a horizontal ray at 0.5 m meets a riser 1.0 m away from each of the four sides; at 0.7 m it passes over', lowHit.every((t) => t !== null && near(t, 1.0, 1e-5)) && highHit.every((t) => t === null), `${lowHit} / ${highHit}`);

  // water mesh
  const wArea = (r) => { const p = buildWaterPlan(r); return { area: p.pos.length / 12 * 0.25, p }; };
  const wa0 = wArea(parseRoom(JSON.stringify(mk([])))).area, wa55 = wArea(parseRoom(JSON.stringify(mk([P(0.55)])))).area, wa62 = wArea(rm), wa60 = wArea(parseRoom(JSON.stringify(mk([P(0.6)]))));
  report('plat', 'water area: 42.25 m2 with no platform and a platform under the water, 38.25 m2 when the top is level with or above the water', near(wa0, 42.25, 1e-9) && near(wa55, 42.25, 1e-9) && near(wa62.area, 38.25, 1e-9) && near(wa60.area, 38.25, 1e-9), `${wa0} ${wa55} ${wa62.area} ${wa60.area}`);
  { const p = wa62.p; let inside = 0, around = 0, yOk = true;
    for (let k = 0; k < p.idx.length; k += 3) { const cx = (p.pos[3 * p.idx[k]] + p.pos[3 * p.idx[k + 1]] + p.pos[3 * p.idx[k + 2]]) / 3, cz = (p.pos[3 * p.idx[k] + 2] + p.pos[3 * p.idx[k + 1] + 2] + p.pos[3 * p.idx[k + 2] + 2]) / 3; if (cx > 2.5 && cx < 4.5 && cz > 2.5 && cz < 4.5) inside++; if (cx > 2.0 && cx < 2.5 && cz > 2.5 && cz < 4.5) around++; for (let q = 0; q < 3; q++) if (p.pos[3 * p.idx[k + q] + 1] !== 0.6) yOk = false; }
    report('plat', 'water mesh: no water triangle over the island, water right up to its edge, every water vertex at the water level', inside === 0 && around > 0 && yOk, `inside ${inside}, beside ${around}`); }

  // walking
  const walk = (rr, x, z0, yaw, intent, secs, stop) => { const ww = createWorld(rr); let s = initialState(ww, x, z0, ww.groundHeight(x, z0) + BODY, yaw, 0), overlap = 0, finite = true; for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, intent, mid, ww, FIXED_DT); if (![s.x, s.y, s.z].every(Number.isFinite)) { finite = false; break; } if (ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++; if (stop && stop(s)) break; } return { s, overlap, finite, ww }; };
  { const a = walk(rm, 3.5, 1.5, Math.PI, FWD, 4, (s) => s.z > 3.3); report('plat', 'walking: a 0.32 m step (under the 0.35 m climb) is walked up; feet end at 0.62 m, no overlap', a.finite && a.overlap === 0 && a.s.z > 3.3 && near(a.s.y, 0.62, 1e-6), `z ${a.s.z.toFixed(3)} y ${a.s.y}`); }
  { const r2 = parseRoom(JSON.stringify(mk([P(0.77)]))), a = walk(r2, 3.5, 1.5, Math.PI, FWD, 4);
    report('plat', 'walking: a 0.47 m rise stops the body at z = 2.5 - radius, feet still at 0.3 m (it did walk up to the block)', a.finite && a.overlap === 0 && near(a.s.z, 2.5 - R, 0.02) && near(a.s.y, 0.3, 1e-6), `z ${a.s.z.toFixed(3)} y ${a.s.y} overlap ${a.overlap}`); }
  { const a = walk(rm, 3.5, 3.0, Math.PI, FWD, 4, (s) => s.z > 5.2); report('plat', 'walking: off the far side the body steps down to 0.3 m', a.finite && a.overlap === 0 && a.s.z > 5.2 && near(a.s.y, 0.3, 1e-6), `z ${a.s.z.toFixed(3)} y ${a.s.y}`); }
  { const r2 = parseRoom(JSON.stringify(mk([P(0.77)]))), a = walk(r2, 1.7, 2.0, -Math.PI / 4 * 3 + Math.PI, FWD, 4);
    report('plat', 'walking: moving diagonally along a high block slides along its edge without entering it', a.finite && a.overlap === 0 && a.s.y < 0.31, `x ${a.s.x.toFixed(3)} z ${a.s.z.toFixed(3)} overlap ${a.overlap}`); }
  { const r2 = parseRoom(JSON.stringify(mk([{ type: 'platform', x: [5, 8], z: [5, 6], top: 0.6 }, { type: 'platform', x: [5, 8], z: [7, 8], top: 0.9 }]))), a = walk(r2, 3.5, 1.5, Math.PI, FWD, 6, (s) => s.z > 4.3);
    report('plat', 'walking: two blocks 0.3 m apart in height are climbed one after the other (0.3, 0.6, 0.9)', a.finite && a.overlap === 0 && a.s.z > 4.3 && near(a.s.y, 0.9, 1e-6), `z ${a.s.z.toFixed(3)} y ${a.s.y}`); }
  { const r2 = parseRoom(JSON.stringify(mk([P(0.55)]))), a = walk(r2, 3.5, 1.5, Math.PI, FWD, 4, (s) => s.z > 3.3);
    report('plat', 'walking: standing on a block 0.05 m under the water the water is 0.05 m deep', a.finite && near(a.ww.waterDepth(a.s.x, a.s.z), 0.05, 1e-9)); }

  // composition: columns and window rows read the lifted floor
  { const col = { type: 'column', center: [3.5, 3.5], shape: 'round', baseSize: 0.8, topSize: 0.8, height: 2 }, r2 = load(mk([P(0.62), col]));
    const c = r2.room && r2.room.columns[0];
    report('plat', 'a column inside the platform stands on its top: baseY is 0.62', !!c && c.baseY === 0.62, c ? `baseY ${c.baseY}` : r2.msg);
    bad('a column across the platform edge (two floor heights)', mk([P(0.62), { ...col, center: [2.5, 3.5] }]), 'object 3 (column)', 'two heights'); }
  { const wr = { type: 'windowRow', cell: [5, 14], side: 'N', mode: 'through', count: 1, width: 1, sill: 0.8, head: 2 };
    ok('a window whose sill is above a platform in front of it', mk([wr, { type: 'platform', x: [5, 8], z: [12, 13], top: 0.7 }]));
    bad('a window whose sill is below the platform in front of it', mk([wr, { type: 'platform', x: [5, 8], z: [12, 13], top: 0.9 }]), 'object 2 (windowRow)', '"sill"'); }

  // equivalence: a platform is the same as the floor digits it replaces
  { const A = parseRoom(JSON.stringify(mk([P(0.75)]))), B = parseRoom(JSON.stringify(mk([], (j) => { for (let z = 5; z <= 8; z++) for (let x = 5; x <= 8; x++) setCell(j.grids.floor, x, z, '5'); })));
    const ma = buildSurfaces(A, mat), mb = buildSurfaces(B, mat), wa = buildWaterPlan(A), wb = buildWaterPlan(B);
    const same = (p, q) => p.length === q.length && p.every((v, i) => v === q[i]);
    const geom = ['pos', 'nor', 'uv', 'col', 'idx'].every((k) => same(Array.from(ma[k]), Array.from(mb[k]))) && same(wa.pos, wb.pos) && same(wa.idx, wb.idx);
    const sa = makeSolid(A), sb = makeSolid(B), wA = createWorld(A), wB = createWorld(B);
    let q = 0, bad2 = 0;
    for (let x = 0.1; x < 7.5; x += 0.37) for (let z = 0.1; z < 7.5; z += 0.37) {
      for (const y of [0.1, 0.5, 0.74, 0.76, 1.5]) { q++; if (sa(x, y, z) !== sb(x, y, z)) bad2++; }
      q++; if (wA.groundHeight(x, z) !== wB.groundHeight(x, z) || wA.waterDepth(x, z) !== wB.waterDepth(x, z) || wA.blocked(x, z, 0.3, R, CLIMB, BODY) !== wB.blocked(x, z, 0.3, R, CLIMB, BODY)) bad2++;
    }
    report('plat', 'equivalence: a platform (top 0.75) and floor digits 5 give identical mesh, water mesh, solid, height, depth and blocking', geom && bad2 === 0, `geometry ${geom}, ${bad2} of ${q} probes differ`); }
}
// 21. stairs into water (components-plan item 13): one `stairs` object compiles to platform-style heights, one per tread
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const N = 15;
  const setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const ST = (extra = {}) => ({ type: 'stairs', x: [5, 8], z: [5, 7], dir: 'S', from: 0, to: 0.9, steps: 3, ...extra });
  const LP = (extra = {}) => ({ type: 'platform', x: [5, 8], z: [8, 9], top: 0.9, ...extra });
  // 15 x 15 cells of 0.5 m, flat floor 0, water 0.6 m; the stairs climb 0.3 m a step toward +z; the high landing is a platform
  const mk = (objs = [ST(), LP()], tweak) => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('0'.repeat(N)); }
    const j = { id: 'stairs', unit: 0.5, ceiling: 4, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const idxOf = (objs, type, nth = 0) => objs.filter((o) => o.type === type).length > nth ? objs.indexOf(objs.filter((o) => o.type === type)[nth]) + 2 : -1;
  const bad = (name, objs, tweak, ...needles) => {
    const { msg } = load(mk(objs, tweak)), res = needles.map((n) => n.replace('@S0', `object ${idxOf(objs, 'stairs', 0)} (stairs)`).replace('@S1', `stairs object ${idxOf(objs, 'stairs', 1)}`).replace('@P0', `platform object ${idxOf(objs, 'platform', 0)}`).replace('@S2', `stairs object ${idxOf(objs, 'stairs', 0)}`));
    report('stairs', `${name} is rejected, naming ${needles.join(' and ')}`, !!msg && res.every((n) => msg.includes(n)), msg || 'LOADED');
  };
  const ok = (name, objs, tweak) => { const { room: rm, msg } = load(mk(objs, tweak)); report('stairs', `${name} loads`, !!rm, msg || 'loads'); };

  // parser: what loads
  ok('three steps up to a platform landing', [ST(), LP()]);
  ok('the same, objects in the other order', [LP(), ST()]);
  ok('a single step (steps 1) with a platform landing', [ST({ z: [5, 5], to: 0.3, steps: 1 }), LP({ z: [6, 7], top: 0.3 })]);
  ok('a plain-floor landing (the floor grid is as high as "to")', [ST()], (j) => { for (const x of [5, 6, 7, 8]) setCell(j.grids.floor, x, 8, '6'); });
  ok('stairs on a room with no floor grid', [ST(), LP()], (j) => { delete j.grids.floor; });
  ok('treads over floor of several heights, all lower than the tread', [ST(), LP()], (j) => { setCell(j.grids.floor, 5, 5, '1'); setCell(j.grids.floor, 8, 7, '2'); });
  // parser: what does not
  bad('steps 0', [ST({ steps: 0 }), LP()], null, '@S0', '"steps"');
  bad('steps -1', [ST({ steps: -1 }), LP()], null, '@S0', '"steps"');
  bad('steps 1.5', [ST({ steps: 1.5 }), LP()], null, '@S0', '"steps"');
  bad('steps 1e20 (before any loop)', [ST({ steps: 1e20 }), LP()], null, '@S0', '"steps"');
  bad('more steps than cells', [ST({ steps: 4 }), LP()], null, '@S0', 'do not fit');
  bad('cells that do not divide into the steps', [ST({ steps: 2 }), LP()], null, '@S0', 'equal steps');
  bad('a range of 1e20', [ST({ x: [5, 1e20] }), LP()], null, '@S0', '"x"', 'outside the plan');
  bad('a negative "from"', [ST({ from: -0.1 }), LP()], null, '@S0', '"from"');
  bad('"to" not above "from"', [ST({ to: 0 }), LP()], null, '@S0', '"to"');
  bad('generated heights that collapse in floating point (from 1e16, to 1e16 + 2, 3 steps)', [ST({ from: 1e16, to: 1e16 + 2 }), LP({ top: 1e16 + 2 })], (j) => { j.ceiling = 1e17; setCell(j.grids.floor, 5, 4, '0'); }, '@S0', 'generated step heights');
  bad('a rise of under 0.001 m a step', [ST({ to: 0.0025 }), LP({ top: 0.0025 })], null, '@S0', 'at least 0.001');
  bad('a "to" within 0.001 m of the ceiling', [ST({ to: 3.9995 })], null, '@S0', '"to"', 'ceiling');
  bad('a step less than 0.001 m deep', [ST({ z: [5, 6], steps: 2, to: 0.6 }), LP({ z: [7, 8], top: 0.6 })], (j) => { j.unit = 0.0005; }, '@S0', 'a step would be');
  bad('a width under 0.001 m', [ST({ x: [5, 5] })], (j) => { j.unit = 0.0005; }, '@S0', '0.001');
  bad('stairs on an outermost plan cell', [ST({ x: [0, 3] }), LP()], null, '@S0', 'outermost');
  bad('a wall inside the footprint', [ST(), LP()], (j) => { setCell(j.grids.plan, 6, 6, '#'); }, '@S0', 'not floor');
  bad('a tread lower than the floor it covers', [ST(), LP()], (j) => { setCell(j.grids.floor, 5, 5, '9'); }, '@S0', '"to"', 'above the floor');
  bad('stairs over a ramp', [{ type: 'ramp', x: [6, 7], z: [6, 7], dir: 'S', from: 0, to: 0.1 }, ST()], null, '@S0', 'ramp');
  bad('stairs beside a ramp (edge contact)', [{ type: 'ramp', x: [9, 10], z: [5, 7], dir: 'E', from: 0, to: 0.1 }, ST(), LP()], null, '@S0', 'ramp');
  { const wall10 = (j) => { j.grids.plan[10] = '#'.repeat(N); }, door = { type: 'doorway', cell: [5, 10], side: 'N', width: 0.5, height: 2.2 };
    bad('stairs beside a doorway cell', [ST({ x: [5, 6], z: [7, 9] }), door], wall10, '@S0', 'doorway cell'); }
  bad('stairs over a platform (platform first)', [LP({ x: [8, 9], z: [6, 7], top: 0.5 }), ST(), LP()], null, '@S0', 'overlap platform object 2');
  bad('stairs over a platform (stairs first)', [ST(), LP({ x: [8, 9], z: [6, 7], top: 0.5 }), LP()], null, '@S0', 'overlap platform object 3');
  bad('stairs over stairs (first order)', [ST(), ST({ x: [8, 9] }), LP()], null, 'object 3 (stairs)', 'overlap stairs object 2');
  bad('stairs over stairs (swapped)', [ST({ x: [8, 9] }), ST(), LP()], null, 'object 3 (stairs)', 'overlap stairs object 2');
  bad('a missing low landing (wall under the first step)', [ST(), LP()], (j) => { for (let x = 1; x < 14; x++) setCell(j.grids.plan, x, 4, '#'); }, '@S0', 'low landing');
  bad('a high landing at the wrong height', [ST(), LP({ top: 0.8 })], null, '@S0', '"to"', 'high landing');
  bad('a high landing right on only part of the width', [ST(), LP({ x: [5, 7] })], null, '@S0', '"to"', 'high landing');
  { const hiFloor = (j) => { j.ceiling = 200; j.floorStep = 80.3; for (const x of [5, 6, 7, 8]) setCell(j.grids.floor, x, 8, '1'); };
    bad('a plain-floor landing named by the exact double 80.3 (the world stands on its Float32, 80.30000305)', [ST({ to: 80.3 })], hiFloor, '@S0', '"to"', 'high landing');
    ok('the same landing named by the height the world really stands on (Math.fround(80.3))', [ST({ to: Math.fround(80.3) })], hiFloor); }
  bad('a low landing at the wrong height', [ST({ from: 0.15, to: 0.9 }), LP()], null, '@S0', '"from"', 'low landing');
  bad('another flight as the landing', [ST(), ST({ z: [8, 9], from: 0.9, to: 1.2, steps: 2 })], null, '@S0', 'tread of stairs object 3');

  // the shared fixture: heights, orientation, own data
  const rm = parseRoom(JSON.stringify(mk())), w = createWorld(rm), sd = makeSolid(rm);
  const want = [[2.25, 0, 0.6], [2.75, 0.3, 0.3], [3.25, 0.6, 0], [3.75, 0.9, 0], [4.25, 0.9, 0]];
  report('stairs', 'heights: 0 / 0.3 / 0.6 / 0.9 / 0.9 m and water 0.6 / 0.3 / 0 / 0 / 0 m along the flight at z 2.25 .. 4.25', want.every(([z, h, d]) => near(w.groundHeight(3.5, z), h, 1e-6) && near(w.waterDepth(3.5, z), d, 1e-6)) && [3.0, 3.5, 4.0].every((x) => near(w.groundHeight(x, 3.25), 0.6, 1e-6)), want.map(([z]) => w.groundHeight(3.5, z)).join(' '));
  report('stairs', 'own data: one stairs and one platform object, 12 + 8 cells of height, plan and floor grids untouched', rm.stairs.length === 1 && rm.platforms.length === 1 && rm.platformHeights.size === 20 && JSON.stringify(rm.plan) === JSON.stringify(mk().grids.plan) && JSON.stringify(rm.floor) === JSON.stringify(mk().grids.floor), `${rm.platformHeights.size} cells`);
  report('stairs', 'outside the flight nothing is lifted (the cells beside and in front keep floor 0)', [[2.2, 3.5], [4.8, 3.2], [2.4, 3.2], [3.5, 2.2]].every(([x, z]) => w.groundHeight(x, z) === 0), '');
  { const j = mk([ST({ z: [5, 8], steps: 2, to: 0.6 }), LP({ z: [9, 10], top: 0.6 })]), r2 = parseRoom(JSON.stringify(j)), w2 = createWorld(r2);
    report('stairs', 'steps 2 over four cells: each step is two cells deep (0.3 over z 2.5-3.5, 0.6 over z 3.5-4.5)', [2.6, 3.4].every((z) => near(w2.groundHeight(3.5, z), 0.3, 1e-6)) && [3.6, 4.4].every((z) => near(w2.groundHeight(3.5, z), 0.6, 1e-6))); }

  // mesh: solid, rays, areas
  report('stairs', 'solid: 0.01 m under each tread is solid, 0.01 m over it is free', [[2.75, 0.3], [3.25, 0.6], [3.75, 0.9]].every(([z, h]) => sd(3.5, h - 0.01, z) && !sd(3.5, h + 0.01, z)));
  const m = buildSurfaces(rm, mat);
  const downs = [2.75, 3.25, 3.75].map((z) => rayHit(m, [3.5, 2, z], [0, -1, 0], 3));
  report('stairs', 'mesh: rays down hit the three treads at 0.3, 0.6 and 0.9 m', downs.every((t, i) => t !== null && near(2 - t, [0.3, 0.6, 0.9][i], 1e-5)), downs.join(' '));
  const ups = [[0.15, 2.5], [0.45, 3.0], [0.75, 3.5]].map(([y, z]) => rayHit(m, [3.5, y, z - 0.2], [0, 0, 1], 1));
  report('stairs', 'mesh: a horizontal ray along the flight meets each riser at the front of its step (z 2.5, 3.0, 3.5)', ups.every((t) => t !== null && near(t, 0.2, 1e-5)), ups.join(' '));
  const tri = (t) => { const g = (k) => [m.pos[3 * m.idx[t + k]], m.pos[3 * m.idx[t + k] + 1], m.pos[3 * m.idx[t + k] + 2]]; return [g(0), g(1), g(2)]; };
  const inBox = (v) => v[0] >= 2.5 - 1e-6 && v[0] <= 4.5 + 1e-6 && v[2] >= 2.5 - 1e-6 && v[2] <= 4.0 + 1e-6;
  let tops = 0, front = 0, side = 0, other = 0;
  for (let t = 0; t < m.idx.length; t += 3) {
    const [a, b, c] = tri(t); if (!(inBox(a) && inBox(b) && inBox(c)) || a[1] > 3) continue;
    const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], nn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], L = Math.hypot(...nn), ar = L / 2, n = nn.map((v) => v / L);
    if (Math.abs(n[1]) > 0.999) tops += ar; else if (Math.abs(n[2]) > 0.999) front += ar; else if (Math.abs(n[0]) > 0.999) side += ar; else other += ar;
  }
  report('stairs', 'mesh: treads 3.0 m2, fronts 1.8 m2 (3 x 2 m x 0.3 m), sides 1.8 m2, nothing else in the flight box', near(tops, 3.0, 1e-4) && near(front, 1.8, 1e-4) && near(side, 1.8, 1e-4) && other < 1e-9, `${tops.toFixed(3)} ${front.toFixed(3)} ${side.toFixed(3)} ${other.toFixed(3)}`);

  // water
  const wArea = (r) => buildWaterPlan(r).pos.length / 12 * 0.25;
  report('stairs', 'water area: 38.25 m2 at 0.6 m (tread 2 is level, tread 3 and the landing above), 37.25 m2 at 0.2 m, 42.25 m2 at 2 m', near(wArea(rm), 38.25, 1e-9) && near(wArea(parseRoom(JSON.stringify(mk(undefined, (j) => { j.waterLevel = 0.2; })))), 37.25, 1e-9) && near(wArea(parseRoom(JSON.stringify(mk(undefined, (j) => { j.waterLevel = 2; })))), 42.25, 1e-9), `${wArea(rm)}`);
  { const p = buildWaterPlan(rm); let t1 = 0, hi = 0;
    for (let k = 0; k < p.idx.length; k += 3) { const cx = (p.pos[3 * p.idx[k]] + p.pos[3 * p.idx[k + 1]] + p.pos[3 * p.idx[k + 2]]) / 3, cz = (p.pos[3 * p.idx[k] + 2] + p.pos[3 * p.idx[k + 1] + 2] + p.pos[3 * p.idx[k + 2] + 2]) / 3; if (cx > 2.5 && cx < 4.5 && cz > 2.5 && cz < 3.0) t1++; if (cx > 2.5 && cx < 4.5 && cz > 3.0 && cz < 5.0) hi++; }
    report('stairs', 'water mesh: the first (submerged) step keeps its water, nothing over the other steps or the landing', t1 > 0 && hi === 0, `step 1 ${t1}, above ${hi}`); }

  // walking
  const walk = (rr, x, z0, yaw, secs, stop, feel = mid) => { const ww = createWorld(rr); let s = initialState(ww, x, z0, ww.groundHeight(x, z0) + BODY, yaw, 0), overlap = 0, finite = true; const ys = new Set(), depths = [], seq = []; for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, FWD, feel, ww, FIXED_DT); if (![s.x, s.y, s.z].every(Number.isFinite)) { finite = false; break; } if (ww.blocked(s.x, s.z, s.y, feel.radius - 1e-4, feel.stepHeight, feel.eyeHeight)) overlap++; ys.add(+s.y.toFixed(3)); { const lv = [0, 0.3, 0.6, 0.9].find((h) => Math.abs(s.y - h) < 1e-3); if (lv !== undefined && seq[seq.length - 1] !== lv) seq.push(lv); } depths.push(s.waterDepth); if (stop && stop(s)) break; } return { s, overlap, finite, ys: [...ys].sort((a, b) => a - b), depths, seq, ww }; };
  { const a = walk(rm, 3.5, 1.5, SOUTH, 8, (s) => s.z > 4.6);
    report('stairs', 'walking up: through 0.3, 0.6 and 0.9 m onto the landing, out of the water (depth goes from above 0 to 0), no overlap', a.finite && a.overlap === 0 && a.seq.join() === '0,0.3,0.6,0.9' && a.s.z > 4.6 && near(a.s.y, 0.9, 1e-6) && a.depths[0] > 0 && a.depths[a.depths.length - 1] === 0, `ys ${a.ys.join(' ')} end z ${a.s.z.toFixed(2)}`);
    const b = walk(rm, 3.5, 4.5, 0, 8, (s) => s.z < 2.0);
    report('stairs', 'walking down: back through 0.6 and 0.3 m to the floor and into the water (depth from 0 to above 0)', b.finite && b.overlap === 0 && b.seq.join() === '0.9,0.6,0.3,0' && b.s.z < 2.0 && near(b.s.y, 0, 1e-6) && b.depths[0] === 0 && b.depths[b.depths.length - 1] > 0, `ys ${b.ys.join(' ')} end z ${b.s.z.toFixed(2)}`); }
  { const hi = parseRoom(JSON.stringify(mk([ST({ to: 1.2 }), LP({ top: 1.2 })]))), a = walk(hi, 3.5, 1.5, SOUTH, 5);
    report('stairs', 'walking: a 0.4 m step is too high for the body: it stops at the first riser (z = 2.5 - radius), feet at 0', a.finite && a.overlap === 0 && near(a.s.z, 2.5 - R, 0.02) && near(a.s.y, 0, 1e-6), `z ${a.s.z.toFixed(3)} y ${a.s.y}`);
    const lo = walk(rm, 3.5, 1.5, SOUTH, 5, null, { ...mid, stepHeight: 0.25 });
    report('stairs', 'walking: with a stepHeight of 0.25 m the same 0.3 m steps stop the body at the first riser', lo.finite && near(lo.s.z, 2.5 - R, 0.02) && near(lo.s.y, 0, 1e-6), `z ${lo.s.z.toFixed(3)}`); }
  { const rm2 = parseRoom(JSON.stringify(mk([ST({ z: [5, 8], steps: 2, to: 0.6 }), LP({ z: [9, 10], top: 0.6 })]))), a = walk(rm2, 3.5, 1.5, SOUTH, 8, (s) => s.z > 5.3);
    report('stairs', 'walking: steps two cells deep (1 m) are climbed in order 0.3 then 0.6 with no step skipped', a.finite && a.overlap === 0 && a.ys.some((y) => near(y, 0.3, 1e-3)) && near(a.s.y, 0.6, 1e-6), `ys ${a.ys.join(' ')}`); }
  { // all four ways: a 2 x 3 cell flight, landing platform beyond the high end, walk up from the low end
    const L = { S: { st: { x: [6, 7], z: [5, 7] }, lp: { x: [6, 7], z: [8, 8] }, from: [3.5, 1.5], yaw: SOUTH, done: (s) => s.z > 4.25 }, N: { st: { x: [6, 7], z: [5, 7] }, lp: { x: [6, 7], z: [4, 4] }, from: [3.5, 5.5], yaw: 0, done: (s) => s.z < 2.25 }, E: { st: { x: [5, 7], z: [6, 7] }, lp: { x: [8, 8], z: [6, 7] }, from: [1.5, 3.5], yaw: EAST, done: (s) => s.x > 4.25 }, W: { st: { x: [5, 7], z: [6, 7] }, lp: { x: [4, 4], z: [6, 7] }, from: [5.5, 3.5], yaw: WEST, done: (s) => s.x < 2.25 } };
    // hand-made orientation: the flight must run 0.3, 0.6, 0.9 from the low landing to the high one
    for (const [dir, c] of Object.entries(L)) {
      const rr = load(mk([{ type: 'stairs', ...c.st, dir, from: 0, to: 0.9, steps: 3 }, { type: 'platform', ...c.lp, top: 0.9 }])).room, a = rr && walk(rr, c.from[0], c.from[1], c.yaw, 8, c.done);
      report('stairs', `walking up toward ${dir}: stops inside the landing at exactly 0.9 m, having stood at 0, 0.3, 0.6, 0.9 in that order, no overlap`, !!a && a.finite && a.overlap === 0 && c.done(a.s) && near(a.s.y, 0.9, 1e-6) && a.seq.join() === '0,0.3,0.6,0.9', a ? `ys ${a.ys.join(' ')} end ${a.s.x.toFixed(2)},${a.s.z.toFixed(2)}` : 'did not load');
    }
  }

  // equivalence: stairs and the three platforms they stand for
  { const B = parseRoom(JSON.stringify(mk([{ type: 'platform', x: [5, 8], z: [5, 5], top: 0.3 }, { type: 'platform', x: [5, 8], z: [6, 6], top: 0.6 }, { type: 'platform', x: [5, 8], z: [7, 7], top: 0.9 }, LP()])));
    const ma = buildSurfaces(rm, mat), mb = buildSurfaces(B, mat), wa = buildWaterPlan(rm), wb = buildWaterPlan(B);
    const same = (p, q) => p.length === q.length && p.every((v, i) => v === q[i]);
    const geom = ['pos', 'nor', 'uv', 'col', 'idx'].every((k) => same(Array.from(ma[k]), Array.from(mb[k]))) && same(wa.pos, wb.pos) && same(wa.idx, wb.idx);
    const sa = makeSolid(rm), sb = makeSolid(B), wA = createWorld(rm), wB = createWorld(B);
    let q = 0, bad2 = 0;
    for (let x = 0.1; x < 7.5; x += 0.37) for (let z = 0.1; z < 7.5; z += 0.37) {
      for (const y of [0.1, 0.29, 0.31, 0.61, 0.89, 0.91, 1.5]) { q++; if (sa(x, y, z) !== sb(x, y, z)) bad2++; }
      q++; if (wA.groundHeight(x, z) !== wB.groundHeight(x, z) || wA.waterDepth(x, z) !== wB.waterDepth(x, z) || wA.blocked(x, z, 0, R, CLIMB, BODY) !== wB.blocked(x, z, 0, R, CLIMB, BODY)) bad2++;
    }
    const trace = (r, x, z, yaw, stop) => { const ww = createWorld(r); let s = initialState(ww, x, z, ww.groundHeight(x, z) + BODY, yaw, 0); const out = []; for (let i = 0; i < 8 * 120; i++) { s = step(s, FWD, mid, ww, FIXED_DT); out.push(`${s.x}|${s.y}|${s.z}`); if (stop(s)) break; } return out.join(','); };
    const simSame = trace(rm, 3.5, 1.5, SOUTH, (s) => s.z > 4.6) === trace(B, 3.5, 1.5, SOUTH, (s) => s.z > 4.6) && trace(rm, 3.5, 4.5, 0, (s) => s.z < 2.0) === trace(B, 3.5, 4.5, 0, (s) => s.z < 2.0);
    report('stairs', 'equivalence: stairs and three platforms at 0.3 / 0.6 / 0.9 give identical mesh, water mesh, solid, height, depth, blocking and identical walking up and down', geom && bad2 === 0 && simSame, `geometry ${geom}, ${bad2} of ${q} probes differ, walking ${simSame}`); }

  // the gallery's own stairs
  { const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gwd = createWorld(gp);
    const zs = [7.75, 8.25, 8.75, 9.25, 9.75], dry = [0.9, 1.05, 1.2, 1.35, 1.35], wet = [0.3, 0.45, 0.6, 0.75, 0.75], dep = [0.3, 0.15, 0, 0, 0];
    report('stairs', 'gallery: 2 stairs of 9 cells each (46 cells of lifted floor with the 4 platforms), dry treads 0.9 to 1.35 m, wet treads 0.3 to 0.75 m with water depths 0.3 / 0.15 / 0 / 0 / 0, and the cameras stairs-dry/wet', gp.stairs.length === 2 && gp.stairs.reduce((n, q) => n + (q.x1 - q.x0 + 1) * (q.z1 - q.z0 + 1), 0) === 18 && gp.platformHeights.size === 46 && zs.every((z, i) => near(gwd.groundHeight(4.75, z), dry[i], 1e-6) && near(gwd.groundHeight(12.75, z), wet[i], 1e-6) && near(gwd.waterDepth(12.75, z), dep[i], 1e-6)) && gp.cameras['stairs-dry'] && gp.cameras['stairs-wet'], `${gp.stairs.length} stairs, ${gp.platformHeights.size} cells`); }
}
// 22. railings (components-plan item 14): parser, solid (light passes between posts), mesh (ray probes, area), continuous walking collision,
// raised floors, gallery. Fixtures are in-memory.
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const N = 15, setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const RL = (extra = {}) => ({ type: 'railing', from: [2.0, 3.5], to: [5.0, 3.5], height: 1.0, thickness: 0.1, postSpacing: 1.0, ...extra });
  const mk = (objs = [RL()], tweak) => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('0'.repeat(N)); }
    const j = { id: 'rail', unit: 0.5, ceiling: 4, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const bad = (name, objs, tweak, ...needles) => {
    const { msg } = load(mk(objs, tweak)), res = needles.map((n) => n.replace('@R0', `object ${objs.findIndex((o) => o.type === 'railing') + 2} (railing)`).replace('@R1', `object ${objs.findIndex((o, k) => o.type === 'railing' && k > objs.findIndex((q) => q.type === 'railing')) + 2} (railing)`));
    report('rail', `${name} is rejected, naming ${res.join(' and ')}`, !!msg && msg.includes('room "rail"') && res.every((n) => msg.includes(n)), msg || 'LOADED');
  };
  const ok = (name, objs, tweak, check = () => true) => { const { room: rm, msg } = load(mk(objs, tweak)); report('rail', `${name} loads`, !!rm && check(rm), msg || 'loads'); };
  const RECT = [2.0, 5.0, 3.45, 3.55]; // the fixture's rail envelope in x and z, written out here (not read from the parser)
  const walk = (rr, x, z0, yaw, secs, intent = FWD, stop, rect = RECT) => { const ww = createWorld(rr); let s = initialState(ww, x, z0, ww.groundHeight(x, z0) + BODY, yaw, 0), overlap = 0, indep = 0, finite = true; for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, intent, mid, ww, FIXED_DT); if (![s.x, s.y, s.z].every(Number.isFinite)) { finite = false; break; } if (ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++; if (Math.hypot(s.x - Math.max(rect[0], Math.min(rect[1], s.x)), s.z - Math.max(rect[2], Math.min(rect[3], s.z))) < R - 1e-3) indep++; if (stop && stop(s)) break; } return { s, overlap, indep, finite, ww }; };
  const rm = parseRoom(JSON.stringify(mk())), r0 = rm.railings[0], solid = makeSolid(rm), ww = createWorld(rm);

  // parser: what loads, and the descriptors it builds (expected numbers from the fixture, not from the code)
  const centres = [2.05, 2.05 + 2.9 / 3, 2.05 + 2 * 2.9 / 3, 4.95];
  report('rail', 'descriptors: along x, 4 posts of 0.1 m with centres 2.05 / 3.0167 / 3.9833 / 4.95, bar y 0.9-1.0, envelope x 2-5, z 3.45-3.55, y 0-1', r0.axis === 'x' && r0.posts.length === 4 && r0.posts.every((p, i) => near((p.x0 + p.x1) / 2, centres[i], 1e-9) && near(p.x1 - p.x0, 0.1, 1e-9) && near(p.z0, 3.45, 1e-9) && near(p.z1, 3.55, 1e-9) && p.y0 === 0 && near(p.y1, 0.9, 1e-9)) && near(r0.bar.y0, 0.9, 1e-9) && near(r0.bar.y1, 1.0, 1e-9) && near(r0.bounds.x0, 2, 1e-9) && near(r0.bounds.x1, 5, 1e-9) && near(r0.bounds.y1, 1, 1e-9), `${r0.posts.length} posts`);
  const rz = parseRoom(JSON.stringify(mk([RL({ from: [3.5, 2.0], to: [3.5, 5.0] })]))).railings[0], rr2 = parseRoom(JSON.stringify(mk([RL({ from: [5.0, 3.5], to: [2.0, 3.5] })]))).railings[0];
  report('rail', 'a rail along z mirrors the one along x (swapped axes), and reversed end points give exactly the same boxes', rz.axis === 'z' && rz.posts.every((p, i) => near((p.z0 + p.z1) / 2, centres[i], 1e-9) && near(p.x0, 3.45, 1e-9) && near(p.x1, 3.55, 1e-9)) && JSON.stringify(rr2.posts) === JSON.stringify(r0.posts) && JSON.stringify(rr2.bar) === JSON.stringify(r0.bar));
  ok('a rail next to the walls (ends 0.5 m from the outer wall, so on floor)', [RL({ from: [0.5, 3.5], to: [7.0, 3.5] })]);
  ok('a rail on a platform at 0.82 m: it stands at 0.82', [{ type: 'platform', x: [2, 10], z: [5, 9], top: 0.82 }, RL({ from: [2.0, 3.0], to: [4.0, 3.0] })], null, (r) => r.railings[0].baseY === 0.82 && near(r.railings[0].topY, 1.82, 1e-12));
  const ST = (extra = {}) => ({ type: 'stairs', x: [5, 8], z: [5, 7], dir: 'S', from: 0, to: 0.9, steps: 3, ...extra }), LP = { type: 'platform', x: [5, 8], z: [8, 9], top: 0.9 };
  ok('a short rail on the middle tread of stairs: it stands at 0.6', [ST(), LP, RL({ from: [2.6, 3.25], to: [3.1, 3.25] })], null, (r) => near(r.railings[0].baseY, 0.6, 1e-9));
  bad('diagonal end points', [RL({ to: [5.0, 4.5] })], null, '@R0', '"from" and "to"', 'exactly one coordinate');
  bad('identical end points', [RL({ to: [2.0, 3.5] })], null, '@R0', 'exactly one coordinate');
  bad('an end point at 1e20 (before any count)', [RL({ to: [1e20, 3.5] })], null, '@R0', 'outside the plan');
  bad('a rail whose thickness leaves the plan', [RL({ from: [2.0, 0.05], to: [5.0, 0.05], thickness: 0.2 })], null, '@R0', '"thickness"', 'outside the plan');
  bad('height under 0.001 m', [RL({ height: 0.0005 })], null, '@R0', '"height"');
  bad('thickness under 0.001 m', [RL({ thickness: 0.0005 })], null, '@R0', '"thickness"');
  bad('postSpacing under 0.001 m', [RL({ postSpacing: 0.0005 })], null, '@R0', '"postSpacing"');
  bad('a height that leaves no post under the bar', [RL({ height: 0.1 })], null, '@R0', '"height"', 'post');
  bad('a rail too short for two posts', [RL({ to: [2.15, 3.5] })], null, '@R0', 'between posts');
  bad('posts that would touch (0.2 m rail of 0.1 m posts)', [RL({ to: [2.2, 3.5] })], null, '@R0', 'between posts');
  bad('more than 4096 posts (before any array is built)', [RL({ from: [0.5, 3.5], to: [7.0, 3.5], thickness: 0.001, postSpacing: 0.001 })], null, '@R0', '4096');
  bad('under 4096 posts but over the mesh budget', [RL({ from: [2, 3], to: [11, 3], thickness: 0.001, postSpacing: 0.0023, height: 3.9 })], (j) => { j.unit = 2; }, '@R0', 'quads');
  bad('a footprint over a wall cell', [RL({ from: [0.2, 3.5], to: [3.0, 3.5] })], null, '@R0', 'not floor');
  bad('a footprint over a doorway cell', [RL()], (j) => { for (let z = 1; z < N - 1; z++) { j.grids.plan[z] = j.grids.plan[z].slice(0, 7) + '#' + j.grids.plan[z].slice(8); } j.objects.push({ type: 'doorway', cell: [7, 6], side: 'W', width: 0.5, height: 2 }); }, '@R0', 'doorway cell');
  bad('a footprint over a ramp cell', [{ type: 'ramp', x: [5, 8], z: [5, 8], dir: 'S', from: 0, to: 0.3 }, RL({ from: [3.0, 3.5], to: [4.0, 3.5] })], (j) => { j.objects[2].z = [6, 8]; }, '@R0', 'ramp cell');
  bad('floor of two heights under the rail', [RL()], (j) => setCell(j.grids.floor, 6, 6, '2'), '@R0', 'two heights');
  bad('a rail across two stair treads', [ST(), LP, RL({ from: [3.5, 2.75], to: [3.5, 3.75] })], null, '@R0', 'two heights');
  bad('a top above the ceiling', [RL({ height: 4.5 })], null, '@R0', '"height"', 'ceiling');
  bad('two rails that overlap', [RL(), RL({ from: [4.0, 3.5], to: [6.0, 3.5] })], null, '@R1', 'overlap railing object 2');
  for (const [shape, top] of [['square', 0.6], ['round', 0.6], ['funnel', 1.0]]) bad(`a rail through a ${shape} column`, [RL(), { type: 'column', center: [3.5, 3.5], shape, baseSize: 0.6, topSize: top, height: 2 }], null, '@R0', 'overlap column object 3');
  ok('a rail that only touches a square column (end to end)', [RL(), { type: 'column', center: [5.25, 3.5], shape: 'square', baseSize: 0.5, topSize: 0.5, height: 2 }]);

  // generated sizes and cell candidates (item 14 review)
  ok('a rail whose face ends exactly on a cell edge (z 6.92-7.00) does not claim the wall cell beyond', [RL({ from: [2.0, 6.96], to: [5.0, 6.96], thickness: 0.08 })]);
  bad('the same rail pushed 0.02 m over the edge into the wall cell', [RL({ from: [2.0, 6.98], to: [5.0, 6.98], thickness: 0.08 })], null, '@R0', 'not floor');
  ok('a rail on a plan with a huge unit (1e8 m) straddling two cells loads, and both cells hold the posts', [RL({ from: [200000001, 300000000], to: [200000004, 300000000], thickness: 0.08 })], (j) => { j.unit = 1e8; }, (r) => { const s = makeSolid(r); return r.railings[0].posts.length === 4 && s(200000001.04, 0.5, 300000000.02) && s(200000001.04, 0.5, 299999999.98) && !s(200000001.04, 0.5, 300000000.1); });
  bad('far from the origin a thin rail collapses to no thickness (unit 1e15, x 6e15, z 7e15)', [RL({ from: [6e15, 7e15], to: [6e15 + 4, 7e15], thickness: 0.08 })], (j) => { j.unit = 1e15; }, '@R0', 'under 0.001 m');
  bad('far from the origin along the rail the posts collapse (unit 1e15, x 6e15, z 1e15 + 100, 0.2 m posts)', [RL({ from: [6e15, 1e15 + 100], to: [6e15 + 4, 1e15 + 100], thickness: 0.2 })], (j) => { j.unit = 1e15; }, '@R0', 'post');
  { const s0 = makeSolid(rm); report('rail', 'solid: both sides of the cell edge through the thickness (z 3.46 in one cell, z 3.54 in the next) hold the post', s0(2.05, 0.5, 3.46) && s0(2.05, 0.5, 3.54) && !s0(2.05, 0.5, 3.56), 'two cells'); }

  // solid: the posts and the bar block light, the gaps do not
  { const P = (x, y, z) => solid(x, y, z), mids = [0.5, 1.5, 2.5].map((k) => 2.05 + (k - 0.5) * 2.9 / 3 + 1.45 / 3);
    report('rail', 'solid: every post, the bar, and not the gap, the space above, the outside of a post', centres.every((c) => P(c, 0.5, 3.5)) && !P(2.5, 0.5, 3.5) && mids.every((m) => !P(m, 0.5, 3.5)) && P(2.5, 0.95, 3.5) && !P(2.5, 1.05, 3.5) && !P(2.05, 0.5, 3.44) && !P(2.05, 0.5, 3.56) && P(2.05, 0.5, 3.46) && !P(1.99, 0.5, 3.5) && !P(5.01, 0.95, 3.5), 'posts / bar / gaps'); }

  // mesh: ray probes with distances worked out from the fixture
  { const m = buildSurfaces(rm, mat), none = buildSurfaces(parseRoom(JSON.stringify(mk([]))), mat), ray = (x, y, z, d, t = 2) => rayHit(m, [x, y, z], d, t);
    const hits = [ray(2.05, 0.5, 2.0, [0, 0, 1]), ray(2.5, 0.5, 2.0, [0, 0, 1]), ray(2.5, 0.95, 2.0, [0, 0, 1]), ray(2.5, 1.05, 2.0, [0, 0, 1]), ray(2.5, 2.0, 3.5, [0, -1, 0]), ray(2.5, 0.5, 3.5, [0, 1, 0], 1)];
    report('rail', 'mesh: rays hit a post (1.45 m), pass through the gap, hit the bar (1.45 m), pass over it, hit its top at y 1 (1.0 m), hit its underside at y 0.9 (0.4 m)', near(hits[0], 1.45, 1e-3) && hits[1] === null && near(hits[2], 1.45, 1e-3) && hits[3] === null && near(hits[4], 1.0, 1e-3) && near(hits[5], 0.4, 1e-3), hits.map((h) => (h === null ? '-' : h.toFixed(3))).join(' '));
    let area = 0, bad2 = 0; const P = (k) => m.pos.slice(3 * k, 3 * k + 3);
    for (let t = none.idx.length; t < m.idx.length; t += 3) { const a = P(m.idx[t]), b = P(m.idx[t + 1]), c = P(m.idx[t + 2]), e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]); const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], A = Math.hypot(...cr) / 2; if (!(A > 1e-9)) bad2++; area += A; }
    const prefix = none.pos.every((v, i) => v === m.pos[i]) && none.idx.every((v, i) => v === m.idx[i]);
    report('rail', 'mesh: the railing adds exactly 2.62 m2 after the grid\'s triangles (post sides 1.44, bar sides 0.62, top 0.30, underside 0.26), no degenerate triangle, the old mesh unchanged', prefix && near(area, 2.62, 1e-6) && bad2 === 0 && m.pos.every(Number.isFinite) && m.nor.every(Number.isFinite) && m.uv.every(Number.isFinite), `area ${area.toFixed(6)}, ${bad2} degenerate`);
    // outward winding: every added triangle's normal agrees with its vertex normal
    let inward = 0; for (let t = none.idx.length; t < m.idx.length; t += 3) { const a = P(m.idx[t]), b = P(m.idx[t + 1]), c = P(m.idx[t + 2]), e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]), n = m.nor.slice(3 * m.idx[t], 3 * m.idx[t] + 3); if (((e1[1] * e2[2] - e1[2] * e2[1]) * n[0] + (e1[2] * e2[0] - e1[0] * e2[2]) * n[1] + (e1[0] * e2[1] - e1[1] * e2[0]) * n[2]) <= 0) inward++; }
    report('rail', 'mesh: every added triangle faces outward', inward === 0, `${inward} inward`); }

  // collision: the whole bar-high rectangle blocks, so the gaps between the posts do not let a body through
  { const b = (x, z, y = 0, bh = BODY) => ww.blocked(x, z, y, R, CLIMB, bh), z0 = 3.45 - R;
    report('rail', 'blocked: 0.01 m in front free, 0.01 m closer blocked; at a post and in a gap alike; from the other side the same', !b(2.05, z0 - 0.01) && b(2.05, z0 + 0.01) && !b(3.5, z0 - 0.01) && b(3.5, z0 + 0.01) && !b(3.5, 3.55 + R + 0.01) && b(3.5, 3.55 + R - 0.01));
    report('rail', 'blocked: the end is a real corner (a circle 0.8 R off both ends is free), and a body standing above the top (feet at 1.01) or a plan query (bodyHeight 0) behave as specified', !b(5 + 0.8 * R, 3.45 - 0.8 * R) && b(5 + 0.5 * R, 3.45 - 0.5 * R) && !b(3.5, 3.5, 1.01) && b(3.5, 3.5, 0, 0) && b(3.5, 3.5, 0, BODY), 'corner / above / plan');
    report('rail', 'ground and water are the same with and without the railing', [[3.5, 3.5], [2.05, 3.5], [1.2, 1.2]].every(([x, z]) => { const w0 = createWorld(parseRoom(JSON.stringify(mk([])))); return w0.groundHeight(x, z) === ww.groundHeight(x, z) && w0.waterDepth(x, z) === ww.waterDepth(x, z); }) && (() => { const a = buildWaterPlan(parseRoom(JSON.stringify(mk([])))), c = buildWaterPlan(rm); return JSON.stringify(a) === JSON.stringify(c); })()); }

  // walking, with the real mover: the circle must never overlap the envelope (checked with blocked() and with a distance of our own)
  { const clear = (s) => { const qx = Math.max(2.0, Math.min(5.0, s.x)), qz = Math.max(3.45, Math.min(3.55, s.z)); return Math.hypot(s.x - qx, s.z - qz) >= R - 1e-3; };
    for (const [name, x, z, yaw, intent, want] of [['north of a gap', 3.5, 1.5, SOUTH, FWD, 3.45 - R], ['north of a post', 2.05, 1.5, SOUTH, FWD, 3.45 - R], ['south of a gap', 3.5, 5.5, 0, FWD, 3.55 + R]]) {
      const a = walk(rm, x, z, yaw, 6, intent);
      report('rail', `walking straight at the rail from ${name}: stops ${R} m from its face`, a.finite && a.overlap === 0 && a.indep === 0 && clear(a.s) && near(a.s.z, want, 0.02), `z ${a.s.z.toFixed(3)} want ${want.toFixed(3)} overlap ${a.overlap}`);
    }
    for (const sgn of [1, -1]) { const a = walk(rm, 3.5, 1.5, SOUTH + sgn * 0.6, 1.2);
      report('rail', `walking at a slant (${sgn > 0 ? '+' : '-'}0.6 rad) slides along the rail: x moves by more than 0.4 m, z stays R from the face`, a.finite && a.overlap === 0 && a.indep === 0 && clear(a.s) && Math.abs(a.s.x - 3.5) > 0.4 && near(a.s.z, 3.45 - R, 0.03), `x ${a.s.x.toFixed(3)} z ${a.s.z.toFixed(3)}`); }
    { const a = walk(rm, 5.2, 1.5, SOUTH, 6, FWD, (s) => s.z > 4.6);
      report('rail', 'walking past the end of the rail: a body 0.2 m beside the end gets round the corner and on to the far side', a.finite && a.overlap === 0 && a.indep === 0 && a.s.z > 4.6, `z ${a.s.z.toFixed(3)} x ${a.s.x.toFixed(3)}`); }
    { const a = walk(rm, 3.5, 1.5, SOUTH, 2, FWD), c = walk(rm, a.s.x, a.s.z, SOUTH, 2, { moveX: 0, moveZ: -1, lookDX: 0, lookDY: 0 });
      report('rail', 'walking back from the rail: no sticking, the body leaves it', near(a.s.z, 3.45 - R, 0.02) && a.indep === 0 && c.finite && c.overlap === 0 && c.indep === 0 && c.s.z < a.s.z - 1.0, `from z ${a.s.z.toFixed(3)} to ${c.s.z.toFixed(3)}`); }
    { const rz2 = parseRoom(JSON.stringify(mk([RL({ from: [3.5, 2.0], to: [3.5, 5.0] })]))), a = walk(rz2, 1.5, 3.5, EAST, 6, FWD, null, [3.45, 3.55, 2.0, 5.0]);
      report('rail', 'a rail along z blocks the same way (from the west, at a gap): stops R from its face', a.finite && a.overlap === 0 && a.indep === 0 && near(a.s.x, 3.45 - R, 0.02), `x ${a.s.x.toFixed(3)}`); }
    for (const [label, level] of [['dry (water level 0)', 0], ['wet (water level 0.6 m, the body wades)', 0.6]]) { const rr3 = parseRoom(JSON.stringify(mk([RL()], (j) => { j.waterLevel = level; }))), a = walk(rr3, 3.5, 1.5, SOUTH, 6);
      report('rail', `the same rail ${label}: the body reaches it, stops R from the face with no overlap, and the water depth is ${level ? 'above' : 'exactly'} 0`, a.finite && a.overlap === 0 && a.indep === 0 && near(a.s.z, 3.45 - R, 0.02) && (level ? a.ww.waterDepth(a.s.x, a.s.z) > 0 : a.ww.waterDepth(a.s.x, a.s.z) === 0), `z ${a.s.z.toFixed(3)}`); } }

  // raised floors
  { const rp = parseRoom(JSON.stringify(mk([{ type: 'platform', x: [2, 10], z: [5, 9], top: 0.82 }, RL({ from: [2.0, 3.0], to: [4.0, 3.0] })]))), sp = makeSolid(rp), a = walk(rp, 3.0, 4.6, 0, 4);
    report('rail', 'on a platform at 0.82 m: posts and bar at the right height (post at y 0.83, gap free at 1.0, bar at 1.75), and a body on the platform stops R from the rail', sp(2.05, 0.83, 3.0) && !sp(2.5, 1.0, 3.0) && sp(2.5, 1.75, 3.0) && !sp(2.5, 1.9, 3.0) && a.finite && a.overlap === 0 && near(a.s.y, 0.82, 1e-6) && near(a.s.z, 3.05 + R, 0.02), `z ${a.s.z.toFixed(3)} y ${a.s.y}`); }
  { const rs = parseRoom(JSON.stringify(mk([ST(), LP, RL({ from: [2.6, 3.25], to: [3.1, 3.25] })]))), up = walk(rs, 3.5, 1.5, SOUTH, 8, FWD, (s) => s.z > 4.6), side = walk(rs, 2.85, 1.5, SOUTH, 8);
    report('rail', 'on stairs: a rail at the side of the middle tread stands at 0.6; up the middle of the flight the body gets by to the landing (feet 0.9); at the rail\'s side it is stopped before the rail', up.finite && up.overlap === 0 && up.s.z > 4.6 && near(up.s.y, 0.9, 1e-6) && side.finite && side.overlap === 0 && side.s.z < 3.0 && near(side.s.y, 0.3, 1e-6), `up z ${up.s.z.toFixed(2)} y ${up.s.y}; side z ${side.s.z.toFixed(3)} y ${side.s.y}`); }

  // the gallery's own railings
  { const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gs = makeSolid(gp), gw = createWorld(gp);
    const dry = gp.railings[0], wet = gp.railings[1], mx = (b) => (b.x0 + b.x1) / 2;
    report('rail', 'gallery: 2 railings of 4 posts, dry on 0.9 m floor (top 1.9), wet on 0.3 m floor (top 1.3) with water 0.3 m deep at the foot, solid at post and bar and free in the gap, and the cameras railing-dry/wet', gp.railings.length === 2 && gp.railings.every((r) => r.posts.length === 4) && near(dry.baseY, 0.9, 1e-6) && near(wet.baseY, 0.3, 1e-6) && near(gw.waterDepth(mx(wet.bar), 18.5), 0.3, 1e-6) && [dry, wet].every((r) => { const p = r.posts[1], g = (p.z1 + r.posts[2].z0) / 2, x = mx(r.bar); return gs(x, r.baseY + 0.3, (p.z0 + p.z1) / 2) && !gs(x, r.baseY + 0.3, g) && gs(x, r.topY - 0.04, g); }) && gp.cameras['railing-dry'] && gp.cameras['railing-wet'], `${gp.railings.length} railings`); }
}
// 23. pool ladders (components-plan item 15): parser, descriptors, solid, mesh (rays, area), collision and real walking. It is a shape that blocks; it cannot be climbed.
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const N = 15, setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const PF = { type: 'platform', x: [5, 8], z: [4, 6], top: 0.9 };
  const LD = (extra = {}) => ({ type: 'ladder', edge: [3.5, 3.5], side: 'S', width: 0.8, thickness: 0.08, standOff: 0.2, handHeight: 0.5, rungs: 3, ...extra });
  const mk = (objs = [PF, LD()], tweak) => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('0'.repeat(N)); }
    const j = { id: 'ladder-test', unit: 0.5, ceiling: 4, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const bad = (name, objs, tweak, ...needles) => {
    const { msg } = load(mk(objs, tweak)), res = needles.map((n) => n.replace('@L0', `object ${objs.findIndex((o) => o.type === 'ladder') + 2} (ladder)`).replace('@L1', `object ${objs.findIndex((o, k) => o.type === 'ladder' && k > objs.findIndex((q) => q.type === 'ladder')) + 2} (ladder)`));
    report('ladder', `${name} is rejected, naming ${res.join(' and ')}`, !!msg && msg.includes('room "ladder-test"') && res.every((n) => msg.includes(n)), msg || 'LOADED');
  };
  const ok = (name, objs, tweak, check = () => true) => { const { room: rm, msg } = load(mk(objs, tweak)); report('ladder', `${name} loads`, !!rm && check(rm), msg || 'loads'); };
  const RECT = [3.10, 3.90, 3.50, 3.78]; // the S fixture's envelope in x and z, written out here (not read from the parser)
  const walk = (rr, x, z0, yaw, secs, intent = FWD, stop, rect = RECT) => { const ww = createWorld(rr); let s = initialState(ww, x, z0, ww.groundHeight(x, z0) + BODY, yaw, 0), overlap = 0, indep = 0, finite = true, touch = null; for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, intent, mid, ww, FIXED_DT); if (![s.x, s.y, s.z].every(Number.isFinite)) { finite = false; break; } if (ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++; const dd = Math.hypot(s.x - Math.max(rect[0], Math.min(rect[1], s.x)), s.z - Math.max(rect[2], Math.min(rect[3], s.z))); if (dd < R - 1e-3) indep++; if (!touch && dd <= R + 0.02) touch = { x: s.x, z: s.z }; if (stop && stop(s)) break; } return { s, overlap, indep, finite, ww, touch }; };
  const rm = parseRoom(JSON.stringify(mk())), L = rm.ladders[0], solid = makeSolid(rm), ww = createWorld(rm);
  const inBox = (b, x0, x1, z0, z1, y0, y1) => near(b.x0, x0, 1e-9) && near(b.x1, x1, 1e-9) && near(b.z0, z0, 1e-9) && near(b.z1, z1, 1e-9) && near(b.y0, y0, 1e-9) && near(b.y1, y1, 1e-9);

  // descriptors: the numbers are worked out by hand from the fixture
  report('ladder', 'descriptors: high 0.9, low 0, top 1.4; uprights x 3.10-3.18 and 3.82-3.90, z 3.70-3.78; rungs x 3.18-3.82 centred on y 0.225 / 0.450 / 0.675, 0.08 thick; brackets z 3.50-3.70, y 0.82-0.90; envelope x 3.10-3.90, z 3.50-3.78, y 0-1.4',
    near(L.highY, 0.9, 1e-9) && L.lowY === 0 && near(L.topY, 1.4, 1e-9) && L.uprights.length === 2 && inBox(L.uprights[0], 3.10, 3.18, 3.70, 3.78, 0, 1.4) && inBox(L.uprights[1], 3.82, 3.90, 3.70, 3.78, 0, 1.4)
    && L.steps.length === 3 && [0.225, 0.45, 0.675].every((y, k) => inBox(L.steps[k], 3.18, 3.82, 3.70, 3.78, y - 0.04, y + 0.04)) && L.brackets.length === 2 && inBox(L.brackets[0], 3.10, 3.18, 3.50, 3.70, 0.82, 0.90) && inBox(L.brackets[1], 3.82, 3.90, 3.50, 3.70, 0.82, 0.90) && inBox(L.bounds, 3.10, 3.90, 3.50, 3.78, 0, 1.4), 'S');
  // the four directions: the same ladder turned; platform on the high side, expected envelope written out
  { const F = { S: [{ ...PF }, [3.5, 3.5], [3.10, 3.90, 3.50, 3.78]], N: [{ type: 'platform', x: [5, 8], z: [8, 10], top: 0.9 }, [3.5, 4.0], [3.10, 3.90, 3.72, 4.0]], E: [{ type: 'platform', x: [4, 6], z: [5, 8], top: 0.9 }, [3.5, 3.5], [3.5, 3.78, 3.10, 3.90]], W: [{ type: 'platform', x: [7, 9], z: [5, 8], top: 0.9 }, [3.5, 3.5], [3.22, 3.5, 3.10, 3.90]] };
    for (const [side, [pf, edge, e]] of Object.entries(F)) { const r2 = load(mk([pf, LD({ side, edge })])).room, b = r2 && r2.ladders[0].bounds;
      report('ladder', `side ${side}: envelope ${e.join(' / ')}, 2 uprights, 3 rungs, 2 brackets, all inside it`, !!b && inBox(b, ...e, 0, 1.4) && r2.ladders[0].uprights.length === 2 && r2.ladders[0].steps.length === 3 && [...r2.ladders[0].uprights, ...r2.ladders[0].steps, ...r2.ladders[0].brackets].every((p) => p.x0 >= e[0] - 1e-9 && p.x1 <= e[1] + 1e-9 && p.z0 >= e[2] - 1e-9 && p.z1 <= e[3] + 1e-9), b ? JSON.stringify([b.x0, b.x1, b.z0, b.z1].map((v) => +v.toFixed(3))) : 'did not load'); } }
  ok('the same ladder with the objects in the other order', [LD(), PF]);
  ok('heights from the floor grid alone (high row 0.9 by digit 6)', [LD()], (j) => { for (const x of [6, 7]) setCell(j.grids.floor, x, 6, '6'); }, (r) => near(r.ladders[0].highY, Math.fround(0.9), 1e-6));
  ok('a single rung', [PF, LD({ rungs: 1 })], null, (r) => r.ladders[0].steps.length === 1 && near((r.ladders[0].steps[0].y0 + r.ladders[0].steps[0].y1) / 2, 0.45, 1e-9));
  ok('a ladder whose face ends exactly on a cell edge (edge z 3.5, depth 0.28 stays inside the cell row)', [PF, LD({ standOff: 0.5 - 0.08 })]);
  ok('a ladder on the dry floor with a platform at the low side too (low floor 0.3 by platform)', [PF, { type: 'platform', x: [5, 8], z: [7, 8], top: 0.3 }, LD()], null, (r) => near(r.ladders[0].lowY, 0.3, 1e-9));
  bad('an edge off the cell boundary (z 3.4)', [PF, LD({ edge: [3.5, 3.4] })], null, '@L0', '"edge"', 'cell boundary');
  bad('an edge at 1e20 (before any cell or rung)', [PF, LD({ edge: [3.5, 1e20] })], null, '@L0', '"edge"');
  bad('a width that leaves the plan', [PF, LD({ width: 40 })], null, '@L0', '"width"', 'outside the plan');
  for (const [f, v] of [['width', 0.0005], ['thickness', 0.0005], ['standOff', 0.0005], ['handHeight', 0.0005]]) bad(`${f} under 0.001 m`, [PF, LD({ [f]: v })], null, '@L0', `"${f}"`);
  bad('a width too narrow for two uprights', [PF, LD({ width: 0.1 })], null, '@L0', '"width"', 'two uprights');
  for (const v of [0, -1, 1.5, 1e20, 4097]) bad(`rungs ${v}`, [PF, LD({ rungs: v })], null, '@L0', '"rungs"');
  bad('rungs too close together (11 rungs of 0.08 m on a 0.9 m drop)', [PF, LD({ rungs: 11 })], null, '@L0', 'between rungs');
  bad('no drop (flat floor on both sides)', [LD()], null, '@L0', 'lower than the floor behind');
  bad('the low side where the high side is (side N on the S fixture)', [PF, LD({ side: 'N' })], null, '@L0', 'lower than the floor behind');
  bad('floor of two heights on the high side', [LD()], (j) => { setCell(j.grids.floor, 6, 6, '6'); setCell(j.grids.floor, 7, 6, '5'); }, '@L0', 'two heights on the high side');
  bad('floor of two heights on the low side', [PF, LD()], (j) => setCell(j.grids.floor, 6, 7, '1'), '@L0', 'two heights on the low side');
  bad('a footprint that reaches the wall (standOff 0.6 at z 6.5)', [LD({ edge: [3.5, 6.5], standOff: 0.6 })], (j) => { for (const x of [6, 7]) setCell(j.grids.floor, x, 12, '6'); }, '@L0', 'not floor', 'low side');
  bad('a ramp under the low side', [{ type: 'ramp', x: [6, 7], z: [7, 8], dir: 'S', from: 0, to: 0.3 }, LD()], (j) => { for (const x of [6, 7]) setCell(j.grids.floor, x, 6, '6'); }, '@L0', 'ramp cell', 'low side');
  bad('a doorway cell under the low side', [LD()], (j) => { for (const x of [6, 7]) setCell(j.grids.floor, x, 6, '6'); setCell(j.grids.plan, 7, 7, '#'); j.objects.push({ type: 'doorway', cell: [7, 7], side: 'N', width: 0.5, height: 2 }); }, '@L0', 'doorway cell', 'low side');
  bad('a hand grip above the ceiling', [PF, LD({ handHeight: 3.5 })], null, '@L0', '"handHeight"', 'ceiling');
  bad('over a column', [PF, LD(), { type: 'column', center: [3.5, 3.65], shape: 'square', baseSize: 0.2, topSize: 0.2, height: 2 }], null, '@L0', 'overlap column object 4');
  bad('over a railing', [PF, LD(), { type: 'railing', from: [3.0, 3.65], to: [4.0, 3.65], height: 1, thickness: 0.1, postSpacing: 1 }], null, '@L0', 'overlap railing object 4');
  bad('over an earlier ladder', [PF, LD(), LD()], null, '@L1', 'overlap ladder object 3');
  bad('far from the origin the depth of the ladder collapses (unit 1e15, edge z 7e15)', [LD({ edge: [1e15 + 100, 7e15] })], (j) => { j.unit = 1e15; }, '@L0', 'under 0.001 m');
  bad('far from the origin the width of the ladder collapses (unit 1e15, edge x 7e15, z 1e15)', [LD({ edge: [7e15, 1e15] })], (j) => { j.unit = 1e15; }, '@L0', 'under 0.001 m');

  // far from the origin one upright collapses although the whole ladder is wide enough (unit 1e15: the spacing of numbers near 6e15 is 1 m)
  bad('far from the origin an upright collapses (unit 1e15, width 4, thickness 0.2)', [LD({ edge: [6e15 + 100, 2e15], width: 4, thickness: 0.2, standOff: 0.5, rungs: 1 })], (j) => { j.unit = 1e15; setCell(j.grids.floor, 6, 1, '6'); }, '@L0', 'thinner than 0.001 m');
  // a legal drop and spacing, but too many quads (4000 rungs 8 m wide): the work limit stops it before anything is built
  bad('4000 rungs of an 8 m wide ladder (over the 100000 quad limit)', [LD({ edge: [7.5, 7], width: 8, thickness: 0.001, standOff: 0.2, rungs: 4000 })], (j) => { j.unit = 1; j.floorStep = 2; j.ceiling = 20; for (let x = 3; x <= 11; x++) setCell(j.grids.floor, x, 6, '6'); }, '@L0', '"rungs"', 'quads');
  // the gallery without its ladders is the mesh of the commit before the ladders (railings and all), five arrays hashed
  { const gj = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')); gj.objects = gj.objects.filter((o) => o.type !== 'ladder' && o.type !== 'surfaceOpening' && o.type !== 'spiralStair' && o.type !== 'prop' && !(o.type === 'camera' && (o.name.startsWith('props-') || o.name.startsWith('ladder') || o.name.startsWith('surface-opening') || o.name.startsWith('spiral-stair'))));
    const gm = buildSurfaces(parseRoom(JSON.stringify(gj)), mat), hh = crypto.createHash('sha256'); for (const k2 of ['pos', 'nor', 'uv', 'col', 'idx']) hh.update(JSON.stringify(gm[k2]));
    report('ladder', 'the gallery without its ladders has exactly the mesh of the pinned hash: same shapes as before ladders, railings metal since item 37 (hash 3484317a6fd928d8, 19512 vertices)', hh.digest('hex').slice(0, 16) === '3484317a6fd928d8' && gm.pos.length / 3 === 19512, `${gm.pos.length / 3} vertices`); }

  // solid: the parts block light, the gaps do not (points worked out from the fixture)
  { const P = (x, y, z) => solid(x, y, z);
    report('ladder', 'solid: both uprights, all three rungs and both brackets are solid; the gap between rungs, the space between the brackets, the room between riser and ladder, and the space above the top are free', P(3.14, 0.5, 3.74) && P(3.86, 0.5, 3.74) && [0.225, 0.45, 0.675].every((y) => P(3.5, y, 3.74)) && !P(3.5, 0.35, 3.74) && P(3.14, 0.86, 3.6) && P(3.86, 0.86, 3.6) && !P(3.5, 0.86, 3.6) && !P(3.5, 0.5, 3.6) && !P(3.14, 1.45, 3.74) && P(3.5, 0.5, 3.49) && !P(3.5, 0.5, 3.79), 'parts / gaps');
    report('ladder', 'solid near the box edges: 0.001 m inside and outside an upright, a rung and a bracket', P(3.1005, 0.5, 3.74) && !P(3.0995, 0.5, 3.74) && P(3.5, 0.2655, 3.74) === false && P(3.5, 0.2645, 3.74) && P(3.14, 0.86, 3.6995) && !P(3.14, 0.86, 3.7005 + 0.0) === false && !P(3.5, 0.225, 3.6995), 'edges'); }

  // mesh: rays and added area (the distances worked out by hand)
  { const m = buildSurfaces(rm, mat), none = buildSurfaces(parseRoom(JSON.stringify(mk([PF]))), mat), ray = (o, d, t) => rayHit(m, o, d, t);
    const h = [ray([3.14, 0.5, 4.5], [0, 0, -1], 0.8), ray([3.5, 0.225, 4.5], [0, 0, -1], 0.8), ray([3.5, 0.45, 4.5], [0, 0, -1], 0.8), ray([3.5, 0.675, 4.5], [0, 0, -1], 0.8), ray([3.5, 0.35, 4.5], [0, 0, -1], 0.8), ray([3.14, 1.2, 3.6], [0, -1, 0], 2), ray([3.5, 1.2, 3.6], [0, -1, 0], 2), ray([3.5, 1.0, 3.74], [0, -1, 0], 2), ray([3.5, 0.3, 3.74], [0, 1, 0], 2), ray([3.14, 2, 3.74], [0, -1, 0], 3)];
    report('ladder', 'mesh: rays hit an upright (0.72), each rung (0.72), pass between rungs, hit a bracket top (0.30) and not between the brackets (floor 1.2), hit the top rung top (0.285), a rung underside (0.11) and the upright top (0.60)', near(h[0], 0.72, 1e-3) && [1, 2, 3].every((k) => near(h[k], 0.72, 1e-3)) && h[4] === null && near(h[5], 0.3, 1e-3) && near(h[6], 1.2, 1e-3) && near(h[7], 0.285, 1e-3) && near(h[8], 0.11, 1e-3) && near(h[9], 0.6, 1e-3), h.map((v) => (v === null ? '-' : v.toFixed(3))).join(' '));
    let area = 0, deg = 0, inward = 0; const P = (k) => m.pos.slice(3 * k, 3 * k + 3);
    for (let t = none.idx.length; t < m.idx.length; t += 3) { const a = P(m.idx[t]), b = P(m.idx[t + 1]), c = P(m.idx[t + 2]), e1 = b.map((v, i) => v - a[i]), e2 = c.map((v, i) => v - a[i]), cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], A = Math.hypot(...cr) / 2, n = m.nor.slice(3 * m.idx[t], 3 * m.idx[t] + 3); if (!(A > 1e-9)) deg++; if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] <= 0) inward++; area += A; }
    const prefix = ['pos', 'nor', 'uv', 'col', 'idx'].every((k2) => m[k2].length >= none[k2].length && none[k2].every((v, i) => v === m[k2][i]));
    report('ladder', 'mesh: the ladder adds exactly 1.6000 m2 after the old triangles (uprights 0.8576, rungs 0.6144, brackets 0.1280), none degenerate, all facing outward, finite, old mesh unchanged', prefix && near(area, 1.6, 1e-6) && deg === 0 && inward === 0 && [m.pos, m.nor, m.uv, m.col].every((a) => a.every(Number.isFinite)) && m.idx.every((v) => v >= 0 && v < m.pos.length / 3), `area ${area.toFixed(6)}, ${deg} degenerate, ${inward} inward`); }

  // collision: the whole envelope blocks (the space between riser and ladder as well), a body above it does not
  { const b = (x, z, y = 0, bh = BODY) => ww.blocked(x, z, y, R, CLIMB, bh);
    report('ladder', 'blocked: low end free at z 4.04 and blocked at 4.02 (3.78 + R); high end free at 3.24 and blocked at 3.26 (3.50 - R, feet 0.9); the middle of the width blocks too', !b(3.5, 4.04) && b(3.5, 4.02) && !b(3.5, 3.24, 0.9) && b(3.5, 3.26, 0.9) && b(3.5, 3.9) && b(3.14, 4.02));
    report('ladder', 'blocked: the corner is real (a circle 0.8 R off both low corners is free), feet above the top (1.41) are free, bodyHeight 0 still blocks', !b(3.9 + 0.8 * R, 3.78 + 0.8 * R) && b(3.9 + 0.5 * R, 3.78 + 0.5 * R) && !b(3.5, 3.9, 1.41) && b(3.5, 3.9, 0, 0), 'corner / above / plan');
    const w0 = createWorld(parseRoom(JSON.stringify(mk([PF]))));
    report('ladder', 'ground and water are the same with and without the ladder', [[3.5, 3.9], [3.14, 3.74], [3.5, 3.6], [1.2, 1.2]].every(([x, z]) => w0.groundHeight(x, z) === ww.groundHeight(x, z) && w0.waterDepth(x, z) === ww.waterDepth(x, z)) && JSON.stringify(buildWaterPlan(parseRoom(JSON.stringify(mk([PF]))))) === JSON.stringify(buildWaterPlan(rm))); }

  // real walking
  { const stopAt = [['from the low floor at the middle', 3.5, 5.5, 0, 4.03, 'z', 0], ['from the low floor straight at an upright', 3.14, 5.5, 0, 4.03, 'z', 0], ['from the high platform (feet 0.9)', 3.5, 2.5, SOUTH, 3.25, 'z', 0.9]];
    for (const [name, x, z, yaw, want, axis, feet] of stopAt) { const a = walk(rm, x, z, yaw, 6);
      report('ladder', `walking ${name}: stops R from the envelope (z ${want}), feet ${feet}, no overlap`, a.finite && a.overlap === 0 && a.indep === 0 && near(a.s[axis], want, 0.02) && near(a.s.y, feet, 1e-6), `z ${a.s.z.toFixed(3)} y ${a.s.y}`); }
    for (const sgn of [1, -1]) { const a = walk(rm, sgn > 0 ? 4.5 : 2.5, 5.5, sgn * 0.6, 3);
      report('ladder', `walking at a slant (${sgn > 0 ? '+' : '-'}0.6 rad) from below first reaches the envelope boundary, then moves more than 0.2 m across it, never inside it`, a.finite && a.overlap === 0 && a.indep === 0 && !!a.touch && Math.abs(a.s.x - a.touch.x) > 0.2, `touched at ${a.touch ? a.touch.x.toFixed(3) + ',' + a.touch.z.toFixed(3) : 'never'}, ended x ${a.s.x.toFixed(3)} z ${a.s.z.toFixed(3)}`); }
    { const a = walk(rm, 3.5, 5.5, 0, 2), c = walk(rm, a.s.x, a.s.z, 0, 2, { moveX: 0, moveZ: -1, lookDX: 0, lookDY: 0 });
      report('ladder', 'walking back from the ladder: it first stops at 4.03, then leaves without sticking', near(a.s.z, 4.03, 0.02) && a.indep === 0 && c.finite && c.overlap === 0 && c.indep === 0 && c.s.z > a.s.z + 1.0, `from z ${a.s.z.toFixed(3)} to ${c.s.z.toFixed(3)}`); }
    { const a = walk(rm, 4.3, 5.5, 0, 5, FWD, (s) => s.z < 3.0);
      report('ladder', 'walking past the side of the ladder (x 4.3, clear of its 3.90 edge by 0.4) reaches the platform riser (z 3.75 = 3.5 + R); no wall of air beside it', a.finite && a.overlap === 0 && a.indep === 0 && near(a.s.z, 3.75, 0.03), `z ${a.s.z.toFixed(3)} y ${a.s.y}`); }
    for (const [label, level] of [['dry (water level 0)', 0], ['wet (water level 0.6 m)', 0.6]]) { const rr3 = parseRoom(JSON.stringify(mk([PF, LD()], (j) => { j.waterLevel = level; }))), a = walk(rr3, 3.5, 5.5, 0, 6);
      report('ladder', `the same ladder ${label}: blocks at 4.03, no overlap, water depth ${level ? 'above' : 'exactly'} 0`, a.finite && a.overlap === 0 && a.indep === 0 && near(a.s.z, 4.03, 0.02) && (level ? a.s.waterDepth > 0 : a.s.waterDepth === 0), `z ${a.s.z.toFixed(3)} depth ${a.s.waterDepth}`); }
    // the other three directions: from the low side straight at the middle
    const W4 = { N: [{ type: 'platform', x: [5, 8], z: [8, 10], top: 0.9 }, [3.5, 4.0], [3.5, 2.0, 0], [3.10, 3.90, 3.72, 4.0], 3.72 - R, 'z'], E: [{ type: 'platform', x: [4, 6], z: [5, 8], top: 0.9 }, [3.5, 3.5], [5.5, 3.5, WEST], [3.5, 3.78, 3.10, 3.90], 3.78 + R, 'x'], W: [{ type: 'platform', x: [7, 9], z: [5, 8], top: 0.9 }, [3.5, 3.5], [1.5, 3.5, EAST], [3.22, 3.5, 3.10, 3.90], 3.22 - R, 'x'] };
    for (const [side, [pf, edge, [sx, sz, yaw], rect, want, axis]] of Object.entries(W4)) { const r4 = parseRoom(JSON.stringify(mk([pf, LD({ side, edge })]))), a = walk(r4, sx, sz, side === 'N' ? SOUTH : yaw, 6, FWD, null, rect);
      report('ladder', `walking at the side ${side} ladder from its low side: stops at ${axis} ${want.toFixed(2)}, no overlap`, a.finite && a.overlap === 0 && a.indep === 0 && near(a.s[axis], want, 0.02), `${axis} ${a.s[axis].toFixed(3)}`); } }

  // the gallery's own ladders
  { const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gs = makeSolid(gp), [d, w] = gp.ladders;
    const rungMid = (r) => r.steps.map((b) => (b.y0 + b.y1) / 2);
    report('ladder', 'gallery: 2 ladders (dry low 0.6 / high 1.42 / top 1.92, wet low 0 / high 0.82 / top 1.32), each with 2 uprights, 3 rungs and 2 brackets, rungs dry 0.805 / 1.01 / 1.215 and wet 0.205 / 0.41 / 0.615 (the top wet rung crosses the water at 0.6), parts solid and gaps free, cameras ladder-dry/wet',
      gp.ladders.length === 2 && gp.ladders.every((r) => r.uprights.length === 2 && r.steps.length === 3 && r.brackets.length === 2) && near(d.lowY, 0.6, 1e-6) && near(d.highY, 1.42, 1e-9) && near(d.topY, 1.92, 1e-9) && near(w.lowY, 0, 1e-9) && near(w.highY, 0.82, 1e-9) && near(w.topY, 1.32, 1e-9)
      && [0.805, 1.01, 1.215].every((y, k) => near(rungMid(d)[k], y, 1e-6)) && [0.205, 0.41, 0.615].every((y, k) => near(rungMid(w)[k], y, 1e-6)) && w.steps[2].y0 < 0.6 && w.steps[2].y1 > 0.6
      && gs(5.58, 1.0, 2.2) && gs(6.0, 0.805, 2.21) && !gs(6.0, 0.9, 2.21) && gs(13.58, 0.5, 2.2) && gs(14.0, 0.205, 2.21) && !gs(14.0, 0.3, 2.21) && gp.cameras['ladder-dry'] && gp.cameras['ladder-wet'], `${gp.ladders.length} ladders`); }
}
// 24. ceiling and floor openings (components-plan item 17): parser, mesh, solid, walking, water, light and the shadow lid
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const N = 15, setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const SO = (surface, x, z) => ({ type: 'surfaceOpening', surface, x, z });
  const CEIL = SO('ceiling', [5, 8], [5, 8]), FLOOR = SO('floor', [5, 8], [5, 8]); // both cover x 2.5-4.5, z 2.5-4.5 (4 m2)
  const mk = (objs, tweak, sun = true, digit = '2') => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push(digit.repeat(N)); }
    const j = { id: 'hole-test', unit: 0.5, ceiling: 4, waterLevel: 0.6, grids: { plan, floor }, objects: [...(sun ? [{ type: 'sun', dir: [0.5, -1, 0.3] }] : []), { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const idxOf = (objs, k, sun = true) => objs.findIndex((o, n) => n === k) + (sun ? 2 : 1); // file index of objs[k]: the sun and the main camera come first
  const bad = (name, objs, which, tweak, ...needles) => {
    const { msg } = load(mk(objs, tweak)), at = `object ${idxOf(objs, which)} (surfaceOpening)`, res = needles.map((n) => n.replace('@', at));
    report('hole', `${name} is rejected, naming ${res.join(' and ')}`, !!msg && msg.includes('room "hole-test"') && res.every((n) => msg.includes(n)), msg || 'LOADED');
  };
  const ok = (name, objs, tweak, check = () => true, sun = true) => { const { room: rm, msg } = load(mk(objs, tweak, sun)); report('hole', `${name} loads`, !!rm && check(rm), msg || 'loads'); };
  const hh = (rm) => `${rm.ceilingOpeningCells.size}/${rm.floorOpeningCells.size}`;

  // parser
  ok('a ceiling hole', [CEIL], null, (r) => hh(r) === '16/0');
  ok('a floor hole', [FLOOR], null, (r) => hh(r) === '0/16' && near(r.surfaceOpenings[0].floorY, 0.3, 1e-6));
  ok('both holes in the same place', [CEIL, FLOOR], null, (r) => hh(r) === '16/16');
  ok('both holes with the objects in the other order give the same masks', [FLOOR, CEIL], null, (r) => hh(r) === '16/16' && near(r.surfaceOpenings[0].floorY, 0.3, 1e-6));
  ok('a room lit only by a ceiling hole (no sun, no wall opening)', [CEIL], null, (r) => r.ceilingOpeningCells.size === 16, false);
  { const { msg } = load(mk([FLOOR], null, false)); report('hole', 'a room with only a floor hole and no other light is rejected: no light source', !!msg && msg.includes('no light source'), msg || 'LOADED'); }
  ok('a floor hole at floor height 0 (floor digit 0)', [FLOOR], (j) => { j.grids.floor = j.grids.floor.map((r) => '0'.repeat(r.length)); }, (r) => r.surfaceOpenings[0].floorY === 0);
  ok('two holes in the same surface with one cell between', [CEIL, SO('ceiling', [10, 11], [5, 8])]);
  ok('a ceiling hole over a ramp', [SO('ceiling', [5, 8], [5, 8]), { type: 'ramp', x: [6, 7], z: [6, 7], dir: 'S', from: 0.3, to: 0.6 }]);
  ok('a ceiling hole over a platform', [CEIL, { type: 'platform', x: [6, 7], z: [6, 7], top: 0.9 }]);
  // a ladder that stands 2 m off its edge: the high and low floors are both flat, but its envelope reaches into the hole (the rim ends at the edge)
  { const LAD = { type: 'ladder', edge: [3.5, 1.5], side: 'S', width: 0.8, thickness: 0.08, standOff: 2.0, handHeight: 0.5, rungs: 3 }, hi = (j) => { for (const x of [6, 7]) setCell(j.grids.floor, x, 2, '8'); };
    ok('that ladder alone', [LAD], hi, (r) => near(r.ladders[0].highY, 1.2, 1e-6) && near(r.ladders[0].lowY, 0.3, 1e-6));
    bad('a floor hole that meets that ladder', [LAD, FLOOR], 1, hi, '@', 'meet ladder object 2');
    ok('a ceiling hole over that ladder', [LAD, CEIL], hi); }
  bad('a floor hole under the main camera', [FLOOR], 0, (j) => { j.objects.find((o) => o.name === 'main').pos = [3.5, 1.6, 3.5]; }, '@', 'under camera "main"');
  bad('a floor hole under another camera', [FLOOR, { type: 'camera', name: 'second', pos: [3.5, 1.6, 3.5], look: [1, 1.6, 1] }], 0, null, '@', 'under camera "second"');
  ok('a ceiling hole over the main camera', [CEIL], (j) => { j.objects.find((o) => o.name === 'main').pos = [3.5, 1.6, 3.5]; });
  ok('a ceiling hole against a wall (cell 1)', [SO('ceiling', [1, 3], [5, 6])]);
  bad('a hole with an unknown surface', [SO('wall', [5, 8], [5, 8])], 0, null, '@', '"surface"');
  for (const [name, x] of [['reversed', [8, 5]], ['not whole', [5.5, 8]], ['to 1e20', [5, 1e20]], ['negative', [-1, 3]]]) bad(`a hole with x ${name}`, [SO('ceiling', x, [5, 8])], 0, null, '@', '"x"');
  bad('a hole on the outermost cells (x from 0)', [SO('ceiling', [0, 3], [5, 8])], 0, null, '@', 'outermost');
  bad('a hole beyond the plan (z to 14)', [SO('ceiling', [5, 8], [5, 15])], 0, null, '@', 'outside the plan');
  bad('two ceiling holes that overlap', [CEIL, SO('ceiling', [7, 9], [5, 8])], 1, null, '@', 'overlap or touch', 'object 2');
  bad('two ceiling holes that touch along an edge', [CEIL, SO('ceiling', [9, 10], [5, 8])], 1, null, '@', 'overlap or touch');
  bad('two floor holes that touch at a corner', [FLOOR, SO('floor', [9, 10], [9, 10])], 1, null, '@', 'overlap or touch');
  bad('a hole under 0.001 m across (cell 0.0001 m)', [CEIL], 0, (j) => { j.unit = 1e-4; }, '@', 'under 0.001 m');
  bad('a hole of unbounded size (cell 1e308)', [CEIL], 0, (j) => { j.unit = 1e308; }, '@', 'under 0.001 m');
  bad('a hole over a wall cell', [CEIL], 0, (j) => setCell(j.grids.plan, 6, 6, '#'), '@', 'not floor');
  bad('a hole over a doorway', [CEIL, { type: 'doorway', cell: [7, 7], side: 'N', width: 0.5, height: 2 }], 0, (j) => setCell(j.grids.plan, 7, 7, '#'), '@', 'doorway');
  bad('a floor hole over a ramp', [FLOOR, { type: 'ramp', x: [6, 7], z: [6, 7], dir: 'S', from: 0.3, to: 0.6 }], 0, null, '@', 'ramp cell');
  bad('a floor hole whose rim touches a ramp', [FLOOR, { type: 'ramp', x: [9, 10], z: [5, 8], dir: 'S', from: 0.3, to: 0.6 }], 0, null, '@', 'touch a ramp cell');
  bad('a floor hole over a platform', [FLOOR, { type: 'platform', x: [6, 7], z: [6, 7], top: 0.9 }], 0, null, '@', 'platform or stairs');
  bad('a floor hole whose rim touches stairs', [FLOOR, { type: 'stairs', x: [9, 12], z: [5, 8], dir: 'E', from: 0.3, to: 0.9, steps: 4 }], 0, (j) => { for (let z = 5; z <= 8; z++) setCell(j.grids.floor, 13, z, '6'); }, '@', 'platform or stairs');
  bad('a floor hole whose rim has another height', [FLOOR], 0, (j) => setCell(j.grids.floor, 9, 6, '3'), '@', 'two heights');
  bad('a floor hole whose rim is not complete (hole next to the wall)', [SO('floor', [1, 3], [5, 6])], 0, null, '@', 'not floor');
  bad('a ceiling hole that meets a column', [CEIL, { type: 'column', center: [3.5, 3.5], shape: 'square', baseSize: 0.4, topSize: 0.4, height: 2 }], 0, null, '@', 'meet column object 3');
  bad('a floor hole that meets a column', [FLOOR, { type: 'column', center: [3.5, 3.5], shape: 'square', baseSize: 0.4, topSize: 0.4, height: 2 }], 0, null, '@', 'meet column object 3');
  bad('a floor hole that meets a railing', [FLOOR, { type: 'railing', from: [3, 3.5], to: [4, 3.5], height: 1, thickness: 0.1, postSpacing: 1 }], 0, null, '@', 'meet railing object 3');
  ok('a ceiling hole over a railing', [CEIL, { type: 'railing', from: [3, 3.5], to: [4, 3.5], height: 1, thickness: 0.1, postSpacing: 1 }]);

  // meshes: probes worked out from the fixture (floor 0.3, ceiling 4, holes x 2.5-4.5, z 2.5-4.5)
  const room = (objs, digit = '2') => parseRoom(JSON.stringify(mk(objs, null, true, digit)));
  const V = { none: room([]), ceil: room([CEIL]), floor: room([FLOOR]), both: room([CEIL, FLOOR]), floor0: room([FLOOR], '0'), none0: room([], '0') };
  const M = Object.fromEntries(Object.entries(V).map(([k, rm]) => [k, buildSurfaces(rm, mat)]));
  const area = (m) => { let a = 0; const P = (k) => m.pos.slice(3 * k, 3 * k + 3); for (let t = 0; t < m.idx.length; t += 3) { const p = P(m.idx[t]), q = P(m.idx[t + 1]), s = P(m.idx[t + 2]), e1 = q.map((v, i) => v - p[i]), e2 = s.map((v, i) => v - p[i]); a += Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2; } return a; };
  const up = (k, x, z) => rayHit(M[k], [x, 1.0, z], [0, 1, 0], 6), down = (k, x, z) => rayHit(M[k], [x, 2.0, z], [0, -1, 0], 6);
  report('hole', 'mesh: looking up from the middle of the hole hits no ceiling when there is a ceiling hole and does hit it (3.0 m up) without one; beside the hole it always hits at 3.0',
    up('ceil', 3.5, 3.5) === null && up('both', 3.5, 3.5) === null && near(up('none', 3.5, 3.5), 3.0, 1e-3) && near(up('floor', 3.5, 3.5), 3.0, 1e-3) && ['none', 'ceil', 'floor', 'both'].every((k) => near(up(k, 2.0, 3.5), 3.0, 1e-3)), 'up');
  report('hole', 'mesh: looking down from the middle of the hole hits no floor with a floor hole and does hit it (1.7 m down) without one; beside the hole it always hits at 1.7',
    down('floor', 3.5, 3.5) === null && down('both', 3.5, 3.5) === null && near(down('none', 3.5, 3.5), 1.7, 1e-3) && near(down('ceil', 3.5, 3.5), 1.7, 1e-3) && ['none', 'ceil', 'floor', 'both'].every((k) => near(down(k, 2.0, 3.5), 1.7, 1e-3)), 'down');
  const A = Object.fromEntries(Object.entries(M).map(([k, m]) => [k, area(m)]));
  report('hole', 'mesh area: a ceiling hole removes 4 m2; a floor hole removes 4 m2 and adds the 8 x 0.3 = 2.4 m2 edge (net 1.6); both remove 5.6 m2; at floor height 0 the edge is absent (a floor hole removes exactly 4 m2)',
    near(A.none - A.ceil, 4, 1e-6) && near(A.none - A.floor, 1.6, 1e-6) && near(A.none - A.both, 5.6, 1e-6) && near(A.none0 - A.floor0, 4, 1e-6), `${(A.none - A.ceil).toFixed(6)} ${(A.none - A.floor).toFixed(6)} ${(A.none - A.both).toFixed(6)} ${(A.none0 - A.floor0).toFixed(6)}`);
  { const m = M.floor, tris = []; for (let t = 0; t < m.idx.length; t += 3) tris.push([0, 1, 2].map((q) => m.idx[t + q]));
    const onPlane = (axis, v) => tris.filter((tr) => tr.every((i) => near(m.pos[3 * i + axis], v, 1e-9)) && tr.every((i) => m.pos[3 * i + 1] <= 0.3 + 1e-6));
    const east = onPlane(0, 4.5), west = onPlane(0, 2.5), north = onPlane(2, 2.5), south = onPlane(2, 4.5), seam = onPlane(0, 3.0).concat(onPlane(2, 3.5));
    const facing = (list, nx, nz) => list.length > 0 && list.every((tr) => tr.every((i) => near(m.nor[3 * i], nx, 1e-9) && near(m.nor[3 * i + 2], nz, 1e-9)));
    report('hole', 'mesh: the edge of a floor hole has walls on all four sides that look into the hole (east wall faces -x ...), none on the seams inside it, all finite with valid indices',
      facing(east.filter((tr) => tr.some((i) => m.pos[3 * i + 1] > 0.2)), -1, 0) && facing(west.filter((tr) => tr.some((i) => m.pos[3 * i + 1] > 0.2)), 1, 0) && facing(north.filter((tr) => tr.some((i) => m.pos[3 * i + 1] > 0.2)), 0, 1) && facing(south.filter((tr) => tr.some((i) => m.pos[3 * i + 1] > 0.2)), 0, -1)
      && seam.filter((tr) => tr.some((i) => m.pos[3 * i + 1] > 0.1 && m.pos[3 * i + 1] < 0.29)).length === 0 && [m.pos, m.nor, m.uv, m.col].every((a) => a.every(Number.isFinite)) && m.idx.every((v) => v >= 0 && v < m.pos.length / 3), `${east.length} east, ${seam.length} on seams`); }
  report('hole', 'mesh: the walls of a floor hole look into it (a ray from the middle of the hole at height 0.15 going +x hits at 1.0 m)', near(rayHit(M.floor, [3.5, 0.15, 3.5], [1, 0, 0], 3), 1.0, 1e-3) && near(rayHit(M.floor, [3.5, 0.15, 3.5], [0, 0, -1], 3), 1.0, 1e-3), 'x / z');

  // solid: half-open on the hole, just as for every cell
  { const S = Object.fromEntries(Object.entries(V).map(([k, rm]) => [k, makeSolid(rm)]));
    report('hole', 'solid: above the ceiling it is open over a ceiling hole (and only there), below y 0 it is open under a floor hole (and only there); inside a floor hole the floor is not solid',
      !S.ceil(3.5, 4.1, 3.5) && S.ceil(2.0, 4.1, 3.5) && S.none(3.5, 4.1, 3.5) && S.floor(3.5, 4.1, 3.5) && !S.floor(3.5, -0.1, 3.5) && S.floor(2.0, -0.1, 3.5) && S.ceil(3.5, -0.1, 3.5) && !S.floor(3.5, 0.1, 3.5) && S.floor(2.0, 0.1, 3.5) && S.ceil(3.5, 0.1, 3.5), 'probes');
    report('hole', 'solid: the hole is half-open at its edges (x 2.5 is in, 2.4999 out, 4.4999 in, 4.5 out; z likewise)', !S.both(2.5, 4.1, 3.5) && S.both(2.4999, 4.1, 3.5) && !S.both(4.4999, 4.1, 3.5) && S.both(4.5, 4.1, 3.5) && !S.both(3.5, 4.1, 2.5) && S.both(3.5, 4.1, 4.5) && !S.both(2.5, -0.1, 3.5) && S.both(4.5, -0.1, 3.5), 'edges'); }

  // walking: the whole rectangle blocks, at any height of the body
  const walk = (rr, x, z0, yaw, secs, intent = FWD) => { const ww = createWorld(rr); let s = initialState(ww, x, z0, ww.groundHeight(x, z0) + BODY, yaw, 0), overlap = 0, indep = 0, finite = true, touch = null, log = [], feetOff = 0; for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, intent, mid, ww, FIXED_DT); log.push([s.x, s.y, s.z]); if (!Object.values(s).every((v) => typeof v !== 'number' || Number.isFinite(v))) { finite = false; break; } if (Math.abs(s.y - 0.3) > 1e-5) feetOff++; if (ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++; const dd = Math.hypot(s.x - Math.max(2.5, Math.min(4.5, s.x)), s.z - Math.max(2.5, Math.min(4.5, s.z))); if (dd < R - 1e-3) indep++; if (!touch && dd <= R + 0.02) touch = { x: s.x, z: s.z }; } return { s, overlap, indep, finite, touch, log, ww, feetOff }; };
  for (const [name, x, z, yaw, axis, want] of [['north', 3.5, 6.5, 0, 'z', 4.75], ['south', 3.5, 1.0, SOUTH, 'z', 2.25], ['west', 6.5, 3.5, WEST, 'x', 4.75], ['east', 1.0, 3.5, EAST, 'x', 2.25]]) {
    for (const [label, level] of [['dry', 0], ['wet', 0.6]]) { const rr = room([FLOOR]); rr.waterLevel = level; const a = walk(rr, x, z, yaw, 6);
      report('hole', `walking at a floor hole from the ${name} (${label}): stops ${R} m from its edge (${axis} ${want}), feet stay at floor height 0.3 at every step, every state number finite, never inside, water depth ${level ? 0.3 : 0}`,
        a.finite && a.overlap === 0 && a.indep === 0 && a.feetOff === 0 && near(a.s[axis], want, 0.02) && near(a.s.y, 0.3, 1e-5) && near(a.s.waterDepth, level ? 0.3 : 0, 1e-6), `${axis} ${a.s[axis].toFixed(3)} y ${a.s.y} depth ${a.s.waterDepth}`); } }
  { const a = walk(room([FLOOR]), 5.0, 6.2, 0.6, 3);
    report('hole', 'walking at a slant first reaches the hole edge, then moves more than 0.2 m along it, never inside', a.finite && a.overlap === 0 && a.indep === 0 && !!a.touch && Math.abs(a.s.x - a.touch.x) > 0.2, `touched at ${a.touch ? a.touch.x.toFixed(3) + ',' + a.touch.z.toFixed(3) : 'never'}`); }
  { const a = walk(room([FLOOR]), 3.5, 6.5, 0, 3), c = walk(room([FLOOR]), a.s.x, a.s.z, 0, 2, { moveX: 0, moveZ: -1, lookDX: 0, lookDY: 0 });
    report('hole', 'walking back from the edge: first stops at z 4.75, then leaves without sticking', near(a.s.z, 4.75, 0.02) && c.finite && c.overlap === 0 && c.indep === 0 && c.s.z > a.s.z + 1.0, `${a.s.z.toFixed(3)} -> ${c.s.z.toFixed(3)}`); }
  { const w = createWorld(room([FLOOR])), b = (x, z, y = 0.3, bh = BODY) => w.blocked(x, z, y, R, CLIMB, bh);
    report('hole', 'blocked: the circle corner is real (0.18 m off both corners is free, 0.17 m is blocked); a body at any height (feet 5 m) and a plan query (body height 0) are blocked in the middle; the edge is exact', !b(4.5 + 0.18, 4.5 + 0.18) && b(4.5 + 0.17, 4.5 + 0.17) && b(3.5, 3.5, 5) && b(3.5, 3.5, 0.3, 0) && b(4.76, 3.5) === false && b(4.74, 3.5) === true);
    const r = w.resolve(3.5, 3.4, 0.3, R, CLIMB, BODY);
    report('hole', 'resolve: a circle placed inside the hole is pushed out to a point R from the rectangle, finite', Number.isFinite(r.x) && Number.isFinite(r.z) && Math.hypot(r.x - Math.max(2.5, Math.min(4.5, r.x)), r.z - Math.max(2.5, Math.min(4.5, r.z))) >= R - 1e-6, `${r.x.toFixed(3)},${r.z.toFixed(3)}`);
    report('hole', 'ground: the middle of the hole has no ground (Infinity, as for any place with no floor), the cell still has its floor height 0.3 and the water depth query there is 0 (as for any cell with no floor)', w.groundHeight(3.5, 3.5) === Infinity && w.waterDepth(3.5, 3.5) === 0 && near(w.cellHeight(6, 6, 3.5, 3.5), 0.3, 1e-6) && w.groundHeight(2.0, 3.5) !== Infinity); }
  { const a = walk(room([CEIL]), 3.5, 6.5, 0, 3), b = walk(room([]), 3.5, 6.5, 0, 3);
    report('hole', 'a ceiling hole changes nothing for walking: the walk through its middle is the same step by step as without it, and walking at a ceiling hole is not blocked', JSON.stringify(a.log) === JSON.stringify(b.log) && a.s.z < 2.5, `z ${a.s.z.toFixed(3)}`); }

  // water stays one flat plane
  { const WP = Object.fromEntries(Object.entries(V).map(([k, rm]) => [k, JSON.stringify(buildWaterPlan(rm))]));
    const dry = ['none', 'ceil', 'floor', 'both'].map((k) => { const rr = room(k === 'none' ? [] : k === 'ceil' ? [CEIL] : k === 'floor' ? [FLOOR] : [CEIL, FLOOR]); rr.waterLevel = 0; return buildWaterPlan(rr).pos.length; });
    const wp = buildWaterPlan(V.floor);
    report('hole', 'water: the water plan is the same with and without holes (13 x 13 cells = 42.25 m2, also over a floor hole); with water level 0 there is none', ['ceil', 'floor', 'both'].every((k) => WP[k] === WP.none) && wp.pos.length / 12 === 169 && dry.every((n) => n === 0), `${wp.pos.length / 12} cells`); }

  // light: the crossing of the ceiling and floor planes is judged where the ray really crosses, and the real gather and lid agree
  { const rm = V.both, X = (a, b) => verticalBoundaryCrossing(rm, a, b);
    report('hole', 'crossing: straight up through the hole is sky; straight up into the closed ceiling is solid; slanted with the crossing inside the hole and the end outside is still sky; slanted with the crossing outside and the end inside is solid; down through a floor hole is void; into the closed floor is solid; no crossing is null',
      X([3.5, 3.9, 3.5], [3.5, 4.2, 3.5]) === 'sky' && X([2.0, 3.9, 3.5], [2.0, 4.2, 3.5]) === 'solid' && X([4.3, 3.9, 3.5], [4.7, 4.3, 3.5]) === 'sky' && X([2.2, 3.9, 3.5], [2.6, 4.5, 3.5]) === 'solid' && X([3.5, 0.2, 3.5], [3.5, -0.2, 3.5]) === 'void' && X([2.0, 0.2, 3.5], [2.0, -0.2, 3.5]) === 'solid' && X([3.5, 1, 3.5], [3.5, 2, 3.5]) === null && X([-1, 3.9, 3.5], [-1, 4.2, 3.5]) === 'solid', 'cases'); }
  { const light = { sunColor: [0, 0, 0], sunStrength: 0, skyTop: [1, 1, 1], skyHorizon: [1, 1, 1], skyStrength: 1, ambientFloor: 0, bounceGain: 0 };
    const gather = (rm, nor, y) => { const g = computeIndirect(rm, makeSolid(rm), { pos: [3.5, y, 3.5], nor }, light, mat); return g[0] + g[1] + g[2]; };
    const sky = gather(V.ceil, [0, 1, 0], 0.5), shut = gather(V.none, [0, 1, 0], 0.5), downFloor = gather(V.floor, [0, -1, 0], 1.0), downShut = gather(V.none, [0, -1, 0], 1.0), noWin = gather(V.both, [0, 1, 0], 0.5);
    report('hole', 'indirect light: a point under a ceiling hole gets sky light, the same point under a closed ceiling gets none; looking down into a floor hole gets none (no sky below)', sky > 0.3 && shut === 0 && downFloor === 0 && downShut === 0 && noWin > 0.3, `under hole ${sky.toFixed(3)}, closed ${shut}, down ${downFloor}`); }
  { const tris = lidTriangles(V.both), inTri = (p, q, r, x, z) => { const d = (a, b, c) => (a[0] - c[0]) * (b[1] - c[1]) - (b[0] - c[0]) * (a[1] - c[1]); const s1 = d([x, z], [p[0], p[2]], [q[0], q[2]]), s2 = d([x, z], [q[0], q[2]], [r[0], r[2]]), s3 = d([x, z], [r[0], r[2]], [p[0], p[2]]); return !((s1 < 0 || s2 < 0 || s3 < 0) && (s1 > 0 || s2 > 0 || s3 > 0)); };
    const covered = (x, z) => { for (let t = 0; t < tris.length; t += 9) if (inTri([tris[t], tris[t + 1], tris[t + 2]], [tris[t + 3], tris[t + 4], tris[t + 5]], [tris[t + 6], tris[t + 7], tris[t + 8]], x, z)) return true; return false; };
    let gaps = 0, intruders = 0; for (let ix = 0; ix < 150; ix++) for (let iz = 0; iz < 150; iz++) { const x = 0.025 + ix * 0.05, z = 0.025 + iz * 0.05, inHole = x > 2.5 && x < 4.5 && z > 2.5 && z < 4.5; if (inHole && covered(x, z)) intruders++; if (!inHole && !covered(x, z)) gaps++; }
    let a = 0; for (let t = 0; t < tris.length; t += 9) a += Math.abs((tris[t + 3] - tris[t]) * (tris[t + 8] - tris[t + 2]) - (tris[t + 6] - tris[t]) * (tris[t + 5] - tris[t + 2])) / 2;
    report('hole', 'sun lid: the shadow lid has 38 triangles at the ceiling plane, covers 7.5 x 7.5 - 4 = 52.25 m2, leaves the ceiling hole open and leaves no gap anywhere else', tris.length === 38 * 9 && near(a, 52.25, 1e-6) && tris.every((v, k) => k % 3 !== 1 || v === 4) && intruders === 0 && gaps === 0, `${tris.length / 9} triangles, area ${a}, ${intruders} inside the hole, ${gaps} gaps`);
    report('hole', 'sun lid: without ceiling holes lidTriangles still covers the whole 7.5 x 7.5 plan', (() => { const t2 = lidTriangles(V.none); let s = 0; for (let t = 0; t < t2.length; t += 9) s += Math.abs((t2[t + 3] - t2[t]) * (t2[t + 8] - t2[t + 2]) - (t2[t + 6] - t2[t]) * (t2[t + 5] - t2[t + 2])) / 2; return near(s, 56.25, 1e-6); })()); }

  // the gallery's own holes
  { const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gs = makeSolid(gp), gw = createWorld(gp);
    const sOf = (surface) => gp.surfaceOpenings.filter((o) => o.surface === surface);
    report('hole', 'gallery: 4 holes (2 ceiling, 2 floor), 12 ceiling cells and 8 floor cells, floor edge heights 0.9 dry and 0.3 wet, cameras surface-opening-dry/wet; the holes are open to light and walking exactly where they are and the floor beside them is still there',
      gp.surfaceOpenings.length === 4 && sOf('ceiling').length === 2 && sOf('floor').length === 2 && gp.ceilingOpeningCells.size === 12 && gp.floorOpeningCells.size === 8 && near(sOf('floor')[0].floorY, 0.9, 1e-6) && near(sOf('floor')[1].floorY, 0.3, 1e-6)
      && !gs(5.2, gp.ceiling + 0.1, 5.5) && gs(4.4, gp.ceiling + 0.1, 5.5) && !gs(13.2, gp.ceiling + 0.1, 5.5) && !gs(6.5, -0.1, 5.5) && gs(5.5, -0.1, 5.5) && !gs(14.5, -0.1, 5.5)
      && gw.groundHeight(6.5, 5.5) === Infinity && gw.groundHeight(14.5, 5.5) === Infinity && gw.groundHeight(5.5, 5.5) !== Infinity && gp.cameras['surface-opening-dry'] && gp.cameras['surface-opening-wet'], `${gp.surfaceOpenings.length} holes`); }
}
// 25. spiral stairs (components-plan item 18): parser, solid occupancy, mesh, walking, ground and water
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const N = 15, setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const SP = (over = {}) => ({ type: 'spiralStair', center: [3.5, 3.5], radius: 0.75, coreRadius: 0.15, stepsPerTurn: 8, steps: 12, rise: 0.2, thickness: 0.08, startAngle: 0, direction: 'CW', ...over });
  const mk = (objs, tweak, digit = '0') => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push(digit.repeat(N)); }
    const j = { id: 'spiral-test', unit: 0.5, ceiling: 4.5, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1, 1.6, 0.8], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const rm = (objs, tweak, digit) => parseRoom(JSON.stringify(mk(objs, tweak, digit)));
  const bad = (name, objs, which, tweak, ...needles) => {
    const { msg } = load(mk(objs, tweak)), at = `object ${which + 2} (spiralStair)`, res = needles.map((n) => n.replace('@', at));
    report('spiral', `${name} is rejected, naming ${res.join(' and ')}`, !!msg && msg.includes('room "spiral-test"') && res.every((n) => msg.includes(n)), msg || 'LOADED');
  };
  const ok = (name, objs, tweak, check = () => true, digit) => { let r, msg; try { r = rm(objs, tweak, digit); } catch (e) { msg = e.message; } report('spiral', `${name} loads`, !!r && check(r), msg || 'loads'); };
  const DEG = Math.PI / 180, at = (deg, rho) => [3.5 + rho * Math.cos(deg * DEG), 3.5 + rho * Math.sin(deg * DEG)]; // a point round the centre; the angle grows from +x toward +z
  const top = (k, base = 0) => base + 0.2 * (k + 1), TR = (k, base = 0) => [top(k, base) - 0.08, top(k, base)]; // y range of tread k (from 0), worked out by hand: 0.2 apart, 0.08 thick

  // parser: legal numbers
  ok('a stair of 12 steps, 8 a turn (one and a half turns)', [SP()], null, (r) => { const s = r.spiralStairs[0]; return r.spiralStairs.length === 1 && s.q === 3 && s.S === 24 && s.segmentsPerStep === 3 && s.segmentsPerTurn === 24 && s.baseY === 0 && near(s.topY, 2.4, 1e-9) && s.treads.length === 12 && s.ringIn.length === 24 && s.ringOut.length === 24; });
  ok('CCW', [SP({ direction: 'CCW' })]);
  ok('startAngle 90 and -90', [SP({ startAngle: 90 }), SP({ center: [5.5, 3.5], startAngle: -90 })]);
  { const probe = (a) => { const r2 = rm([SP({ startAngle: a })]), p = at(22.5, 0.5), p2 = at(112.5, 0.5), sd = makeSolid(r2); return [sd(p[0], 0.16, p[1]), sd(p2[0], 0.16, p2[1])].join(); };
    report('spiral', 'startAngle 360 and -360 load and give the same stair as 0 (first tread solid at 22.5 degrees, free at 112.5)', probe(360) === 'true,false' && probe(-360) === 'true,false' && probe(0) === 'true,false', `${probe(360)} ${probe(-360)}`); }
  ok('one step', [SP({ steps: 1 })], null, (r) => near(r.spiralStairs[0].topY, 0.2, 1e-9));
  ok('four steps to a turn, one turn, and three turns', [SP({ stepsPerTurn: 4, steps: 4 }), SP({ center: [5.5, 3.5], steps: 24, rise: 0.18, thickness: 0.05 })]);
  ok('the default direction (CW) and startAngle (0)', [(() => { const o = SP(); delete o.direction; delete o.startAngle; return o; })()], null, (r) => r.spiralStairs[0].direction === 'CW' && r.spiralStairs[0].startAngle === 0);
  ok('a top 0.1 m under the ceiling (22 steps, top 4.4, ceiling 4.5)', [SP({ steps: 22 })], null, (r) => near(r.spiralStairs[0].topY, 4.4, 1e-9));
  ok('a top exactly 0.001 m under the ceiling (12 steps, top 2.4, ceiling 2.401)', [SP()], (j) => { j.ceiling = 2.401; });
  bad('a top exactly at the ceiling (12 steps, top 2.4, ceiling 2.4)', [SP()], 0, (j) => { j.ceiling = 2.4; }, '@', 'ceiling');
  ok('on a platform (base 0.9)', [SP(), { type: 'platform', x: [5, 8], z: [5, 8], top: 0.9 }], null, (r) => near(r.spiralStairs[0].baseY, 0.9, 1e-6) && near(r.spiralStairs[0].topY, 3.3, 1e-6));
  ok('on raised floor (floor digit 6 = 0.9)', [SP()], null, (r) => near(r.spiralStairs[0].baseY, 0.9, 1e-6), '6');
  ok('with a ceiling hole above it', [SP(), { type: 'surfaceOpening', surface: 'ceiling', x: [5, 8], z: [5, 8] }]);
  ok('a camera outside the cylinder (0.9 m from the centre)', [SP()], (j) => { j.objects.find((o) => o.name === 'main').pos = [4.4, 1.6, 3.5]; });
  // parser: rejections (every one names the room, the file index of the object, its type and the field)
  bad('coreRadius equal to radius', [SP({ coreRadius: 0.75 })], 0, null, '@', '"coreRadius"');
  bad('a tread 0.0005 m wide', [SP({ radius: 0.1505, coreRadius: 0.15 })], 0, null, '@', '"radius" and "coreRadius"');
  bad('rise equal to thickness (no gap)', [SP({ rise: 0.08 })], 0, null, '@', '"rise" and "thickness"');
  bad('thickness above rise', [SP({ thickness: 0.09, rise: 0.08 })], 0, null, '@', '"rise" and "thickness"');
  for (const f of ['radius', 'coreRadius', 'rise', 'thickness']) bad(`${f} 0.0005`, [SP({ [f]: 0.0005 })], 0, null, '@', `"${f}"`);
  for (const [name, o] of [['3', { stepsPerTurn: 3 }], ['65', { stepsPerTurn: 65 }], ['8.5', { stepsPerTurn: 8.5 }], ['1e20', { stepsPerTurn: 1e20 }]]) bad(`stepsPerTurn ${name}`, [SP(o)], 0, null, '@', '"stepsPerTurn"');
  for (const [name, o] of [['0', { steps: 0 }], ['257', { steps: 257, rise: 0.0175, thickness: 0.01 }], ['2.5', { steps: 2.5 }], ['1e20', { steps: 1e20 }]]) bad(`steps ${name}`, [SP(o)], 0, null, '@', '"steps"');
  bad('direction "cw"', [SP({ direction: 'cw' })], 0, null, '@', '"direction"');
  bad('startAngle 361', [SP({ startAngle: 361 })], 0, null, '@', '"startAngle"');
  bad('startAngle a string', [SP({ startAngle: 'x' })], 0, null, '@', '"startAngle"');
  bad('a centre too close to the wall (0.5, 0.5)', [SP({ center: [0.5, 0.5] })], 0, null, '@', 'outside the plan');
  bad('a top over the ceiling (23 steps, top 4.6)', [SP({ steps: 23 })], 0, null, '@', 'ceiling');
  bad('a stair of 1e17 height (floor step 1e17: rise and thickness are lost at that size)', [SP()], 0, (j) => { j.floorStep = 1e17; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); }, '@', '"rise"');
  bad('a tread whose thickness is lost in rounding (floor step 1e16, rise 4: 0.08 m is under half the 2 m the numbers are apart)', [SP({ rise: 4, thickness: 0.08 })], 0, (j) => { j.floorStep = 1e16; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); }, '@', 'under 0.001 m thick');
  bad('a first tread with no gap under it after rounding (floor step 1e15, rise 0.1, thickness 0.08)', [SP({ rise: 0.1, thickness: 0.08 })], 0, (j) => { j.floorStep = 1e15; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); }, '@', 'leaves under 0.001 m under it');
  bad('a core whose second chord collapses in rounding while the first is fine (centre 1e15, core 0.2, start 15 degrees: the numbers are 0.125 m apart)', [SP({ center: [1e15, 1e15], coreRadius: 0.2, startAngle: 15 })], 0, (j) => { j.unit = 1e14; }, '@', 'core chord 1 is under 0.001 m');
  bad('a ring whose corners are rounded more than half a slice off their angle (centre 1e14, radius 6, core 0.4, start 15 degrees)', [SP({ center: [1e14, 1e14], radius: 6, coreRadius: 0.4, startAngle: 15 })], 0, (j) => { j.unit = 1e13; }, '@', 'half a slice');
  bad('a slice with sound chords and angles but three corners in a row (centre 1e14, radius 0.165, core 0.15, start 3 degrees, unit 1e13)', [SP({ center: [1e14, 1e14], radius: 0.165, coreRadius: 0.15, startAngle: 3 })], 0, (j) => { j.unit = 1e13; }, '@', 'slice 4 is degenerate or not strictly convex');
  bad('a core whose real chord is under 0.001 m (coreRadius 0.001: 0.00026 m)', [SP({ coreRadius: 0.001 })], 0, null, '@', 'core chord 0 is under 0.001 m');
  bad('a footprint that rounds to nothing (centre 7.5e17, cells of 1e17 m): refused before any cell is looked at', [SP({ center: [7.5e17, 7.5e17] })], 0, (j) => { j.unit = 1e17; }, '@', 'under 0.001 m across');
  bad('a ring of 37696 corners (radius 1500 m)', [SP({ center: [7500, 7500], radius: 1500, stepsPerTurn: 64, steps: 2, rise: 0.5, thickness: 0.1 })], 0, (j) => { j.unit = 1000; j.ceiling = 4.5; }, '@', 'slices');
  bad('a stair that needs over 100000 triangles (radius 150 m, 256 steps, 64 a turn)', [SP({ center: [750, 750], radius: 150, stepsPerTurn: 64, steps: 256, rise: 0.0175, thickness: 0.01 })], 0, (j) => { j.unit = 100; }, '@', 'triangles');
  bad('a footprint over a wall cell', [SP()], 0, (j) => setCell(j.grids.plan, 6, 6, '#'), '@', 'not floor');
  bad('a footprint over a doorway', [SP(), { type: 'doorway', cell: [7, 7], side: 'N', width: 0.5, height: 2 }], 0, (j) => setCell(j.grids.plan, 7, 7, '#'), '@', 'doorway');
  bad('a footprint over a ramp', [SP(), { type: 'ramp', x: [6, 7], z: [6, 7], dir: 'S', from: 0.3, to: 0.6 }], 0, null, '@', 'ramp cell');
  bad('a footprint over floor of two heights', [SP()], 0, (j) => setCell(j.grids.floor, 5, 5, '1'), '@', 'two heights');
  bad('a footprint over a floor hole', [SP(), { type: 'surfaceOpening', surface: 'floor', x: [6, 7], z: [6, 7] }], 0, null, '@', 'floor opening');
  bad('a footprint that meets a column', [SP(), { type: 'column', center: [3.5, 3.5], shape: 'round', baseSize: 0.6, topSize: 0.6, height: 2 }], 0, null, '@', 'overlap column object 3');
  bad('a footprint that meets a railing', [SP(), { type: 'railing', from: [2, 3.5], to: [5, 3.5], height: 1, thickness: 0.1, postSpacing: 1 }], 0, null, '@', 'overlap railing object 3');
  { const LAD = { type: 'ladder', edge: [3.5, 1.5], side: 'S', width: 0.8, thickness: 0.08, standOff: 2.0, handHeight: 0.5, rungs: 3 }, hi = (j) => { for (const x of [6, 7]) setCell(j.grids.floor, x, 2, '8'); };
    bad('a footprint that meets a ladder', [LAD, SP()], 1, hi, '@', 'overlap ladder object 2'); }
  bad('a footprint that meets an earlier spiral', [SP(), SP({ center: [4.5, 3.5] })], 1, null, '@', 'overlap spiralStair object 2');
  ok('two spirals side by side (touching boxes are not an overlap)', [SP(), SP({ center: [5.0, 3.5] })]);
  bad('the main camera inside the cylinder', [SP()], 0, (j) => { j.objects.find((o) => o.name === 'main').pos = [3.5, 1.6, 3.5]; }, '@', 'camera "main"');
  bad('another camera inside the cylinder', [SP(), { type: 'camera', name: 'second', pos: [3.9, 1.6, 3.5], look: [1, 1.6, 1] }], 0, null, '@', 'camera "second"');

  // solid occupancy: heights worked out by hand (tread k: top 0.2 (k+1), 0.08 thick; 45 degrees to a step; the first tread begins at 0 degrees)
  const R0 = rm([SP()]), S0 = makeSolid(R0), P22 = at(22.5, 0.5);
  report('spiral', 'solid: at 22.5 degrees, 0.5 m out, the first tread (y 0.12-0.20) and the ninth (y 1.72-1.80, one turn up) are solid and nothing else is',
    [[0.10, false], [0.16, true], [0.25, false], [0.80, false], [1.76, true], [1.90, false]].every(([y, want]) => S0(P22[0], y, P22[1]) === want), '6 probes');
  { let okAll = true, bad2 = '';
    for (let k = 0; k < 12; k++) {
      const [y0, y1] = TR(k), c = 22.5 + 45 * k, p = at(c, 0.5), q = at(c + 180, 0.5);
      for (const [name, got, want] of [['inside', S0(p[0], (y0 + y1) / 2, p[1]), true], ['above', S0(p[0], y1 + 0.04, p[1]), false], ['below', S0(p[0], y0 - 0.04, p[1]), false], ['opposite', S0(q[0], (y0 + y1) / 2, q[1]), false]]) if (got !== want) { okAll = false; bad2 += ` k${k}-${name}`; }
    }
    report('spiral', 'solid: every one of the 12 treads is solid in its own angle and height (45 degrees to a step) and free just above, just below and on the opposite side', okAll, bad2.trim()); }
  report('spiral', 'solid: the core is solid at y 0.5, 1.5 and 2.39 (0.1 m from the axis); the gaps between turns are free 0.3 m out; nothing above the top 2.4', [0.5, 1.5, 2.39].every((y) => S0(3.6, y, 3.5)) && !S0(3.6, 2.41, 3.5) && !S0(at(22.5, 0.3)[0], 0.5, at(22.5, 0.3)[1]) && !S0(at(200, 0.5)[0], 1.1, at(200, 0.5)[1]));
  { const o = at(7.5, 0.74), o2 = at(7.5, 0.749), i1 = at(7.5, 0.148), i2 = at(7.5, 0.1495), v = at(15, 0.749); // 7.5 degrees: halfway between two ring corners, the outer chord is 0.75 cos 7.5 = 0.74358 out
    report('spiral', 'solid: the edge is the polygon chord, not the circle: at 7.5 degrees 0.74 m out is solid and 0.749 m out is free (circle 0.75); at a corner (15 degrees) 0.749 is solid; the core chord is 0.1487 out (0.148 solid, 0.1495 free)',
      S0(o[0], 0.16, o[1]) && !S0(o2[0], 0.16, o2[1]) && S0(v[0], 0.16, v[1]) && S0(i1[0], 0.5, i1[1]) && !S0(i2[0], 0.5, i2[1]), '5 probes'); }
  { const p = at(149.04, Math.hypot(0.5, 0.3)); // a point on the cell boundary x = 3.0 (cells 5 and 6), in the fourth tread (135-180 degrees: y 0.72-0.80)
    report('spiral', 'solid: probes on a cell boundary (x 2.9999 / 3.0 / 3.0001 at z 3.8) in the fourth tread are all solid', [2.9999, 3.0, 3.0001].every((x) => S0(x, 0.76, 3.8)) && Math.abs(p[0] - 3.0) < 1e-3, '3 probes'); }
  { const Rc = rm([SP({ direction: 'CCW' })]), Sc = makeSolid(Rc), a = at(-22.5, 0.5), b = at(22.5, 0.5), c1 = at(-67.5, 0.5);
    report('spiral', 'CCW mirrors CW: the first tread is at -22.5 degrees (solid y 0.16), not at +22.5; the second at -67.5 (y 0.36)', Sc(a[0], 0.16, a[1]) && !Sc(b[0], 0.16, b[1]) && Sc(c1[0], 0.36, c1[1]) && !Sc(a[0], 0.36, a[1]), '4 probes');
    const Rs = rm([SP({ startAngle: 90 })]), Ss = makeSolid(Rs), d = at(112.5, 0.5);
    report('spiral', 'startAngle 90 turns the first tread to 90-135 degrees (solid at 112.5, free at 22.5)', Ss(d[0], 0.16, d[1]) && !Ss(b[0], 0.16, b[1]), '2 probes'); }
  { const Rh = rm([SP()], null, '6'), Sh = makeSolid(Rh);
    report('spiral', 'on floor 0.9 the treads are 0.9 higher (first tread y 1.02-1.10: 1.0 free, 1.06 solid)', !Sh(P22[0], 1.0, P22[1]) && Sh(P22[0], 1.06, P22[1]) && Sh(P22[0], 2.66, P22[1]), '3 probes'); }

  // mesh: the new triangles come after the old ones; their area is worked out from the formula; every one is well formed
  const without = rm([]), M0 = buildSurfaces(without, mat), M1 = buildSurfaces(R0, mat);
  report('spiral', 'mesh: the five arrays of the room without the stair are a prefix of the room with it (pos, nor, uv, col, idx)', ['pos', 'nor', 'uv', 'col', 'idx'].every((k) => M1[k].length > M0[k].length && M0[k].every((v, i) => v === M1[k][i])), `${M1.idx.length / 3 - M0.idx.length / 3} new triangles`);
  { const tri = [], P = (k) => [M1.pos[3 * k], M1.pos[3 * k + 1], M1.pos[3 * k + 2]];
    for (let t = M0.idx.length; t < M1.idx.length; t += 3) tri.push([M1.idx[t], M1.idx[t + 1], M1.idx[t + 2]]);
    const cross = (a, b, c) => { const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], e2 = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; return [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]]; };
    let area = 0, degenerate = 0, outOfRange = 0, nonFinite = 0, wrongWinding = 0, inwardWall = 0, endFaces = 0, up = 0, down = 0, endWrong = 0;
    for (const [a, b, c] of tri) {
      if (![a, b, c].every((k) => Number.isInteger(k) && k >= 0 && k < M1.pos.length / 3)) { outOfRange++; continue; }
      const A = P(a), B = P(b), C = P(c);
      if (![...A, ...B, ...C].every(Number.isFinite)) { nonFinite++; continue; }
      const cr = cross(A, B, C), ar = Math.hypot(...cr) / 2; area += ar;
      if (!(ar > 1e-12)) { degenerate++; continue; }
      const n = [M1.nor[3 * a], M1.nor[3 * a + 1], M1.nor[3 * a + 2]];
      if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] <= 0) wrongWinding++;
      if (n[1] > 0.5) up++; else if (n[1] < -0.5) down++;
      else {
        const cen = [(A[0] + B[0] + C[0]) / 3 - 3.5, (A[2] + B[2] + C[2]) / 3 - 3.5], rad = Math.hypot(...cen), dot = (n[0] * cen[0] + n[2] * cen[1]) / rad;
        if (Math.abs(dot) < 1e-6) { // a radial end face: its normal must run away from the tread it ends (the tread's own middle is at 22.5 + 45 k degrees)
          endFaces++; const k = Math.ceil((((A[1] + B[1] + C[1]) / 3) - 1e-9) / 0.2) - 1, mc = at(22.5 + 45 * k, 0.45), tv = [mc[0] - (A[0] + B[0] + C[0]) / 3, mc[1] - (A[2] + B[2] + C[2]) / 3];
          if (n[0] * tv[0] + n[2] * tv[1] >= 0) endWrong++;
        } else if (dot < 0) inwardWall++;
      }
    }
    const dl = (2 * Math.PI) / 24, cR = 2 * 0.75 * Math.sin(dl / 2), cr0 = 2 * 0.15 * Math.sin(dl / 2);
    const Atread = 3 * (0.75 ** 2 - 0.15 ** 2) * Math.sin(dl) + 3 * cR * 0.08 + 2 * (0.75 - 0.15) * 0.08, Acore = 24 * cr0 * 2.4 + (24 / 2) * 0.15 ** 2 * Math.sin(dl) - 12 * 3 * cr0 * 0.08, want = 12 * Atread + Acore;
    report('spiral', `mesh: the new area is the formula's ${want.toFixed(6)} m2 (12 treads: top, underside, outer wall, two end faces; the core without the strips each tread covers; the cap)`, Math.abs(area - want) < 1e-6, `got ${area.toFixed(6)}`);
    report('spiral', 'mesh: every new triangle has finite numbers, valid indices, a real area, and a winding that agrees with its normal', outOfRange + nonFinite + degenerate + wrongWinding === 0, `${outOfRange} bad index, ${nonFinite} not finite, ${degenerate} flat, ${wrongWinding} wrong winding`);
    report('spiral', 'mesh: the outer walls and the core face outward (no inward wall triangle), 96 end-face triangles (12 treads x 2 faces x 4) all point away from their tread, and there are tops and undersides', inwardWall === 0 && endFaces === 96 && endWrong === 0 && up > 0 && down > 0, `${inwardWall} inward, ${endFaces} end faces, ${endWrong} wrong end, ${up} up ${down} down`); }
  { const c = (dg, rho) => at(dg, rho), p = c(22.5, 0.5);
    const hit = (y, d) => rayHit(M1, [p[0], y, p[1]], d, 5), nearN = (a, b) => a !== null && near(a, b, 1e-4);
    report('spiral', 'mesh: rays at 22.5 degrees, 0.5 m out: from y 0.3 down hits the first top at 0.1 and up the ninth underside at 1.42 (nothing in between); from y 1.9 down hits the ninth top at 0.1 and up the ceiling at 2.6; from y 0.05 up hits the first underside at 0.07 and down the floor at 0.05',
      nearN(hit(0.3, [0, -1, 0]), 0.1) && nearN(hit(0.3, [0, 1, 0]), 1.42) && nearN(hit(1.9, [0, -1, 0]), 0.1) && nearN(hit(1.9, [0, 1, 0]), 2.6) && nearN(hit(0.05, [0, 1, 0]), 0.07) && nearN(hit(0.05, [0, -1, 0]), 0.05), '6 rays');
    const s45 = Math.sin(Math.PI / 4), e = 0.5 * Math.sin(22.5 * DEG);
    report('spiral', 'mesh: both end faces of the first tread exist (from its middle at y 0.16: the face at 0 degrees is 0.19134 away in -z, the face at 45 degrees the same along the turn)', nearN(rayHit(M1, [p[0], 0.16, p[1]], [0, 0, -1], 5), e) && nearN(rayHit(M1, [p[0], 0.16, p[1]], [-s45, 0, s45], 5), e), `e ${e.toFixed(5)}`);
    const o = c(22.5, 0.9);
    const rr = rayHit(M1, [o[0], 0.16, o[1]], [-Math.cos(22.5 * DEG), 0, -Math.sin(22.5 * DEG)], 5), edge = 0.75 * Math.cos(7.5 * DEG); // 22.5 degrees is the middle of the slice 15-30: the chord there is 0.74358 out
    report('spiral', 'mesh: from 0.9 m out at the middle of a slice (22.5 degrees) a ray toward the axis hits the outer chord at 0.9 - 0.74358 = 0.15642 m', nearN(rr, 0.9 - edge), `got ${rr}`); }

  // every attribute of the new vertices, and the CCW mirror
  { const triStats = (Mx) => {
      const V = Mx.pos.length / 3, v0 = M0.pos.length / 3, st = { lens: Mx.nor.length === 3 * V && Mx.col.length === 3 * V && Mx.uv.length === 2 * V, nonFinite: 0, nonUnit: 0, notPerp: 0, wrong: 0, area: 0 };
      for (let k = v0; k < V; k++) {
        if (![Mx.pos[3 * k], Mx.pos[3 * k + 1], Mx.pos[3 * k + 2], Mx.nor[3 * k], Mx.nor[3 * k + 1], Mx.nor[3 * k + 2], Mx.col[3 * k], Mx.col[3 * k + 1], Mx.col[3 * k + 2], Mx.uv[2 * k], Mx.uv[2 * k + 1]].every(Number.isFinite)) st.nonFinite++;
        if (Math.abs(Math.hypot(Mx.nor[3 * k], Mx.nor[3 * k + 1], Mx.nor[3 * k + 2]) - 1) > 1e-6) st.nonUnit++;
      }
      for (let t = M0.idx.length; t < Mx.idx.length; t += 3) {
        const [a, b, c] = [Mx.idx[t], Mx.idx[t + 1], Mx.idx[t + 2]], P = (k) => [Mx.pos[3 * k], Mx.pos[3 * k + 1], Mx.pos[3 * k + 2]], A = P(a), B = P(b), C = P(c);
        const e1 = [B[0] - A[0], B[1] - A[1], B[2] - A[2]], e2 = [C[0] - A[0], C[1] - A[1], C[2] - A[2]], n = [Mx.nor[3 * a], Mx.nor[3 * a + 1], Mx.nor[3 * a + 2]];
        const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
        st.area += Math.hypot(...cr) / 2;
        if (cr[0] * n[0] + cr[1] * n[1] + cr[2] * n[2] <= 0) st.wrong++;
        for (const e of [e1, e2]) if (Math.abs(n[0] * e[0] + n[1] * e[1] + n[2] * e[2]) / Math.hypot(...e) > 1e-6) st.notPerp++; // the normal stands square on the real triangle
      }
      return st;
    };
    const Mc = buildSurfaces(rm([SP({ direction: 'CCW' })]), mat), cw = triStats(M1), ccw = triStats(Mc), dl = (2 * Math.PI) / 24, cR = 2 * 0.75 * Math.sin(dl / 2), cr0 = 2 * 0.15 * Math.sin(dl / 2);
    const want = 12 * (3 * (0.75 ** 2 - 0.15 ** 2) * Math.sin(dl) + 3 * cR * 0.08 + 2 * (0.75 - 0.15) * 0.08) + 24 * cr0 * 2.4 + (24 / 2) * 0.15 ** 2 * Math.sin(dl) - 12 * 3 * cr0 * 0.08;
    for (const [name, st] of [['CW', cw], ['CCW', ccw]]) report('spiral', `mesh (${name}): pos, nor, uv and col are all finite and their lengths agree, every new normal is a unit vector standing square on its real triangle, every winding agrees with the normal, and the area is ${want.toFixed(6)} m2`,
      st.lens && st.nonFinite === 0 && st.nonUnit === 0 && st.notPerp === 0 && st.wrong === 0 && Math.abs(st.area - want) < 1e-6, `lens ${st.lens}, not finite ${st.nonFinite}, not unit ${st.nonUnit}, not square ${st.notPerp}, wrong winding ${st.wrong}, area ${st.area.toFixed(6)}`);
    const pm = at(-22.5, 0.5), hitC = (y, d, o = pm) => rayHit(Mc, [o[0], y, o[1]], d, 5), s45 = Math.sin(Math.PI / 4), e = 0.5 * Math.sin(22.5 * DEG), nearN = (a, b) => a !== null && near(a, b, 1e-4);
    report('spiral', 'mesh (CCW): the rays of the CW stair, mirrored in z (first tread at -22.5 degrees): 0.1 down and 1.42 up from y 0.3, 0.1 down and 2.6 up from y 1.9, and both end faces of the first tread 0.19134 away',
      nearN(hitC(0.3, [0, -1, 0]), 0.1) && nearN(hitC(0.3, [0, 1, 0]), 1.42) && nearN(hitC(1.9, [0, -1, 0]), 0.1) && nearN(hitC(1.9, [0, 1, 0]), 2.6) && nearN(hitC(0.16, [0, 0, 1]), e) && nearN(hitC(0.16, [-s45, 0, -s45]), e), '6 rays'); }

  // walking, with the real mover: the circle must never overlap the cylinder (checked with blocked() and with a distance of our own)
  const walk = (rr, x0, z0, yaw, secs, intent = FWD) => {
    const ww = createWorld(rr);
    let s = initialState(ww, x0, z0, ww.groundHeight(x0, z0) + BODY, yaw, 0), overlap = 0, indep = 0, finite = true, feetOff = 0, touch = null, maxAlong = 0;
    const log = [];
    for (let i = 0; i < Math.round(secs / FIXED_DT); i++) {
      s = step(s, intent, mid, ww, FIXED_DT); log.push([s.x, s.z]);
      if (!Object.values(s).every((v) => typeof v !== 'number' || Number.isFinite(v))) { finite = false; break; }
      if (Math.abs(s.y) > 1e-5) feetOff++;
      if (ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++;
      const dist = Math.hypot(s.x - 3.5, s.z - 3.5);
      if (dist < 0.75 + R - 1e-3) indep++;
      if (touch === null && dist <= 0.75 + R + 0.005) touch = [s.x, s.z];
      if (touch) maxAlong = Math.max(maxAlong, Math.hypot(s.x - touch[0], s.z - touch[1]));
    }
    return { s, overlap, indep, finite, feetOff, touch, maxAlong, log, ww };
  };
  for (const [name, x, z, yaw, axis, want] of [['the +z side', 3.5, 6.5, 0, 'z', 4.5], ['the -z side', 3.5, 1.0, SOUTH, 'z', 2.5], ['the +x side', 6.5, 3.5, WEST, 'x', 4.5], ['the -x side', 1.0, 3.5, EAST, 'x', 2.5]]) {
    for (const [label, level] of [['dry', 0], ['wet', 0.6]]) {
      const rr = rm([SP()]); rr.waterLevel = level; const a = walk(rr, x, z, yaw, 6);
      report('spiral', `walking at the stair from ${name} (${label}): stops ${R} m from the cylinder (${axis} ${want}), feet stay at the floor at every step, every state number finite, never inside, water depth ${level}`,
        a.finite && a.overlap === 0 && a.indep === 0 && a.feetOff === 0 && near(a.s[axis], want, 0.02) && near(a.s.waterDepth, level, 1e-6), `${axis} ${a.s[axis].toFixed(3)} want ${want}, overlap ${a.overlap}, indep ${a.indep}, feet off ${a.feetOff}`);
    }
  }
  { const a = walk(rm([SP()]), 1.0, 2.9, EAST, 6);
    report('spiral', 'walking at a slant (z 2.9, heading +x): first reaches the cylinder, then moves more than 0.2 m along it, never inside', a.finite && a.touch !== null && a.maxAlong > 0.2 && a.overlap === 0 && a.indep === 0 && a.feetOff === 0, `touch ${a.touch}, along ${a.maxAlong.toFixed(3)}, overlap ${a.overlap}`); }
  { const rr = rm([SP()]), a = walk(rr, 3.5, 6.5, 0, 4), ww = a.ww; let s = a.s; const z1 = s.z;
    for (let i = 0; i < 120; i++) s = step(s, { moveX: 0, moveZ: -1, lookDX: 0, lookDY: 0 }, mid, ww, FIXED_DT);
    report('spiral', 'walking back from the cylinder: first stops at z 4.5, then leaves without sticking', near(z1, 4.5, 0.02) && s.z > z1 + 0.3 && !ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY), `${z1.toFixed(3)} -> ${s.z.toFixed(3)}`); }
  { const ww = createWorld(R0), b = (x, z, y = 0, bh = BODY) => ww.blocked(x, z, y, R, CLIMB, bh), c = (r) => [3.5 + r * Math.cos(Math.PI / 4), 3.5 + r * Math.sin(Math.PI / 4)];
    report('spiral', 'blocked: the circle is the shape: 0.01 m outside it is free and 0.01 m inside blocked on the axis; a corner of its bounding box (4.22, 4.22) is free for a body (1.018 m from the axis) and 4.2 blocked (0.99)', !b(3.5, 3.5 + 1.0 + 0.01) && b(3.5, 3.5 + 1.0 - 0.01) && !b(4.22, 4.22) && b(4.2, 4.2));
    report('spiral', 'blocked: a plan query (bodyHeight 0) is blocked too; feet above the top (2.41) are not blocked; feet at the floor under a high body are', b(3.5, 4.4, 0, 0) && !b(3.5, 4.4, 2.41) && b(3.5, 4.4, 0) && b(3.5, 4.4, 2.0, 0.1) === true, 'probes'); }
  // ground and water: a spiral never enters the height field or the water plan
  { const wo = createWorld(without), wi = createWorld(R0);
    let same = true;
    for (let x = 0.1; x < 7.5; x += 0.25) for (let z = 0.1; z < 7.5; z += 0.25) if (wo.groundHeight(x, z) !== wi.groundHeight(x, z) || wo.waterDepth(x, z) !== wi.waterDepth(x, z) || wo.cellHeight(Math.floor(x / 0.5), Math.floor(z / 0.5), x, z) !== wi.cellHeight(Math.floor(x / 0.5), Math.floor(z / 0.5), x, z)) same = false;
    report('spiral', 'ground, cell heights and water depth are the same with and without the stair (a stair is not a floor)', same && R0.platformHeights.size === 0 && R0.stairs.length === 0);
    report('spiral', 'the water plan is the same with and without the stair', JSON.stringify(buildWaterPlan(without)) === JSON.stringify(buildWaterPlan(R0))); }

  // the gallery's own stairs
  { const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gs = makeSolid(gp), gw = createWorld(gp), L = gp.spiralStairs, cl = (st, deg, rho) => [st.center[0] + rho * Math.cos(deg * DEG), st.center[1] + rho * Math.sin(deg * DEG)];
    report('spiral', 'gallery: 2 stairs of 12 treads (24 slices a turn), the dry one on floor 0.9 reaching 3.3 m, the wet one on floor 0.3 reaching 2.7 m, centres x 1.3 and 9.3 at z 5.5; cameras spiral-stair-dry/wet',
      L.length === 2 && L.every((st) => st.treads.length === 12 && st.S === 24 && st.q === 3 && st.center[1] === 5.5) && near(L[0].baseY, 0.9, 1e-5) && near(L[0].topY, 3.3, 1e-5) && near(L[1].baseY, 0.3, 1e-5) && near(L[1].topY, 2.7, 1e-5) && near(L[0].center[0], 1.3, 1e-9) && near(L[1].center[0], 9.3, 1e-9) && !!gp.cameras['spiral-stair-dry'] && !!gp.cameras['spiral-stair-wet']);
    report('spiral', "gallery: on each stair the first and ninth treads (one turn apart) are solid at 22.5 degrees, the space between them is free, and the wet stair's first tread top (0.5 m) is under the water (0.6 m)",
      L.length === 2 && L.every((st) => { const p = cl(st, 22.5, 0.5), b = st.baseY; return gs(p[0], b + 0.16, p[1]) && gs(p[0], b + 1.76, p[1]) && !gs(p[0], b + 0.8, p[1]) && !gs(p[0], b + 0.25, p[1]); }) && L[1].baseY + 0.2 < gp.waterLevel - 0.05);
    report('spiral', 'gallery: each stair blocks a body 0.01 m inside its cylinder and not 0.01 m outside it (a body of the mid preset)', L.length === 2 && L.every((st) => { const [x, z] = st.center, y = gw.groundHeight(x + 1.2, z); return gw.blocked(x + 1.0 - 0.01, z, y, R, CLIMB, BODY) && !gw.blocked(x + 1.0 + 0.01, z, y, R, CLIMB, BODY); }));
  }
}
// 26. small props (components-plan item 20): parser, solid occupancy, mesh, walking, ground and water, the gallery's own props
{
  const mid = feels.find(([n]) => n === 'mid')[1];
  const R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
  const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
  const N = 15, setCell = (rows, x, z, ch) => { rows[z] = rows[z].slice(0, x) + ch + rows[z].slice(x + 1); };
  const BL = (over = {}) => ({ type: 'prop', kind: 'block', center: [3.5, 3.5], width: 0.8, depth: 0.6, height: 0.5, ...over });
  const GR = (over = {}) => ({ type: 'prop', kind: 'grille', center: [0.5, 3.5], side: 'E', width: 0.8, depth: 0.12, height: 0.6, lift: 0.2, slats: 4, thickness: 0.06, ...over });
  const mk = (objs, tweak, digit = '0') => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push(digit.repeat(N)); }
    const j = { id: 'prop-test', unit: 0.5, ceiling: 4.5, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [1.5, 1.6, 1.0], look: [2.5, 1.6, 3] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const rm = (objs, tweak, digit) => parseRoom(JSON.stringify(mk(objs, tweak, digit)));
  const bad = (name, objs, which, tweak, ...needles) => {
    const { msg } = load(mk(objs, tweak)), at = `object ${which + 2} (prop)`, res = needles.map((n) => n.replace('@', at));
    report('prop', `${name} is rejected, naming ${res.join(' and ')}`, !!msg && msg.includes('room "prop-test"') && res.every((n) => msg.includes(n)), msg || 'LOADED');
  };
  const ok = (name, objs, tweak, check = () => true, digit) => { let r, msg; try { r = rm(objs, tweak, digit); } catch (e) { msg = e.message; } report('prop', `${name} loads`, !!r && check(r), msg || 'loads'); };
  const B = (r, k = 0) => r.props[k].bounds, Bn = (b) => [b.x0, b.x1, b.z0, b.z1, b.y0, b.y1], same = (a, b, tol = 1e-9) => a.length === b.length && a.every((v, i) => near(v, b[i], tol));
  const area = (m) => { let a = 0; for (let t = 0; t < m.idx.length; t += 3) { const P = (k) => m.pos.slice(3 * m.idx[t + k], 3 * m.idx[t + k] + 3), p = P(0), q = P(1), s = P(2), e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [s[0] - p[0], s[1] - p[1], s[2] - p[2]]; a += 0.5 * Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]); } return a; };

  // parser: legal numbers. The expected boxes are worked out by hand: block x 3.1-3.9, z 3.2-3.8, y 0-0.5; grille x 0.5-0.62, z 3.1-3.9, y 0.2-0.8, four slats 0.06 thick with 0.12 gaps
  ok('a block', [BL()], null, (r) => r.props.length === 1 && r.props[0].parts.length === 1 && same(Bn(B(r)), [3.1, 3.9, 3.2, 3.8, 0, 0.5]));
  ok('a grille: four slats 0.20-0.26, 0.38-0.44, 0.56-0.62, 0.74-0.80', [GR()], null, (r) => { const p = r.props[0]; return p.parts.length === 4 && same(Bn(B(r)), [0.5, 0.62, 3.1, 3.9, 0.2, 0.8]) && [[0.2, 0.26], [0.38, 0.44], [0.56, 0.62], [0.74, 0.8]].every(([a, b], k) => near(p.parts[k].y0, a, 1e-9) && near(p.parts[k].y1, b, 1e-9) && p.parts[k].x0 === 0.5 && p.parts[k].x1 === 0.62); });
  ok('a block and a grille together', [BL(), GR()], null, (r) => r.props.length === 2);
  for (const [side, c, want] of [['W', [7.0, 3.5], [6.88, 7.0, 3.1, 3.9]], ['S', [3.5, 0.5], [3.1, 3.9, 0.5, 0.62]], ['N', [3.5, 7.0], [3.1, 3.9, 6.88, 7.0]]]) ok(`a grille on the ${side} side (wall plane ${side === 'W' ? 'x 7.0' : side === 'S' ? 'z 0.5' : 'z 7.0'})`, [GR({ center: c, side })], null, (r) => same(Bn(B(r)).slice(0, 4), want));
  ok('a grille of two slats (gap 0.48) and one with lift 0 (starts on the floor)', [GR({ slats: 2 }), GR({ center: [0.5, 5.5], lift: 0 })], null, (r) => near(r.props[0].parts[1].y0 - r.props[0].parts[0].y1, 0.48, 1e-9) && r.props[1].parts[0].y0 === 0);
  ok('a block on a platform (top 0.9)', [BL(), { type: 'platform', x: [5, 8], z: [5, 8], top: 0.9 }], null, (r) => near(B(r).y0, 0.9, 1e-6) && near(B(r).y1, 1.4, 1e-6));
  ok('a block on raised floor (digit 6 = 0.9) across a cell boundary', [BL()], null, (r) => near(B(r).y0, 0.9, 1e-6), '6');
  ok('a block with 0.001 m clearance to a wall (x 0.501 to 0.9)', [BL({ center: [0.7005, 3.5], width: 0.399 })], null, (r) => r.props.length === 1);
  ok('a block 0.001 m under the ceiling and a grille whose top is 0.001 m under it', [BL({ height: 4.499 })], null, (r) => near(B(r).y1, 4.499, 1e-9));
  // parser: rejections (each names the room, the file index of the object, its type and the field)
  bad('a block with a grille field (side)', [BL({ side: 'E' })], 0, null, '@', '"side"');
  for (const f of ['side', 'lift', 'slats', 'thickness']) bad(`a grille without ${f}`, [(() => { const o = GR(); delete o[f]; return o; })()], 0, null, '@', `"${f}" is necessary`);
  bad('a kind that is not block or grille', [BL({ kind: 'vent' })], 0, null, '@', '"kind"');
  for (const f of ['width', 'depth', 'height']) bad(`${f} 0.0005`, [BL({ [f]: 0.0005 })], 0, null, '@', `"${f}"`);
  bad('thickness 0.0005', [GR({ thickness: 0.0005 })], 0, null, '@', '"thickness"');
  for (const [n, v] of [['1', 1], ['65', 65], ['2.5', 2.5], ['1e20', 1e20]]) bad(`slats ${n}`, [GR({ slats: v })], 0, null, '@', '"slats"');
  bad('slats too close (four 0.2 thick slats in 0.6 m)', [GR({ thickness: 0.2 })], 0, null, '@', 'gaps between slats');
  bad('a negative lift', [GR({ lift: -0.1 })], 0, null, '@', '"lift"');
  bad('a grille whose wall plane is not on a cell boundary (x 0.55)', [GR({ center: [0.55, 3.5] })], 0, null, '@', 'cell boundary');
  bad('a grille on the outer edge of the plan (x 0)', [GR({ center: [0.0, 3.5] })], 0, null, '@', 'cell boundary');
  bad('a grille facing the wrong way (W side at the west wall: it would stand in the wall)', [GR({ side: 'W' })], 0, null, '@', 'not floor');
  bad('a grille on open floor (plane x 2.0, no wall behind it)', [GR({ center: [2.0, 3.5] })], 0, null, '@', 'not on a solid wall');
  bad('a grille over a window opening in the wall', [GR({ center: [0.5, 5.25], width: 0.4 }), ], 0, (j) => { j.objects.splice(2, 0, { type: 'windowRow', cell: [0, 10], side: 'E', mode: 'niche', count: 1, width: 0.5, gap: 0, sill: 0.45, head: 2.55, depth: 0.1 }); j.objects[3] = GR({ center: [0.5, 5.25], width: 0.4 }); }, 'object 3 (prop)', 'window opening');
  bad('a block outside the plan', [BL({ center: [0.1, 3.5] })], 0, null, '@', 'outside the plan');
  bad('a block that touches a wall (clearance under 0.001 m)', [BL({ center: [0.7, 3.5], width: 0.4 })], 0, null, '@', 'not floor');
  bad('a block on a doorway cell (a doorway through an inner wall at z 5.0-5.5)', [BL()], 0, (j) => { for (let x = 1; x <= 13; x++) setCell(j.grids.plan, x, 10, '#'); j.objects.splice(2, 0, { type: 'doorway', cell: [3, 10], side: 'N', width: 0.5, height: 2.0 }); j.objects[3] = BL({ center: [1.75, 5.25], width: 0.2, depth: 0.2 }); }, 'object 3 (prop)', 'doorway or arch');
  bad('a block on a ramp', [BL(), { type: 'ramp', x: [5, 8], z: [5, 8], dir: 'S', from: 0, to: 0.3 }], 0, null, '@', 'ramp cell');
  bad('a block over a floor opening', [BL(), { type: 'surfaceOpening', surface: 'floor', x: [6, 9], z: [6, 9] }], 0, null, '@', 'floor opening');
  bad('a block on floor of two heights', [BL()], 0, (j) => { setCell(j.grids.floor, 6, 6, '1'); }, '@', 'floor of two heights');
  bad('a block whose top reaches the ceiling (4.4995)', [BL({ height: 4.4995 })], 0, null, '@', 'ceiling');
  bad('a block that overlaps a column', [BL(), { type: 'column', center: [3.5, 3.5], shape: 'round', baseSize: 0.6, topSize: 0.6, height: 2 }], 0, null, '@', 'column object 3');
  bad('a block that overlaps a railing', [BL(), { type: 'railing', from: [3.0, 3.5], to: [4.0, 3.5], height: 1.0, thickness: 0.08, postSpacing: 0.65 }], 0, null, '@', 'railing object 3');
  bad('a block that overlaps a spiral stair', [BL(), { type: 'spiralStair', center: [3.5, 3.5], radius: 0.75, coreRadius: 0.15, stepsPerTurn: 8, steps: 12, rise: 0.2, thickness: 0.08 }], 0, null, '@', 'spiralStair object 3');
  bad('a block that overlaps the block before it', [BL(), BL({ center: [3.6, 3.6] })], 1, null, '@', 'prop object 2');
  bad('a block under a camera', [BL()], 0, (j) => { j.objects.push({ type: 'camera', name: 'inside', pos: [3.5, 1.6, 3.5], look: [3.5, 1.6, 0] }); }, '@', 'camera "inside"');
  bad('a block of 160000 quads (200 m by 200 m at unit 100)', [BL({ center: [750, 750], width: 200, depth: 200 })], 0, (j) => { j.unit = 100; }, '@', 'quads');
  bad('a block whose real height rounds up and the generated work passes the limit (unit 100, 110 m square, height 1.1 on a 1e16 floor: 99440 quads as typed, 100320 as built)', [BL({ center: [750, 750], width: 110, depth: 110, height: 1.1 })], 0, (j) => { j.unit = 100; j.floorStep = 1e16; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); }, '@', 'generated prop would need');
  bad('a block whose x edges round together (unit 1e14, centre 7.5e14, width 0.01)', [BL({ center: [7.5e14, 7.5e14], width: 0.01 })], 0, (j) => { j.unit = 1e14; }, '@', 'under 0.001 m');
  bad('a block whose top is lost in rounding (floor step 1e17 on a 1e17 floor, height 0.5)', [BL()], 0, (j) => { j.floorStep = 1e17; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); }, '@', 'under 0.001 m high');
  { const hi = (j) => { j.floorStep = 1e15; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); };
    bad('two slats that touch after rounding (floor 1e15 m, doubles 0.125 m apart; height 1.0, four slats 0.249 thick: the real gap 0.00133 m is lost, every slat is still thick enough)', [GR({ height: 1.0, thickness: 0.249 })], 0, hi, '@', 'less than 0.001 m between them');
    bad('a lift of 0.01 m that rounds away (floor 1e15 m: the bottom falls back to the floor; two slats 0.2 thick, gap 0.6 m, nothing else is lost)', [GR({ height: 1.0, thickness: 0.2, slats: 2, lift: 0.01 })], 0, hi, '@', 'is lost against the floor height'); }
  { const { msg } = load(mk([GR()], (j) => { j.floorStep = 1e15; j.ceiling = 1e18; j.grids.floor = j.grids.floor.map((r) => '1'.repeat(r.length)); }));
    report('prop', 'a grille whose slats are lost in rounding (floor step 1e15, floor 1e15 m: doubles 0.125 m apart) is rejected, naming the room, object 2 (prop) and a size or gap guard', !!msg && msg.includes('room "prop-test"') && msg.includes('object 2 (prop)') && /thinner than 0.001 m|less than 0.001 m between them|lost against|under 0.001 m high/.test(msg), msg || 'LOADED'); }

  { const plat = { type: 'platform', x: [5, 8], z: [4, 5], top: 0.9 }, lad = { type: 'ladder', edge: [3.5, 3.0], side: 'S', width: 0.8, thickness: 0.08, standOff: 0.2, handHeight: 0.5, rungs: 3 }, blk = BL({ center: [3.5, 3.25], width: 0.2, depth: 0.2 });
    ok('a platform with a ladder, and the platform with a block on it (each alone)', [plat, lad], null);
    ok('a block of 0.2 m on the same platform without the ladder', [plat, blk], null);
    bad('a block that overlaps a ladder (platform, ladder, block on the low side)', [plat, lad, blk], 2, null, '@', 'ladder object 3');
    ok('two blocks 0.002 m apart (the new one keeps 0.001 m clear of the old one)', [BL({ center: [3.0, 3.5], width: 0.4 }), BL({ center: [3.402, 3.5], width: 0.4 })], null);
    bad('two blocks 0.0005 m apart (under the 0.001 m a block keeps from its neighbour)', [BL({ center: [3.0, 3.5], width: 0.4 }), BL({ center: [3.4005, 3.5], width: 0.4 })], 1, null, '@', 'prop object 2');
    bad('the same two blocks in the other order', [BL({ center: [3.4005, 3.5], width: 0.4 }), BL({ center: [3.0, 3.5], width: 0.4 })], 1, null, '@', 'prop object 2'); }

  // solid occupancy: probes worked out from the numbers above
  { const r = rm([BL(), GR()]), sd = makeSolid(r), yes = (x, y, z) => sd(x, y, z);
    report('prop', 'solid: the block is solid inside (3.5, 0.25, 3.5), at its edges 0.001 m inside and across the cell boundary at x 3.5, and free 0.001 m outside, above (0.51) and 0.01 m outside it', yes(3.5, 0.25, 3.5) && yes(3.101, 0.25, 3.5) && yes(3.899, 0.25, 3.5) && yes(3.5, 0.25, 3.201) && yes(3.5, 0.25, 3.799) && yes(3.499, 0.25, 3.5) && yes(3.501, 0.25, 3.5) && !yes(3.5, 0.51, 3.5) && !yes(3.09, 0.25, 3.5) && !yes(3.91, 0.25, 3.5) && !yes(3.5, 0.25, 3.19) && !yes(3.5, 0.25, 3.81), 'probes');
    const ys = [[0.2, 0.26], [0.38, 0.44], [0.56, 0.62], [0.74, 0.8]];
    report('prop', 'solid: all four slats are solid at their middle (x 0.56), all three gaps are free, and so are the places under, over and in front of the grille', ys.every(([a, b]) => yes(0.56, (a + b) / 2, 3.5)) && [0.32, 0.5, 0.68].every((y) => !yes(0.56, y, 3.5)) && !yes(0.56, 0.1, 3.5) && !yes(0.56, 0.81, 3.5) && !yes(0.63, 0.23, 3.5) && !yes(0.56, 0.23, 3.09) && !yes(0.56, 0.23, 3.91), 'probes');
    report('prop', 'solid: the wall behind the grille is still solid at x 0.49, in a gap and at a slat', yes(0.49, 0.32, 3.5) && yes(0.49, 0.23, 3.5) && yes(0.51, 0.32, 3.5) === false, 'probes'); }

  // mesh: rays, an area worked out by hand, attributes, the old part of the arrays untouched
  { const r1 = rm([BL(), GR()]), r0 = rm([]), m1 = buildSurfaces(r1, mat), m0 = buildSurfaces(r0, mat), mb = buildSurfaces(rm([BL()]), mat), mg = buildSurfaces(rm([GR()]), mat), ml = buildSurfaces(rm([GR({ lift: 0 })]), mat);
    const hit = (m, o, d, t = 9) => rayHit(m, o, d, t), eq = (a, b) => a !== null && near(a, b, 1e-9);
    report('prop', 'mesh: rays hit the block top (1.0 down), its four sides (1.1, 1.1, 1.2, 1.2)', eq(hit(mb, [3.5, 1.5, 3.5], [0, -1, 0]), 1.0) && eq(hit(mb, [2, 0.25, 3.5], [1, 0, 0]), 1.1) && eq(hit(mb, [5, 0.25, 3.5], [-1, 0, 0]), 1.1) && eq(hit(mb, [3.5, 0.25, 2], [0, 0, 1]), 1.2) && eq(hit(mb, [3.5, 0.25, 5], [0, 0, -1]), 1.2), 'rays');
    report('prop', 'mesh: a ray from x 1.0 toward -x hits a slat at x 0.62 (0.38), through a gap hits the wall at x 0.5 (0.5), and does not reach it within 0.45; from under a slat a ray going up hits its underside (0.15)', eq(hit(mg, [1, 0.23, 3.5], [-1, 0, 0]), 0.38) && eq(hit(mg, [1, 0.32, 3.5], [-1, 0, 0]), 0.5) && hit(mg, [1, 0.32, 3.5], [-1, 0, 0], 0.45) === null && eq(hit(mg, [0.56, 0.05, 3.5], [0, 1, 0]), 0.15), 'rays');
    // the new area: block 0.8 x 0.6 (top) + 2 x 0.5 x (0.8 + 0.6) (sides) = 1.88; a slat 0.8 x 0.06 (front) + 2 x 0.8 x 0.12 (top, underside) + 2 x 0.06 x 0.12 (ends) = 0.2544, four of them 1.0176
    const a0 = area(m0), db = area(mb) - a0, dg = area(mg) - a0, dl = area(ml) - a0, dBoth = area(m1) - a0;
    report('prop', 'mesh area: the block adds 1.88 m2, the grille 1.0176 m2 (no face on the wall), both 2.8976 m2, a grille on the floor (lift 0) 0.096 m2 less (its lowest underside)', near(db, 1.88, 1e-6) && near(dg, 1.0176, 1e-6) && near(dBoth, 2.8976, 1e-6) && near(dg - dl, 0.096, 1e-6), `${db} ${dg} ${dBoth} ${dg - dl}`);
    const n0 = m0.pos.length, pre = (k) => m1[k].slice(0, m0[k].length).every((v, i) => v === m0[k][i]);
    report('prop', 'mesh: the arrays of the room without props are an exact prefix of those with props (pos, nor, uv, col, idx)', ['pos', 'nor', 'uv', 'col', 'idx'].every(pre) && m1.pos.length > n0, `${n0} -> ${m1.pos.length}`);
    { let finite = m1.pos.length === m1.nor.length && m1.pos.length === m1.col.length && m1.uv.length / 2 === m1.pos.length / 3 && [m1.pos, m1.nor, m1.uv, m1.col].every((a) => a.every(Number.isFinite)) && m1.idx.every((k) => Number.isInteger(k) && k >= 0 && k < m1.pos.length / 3), flat = 0, inward = 0, badN = 0;
      for (let t = 3 * (m0.idx.length / 3); t < m1.idx.length; t += 3) {
        const P = (k) => m1.pos.slice(3 * m1.idx[t + k], 3 * m1.idx[t + k] + 3), p = P(0), q = P(1), s = P(2), e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [s[0] - p[0], s[1] - p[1], s[2] - p[2]], cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]], l = Math.hypot(...cr), nn = m1.nor.slice(3 * m1.idx[t], 3 * m1.idx[t] + 3);
        if (l < 1e-9) { flat++; continue; }
        if (cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2] <= 0 || (cr[0] * nn[0] + cr[1] * nn[1] + cr[2] * nn[2]) / l < 0.999) inward++;
        if (Math.abs(Math.hypot(...nn) - 1) > 1e-6) badN++;
      }
      report('prop', 'mesh: lengths agree, every number is finite, indices valid; no prop triangle is flat, wound against its normal or off the normal; every normal is a unit vector', finite && flat === 0 && inward === 0 && badN === 0, `finite ${finite} flat ${flat} inward ${inward} bad normals ${badN}`); } }

  // walking: a block stops a body 0.25 m from each face; the grille is shown to block by itself (without it the wall stops the body 0.12 m further back)
  const walk = (rr, x, z0, yaw, secs, rect, intent = FWD) => { const ww = createWorld(rr), floorY = ww.groundHeight(x, z0); let s = initialState(ww, x, z0, floorY + BODY, yaw, 0), overlap = 0, indep = 0, finite = true, feetOff = 0, touch = null, maxAlong = 0; const dist = (t) => rect ? Math.hypot(t.x - Math.max(rect[0], Math.min(rect[1], t.x)), t.z - Math.max(rect[2], Math.min(rect[3], t.z))) : Infinity; for (let i = 0; i < Math.round(secs / FIXED_DT); i++) { s = step(s, intent, mid, ww, FIXED_DT); if (!Object.values(s).every((v) => typeof v !== 'number' || Number.isFinite(v))) { finite = false; break; } if (ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY)) overlap++; if (dist(s) < R - 1e-3) indep++; if (Math.abs(s.y - floorY) > 1e-6) feetOff++; if (!touch && dist(s) <= R + 0.005) touch = { x: s.x, z: s.z }; if (touch) maxAlong = Math.max(maxAlong, Math.hypot(s.x - touch.x, s.z - touch.z)); } return { s, overlap, indep, finite, ww, feetOff, touch, maxAlong }; };
  const RB = [3.1, 3.9, 3.2, 3.8];
  for (const [level, label] of [[0, 'dry'], [0.6, 'wet']]) for (const [name, x, z, yaw, axis, want] of [['-z', 3.5, 1.5, SOUTH, 'z', 2.95], ['+z', 3.5, 5.5, 0, 'z', 4.05], ['-x', 1.5, 3.5, EAST, 'x', 2.85], ['+x', 5.5, 3.5, WEST, 'x', 4.15]]) {
    const a = walk(rm([BL()], (j) => { j.waterLevel = level; }), x, z, yaw, 6, RB);
    report('prop', `walking at the block from ${name} (${label}): stops 0.25 m from its face (${axis} ${want}), the feet stay on the floor at every step, every state number finite, never inside it, water depth ${level}`, a.finite && a.overlap === 0 && a.indep === 0 && a.feetOff === 0 && near(a.s[axis], want, 0.02) && near(a.s.waterDepth, level, 1e-6), `${axis} ${a.s[axis].toFixed(3)} want ${want}, overlap ${a.overlap}, indep ${a.indep}, y ${a.s.y}`);
  }
  { const a = walk(rm([BL()]), 1.0, 3.0, EAST, 6, RB);
    report('prop', 'walking at a slant (z 3.0, 0.2 m from the block face, heading +x): first reaches it, then moves more than 0.2 m along it, passes it, never inside', a.finite && a.touch !== null && a.maxAlong > 0.2 && a.overlap === 0 && a.indep === 0 && a.feetOff === 0 && a.s.x > 4.0, `x ${a.s.x.toFixed(3)} overlap ${a.overlap} indep ${a.indep}`); }
  { const a = walk(rm([BL()]), 3.5, 1.5, SOUTH, 4, RB), ww = a.ww; let s = a.s; const z1 = s.z;
    let badStep = 0;
    for (let i = 0; i < 120; i++) { s = step(s, { moveX: 0, moveZ: -1, lookDX: 0, lookDY: 0 }, mid, ww, FIXED_DT); if (!Object.values(s).every((v) => typeof v !== 'number' || Number.isFinite(v)) || ww.blocked(s.x, s.z, s.y, R - 1e-4, CLIMB, BODY) || Math.hypot(s.x - Math.max(RB[0], Math.min(RB[1], s.x)), s.z - Math.max(RB[2], Math.min(RB[3], s.z))) < R - 1e-3) badStep++; }
    report('prop', 'walking back from the block: first stops at z 2.95, then leaves it without sticking, every step finite, never inside', near(z1, 2.95, 0.02) && s.z < z1 - 0.3 && badStep === 0, `${z1.toFixed(3)} -> ${s.z.toFixed(3)}, bad steps ${badStep}`); }
  { const a = walk(rm([BL({ height: 0.15 })]), 1.5, 3.5, EAST, 6, RB);
    report('prop', 'a block 0.15 m high is not stepped on: the body stops at x 2.85 with its feet on the floor (it is not a platform)', a.finite && near(a.s.x, 2.85, 0.02) && near(a.s.y, 0, 1e-6) && a.indep === 0, `x ${a.s.x.toFixed(3)} y ${a.s.y}`); }
  { const RG = [0.5, 0.62, 3.1, 3.9], g = walk(rm([GR()]), 3.0, 3.5, WEST, 6, RG), gd = walk(rm([GR()], (j) => { j.waterLevel = 0; }), 3.0, 3.5, WEST, 6, RG), nog = walk(rm([]), 3.0, 3.5, WEST, 6, null);
    report('prop', 'walking at the wall from +x at z 3.5: with the grille the body stops at x 0.87 (0.25 m from its front), without it at x 0.75 (the wall alone, 0.12 m further); wet and dry; never inside the grille', g.finite && near(g.s.x, 0.87, 0.02) && near(nog.s.x, 0.75, 0.02) && g.overlap === 0 && g.indep === 0 && g.feetOff === 0 && near(g.s.waterDepth, 0.6, 1e-6) && gd.finite && near(gd.s.x, 0.87, 0.02) && gd.overlap === 0 && gd.indep === 0 && near(gd.s.waterDepth, 0, 1e-6), `${g.s.x.toFixed(3)} vs ${nog.s.x.toFixed(3)}, overlap ${g.overlap} indep ${g.indep}`);
    const hi = walk(rm([GR({ lift: 1.8 })]), 3.0, 3.5, WEST, 6, null);
    report('prop', 'a grille 1.8 m up (above the head of a 1.6 m body) does not stop the body: it walks under it to the wall at x 0.75', hi.finite && near(hi.s.x, 0.75, 0.02) && hi.overlap === 0 && hi.feetOff === 0, `${hi.s.x.toFixed(3)}`);
    const w = createWorld(rm([GR()])), w0 = createWorld(rm([])), bq = (ww, x, y, bh = BODY) => ww.blocked(x, 3.5, y, R, CLIMB, bh), wh = createWorld(rm([GR({ lift: 1.2 })]));
    report('prop', 'blocked at x 0.8 (the wall alone is 0.3 m away): by the grille for a body of 1.6 m, for a plan query (body 0), not for feet at its top (0.81), not without the grille; a grille at 1.2 m up blocks a 1.6 m body (the head is inside its range)', bq(w, 0.8, 0) && bq(w, 0.8, 0, 0) && !bq(w, 0.8, 0.81) && !bq(w0, 0.8, 0) && bq(wh, 0.8, 0), 'probes'); }

  // ground and water: a prop is not a floor and does not touch the water
  { const without = rm([]), wi = rm([BL(), GR(), BL({ center: [5.5, 5.5], height: 0.15 })]), wo = createWorld(without), wv = createWorld(wi);
    let same2 = true;
    for (let x = 0.1; x < 7.5; x += 0.25) for (let z = 0.1; z < 7.5; z += 0.25) if (wo.groundHeight(x, z) !== wv.groundHeight(x, z) || wo.waterDepth(x, z) !== wv.waterDepth(x, z) || wo.cellHeight(Math.floor(x / 0.5), Math.floor(z / 0.5), x, z) !== wv.cellHeight(Math.floor(x / 0.5), Math.floor(z / 0.5), x, z)) same2 = false;
    report('prop', 'ground, cell heights and water depth are the same with and without props (a prop is not a floor)', same2 && wi.platformHeights.size === 0, 'samples');
    report('prop', 'the water plan is the same with and without props', JSON.stringify(buildWaterPlan(without)) === JSON.stringify(buildWaterPlan(wi))); }

  // the gallery's own props
  { const gp = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gs = makeSolid(gp), gw = createWorld(gp), L = gp.props;
    report('prop', 'gallery: 4 props (two blocks of one part, two grilles of four slats), dry block 0.9-1.55 and grille 1.1-1.7 on floor 0.9, wet block 0.3-0.95 and grille 0.5-1.1 on floor 0.3; cameras props-dry/wet',
      L.length === 4 && L.filter((p) => p.kind === 'block').length === 2 && L.filter((p) => p.kind === 'grille').length === 2 && L.every((p) => p.parts.length === (p.kind === 'block' ? 1 : 4)) && same(Bn(L[0].bounds).slice(4), [0.9, 1.55], 1e-5) && same(Bn(L[1].bounds).slice(4), [1.1, 1.7], 1e-5) && same(Bn(L[2].bounds).slice(4), [0.3, 0.95], 1e-5) && same(Bn(L[3].bounds).slice(4), [0.5, 1.1], 1e-5) && !!gp.cameras['props-dry'] && !!gp.cameras['props-wet'], `${L.length} props`);
    report('prop', 'gallery: the wet block stands partly under the water (0.3 to 0.95, water 0.6) and the first slat of the wet grille is wholly under it (top 0.56)', L.length === 4 && L[2].bounds.y0 < gp.waterLevel && L[2].bounds.y1 > gp.waterLevel && L[3].parts[0].y1 < gp.waterLevel, 'levels');
    report('prop', 'gallery: on each grille the slats are solid, the gaps free and the wall behind it solid', L.length === 4 && [L[1], L[3]].every((p) => { const x = p.bounds.x0 + 0.06, z = (p.bounds.z0 + p.bounds.z1) / 2; return p.parts.every((b) => gs(x, (b.y0 + b.y1) / 2, z)) && p.parts.slice(1).every((b, k) => !gs(x, (p.parts[k].y1 + b.y0) / 2, z)) && gs(p.bounds.x0 - 0.01, (p.parts[0].y1 + p.parts[1].y0) / 2, z); }), 'probes');
    report('prop', 'gallery: each block blocks a body 0.01 m inside the 0.25 m circle and not 0.01 m outside it', L.length === 4 && [L[0], L[2]].every((p) => { const y = gw.groundHeight(p.bounds.x1 + 0.3, 11.75), x = p.bounds.x1 + R; return gw.blocked(x - 0.01, 11.75, y, R, CLIMB, BODY) && !gw.blocked(x + 0.01, 11.75, y, R, CLIMB, BODY); }), 'probes'); }
}
// ---- 27: room fog (item 26) ----
{
  const FOG = { color: [0.2, 0.4, 0.6], near: 2, far: 10, strength: 0.8, mode: 'radial' };
  const base = () => JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'feel-test.room.json'), 'utf8'));
  const withFog = (f) => { const j = base(); j.id = 'fog-test'; if (f !== undefined) j.fog = f; return JSON.stringify(j); };
  const okRoom = (name, f, check = () => true) => { let r, msg; try { r = parseRoom(withFog(f)); } catch (e) { msg = e.message; } report('fog', `${name} loads`, !!r && check(r), msg || 'loads'); };
  const badRoom = (name, raw, ...needles) => { let msg = null; try { parseRoom(raw); } catch (e) { msg = e.message; } report('fog', `${name} is rejected, naming the room and "${needles.join('", "')}"`, msg !== null && msg.startsWith('room "fog-test"') && needles.every((n) => msg.includes(n)), msg || 'LOADED'); };
  const F = (patch) => ({ ...FOG, ...patch }), without = (k) => { const f = { ...FOG }; delete f[k]; return f; };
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

  // runtime and shader wiring (a mock stands in for the shader the renderer hands over)
  const mock = () => ({ vertexShader: '\nvoid main() {\n  #include <project_vertex>\n}\n', fragmentShader: '\nvoid main() {\n  #include <tonemapping_fragment>\n  #include <colorspace_fragment>\n}\n', uniforms: { existing: { value: 123 } } });
  const rad = createRoomFog(FOG), dep = createRoomFog(F({ mode: 'depth' }));
  report('fog', 'the runtime is null without fog or with strength 0, and a real object otherwise', createRoomFog(null) === null && createRoomFog(F({ strength: 0 })) === null && rad !== null && rad.mode === 'radial' && dep.mode === 'depth');
  { const m = mock(), before = JSON.stringify(m); applyRoomFog(m, null, '#include <project_vertex>', 'mvPosition.xyz');
    report('fog', 'without fog the shader strings and uniforms are untouched', JSON.stringify(m) === before); }
  { const m = mock(); applyRoomFog(m, rad, '#include <project_vertex>', 'mvPosition.xyz');
    const fi = m.fragmentShader.indexOf('roomFogAmount'), ci = m.fragmentShader.indexOf('#include <colorspace_fragment>');
    report('fog', 'radial fog uses the length of a view vector, the mix comes after the colour space chunk, every old chunk and uniform stays', m.fragmentShader.includes('length(vRoomFogView)') && !m.vertexShader.includes('vRoomFogDepth') && ci >= 0 && fi > ci && m.fragmentShader.includes('#include <tonemapping_fragment>') && m.vertexShader.includes('#include <project_vertex>') && m.uniforms.existing.value === 123 && m.uniforms.uRoomFogStrength === rad.uniforms.uRoomFogStrength);
    report('fog', 'the fog mix is premultiplied: the colour is scaled by the fragment alpha', m.fragmentShader.includes('uRoomFogColor * gl_FragColor.a')); }
  { const m = mock(); applyRoomFog(m, dep, '#include <project_vertex>', 'mvPosition.xyz');
    report('fog', 'depth fog uses a scalar varying interpolated signed (no max in the vertex shader), clamps it per fragment and has no length()', m.fragmentShader.includes('max(vRoomFogDepth, 0.0)') && !m.fragmentShader.includes('length(') && !m.vertexShader.includes('vRoomFogView') && m.vertexShader.includes('vRoomFogDepth = -(mvPosition.xyz).z;') && !m.vertexShader.includes('max(')); }
  { const a = mock(), b = mock(); applyRoomFog(a, rad, '#include <project_vertex>', 'mvPosition.xyz'); applyRoomFog(b, rad, '#include <project_vertex>', 'x');
    report('fog', 'two materials share one strength uniform object', a.uniforms.uRoomFogStrength === b.uniforms.uRoomFogStrength); }
  for (const [name, mut] of [['a missing vertex anchor', (m) => { m.vertexShader = 'void main() {}'; }], ['a duplicated vertex anchor', (m) => { m.vertexShader += '\n#include <project_vertex>'; }], ['a missing fragment anchor', (m) => { m.fragmentShader = 'void main() {}'; }], ['a duplicated fragment anchor', (m) => { m.fragmentShader += '\n#include <colorspace_fragment>'; }]]) {
    const m = mock(); mut(m); const before = JSON.stringify(m); let msg = null; try { applyRoomFog(m, createRoomFog(FOG), '#include <project_vertex>', 'mvPosition.xyz'); } catch (e) { msg = e.message; }
    report('fog', `${name} stops with a clear error and leaves the shader untouched`, msg !== null && msg.includes('expected exactly one shader anchor') && JSON.stringify(m) === before, msg || 'no error'); }
  { const f = createRoomFog(FOG); let seen = -1; const r = withoutRoomFog(f, () => { seen = f.uniforms.uRoomFogStrength.value; return 'x'; });
    report('fog', 'withoutRoomFog runs the callback with strength 0, returns its result and restores the strength', seen === 0 && r === 'x' && f.uniforms.uRoomFogStrength.value === 0.8); }
  { const f = createRoomFog(FOG); let err = null; try { withoutRoomFog(f, () => { throw new Error('boom'); }); } catch (e) { err = e; }
    report('fog', 'a failing reflection render still restores the strength and the error propagates', err && err.message === 'boom' && f.uniforms.uRoomFogStrength.value === 0.8); }
  report('fog', 'withoutRoomFog with no fog just calls the callback', withoutRoomFog(null, () => 7) === 7);

  // geometry, water, ground and light do not change with fog
  { const j = base(); j.id = 'fog-test'; const plain = parseRoom(JSON.stringify(j)); const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
    const sig = (r) => { const m = buildSurfaces(r, mat), wp = buildWaterPlan(r), sd = makeSolid(r), w = createWorld(r); const probes = []; for (let x = 0.5; x < 12; x += 1.5) for (let z = 0.5; z < 12; z += 1.5) probes.push([sd(x, 1.0, z) ? 1 : 0, w.groundHeight(x, z), w.waterDepth(x, z), w.blocked(x, z, 0, 0.25, 0.3, 1.6) ? 1 : 0, w.resolve(x + 0.1, z + 0.1, 0, 0.25, 0.3, 1.6)]); const li = { sunColor: [1, 0.9, 0.8], sunStrength: 2, skyTop: [0.5, 0.7, 1], skyHorizon: [0.8, 0.9, 1], skyStrength: 1, ambientFloor: 0.05, bounceGain: 1 }, ind = Array.from(computeIndirect(r, sd, { pos: [3.5, 0.5, 3.5, 6.5, 1.2, 4.5], nor: [0, 1, 0, 0, 0, 1] }, li, mat)); return crypto.createHash('sha256').update(JSON.stringify([m.pos, m.nor, m.uv, m.col, m.idx, wp, probes, ind])).digest('hex'); };
    const h0 = sig(plain);
    for (const [name, f] of [['radial fog', FOG], ['depth fog', F({ mode: 'depth' })], ['a fog block with strength 0', F({ strength: 0 })]]) { j.fog = f; report('fog', `${name}: surfaces, water plan, solid, ground, water depth, collision, resolve and indirect light are the same as without fog`, sig(parseRoom(JSON.stringify(j))) === h0); } }

  // the gallery
  { const fg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'fog-gallery.room.json'), 'utf8')), cg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), gw = createWorld(fg);
    const d = fg.cameras['fog-dry'], w = fg.cameras['fog-wet'];
    report('fog', 'the fog gallery has radial fog and the camera pair fog-dry / fog-wet, 8 m apart in x and 0.6 m apart in height, with the same view direction', fg.fog !== null && fg.fog.mode === 'radial' && fg.fog.strength > 0 && !!d && !!w && near(w.pos[0] - d.pos[0], 8, 1e-9) && near(w.pos[1] - d.pos[1], -0.6, 1e-9) && near(w.look[0] - d.look[0], 8, 1e-9) && near(w.look[1] - d.look[1], -0.6, 1e-9) && w.pos[2] === d.pos[2] && w.look[2] === d.look[2]);
    report('fog', 'both fog cameras stand on a legal floor 1.6 m up (dry floor 0.6 and no water, wet floor 0 and 0.6 m of water); the fog range spans the columns (3 to 20 m)', !!d && !!w && near(d.pos[1] - gw.groundHeight(d.pos[0], d.pos[2]), 1.6, 1e-6) && near(w.pos[1] - gw.groundHeight(w.pos[0], w.pos[2]), 1.6, 1e-6) && near(gw.groundHeight(d.pos[0], d.pos[2]), 0.6, 1e-6) && near(gw.groundHeight(w.pos[0], w.pos[2]), 0, 1e-6) && near(gw.waterDepth(d.pos[0], d.pos[2]), 0, 1e-9) && near(gw.waterDepth(w.pos[0], w.pos[2]), 0.6, 1e-9) && !gw.blocked(d.pos[0], d.pos[2], gw.groundHeight(d.pos[0], d.pos[2]), 0.25, 0.3, 1.6) && !gw.blocked(w.pos[0], w.pos[2], gw.groundHeight(w.pos[0], w.pos[2]), 0.25, 0.3, 1.6) && fg.columns.length === 6 && fg.fog !== null && fg.fog.near <= 3 && fg.fog.far >= 20);
    report('fog', 'the component gallery and the three older rooms have no fog', cg.fog === null && room.fog === null && ['pool15', 'pool15-doorways'].every((n) => parseRoom(fs.readFileSync(path.join(here, 'rooms', `${n}.room.json`), 'utf8')).fog === null) && Object.keys(cg.cameras).length === 37); }
}
// ---- 28: image finish (item 27) ----
{
  const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('./js/params.js');
  const NEUTRAL = { gradeStrength: 0, gradeContrast: 1, gradeSaturation: 1, gradeTint: [1, 1, 1], bloomStrength: 0, bloomThreshold: 0.9, bloomRadius: 0.5, shadowLift: 1, postAA: 'off' };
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
}
// ---- shadow lift (user, 2026-12-12): brighten the dark parts, black and white stay ----
{
  const { liftEnabled } = await import('./js/kit/finish.js');
  report('lift', 'off at 1 (the framebuffer stays as drawn), on above it', typeof liftEnabled === 'function' && !liftEnabled({ shadowLift: 1 }) && liftEnabled({ shadowLift: 1.8 }), '');
  const src = fs.readFileSync(path.join(here, 'js', 'kit', 'finish.js'), 'utf8');
  report('lift', 'the preset value reaches the shader', /u\.uLift\.value = lift \? p\.shadowLift : 1;/.test(src), '');
  report('lift', 'the finish shader raises the picture to 1 / shadowLift as its last step', /c = pow\(c, vec3\(1\.0 \/ uLift\)\);\s*gl_FragColor/.test(src), '');
}
// ---- item 41: bloom ----
{
  const { bloomEnabled, bloomSize } = await import('./js/kit/finish.js');
  const p = { bloomStrength: 0.6, bloomThreshold: 0.85 };
  report('bloom', 'off at strength 0 and at threshold 1, on otherwise', bloomEnabled(p) && !bloomEnabled({ ...p, bloomStrength: 0 }) && !bloomEnabled({ ...p, bloomThreshold: 1 }), '');
  report('bloom', 'level sizes are floor(size / 2^k) and never below 1', JSON.stringify([bloomSize(887, 901, 1), bloomSize(887, 901, 3), bloomSize(3, 1, 3)]) === '[[443,450],[110,112],[1,1]]', '');
}
{
  // the bloom passes leave another texture unit active, and three does not switch back for an unchanged binding
  const src = fs.readFileSync(path.join(here, 'js', 'kit', 'finish.js'), 'utf8');
  report('bloom', 'the frame copy selects texture unit 0 first', /state\.activeTexture\(renderer\.getContext\(\)\.TEXTURE0\);\s*renderer\.copyFramebufferToTexture/.test(src), '');
}
// ---- light method switch (user, 2026-12-10) ----
{
  const src = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
  const build = src.slice(src.indexOf('function build(kinds, pre = null)'), src.indexOf("build(new Set(['light', 'water', 'material']))"));
  report('method', 'the live lamps of method 1 are added and removed inside build, so a switch cannot light them twice', build.includes('mesh.lamps = liveLamps(') && build.includes('scene.remove(mesh.lamps)') && src.split('liveLamps(lampSamples').length === 2, '');
  report('method', 'method 1 keeps its lamps in the low form (one sample per rect lamp)', build.includes('liveLamps(lampSamples(split.shadowed, quality), { size: light.lampShadowSize })') && build.includes('lampSamples(split.perVertex, quality)'), '');
  report('method', 'wb.method, wb.view and wb.vertices are read at the time of asking', /Object\.defineProperties\(wb, \{ vertices:.*view:.*method:/.test(src), '');
}
// ---- 29: deep water tint (item 22) ----
{
  const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('./js/params.js');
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
  { const demo = readJson('looks/water/deep-demo.json'), eh = readJson('looks/water/env-haze.json'), rest = { ...demo }; delete rest.deepTint; delete rest.deepStrength; delete rest.deepDepth;
    report('deep', 'deep-demo is valid and is env-haze plus deepTint, deepStrength 0.8, deepDepth 2', chk('water', demo).length === 0 && JSON.stringify(rest) === JSON.stringify(eh) && demo.deepStrength === 0.8 && demo.deepDepth === 2 && JSON.stringify(demo.deepTint) === '[0.1,0.24,0.6]'); }
  for (const [key, lo, hi] of [['deepStrength', 0, 1], ['deepDepth', 0.1, 10]]) {
    const named = (v) => chk('water', { [key]: v }).some((m) => m.startsWith(key));
    report('deep', `${key}: ${lo} and ${hi} are valid; below, above, text, null, NaN and Infinity are rejected naming the key`, chk('water', { [key]: lo }).length === 0 && chk('water', { [key]: hi }).length === 0 && [lo - 0.01, hi + 0.01, String(hi), null, NaN, Infinity].every(named));
  }
  { const named = (v) => chk('water', { deepTint: v }).some((m) => m.startsWith('deepTint'));
    report('deep', 'deepTint: [0,1,0.5] is valid; 2 components, a text component, NaN, below 0 and above 1 are rejected naming the key', chk('water', { deepTint: [0, 1, 0.5] }).length === 0 && [[1, 1], [1, '1', 1], [NaN, 1, 1], [-0.01, 1, 1], [1, 1.01, 1], 'blue', null].every(named)); }

  // shader and wiring text: off = no define, no attribute, no uniforms; the depth is interpolated signed and clamped per fragment
  { const src = fs.readFileSync(path.join(here, 'js', 'kit', 'water.js'), 'utf8'), mainSrc = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
    const outside = src.replace(/#ifdef DEEP_TINT[\s\S]*?#endif/g, '');
    const vert = src.slice(src.indexOf('const VERT'), src.indexOf('const FRAG'));
    report('deep', 'every deep-tint line of the shaders is inside #ifdef DEEP_TINT; the vertex shader passes aDepth without max(); the fragment clamps with max(vDepth, 0.0) and multiplies by bl', !/aDepth|vDepth|deepTint|deepStrength|deepDepth/.test(outside.slice(outside.indexOf('const VERT'), outside.indexOf('export function'))) && vert.includes('vDepth = aDepth;') && !vert.includes('max(') && src.includes('smoothstep(0.0, deepDepth, max(vDepth, 0.0))') && src.includes('mix(body, bl*deepTint, deepK)'));
    report('deep', 'createWater adds the define, the attribute and the uniforms only when deepStrength > 0, converts deepTint with lin(), and rejects a plan without one finite depth per vertex; main.js asks for depth only then', src.includes('const deep = preset.deepStrength > 0;') && src.includes("...(deep ? { DEEP_TINT: 1 } : {})") && src.includes("if (deep) geo.setAttribute('aDepth'") && src.includes('deepTint: { value: lin(preset.deepTint) }') && src.includes('d.length !== plan.pos.length / 3') && src.includes('!Number.isFinite(d[i]) || !Number.isFinite(Math.fround(d[i]))') && mainSrc.includes('buildWaterPlan(room, waterP.deepStrength > 0, level)')); }

  // the evidence room
  { const dg = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'deep-gallery.room.json'), 'utf8')), gw = createWorld(dg), d = dg.cameras['deep-dry'], wt = dg.cameras['deep-wet'];
    const pl = buildWaterPlan(dg, true), mx = Math.max(...pl.depth);
    report('deep', 'deep gallery: water 2.4 m over a floor that steps from 0 to 2.7 m; the deepest water is 2.4 m and the shallowest wet row 0.3 m', dg.waterLevel === 2.4 && near(mx, 2.4, 1e-6) && near(Math.min(...pl.depth), 0.3, 1e-6));
    report('deep', 'deep gallery cameras: deep-dry stands 1.6 m above a dry 2.7 m floor, deep-wet 1.6 m above a 2.1 m floor in 0.3 m of water; neither is blocked and both heads are below the ceiling', !!d && !!wt && near(gw.groundHeight(d.pos[0], d.pos[2]), 2.7, 1e-6) && near(d.pos[1] - 2.7, 1.6, 1e-6) && near(gw.waterDepth(d.pos[0], d.pos[2]), 0, 1e-9) && near(gw.groundHeight(wt.pos[0], wt.pos[2]), 2.1, 1e-6) && near(wt.pos[1] - 2.1, 1.6, 1e-6) && near(gw.waterDepth(wt.pos[0], wt.pos[2]), 0.3, 1e-6) && !gw.blocked(d.pos[0], d.pos[2], 2.7, 0.25, 0.3, 1.6) && !gw.blocked(wt.pos[0], wt.pos[2], 2.1, 0.25, 0.3, 1.6) && d.pos[1] < dg.ceiling && wt.pos[1] < dg.ceiling);
    const a = readJson('sheets/deep-gallery.json'), b = readJson('sheets/deep-gallery-demo.json');
    report('deep', 'the two deep gallery sheets differ only by water: env-haze and deep-demo', a.water === 'env-haze' && b.water === 'deep-demo' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k === 'water' || a[k] === b[k])); }
}
// ---- 30: bounce falloff, local bounce light (item 2, method 1; user 2026-12-10) ----
{
  const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('./js/params.js');
  const { computeIndirect, buildLocalIndirect, MAX_LOCAL_LINKS, makeRoomExit, localRayCount } = await import('./js/kit/indirect.js');
  const { createSurfaceTracer } = await import('./js/kit/surface-trace.js');
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
  const MAT = { floor: [0.8, 0.8, 0.8], wall: [0.7, 0.7, 0.7], ceiling: [0.6, 0.6, 0.6], tileSize: 0.3 };
  const LIGHT = (o = {}) => fill('light', { sunColor: [1, 1, 1], sunStrength: 2, skyTop: [0.5, 0.7, 1], skyHorizon: [0.8, 0.9, 1], skyStrength: 1, bounceGain: 1.5, ambientFloor: 0, ...o });
  const local = (r, o) => buildLocalIndirect(r, makeSolid(r), buildSurfaces(r, MAT), LIGHT(o), MAT);
  { // the light is computed in a worker (user, 2026-12-12: the settings and the picture run apart): the same numbers as the page's own call, and the file needs no page
    const { bake } = await import('./js/bake-worker.js');
    const wr = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-c.room.json'), 'utf8')), lt = LIGHT({ bounceFalloff: 3 });
    const direct = buildLocalIndirect(wr, makeSolid(wr), buildSurfaces(wr, MAT), lt, MAT), got = bake(wr, { method: 'm1', indirect: true, quality: 'low', light: lt, matLin: MAT, lamps: [], baked: [], shade: false, water: false });
    report('worker', 'the bake worker gives the same local light as the page thread', got.local.indirect.length === direct.indirect.length && got.local.indirect.every((v, i) => v === direct.indirect[i]), `${got.local.indirect.findIndex((v, i) => v !== direct.indirect[i])}`);
    const none = bake(wr, { method: 'm1', indirect: false, quality: 'low', light: lt, matLin: MAT, lamps: [], baked: [], shade: false, water: false });
    report('worker', 'with no indirect light the bake worker makes nothing', none.local === undefined && none.lightmap === undefined && none.ind === undefined, '');
    const wsrc = fs.readFileSync(path.join(here, 'js', 'bake-worker.js'), 'utf8');
    report('worker', 'the bake worker imports no three and touches no page (it runs where an import map and the DOM do not exist)', !/from 'three'|document\.|window\./.test(wsrc.replace(/\/\/.*$/gm, '')) && /^import [^\n]*from '\.\/(?!kit\/(?:live|tile|water|waters|finish)|main|panel|walk|stats)/m.test(wsrc), '');
  }
  const mk = (plan, objects, extra = {}) => parseRoom(JSON.stringify({ id: 'falloff-test', unit: 1, ceiling: 3, grids: { plan }, objects: [{ type: 'camera', name: 'main', pos: [1.5, 1.6, 1.5], look: [2.5, 1.6, 2.5] }, ...objects], ...extra }));
  const sha = (a) => crypto.createHash('sha256').update(Buffer.from(a.buffer)).digest('hex');

  // parameter
  const e = P.light.find((x) => x.key === 'bounceFalloff');
  report('falloff', 'light table: bounceFalloff 0..14 m, default 0 (off)', !!e && e.min === 0 && e.max === 14 && e.default === 0);
  { const named = (v) => chk('light', { bounceFalloff: v }).some((m) => m.startsWith('bounceFalloff'));
    report('falloff', 'bounceFalloff: 0 and 14 are valid; below, above, text, NaN and Infinity are rejected naming the key', chk('light', { bounceFalloff: 0 }).length === 0 && chk('light', { bounceFalloff: 14 }).length === 0 && [-0.01, 14.01, '3', NaN, Infinity, null].every(named)); }
  { const files = fs.readdirSync(path.join(here, 'looks', 'light')).filter((n) => n.endsWith('.json')), presets = files.map((n) => readJson(`looks/light/${n}`)), omitted = presets.filter((x) => !Object.hasOwn(x, 'bounceFalloff'));
    report('falloff', `every light preset without bounceFalloff (${omitted.length}) is filled with 0; the dark-test presets are e5-aqua-glass with ambientFloor 0 and falloff 0, 1, 3, 6`, omitted.length > 0 && omitted.every((x) => fill('light', x).bounceFalloff === 0) && ['off', 'd1', 'd3', 'd6'].every((k, i) => { const a = readJson(`looks/light/dark-test-${k}.json`), b = readJson('looks/light/e5-aqua-glass.json'); return a.bounceFalloff === [0, 1, 3, 6][i] && a.ambientFloor === 0 && Object.keys(b).every((key) => key === 'ambientFloor' || JSON.stringify(a[key]) === JSON.stringify(b[key])); })); }
  { const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'pool15.room.json'), 'utf8')), surf = buildSurfaces(r, MAT), sd = makeSolid(r);
    const a = computeIndirect(r, sd, surf, { ...LIGHT(), bounceFalloff: undefined }, MAT), b = computeIndirect(r, sd, surf, LIGHT({ bounceFalloff: 0 }), MAT);
    report('falloff', 'off: bounceFalloff 0 and an absent key give the same indirect light, bit for bit (the old solver)', sha(a) === sha(b)); }

  // the tracer
  { const tri = (z) => [0, 0, z, 1, 0, z, 0, 1, z]; const pos = [...tri(1), ...tri(2)], nor = Array(6).fill([0, 0, -1]).flat();
    const tr = createSurfaceTracer({ pos, nor, idx: [0, 1, 2, 3, 4, 5] });
    const h1 = tr.trace([0.25, 0.5, 0], [0, 0, 1], 10), h2 = tr.trace([0.25, 0.5, 1.5], [0, 0, 1], 10), hb = tr.trace([0.25, 0.5, 3], [0, 0, -1], 10);
    report('falloff', 'tracer: the nearest triangle wins (t 1, triangle 0), barycentric u 0.25 / v 0.5, front face', !!h1 && h1.triangle === 0 && near(h1.t, 1, 1e-9) && near(h1.u, 0.25, 1e-9) && near(h1.v, 0.5, 1e-9) && h1.front === true);
    report('falloff', 'tracer: from between the two, the far one at t 0.5; from behind, the back face is hit (front false)', !!h2 && h2.triangle === 1 && near(h2.t, 0.5, 1e-9) && !!hb && hb.triangle === 1 && hb.front === false);
    report('falloff', 'tracer: a ray parallel to the triangles, one past their edge and one cut short by maxDistance all miss', tr.trace([0.25, 0.5, 1.5], [1, 0, 0], 10) === null && tr.trace([2, 2, 0], [0, 0, 1], 10) === null && tr.trace([0.25, 0.5, 0], [0, 0, 1], 0.9) === null); }

  const box = (w, d, row0 = null) => [row0 ?? '#'.repeat(w), ...Array(d - 2).fill('#' + '.'.repeat(w - 2) + '#'), '#'.repeat(w)];
  // tracer precision and the distance limit; a BVH with inner nodes (20 triangles)
  { const one = (z) => createSurfaceTracer({ pos: [0, 0, z, 1, 0, z, 0, 1, z], nor: [0, 0, -1, 0, 0, -1, 0, 0, -1], idx: [0, 1, 2] });
    const h03 = one(0.3).trace([0.25, 0.25, 0], [0, 0, 1], 0.300000005), h1 = one(1).trace([0.25, 0.25, 0], [0, 0, 1], 1);
    report('falloff', 'tracer: a triangle at z 0.3 is hit with maxDistance 0.300000005 (the BVH box is not rounded to Float32), one at z 1 with maxDistance exactly 1; 0.999 misses', !!h03 && !!h1 && one(1).trace([0.25, 0.25, 0], [0, 0, 1], 0.999) === null);
    const pos = [], nor = [], idx = []; for (let i = 0; i < 20; i++) { pos.push(i, 0, 1 + i * 0.1, i + 1, 0, 1 + i * 0.1, i, 1, 1 + i * 0.1); nor.push(0, 0, -1, 0, 0, -1, 0, 0, -1); idx.push(i * 3, i * 3 + 1, i * 3 + 2); }
    const tr = createSurfaceTracer({ pos, nor, idx }), hits = [3, 11, 17].map((i) => tr.trace([i + 0.25, 0.25, 0], [0, 0, 1], 10));
    report('falloff', 'tracer: 20 triangles (inner BVH nodes): rays at triangles 3, 11 and 17 hit exactly those, at their distance', hits.every((h, k) => h && h.triangle === [3, 11, 17][k] && near(h.t, 1 + [3, 11, 17][k] * 0.1, 1e-9))); }
  // room exits: opening "to" is exclusive, ceiling cells are bounds-checked, an outside origin or a blocked face at a corner is no sky
  { const r = { unit: 1, w: 6, d: 6, ceiling: 3, sources: [{ type: 'opening', wall: 'N', from: 2, to: 4, sill: 0, head: 3 }], ceilingOpeningCells: new Set([2 * 6 + 0]) }, ex = makeRoomExit(r);
    const n = (x) => ex([x, 1, 3], [0, 0, -1]);
    report('falloff', 'room exit: north opening from 2 to 4 is sky at x 2 and 3.99, not at x 4 (to is exclusive) or 1.99', n(2).sky && n(3.99).sky && !n(4).sky && !n(1.99).sky && near(n(3).t, 3, 1e-12));
    report('falloff', 'room exit: a ray already on the wall plane leaves at t 0 through the opening; an origin outside the box is no sky', ex([3, 1, 0], [0, 0, -1]).sky && ex([3, 1, 0], [0, 0, -1]).t === 0 && !ex([3, 1, -0.5], [0, 0, -1]).sky);
    report('falloff', 'room exit: straight up from the east plane (cell column 6, outside the grid) is no sky although the index would wrap to the ceiling opening at cell (0, 2); that opening itself is sky', !ex([6, 2.5, 1.5], [0, 1, 0]).sky && ex([0.5, 2.5, 2.5], [0, 1, 0]).sky);
    report('falloff', 'room exit: a ray leaving through the corner of the opening wall and the closed floor is no sky', !ex([3, 1, 1], [0, -1, -1]).sky); }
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
  { const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'dark-test.room.json'), 'utf8')), surf = buildSurfaces(r, MAT), sd = makeSolid(r);
    const run = (d) => buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: d }), MAT), R1 = run(1), R3 = run(3), R6 = run(6), g0 = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceGain: 0, sunStrength: 0 }), MAT).indirect;
    let mono = true, s1 = 0, s6 = 0; for (let i = 0; i < R1.indirect.length; i++) { if (R1.indirect[i] > R3.indirect[i] + 1e-6 || R3.indirect[i] > R6.indirect[i] + 1e-6) mono = false; s1 += R1.indirect[i]; s6 += R6.indirect[i]; }
    report('falloff', 'dark-test: a shorter half-distance never gives more light at any vertex (1 <= 3 <= 6 m), and 6 m gives more in total than 1 m', mono && s6 > s1, `sum d1 ${s1.toFixed(1)}, d6 ${s6.toFixed(1)}`);
    { const nv = surf.pos.length / 3, { rays, links, capacity, bytes } = R3.stats;
      report('falloff', 'local bounce on dark-test uses the 400-ray target; the link buffers are n x rays (32 bytes a slot plus the start index) and the solver filled some of them', rays === 400 && capacity === nv * rays && links > 0 && links <= capacity && bytes === capacity * 32 + (nv + 1) * 4, `n ${nv}, rays ${rays}, links ${links}, bytes ${bytes}`); }
    { // pass structure: albedo scales the sun bounce linearly; ambientFloor is a pure offset; three passes = degree 2 in bounceGain (each pass reads only the previous one)
      const half = { ...MAT, floor: MAT.floor.map((c) => c / 2), wall: MAT.wall.map((c) => c / 2), ceiling: MAT.ceiling.map((c) => c / 2) };
      const sunOnly = (m) => buildLocalIndirect(r, sd, buildSurfaces(r, m), LIGHT({ bounceFalloff: 3, bounceGain: 0, skyStrength: 0 }), m).indirect;
      const A = sunOnly(MAT), B = sunOnly(half); let lin = A.some((v) => v > 0); for (let i = 0; i < A.length; i++) if (Math.abs(B[i] - A[i] / 2) > 1e-6 * Math.max(1, A[i])) lin = false;
      report('falloff', 'albedo: halving every surface colour halves the sun bounce at every vertex', lin);
      const c1 = (m) => { const run = (g) => buildLocalIndirect(r, sd, buildSurfaces(r, m), LIGHT({ bounceFalloff: 3, bounceGain: g, skyStrength: 0 }), m).indirect; const [a, b, c] = [0, 1, 2].map(run); let t = 0; for (let i = 0; i < a.length; i++) t += (-3 * a[i] + 4 * b[i] - c[i]) / 2; return t; };
      const k1 = c1(half) / c1(MAT);
      report('falloff', 'albedo on every bounce: the twice-bounced sunlight (linear term in bounceGain) falls to 1/4 when all colours are halved', Math.abs(k1 - 0.25) < 1e-4, `ratio ${k1.toFixed(5)}`);
      const F = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, ambientFloor: 0.02 }), MAT).indirect; let off = true; for (let i = 0; i < F.length; i++) if (Math.abs(F[i] - R3.indirect[i] - 0.02) > 1e-6) off = false;
      report('falloff', 'ambientFloor 0.02 raises every vertex by exactly 0.02 (it never bounces)', off);
      const G = [0, 1, 2, 3].map((g) => buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceGain: g }), MAT).indirect); let d3 = 0, top = 0;
      for (let i = 0; i < G[0].length; i++) { d3 = Math.max(d3, Math.abs(G[3][i] - 3 * G[2][i] + 3 * G[1][i] - G[0][i])); top = Math.max(top, G[3][i]); }
      report('falloff', 'three passes, each reading only the previous pass: the light is a degree-2 polynomial in bounceGain (third difference 0)', d3 <= 1e-5 * Math.max(1, top), `third difference ${d3.toExponential(2)}, max ${top.toFixed(3)}`);
    }
    let far = 0; for (let v = 0; v < surf.pos.length / 3; v++) if (surf.pos[v * 3] > 14) far = Math.max(far, g0[v * 3], g0[v * 3 + 1], g0[v * 3 + 2]);
    report('falloff', 'dark-test: the far end of the corridor (x > 14 m) sees no sky (0 with the sun off and bounceGain 0)', far === 0, `max ${far}`);
    { const SK = buildLocalIndirect(r, sd, surf, LIGHT({ bounceFalloff: 3, bounceGain: 0, sunStrength: 0, skyStrength: 1, skyTop: [1, 1, 1], skyHorizon: [1, 1, 1] }), MAT), wp = buildWaterPlan(r), sw = SK.sampleWater(wp);
      let sMax = 0, wMax = 0; for (let i = 0; i < SK.indirect.length; i++) sMax = Math.max(sMax, SK.indirect[i]); for (let j = 0; j < sw.length; j++) if (j % 4 !== 3) wMax = Math.max(wMax, sw[j]);
      report('falloff', 'dark-test: with the sun off, bounceGain 0 and a white sky of strength 1, no surface or water value exceeds 1 (a share of rays that reach the sky, divided by the ray count that was gathered) and some is above 0.2', sMax <= 1 + 1e-6 && wMax <= 1 + 1e-6 && sMax > 0.2 && wMax > 0.2, `surface max ${sMax.toFixed(4)}, water max ${wMax.toFixed(4)}`); }
    const plan = buildWaterPlan(r), wl = R3.sampleWater(plan), m = plan.pos.length / 3;
    let ok = wl instanceof Float32Array && wl.length === m * 4, hall = [0, 0], end = [0, 0];
    for (let j = 0; ok && j < m; j++) { if (![0, 1, 2].every((k) => Number.isFinite(wl[j * 4 + k]) && wl[j * 4 + k] >= 0) || !(wl[j * 4 + 3] === 0 || wl[j * 4 + 3] === 1)) ok = false; const x = plan.pos[j * 3], z = plan.pos[j * 3 + 2]; if (z < 6) { hall[0] += wl[j * 4 + 1]; hall[1]++; } if (x > 14) { end[0] += wl[j * 4 + 1]; end[1]++; if (wl[j * 4 + 3] !== 0) ok = false; } }
    report('falloff', 'dark-test water: one finite RGB >= 0 and a 0/1 sun flag per vertex; the water at the dark end gets no direct sun and less light than near the window', ok && hall[1] > 0 && end[1] > 0 && end[0] / end[1] < hall[0] / hall[1], `hall ${(hall[0] / hall[1]).toFixed(3)}, end ${(end[0] / end[1]).toFixed(4)}`); }
  { let msg = null; try { buildLocalIndirect({ id: 'big' }, () => false, { pos: new Float32Array((MAX_LOCAL_LINKS / 40 + 1) * 3), nor: [], col: [], idx: [] }, LIGHT({ bounceFalloff: 3 }), MAT); } catch (x) { msg = x.message; }
    report('falloff', 'a mesh with more than 4,000,000 ray links is refused with the room id and both numbers', MAX_LOCAL_LINKS === 4000000 && !!msg && msg.includes('"big"') && msg.includes('4000040') && msg.includes('4000000'), msg || 'no error'); }
  { const rays = (n) => localRayCount(n, 'pol'), table = [[0, 400], [1, 400], [4695, 400], [10000, 400], [10001, 399], [25000, 160], [50000, 80], [100000, 40]];
    let refused = null; try { rays(100001); } catch (x) { refused = x.message; }
    report('falloff', 'local ray policy: 400 up to 10,000 vertices, then floor(4,000,000 / n), 40 at 100,000, refused above (room id and both numbers in the message)', table.every(([n, w]) => rays(n) === w) && !!refused && refused.includes('"pol"') && refused.includes('4000040') && refused.includes('4000000'), refused || 'no error');
    let ok = true; for (const n of [1, 7, 4695, 9999, 10001, 33333, 99999, 100000]) { const q = rays(n); if (!(q >= 40 && q <= 400 && Number.isInteger(q) && n * q <= MAX_LOCAL_LINKS)) ok = false; }
    report('falloff', 'local ray policy: for every affordable mesh the count is an integer in 40..400 and vertices x rays stays within the 4,000,000 links', ok);
    const bad = [-1, 1.5, NaN, Infinity, '5'].map((n) => { try { rays(n); return false; } catch { return true; } });
    report('falloff', 'local ray policy: a negative, fractional, NaN, infinite or text vertex count is refused', bad.every(Boolean)); }

  // wiring text: off adds nothing to the water shader; main builds the local field only for falloff > 0 and refreshes the water on a material change
  { const src = fs.readFileSync(path.join(here, 'js', 'kit', 'water.js'), 'utf8'), mainSrc = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
    const outside = src.replace(/#ifdef LOCAL_WATER_LIGHT[\s\S]*?#endif/g, '');
    report('falloff', 'every local-water-light line of the water shaders is inside #ifdef LOCAL_WATER_LIGHT; it replaces bodyLight as the ambient and gates the glint by sun visibility', !/aLocalLight|vLocalLight/.test(outside.slice(outside.indexOf('const VERT'), outside.indexOf('export function'))) && src.includes('vec3 ambient = vLocalLight.rgb;') && src.includes('sp *= clamp(vLocalLight.a, 0.0, 1.0);'));
    report('falloff', 'water reflection: a rippled sample whose water-plane point is not over water falls back to the undistorted sample (wet mask per cell, uv -> plane = inverse of the texture matrix on y = waterLevel), and the mirror keeps 3 cm of wall under the waterline', src.includes('vec3 refl = lowCost > 0.5 ? vec3(0.0) : texture2D(tRefl, wet > 0.5 ? uv : tc.xy/tc.w).rgb;') && src.includes('all(lessThan(pc, vec2(1.0)))') && src.includes('THREE.NearestFilter, THREE.NearestFilter') && src.includes('uvToPlane.set(...row(0), ...row(1), ...row(3)).invert();') && src.includes('const CLIP_SKIRT = 0.03;') && src.includes('-(room.waterLevel - CLIP_SKIRT)'));
    report('falloff', 'shadow shell: main.js adds a shadow-only copy of the room surfaces pushed back along their normals by min(0.3, unit x 0.45), without ceilings, drawn into the shadow map only (no light leak along corners)', mainSrc.includes('const push = Math.min(0.3, room.unit * 0.45)') && mainSrc.includes('if (surf.nor[surf.idx[k] * 3 + 1] > -0.5) shellIdx.push(') && mainSrc.includes('mesh.shell.castShadow = true; mesh.shell.receiveShadow = false;') && mainSrc.includes('colorWrite: false, depthWrite: false'));
    report('falloff', 'main.js: the local field only when bounceFalloff > 0, the water gets sampleWater only then, and a material change rebuilds the water when the field exists', mainSrc.includes("localIndirect = live ? (at('indirect') ? live : null) : lightmap ?? (at('indirect') && light.bounceFalloff > 0 ? fromBake(pre?.local) ?? buildLocalIndirect(") && mainSrc.includes('localIndirect ? localIndirect.sampleWater(plan) : null') && mainSrc.includes("(matChanged && localIndirect !== null)")); }
}
// ---- 31: sunlit water (sunScatter, floorPathCap; user 2026-12-10, docs/handoff/sunlit-water-2026-12-10.md) ----
{
  const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('./js/params.js');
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
  { const demo = readJson('looks/water/sunwater-demo.json'), eh = readJson('looks/water/env-haze.json'), rest = { ...demo }; delete rest.sunScatter; delete rest.floorPathCap;
    report('sunwater', 'sunwater-demo is valid and is env-haze plus sunScatter 0.25 and floorPathCap 2', chk('water', demo).length === 0 && JSON.stringify(rest) === JSON.stringify(eh) && demo.sunScatter === 0.25 && demo.floorPathCap === 2); }
  { const a = readJson('sheets/dark-test-d3.json'), b = readJson('sheets/dark-test-d3-sunwater.json');
    report('sunwater', 'sheet dark-test-d3-sunwater differs from dark-test-d3 only by water: sunwater-demo', a.water === 'env-haze' && b.water === 'sunwater-demo' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k === 'water' || a[k] === b[k])); }
  { const r = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'dark-test.room.json'), 'utf8')), c = r.cameras['south-to-window'];
    report('sunwater', 'dark-test has the camera south-to-window at [4.5, 1.4, 12.5] looking at [3.5, 2.6, 0.5], with no -dry/-wet suffix (the gallery pairs ignore it)', !!c && JSON.stringify(c.pos) === '[4.5,1.4,12.5]' && JSON.stringify(c.look) === '[3.5,2.6,0.5]'); }
  { const src = fs.readFileSync(path.join(here, 'js', 'kit', 'water.js'), 'utf8'), frag = src.slice(src.indexOf('const FRAG'), src.indexOf('const CLIP_SKIRT'));
    const outside = frag.replace(/#ifdef LOCAL_WATER_LIGHT[\s\S]*?#endif/g, '');
    const iDeep = frag.indexOf('mix(body, bl*deepTint, deepK)'), iScat = frag.indexOf('body += tint * sunCol * sunScatter'), iR = frag.indexOf('vec3 R = reflect(-sunToward, N);'), iPrem = frag.indexOf('vec3 prem =');
    report('sunwater', 'the old path line stays exactly once: float path = depth / max(V.y, 0.06); the cap block follows it and runs only for floorPathCap < 16, a sun colour above 0 and a sun mask above 0', frag.split('float path = depth / max(V.y, 0.06);').length === 2 && frag.indexOf('floorPathCap < 16.0') > frag.indexOf('float path = depth / max(V.y, 0.06);') && frag.indexOf('floorPathCap < 16.0') < frag.indexOf('float T = exp(') && frag.includes('any(greaterThan(sunCol, vec3(0.0)))') && frag.includes('if (sunMask > 0.0)') && frag.includes('mix(0.06, 1.0 / floorPathCap, sunMask)'));
    report('sunwater', 'the scatter term sits after the deep tint and before the sun glint and the final colour, scaled by tint, sun colour, sunScatter and the sun mask', iDeep > 0 && iScat > iDeep && iScat < iR && iR < iPrem && frag.includes('if (sunScatter > 0.0) body += tint * sunCol * sunScatter * clamp(vLocalLight.a, 0.0, 1.0);'));
    report('sunwater', 'every sunScatter / floorPathCap line of the fragment shader is inside #ifdef LOCAL_WATER_LIGHT (Method 1 off keeps the old shader), and the uniforms are added only when the local light exists', !/sunScatter|floorPathCap/.test(outside) && src.includes('...(localLight !== null ? { sunScatter: { value: preset.sunScatter ?? 0 }, floorPathCap: { value: preset.floorPathCap ?? 16 } } : {})')); }
}
// ---- distortion distance falloff ----
{
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
  const P = (await import('./js/params.js')).PARAMS, ent = P.water.find((e) => e.key === 'distortFalloff'), dEnt = P.water.find((e) => e.key === 'distort');
  const { checkPreset: chk, fillDefaults: fill } = await import('./js/params.js'), fillW = (p) => fill('water', p), chkW = (p) => chk('water', p);
  report('distfalloff', 'water table: distortFalloff is a range 0..1, step 0.01, default 0, group reflection, advanced; distort itself is unchanged (0..0.3, default 0.07)', !!ent && ent.kind === 'range' && ent.min === 0 && ent.max === 1 && ent.step === 0.01 && ent.default === 0 && ent.group === 'reflection' && ent.level === 'advanced' && !!dEnt && dEnt.min === 0 && dEnt.max === 0.3 && dEnt.default === 0.07);
  report('distfalloff', 'distortFalloff: 0 and 1 are valid; below, above, text, null, NaN and Infinity are rejected naming the key', chkW({ distortFalloff: 0 }).length === 0 && chkW({ distortFalloff: 1 }).length === 0 && [-0.01, 1.01, '1', null, NaN, Infinity].every((v) => chkW({ distortFalloff: v }).some((m) => m.startsWith('distortFalloff'))));
  { const presets = fs.readdirSync(path.join(here, 'looks', 'water')).filter((n) => n.endsWith('.json')).map((n) => readJson(`looks/water/${n}`)), omitted = presets.filter((p) => !Object.hasOwn(p, 'distortFalloff'));
    report('distfalloff', `every water preset without the key (${omitted.length}) is filled with 0, so its picture is unchanged; a preset that sets it keeps its value`, omitted.length > 0 && omitted.every((p) => fillW(p).distortFalloff === 0) && fillW({ distortFalloff: 0.25 }).distortFalloff === 0.25); }
  const src = fs.readFileSync(path.join(here, 'js', 'kit', 'water.js'), 'utf8'), frag = src.slice(src.indexOf('const FRAG'), src.indexOf('`;', src.indexOf('const FRAG')) > 0 ? src.indexOf('`;', src.indexOf('const FRAG')) : undefined);
  const iDecl = frag.indexOf('float uvDistort = distort;'), iGuard = frag.indexOf('if (distortFalloff > 0.0) uvDistort /= max(1.0, length(cameraPosition - vW) * distortFalloff);'), iUv = frag.indexOf('vec2 uv = tc.xy/tc.w + N.xz*uvDistort;'), iWet = frag.indexOf('float wet = 0.0;');
  { const parts = { declared: iDecl > 0, guarded: iGuard > iDecl, usedByUv: iUv > iGuard, beforeWet: iWet > iUv, noRawOffset: !frag.includes('N.xz*distort'), uniform: /uniform float [^;]*distortFalloff/.test(frag) }, bad = Object.keys(parts).filter((k) => !parts[k]);
    report('distfalloff', 'fragment shader: uvDistort starts as distort, is divided by max(1.0, camera distance x distortFalloff) only when distortFalloff > 0, feeds the uv, and all of it comes before the wet-mask sampling', bad.length === 0, bad.join(', ') || 'all in order'); }
  report('distfalloff', 'the old offset line is gone, the normal N, V and the reflection fetch are untouched, and the uniform is wired with ?? 0', !frag.includes('vec2 uv = tc.xy/tc.w + N.xz*distort;') && frag.includes('vec3 N = normalize(vec3(-g.x*rAmp, 1.0, -g.y*rAmp));') && frag.includes('vec3 V = normalize(cameraPosition - vW);') && frag.includes('texture2D(tRefl, wet > 0.5 ? uv : tc.xy/tc.w).rgb') && src.includes('distortFalloff: { value: preset.distortFalloff ?? 0 }'));
}
// ---- 23: caustics (docs/handoff/item-23-caustics-2026-12-10.md) and 30: early assembly of pool1 ----
{
  const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(here, rel), 'utf8'));
  const { PARAMS: P, checkPreset: chk, fillDefaults: fill } = await import('./js/params.js');
  const { createCaustics, causticMean, causticPattern } = await import('./js/kit/caustics.js');
  const { ShaderChunk } = await import(new URL('../tools/vendor/three-0.170.0.module.min.js', import.meta.url).href);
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
  // item 2 (light test): local lamps
  { const { checkLamps, lampSamples, lampIrradiance } = await import('./js/kit/lamp-math.js');
    const rect = { type: 'rect', pos: [0, 3, 0], dir: [0, -1, 0], size: [1, 0.6], colour: [1, 1, 1], strength: 8, range: 9 };
    const msg = (l) => { try { checkLamps(l); return ''; } catch (e) { return e.message; } };
    const bad = [msg([]), msg([{ ...rect, strength: 0 }]), msg([{ ...rect, dir: [0, 0, 0] }]), msg([{ ...rect, type: 'spot' }])];
    report('light', 'lamps: a bad list is an error naming "lamps"', msg([rect]) === '' && bad.every((x) => /"lamps"/.test(x)), bad.join(' | '));
    const full = lampSamples([rect]), low = lampSamples([rect], 'low');
    report('light', 'lamps: a rect lamp is 4 samples (1 in the low form) with the same total strength', full.length === 4 && low.length === 1 && Math.abs(full.reduce((a, q) => a + q.strength, 0) - low[0].strength) < 1e-9, `${full.length} ${low.length}`);
    const up = [0, 1, 0], near = lampIrradiance([0, 2, 0], up, full)[0], far = lampIrradiance([0, 0, 0], up, full)[0];
    report('light', 'lamps: irradiance falls with distance, is one-sided, stops at the range and when blocked', near > far && far > 0 && lampIrradiance([0, 5, 0], [0, -1, 0], full)[0] === 0 && lampIrradiance([0, -20, 0], up, full)[0] === 0 && lampIrradiance([0, 0, 0], up, full, () => false)[0] === 0, `${near} ${far}`);
  }
  // item 2 method 2: the light texture
  { const { buildLightmap, buildLightmapAsync, chartSurfaces, LIGHTMAP_FORMS } = await import('./js/kit/lightmap.js');
    const { lampSamples } = await import('./js/kit/lamp-math.js');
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
  }
  // item 2 method 3: live lights only
  { const { fillLamps, ambientOf, liveWater } = await import('./js/kit/live-light.js');
    const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-c.room.json'), 'utf8'));
    const light = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-sky.json'), 'utf8'));
    const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 }), solid = makeSolid(room);
    const full = fillLamps(room, light), low = fillLamps(room, light, 'low'), sum = (l) => l.reduce((a, s) => a + s.strength, 0);
    report('light', 'live: one fill light per opening, fewer in the low form with the same total strength', full.length === 7 && low.length === 4 && Math.abs(sum(full) - sum(low)) < 1e-9 && fillLamps(room, { ...light, skyStrength: 0 }).length === 0, `${full.length} ${low.length} ${sum(full).toFixed(2)}`);
    { const sky = await (await import('./js/join-rooms.js')).loadSheetRoom({ room: 'join-hall' }, async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8'));
      const tops = fillLamps(sky, light);
      report('light', 'live: each ceiling opening cell gives one fill light at that cell', tops.length === sky.ceilingOpeningCells.size && tops.length === 4 && tops.every((s) => s.pos.every(Number.isFinite) && s.pos[1] === sky.ceiling - 0.05), JSON.stringify(tops.map((s) => s.pos))); }
    const a = ambientOf(room, surf, light, full), darker = ambientOf(room, surf, { ...light, bounceFalloff: 1 }, full);
    report('light', 'live: the ambient value is positive and a shorter bounceFalloff darkens it', a.every((v) => v > 0) && darker.every((v, i) => v < a[i]), `${a.map((v) => v.toFixed(4))} / ${darker.map((v) => v.toFixed(4))}`);
    const noSun = ambientOf(room, surf, { ...light, sunStrength: 0 }, full), sunOnly = ambientOf(room, surf, light, []);
    report('light', 'live: the sun through the openings counts in the ambient value', sunOnly.every((v) => v > 0) && noSun.every((v, i) => v < a[i]), `${sunOnly.map((v) => v.toFixed(4))}`);
    const plan = buildWaterPlan(room, false), w = liveWater(room, solid, surf, light, full, a)(plan);
    report('light', 'live: the water gets a light value per vertex, at least the ambient, and the sun gate 0 or 1', w.length === (plan.pos.length / 3) * 4 && w.every((v, i) => Number.isFinite(v) && (i % 4 === 3 ? v === 0 || v === 1 : v >= a[i % 4] - 1e-9)), `${w.length / 4} vertices`);
  }
  // item 35: pre-made rooms joined through their ports
  { const { loadSheetRoom, JOINABLE } = await import('./js/join-rooms.js');
    const { waterBodyAtCell } = await import('./js/room.js');
    const { OBJECTS } = await import('./js/room.js');
    report('join', 'every object type of the room file can be moved or is handled', Object.keys(OBJECTS).every((k) => JOINABLE.includes(k)), Object.keys(OBJECTS).filter((k) => !JOINABLE.includes(k)).join());
    const sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'joined-demo.json'), 'utf8')), read = async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');
    const room = await loadSheetRoom(sheet, read);
    report('join', 'the three demo rooms make one room of 35 x 16 cells with no port left and one sun', room.w === 35 && room.d === 16 && room.ports.length === 0 && room.sources.filter((s) => s.type === 'sun').length === 1 && room.sources.filter((s) => s.type === 'opening').length === 3, `${room.w} x ${room.d}`);
    const solid = makeSolid(room);
    report('join', 'a doorway is open through both walls and the wall beside it stays solid', [8, 9, 22, 23].every((x, i) => room.plan[i < 2 ? 3 : 9][x] === '.') && room.plan[6][8] === '#' && !solid(9.0, 1.5, 3.5) && solid(9.0, 1.5, 6.5));
    const wd = createWorld(room), feel = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', 'mid.json'), 'utf8'));
    const walk = (points) => { let s = initialState(wd, points[0][0], points[0][1], wd.groundHeight(...points[0]) + feel.eyeHeight, 0, 0), reached = 1;
      for (const [x, z] of points.slice(1)) {
        for (let i = 0; i < 20 * 120 && Math.hypot(x - s.x, z - s.z) > 0.25; i++) s = step({ ...s, yaw: Math.atan2(s.x - x, s.z - z) }, FWD, feel, wd, FIXED_DT);
        if (Math.hypot(x - s.x, z - s.z) <= 0.25) reached++; else break;
      }
      return { reached, s }; };
    const route = [[2, 1.8], [7, 3.5], [11, 3.5], [16, 3.5], [18, 8], [21, 9.5], [26, 9.5], [29, 10]];
    for (const [name, points] of [['from the hall to the gallery', route], ['back from the gallery to the hall', [...route].reverse()]]) {
      const r = walk(points);
      report('join', `a body walks ${name} through both doorways`, r.reached === points.length, `${r.reached}/${points.length} at ${r.s.x.toFixed(2)}, ${r.s.z.toFixed(2)}`);
    }
    const bad = async (change) => { const a = JSON.parse(JSON.stringify(sheet.assembly)); change(a); try { await loadSheetRoom({ assembly: a }, read); return ''; } catch (e) { return e.message; } };
    const errors = [await bad((a) => a.connections.pop()), await bad((a) => { a.connections[1][0] = 'pool.west'; }), await bad((a) => { a.connections[0] = ['hall.east', 'gallery.west']; }), await bad((a) => { a.rooms[1].id = 'hall'; })];
    report('join', 'refused: a port left open, a port used twice, ports that do not match, two rooms with one id', /not connected/.test(errors[0]) && /twice/.test(errors[1]) && /do not match/.test(errors[2]) && /unique/.test(errors[3]), errors.join(' | ').slice(0, 200));
    // a room's own doorway cell that is dry in its water grid stays dry
    const hall = JSON.parse(await read('join-hall'));
    hall.grids.plan = hall.grids.plan.map((r, z) => (z === 0 ? r : r.slice(0, 5) + '#' + r.slice(6)));
    hall.objects = [...hall.objects.filter((o) => o.type === 'port' || o.type === 'camera' || o.type === 'surfaceOpening'), { type: 'doorway', cell: [5, 3], side: 'W', width: 1, height: 2.4 }];
    hall.grids.water = hall.grids.plan.map((r, z) => [...r].map((_, x) => (x === 5 && z === 3 ? '.' : 'a')).join(''));
    const dryRoom = await loadSheetRoom(sheet, async (id) => (id === 'join-hall' ? JSON.stringify(hall) : read(id)));
    report('join', 'a doorway cell that is dry in a room file stays dry when joined', waterBodyAtCell(dryRoom, 5, 3) === null && waterBodyAtCell(dryRoom, 4, 3) === 'a', `${waterBodyAtCell(dryRoom, 5, 3)} ${waterBodyAtCell(dryRoom, 4, 3)}`);
    let both = ''; try { await loadSheetRoom({ ...sheet, room: 'join-hall' }, read); } catch (e) { both = e.message; }
    report('join', 'refused: a sheet with both "room" and "assembly"', /exactly one/.test(both), both);
    const turned = await loadSheetRoom({ assembly: { ...sheet.assembly, rooms: [...sheet.assembly.rooms].reverse() } }, read);
    report('join', 'the order of the rooms does not change the joined plan (rooms placed at negative offsets move to 0 and up)', turned.plan.join() === room.plan.join() && turned.cameras['hall-main'].pos.join() === room.cameras['hall-main'].pos.join(), '');
  }
  // items 12 and 19: sunken pool and water shaft
  { const { verticalBoundaryCrossing, buildLocalIndirect, makeRoomExit } = await import('./js/kit/indirect.js');
    const src = fs.readFileSync(path.join(here, 'rooms', 'pool-shaft.room.json'), 'utf8'), room = parseRoom(src), wd = createWorld(room);
    const hole = room.floorOpeningCells.get(11 * room.w + 21);
    report('shaft', 'a floor opening with depth has a bottom 4 m below the floor', hole?.bottomY === -4, String(hole?.bottomY));
    const bad = (change) => { const j = JSON.parse(src); change(j.objects.find((o) => o.depth !== undefined), j); try { parseRoom(JSON.stringify(j)); return ''; } catch (e) { return e.message; } };
    const errors = [bad((o) => { o.depth = 20.01; }), bad((o) => { o.depth = -1; }), bad((o) => { o.surface = 'ceiling'; o.x = [12, 12]; }), bad((o, j) => { j.format = 1; })];
    report('shaft', 'depth is refused above 20 m, when not positive, on a ceiling and in format 1', /at most 20/.test(errors[0]) && /depth/.test(errors[1]) && /floor/.test(errors[2]) && /format 2/.test(errors[3]), errors.join(' | ').slice(0, 220));
    const solid = makeSolid(room);
    report('shaft', 'inside the shaft it is empty down to the bottom and solid below, and solid beside it below the floor', !solid(10.5, -3.9, 5.5) && solid(10.5, -4.1, 5.5) && solid(9.5, -1, 5.5));
    report('shaft', 'a ray into the shaft does not end in a void at the floor plane', verticalBoundaryCrossing(room, [10.5, 0.2, 5.5], [10.5, -0.2, 5.5]) === null && makeRoomExit(room)([10.5, -2, 5.5], [0, -1, 0]).t === 2);
    const surf = buildSurfaces(room, { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 });
    const verts = Array.from({ length: surf.pos.length / 3 }, (_, i) => [surf.pos[i * 3], surf.pos[i * 3 + 1], surf.pos[i * 3 + 2], surf.nor[i * 3 + 1], i]);
    const bottom = verts.filter((v) => Math.abs(v[1] + 4) < 1e-6 && v[3] > 0.9);
    report('shaft', 'the geometry has a bottom face at the bottom and walls down to it', bottom.length >= 4 && verts.every((v) => v[1] >= -4 - 1e-6), `${bottom.length} bottom vertices`);
    const lit = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-sky.json'), 'utf8'));
    const ind = buildLocalIndirect(room, solid, surf, lit, { floor: [0.5, 0.5, 0.5] });
    const value = (v) => ind.indirect[v[4] * 3] + ind.indirect[v[4] * 3 + 1] + ind.indirect[v[4] * 3 + 2];
    report('shaft', 'the shaft bottom below the floor gets bounced light', bottom.length > 0 && bottom.every((v) => Number.isFinite(value(v))) && bottom.some((v) => value(v) > 3 * lit.ambientFloor + 1e-5), bottom.slice(0, 3).map((v) => value(v).toFixed(5)).join());
    const plan = buildWaterPlan(room, true, 0.4);
    const over = Array.from({ length: plan.pos.length / 3 }, (_, i) => i).filter((i) => plan.pos[i * 3] >= 10 && plan.pos[i * 3] <= 11 && plan.pos[i * 3 + 2] >= 5 && plan.pos[i * 3 + 2] <= 6);
    report('shaft', 'the water covers the shaft and its depth reaches the bottom (level - bottom)', over.some((i) => Math.abs(plan.depth[i] - 4.4) < 1e-6), `${Math.max(...over.map((i) => plan.depth[i]))}`);
    const { applyFinishes } = await import('./js/finishes.js');
    const fin = applyFinishes(room, surf, JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'pool-coping.json'), 'utf8')));
    const named = fin.finish.map((name, i) => [name, fin.pos[i * 3], fin.pos[i * 3 + 1], fin.pos[i * 3 + 2]]).filter((v) => v[0] === 'border');
    report('shaft', 'the rim copes the pool and the shaft edge, not the shaft bottom', named.some((v) => Math.abs(v[1] - 10) < 1e-6 && v[2] === 0) && named.every((v) => v[2] > -0.1), `${named.length} rim vertices, lowest ${Math.min(...named.map((v) => v[2]))}`);
    const feel = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'feel', 'mid.json'), 'utf8'));
    const go = (s, x, z) => { for (let i = 0; i < 12 * 120 && Math.hypot(x - s.x, z - s.z) > 0.2; i++) s = step({ ...s, yaw: Math.atan2(s.x - x, s.z - z) }, FWD, feel, wd, FIXED_DT); return s; };
    const at = (x, z) => initialState(wd, x, z, wd.groundHeight(x, z) + feel.eyeHeight, 0, 0);
    const deck = at(5, 8.5), down = go(deck, 5, 4.5), up = go(down, 5, 8.5);
    report('shaft', 'a body walks dry from the deck down the stairs into the sunken pool and back up', deck.waterDepth === 0 && Math.abs(down.waterDepth - 0.45) < 0.01 && down.eye > 0.45 && up.waterDepth === 0 && Math.abs(up.y - 0.6) < 1e-6, `${down.waterDepth.toFixed(2)} at ${down.x.toFixed(2)}, ${down.z.toFixed(2)}; back ${up.y.toFixed(2)}`);
    const edge = go(at(9, 5.5), 10.5, 5.5);
    report('shaft', 'a body cannot enter the shaft', edge.x < 10, edge.x.toFixed(2));
    const deckLevels = waterLevels(room).flatMap((level) => { const p = buildWaterPlan(room, false, level); return Array.from({ length: p.pos.length / 12 }, (_, q) => [Math.floor((p.pos[q * 12] + p.pos[q * 12 + 3]) / 2 / room.unit), Math.floor((p.pos[q * 12 + 2] + p.pos[q * 12 + 8]) / 2 / room.unit)]); });
    report('shaft', 'the water does not cover the deck', deckLevels.length > 0 && deckLevels.every(([x, z]) => wd.cellHeight(x, z, (x + 0.5) * room.unit, (z + 0.5) * room.unit) < 0.4), `${deckLevels.length} cells`);
  }
  // item 38: ladder grab rails bend back over the deck
  { const txt = fs.readFileSync(path.join(here, 'rooms', 'pool1-grab.room.json'), 'utf8');
    const load = (grab) => { try { const j = JSON.parse(txt); const l = j.objects.find((o) => o.type === 'ladder'); if (grab === null) delete l.grab; else l.grab = grab; return { room: parseRoom(JSON.stringify(j)), msg: '' }; } catch (e) { return { room: null, msg: e.message }; } };
    const a = load(null).room, b = load(0.45).room, mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.25 };
    const la = a.ladders[0], lb = b.ladders[0], ys = (r) => { const s = buildSurfaces(r, mat); return Math.max(...s.cls.flatMap((c, i) => (c === FACE.ladder ? [s.pos[3 * i + 1]] : []))); };
    report('rails', 'grab: two legs on the deck behind the edge, the footprint reaches back to them, and the bend rises half the reach above handHeight', la.legs.length === 0 && lb.legs.length === 2 && lb.legs.every((g) => g.y0 === lb.highY && g.z1 < 2.5) && lb.bounds.z0 < la.bounds.z0 && Math.abs(ys(b) - (lb.topY + 0.225 + 0.03)) < 1e-3 && Math.abs(ys(a) - la.topY) < 1e-6, `${lb.legs.map((g) => g.z1)} ${ys(a)} ${ys(b)}`);
    const w = createWorld(b), w0 = createWorld(a);
    report('rails', 'grab: a body on the deck is stopped at the leg', w.blocked(9.08, 2.2, w.groundHeight(9.08, 2.2), 0.05, 0.2, 1.7) === true && w0.blocked(9.08, 2.2, w0.groundHeight(9.08, 2.2), 0.05, 0.2, 1.7) === false, '');
    const solids = (r) => [...r.ladderCells.values()].flat(), over = (r, y) => solids(r).some((s) => s.y1 > y);
    report('rails', 'grab: the bend and the legs stop the light too', over(b, lb.topY + 0.2) && !over(a, la.topY + 1e-6) && lb.legs.every((g) => solids(b).includes(g)), '');
    const bad = [load(0.1).msg, load(3).msg];
    report('rails', 'grab outside leg-behind-the-edge .. one cell of deck is an error naming the field', bad.every((x) => /field "grab"/.test(x)), bad.join(' | '));
  }
  // item 37: component finishes
  { const base = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'component-gallery.room.json'), 'utf8')), mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.25 };
    const load = (f) => { const j = JSON.parse(JSON.stringify(base)); f?.(j); try { return { room: parseRoom(JSON.stringify(j)), msg: '' }; } catch (e) { return { room: null, msg: e.message }; } };
    const per = (s, cls) => [...new Set(s.cls.flatMap((c, i) => (c === cls ? [s.finish ? s.finish[i] : s.rough[i]] : [])))].sort().join();
    const one = buildSurfaces(load().room, mat);
    report('component', 'format 1: columns keep the wall tile, spiral stairs are plain (0.8), railings and ladders metal (0.4), props both (block tile, grille metal)', per(one, FACE.column) === '-1' && per(one, FACE.spiralStair) === '0.8' && per(one, FACE.railing) === '0.4' && per(one, FACE.ladder) === '0.4' && per(one, FACE.prop) === '-1,0.4', [8, 9, 10, 11, 12].map((c) => per(one, c)).join(' | '));
    report('component', 'a metal face has the middle-of-a-tile UV (no grout) and the metal colour', one.cls.every((c, i) => c !== FACE.ladder || (one.uv[2 * i] === 0.5 && one.uv[2 * i + 1] === 0.5 && one.col[3 * i] === 0.55)), '');
    const old = buildSurfaces(load().room, { ...mat, componentFinish: { spiralStair: 'wall', railing: 'wall', ladder: 'wall' } });
    report('component', 'a block keeps its floor-coloured top (a wall-tile component is left exactly as it was)', one.cls.some((c, i) => c === FACE.prop && one.rough[i] === -1 && one.nor[3 * i + 1] > 0.9 && one.col[3 * i] === 1) && old.cls.length === one.cls.length, '');
    const asWall = buildSurfaces(load().room, { ...mat, componentFinish: { railing: 'wall', ladder: 'wall' } });
    report('component', 'a preset that names `wall` is applied: every face of that component takes the wall colour, tops too', asWall.cls.every((c, i) => (c !== FACE.railing && c !== FACE.ladder) || (asWall.col[3 * i] === 0 && asWall.col[3 * i + 1] === 1)), '');
    const tiled = buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'big' }, finishes: { big: { colour: [0.8, 0.8, 0.8], tileSize: 0.5, groutWidth: 0.05, groutColour: [0, 0, 0] } } });
    report('component', 'format 1 with an own tile on a component: per-face grout with that width, and the room faces keep their colours (no pool finish)', !!tiled.grout && tiled.cls.some((c, i) => c === FACE.ladder && tiled.grout[i] === 0.1 && tiled.groutCol[3 * i] === 0) && tiled.finish.every((n) => n !== 'pool'), '');
    report('component', 'a redefined `wall` finish named on a component takes the per-face grout path too', !!buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'wall' }, finishes: { wall: { colour: [0, 1, 0], tileSize: 0.25, groutWidth: 0.05, groutColour: [0, 0, 0] } } }).grout, '');
    const odd = (() => { try { return buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'constructor' } }).cls.length > 0; } catch (e) { return e.message; } })();
    report('component', 'a finish called like an object property is unknown, not a crash', odd === true, String(odd));
    report('component', 'component finishes change colour and UV only: positions, normals and indices are the same', ['pos', 'nor', 'idx'].every((k) => JSON.stringify(one[k]) === JSON.stringify(asWall[k])), '');
    const two = load((j) => { j.format = 2; j.waterLevel = 0.3; j.objects.find((o) => o.type === 'column').finish = 'plain'; j.objects.find((o) => o.type === 'ladder').finish = 'wall'; });
    const sf = two.room && buildSurfaces(two.room, mat);
    report('component', 'format 2: an object with `finish` takes it (one column plain, the others wall; one ladder wall, the other metal)', !!sf && ['plain', 'wall'].every((n) => per(sf, FACE.column).split(',').includes(n)) && ['metal', 'wall'].every((n) => per(sf, FACE.ladder).split(',').includes(n)) && per(sf, FACE.spiralStair) === 'plain', two.msg || `${per(sf, FACE.column)} | ${per(sf, FACE.ladder)}`);
    const bad = load((j) => { j.objects.find((o) => o.type === 'column').finish = 'plain'; }).msg;
    report('component', '`finish` in a format 1 room is an error that names the key', /field "finish" needs format 2/.test(bad), bad);
    const preset = buildSurfaces(load().room, { ...mat, componentFinish: { ladder: 'rock' }, finishes: { rock: { kind: 'stone', colour: [0.5, 0.5, 0.5], roughness: 0.9, mottle: 0.3, mottleSize: 0.2 } } });
    report('component', 'the preset overrides the default: stone ladders carry roughness and mottle', preset.cls.every((c, i) => c !== FACE.ladder || (preset.rough[i] === 0.9 && preset.mottle[i] === 0.3 && preset.mottleSize[i] === 0.2)), '');
  }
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
  { const mainSrc = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
    const iT = mainSrc.indexOf('caustics.uniforms.uCausticTime.value = simTime;'), iR = mainSrc.indexOf('mesh.water.renderReflection(scene, camera)');
    report('caustics', 'main.js: uniforms always in the tile shader, code only while on, the cache key says so, a toggle recompiles, and the time is set before the reflection pass', mainSrc.includes('Object.assign(sh.uniforms, caustics.uniforms);') && mainSrc.includes('if (caustics.on) caustics.patch(sh, THREE.ShaderChunk.lights_fragment_begin, perFace);') && mainSrc.includes("${caustics.on ? '|caustics' : ''}") && mainSrc.includes('if (caustics.set(waterP) && mesh.tile) mesh.tile.needsUpdate = true;') && iT > 0 && iT < iR); }
  { const room = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'pool1.room.json'), 'utf8')), a = readJson('sheets/pool1.json'), b = readJson('sheets/pool1-caustics.json');
    report('pool1', 'item 30: room pool1 (ref pictures/pool1.jpg) is made only of built components: 2 round columns, 1 ladder, 1 through window row, 1 platform deck, a sun', room.ref === 'pictures/pool1.jpg' && room.columns.length === 2 && room.columns.every((c) => c.shape === 'round') && room.ladders.length === 1 && room.windowRows.length === 1 && room.windowRows[0].mode === 'through' && room.platforms.length === 1 && room.sources.some((s) => s.type === 'sun'));
    report('pool1', 'sheet pool1-caustics differs from sheet pool1 only by water: caustics-demo', b.water === 'caustics-demo' && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every((k) => k === 'water' || a[k] === b[k])); }
}
// item 5: face class tag on every vertex. Faces are picked by position and normal, never by their class, so a wrong class cannot hide itself.
{
  const MAT = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
  const WANT = { floor: 0, ramp: 1, wall: 2, ceiling: 3, riser: 4, soffit: 5, lintel: 6, reveal: 7, column: 8, railing: 9, ladder: 10, spiralStair: 11, prop: 12 };
  report('face', 'the FACE table keeps its 13 names and ids', JSON.stringify(FACE) === JSON.stringify(WANT) && Object.isFrozen(FACE), JSON.stringify(FACE));
  const text = (n) => fs.readFileSync(path.join(here, 'rooms', n), 'utf8');
  const rooms = fs.readdirSync(path.join(here, 'rooms')).filter((n) => n.endsWith('.room.json')).sort();
  const seen = new Set(), badAttr = [], badNormal = [], badRamp = [];
  for (const name of rooms) {
    const room = parseRoom(text(name)), m = buildSurfaces(room, MAT), n = m.pos.length / 3, world = createWorld(room);
    if (!(Array.isArray(m.cls) && m.cls.length === n && Array.from(m.cls).every((c) => Number.isInteger(c) && c >= 0 && c <= 12))) { badAttr.push(`${name}: length or id`); continue; }
    for (let t = 0; t < m.idx.length; t += 3) if (m.cls[m.idx[t]] !== m.cls[m.idx[t + 1]] || m.cls[m.idx[t]] !== m.cls[m.idx[t + 2]]) { badAttr.push(`${name}: mixed triangle`); break; }
    m.cls.forEach((c, i) => { seen.add(c); const ny = m.nor[3 * i + 1]; if (((c === 0) && !(ny > 0.5)) || ((c === 3) && !(ny < -0.5))) badNormal.push(`${name}#${i}`); });
    let ramps = false;
    for (let z = 0; z < room.d; z++) for (let x = 0; x < room.w; x++) if (room.plan[z][x] === '.' && world.isRamp(x, z)) ramps = true;
    if (ramps !== m.cls.includes(1)) badRamp.push(name);
  }
  report('face', 'every room: one known class per vertex and one class per triangle', badAttr.length === 0, badAttr.join('; ') || `${rooms.length} rooms`);
  report('face', 'every room: floor faces point up, ceiling faces point down, class ramp exists exactly in rooms with ramp cells', badNormal.length === 0 && badRamp.length === 0, `${badNormal.slice(0, 3).join(' ')} ${badRamp.join(' ')}`);
  report('face', 'the rooms together use all 13 classes', seen.size === 13, [...seen].sort((a, b) => a - b).join(','));

  const triangles = (m) => { const out = []; for (let t = 0; t < m.idx.length; t += 3) { const k = [m.idx[t], m.idx[t + 1], m.idx[t + 2]]; out.push({ p: k.map((i) => m.pos.slice(3 * i, 3 * i + 3)), n: m.nor.slice(3 * k[0], 3 * k[0] + 3), c: m.cls[k[0]] }); } return out; };
  const eq = (a, b) => Math.abs(a - b) < 1e-6, within = (v, lo, hi) => v > lo - 1e-6 && v < hi + 1e-6;
  const allAre = (list, c) => list.length > 0 && list.every((t) => t.c === c);
  const tally = (list) => `${list.length} tris, classes ${[...new Set(list.map((t) => t.c))].join('/')}`;
  {
    const room = parseRoom(text('pool15-doorways.room.json')), m = buildSurfaces(room, MAT);
    const down = [5, 3].map((c) => m.cls.map((v, i) => [v, m.nor[3 * i + 1]]).filter(([v]) => v === c));
    report('face', 'pool15-doorways has soffit and lintel faces; its soffits point down', down[0].length > 0 && down[0].every(([, ny]) => ny < -0.5) && m.cls.includes(6), `${down[0].length} soffit vertices`);
  }
  const room = parseRoom(text('component-gallery.room.json')), u = room.unit, tris = triangles(buildSurfaces(room, MAT));
  {
    const hole = [];
    for (const k of room.floorOpeningCells.keys()) {
      const cx = k % room.w, cz = Math.floor(k / room.w);
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        if (room.floorOpeningCells.has((cz + dz) * room.w + cx + dx)) continue;
        const ax = dx !== 0 ? 0 : 2, at = dx !== 0 ? (cx + (dx === 1 ? 1 : 0)) * u : (cz + (dz === 1 ? 1 : 0)) * u, o = dx !== 0 ? 2 : 0, lo = (dx !== 0 ? cz : cx) * u;
        hole.push(...tris.filter((t) => eq(t.n[ax], -(dx !== 0 ? dx : dz)) && t.p.every((p) => eq(p[ax], at) && within(p[o], lo, lo + u) && p[1] < 1.2)));
      }
    }
    report('face', 'floor hole: the walls that look into the hole are reveal', allAre(hole, 7), tally(hole));
  }
  {
    const head = [], mouth = [], side = [];
    for (const a of room.arches) {
      const al = a.axis === 'x' ? 0 : 2, dp = a.axis === 'x' ? 2 : 0, A = a.axis === 'x' ? [a.x0, a.x1] : [a.z0, a.z1], D = a.axis === 'x' ? [a.z0, a.z1] : [a.x0, a.x1];
      const inside = (t) => t.p.every((p) => within(p[al], A[0], A[1]) && within(p[dp], D[0], D[1]) && p[1] > a.baseY - 1e-6);
      head.push(...tris.filter((t) => t.n[1] < -1e-6 && inside(t)));
      mouth.push(...tris.filter((t) => eq(Math.abs(t.n[dp]), 1) && inside(t) && D.some((d) => t.p.every((p) => eq(p[dp], d)))));
      side.push(...tris.filter((t) => eq(Math.abs(t.n[al]), 1) && inside(t) && A.some((s) => t.p.every((p) => eq(p[al], s)))));
    }
    report('face', 'arch: curved head soffit, the wall above a mouth lintel, the side walls of the passage reveal', allAre(head, 5) && allAre(mouth, 6) && allAre(side, 7), `head ${tally(head)}; mouth ${tally(mouth)}; side ${tally(side)}`);
  }
  {
    const sill = [], top = [], jamb = [], back = [];
    for (const a of room.windowApertures) {
      const inBox = (t) => t.p.every((p) => within(p[0], a.x0, a.x1) && within(p[1], a.sill, a.head) && within(p[2], a.z0, a.z1));
      const box = tris.filter(inBox), x = a.across[0] === 1;
      sill.push(...box.filter((t) => eq(t.n[1], 1) && t.p.every((p) => eq(p[1], a.sill))));
      top.push(...box.filter((t) => eq(t.n[1], -1) && t.p.every((p) => eq(p[1], a.head))));
      jamb.push(...box.filter((t) => eq(Math.abs(t.n[x ? 0 : 2]), 1) && (x ? [a.x0, a.x1] : [a.z0, a.z1]).some((s) => t.p.every((p) => eq(p[x ? 0 : 2], s)))));
      if (a.mode === 'niche') { const ax = a.inward[0] !== 0 ? 0 : 2, s = a.inward[ax === 0 ? 0 : 1], at = ax === 0 ? (s === 1 ? a.x1 : a.x0) : (s === 1 ? a.z1 : a.z0); back.push(...box.filter((t) => eq(t.n[ax], -s) && t.p.every((p) => eq(p[ax], at)))); }
    }
    report('face', 'windows and niches: sill and jambs reveal, cavity top soffit, niche back wall', allAre(sill, 7) && allAre(jamb, 7) && allAre(top, 5) && allAre(back, 2), `sill ${tally(sill)}; jamb ${tally(jamb)}; top ${tally(top)}; back ${tally(back)}`);
  }
  {
    const floor = [], top = [], side = [];
    for (const name of rooms) {
      const r = parseRoom(text(name)), all = triangles(buildSurfaces(r, MAT));
      for (const [k, op] of r.openings ?? []) {
        const x = (k % r.w) * r.unit, z = Math.floor(k / r.w) * r.unit;
        const own = all.filter((t) => t.p.every((p) => within(p[0], x, x + r.unit) && within(p[2], z, z + r.unit) && within(p[1], op.sill, op.head)));
        floor.push(...own.filter((t) => eq(t.n[1], 1) && t.p.every((p) => eq(p[1], op.sill))));
        top.push(...own.filter((t) => eq(t.n[1], -1) && t.p.every((p) => eq(p[1], op.head))));
        side.push(...own.filter((t) => (eq(Math.abs(t.n[0]), 1) && [x, x + r.unit].some((v) => t.p.every((p) => eq(p[0], v)))) || (eq(Math.abs(t.n[2]), 1) && [z, z + r.unit].some((v) => t.p.every((p) => eq(p[2], v))))));
      }
    }
    report('face', 'wall openings (=): floor and side faces reveal, ceiling soffit', allAre(floor, 7) && allAre(side, 7) && allAre(top, 5), `floor ${tally(floor)}; side ${tally(side)}; top ${tally(top)}`);
  }
  {
    // classes 8-12: add one component type at a time; the vertices it adds are exactly the vertices of its class, and the earlier mesh stays a prefix
    const TYPES = ['column', 'railing', 'ladder', 'spiralStair', 'prop'];
    const build = (n) => { const j = JSON.parse(text('component-gallery.room.json')); j.objects = j.objects.filter((o) => !TYPES.slice(n).includes(o.type)); return buildSurfaces(parseRoom(JSON.stringify(j)), MAT); };
    const M = [0, 1, 2, 3, 4, 5].map(build), out = [];
    let ok = M[0].cls.every((c) => c < 8);
    TYPES.forEach((type, i) => {
      const a = M[i], b = M[i + 1], from = a.pos.length / 3, added = b.cls.slice(from);
      const prefix = ['pos', 'nor', 'uv', 'col', 'idx', 'cls'].every((k) => a[k].every((v, q) => v === b[k][q]));
      const good = prefix && added.length > 0 && added.every((c) => c === 8 + i) && M[5].cls.filter((c) => c === 8 + i).length === added.length;
      ok = ok && good; out.push(`${type} ${added.length}${good ? '' : ' WRONG'}`);
    });
    report('face', 'classes 8 to 12: each equals the vertices its component adds to the gallery, and nothing else', ok, out.join(', '));
  }
  report('face', 'main.js puts the classes on the room geometry as aFace', fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8').includes("geo.setAttribute('aFace', new THREE.Float32BufferAttribute(surf.cls, 1));"), '');
}
{
  // item 5: dedicated checks for the faces that ramps, window mouths and floor openings add
  { const mat = { floor: [0.5, 0.5, 0.5], wall: [0.5, 0.5, 0.5], ceiling: [0.5, 0.5, 0.5], tileSize: 0.25 };
    const tris = (r) => { const s = buildSurfaces(r, mat), v = (i) => [s.pos[i * 3], s.pos[i * 3 + 1], s.pos[i * 3 + 2]];
      return Array.from({ length: s.idx.length / 3 }, (_, t) => { const i = [s.idx[t * 3], s.idx[t * 3 + 1], s.idx[t * 3 + 2]], p = i.map(v); return { p, c: [0, 1, 2].map((k) => (p[0][k] + p[1][k] + p[2][k]) / 3), n: [s.nor[i[0] * 3], s.nor[i[0] * 3 + 1], s.nor[i[0] * 3 + 2]], cls: s.cls[i[0]] }; }); };
    const rooms = fs.readdirSync(path.join(here, 'rooms')).filter((f) => f.endsWith('.json')).map((f) => parseRoom(fs.readFileSync(path.join(here, 'rooms', f), 'utf8')));
    const sloped = [], flat = [], mouths = [], holes = [], shafts = [];
    for (const r of rooms) {
      const u = r.unit, all = tris(r), cell = (c) => [Math.floor(c[0] / u), Math.floor(c[2] / u)];
      const onRamp = (c) => { const [x, z] = cell(c); return r.ramps.some((m) => x >= m.x0 && x <= m.x1 && z >= m.z0 && z <= m.z1); };
      for (const t of all) if (t.cls === 1) (onRamp(t.c) && t.n[1] > 0.5 ? sloped : flat).push(t);
      for (const a of r.windowApertures) {
        for (const t of all) if (t.p.every((p) => p[0] >= a.x0 - 1e-6 && p[0] <= a.x1 + 1e-6 && p[2] >= a.z0 - 1e-6 && p[2] <= a.z1 + 1e-6 && p[1] >= a.sill - 1e-6 && p[1] <= a.head + 1e-6)) {
          if (Math.abs(t.n[1]) > 0.9 && t.p.every((p) => Math.abs(p[1] - (t.n[1] > 0 ? a.sill : a.head)) < 1e-6)) mouths.push(t.cls === (t.n[1] > 0 ? 7 : 5));
        }
      }
      for (const [k, o] of r.floorOpeningCells) {
        const x = (k % r.w) * u, z = Math.floor(k / r.w) * u, bottom = o.bottomY ?? 0;
        const own = all.filter((t) => t.p.every((p) => p[0] >= x - 1e-6 && p[0] <= x + u + 1e-6 && p[2] >= z - 1e-6 && p[2] <= z + u + 1e-6 && p[1] <= o.floorY + 1e-6 && p[1] >= bottom - 1e-6));
        // vertical faces on the edge of the cell that look into it (the faces of the neighbouring cells' floor lie outside the heights)
        const sides = own.filter((t) => Math.abs(t.n[1]) < 0.1 && t.n[0] * (x + u / 2 - t.c[0]) + t.n[2] * (z + u / 2 - t.c[2]) > 0 && t.c[1] < o.floorY - 1e-6);
        if (o.bottomY === undefined) holes.push(...sides.map((t) => t.cls === 7));
        else shafts.push(...sides.map((t) => t.cls === 2), ...own.filter((t) => t.n[1] > 0.9 && Math.abs(t.c[1] - bottom) < 1e-6).map((t) => t.cls === 0));
      }
    }
    report('face', 'ramp floors are class ramp, and nothing else is', sloped.length > 0 && flat.length === 0, `${sloped.length} ramp, ${flat.length} elsewhere`);
    report('face', 'window openings: the sill is reveal, the head soffit', mouths.length > 0 && mouths.every(Boolean), `${mouths.filter(Boolean).length}/${mouths.length}`);
    report('face', 'floor openings: a bottomless hole has reveal walls; a shaft has wall sides and a floor bottom', holes.length > 0 && holes.every(Boolean) && shafts.length > 0 && shafts.every(Boolean), `hole ${holes.filter(Boolean).length}/${holes.length}; shaft ${shafts.filter(Boolean).length}/${shafts.length}`);
  }
}
// the frame time step is never negative (a stale first time stamp froze walking for as long as the load took)
report('walk', 'main.js clamps the frame time step to zero or more', /const dt = Math\.max\(0, Math\.min\(0\.1, \(now - last\) \/ 1000\)\)/.test(fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8')), '');
// item 28: layer views
{
  const VIEWS = ['final', 'faces', 'surface', 'direct', 'indirect', 'no-water', 'no-fog', 'no-finish'];
  const { FACE_COLORS, patchLayerView, surfaceView } = await import('./js/layer-views.js');
  const { DIAGNOSTICS, PARAMS, checkValue } = await import('./js/params.js');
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
  const m = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
  report('view', 'main.js: the shader patch runs, the cache key names a surface view, and neither rooms nor components import the module', m.includes('patchLayerView(sh, view);') && m.includes("${surfaceView(view) ? `|layer:${view}` : ''}") && ['room.js', 'geometry.js'].every((n) => !fs.readFileSync(path.join(here, 'js', n), 'utf8').includes('layer-views')), '');
}
// item 33 (room format 2): ports and footprint
{
  const { portsMatch, waterLevelAt } = await import('./js/room.js');
  const make = (edit) => {
    const r = { id: 'ports', format: 2, ceiling: 3, waterLevel: 0.3, floorStep: 0.15,
      grids: { plan: ['########', '#......#', '#......#', '#......#', '########'], floor: ['00000000', '00000000', '00000333', '00000333', '00000000'] },
      objects: [{ type: 'camera', name: 'main', pos: [2, 1.6, 2], look: [4, 1.6, 2] }, { type: 'sun', dir: [0.4, -0.8, 0.3] },
        { type: 'port', name: 'west', wall: 'W', from: 1, to: 3, height: 2.2 }, { type: 'port', name: 'south', wall: 'S', from: 2, to: 4, height: 2.2 }, { type: 'port', name: 'east', wall: 'E', from: 2, to: 4, height: 2.2 }] };
    if (edit) edit(r);
    return JSON.stringify(r);
  };
  const msg = (edit) => { try { parseRoom(make(edit)); return ''; } catch (e) { return e.message; } };
  let r = null, err = '';
  try { r = parseRoom(make()); } catch (e) { err = e.message; }
  const [wp, sp, ep] = r ? r.ports : [{}, {}, {}];
  report('port', 'a port carves its cells with its height, and gives centre, width, outward direction, floor and water level', !!r && r.plan[1][0] === '.' && r.plan[2][0] === '.' && r.plan[3][0] === '#' && r.doorHeights.get(8) === 2.2 && JSON.stringify([wp.centre, wp.width, wp.dir, wp.floor, wp.water]) === '[[0,2],2,[-1,0],0,0.3]' && JSON.stringify([sp.centre, sp.dir, sp.floor, sp.water]) === '[[3,5],[0,1],0,0.3]' && JSON.stringify([ep.centre, ep.dir, ep.water]) === '[[8,3],[1,0],null]' && Math.abs(ep.floor - 0.45) < 1e-9, err);
  report('port', 'footprint: the outer rectangle in metres and every outer wall cell of the file, ports included', !!r && r.footprint.x1 === 8 && r.footprint.z1 === 5 && r.footprint.walls.length === 22 && r.footprint.walls.includes(8), r ? `${r.footprint.walls.length} cells` : '');
  report('port', 'water level at a point: dry above the water, none in a wall or outside', !!r && waterLevelAt(r, 1.5, 1.5) === 0.3 && waterLevelAt(r, 5.5, 2.5) === -Infinity && waterLevelAt(r, 3.5, 0.5) === -Infinity && waterLevelAt(r, -1, 1) === -Infinity, '');
  const port = (i, k, v) => (x) => { x.objects[2 + i][k] = v; };
  const cases = [['needs format 2', (x) => { delete x.format; }], ['format 1 stated', (x) => { x.format = 1; }, 'needs format 2'], ['format 3', (x) => { x.format = 3; }, '1 or 2'],
    ['corner', port(0, 'from', 0), 'between the corners'], ['past the wall', port(0, 'to', 5), 'between the corners'], ['empty', port(0, 'to', 1), 'between the corners'],
    ['not wall inside', (x) => { x.grids.plan[2] = '##.....#'; }, 'not plain flat floor'], ['uneven floor', (x) => { x.grids.floor[2] = '03000333'; }, 'one floor height'], ['twice the name', port(1, 'name', 'west'), 'used twice'],
    ['above the ceiling', port(0, 'height', 3.1)], ['ramp inside', (x) => { x.objects.push({ type: 'ramp', x: [1, 2], z: [1, 2], dir: 'E', from: 0, to: 0.15 }); }, 'not plain flat floor'], ['two ports, one cell', (x) => { x.objects.push({ type: 'port', name: 'again', wall: 'W', from: 1, to: 2, height: 2 }); }, 'not outer wall']];
  const bad = cases.filter(([n, edit, needle = n]) => !msg(edit).includes(needle));
  report('port', 'format 2 is required, and a port outside the corners, over a bad inside cell, an uneven floor, a used name or a used cell is an error', bad.length === 0, bad.map(([n]) => n).join(', '));
  const a = { width: 2, height: 2.2, floor: 0, dir: [-1, 0], wall: 'W', water: 0.3 }, b = { ...a, dir: [1, 0], wall: 'E' };
  const miss = [['width', { width: 2.02 }], ['height', { height: 2.5 }], ['floor', { floor: 0.15 }], ['face each other', { dir: [0, 1] }], ['water', { water: null }], ['water', { water: 1.1 }]].filter(([needle, d]) => { const m = portsMatch(a, { ...b, ...d }); return m.ok || m.reasons.length !== 1 || !m.reasons[0].includes(needle); });
  report('port', 'portsMatch: a facing pair joins (1 cm tolerance, or both dry); each mismatch gives its own reason', portsMatch(a, b).ok && portsMatch(a, { ...b, width: 2.01 }).ok && portsMatch({ ...a, water: null }, { ...b, water: null }).ok && miss.length === 0, miss.map(([n]) => n).join(', '));
  const world = (await import('./js/move/world.js')).createWorld(r);
  const mesh = buildSurfaces(r, { tileSize: 0.25, wall: [1, 1, 1], ceiling: [1, 1, 1], floor: [1, 1, 1] });
  const slope = (dir, from, to) => { const s = parseRoom(make((x) => { x.waterLevel = 0.5; x.objects = x.objects.filter((o) => o.type !== 'port'); x.objects.push({ type: 'ramp', x: [2, 3], z: [1, 2], dir, from, to }); })); return [2, 3].map((cx) => waterLevelAt(s, cx + 0.5, 1.5) === 0.5); };
  report('port', 'a ramp cell is wet only when its own lower edge is under the water (both slope directions)', JSON.stringify([slope('E', 0, 2), slope('E', 2, 0), slope('W', 0, 2)]) === '[[true,false],[false,true],[false,true]]', '');
  const over = parseRoom(make((x) => { x.waterLevel = 0.5; x.objects = x.objects.filter((o) => o.type !== 'port'); x.objects.push({ type: 'ramp', x: [2, 3], z: [1, 2], dir: 'E', from: 1, to: 2 }, { type: 'ramp', x: [2, 3], z: [1, 2], dir: 'E', from: 0, to: 0.4 }); }));
  report('port', 'where ramps overlap the water level follows the later one, as the floor does', waterLevelAt(over, 2.5, 1.5) === 0.5, '');
  report('port', 'portsMatch: water levels 9 mm apart do not join', !portsMatch(a, { ...b, water: 0.309 }).ok, '');
  report('port', 'a port room builds finite surfaces and the world answers at the mouth', mesh.pos.every(Number.isFinite) && Number.isFinite(world.groundHeight(0.1, 1.5)), `${mesh.pos.length / 3} vertices`);
}
// item 25 (first part): lamps in the room file
{
  const { mergeLamps, MAX_LAMPS } = await import('./js/kit/lamp-math.js');
  const { joinRooms } = await import('./js/join-rooms.js');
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
  const mainSrc = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
  const calls = mainSrc.match(/lampSamples\([^),]*/g) || [];
  report('lamp', 'main.js lights only with the lamps that light (at the preset gain, split for method 1), and marks them all', calls.length === 7 && calls.every((c) => /^lampSamples\((litNow|split\.(shadowed|perVertex))$/.test(c)) && mainSrc.includes('effectiveLamps(lightingLamps, light.lampGain)') && mainSrc.includes('lampMarks(lamps)') && mainSrc.includes('lamps.filter((l) => l.lights)'), calls.join(' '));
  const gallery = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'lamp-gallery.room.json'), 'utf8'));
  report('lamp', 'the show room has two panels that light and one red dot that does not', gallery.lamps.filter((l) => l.lights && l.type === 'rect').length === 2 && gallery.lamps.filter((l) => !l.lights).length === 1, '');
}

// item 40: colour variation per tile
{
  const { checkPreset } = await import('./js/params.js');
  const src = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'finish-demo.room.json'), 'utf8'));
  const mat = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'finish-demo.json'), 'utf8'));
  const tileF = { colour: [0.5, 0.5, 0.5], tileSize: 0.2, groutWidth: 0.01, groutColour: [1, 1, 1] };
  const ok = (f) => checkPreset('material', { finishes: { a: f } }).length === 0;
  report('tile', 'tileVariation is 0..1 on a tile finish only', ok({ ...tileF, tileVariation: 0.4 }) && ok({ ...tileF, kind: 'tile', tileVariation: 1 }) && !ok({ ...tileF, tileVariation: 1.01 }) && !ok({ ...tileF, tileVariation: -0.01 }) && !ok({ ...tileF, tileVariation: '0.4' }) && !ok({ kind: 'metal', colour: [1, 1, 1], roughness: 0.4, tileVariation: 0.4 }), '');
  const withPool = (v) => ({ ...mat, finishes: { ...mat.finishes, pool: { ...mat.finishes.pool, ...(v === undefined ? null : { tileVariation: v }) } } });
  const room = () => { const r = JSON.parse(JSON.stringify(src)); r.objects.push({ type: 'column', shape: 'round', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 }, { type: 'finish', x: [1, 2], z: [5, 6], classes: ['column'], name: 'pool' }); return parseRoom(JSON.stringify(r)); };
  const absent = buildSurfaces(room(), withPool()), zero = buildSurfaces(room(), withPool(0)), on = buildSurfaces(room(), withPool(0.4));
  report('tile', 'absent or 0: no variation arrays and the same mesh', !absent.tileVar && !zero.tileVar && ['pos', 'uv', 'col', 'idx'].every((k) => JSON.stringify(absent[k]) === JSON.stringify(zero[k])), '');
  const n = on.pos.length / 3;
  report('tile', 'on: one variation and one seed per vertex, only the varied finish has a value', on.tileVar?.length === n && on.tileSeed?.length === n && on.idx.length === absent.idx.length && on.finish.every((f, i) => on.tileVar[i] === (f === 'pool' ? 0.4 : 0)) && on.tileSeed.every((s) => Number.isInteger(s) && s >= 0 && s <= 0xffffff), `${n} vertices`);
  const planes = new Map();
  let column = 0, columnSeeded = 0;
  for (let t = 0; t < on.idx.length; t += 3) {
    const v = [on.idx[t], on.idx[t + 1], on.idx[t + 2]];
    if (on.finish[v[0]] !== 'pool') continue;
    if (on.cls[v[0]] === FACE.column) { column++; if (v.some((i) => on.tileSeed[i] !== 0 && Math.abs(on.nor[3 * i + 1]) < 0.5)) columnSeeded++; continue; }
    for (let a = 0; a < 3; a++) {
      if (Math.abs(on.nor[3 * v[0] + a]) < 0.999) continue;
      const key = `${a}:${on.pos[3 * v[0] + a].toFixed(4)}`;
      if (!planes.has(key)) planes.set(key, new Set());
      v.forEach((i) => planes.get(key).add(on.tileSeed[i]));
    }
  }
  const seeds = [...planes.values()];
  report('tile', 'one seed per plane, and different planes of the pool get different seeds', seeds.length >= 5 && seeds.every((s) => s.size === 1) && new Set(seeds.map((s) => [...s][0])).size === seeds.length, `${seeds.length} planes`);
  report('tile', 'a round column keeps seed 0', column > 0 && columnSeeded === 0, `${column} triangles`);
  const plain = JSON.parse(JSON.stringify(src)); delete plain.format; plain.objects = plain.objects.filter((o) => !['finish', 'band', 'rim'].includes(o.type));
  plain.objects.push({ type: 'column', shape: 'square', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 });
  const s1 = buildSurfaces(parseRoom(JSON.stringify(plain)), { ...mat, componentFinish: { column: 'big' }, finishes: { big: { ...tileF, tileVariation: 0.5 } } });
  report('tile', 'a format 1 room with a component tile finish gets no variation', !!s1.grout && s1.finish.includes('big') && !s1.tileVar, '');
}

// item 16: wall paths (slanted, curved and ring walls, rounded wall ends)
{
  const { preparePath, pathContact, footprintContains, segmentArc } = await import('./js/wall-path.js');
  const N = 20, mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 0.5 };
  const mk = (objs, tweak) => {
    const plan = [], floor = [];
    for (let z = 0; z < N; z++) { plan.push(z === 0 || z === N - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('0'.repeat(N)); }
    const j = { id: 'path-test', format: 2, unit: 0.5, ceiling: 4, waterLevel: 0, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.5, -1, 0.3] }, { type: 'camera', name: 'main', pos: [0.8, 1.6, 0.8], look: [5, 1.6, 5] }, ...objs] };
    if (tweak) tweak(j);
    return j;
  };
  const load = (objs, tweak) => { try { return { room: parseRoom(JSON.stringify(mk(objs, tweak))) }; } catch (e) { return { msg: e.message }; } };
  const SL = { type: 'wallPath', points: [[2, 2], [7, 6]], thickness: 0.3, height: 2.5 }; // slanted, flat ends
  const ARC = { type: 'wallPath', points: [[2, 8], [6, 8]], bulge: [Math.tan(Math.PI / 8)], thickness: 0.3, caps: 'round' }; // a quarter arc turning left, so it bulges toward +z
  const RING = { type: 'wallPath', points: [[4, 5], [6, 5], [4, 5]], bulge: [1, 1], thickness: 0.25 }; // a ring of radius 1 round (5, 5)
  const bad = (name, objs, needle, tweak) => { const { msg } = load(objs, tweak); report('wallPath', `${name} is rejected, naming ${needle}`, !!msg && msg.includes('room "path-test"') && msg.includes('(wallPath)') && msg.includes(needle), msg || 'LOADED'); };

  const a = segmentArc([0, 0], [2, 0], 1);
  report('wallPath', 'maths: bulge 1 from (0,0) to (2,0) is a half circle of radius 1 round (1,0) whose middle is at z +1 (a path turning left all along bulges to the right of its chord; left of +x is -z seen from above)', near(a.r, 1, 1e-12) && near(a.c[0], 1, 1e-12) && near(a.c[1], 0, 1e-12) && near(Math.abs(a.sweep), Math.PI, 1e-12) && near(1 + Math.cos(a.a0 + a.sweep / 2), 1, 1e-12) && near(Math.sin(a.a0 + a.sweep / 2), 1, 1e-12), JSON.stringify(a));
  const { room, msg } = load([SL, ARC]);
  report('wallPath', 'a room with a slanted wall and a round-ended arc loads; the slanted wall has flat caps, height 2.5 from floor 0, the arc reaches the ceiling', !!room && room.wallPaths.length === 2 && room.wallPaths[0].caps === 'flat' && room.wallPaths[0].topY === 2.5 && room.wallPaths[1].topY === 4 && !room.wallPaths[0].closed, msg || 'loads');
  const rr = load([RING]).room;
  report('wallPath', 'a path whose last point is its first is a closed ring', !!rr && rr.wallPaths[0].closed, rr ? '' : 'did not load');
  bad('a point outside the plan', [{ ...SL, points: [[2, 2], [12, 6]] }], 'outside the plan');
  bad('a wall that reaches past the plan edge', [{ ...SL, points: [[0.1, 2], [3, 2]], caps: 'round' }], 'reaches outside the plan');
  bad('a bulge list of the wrong length', [{ ...SL, bulge: [0, 0] }], 'one number per segment');
  bad('a bulge over 1', [{ ...SL, bulge: [1.5] }], 'from -1 to 1');
  bad('caps on a closed ring', [{ ...RING, caps: 'round' }], 'has no ends');
  bad('an arc tighter than half the thickness', [{ ...SL, points: [[3, 3], [3.2, 3]], bulge: [1], thickness: 0.3 }], 'too tight');
  bad('a joint turning by more than 150 degrees', [{ ...SL, points: [[2, 2], [6, 2], [2, 2.1]] }], 'turns by');
  bad('a wall on a plan wall cell', [{ ...SL, points: [[2, 2], [7, 6]] }], 'not floor', (j) => { j.grids.plan[4] = j.grids.plan[4].slice(0, 5) + '#' + j.grids.plan[4].slice(6); });
  bad('a wall on floor of two heights', [SL], 'two heights', (j) => { j.grids.floor = j.grids.floor.map((r, z) => (z < 8 ? '1'.repeat(N) : r)); });
  bad('a wall over a camera', [SL], 'camera "main" is inside the wall', (j) => { j.objects[1].pos = [4.5, 1.6, 4]; });
  bad('a top above the ceiling', [{ ...SL, height: 5 }], 'above the ceiling');

  // the solid and the body: the same footprint
  const solid = makeSolid(room), world = createWorld(room), P0 = room.wallPaths[0].prep, R0 = rr.wallPaths[0].prep;
  const across = (t, off) => { const d = [5 / Math.hypot(5, 4), 4 / Math.hypot(5, 4)], p = [2 + 5 * t, 2 + 4 * t]; return [p[0] + d[1] * off, p[1] - d[0] * off]; }; // a point off the slanted centre line (left = (dz, -dx))
  const s = (t, off, y) => { const [x, z] = across(t, off); return solid(x, y, z); };
  report('wallPath', 'solid: the slanted wall is solid at its centre line and 0.14 m to each side, free at 0.16 m, above its top (2.51) and past its flat end', s(0.5, 0, 1) && s(0.5, 0.14, 1) && s(0.5, -0.14, 1) && !s(0.5, 0.16, 1) && !s(0.5, -0.16, 1) && !s(0.5, 0, 2.51) && !s(1.02, 0, 1), 'probes');
  const rs = makeSolid(rr), ry = (x, z) => rs(x, 1, z);
  report('wallPath', 'solid: the ring is solid at radius 1 and 1 +- 0.1 all round (its faces are chords 0.25 m long: 0.008 m of sag), free in its middle and at radius 1.14 and 0.86', [0, 1, 2, 3, 4, 5].every((k) => { const t = (k * Math.PI) / 3 + 0.1, c = Math.cos(t), si = Math.sin(t); return ry(5 + c, 5 + si) && ry(5 + 1.1 * c, 5 + 1.1 * si) && ry(5 + 0.9 * c, 5 + 0.9 * si) && !ry(5 + 1.14 * c, 5 + 1.14 * si) && !ry(5 + 0.86 * c, 5 + 0.86 * si); }) && !ry(5, 5), 'probes');

  // walking: a body pushed toward a wall never crosses it, and slides along it
  const walk = (wd, from, dir, steps, stepLen = 0.08, r = 0.3) => { let [x, z] = from; for (let k = 0; k < steps; k++) { const q = wd.resolve(x + dir[0] * stepLen, z + dir[1] * stepLen, 0, r, 0.35, 1.6); x = q.x; z = q.z; } return [x, z]; };
  const side = (p) => { const d = [5, 4]; return Math.sign((p[0] - 2) * d[1] - (p[1] - 2) * d[0]); };
  const n = [4 / Math.hypot(5, 4), -5 / Math.hypot(5, 4)]; // left of the slanted wall; a body on its right side walks along n to reach it
  const startR = across(0.5, -1), endR = walk(world, startR, n, 60);
  report('wallPath', 'collision: walking straight at the slanted wall 60 steps of 0.08 m stops the body on its own side, about radius + 0.15 m from the centre line', side(endR) === side(startR) && near(Math.abs((endR[0] - 2) * n[0] + (endR[1] - 2) * n[1]), 0.45, 0.02), JSON.stringify(endR));
  const along = walk(world, across(0.3, -0.45), [5 / Math.hypot(5, 4) + n[0] * 0.5, 4 / Math.hypot(5, 4) + n[1] * 0.5], 20);
  report('wallPath', 'collision: pressing into the slanted wall while walking along it slides along it (moves over 0.8 m, stays on its side)', side(along) === side(startR) && Math.hypot(along[0] - across(0.3, -0.45)[0], along[1] - across(0.3, -0.45)[1]) > 0.8, JSON.stringify(along));
  const rw = createWorld(rr), inside = walk(rw, [5, 5], [1, 0.3], 80), outside = walk(rw, [8, 5.2], [-1, 0], 80);
  report('wallPath', 'collision: a body inside the ring stays inside (radius under 1 - 0.125 - 0.3), one outside stays outside', Math.hypot(inside[0] - 5, inside[1] - 5) <= 0.575 + 1e-6 && Math.hypot(outside[0] - 5, outside[1] - 5) >= 1.425 - 1e-6, JSON.stringify([inside, outside]));
  const ar = room.wallPaths[1], ac = segmentArc([2, 8], [6, 8], ar.bulge[0]), aMid = ac.a0 + ac.sweep / 2, inward = [ac.c[0] + (ac.r - 1) * Math.cos(aMid), ac.c[1] + (ac.r - 1) * Math.sin(aMid)];
  const toArc = walk(world, inward, [Math.cos(aMid), Math.sin(aMid)], 60);
  report('wallPath', 'collision: walking out from the arc centre stops at radius r - 0.15 - 0.3 (the inner face)', near(Math.hypot(toArc[0] - ac.c[0], toArc[1] - ac.c[1]), ac.r - 0.45, 0.02), `${Math.hypot(toArc[0] - ac.c[0], toArc[1] - ac.c[1])} vs ${ac.r - 0.45}`);
  const capC = [6, 8], pastCap = walk(world, [6.6, 7.0], [0, 1], 40);
  report('wallPath', 'collision: a body walking past the round end is pushed round it, never nearer than radius + 0.15 m to the end point', Math.hypot(pastCap[0] - capC[0], pastCap[1] - capC[1]) >= 0.45 - 0.01 && pastCap[1] > 8.5, JSON.stringify(pastCap));
  report('wallPath', 'collision: the top of a low wall: a body standing above it (feet 2.6) is not stopped; the free-standing query with a body height ignores it', world.blocked(across(0.5, 0)[0], across(0.5, 0)[1], 2.6, 0.3, 0.35, 1.6) === false && world.blocked(across(0.5, 0)[0], across(0.5, 0)[1], 0, 0.3, 0.35, 1.6) === true, 'probes');
  report('wallPath', 'pathContact: a circle exactly touching the footprint edge from outside is no contact', pathContact(P0, ...across(0.5, -0.45), 0.3) === null || pathContact(P0, ...across(0.5, -0.45), 0.3).push < 1e-9, 'probe');

  // the mesh
  const m = buildSurfaces(room, mat), mr = buildSurfaces(rr, mat), bad3 = (q) => q.pos.some((v) => !Number.isFinite(v)) || q.nor.some((v) => !Number.isFinite(v));
  report('wallPath', 'mesh: every vertex and normal is finite', !bad3(m) && !bad3(mr), 'mesh');
  const ringVerts = []; for (let k = 0; k < mr.pos.length / 3; k++) if (mr.cls[k] === FACE.wall && Math.hypot(mr.pos[3 * k] - 5, mr.pos[3 * k + 2] - 5) < 1.5) ringVerts.push(Math.hypot(mr.pos[3 * k] - 5, mr.pos[3 * k + 2] - 5));
  report('wallPath', 'mesh: the ring sides lie on radius 1 +- 0.125 (within 0.002 m: the mitre of 0.25 m samples) and both faces are there', ringVerts.length > 0 && ringVerts.every((r) => near(r, 1.125, 0.002) || near(r, 0.875, 0.002)) && ringVerts.some((r) => r > 1) && ringVerts.some((r) => r < 1), `${ringVerts.length} vertices, ${Math.min(...ringVerts)}..${Math.max(...ringVerts)}`);
  const tops = []; for (let k = 0; k < m.pos.length / 3; k++) if (near(m.pos[3 * k + 1], 2.5, 1e-9) && m.nor[3 * k + 1] > 0.99) tops.push(k);
  report('wallPath', 'mesh: the 2.5 m slanted wall has an up-facing top at 2.5; the arc that reaches the ceiling has none', tops.length > 0 && tops.every((k) => m.cls[k] === FACE.floor) && ![...Array(m.pos.length / 3).keys()].some((k) => m.nor[3 * k + 1] > 0.99 && m.pos[3 * k + 1] > 2.6), `${tops.length} top vertices`);
  let outward = true; for (let k = 0; k < mr.pos.length / 3; k++) { if (mr.cls[k] !== FACE.wall) continue; const x = mr.pos[3 * k] - 5, z = mr.pos[3 * k + 2] - 5, r = Math.hypot(x, z); if (r > 1.5) continue; const d = (x * mr.nor[3 * k] + z * mr.nor[3 * k + 2]) / r; if (r > 1 ? d < 0.95 : d > -0.95) outward = false; }
  report('wallPath', 'mesh: ring normals point away from the wall (outward on the outer face, inward on the inner face)', outward, 'normals');

  // review findings (ChatGPT c2c_i16): bad shapes are refused, odd numbers end quickly, a small ring has a real face, a centre on the edge collides
  bad('a path that crosses itself (two 135 degree turns)', [{ type: 'wallPath', points: [[2, 2], [6, 6], [2, 6], [6, 2]], thickness: 0.3, height: 2 }], 'crosses or touches itself');
  bad('a right angle too tight for a 1.5 m wall (the inner face folds back)', [{ type: 'wallPath', points: [[2, 2], [4, 2], [4, 4]], thickness: 1.5 }], 'folds back');
  { const t0 = Date.now(), r1 = load([{ type: 'wallPath', points: [[2, 2], [6, 2]], bulge: [1e-320], thickness: 0.3 }]), r2 = load([{ type: 'wallPath', points: [[2, 2], [6, 2]], thickness: 1e12, caps: 'round' }]), r3 = load([{ type: 'wallPath', points: [[2, 2], [6, 2]], bulge: [1e-9], thickness: 0.3 }]);
    report('wallPath', 'a bulge of 1e-320 or 1e-9 loads as a straight wall and a thickness of 1e12 m is refused, all within 2 s', !!r1.room && !r1.room.wallPaths[0].prep.o.line.some((q) => !Number.isFinite(q.p[0])) && r1.room.wallPaths[0].prep.o.line.length === 9 && !!r3.room && !!r2.msg && r2.msg.includes('does not fit in the plan') && Date.now() - t0 < 2000, `${Date.now() - t0} ms; ${r1.msg ?? ''} ${r2.msg ?? 'LOADED'}`); }
  bad('a path too long to sample', [{ type: 'wallPath', points: Array.from({ length: 200 }, (_, k) => [2 + (k % 2) * 5, 2 + k * 0.03]), bulge: Array(199).fill(1), thickness: 0.01 }], 'samples (at most 4096)');
  { const sr = load([{ type: 'wallPath', points: [[4, 5], [4.125, 5], [4, 5]], bulge: [1, 1], thickness: 0.025, height: 2 }]), sn = load([{ type: 'wallPath', points: [[4, 5], [4.125, 5], [4, 5]], bulge: [-1, -1], thickness: 0.025, height: 2 }]);
    const ok2 = (r, sgn) => { if (!r.room) return false; const pp = r.room.wallPaths[0].prep, sol = makeSolid(r.room), c = [4.0625, 5], mid = pp.o.line.length; const ms = buildSurfaces(r.room, mat); return mid >= 16 && pp.loops.every((l) => l.length >= 16) && sol(c[0], 1, c[1] + sgn * 0.0625) && !sol(c[0], 1, c[1]) && !ms.nor.some((v) => !Number.isFinite(v)); };
    report('wallPath', 'a ring of radius 0.0625 has 16 samples per face, is solid on its wall and free in its middle, the same turned the other way too', ok2(sr, 1) && ok2(sn, -1), `${sr.msg ?? ''} ${sn.msg ?? ''}`); }
  { const st = preparePath({ points: [[2, 2], [6, 2]], bulge: [0], thickness: 0.5, caps: 'flat', closed: false }), c = pathContact(st, 4, 1.75, 0.3), c2 = pathContact(st, 4, 2.25, 0.3), c3 = pathContact(R0, 5, 5 + 0.875, 0.3), c4 = pathContact(st, 2, 1.75, 0.3);
    report('wallPath', 'a centre exactly on a face is pushed out by the radius along that face normal: both sides of a straight wall, the inner face of a ring (toward its middle), a flat end corner', !!c && near(c.nz, -1, 1e-9) && near(c.push, 0.3, 1e-9) && !!c2 && near(c2.nz, 1, 1e-9) && !!c3 && c3.nz < -0.99 && !!c4 && c4.push === 0.3, JSON.stringify([c, c2, c3, c4]));
    const wsl = createWorld(load([{ type: 'wallPath', points: [[2, 2], [6, 2]], thickness: 0.5, height: 2 }]).room);
    const q = wsl.resolve(4, 1.75, 0, 0.3, 0.35, 1.6);
    report('wallPath', 'blocked and resolve agree for a centre on the face: blocked, and resolve moves it to 0.3 m off the face', wsl.blocked(4, 1.75, 0, 0.3, 0.35, 1.6) === true && near(q.z, 1.45, 1e-6) && wsl.blocked(q.x, q.z, 0, 0.3, 0.35, 1.6) === false, JSON.stringify(q)); }

  for (const pts of [[[2, 4], [4, 4], [4, 2]], [[4, 2], [4, 4], [2, 4]]]) { // review R4.1: a centre on an inner corner goes into the free corner, either walking order
    const wc = createWorld(load([{ type: 'wallPath', points: pts, thickness: 0.5, height: 2 }]).room), q = wc.resolve(3.75, 3.75, 0, 0.3, 0.35, 1.6);
    report('wallPath', `a centre on the inner corner of an L (points ${JSON.stringify(pts)}) ends in the free corner, 0.3 m from both faces, and is free there`, q.x <= 3.45 + 1e-6 && q.z <= 3.45 + 1e-6 && q.x > 3.3 && q.z > 3.3 && wc.blocked(q.x, q.z, 0, 0.3, 0.35, 1.6) === false, JSON.stringify(q));
  }

  // the evidence room and the join
  const demo = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'wall-paths.room.json'), 'utf8'));
  report('wallPath', 'the evidence room wall-paths loads with 8 wall paths, a dry and a wet copy of each (floor 0.6 and 0)', demo.wallPaths.length === 8 && demo.wallPaths.slice(0, 4).every((p) => p.baseY === 0.6) && demo.wallPaths.slice(4).every((p) => p.baseY === 0), 'room');
}

// item 36: gloss on tiled surfaces (bright rectangles reflected by glazed tiles)
{
  const { checkPreset, fillDefaults } = await import('./js/params.js');
  const { glossRects, glossPatch, GLOSS_LOW } = await import('./js/kit/gloss.js');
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
  const mainSrc = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
  report('gloss', 'main.js adds the gloss code only when a vertex has gloss and there is a rectangle', mainSrc.includes('surf.gloss?.some((g) => g > 0) ? glossRects(') && mainSrc.includes('if (rects.length) glossPatch(sh, rects,') && mainSrc.includes('|gloss:${rects.length}:${quality}'), '');
}

// item 3 (room format 2): material per surface
{
  const { FACE_NAMES } = await import('./js/room.js');
  const { resolveFinishes } = await import('./js/finishes.js');
  const { checkPreset } = await import('./js/params.js');
  report('surface', 'room.js lists the face class names in the order of FACE', JSON.stringify(FACE_NAMES) === JSON.stringify(Object.keys(FACE)), '');
  const src = JSON.parse(fs.readFileSync(path.join(here, 'rooms', 'finish-demo.room.json'), 'utf8'));
  const mat = JSON.parse(fs.readFileSync(path.join(here, 'looks', 'material', 'finish-demo.json'), 'utf8'));
  const msg = (edit) => { const r = JSON.parse(JSON.stringify(src)); edit(r); try { parseRoom(JSON.stringify(r)); return ''; } catch (e) { return e.message; } };
  const cases = [['needs format 2', (r) => { delete r.format; }], ['a non-empty list of face classes', (r) => { r.objects[2].classes = ['walls']; }], ['outside the plan', (r) => { r.objects[2].x = [1, 12]; }], ['"from" < "to"', (r) => { r.objects[3].to = 0; }], ['a number above 0', (r) => { r.objects[4].width = 0; }]];
  const bad = cases.filter(([needle, edit]) => !msg(edit).includes(needle));
  report('surface', 'finish, band and rim need format 2; a bad class, range, band or width is an error', bad.length === 0, bad.map(([n]) => n).join(', '));
  report('surface', 'the material preset: finishes are optional and a half-filled one is an error', checkPreset('material', mat).length === 0 && checkPreset('material', { finishes: { base: { colour: [1, 1, 1] } } }).length === 1, checkPreset('material', mat).join('; '));
  const f = resolveFinishes({ tileSize: 0.3, wall: [1, 0, 0], ceiling: [0, 1, 0], floor: [0, 0, 1] });
  report('surface', 'without finishes the old keys fill wall, floor and ceiling, and pool is the floor', f.wall.colour[0] === 1 && f.ceiling.colour[1] === 1 && f.floor.colour[2] === 1 && f.pool === f.floor, '');
  const room3 = parseRoom(JSON.stringify(src));
  const s3 = buildSurfaces(room3, { ...mat, finishes: mat.finishes });
  const tris = [];
  for (let t = 0; t < s3.idx.length; t += 3) {
    const v = [s3.idx[t], s3.idx[t + 1], s3.idx[t + 2]];
    const P = (k) => [0, 1, 2].map((j) => s3.pos[3 * k + j]);
    tris.push({ v, p: v.map(P), c: [0, 1, 2].map((j) => v.reduce((a, k) => a + s3.pos[3 * k + j], 0) / 3), n: [0, 1, 2].map((j) => s3.nor[3 * v[0] + j]), name: s3.finish[v[0]], cls: s3.cls[v[0]] });
  }
  const n = s3.pos.length / 3;
  report('surface', 'every vertex has a finish, grout width and colour; each triangle has one finish and one class; all values finite', s3.finish.length === n && s3.grout.length === n && s3.groutCol.length === 3 * n && s3.uv.length === 2 * n && [s3.pos, s3.uv, s3.col].every((a) => a.every(Number.isFinite)) && tris.every((t) => t.v.every((k) => s3.finish[k] === t.name && s3.cls[k] === t.cls)), `${n} vertices, ${tris.length} triangles`);
  const names = new Set(tris.map((t) => t.name));
  report('surface', 'the demo room shows base, border, accent, pool and the three class finishes', ['base', 'border', 'accent', 'pool', 'wall', 'floor', 'ceiling'].every((x) => names.has(x)), [...names].join(' '));
  const crosses = (t, axis, at) => t.p.some((p) => p[axis] < at - 1e-4) && t.p.some((p) => p[axis] > at + 1e-4);
  const wall = tris.filter((t) => t.cls === FACE.wall || t.cls === FACE.riser);
  report('surface', 'band and water heights cut the triangles: none crosses 1.1 m (band top on the deck) or the water level', !wall.some((t) => crosses(t, 1, 1.1) || crosses(t, 1, 0.45)), '');
  report('surface', 'pool is exactly what lies under the water: no pool triangle above 0.45 m, nothing else below it (band and rim apart)', tris.every((t) => (t.name === 'pool' ? t.c[1] < 0.45 : t.name === 'base' || t.name === 'border' || t.c[1] > 0.45 - 1e-6)), '');
  const rim = tris.filter((t) => t.name === 'border');
  const distPool = (x, z) => Math.hypot(Math.max(3 - x, 0, x - 9), Math.max(3 - z, 0, z - 7));
  report('surface', 'the rim is deck floor within 0.3 m of the pool (corners included), 0.6 m high', rim.length > 0 && rim.every((t) => t.cls === FACE.floor && Math.abs(t.c[1] - 0.6) < 1e-6 && Math.max(Math.max(3 - t.c[0], 0, t.c[0] - 9), Math.max(3 - t.c[2], 0, t.c[2] - 7)) <= 0.3) && rim.some((t) => t.c[0] < 3 && t.c[2] < 3 && distPool(t.c[0], t.c[2]) > 0), `${rim.length} triangles`);
  const area = (t) => { const [a, b, c] = t.p, e = [0, 1, 2].map((j) => b[j] - a[j]), g = [0, 1, 2].map((j) => c[j] - a[j]); return Math.hypot(e[1] * g[2] - e[2] * g[1], e[2] * g[0] - e[0] * g[2], e[0] * g[1] - e[1] * g[0]) / 2; };
  const plain = JSON.parse(JSON.stringify(src)); delete plain.format; plain.objects = plain.objects.filter((o) => !['finish', 'band', 'rim'].includes(o.type));
  const s1 = buildSurfaces(parseRoom(JSON.stringify(plain)), mat);
  let a1 = 0; for (let t = 0; t < s1.idx.length; t += 3) a1 += area({ p: [0, 1, 2].map((i) => [0, 1, 2].map((j) => s1.pos[3 * s1.idx[t + i] + j])) });
  const a2 = tris.reduce((a, t) => a + area(t), 0);
  report('surface', 'cutting keeps the surface area: nothing lost, nothing doubled', Math.abs(a1 - a2) < 1e-3, `${a1.toFixed(3)} ${a2.toFixed(3)}`);
  const build = (edit, m = mat) => { const r = JSON.parse(JSON.stringify(src)); edit(r); return buildSurfaces(parseRoom(JSON.stringify(r)), m); };
  const each = (s, f) => { for (let t = 0; t < s.idx.length; t += 3) { const v = [s.idx[t], s.idx[t + 1], s.idx[t + 2]]; f([0, 1, 2].map((j) => v.reduce((a, k) => a + s.pos[3 * k + j], 0) / 3), s.finish[v[0]], s.cls[v[0]], v); } };
  let far = 0;
  each(build((r) => { r.objects[4].width = 1.5; }), (c, name, cls) => { if (cls === FACE.floor && name === 'border' && c[0] < 3 - 1.2) far++; });
  report('surface', 'a rim wider than one cell reaches the second row of the deck', far > 0, `${far} triangles`);
  const ramp = build((r) => { r.waterLevel = 0; r.objects = r.objects.filter((o) => o.type !== 'rim'); r.grids.floor = r.grids.floor.map((x) => x.replace(/4/g, '0')); r.objects.push({ type: 'ramp', x: [1, 4], z: [1, 2], dir: 'E', from: 0, to: 1.2 }); });
  const wrong = []; let sloped = 0;
  each(ramp, (c, name, cls) => { if (cls !== FACE.wall || c[0] < 1 || c[0] > 5 || Math.abs(c[2] - 1) > 1e-6) return; const h = c[1] - 1.2 * (c[0] - 1) / 4; sloped++; if ((h > 1e-4 && h < 0.5 - 1e-4) !== (name === 'base')) wrong.push(+h.toFixed(3)); });
  report('surface', 'a band follows the ramp: base exactly within 0.5 m above the sloped floor', sloped > 0 && wrong.length === 0, `${sloped} triangles, ${wrong.length} wrong`);
  const col = build((r) => { r.objects.push({ type: 'column', shape: 'round', center: [2, 6], height: 2, baseSize: 0.7, topSize: 0.7 }); r.objects.push({ type: 'finish', x: [1, 2], z: [5, 6], classes: ['column'], name: 'pool' }); });
  let maxU = 0; for (let i = 0; i < col.cls.length; i++) if (col.cls[i] === FACE.column && col.finish[i] === 'pool' && Math.abs(col.nor[3 * i + 1]) < 0.5) maxU = Math.max(maxU, col.uv[2 * i]);
  report('surface', 'a column with another tile size keeps a whole number of tiles around its seam', maxU > 1 && Math.abs(maxU - Math.round(maxU)) < 1e-6, `${maxU}`);
  const walled = build((r) => { r.objects[4].width = 3; r.grids.plan[7] = '##########.#'; r.grids.plan[8] = r.grids.plan[8]; });
  let beyond = 0, near = 0;
  each(walled, (c, name, cls) => { if (cls !== FACE.floor || name !== 'border') return; if (c[2] > 8) beyond++; else near++; });
  report('surface', 'a wide rim does not pass through a wall to the deck behind it', beyond === 0 && near > 0, `${beyond} beyond, ${near} on the pool side`);
  const flat = build((r) => { r.waterLevel = 0; r.grids.floor = r.grids.floor.map((x) => x.replace(/4/g, '0')); r.objects.push({ type: 'ramp', x: [1, 4], z: [1, 2], dir: 'E', from: 0, to: 1.2 }); });
  let onFlat = 0;
  each(flat, (c, name, cls) => { if (cls === FACE.floor && name === 'border' && c[2] > 3.4) onFlat++; });
  report('surface', 'a ramp that rises from the floor makes no rim on the flat floor beside it', onFlat === 0, `${onFlat}`);
  // deck 0.6 m, beside it a ramp rising 0 to 1.2 m along the shared edge: a rim only where the ramp is still lower (x < 3)
  const part = build((r) => { r.waterLevel = 0.45; r.grids.floor = r.grids.floor.map((x) => x.replace(/./g, '4')); r.objects.push({ type: 'ramp', x: [1, 4], z: [1, 2], dir: 'E', from: 0, to: 1.2 }); });
  const xs = []; each(part, (c, name, cls) => { if (cls === FACE.floor && name === 'border' && c[2] > 2.99 && c[2] < 3.31) xs.push(c[0]); });
  report('surface', 'beside a ramp the rim runs only along the part of the edge where the ramp is lower', xs.some((v) => v < 2.9) && xs.every((v) => v < 3.31), `${xs.length} triangles, max x ${Math.max(...xs).toFixed(2)}`);
  const seenWarn = [], keep = console.warn; console.warn = (m) => seenWarn.push(m);
  const unknown = build((r) => { r.objects[3].name = 'no-such-finish'; });
  build((r) => { r.objects[3].name = 'no-such-finish'; });
  console.warn = keep;
  report('surface', 'an unknown finish name falls back to wall, with one warning', !unknown.finish.includes('no-such-finish') && seenWarn.length === 1 && seenWarn[0].includes('no-such-finish'), `${seenWarn.length} warnings`);
  const base = tris.find((t) => t.name === 'accent' && Math.abs(t.n[2]) > 0.5);
  const du = base && (s3.uv[2 * base.v[0]] - base.p[0][0] / 0.6);
  report('surface', 'uv counts tiles of the triangle\'s own finish', !!base && Math.abs(du) < 1e-4 && Math.abs(s3.grout[base.v[0]] - 0.02 / 0.6) < 1e-6, `${du}`);
}
// walking in the joined demo's hall pool (0.6 m deep, a 0.3 m step along its west and east sides), and running
{
  const hall = createWorld(parseRoom(fs.readFileSync(path.join(here, 'rooms', 'join-hall.room.json'), 'utf8')));
  const go = (feel, x, z, yaw, secs, intent) => { let s = initialState(hall, x, z, hall.groundHeight(x, z) + 1.6, yaw, 0); for (let i = 0; i < Math.round(secs / FIXED_DT); i++) s = step(s, intent, feel, hall, FIXED_DT); return s; };
  for (const [name, feel] of feels) {
    if (feel.stepHeight >= 0.3) { // the steps rise 0.3 m, the same as the pool room's stairs; the heavy preset (0.25 m) climbs neither
      const out = [Math.PI / 2, -Math.PI / 2].map((yaw) => go(feel, 3.5, 5.5, yaw, 3, FWD).y);
      report(name, 'a body in the hall pool walks out over the west and the east step', out.every((y) => near(y, 0.6, 1e-6)), out.map((y) => y.toFixed(2)).join(' '));
    }
    const run = go(feel, 1.5, 1.5, -Math.PI / 2, 1, { ...FWD, run: true });
    report(name, 'Shift runs at 1.8 times the walk speed', near(Math.hypot(run.vx, run.vz), 1.8 * feel.walkSpeed, 1e-6), Math.hypot(run.vx, run.vz).toFixed(2));
  }
}
// a key held when the page loses focus is let go (its keyup goes elsewhere)
{
  const { createIntent } = await import('./js/move/intent.js');
  const bus = new EventTarget(), keep = [globalThis.addEventListener, globalThis.removeEventListener];
  globalThis.addEventListener = bus.addEventListener.bind(bus); globalThis.removeEventListener = bus.removeEventListener.bind(bus);
  const intent = createIntent({ addEventListener() {}, removeEventListener() {} });
  intent.enable();
  bus.dispatchEvent(Object.assign(new Event('keydown'), { code: 'KeyW' }));
  const held = intent.read().moveZ;
  bus.dispatchEvent(new Event('blur'));
  report('walk', 'a held key is let go when the page loses focus', held === 1 && intent.read().moveZ === 0, `held ${held}`);
  intent.disable(); [globalThis.addEventListener, globalThis.removeEventListener] = keep;
}
// item 25 (second part): lamp shadows in method 1, panels in the gloss, corner shade in methods 1 and 2, lamp gain
{
  const { splitLamps, effectiveLamps, lampSamples, lampIrradiance, LAMP_SHADOWS, MAX_SHADOW_PIXELS } = await import('./js/kit/lamp-math.js');
  const { buildLocalIndirect } = await import('./js/kit/indirect.js');
  const { buildLightmap, checkHalfRange, LIGHTMAP_FORMS } = await import('./js/kit/lightmap.js');
  const { glossRects, GLOSS_MAX } = await import('./js/kit/gloss.js');
  const { PARAMS, fillDefaults } = await import('./js/params.js');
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

  const parsed = parseRoom(fs.readFileSync(path.join(here, 'rooms', 'light-test-a.room.json'), 'utf8'));
  const mat = { tileSize: 0.3, wall: [0.5, 0.5, 0.5], floor: [0.4, 0.4, 0.4], ceiling: [0.6, 0.6, 0.6], groutWidth: 0.01, groutColor: [0.1, 0.1, 0.1], componentFinish: {}, finishes: {} };
  const surf = buildSurfaces(parsed, mat), solid = makeSolid(parsed);
  const light = fillDefaults('light', JSON.parse(fs.readFileSync(path.join(here, 'looks', 'light', 'light-test-lamps.json'), 'utf8')));
  const lamp = { type: 'point', pos: [2, 2, 2], colour: [1, 1, 1], strength: 6, range: 8 };
  const samples = lampSamples([lamp]);
  const one = buildLocalIndirect(parsed, solid, surf, light, mat, samples, samples), none = buildLocalIndirect(parsed, solid, surf, light, mat, samples);
  const { createSurfaceTracer } = await import('./js/kit/surface-trace.js');
  const tracer = createSurfaceTracer(surf), seen = (p, d, r) => tracer.trace(p, d, r - 1e-3) === null;
  let best = 0;
  for (let v = 1; v < surf.pos.length / 3; v++) if (one.lampDirect[v * 3] > one.lampDirect[best * 3]) best = v;
  const nm = [0, 1, 2].map((k) => surf.nor[best * 3 + k]), want = lampIrradiance([0, 1, 2].map((k) => surf.pos[best * 3 + k] + nm[k] * 1e-3), nm, samples, seen)[0] / Math.PI;
  report('lamp2', 'the per-vertex direct light is the visible lamp irradiance / pi, and is not part of the gathered light', want > 0 && Math.abs(one.lampDirect[best * 3] - want) < 1e-6 && none.lampDirect === null && one.indirect.every((x, i) => x === none.indirect[i]), `${one.lampDirect[best * 3]} ${want}`);
  const other = buildLocalIndirect(parsed, solid, surf, { ...light, bounceGain: light.bounceGain * 2, bounceFalloff: light.bounceFalloff * 2 }, mat, samples, samples);
  report('lamp2', 'bounce gain and half-distance change the gathered light but not the per-vertex direct light', other.lampDirect.every((x, i) => x === one.lampDirect[i]) && other.indirect.some((x, i) => x !== one.indirect[i]), '');
  const plan = buildWaterPlan(parsed, false, waterLevels(parsed)[0]);
  report('lamp2', 'the water gets the same lamp light whatever the split', one.sampleWater(plan).every((x, i) => x === none.sampleWater(plan)[i]), '');

  const form = { ...LIGHTMAP_FORMS.low, rays: 16 };
  const lm = buildLightmap(parsed, solid, surf, light, samples, form, true), plain = buildLightmap(parsed, solid, surf, light, samples, form);
  report('lamp2', 'method 2: the separate lamp texture is below the total everywhere, adds light somewhere, and is made only when asked', plain.direct === null && lm.data.every((x, i) => x === plain.data[i]) && lm.direct.every((x, i) => i % 4 === 3 || x <= lm.data[i] + 1e-5) && lm.direct.some((x, i) => i % 4 !== 3 && x > 0), '');
  const throws = (v) => { try { checkHalfRange([1, v], 'r', 't'); return ''; } catch (e) { return e.message; } };
  report('lamp2', 'a value outside a half float is an error naming the room and the texture, never clamped', throws(65504) === '' && throws(70000).includes('room "r": t') && throws(Infinity) !== '' && throws(NaN) !== '', '');

  const L = (extra) => ({ ...light, skyStrength: 0, lampGloss: false, ...extra }), id = (c) => c;
  const lamps = [rect(1, 0), point(1), { ...rect(1, 1), glow: 0 }, { ...rect(1, 2), lights: false, size: [2, 2] }];
  const off = glossRects(parsed, L(), id, GLOSS_MAX, lamps), on = glossRects(parsed, L({ lampGloss: true }), id, GLOSS_MAX, lamps);
  report('lamp2', 'lampGloss off keeps the list; on with no sky it holds the glowing rect panels only (lit or not), largest first', off.length === 0 && on.length === 2 && on[0].area === 4 && on[1].area === 0.96, `${off.length} ${on.length}`);
  report('lamp2', 'a panel in the list: unit normal from a non-unit dir, half axes, linear colour x glow', on[1].n.join() === '0,-1,0' && Math.abs(Math.hypot(...on[1].a) - 0.6) < 1e-9 && Math.abs(Math.hypot(...on[1].b) - 0.4) < 1e-9 && on[1].L.join() === '2,1,0.5', `${on[1]?.L}`);
  report('lamp2', 'the cap holds for openings and panels together', glossRects(parsed, L({ lampGloss: true, skyStrength: 1 }), id, 1, lamps).length === 1, '');

  const key = (k) => PARAMS.light.find((e) => e.key === k);
  report('lamp2', 'the new light keys and their defaults', key('lampGain').default === 1 && key('lampGain').max === 8 && key('lampShadowSize').default === 512 && key('lampGloss').default === false && key('cornerShade').default === 0 && key('cornerRadius').default === 0.35, '');
  const cs = fs.readFileSync(path.join(here, 'js', 'kit', 'corner-shade.js'), 'utf8'), mj = fs.readFileSync(path.join(here, 'js', 'main.js'), 'utf8');
  report('lamp2', 'corner shade: nothing is made in methods 1 and 2 at 0, and the patch refuses a missing anchor', mj.includes("&& at('indirect') && light.cornerShade > 0") && cs.includes('split(anchor).length !== 2) throw'), '');
}
console.log(`\n${total - fails}/${total} PASS${fails ? `, ${fails} FAIL` : ''}`);
process.exit(fails ? 1 : 0);
