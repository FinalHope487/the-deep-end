import fs from 'node:fs';
import crypto from 'node:crypto';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, buildWaterPlan, FACE } from '../js/geometry.js';
import { step, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, presets, EAST, WEST, SOUTH, FWD, near, rayHit } from './fixtures.mjs';

export default [
  ['railings', (report) => {
    const feels = presets();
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
  }],

  ['ladders', (report) => {
    const feels = presets();
    // 23. pool ladders (components-plan item 15): parser, descriptors, solid, mesh (rays, area), collision and real walking. It is a shape that blocks; it cannot be climbed.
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
  }],

  ['grab', (report) => {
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
  }],
];
