// The areas of js/field-areas.js side by side: do all neighbours agree, can one walk over every border, and does it stay so when
// areas are let go and made again? node workbench/field-seam-check.mjs [seed] [i,j]   (nine areas round i,j; else round the start)
// PASS / FAIL lines, exit 1 on a FAIL. With --map=file.png a plan of all of them
import { World } from '../js/field-world.js';
import { PITCH, MARK_COUNT, EXIT_MARK, sideTo } from '../js/field-areas.js';
import { SIZE } from '../js/field-size.js';
import { Walker } from '../js/field-walker.js';
import { upToLeap } from '../js/field-exit.js';
import { network } from '../js/field-ways.js';
import { Signs, readsSign } from '../js/field-signs.js';
import { follow, wayTo, reached } from '../js/field-ways.js';
import { many } from './field-many.mjs';

const args = process.argv.slice(2), seed = Number(args.find((a) => /^\d+$/.test(a)) ?? 28), map = args.find((a) => a.startsWith('--map='))?.slice(6);
const [I, J] = (args.find((a) => /^-?\d+,-?\d+$/.test(a)) ?? '0,0').split(',').map(Number), D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const cells = []; for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) cells.push([i, j]);
let failed = 0;
const say = (ok, what, note) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} [${seed} ${I},${J}] ${what}: ${note}`); };
const began = performance.now(), made = await many(seed, cells), W = new World();
for (const F of made) W.add(F);
console.log(`INFO [${seed}] ${made.length} areas in ${((performance.now() - began) / 1000).toFixed(0)} s`);

// ---- each border seen from both sides
const gates = (F, [di, dj]) => JSON.stringify(F.gates.filter((g) => g.dir[0] === di && g.dir[1] === dj).map((g) => [g.x + F.ox, g.z + F.oz, g.axis, g.w]));
let borders = 0, unlike = 0, bare = 0, count = 0, both = 0, none = 0, differ = 0, agreed = 0, longest = 0, sharp = [];
for (const A of made) for (const [di, dj] of [[1, 0], [0, 1]]) {
  const B = W.get(A.area.i + di, A.area.j + dj);
  if (!B) continue;
  borders++;
  const a = gates(A, [di, dj]), n = JSON.parse(a).length;
  if (a !== gates(B, [-di, -dj])) unlike++;
  if (!n) bare++;
  count += n;
  const edge = new Map();
  for (let s = -PITCH / 2; s < PITCH / 2; s++) for (let q = PITCH / 2 - 30; q < PITCH / 2 + 30; q++) {
    const x = di ? q : s, z = di ? s : q, p = A.at(x, z), o = B.at(x - di * PITCH, z - dj * PITCH);
    if (W.areas.filter((F) => { const X = x + A.ox - F.ox, Z = z + A.oz - F.oz; return F.inside(X, Z) && !F.foreign[F.at(X, Z)]; }).length > 1) both++;
    if (!W.areaAt(x + A.ox, z + A.oz)) { if (Math.abs(s) < PITCH / 2 - 30) none++; }
    // (only where it is a wall one sees: air on one side of the line, solid on the other)
    if (!A.foreign[p] && W.areaAt(x + di + A.ox, z + dj + A.oz) === B && Boolean(A.mass[p]) !== Boolean(B.mass[o])) edge.set(q, (edge.get(q) ?? 0) + 1);
    if (!A.keep[p] || !B.keep[o] || A.mass[p] || B.mass[o]) continue;
    // (further than two metres from the line only its owner draws it, and may set the foot of a stair on it)
    if (![1, 2].some((n) => [n, -n, n * SIZE, -n * SIZE].some((e) => A.foreign[p + e] !== A.foreign[p]))) continue;
    const u = A.column(x, z)[0], v = B.column(x - di * PITCH, z - dj * PITCH)[0];
    agreed++; if (!u || !v || Math.abs(u.lo - v.lo) > 0.01) { differ++; if (sharp.length < 3) sharp.push([x + A.ox, z + A.oz, u?.lo, v?.lo]); }
  }
  longest = Math.max(longest, ...edge.values());
}
say(!unlike && !bare, 'gates', `${count} on ${borders} borders; ${unlike} borders seen unlike, ${bare} without any`);
say(!both, 'whose ground', `${both} tiles claimed twice, ${none} by none (solid)`);
// (a gap of one tile beside the way is shut by the side that sees it, js/field.js fillSlits: a tile or two an area)
say(differ <= 4 && agreed > 0, 'ground at the gates', `${differ} of ${agreed} tiles differ ${JSON.stringify(sharp)}`);
say(longest < 60, 'form of the borders', `at most ${longest} of ${PITCH} m of wall in one plane`);

// ---- where air meets air over a border, corners too
let open = 0, cliff = 0, wet = 0, lintel = 0; const uneven = []; const bad = [], half = PITCH * 1.5;
for (let z = J * PITCH - half; z < J * PITCH + half; z++) for (let x = I * PITCH - half; x < I * PITCH + half; x++) {
  const P = W.areaAt(x, z);
  if (P) for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const Q = W.areaAt(x + dx, z + dz);
    if (!Q || P === Q) continue;
    for (const s of W.column(x, z)) for (const t of W.column(x + dx, z + dz)) if (Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > 0.3) {
      open++; if (Math.abs(s.lo - t.lo) > 0.41) { cliff++; bad.push([x, z, s.lo, t.lo]); } else if (Math.abs(s.hi - t.hi) > 0.05) { lintel++; uneven.push([x, z, s.hi, t.hi]); }
      if ((s.wl === s.wl) !== (t.wl === t.wl) || (s.wl === s.wl && Math.abs(s.wl - t.wl) > 0.02)) { wet++; bad.push([x, z, 'water', s.wl, t.wl]); }
    }
  }
}
say(open > 0 && !cliff && !wet, 'over the borders', `${open} m open, ${cliff} cliffs, ${wet} water edges ${JSON.stringify(bad.slice(0, 3))}`);
say(!lintel, 'ceilings over the borders', `${lintel} of ${open} m open with the ceiling higher on one side ${JSON.stringify(uneven.slice(0, 3))}`);

// ---- from the middle one gets to every gate, and round every corner
const key = (x, z, n) => ((z + 4096) * 16384 + x + 4096) * 16 + n, M = W.get(I, J), first = [M.start[0] + M.ox, M.start[1] + M.oz], got = new Set([key(...first, 0)]), queue = [[...first, 0]];
for (const [x, z, n] of queue) { const s = W.column(x, z)[n]; for (const [dx, dz] of D4) W.column(x + dx, z + dz).forEach((t, m) => { const d = t.lo - s.lo, k = key(x + dx, z + dz, m); if (got.has(k) || d > 0.451 || -d > 0.701 || Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) < 1.9 || W.blockedBy(x + dx + 0.5, z + dz + 0.5, t.lo)) return; got.add(k); queue.push([x + dx, z + dz, m]); }); }
const inner = made.flatMap((F) => F.gates.filter((g) => W.get(F.area.i + g.dir[0], F.area.j + g.dir[1])).map((g) => [g.x + F.ox, g.z + F.oz])), shut = inner.filter(([x, z]) => !got.has(key(x, z, 0)));
say(!shut.length, 'gates open', `${inner.length - shut.length} of ${inner.length} ${JSON.stringify(shut.slice(0, 3))}`);

// ---- where the signs send one over a border there is floor on the other side
let leads = 0; const astray = [];
for (const A of made) {
  const net = network(A);
  for (const side of D4) {
    const B = W.get(A.area.i + side[0], A.area.j + side[1]);
    if (!B) continue;
    const { to } = wayTo(A, net, side);
    to.forEach((d, a) => {
      const b = d < 0 ? -1 : net.next[a * 4 + d], tile = net.tile[b];
      if (b < 0 || A.foreign[net.tile[a]] || !A.foreign[tile]) return;
      const x = (tile % SIZE) - SIZE / 2 + A.ox, z = Math.floor(tile / SIZE) - SIZE / 2 + A.oz, y = net.spans[b].lo;
      if (!W.areaAt(x, z)) return;   // (beyond the nine)
      leads++; if (!W.column(x, z).some((q) => Math.abs(q.lo - y) < 0.45)) astray.push([x, y, z]);
    });
  }
}
say(leads > 0 && !astray.length, 'signs over the borders', `${astray.length} of ${leads} ends lead to a wall ${JSON.stringify(astray.slice(0, 3))}`);

// ---- the body walks the way through each area, there and back
function walk(line) {
  const p = new Walker(); let stuck = 0, metres = 0, frames = 0; const at = [];
  p.teleport(W, line[0].x + 0.5, line[0].z + 0.5, 0, line[0].y);
  let last = line[0];
  for (const q of line.slice(1)) {
    if (Math.abs(q.x - last.x) + Math.abs(q.z - last.z) > 1) p.teleport(W, q.x + 0.5, q.z + 0.5, p.yaw, q.y);   // (the way went out over a border with nothing beyond)
    last = q;
    let n = 0;
    for (; (p.air || Math.hypot(p.x - q.x - 0.5, p.z - q.z - 0.5) > 0.2) && n < 400; n++) { p.yaw = Math.atan2(-(q.x + 0.5 - p.x), -(q.z + 0.5 - p.z)); const { x, z } = p; p.update(W, 1 / 60, { x: 0, z: 1, run: false }); metres += Math.hypot(p.x - x, p.z - z); frames++; }
    if (n >= 400 || Math.abs(p.floorH - q.y) > 0.8) { stuck++; at.push([q.x, q.z, q.y]); p.teleport(W, q.x + 0.5, q.z + 0.5, p.yaw, q.y); }
  }
  return { stuck, metres, at };
}
{
  let metres = 0, stuck = 0; const at = [];
  for (const F of made) { const line = F.line.map((p) => ({ x: p.x + F.ox, z: p.z + F.oz, y: p.y })).filter((p) => W.areaAt(p.x, p.z)); if (line.length < 2) { stuck++; at.push(['no way', F.area.i, F.area.j]); continue; } for (const l of [line, [...line].reverse()]) { const r = walk(l); metres += r.metres; stuck += r.stuck; at.push(...r.at); } }
  say(!stuck, 'ways walked', `${(metres / 1000).toFixed(1)} km there and back, stuck ${stuck} ${JSON.stringify(at.slice(0, 3))}`);
  if (W.marks.length === MARK_COUNT) { const r = walk(W.line), b = walk([...upToLeap(W, W.line)].reverse()); say(!r.stuck && !b.stuck, 'main line', `${r.metres.toFixed(0)} m there, stuck ${r.stuck}; back ${b.stuck} ${JSON.stringify([...r.at, ...b.at].slice(0, 3))}`); }
}

// ---- signs alone lead to the way out, from the start and from each area beside it
if (W.marks.length === MARK_COUNT) {
  const parts = made.map((F) => ({ F, A: F, net: network(F), ways: new Map() })), wayOf = (P, goal) => {
    const k = P.F.marks.findIndex((m) => m.n === goal), to = k >= 0 ? k : sideTo(P.F.area.i, P.F.area.j, goal), name = String(to);
    if (!P.ways.has(name)) P.ways.set(name, wayTo(P.F, P.net, to));
    return P.ways.get(name);
  };
  const lost = [], far = []; let worst = 0;
  for (const from of made) {
    for (const P of parts) P.signs = new Signs(P.F, P.net);
    const s0 = from.line.find((p) => W.areaAt(p.x + from.ox, p.z + from.oz) === from);
    let x = s0.x + from.ox, z = s0.z + from.oz, y = s0.y, goal = 0, steps = 0, dark = 0, home = false, P = null; const trail = [];
    for (; steps < 9000 && !home; steps++) {
      while (goal < EXIT_MARK && reached(W.marks.find((m) => m.n === goal), x, z)) goal++;
      P = follow(P, parts.find((p) => p.F === W.areaAt(x, z)), x, z, y, (p) => wayOf(p, goal)); if (!P) break;
      const { F, net } = P, way = wayOf(P, goal), lx = x - F.ox, lz = z - F.oz;
      for (let k = 0; k < 4; k++) P.signs.update({ x: lx + 0.5, z: lz + 0.5, y }, goal, way);
      dark = P.signs.all.some((s) => s.goal === goal && readsSign(F, lx + 0.5, lz + 0.5, y, s)) ? 0 : dark + 1; worst = Math.max(worst, dark);
      const id = net.first[F.at(lx, lz)] + F.column(lx, lz).findIndex((s) => Math.abs(s.lo - y) < 0.05), d = way.to[id];
      trail.push([x, z, y, d, way.left[id], F.area.i, F.area.j]);
      if (d < 0) {
        if (F.marks.some((m) => m.n === goal)) { home = goal === EXIT_MARK; if (!home) goal++; continue; }
        const side = sideTo(F.area.i, F.area.j, goal), g = [side, ...D4].find(([a, b]) => W.areaAt(x + a, z + b) !== F && W.column(x + a, z + b).length) ?? side;   // over the border
        x += g[0]; z += g[1]; const s = W.column(x, z)[0]; if (!s) break; y = s.lo; continue;
      }
      x += D4[d][0]; z += D4[d][1]; y = net.spans[net.next[id * 4 + d]].lo;
    }
    if (!home && args.includes('--trace')) console.log('trace', from.area.i, from.area.j, x, z, y, 'area', W.areaAt(x, z)?.area.i, W.areaAt(x, z)?.area.j, 'last', JSON.stringify(trail.slice(-8)));
    if (home) far.push(steps); else lost.push([from.area.i, from.area.j, 'to', goal, 'at', x, z]);
  }
  say(!lost.length, 'signs to the way out', `from ${far.length} of ${made.length} areas, ${Math.min(...far)}-${Math.max(...far)} steps, at most ${worst} without one in view ${JSON.stringify(lost)}`);
}

// ---- let go and made again: nothing is left behind, nothing is other than before
{
  const print = () => JSON.stringify([W.columns.length, W.windows.length, W.lamps.length, [...W.by.values()].filter((l) => l.length).length, W.line.length, W.marks.map((m) => [m.n, m.step]), W.shafts.length, W.chambers.length]), was = print(), F = made.at(-1), x = F.gates[0].x + F.ox, z = F.gates[0].z + F.oz, before = JSON.stringify(W.column(x, z));
  for (const A of [F, made[4], made[5]]) W.drop(A);
  const gone = !W.column(x, z).length && ![...W.by.values()].flat().some((c) => !W.areas.includes(c.of));
  const [again] = await many(seed, [[F.area.i, F.area.j]]);
  for (const A of [again, made[5], made[4]]) W.add(A);
  // (only now: taking an area in ends the ways that go nowhere, in the first one as in this)
  let other = 0; for (let k = 0; k < F.mass.length; k += 7) { const a = (k % 384) - 192, b = Math.floor(k / 384) - 192; if (JSON.stringify(F.column(a, b).map((s) => [s.lo, s.hi, s.wl])) !== JSON.stringify(again.column(a, b).map((s) => [s.lo, s.hi, s.wl]))) other++; }
  say(gone && !other && print() === was && JSON.stringify(W.column(x, z)) === before, 'let go and made again', `${gone ? 'all gone' : 'remains left'}, ${other} columns other than before, ${print() === was ? 'same count of things' : `${was} -> ${print()}`}`);
}

if (map) {
  const { deflateSync } = await import('node:zlib'), { writeFileSync } = await import('node:fs'), S = PITCH * 3, raw = Buffer.alloc((S * 3 + 1) * S);
  for (let j = 0; j < S; j++) for (let i = 0; i < S; i++) {
    const x = i + I * PITCH - half, z = j + J * PITCH - half, s = W.column(x, z)[0], me = W.areaAt(x, z), seam = me && [[1, 0], [0, 1]].some(([a, b]) => { const o = W.areaAt(x + a, z + b); return o && o !== me; });
    let c = !s || s.k !== 0 ? [24, 27, 32] : s.wl === s.wl ? [60, 130 + 20 * Math.min(3, s.wl - s.lo), 190] : [150 + s.lo * 9, 158 + s.lo * 6, 140 - s.lo * 5];
    if (seam) c = [255, 90, 60];
    c.forEach((v, k) => { raw[j * (S * 3 + 1) + 1 + i * 3 + k] = Math.max(0, Math.min(255, v)); });
  }
  const dot = (x, z, c, n) => { for (let b = -n; b <= n; b++) for (let a = -n; a <= n; a++) { const i = x - I * PITCH + half + a, j = z - J * PITCH + half + b; if (i >= 0 && j >= 0 && i < S && j < S) raw.set(c, j * (S * 3 + 1) + 1 + i * 3); } };
  for (const p of W.line) dot(p.x, p.z, [255, 214, 70], 0);
  for (const [x, z] of inner) dot(x, z, [255, 255, 255], 3);
  const crc = (b) => { let c = -1; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const part = (t, d) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, d.length + 8)), d.length + 8); return b; }, head = Buffer.alloc(13);
  head.writeUInt32BE(S); head.writeUInt32BE(S, 4); head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(map, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]));
}
console.log(`${failed ? 'FAIL' : 'OK'}: ${failed} failed`);
process.exitCode = failed ? 1 : 0;
