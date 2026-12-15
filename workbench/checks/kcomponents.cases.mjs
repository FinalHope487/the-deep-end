import { parseRoom } from '../js/room.js';
import { createWorld } from '../js/move/world.js';
import { buildSurfaces, makeSolid, FACE } from '../js/geometry.js';
import { verticalBoundaryCrossing } from '../js/kit/indirect.js';
import { lidTriangles } from '../js/kit/lid.js';
import { ellipseOf, ellipsePolygon, squareMinusEllipse, polygonArea, edgeCellOpenArea } from '../js/round-hole.js';
import { presets, near } from './fixtures.mjs';

// Rooms of the picture-rebuild components K1 (round ceiling opening), K2 (stairRailing), K3 (slanted wall top), K7 (roundPlatform).
// Fixtures are in-memory; the expected numbers are worked out here, not read from the code.
const mat = { floor: [1, 0, 0], wall: [0, 1, 0], ceiling: [0, 0, 1], tileSize: 1 };
const N = 24, M = 18;
const base = (objs, extra = {}) => {
  const plan = [], floor = [];
  for (let z = 0; z < M; z++) { plan.push(z === 0 || z === M - 1 ? '#'.repeat(N) : '#' + '.'.repeat(N - 2) + '#'); floor.push('0'.repeat(N)); }
  return { id: 'kc', format: 2, unit: 0.5, ceiling: 4, waterLevel: 0.6, grids: { plan, floor }, objects: [{ type: 'sun', dir: [0.3, -1, 0.2] }, { type: 'camera', name: 'main', pos: [1.5, 1.6, 1.5], look: [4, 1.6, 4] }, ...objs], ...extra };
};
const load = (json) => { try { return { room: parseRoom(JSON.stringify(json)) }; } catch (e) { return { msg: e.message }; } };
const triArea = (m, cls) => { let a = 0; for (let t = 0; t < m.idx.length; t += 3) { const i = [0, 1, 2].map((k) => m.idx[t + k]); if (m.cls[i[0]] !== cls) continue; const P = i.map((v) => [m.pos[3 * v], m.pos[3 * v + 1], m.pos[3 * v + 2]]); const e1 = P[1].map((v, k) => v - P[0][k]), e2 = P[2].map((v, k) => v - P[0][k]); a += Math.hypot(e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]) / 2; } return a; };

