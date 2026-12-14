import fs from 'node:fs';
import path from 'node:path';
import { parseRoom } from '../js/room.js';
import { makeArchProfile, archHeadAt, archClearSpan } from '../js/door-profile.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, buildWaterPlan } from '../js/geometry.js';
import { computeIndirect, verticalBoundaryCrossing } from '../js/kit/indirect.js';
import { lidTriangles } from '../js/kit/lid.js';
import { step, initialState, FIXED_DT } from '../js/move/mover.js';
import { here, presets, EAST, WEST, SOUTH, FWD, near, rayHit } from './fixtures.mjs';

export default [
  ['windows', (report) => {
    const feels = presets();
    // 18. window rows and niches (components-plan item 9): parser, solid query, mesh (ray probes), real walking. Fixtures are in-memory.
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
  }],

  ['arches', (report) => {
    const feels = presets();
    // 19. arch openings (components-plan item 10): profile maths, parser, solid query, mesh (ray probes), real walking, four sides, raised exit.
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
  }],

  ['vertical', (report) => {
    const feels = presets();
    // 24. ceiling and floor openings (components-plan item 17): parser, mesh, solid, walking, water, light and the shadow lid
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
  }],
  ['sun-box', async (report) => {
    // shadow plan B (user, 2026-12-13): the sun's real shadow camera, as addSun sets it up, holds every open cell and every window cell (grown by one
    // cell), the whole lid also at a low sun, and is smaller than the old sphere round the plan
    const THREE = await import('three'), { addSun } = await import('../js/kit/sun.js'), { loadSheetRoom } = await import('../js/join-rooms.js');
    const read = async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');
    const preset = { sunColor: [1, 1, 1], sunStrength: 1, shadowMapSize: 2048, shadowSoftness: 1 };
    // the lid is checked where it matters, over every open and window cell (at its real offset), not by its merged strips' end points
    const fitOf = (room, mapSize = 2048) => {
      const scene = new THREE.Scene(), light = addSun(scene, room, { ...preset, shadowMapSize: mapSize }), off = light.userData.lid.userData.offset, sh = light.shadow;
      scene.updateMatrixWorld(true); sh.camera.updateProjectionMatrix(); sh.updateMatrices(light);
      const ok = (c) => c >= -1e-6 && c <= 1 + 1e-6, inside = (v) => { const q = v.clone().applyMatrix4(sh.matrix); return ok(q.x) && ok(q.y) && ok(q.z); };
      let cells = 0, cellsOut = 0, wins = 0, lidOut = 0; const p = new THREE.Vector3(), u = room.unit;
      for (let z = 0; z < room.d; z++) for (let x = 0; x < room.w; x++) {
        const win = room.windowCells.has(z * room.w + x); if (room.plan[z][x] === '#' && !win) continue;
        if (win) wins++;
        for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          for (const y of [0, room.ceiling]) { cells++; if (!inside(p.set((x + dx) * u, y, (z + dz) * u))) cellsOut++; }
          if (!inside(p.set((x + dx) * u, room.ceiling, (z + dz) * u).add(off))) lidOut++;
        }
      }
      const side = Math.max(sh.camera.right - sh.camera.left, sh.camera.top - sh.camera.bottom);
      return { cells, cellsOut, wins, lidOut, side, biasM: sh.bias * (sh.camera.far - sh.camera.near) / (side / mapSize) };
    };
    const route = await loadSheetRoom(JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'long-route.json'), 'utf8')), read);
    const r = fitOf(route);
    report('sun-box', 'long-route: every corner of every open and window cell, floor and ceiling, and the lid over them is inside the sun shadow camera', r.cellsOut === 0 && r.wins > 0 && r.lidOut === 0, JSON.stringify(r));
    const sphere = Math.hypot(route.w * route.unit, route.d * route.unit, route.ceiling) + 4; // the old box side: twice the old radius
    report('sun-box', 'long-route: the depth bias is a third of a texel in metres (-0.35 texel)', near(r.biasM, -0.35, 1e-9), r.biasM);
    report('sun-box', 'long-route: the fitted box is smaller than the old sphere (smaller texels)', r.side < 0.8 * sphere, `${r.side.toFixed(1)} m vs ${sphere.toFixed(1)} m`);
    route.sources.find((s) => s.type === 'sun').dir = [0.95, -0.06, 0.3];
    const low = fitOf(route);
    report('sun-box', 'long-route, a sun 3.4 degrees up: the lid over the room, moved far along the sun ray, is still inside the camera', low.lidOut === 0 && low.cellsOut === 0, JSON.stringify(low));
    const wide = parseRoom(JSON.stringify({ id: 'wide-test', unit: 1, ceiling: 4, grids: { plan: Array.from({ length: 5 }, (_, z) => (z === 0 || z === 4 ? '#'.repeat(602) : '#' + '.'.repeat(600) + '#')) }, objects: [{ type: 'sun', dir: [0, -1, 0] }, { type: 'camera', name: 'main', pos: [1.5, 1.6, 1.5], look: [2.5, 1.6, 2.5] }] }));
    const w = fitOf(wide, 512);
    report('sun-box', 'a 600 m room, no ceiling openings, the sun straight down, a 512 map: the lid (lifted ~3 m) is inside the camera', w.lidOut === 0 && w.cellsOut === 0, JSON.stringify(w));
    const gallery = fitOf(parseRoom(await read('component-gallery')));
    report('sun-box', 'component-gallery: window cells and the lid over them are inside the sun shadow camera', gallery.cellsOut === 0 && gallery.wins > 0 && gallery.lidOut === 0, JSON.stringify(gallery));
  }],
  ['sun-mask', async (report) => {
    // exact sun through ceiling openings (user, 2026-12-13): the CPU copy of the shader's test, on long-route's light wells (depth 1)
    const { sunOpenings, sunOpenAt } = await import('../js/kit/sun-mask.js'), { loadSheetRoom } = await import('../js/join-rooms.js');
    const read = async (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8');
    const room = await loadSheetRoom(JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'long-route.json'), 'utf8')), read);
    const rects = sunOpenings(room), objs = new Set(room.ceilingOpeningCells.values());
    report('sun-mask', 'long-route: one rectangle per ceiling opening, each a light well 1 m deep', rects?.length === objs.size && rects.every((r) => near(r[4], room.ceiling + 1, 1e-9)), JSON.stringify(rects?.slice(0, 2)));
    const r = rects[0], dir = [-0.4, -0.8, -0.2], l = dir.map((v) => -v), H = room.ceiling, fall = H / l[1];
    // a floor point whose ray meets the ceiling plane at (x, z)
    const floorUnder = (x, z) => [x - l[0] * fall, 0, z - l[2] * fall];
    const slip = (r[4] - H) * l[0] / l[1], zMid = (r[1] + r[3]) / 2 - (r[4] - H) * l[2] / l[1] / 2; // how far the ray moves in x between the ceiling and the well top
    report('sun-mask', 'a ray through the middle of the opening and its well top gets the sun', sunOpenAt(room, rects, floorUnder((r[0] + r[2] - slip) / 2, zMid), dir));
    report('sun-mask', 'a ray meeting the ceiling 1 cm outside the opening is blocked', !sunOpenAt(room, rects, floorUnder(r[0] - 0.01, zMid), dir));
    report('sun-mask', 'a ray inside the opening at the ceiling but outside it at the well top is blocked (the well wall)', !sunOpenAt(room, rects, floorUnder(r[2] - slip / 2, zMid), dir) && sunOpenAt(room, rects, floorUnder(r[2] - slip - 0.01, zMid), dir), `slip ${slip.toFixed(3)}, opening ${(r[2] - r[0]).toFixed(2)} x ${(r[3] - r[1]).toFixed(2)} m`);
    const W = room.w * room.unit;
    report('sun-mask', 'a ray that meets the ceiling plane outside the plan (out of a window) is not blocked', sunOpenAt(room, rects, [W - 0.1, 0, 5], [-0.8, -0.5, 0]));
    const wall = [r[0], H + 0.5, (r[1] + r[3]) / 2]; // a point on the well's x0 wall, half way up; with this sun (light towards -x) it faces the sun
    report('sun-mask', 'a point on a light well wall, above the ceiling, facing the sun, gets the sun (the ceiling test does not count there)', sunOpenAt(room, rects, wall, dir));
    const two = { w: 10, d: 2, unit: 1, ceiling: 3 }, wells = [[1, 0, 2, 1, 4], [4, 0, 5, 1, 4]];
    report('sun-mask', 'a well wall point whose ray hits its own well\'s far wall stays dark even if it would come out of the next well', !sunOpenAt(two, wells, [1, 3.5, 0.5], [-7, -1, 0]) && sunOpenAt(two, wells, [1, 3.5, 0.5], [-1, -1, 0]));
    const { createSunMask } = await import('../js/kit/sun-mask.js'), mask = createSunMask();
    const sun = room.sources.find((s) => s.type === 'sun'), was = sun.dir;
    const on = mask.set(room, true) !== null && mask.ceilingOn; sun.dir = [1, -0.03, 0]; const low = mask.set(room, true) === null && !mask.ceilingOn && mask.walls.length > 0; sun.dir = was;
    report('sun-mask', 'the ceiling part is on for long-route and off (back to the shadow map) for a sun under 0.05 high; the outer-wall openings stay exact', on && low && mask.set(room, false) === null && !mask.on);
    const o = {}, fake = { w: 4, d: 4, unit: 1, ceiling: 3, ceilingOpeningCells: new Map([[0, o], [1, o], [4, o]]) };
    report('sun-mask', 'an opening that is not a rectangle of cells turns the mask off (null)', sunOpenings(fake) === null);
    const a1 = { topY: 4 }, b1 = { topY: 7 }, mixed = { w: 8, d: 1, unit: 1, ceiling: 3, ceilingOpeningCells: new Map([[2, a1], [5, b1]]) };
    report('sun-mask', 'light wells with tops at different heights turn the mask off (a ray out of the lower top could meet the taller well)', sunOpenings(mixed) === null && sunOpenings({ ...mixed, ceilingOpeningCells: new Map([[2, a1], [5, { topY: 4 }]]) })?.length === 2);
    // the outer-wall openings (windows and "=" openings the sun comes in by)
    const { sunWalls, sunWallAt, sunCutBoxes, sunMouthDist, sunBoxes, sunBoxAt } = await import('../js/kit/sun-mask.js');
    const gal = await loadSheetRoom(JSON.parse(fs.readFileSync(path.join(here, 'sheets', 'component-gallery.json'), 'utf8')), read), gw = sunWalls(gal);
    { // step 4: square columns and the parts of props are boxes; a ray towards the sun through one is blocked, a point on a box's lit face is lit
      const bx = sunBoxes(gal), sq = gal.columns.filter((c) => c.shape === 'square'), parts = gal.props.reduce((n, p) => n + p.parts.length, 0);
      const c = sq[0], h = c.baseSize / 2, [cx, cz] = c.center, top = c.baseY + c.height, d = [0.3, -0.5, 0.8];
      const behind = [cx + 0.3 * 1.5 / 0.5, c.baseY, cz + 0.8 * 1.5 / 0.5]; // a floor point whose ray to the sun meets the column 1.5 m up
      const beside = [cx + h + 0.05 + 0.3 * 1.5 / 0.5 + 1, c.baseY, behind[2]];
      const onTop = [cx, top - 1e-5, cz], back = [cx + h - 1e-5, 1, cz]; // back: the face the sun leaves (+x for this sun)
      report('sun-mask', 'boxes: one per square column and per prop part; a floor point behind a column is blocked, beside it lit; its lit top is lit, its far face blocked',
        bx.length === sq.length + parts && !sunBoxAt(gal, bx, behind, d) && sunBoxAt(gal, bx, beside, d) && sunBoxAt(gal, bx, onTop, d) && !sunBoxAt(gal, bx, back, d), JSON.stringify({ n: bx.length, sq: sq.length, parts }));
      // a sun along x exactly (the ray parallel to four faces): level with the column it is blocked, beside it in z it is not
      report('sun-mask', 'boxes: a ray parallel to a box\'s faces is blocked inside their slab and lit outside it',
        !sunBoxAt(gal, bx, [cx + 2, c.baseY + 1, cz], [1, 0, 0]) && sunBoxAt(gal, bx, [cx + 2, c.baseY + 1, cz + h + 0.01], [1, 0, 0]));
      // the shadow pass leaves out the vertices of the boxes' objects as built, so the shell (pushed inwards, out of a thin box) goes too
      const { createSunMask } = await import('../js/kit/sun-mask.js'), { FACE } = await import('../js/geometry.js');
      const mask = createSunMask(); mask.set(gal, true);
      const surf = buildSurfaces(gal, { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 }), own = mask.owned(surf);
      const ownedCls = new Set(), cnt = [0, 0]; for (let v = 0; v < surf.cls.length; v++) if (own[v]) { ownedCls.add(surf.cls[v]); cnt[0]++; }
      report('sun-mask', 'boxes: only column and prop vertices are left out of the sun\'s shadow pass, and some are', cnt[0] > 0 && [...ownedCls].every((k) => k === FACE.column || k === FACE.prop), JSON.stringify([...ownedCls]));
      // a square column touching a round one: every vertex of the square is taken, none of the round one
      const tj = JSON.parse(await read('light-test-d')); tj.objects = tj.objects.filter((o) => o.type !== 'doorway');
      tj.objects.push({ type: 'column', center: [2.5, 3], shape: 'square', baseSize: 1, topSize: 1, height: 3 }, { type: 'column', center: [3.5, 3], shape: 'round', baseSize: 1, topSize: 1, height: 3 });
      const tr = parseRoom(JSON.stringify(tj)), tm = createSunMask(); tm.set(tr, true);
      const ts = buildSurfaces(tr, { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 }), to = tm.owned(ts);
      const only = JSON.parse(JSON.stringify(tj)); only.objects.pop(); // the square column alone: its vertices come first (columns are built in file order)
      const sqN = buildSurfaces(parseRoom(JSON.stringify(only)), { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 }).cls.filter((k) => k === FACE.column).length;
      let sqAll = 0, sqOwn = 0, rdOwn = 0, seen = 0;
      for (let v = 0; v < ts.cls.length; v++) if (ts.cls[v] === FACE.column) { if (seen++ < sqN) { sqAll++; sqOwn += to[v]; } else rdOwn += to[v]; }
      { // the last component's finish stops where the components end: wall paths, built after the props, keep their own
        const { componentFinishes } = await import('../js/component-finishes.js');
        const own = componentFinishes([[0, { kind: 'grille' }, 'prop']], 10, {}, { metal: {}, wall: {} }, 4);
        report('sun-mask', 'component finishes: a grille\'s metal stops at the end of the components, not on the wall paths after it', own && own.slice(0, 4).every((n) => n === 'metal') && own.slice(4).every((n) => n === null), JSON.stringify(own));
      }
      report('sun-mask', 'boxes: a square column touching a round one: all its vertices are taken, none of the round column\'s', sqAll > 0 && sqOwn === sqAll && rdOwn === 0, JSON.stringify({ sqAll, sqOwn, rdOwn }));
      { // the bake worker's surfaces reach the page as copies: after rebindMarks the page's mask takes the same vertices as from its own build
        const { bake, rebindMarks } = await import('../js/bake-worker.js');
        const out = structuredClone(bake(tr, { indirect: false, light: {}, matLin: { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 } }));
        const copy = tm.owned(out.surf), back = rebindMarks(out.surf, out.surfRefs, tr), again = back && tm.owned(back);
        report('sun-mask', 'boxes: the worker\'s surfaces, rebound to the page\'s room, give the same vertices as the page\'s own build (the copy alone gives none)',
          !!again && again.length === to.length && again.every((v, k) => v === to[k]) && copy.every((v) => v === 0) && to.some((v) => v === 1), JSON.stringify({ copy: copy.reduce((a, b) => a + b, 0), again: again?.reduce((a, b) => a + b, 0), own: to.reduce((a, b) => a + b, 0) }));
      }
    }
    const kinds = (ws) => ws.reduce((c, o) => ({ ...c, [o.kind]: (c[o.kind] ?? 0) + 1 }), {});
    const want = { window: gal.windowApertures.filter((x) => x.mode === 'through' && x.exterior).length, niche: gal.windowApertures.filter((x) => x.mode === 'niche').length,
      opening: new Set(gal.openings.values()).size, doorway: gal.doorways.filter((x) => !(x.archRise > 0)).length, arch: gal.arches.length };
    report('sun-mask', 'component-gallery: every window, niche, "=" opening, doorway and arch is exact', JSON.stringify(kinds(gw)) === JSON.stringify(Object.fromEntries(Object.entries(want).filter(([, v]) => v))) && Object.values(want).every((v) => v > 0), JSON.stringify([kinds(gw), want]));
    const lw = sunWalls(room);
    report('sun-mask', 'long-route: its three "=" openings, nine doorways, arch and niche are exact', JSON.stringify(kinds(lw)) === JSON.stringify({ niche: 1, opening: 3, arch: 1, doorway: 9 }), JSON.stringify(kinds(lw)));
    const op = gw.find((o) => o.axis === 'z' && o.outer === 0 && o.sill > 0); // a "=" opening in the north wall
    const wdir = [0, -0.5, 1], wl = [0, 0.5 / Math.hypot(0.5, 1), -1 / Math.hypot(0.5, 1)];
    const from = (x, y, back = 2) => [x, y - wl[1] * back / -wl[2], op.inner + back]; // a point whose ray crosses the inner face at (x, y)
    const xm = (op.a0 + op.a1) / 2, ym = (op.sill + op.head) / 2, rise = (op.inner - op.outer) * 0.5;
    report('sun-mask', 'a ray through the middle of a "=" opening gets the sun', sunWallAt(gal, gw, from(xm, ym), wdir));
    report('sun-mask', 'a ray crossing the inner face 1 cm beside the mouth (the post) is blocked', !sunWallAt(gal, gw, from(op.a0 - 0.01, ym), wdir));
    report('sun-mask', 'a ray in at the mouth but out above the head (the tunnel\'s ceiling) is blocked', !sunWallAt(gal, gw, from(xm, op.head - rise / 2), wdir) && sunWallAt(gal, gw, from(xm, op.head - rise - 0.01), wdir));
    report('sun-mask', 'a ray crossing the inner face beyond the posts, or above the ceiling, is left to the shadow map', sunWallAt(gal, gw, from(op.a0 - gal.unit - 0.1, ym), wdir) && sunWallAt(gal, gw, from(xm, gal.ceiling + 0.2), wdir));
    const mid = (op.inner + op.outer) / 2;
    report('sun-mask', 'a point inside the tunnel gets the sun only if its ray leaves by the outer mouth', sunWallAt(gal, gw, [xm, op.sill, mid], wdir) && !sunWallAt(gal, gw, [xm, op.head - 0.01, mid], wdir));
    const plan = ['#==##', '#...#', '#####'], tiny = (p0) => ({ w: 5, d: 3, unit: 1, ceiling: 3, plan: p0, windowApertures: [], openings: new Map([[1, wop], [2, wop]]), doorHeights: new Map(), ramps: [], floorOpeningCells: new Map(), ceilingOpeningCells: new Map(), doorways: [], ports: [] }), wop = { wall: 'N', sill: 0, head: 2 };
    report('sun-mask', 'a "=" opening without a wall cell on each side is left to the shadow map', sunWalls(tiny(plan)).length === 1 && sunWalls(tiny(['.==##', ...plan.slice(1)])).length === 0);
    // every dropped caster lies where the shader answers: each cut box inside its opening's r0..r1 and wall, also with a 1 mm cell
    const inside = (rm, ws) => sunCutBoxes(rm, ws).every(([lo, hi], i) => { const o = ws[i], a = o.axis === 'x' ? 2 : 0; return lo[a] > o.r0 && hi[a] < o.r1 && hi[1] <= rm.ceiling + 1e-3; });
    const mop = { wall: 'N', sill: 0, head: 0.002 }, mm = { ...tiny(plan), unit: 0.001, ceiling: 0.003, openings: new Map([[1, mop], [2, mop]]) }, mmw = sunWalls(mm);
    report('sun-mask', 'a 1 mm cell: a point just beside the tunnel, whose ray crosses the inner face at the post, stays dark (the on-surface slack follows the cell)', !sunWallAt(mm, mmw, [0.00325, 0, 0.0015], [0.2, -0.5, 1]));
    // a tunnel through an inner wall, from either side: a sun at `slope` (rise per metre across) towards the face it is lit from
    const through = (o, from, qa, qy, slope = 0.1, back = 1) => { // a point `back` m in front of face `from`, whose ray meets that face at (qa, qy)
      const i = o.axis === 'x' ? 0 : 2, a2 = o.axis === 'x' ? 2 : 0, out = Math.sign(o[from === 'inner' ? 'outer' : 'inner'] - o[from]), p = [0, 0, 0], dir = [0, -slope, 0];
      p[i] = o[from] - out * back; p[1] = qy - slope * back; p[a2] = qa; dir[i] = -out; return [p, dir];
    };
    const lit = (o, ...args) => sunWallAt(gal, [o], ...through(o, ...args));
    const door = gw.find((o) => o.kind === 'doorway'), dm = (door.a0 + door.a1) / 2, dy = (door.sill + door.head) / 2;
    report('sun-mask', 'a doorway lets the sun through its middle from either side, and not 1 cm beside it or above its head', lit(door, 'inner', dm, dy) && lit(door, 'outer', dm, dy)
      && !lit(door, 'inner', door.a0 - 0.01, dy) && !lit(door, 'outer', door.a1 + 0.01, dy) && !lit(door, 'outer', dm, door.head + 0.01));
    const arch = gw.find((o) => o.kind === 'arch'), am = (arch.a0 + arch.a1) / 2, corner = arch.a0 + 0.05, archLow = Math.min(arch.head - 0.05, arch.sill + 0.5 * (arch.head - arch.sill));
    const spring = arch.head - arch.R + Math.sqrt(arch.R ** 2 - ((arch.a1 - arch.a0) / 2) ** 2), th = Math.abs(arch.outer - arch.inner);
    report('sun-mask', 'an arch lets the sun in under its crown, but not in a top corner (inside the rectangle, outside the curve)', lit(arch, 'inner', am, arch.head - 0.02 - 0.1 * th) && lit(arch, 'outer', am, archLow)
      && !lit(arch, 'inner', corner, arch.head - 0.05 - 0.1 * th) && lit(arch, 'inner', corner, spring - 0.02 - 0.1 * th), JSON.stringify({ R: arch.R, spring, head: arch.head }));
    // the arch's head as counted never reaches past the mesh's segments (the polyline lies inside the arc)
    const arcObj = gal.arches.find((x) => Math.abs((x.axis === 'x' ? x.x0 : x.z0) - arch.a0) < 1e-9 && Math.abs((x.axis === 'x' ? x.z0 : x.x0) - Math.min(arch.inner, arch.outer)) < 1e-9); // arch.axis: across the passage
    const segPts = arcObj.profile.flatMap((pt, j, pr) => (j ? [pt, [(pt[0] + pr[j - 1][0]) / 2, (pt[1] + pr[j - 1][1]) / 2]] : [pt]));
    const worst = Math.max(...segPts.map(([sx, hy]) => sunMouthDist(arch, arch.a0 + sx, arcObj.baseY + hy)));
    report('sun-mask', 'every point of the arch mesh\'s profile is on or outside the opening the shader counts (at most 5 mm inside the arc)', worst <= 1e-6 && worst > -0.006, `worst ${worst}`);
    // a point on the arch mesh's soffit (a profile vertex, on the arc, outside the circle counted) is inside the tunnel: a ray from it across
    // to the other side of the arch is blocked; one from the same vertex on the inner face, out into the room, gets the sun
    const vtx = arcObj.profile[Math.round(arcObj.profile.length * 0.8)], ia = arch.axis === 'x' ? 0 : 2, aa = 2 - ia, sg = Math.sign(arch.outer - arch.inner);
    const pt = (depth) => { const q = [0, arcObj.baseY + vtx[1], 0]; q[aa] = arch.a0 + vtx[0]; q[ia] = arch.inner + sg * depth; return q; };
    const dirOf = (la, ly, li) => { const d = [0, -ly, 0]; d[aa] = -la; d[ia] = -li * sg; return d; }; // the light's direction from l
    report('sun-mask', 'on the arch soffit: a ray across to the other side is blocked; on its inner face at the rim, a ray into the room gets the sun',
      sunMouthDist(arch, pt(0)[aa], pt(0)[1]) < -1e-4 && !sunWallAt(gal, [arch], pt(0.5), dirOf(-1, 0.1, 0.1)) && sunWallAt(gal, [arch], pt(0), dirOf(0, 0.1, -1)), JSON.stringify(vtx));
    // a jamb point 0.5 mm short of the exit face with an almost parallel ray: it crosses the tunnel to the other jamb before it leaves
    const box2 = { axis: 'z', inner: 3, outer: 4, a0: 2, a1: 4, sill: 0, sillIn: 0, sillOut: 0, head: 2, R: 0, gap: 0, closed: false, r0: 1.001, r1: 4.999 };
    report('sun-mask', 'a grazing ray from a jamb just short of the exit face is blocked by the other jamb; from on the face it gets out',
      !sunWallAt(gal, [box2], [2, 1, 3.9995], [-1, -0.1, -0.0001]) && sunWallAt(gal, [box2], [2, 1, 4], [-1, -0.1, -0.0001]));
    // a doorway whose far floor is 0.6 m higher than the tunnel: the step is a riser in that face only
    const step = JSON.parse(await read('light-test-d')); step.grids.floor = step.grids.floor.map((r, z) => (z >= 9 ? '2'.repeat(12) : '0'.repeat(12)));
    const sr = parseRoom(JSON.stringify(step)), sw = sunWalls(sr).find((o) => o.kind === 'doorway'), sxm = (sw.a0 + sw.a1) / 2;
    const ray = (slope) => sunWallAt(sr, [sw], [sxm, 0, sw.inner - 1], [0, -slope, -1]); // from 1 m before the low mouth, rising `slope` per metre
    report('sun-mask', 'a doorway with a 0.6 m step at one mouth: a ray over the step gets through, one into the riser does not', sw.sillIn === 0 && Math.abs(sw.sillOut - 0.6) < 1e-9 && ray(0.45) && !ray(0.25), JSON.stringify(sw));
    // a step along one mouth (one cell of the far floor higher than the others) is left to the shadow map
    step.grids.floor = step.grids.floor.map((r, z) => (z === 9 ? '000000200000' : '0'.repeat(12)));
    report('sun-mask', 'a doorway whose far mouth has floors of two heights is left to the shadow map', !sunWalls(parseRoom(JSON.stringify(step))).some((o) => o.kind === 'doorway'));
    const niche = gw.find((o) => o.kind === 'niche'), nm = (niche.a0 + niche.a1) / 2, ny = (niche.sill + niche.head) / 2;
    const ni = niche.axis === 'x' ? 0 : 2, inSide = [0, 0, 0], nOut = Math.sign(niche.outer - niche.inner);
    inSide[ni] = (niche.inner + niche.outer) / 2; inSide[1] = niche.sill; inSide[niche.axis === 'x' ? 2 : 0] = nm;
    const toRoom = [0, -0.3, 0], toBack = [0, -0.3, 0]; toRoom[ni] = nOut; toBack[ni] = -nOut; // light travelling from the room into the niche, and back
    report('sun-mask', 'a niche is closed: no sun through its mouth from the room, and inside it only light coming from the room side', !lit(niche, 'inner', nm, ny)
      && sunWallAt(gal, [niche], inSide, toRoom) && !sunWallAt(gal, [niche], inSide, toBack));
    report('sun-mask', 'the boxes that stop casting lie inside the stretch the shader answers for (component-gallery, long-route, a 1 mm cell)', inside(gal, gw) && inside(room, lw) && mmw.length === 1 && inside(mm, mmw));
    // a window through a 1.5 m wall, the sun coming in from outside at a slant: the side reveal stops a ray that came in at the mouth
    const win = gw.find((o) => o.axis === 'z' && Math.abs(o.outer - o.inner) > 1), sdir = [0.6, -0.3, -Math.sign(win.outer - win.inner)];
    const sn = Math.hypot(...sdir), sl = sdir.map((v) => -v / sn), across = Math.abs(win.outer - win.inner) * Math.abs(sl[0] / sl[2]);
    const wfrom = (x, y, back = 1) => [x - sl[0] * back / Math.abs(sl[2]), y - sl[1] * back / Math.abs(sl[2]), win.inner - Math.sign(win.outer - win.inner) * back];
    const wy = (win.sill + win.head) / 2 - 0.2, xOut = Math.sign(sl[0]) > 0 ? win.a1 : win.a0; // the reveal the slant runs towards
    report('sun-mask', `a slanting ray through a 1.5 m thick window: in near the far reveal it gets out, in ${across.toFixed(2)} m before it the reveal stops it`,
      sunWallAt(gal, gw, wfrom(xOut - Math.sign(sl[0]) * (across + 0.05), wy), sdir) && !sunWallAt(gal, gw, wfrom(xOut - Math.sign(sl[0]) * (across - 0.05), wy), sdir), JSON.stringify(win));
  }],
];
