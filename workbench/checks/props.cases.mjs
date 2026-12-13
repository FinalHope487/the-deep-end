import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, buildWaterPlan } from '../js/geometry.js';
import { step, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, presets, EAST, WEST, SOUTH, FWD, near, rayHit } from './fixtures.mjs';

export default [
  ['props', (report) => {
    const feels = presets();
    // 26. small props (components-plan item 20): parser, solid occupancy, mesh, walking, ground and water, the gallery's own props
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
  }],
];