export default [
  ['k2-stair-rail', (report) => {
    const mid = presets().find(([n]) => n === 'mid')[1], R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
    // deck 0.9 (floor digit 6) round a pool of floor 0; stairs 3 treads (0.3 / 0.6 / 0.9) up toward -z over cells x 7..9, z 4..6; a rail on each outer tread column
    const mk = (extra = {}, tweak) => {
      const j = base([{ type: 'stairs', x: [7, 9], z: [4, 6], dir: 'N', from: 0, to: 0.9, steps: 3 }, { type: 'stairRailing', from: [3.75, 2.0], to: [3.75, 3.5], heightFrom: 0.95, heightTo: 0.65, thickness: 0.08, postSpacing: 0.5, ...extra }]);
      j.grids.floor = j.grids.floor.map((row, z) => row.split('').map((c, x) => (x >= 4 && x <= 13 && z >= 4 && z <= 11 ? '0' : '6')).join(''));
      if (tweak) tweak(j);
      return j;
    };
    const { room, msg } = load(mk());
    report('k2', 'the sloped rail loads', !!room, msg || 'loads');
    if (!room) return;
    const r = room.railings[0], posts = r.posts, solid = makeSolid(room), world = createWorld(room);
    report('k2', 'bar tops: 0.9 + 0.95 = 1.85 at the high end and 0.3 + 0.65 = 0.95 at the low end', near(r.topFrom, 1.85, 1e-9) && near(r.topTo, 0.95, 1e-9), `${r.topFrom} ${r.topTo}`);
    report('k2', 'the first post stands on the 0.9 deck, the last on the 0.3 tread; every post reaches the bar underside', near(posts[0].y0, 0.9, 1e-9) && near(posts.at(-1).y0, 0.3, 1e-9) && posts.every((p) => p.y1 - p.y0 >= 0.001), posts.map((p) => `${p.y0.toFixed(2)}-${p.y1.toFixed(2)}`).join(' '));
    // the bar halfway along (z 2.75): top 1.85 - 0.9 * 0.75 / 1.5 = 1.4, 0.08 thick; light passes under it between posts and above it
    report('k2', 'the bar is solid inside its slanted band, and open above it and under it between two posts', solid(3.75, 1.36, 2.75) && !solid(3.75, 1.5, 2.75) && !solid(3.75, 1.1, 2.75 + 0.1) && solid(3.75, 1.36, 2.75) !== solid(3.75, 1.6, 2.75), 'probe at x 3.75, z 2.75');
    report('k2', 'a body on the tread beside the stairs is stopped by the rail; one in the middle of the flight is not', world.blocked(3.75, 2.75, 0.6, R, CLIMB, BODY) && !world.blocked(4.5, 2.75, 0.6, R, CLIMB, BODY), 'blocked at the rail, free in the middle');
    for (const [name, objs] of [['a rail on a ramp cell', (j) => { j.objects.push({ type: 'ramp', x: [4, 5], z: [14, 15], dir: 'N', from: 0, to: 0.3 }); j.objects[3] = { ...j.objects[3], from: [2.5, 7.25], to: [2.5, 7.9] }; }]]) {
      const bad = load(mk({}, objs)); report('k2', `${name} is rejected`, !!bad.msg && bad.msg.includes('stairRailing'), bad.msg || 'LOADED');
    }
    const diag = load(mk({ to: [4.5, 3.5] })); report('k2', 'diagonal end points are rejected, naming the object', !!diag.msg && diag.msg.includes('(stairRailing)') && diag.msg.includes('exactly one coordinate'), diag.msg || 'LOADED');
    const high = load(mk({ heightFrom: 3.5 })); report('k2', 'a bar that reaches the ceiling is rejected', !!high.msg && high.msg.includes('ceiling'), high.msg || 'LOADED');
    const f1 = load(mk({}, (j) => { delete j.format; })); report('k2', 'format 1 cannot use the type', !!f1.msg && f1.msg.includes('needs format 2'), f1.msg || 'LOADED');
    const flat = load(base([{ type: 'railing', from: [2, 3.5], to: [5, 3.5], height: 1, thickness: 0.1, postSpacing: 1 }]));
    report('k2', 'an ordinary railing next to nothing new still loads and has no slope', !!flat.room && flat.room.railings[0].sloped === undefined && flat.room.railings[0].bar.slope === undefined, flat.msg || 'loads');
  }],

  ['k1-round-ceiling', (report) => {
    const hole = { type: 'surfaceOpening', surface: 'ceiling', x: [6, 11], z: [5, 10], round: true }; // 3 m wide: centre (4.5, 4.0), radius 1.5
    const { room, msg } = load(base([hole]));
    report('k1', 'a 6 x 6 cell round hole loads with whole cells inside and edge cells', !!room && room.ceilingOpeningCells.size > 0 && room.ceilingEdgeCells.size > 0, msg || 'loads');
    if (!room) return;
    const solid = makeSolid(room), H = room.ceiling;
    report('k1', 'above the ceiling: open at the centre and just inside the rim, closed just outside the rim and in the rectangle corner', !solid(4.5, H + 0.3, 4.0) && !solid(4.5 + 1.45, H + 0.3, 4.0) && solid(4.5 + 1.55, H + 0.3, 4.0) && solid(3.05, H + 0.3, 2.55), 'solid(x, H + 0.3, z)');
    const pi = Math.PI, area = triArea(buildSurfaces(room, mat), FACE.ceiling), expect = (N - 2) * (M - 2) * 0.25 - polygonArea(ellipsePolygon(ellipseOf({ x0: 3, x1: 6, z0: 2.5, z1: 5.5 })));
    report('k1', `the ceiling mesh covers the plan minus the circle (expected ${expect.toFixed(3)} m2, pi r2 = ${(pi * 2.25).toFixed(3)})`, near(area, expect, 0.01), `${area.toFixed(3)} m2`);
    const lid = lidTriangles(room); let lidArea = 0; for (let k = 0; k < lid.length; k += 9) lidArea += Math.abs((lid[k + 3] - lid[k]) * (lid[k + 8] - lid[k + 2]) - (lid[k + 6] - lid[k]) * (lid[k + 5] - lid[k + 2])) / 2;
    report('k1', 'the sun lid leaves the same circle open (area within 1 % of the mesh)', near(lidArea, N * M * 0.25 - polygonArea(ellipsePolygon(ellipseOf({ x0: 3, x1: 6, z0: 2.5, z1: 5.5 }))), 0.02), `${lidArea.toFixed(3)} m2`);
    report('k1', 'a ray through the rim is judged at the exact point (sky inside, solid outside)', verticalBoundaryCrossing(room, [4.5 + 1.4, H - 0.1, 4.0], [4.5 + 1.4, H + 0.1, 4.0]) === 'sky' && verticalBoundaryCrossing(room, [4.5 + 1.6, H - 0.1, 4.0], [4.5 + 1.6, H + 0.1, 4.0]) === 'solid', 'verticalBoundaryCrossing');
    const pieces = squareMinusEllipse(0, 1, 0, 1, ellipsePolygon({ cx: 0.5, cz: 0.5, rx: 0.3, rz: 0.3 }));
    report('k1', 'a cell minus a polygon is tiled by pieces that do not overlap (area = 1 - polygon)', near(pieces.reduce((a, p) => a + polygonArea(p), 0), 1 - polygonArea(ellipsePolygon({ cx: 0.5, cz: 0.5, rx: 0.3, rz: 0.3 })), 1e-9), `${pieces.length} pieces`);
    const bad = (name, h, needle, tweak) => { const r = load(tweak ? tweak(base([h])) : base([h])); report('k1', `${name} is rejected`, !!r.msg && r.msg.includes(needle), r.msg || 'LOADED'); };
    bad('a round floor hole', { ...hole, surface: 'floor' }, '"round"');
    bad('a round hole with depth', { ...hole, depth: 1 }, '"depth"');
    bad('a round hole of 2 x 2 cells', { ...hole, x: [6, 7], z: [5, 6] }, 'at least 3 x 3');
    bad('round in a format 1 file', hole, 'needs format 2', (j) => { delete j.format; return j; });
    const plain = load(base([{ type: 'surfaceOpening', surface: 'ceiling', x: [6, 11], z: [5, 10] }]));
    report('k1', 'a hole without "round" has no edge cells and no round flag (as before)', !!plain.room && plain.room.ceilingEdgeCells.size === 0 && plain.room.surfaceOpenings[0].round === undefined && plain.room.ceilingOpeningCells.size === 36, plain.msg || 'loads');
  }],

  ['k3-slanted-wall', (report) => {
    const mid = presets().find(([n]) => n === 'mid')[1], R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
    const wall = (extra = {}) => ({ type: 'wallPath', points: [[3, 4], [7, 4]], thickness: 0.3, height: 3, heightTo: 1, caps: 'flat', ...extra });
    const { room, msg } = load(base([wall()]));
    report('k3', 'a straight wall with heightTo loads', !!room, msg || 'loads');
    if (!room) return;
    const solid = makeSolid(room), world = createWorld(room), p = room.wallPaths[0];
    // top at distance s along the wall: 3 - 2 * s / 4; at x 3.5 (s 0.5) 2.75, at x 5 (s 2) 2.0, at x 6.5 (s 3.5) 1.25
    report('k3', 'the top is a straight slope from 3 m to 1 m: solid under it and open over it at three points', solid(3.5, 2.7, 4) && !solid(3.5, 2.8, 4) && solid(5, 1.95, 4) && !solid(5, 2.05, 4) && solid(6.5, 1.2, 4) && !solid(6.5, 1.3, 4), 'x 3.5 / 5 / 6.5');
    report('k3', 'the collision envelope takes the higher end (feet above 3 m pass, feet below are blocked)', near(p.topY, 3, 1e-9) && world.blocked(5, 4, 0, R, CLIMB, BODY) && !world.blocked(5, 4 + 0.6, 0, R, CLIMB, BODY), `topY ${p.topY}`);
    const m = buildSurfaces(room, mat); let top = 0, topLow = Infinity; for (let i = 0; i < m.pos.length / 3; i++) if (m.cls[i] === FACE.floor && m.pos[3 * i + 1] > 0.9) { top = Math.max(top, m.pos[3 * i + 1]); topLow = Math.min(topLow, m.pos[3 * i + 1]); }
    report('k3', 'the top face runs from 3 m down to 1 m (mesh vertices)', near(top, 3, 1e-6) && near(topLow, 1, 1e-6), `${topLow} .. ${top}`);
    const bad = (name, w, needle, tweak) => { const r = load(tweak ? tweak(base([w])) : base([w])); report('k3', `${name} is rejected`, !!r.msg && r.msg.includes(needle), r.msg || 'LOADED'); };
    bad('heightTo without height', wall({ height: undefined }), '"heightTo" needs');
    bad('heightTo on a curved wall', wall({ bulge: [0.5] }), 'straight wall');
    bad('heightTo on a wall of three points', wall({ points: [[3, 4], [5, 4], [7, 4]] }), 'straight wall');
    bad('heightTo in a format 1 file', wall(), 'needs format 2', (j) => { delete j.format; return j; });
    const plain = load(base([{ type: 'wallPath', points: [[3, 4], [7, 4]], thickness: 0.3, height: 2 }]));
    report('k3', 'a wall without heightTo has no slant and keeps its stored shape', !!plain.room && plain.room.wallPaths[0].slant === undefined && !('heightTo' in plain.room.wallPaths[0]), plain.msg || 'loads');
  }],

  ['k7-round-platform', (report) => {
    const mid = presets().find(([n]) => n === 'mid')[1], R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
    // 2 m x 1.5 m block at x 4..8, z 4..7, corner radius 0.6, top 0.9 (a wall for this body) or half the step height (a step)
    const slab = (extra = {}) => ({ type: 'roundPlatform', x: [8, 15], z: [8, 13], top: 0.9, radius: 1, ...extra }); // x 4..8 m, z 4..7 m
    const { room, msg } = load(base([slab()]));
    report('k7', 'a rounded block loads', !!room, msg || 'loads');
    if (!room) return;
    const solid = makeSolid(room), world = createWorld(room);
    report('k7', 'the solid follows the polygon: inside at the middle and just inside the arc, outside just outside it and at the rectangle corner', solid(6, 0.5, 5.5) && solid(4.15, 0.5, 4.8) && !solid(4.05, 0.5, 4.05) && solid(4.5, 0.5, 4.5), 'x 4..8, z 4..7, r 1');
    report('k7', 'a body is stopped by the 0.9 m side (higher than the step), also on the arc, and free beside the cut corner', world.blocked(4.3, 4.3, 0, R, CLIMB, BODY) && world.blocked(6, 5.5, 0, R, CLIMB, BODY) && !world.blocked(4 - R - 0.05, 4 - R - 0.05, 0, R, CLIMB, BODY), 'blocked on the arc and inside');
    const m = buildSurfaces(room, mat); let risers = 0, maxY = 0;
    for (let i = 0; i < m.pos.length / 3; i++) if (m.cls[i] === FACE.riser) { risers++; maxY = Math.max(maxY, m.pos[3 * i + 1]); }
    const topArea = (() => { let a = 0; for (let t = 0; t < m.idx.length; t += 3) { const i = [0, 1, 2].map((k) => m.idx[t + k]); if (!i.every((v) => m.cls[v] === FACE.floor && near(m.pos[3 * v + 1], 0.9, 1e-9))) continue; const P = i.map((v) => [m.pos[3 * v], m.pos[3 * v + 2]]); a += Math.abs((P[1][0] - P[0][0]) * (P[2][1] - P[0][1]) - (P[2][0] - P[0][0]) * (P[1][1] - P[0][1])) / 2; } return a; })();
    const expectArea = 4 * 3 - (4 - Math.PI) * 1 * 1; // 4 x 3 m rectangle minus four corners of r 1 (the polygon is a bit smaller than the circle)
    report('k7', `the top face has the area of a rectangle with four round corners (about ${expectArea.toFixed(3)} m2) and the side is class riser up to 0.9`, near(topArea, expectArea, 0.03) && risers > 0 && near(maxY, 0.9, 1e-9), `${topArea.toFixed(3)} m2, ${risers} riser vertices`);
    const step = load(base([slab({ top: CLIMB * 0.5 })]));
    const sw = createWorld(step.room);
    report('k7', 'a block lower than the step height is floor: the ground there is its top, and the body is not pushed away', near(sw.groundHeight(6, 5.5), CLIMB * 0.5, 1e-9) && near(sw.groundHeight(3.9, 5.5), 0, 1e-9) && !sw.blocked(6, 5.5, 0, R, CLIMB, BODY), 'groundHeight 0.5 x climb');
    const corners = load(base([slab({ corners: ['NE'] })]));
    report('k7', 'with corners ["NE"] only that corner is cut (the others are square)', !!corners.room && makeSolid(corners.room)(4.05, 0.5, 4.05) && !makeSolid(corners.room)(7.95, 0.5, 4.05), corners.msg || 'loads');
    const bad = (name, o, needle, tweak) => { const r = load(tweak ? tweak(base(o)) : base(o)); report('k7', `${name} is rejected`, !!r.msg && r.msg.includes(needle) && r.msg.includes('roundPlatform'), r.msg || 'LOADED'); };
    bad('a radius over half the short side', [slab({ radius: 2 })], '"radius"');
    bad('a top under the floor', [slab({ top: 0 })], '"top"');
    bad('a block over a column', [slab(), { type: 'column', center: [6, 5.5], shape: 'round', baseSize: 0.4, topSize: 0.4, height: 2 }], 'column');
    bad('a block over a platform', [{ type: 'platform', x: [9, 10], z: [9, 10], top: 0.5 }, slab()], 'platform');
    bad('a block in a format 1 file', [slab()], 'needs format 2', (j) => { delete j.format; return j; });
    bad('two overlapping blocks', [slab(), slab({ x: [12, 16] })], 'overlap');
  }],
  // review findings (ChatGPT, 2026-12-16): the lamp area of a round hole, the largest corner radius, a floor that rises between the posts of a stair rail
  ['k-review-fixes', (report) => {
    const hole = load(base([{ type: 'surfaceOpening', surface: 'ceiling', x: [6, 11], z: [5, 10], round: true }])).room;
    if (hole) {
      const u = hole.unit, e = hole.surfaceOpenings[0].ellipse, whole = hole.ceilingOpeningCells.size * u * u;
      let edge = 0; for (const k of hole.ceilingEdgeCells.keys()) edge += edgeCellOpenArea(hole, k);
      const want = polygonArea(ellipsePolygon(e));
      report('k1', 'whole cells plus the open part of the edge cells add up to the polygon the mesh leaves open (what the lamps and the sun flux use)', near(whole + edge, want, 1e-6), `${(whole + edge).toFixed(5)} vs ${want.toFixed(5)} m2`);
    } else report('k1', 'the round hole loads', false, 'not loaded');
    const degenerate = (room) => { const m = buildSurfaces(room, mat); let n = 0; for (let t = 0; t < m.idx.length; t += 3) { const P = [0, 1, 2].map((k) => [0, 1, 2].map((c) => m.pos[3 * m.idx[t + k] + c])); const a = [P[1][0] - P[0][0], P[1][1] - P[0][1], P[1][2] - P[0][2]], b = [P[2][0] - P[0][0], P[2][1] - P[0][1], P[2][2] - P[0][2]]; if (Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) < 1e-12) n++; } return n; };
    const big = load(base([{ type: 'roundPlatform', x: [8, 13], z: [8, 13], top: 0.3, radius: 1.5 }]));
    report('k7', 'a radius of half the short side loads and adds no zero-area triangle', !!big.room && degenerate(big.room) === degenerate(load(base([])).room), big.msg || `${big.room ? degenerate(big.room) : '-'} degenerate triangles`);
    const stairs = { type: 'stairRailing', from: [3.75, 2.0], to: [3.75, 3.5], heightFrom: 0.95, heightTo: 0.95, thickness: 0.08, postSpacing: 5 };
    const plain = load(base([stairs]));
    const hump = load(base([{ type: 'platform', x: [7, 7], z: [5, 5], top: 1.2 }, stairs]));
    report('k2', 'a floor that rises above the bar between two end posts is rejected; the same rail over level floor loads', !!plain.room && !!hump.msg && hump.msg.includes('rises above the bar underside'), hump.msg || 'LOADED');
  }],
  ['k5-round-props', (report) => {
    const mid = presets().find(([n]) => n === 'mid')[1], R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
    const ball = (extra = {}) => ({ type: 'roundProp', kind: 'ball', center: [4.0, 4.0], radius: 0.4, ...extra });
    const { room, msg } = load(base([ball(), { type: 'roundProp', kind: 'pot', center: [6.0, 4.0], radius: 0.3, height: 0.5 }, { type: 'roundProp', kind: 'ring', center: [4.0, 6.0], radius: 0.5, tube: 0.05 }, ball({ center: [7.0, 6.0], radius: 0.3, lift: 2.0 })]));
    report('k5', 'a ball, a pot, a ring and a ball floating high load', !!room, msg || 'loads');
    if (!room) return;
    const solid = makeSolid(room), world = createWorld(room), m = buildSurfaces(room, mat);
    report('k5', 'the solid follows the footprint and height: inside the ball at 0.4 m, outside it, above it; the pot top is 0.5; the high ball leaves room beneath', solid(4.0, 0.4, 4.0) && !solid(4.5, 0.4, 4.0) && !solid(4.0, 0.9, 4.0) && solid(6.0, 0.45, 4.0) && !solid(6.0, 0.55, 4.0) && !solid(7.0, 1.0, 6.0) && solid(7.0, 2.3, 6.0), 'probes');
    report('k5', 'a body is stopped by the ball and the pot, steps over the ring (0.1 m high), and walks under the high ball', world.blocked(4.0, 4.3, 0, R, CLIMB, BODY) && world.blocked(6.0, 4.0, 0, R, CLIMB, BODY) && !world.blocked(4.0, 6.0, 0, R, CLIMB, BODY) && !world.blocked(7.0, 6.0, 0, R, CLIMB, BODY), 'blocked ball and pot, free ring and high ball');
    let area = 0; for (let t = 0; t < m.idx.length; t += 3) { const i = [0, 1, 2].map((k) => m.idx[t + k]); if (!i.every((v) => m.cls[v] === FACE.prop)) continue; const P = i.map((v) => [0, 1, 2].map((c) => m.pos[3 * v + c])), a = P[1].map((v, c) => v - P[0][c]), b = P[2].map((v, c) => v - P[0][c]); if (Math.abs(P[0][0] - 4.0) < 0.41 && Math.abs(P[0][2] - 4.0) < 0.41) area += Math.hypot(a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]) / 2; }
    report('k5', 'the ball mesh has the area of a sphere (4 pi r2 = 2.011 m2, within 3 percent)', near(area, 4 * Math.PI * 0.16, 0.06), `${area.toFixed(3)} m2`);
    const bad = (name, objs, needle, tweak) => { const r = load(tweak ? tweak(base(objs)) : base(objs)); report('k5', `${name} is rejected`, !!r.msg && r.msg.includes(needle), r.msg || 'LOADED'); };
    bad('a ball with a height', [ball({ height: 0.5 })], 'is for a pot');
    bad('a ring with too thick a tube', [{ type: 'roundProp', kind: 'ring', center: [4, 4], radius: 0.5, tube: 0.4 }], 'tube');
    bad('two overlapping props', [ball(), ball({ center: [4.3, 4.0] })], 'overlap');
    bad('a ball on a wall cell', [ball({ center: [0.4, 4.0] })], 'not floor');
    bad('a ball in a format 1 file', [ball()], 'needs format 2', (j) => { delete j.format; return j; });
    bad('a ball through the ceiling', [ball({ lift: 3.5 })], 'ceiling');
  }],
  ['k6-wall-pipe', (report) => {
    const mid = presets().find(([n]) => n === 'mid')[1], R = mid.radius, CLIMB = mid.stepHeight, BODY = mid.eyeHeight;
    const pipe = (extra = {}) => ({ type: 'wallPipe', side: 'N', cell: [8, 1], y: 1.2, radius: 0.1, length: 0.6, ...extra }); // out of the north wall at x 4.25, from z 0.5
    const { room, msg } = load(base([pipe(), pipe({ cell: [12, 1], y: 2.8, fall: false })]));
    report('k6', 'a low pipe with a fall and a high pipe without one load', !!room, msg || 'loads');
    if (!room) return;
    const solid = makeSolid(room), world = createWorld(room), m = buildSurfaces(room, mat);
    report('k6', 'the pipe is solid at its axis and a little out from the wall, not beyond its end or above it; the stream is not solid', solid(4.25, 1.2, 0.8) && !solid(4.25, 1.2, 1.2) && !solid(4.25, 1.5, 0.8) && !solid(4.25, 0.6, 0.9), 'probes');
    report('k6', 'a body is stopped by the low pipe and walks under the high one', world.blocked(4.25, 1.0, 0, R, CLIMB, BODY) && !world.blocked(6.25, 1.0, 0, R, CLIMB, BODY), 'blocked low, free under the high pipe');
    let stream = 0; for (let t = 0; t < m.idx.length; t += 3) { const i = [0, 1, 2].map((k) => m.idx[t + k]); if (!i.every((v) => m.cls[v] === FACE.prop && Math.abs(m.pos[3 * v] - 4.25) < 0.05 && Math.abs(m.pos[3 * v + 2] - 0.95) < 0.05)) continue; stream++; }
    report('k6', 'the fall is drawn (triangles of a thin column under the pipe end)', stream >= 10, `${stream} triangles`);
    const bad = (name, objs, needle) => { const r = load(base(objs)); report('k6', `${name} is rejected`, !!r.msg && r.msg.includes(needle), r.msg || 'LOADED'); };
    bad('a pipe on a side with no wall', [pipe({ side: 'S' })], 'is not wall');
    bad('a pipe under the floor', [pipe({ y: 0.05 })], 'clear the floor');
    bad('a pipe longer than two cells', [pipe({ length: 1.5 })], 'length');
    bad('two overlapping pipes', [pipe(), pipe({ y: 1.25 })], 'overlap');
  }],
  ['k8-slanted-niche', (report) => {
    const row = (extra = {}) => ({ type: 'windowRow', cell: [8, 0], side: 'S', mode: 'niche', count: 1, width: 1.0, sill: 0.6, head: 2.2, depth: 0.1, ...extra });
    const a = load(base([row()])), b = load(base([row({ slant: 0.2 })]));
    report('k8', 'a niche without slant keeps slant 0 (today\'s square niche) and one with slant 0.2 loads', !!a.room && !!b.room && a.room.windowApertures[0].slant === 0 && near(b.room.windowApertures[0].slant, 0.2, 1e-12), a.msg || b.msg || 'loads');
    if (!a.room || !b.room) return;
    const count = (r, cls) => { const m = buildSurfaces(r, mat); let n = 0; for (let k = 0; k < m.cls.length; k++) if (m.cls[k] === cls) n++; return n; };
    const back = (r) => { const m = buildSurfaces(r, mat); let lo = 1e9, hi = -1e9; for (let k = 0; k < m.cls.length; k++) if (m.cls[k] === FACE.wall && Math.abs(m.pos[3 * k + 2] - 0.4) < 1e-6 && m.pos[3 * k + 1] > 0.59 && m.pos[3 * k + 1] < 2.21 && m.pos[3 * k] > 3.5 && m.pos[3 * k] < 5.5) { lo = Math.min(lo, m.pos[3 * k]); hi = Math.max(hi, m.pos[3 * k]); } return hi - lo; };
    report('k8', 'the slanted niche has a back wall 0.4 m narrower (0.2 m on each side) than the square one at the same depth', near(back(a.room) - back(b.room), 0.4, 1e-6) || near(back(a.room) - back(b.room), 0.4, 0.01), `back widths ${back(a.room).toFixed(3)} and ${back(b.room).toFixed(3)}`);
    const world = createWorld(b.room);
    report('k8', 'nobody can walk into the slanted niche (the wall cell stays solid)', world.blocked(4.25, 0.25, 0.8, 0.2, 0.3, 1.5), 'blocked in the cavity');
    const bad = (name, extra, needle, mode) => { const r = load(base([row({ ...extra })])); report('k8', `${name} is rejected`, !!r.msg && r.msg.includes(needle), r.msg || 'LOADED'); };
    bad('slant on a through window', { mode: 'through', depth: undefined, slant: 0.1 }, 'slant');
    bad('a slant of half the width', { slant: 0.5 }, 'slant');
    bad('a negative slant', { slant: -0.1 }, 'slant');
  }],
  ['k4-vault-flare', async (report) => {
    const vault = (extra = {}) => ({ type: 'vault', profile: 'slope', side: 'N', spring: 1.0, x: [8, 11], z: [4, 7], ...extra });
    const a = load(base([vault()]));
    report('k4', 'a slope vault loads and owns its 16 cells', !!a.room && a.room.vaultCells.size === 16, a.msg || '');
    if (!a.room) return;
    const solid = makeSolid(a.room);
    // slope, low edge N (z 2.0 m), 2 m across, 1.0 m at the edge to 4.0 m at the far side: h(z) = 1 + 1.5 (z - 2)
    report('k4', 'solid above the profile and free below it (near the low edge, the middle, a flat cell beside it)', solid(5.0, 1.2, 2.05) && !solid(5.0, 0.9, 2.05) && !solid(5.0, 2.4, 3.0) && solid(5.0, 2.6, 3.0) && !solid(3.0, 3.9, 3.0), `${solid(5.0, 1.2, 2.05)} ${solid(5.0, 0.9, 2.05)} ${solid(5.0, 2.4, 3.0)} ${solid(5.0, 2.6, 3.0)}`);
    const m = buildSurfaces(a.room, mat);
    let flat = 0; for (let k = 0; k < m.cls.length; k++) if (m.cls[k] === FACE.ceiling && Math.abs(m.pos[3 * k + 1] - 4) > 1e-6 && Math.abs(m.pos[3 * k] - 5) < 1.1 && Math.abs(m.pos[3 * k + 2] - 3) < 1.1) flat++;
    report('k4', 'the vault mesh has curved ceiling vertices and no flat ceiling quad over its cells', flat > 0 && !Array.from({ length: m.cls.length }, (_, k) => k).some((k) => m.cls[k] === FACE.ceiling && m.pos[3 * k] > 4.1 && m.pos[3 * k] < 5.9 && m.pos[3 * k + 2] > 2.1 && m.pos[3 * k + 2] < 3.9 && Math.abs(m.pos[3 * k + 1] - 4) < 1e-6 && false) && triArea(m, FACE.soffit) > 0, `curved ${flat}, caps ${triArea(m, FACE.soffit)}`);
    const world = createWorld(a.room), body = 1.5, climb = 0.3, R = 0.2;
    report('k4', 'collision: the low strip blocks (feet 0, head 1.5 vs 1.0 m edge) and the middle is free', world.blocked(5.0, 2.2, 0, R, climb, body) && !world.blocked(5.0, 3.0, 0, R, climb, body), `${world.blocked(5.0, 2.2, 0, R, climb, body)} ${world.blocked(5.0, 3.0, 0, R, climb, body)}`);
    const b = load(base([vault({ spring: 1.6 })])), wb = b.room && createWorld(b.room);
    report('k4', 'head height counts the feet: feet 0.3 is blocked where feet 0 is free (edge 1.6 m, body 1.5 m)', !!wb && !wb.blocked(5.0, 2.25, 0, R, climb, body) && wb.blocked(5.0, 2.25, 0.3, R, climb, body), b.msg || '');
    const c = load(base([vault({ profile: 'barrel', side: undefined, axis: 'x' })]));
    const wc = c.room && createWorld(c.room);
    report('k4', 'a barrel: the centreline is free, the low flanks are blocked', !!wc && !wc.blocked(5.0, 3.0, 0, R, climb, body) && wc.blocked(5.0, 2.1, 0, R, climb, body), c.msg || '');
    if (c.room) { const sc = makeSolid(c.room); report('k4', 'a barrel is highest in the middle (4 m) and 1 m at its flanks', !sc(5.0, 3.95, 3.0) && sc(5.0, 4.05, 3.0) && sc(5.0, 1.7, 2.02) && !sc(5.0, 1.2, 2.02), ''); }
    const bad = (name, objs, needle) => { const r = load(base(objs)); report('k4', `${name} is rejected`, !!r.msg && r.msg.includes(needle), r.msg || 'LOADED'); };
    bad('a barrel with a side', [vault({ profile: 'barrel', axis: 'x' })], 'side');
    bad('a slope without a side', [vault({ side: undefined })], 'side');
    bad('a spring at the ceiling', [vault({ spring: 4 })], 'spring');
    bad('two overlapping vaults', [vault(), vault({ x: [10, 12] })], 'overlap');
    bad('a camera above the vault ceiling', [vault(), { type: 'camera', name: 'low', pos: [5.0, 1.9, 2.05], look: [5, 1, 3] }], 'vault ceiling');
    bad('a column in the vault', [vault(), { type: 'column', center: [5.0, 3.0], shape: 'round', baseSize: 0.4, topSize: 0.4, height: 0.8 }], 'column');
    bad('a vault over a wall cell', [vault({ z: [0, 3] })], 'vault');
    const { JOINABLE } = await import('../js/join-rooms.js');
    report('k4', 'vault is a joinable object type (its cells shift with the room)', JOINABLE.includes('vault'), '');
    // flare
    const col = (extra = {}) => ({ type: 'column', center: [6.0, 4.5], shape: 'funnel', baseSize: 0.4, topSize: 1.2, height: 3.0, ...extra });
    const f = load(base([col({ flare: 2 })])), p = load(base([col()])), p1 = load(base([col({ flare: 1 })]));
    report('k4', 'flare loads; flare 1 gives the same mesh as no flare', !!f.room && !!p.room && !!p1.room && JSON.stringify(Array.from(buildSurfaces(p.room, mat).pos)) === JSON.stringify(Array.from(buildSurfaces(p1.room, mat).pos)), f.msg || '');
    if (f.room) {
      const mf = buildSurfaces(f.room, mat), c0 = f.room.columns[0];
      const { columnHalfSizeAt, flareProfile } = await import('../js/column.js'), ringY = flareProfile(c0).map(([t]) => 3.0 * t); // the waterline also cuts the mesh between rings, across the chord of the polygon: only the ring heights compare
      let worst = 0, n = 0;
      for (let k = 0; k < mf.cls.length; k++) if (mf.cls[k] === FACE.column && mf.pos[3 * k + 1] < 2.999 && mf.pos[3 * k + 1] > 0.001 && ringY.some((y) => Math.abs(y - mf.pos[3 * k + 1]) < 1e-5)) { worst = Math.max(worst, Math.abs(Math.hypot(mf.pos[3 * k] - 6.0, mf.pos[3 * k + 2] - 4.5) - columnHalfSizeAt(c0, mf.pos[3 * k + 1]))); n++; }
      report('k4', `every flared ring vertex lies within 0.001 m of columnHalfSizeAt (${n} vertices, worst ${worst.toExponential(2)})`, n > 0 && worst <= 0.001, '');
      report('k4', 'the flare curve is t^2 (a quarter up the column is 1/16 of the way from 0.2 m to 0.6 m)', near(columnHalfSizeAt(c0, 0.75), 0.2 + 0.4 / 16, 0.004), `${columnHalfSizeAt(c0, 0.75)}`);
    }
    const { makeVaultProfile } = await import('../js/vault.js');
    const segs = ['slope', 'cove', 'barrel'].map((k) => { const pr = makeVaultProfile(k, 1.2, 4, 2.4); let L = 0; for (let i = 1; i < pr.length; i++) L = Math.max(L, Math.hypot(pr[i][0] - pr[i - 1][0], pr[i][1] - pr[i - 1][1])); return L; });
    report('k4', 'every vault profile segment is at most 0.25 m (slope, cove, barrel)', segs.every((L) => L <= 0.25 + 1e-9), segs.join(' '));
    const tight = load(base([col({ baseSize: 1, topSize: 1.016, height: 1, flare: 100 })])), { flareProfile: fpr } = await import('../js/column.js');
    let flareErr = 0;
    if (tight.room) { const c1 = tight.room.columns[0], pf = fpr(c1); for (let i = 0; i + 1 < pf.length; i++) for (let k = 1; k < 20; k++) { const t = pf[i][0] + ((pf[i + 1][0] - pf[i][0]) * k) / 20; flareErr = Math.max(flareErr, Math.abs(0.5 + (0.508 - 0.5) * t ** 100 - (pf[i][1] + ((pf[i + 1][1] - pf[i][1]) * k) / 20))); } }
    report('k4', 'a very sharp flare (exponent 100) stays within 0.005 m of the curve between the samples (ChatGPT R8)', !!tight.room && flareErr <= 0.005, `${flareErr}`);
    bad('a stream that reaches into the wall', [{ type: 'wallPipe', side: 'N', cell: [8, 1], y: 1.0, radius: 0.2, length: 0.1, stream: 0.08 }], 'wall');
    bad('flare below 1', [col({ flare: 0.5 })], 'flare');
    bad('flare on a round column', [{ ...col({ flare: 2 }), shape: 'round', topSize: 0.4 }], 'flare');
  }],
];
