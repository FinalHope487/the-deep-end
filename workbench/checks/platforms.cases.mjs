import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, buildWaterPlan } from '../js/geometry.js';
import { step, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, presets, EAST, WEST, SOUTH, FWD, near, rayHit } from './fixtures.mjs';

export default [
  ['platform', (report) => {
    const feels = presets();
    // 20. platforms and islands (components-plan item 11): one `platform` object lifts a block of floor to an exact height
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
  }],

  ['stairs', (report) => {
    const feels = presets();
    // 21. stairs into water (components-plan item 13): one `stairs` object compiles to platform-style heights, one per tread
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
  }],

  ['spiral', (report) => {
    const feels = presets();
    // 25. spiral stairs (components-plan item 18): parser, solid occupancy, mesh, walking, ground and water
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
  }],
];
