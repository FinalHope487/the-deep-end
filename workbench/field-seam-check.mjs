// Two areas of js/field-areas.js side by side: do they agree at the border, and can one walk over it and back?
// node workbench/field-seam-check.mjs [seed]   PASS / FAIL lines, exit 1 on a FAIL. With --map=file.png a plan of both
import { Field, SIZE } from '../js/field.js';
import { World, SAMPLE, BORDER } from '../js/field-world.js';
import { PITCH } from '../js/field-areas.js';
import { Player } from '../js/player.js';
import { network } from '../js/field-line.js';
import { wayTo, Signs, readsSign, reached } from '../js/field-signs.js';

const seed = Number(process.argv.find((a) => /^\d+$/.test(a)) ?? 28), map = process.argv.find((a) => a.startsWith('--map='))?.slice(6);
const make = (n) => { const t = performance.now(), F = new Field(seed, SAMPLE[n]); return [F, performance.now() - t]; };
const [B, tb] = make(1), [A, ta] = make(0), W = new World().add(A).add(B);   // the second first: the order must not matter
let failed = 0;
const say = (ok, what, note) => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} [${seed}] ${what}: ${note}`); };
console.log(`INFO [${seed}] made in ${(ta / 1000).toFixed(1)} and ${(tb / 1000).toFixed(1)} s`);

const gates = (F) => JSON.stringify(F.gates.map((g) => [g.x + F.ox, g.z + F.oz, g.axis, g.w]));
say(A.gates.length > 0 && gates(A) === gates(B), 'gates', `${A.gates.length}, ${gates(A) === gates(B) ? 'the same from both sides' : `${gates(A)} against ${gates(B)}`}`);

let both = 0, none = 0, differ = 0, agreed = 0;
for (let z = -BORDER; z < BORDER; z++) for (let x = BORDER - 30; x < BORDER + 30; x++) {
  const a = A.at(x, z), b = B.at(x - PITCH, z);
  if (!A.foreign[a] && !B.foreign[b]) both++;
  if (A.foreign[a] && B.foreign[b]) none++;
  if (!A.keep[a] || !B.keep[b] || A.mass[a] || B.mass[b]) continue;
  const p = A.column(x, z)[0], q = B.column(x - PITCH, z)[0];
  agreed++; if (!p || !q || Math.abs(p.lo - q.lo) > 0.01) differ++;
}
say(!both, 'whose ground', `${both} tiles claimed by both, ${none} by neither (solid)`);
say(!differ && agreed > 0, 'ground at the gates', `${differ} of ${agreed} tiles differ`);

// where air meets air over the border: no cliff, no water standing against nothing, and how straight is the border?
let open = 0, cliff = 0, wet = 0;
const edge = new Map();
for (let z = -BORDER; z < BORDER; z++) for (let x = BORDER - 40; x < BORDER + 40; x++) {
  const P = W.areaAt(x, z);
  for (const [dx, dz] of [[1, 0], [0, 1]]) {
    const Q = W.areaAt(x + dx, z + dz);
    if (!P || !Q || P === Q) continue;
    if (dx) edge.set(x, (edge.get(x) ?? 0) + 1);
    for (const s of W.column(x, z)) for (const t of W.column(x + dx, z + dz)) if (Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) > 0.3) {
      open++; if (Math.abs(s.lo - t.lo) > 0.41) cliff++;
      if ((s.wl === s.wl) !== (t.wl === t.wl) || (s.wl === s.wl && Math.abs(s.wl - t.wl) > 0.02)) wet++;
    }
  }
}
say(open > 0 && !cliff && !wet, 'over the border', `${open} m open, ${cliff} cliffs, ${wet} water edges`);
const longest = Math.max(...edge.values()), xs = [...edge.keys()];
say(longest < 100, 'form of the border', `wanders over ${Math.max(...xs) - Math.min(...xs)} m, at most ${longest} of ${BORDER * 2} m in one plane`);

// the body goes the whole line, over the border, and back
function walk(line) {
  const p = new Player(); let stuck = 0, metres = 0, frames = 0;
  p.teleport(W, line[0].x + 0.5, line[0].z + 0.5, 0, line[0].y);
  for (const q of line.slice(1)) {
    let n = 0;
    for (; Math.hypot(p.x - q.x - 0.5, p.z - q.z - 0.5) > 0.2 && n < 240; n++) { p.yaw = Math.atan2(-(q.x + 0.5 - p.x), -(q.z + 0.5 - p.z)); const { x, z } = p; p.update(W, 1 / 60, { x: 0, z: 1, run: false }); metres += Math.hypot(p.x - x, p.z - z); frames++; }
    if (n >= 240 || Math.abs(p.floorH - q.y) > 0.8) { stuck++; p.teleport(W, q.x + 0.5, q.z + 0.5, p.yaw, q.y); }
  }
  return { stuck, note: `${metres.toFixed(0)} m, ${(frames / 3600).toFixed(1)} min, stuck ${stuck}` };
}
const there = walk(W.line), back = walk([...W.line].reverse());
say(!there.stuck && !back.stuck, 'line over both areas', `there ${there.note}; back ${back.note}`);

// every gate can be walked to from the start, and ground lies beyond
const got = new Set(), queue = [[...W.start, 0]], key = (x, z, n) => `${x},${z},${n}`;
got.add(key(...queue[0]));
for (const [x, z, n] of queue) { const s = W.column(x, z)[n]; for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) W.column(x + dx, z + dz).forEach((t, m) => { const d = t.lo - s.lo, k = key(x + dx, z + dz, m); if (got.has(k) || d > 0.451 || -d > 0.701 || Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) < 1.9 || W.blockedBy(x + dx + 0.5, z + dz + 0.5, t.lo)) return; got.add(k); queue.push([x + dx, z + dz, m]); }); }
const through = A.gates.filter((g) => got.has(key(g.x, g.z, 0))).length;
say(through === A.gates.length, 'gates open', `${through} of ${A.gates.length}; ${queue.filter(([x]) => x > BORDER + 30).length} m2 beyond`);

// signs alone lead from the start to the way out: from sign to sign, each the next one's reader
{
  const parts = [A, B].map((F) => { const net = network(F), ways = {}; F.marks.forEach((m, k) => { ways[m.n] = wayTo(F, net, k); }); ways.gate = wayTo(F, net, 'gate'); return { F, net, ways, signs: new Signs(F, net) }; });
  let [x, z] = W.start, y = W.column(x, z)[0].lo, goal = 0, steps = 0, dark = 0, worst = 0, home = false;
  for (; steps < 6000 && !home; steps++) {
    const m = W.marks[goal];
    if (goal < 3 && reached(m, x, z)) goal++;
    const P = parts.find((p) => p.F === W.areaAt(x, z)), { F, net } = P, way = P.ways[goal] ?? P.ways.gate, lx = x - F.ox, lz = z - F.oz;
    for (let k = 0; k < 4; k++) P.signs.update({ x: lx + 0.5, z: lz + 0.5, y }, goal, way);
    dark = P.signs.all.some((s) => s.goal === goal && readsSign(F, lx + 0.5, lz + 0.5, y, s)) ? 0 : dark + 1; worst = Math.max(worst, dark);
    const c = F.column(lx, lz), id = net.first[F.at(lx, lz)] + c.findIndex((s) => Math.abs(s.lo - y) < 0.05), d = way.to[id];
    if (d < 0) { home = goal === 3; if (home) break; const g = [[1, 0], [0, 1], [-1, 0], [0, -1]].find(([a, b]) => W.areaAt(x + a, z + b) !== F && W.column(x + a, z + b).length); if (!g) { x += F === A ? 1 : -1; } else { x += g[0]; z += g[1]; } const s = W.column(x, z)[0]; if (!s) break; y = s.lo; continue; }
    [[1, 0], [0, 1], [-1, 0], [0, -1]].forEach(([a, b], k) => { if (k === d) { x += a; z += b; } }); y = net.spans[net.next[id * 4 + d]].lo;
  }
  say(home, 'signs over both areas', `${home ? 'to the way out' : `lost on the way to ${goal} at ${x},${z}`} in ${steps} steps, at most ${worst} without one in view`);
}

if (map) {
  const { deflateSync } = await import('node:zlib'), { writeFileSync } = await import('node:fs'), Q = 3, w = PITCH * 2 * Q, h = PITCH * Q, raw = Buffer.alloc((w * 3 + 1) * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
    const x = Math.floor(i / Q) - BORDER, z = Math.floor(j / Q) - BORDER, s = W.column(x, z)[0], me = W.areaAt(x, z), seam = me && [[1, 0], [0, 1]].some(([a, b]) => { const o = W.areaAt(x + a, z + b); return o && o !== me; });
    let c = !s || s.k !== 0 ? [24, 27, 32] : s.wl === s.wl ? [60, 130 + 20 * Math.min(3, s.wl - s.lo), 190] : [150 + s.lo * 9, 158 + s.lo * 6, 140 - s.lo * 5];
    if (seam) c = [255, 90, 60];
    c.forEach((v, k) => { raw[j * (w * 3 + 1) + 1 + i * 3 + k] = Math.max(0, Math.min(255, v)); });
  }
  for (const p of W.line) for (let b = 0; b < Q; b++) for (let a = 0; a < Q; a++) { const i = (p.x + BORDER) * Q + a, j = (p.z + BORDER) * Q + b; if (i >= 0 && j >= 0 && i < w && j < h) raw.set([255, 214, 70], j * (w * 3 + 1) + 1 + i * 3); }
  const crc = (b) => { let c = -1; for (const v of b) { c ^= v; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; } return ~c >>> 0; };
  const part = (t, d) => { const b = Buffer.alloc(d.length + 12); b.writeUInt32BE(d.length); b.write(t, 4); d.copy(b, 8); b.writeUInt32BE(crc(b.subarray(4, d.length + 8)), d.length + 8); return b; }, head = Buffer.alloc(13);
  head.writeUInt32BE(w); head.writeUInt32BE(h, 4); head.set([8, 2, 0, 0, 0], 8);
  writeFileSync(map, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), part('IHDR', head), part('IDAT', deflateSync(raw)), part('IEND', Buffer.alloc(0))]));
}
console.log(`${failed ? 'FAIL' : 'OK'}: ${failed} failed, square of ${SIZE} m each`);
process.exitCode = failed ? 1 : 0;
