// STAGE 2, asked of the finished ground
// Ways over the finished ground: which way leads to a goal, whose way one is on, what has been walked already. It only reads, and keeps
// nothing. net: network(F). Of use to signs, line, checks and page alike, and belongs to none of them.
import { SIZE, HALF } from './field-size.js';
import { EXIT_MARK } from './field-areas.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], UP = 0.451, DOWN = 0.701, HEAD = 1.9;   // what a body climbs, drops and needs above it
// numbers every span and lists where a body can go from it: next[id * 4 + d], -1 for nowhere; lo: its height,
// for floors may be taken away later (World.lookouts) and the numbers of spans no longer be the places in a column
export function network(F) {
  const N = SIZE * SIZE, spans = [], tile = [], first = new Int32Array(N + 1);
  for (let i = 0; i < N; i++) { first[i] = spans.length; for (const s of F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) { spans.push(s); tile.push(i); } }
  first[N] = spans.length;
  const next = new Int32Array(spans.length * 4).fill(-1);
  for (let a = 0; a < spans.length; a++) {
    const s = spans[a], i = tile[a], x = i % SIZE, z = Math.floor(i / SIZE);
    for (let d = 0; d < 4; d++) {
      const X = x + D4[d][0], Z = z + D4[d][1];
      if (X < 0 || Z < 0 || X >= SIZE || Z >= SIZE) continue;
      const o = Z * SIZE + X;
      for (let b = first[o]; b < first[o + 1]; b++) { const t = spans[b], up = t.lo - s.lo; if (F.sunk?.get(o) !== t.lo && up <= UP && -up <= DOWN && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) { next[a * 4 + d] = b; break; } }
    }
  }
  // off the end of the board over the abyss one way only, down to the bed (js/field-exit.js)
  for (const { leap: l } of F.marks ?? []) if (l) {
    const d = D4.findIndex(([x, z]) => x === l.dx && z === l.dz), at = (x, z, y) => { const i = F.at(x, z); for (let a = first[i]; a < first[i + 1]; a++) if (Math.abs(spans[a].lo - y) < 0.05) return a; return -1; };
    for (const s of [-1, 0, 1]) { const a = at(l.x + l.dz * s, l.z + l.dx * s, l.y), b = at(l.to.x + l.dz * s, l.to.z + l.dx * s, l.to.y); if (a >= 0 && b >= 0) next[a * 4 + d] = b; }
  }
  return { spans, tile, first, next, lo: Float64Array.from(spans, (s) => s.lo) };
}

// at which end of its strip a way comes to the ground of the other area: true, where p is greatest. (The border has corners: a way
// to the area in the east may well cross it going south)
export const outward = (F, o) => { const own = (p) => { let n = 0; for (let s = 0; s < o.w; s++) if (!F.foreign[F.at(...(o.axis ? [o.side + s, p] : [p, o.side + s]))]) n++; return n; }, a = own(o.from), b = own(o.to - 1); return a === b ? o.dir[o.axis] > 0 : a > b; };
// has one got to landmark m? Its whole shaft counts, with the gallery round it, on any storey
export const reached = (m, x, z, half = 13.5) => Math.max(Math.abs(x - m.x), Math.abs(z - m.z)) < half;
// of a leg of the main line, the part one walks who follows the signs: once in the shaft of landmark m he is led on to the next, the rest goes up its gallery
export const cameBy = (m, leg) => { const n = leg.findIndex((p) => reached(m, p.x, p.z)); return n < 0 ? leg : leg.slice(0, n + 1); };
// the ground beside where one came by, but not round `from`, where one sets out. net: network(F). -> 1 for each such span
const BESIDE = 5, LEAVING = 20;   // metres
export function trodden({ spans, first }, came, from) {
  const old = new Uint8Array(spans.length);
  for (const p of came) for (let c = -BESIDE; c <= BESIDE; c++) for (let e = -BESIDE; e <= BESIDE; e++) {
    const x = p.x + e, z = p.z + c, i = (z + HALF) * SIZE + x + HALF;
    if (e * e + c * c >= BESIDE * BESIDE || x < -HALF || z < -HALF || x >= HALF || z >= HALF || Math.hypot(x - from.x, z - from.z) < LEAVING) continue;
    for (let b = first[i]; b < first[i + 1]; b++) if (Math.abs(spans[b].lo - p.y) < 3) old[b] = 1;
  }
  return old;
}

// Which way to go from every place to a goal. net: network(F). -> for every span the step to take (0-3 as in
// D4), -1 at the goal and where no way leads there, and how many steps are left. The leg of the main
// line that leads to this goal is by far the cheapest, so from anywhere else it is the short way back to that. Ground of
// the next area is no short cut, or two areas would send one to and fro over their border
// goal: the number of a landmark of F, 'v' and the number of a sight on the way to the first of them (F.vias), or a side [di, dj] with an area beyond
export function wayTo(F, net, goal) {
  const { spans, tile, first, next } = net, M = spans.length, via = typeof goal === 'string' ? F.vias[Number(goal.slice(1))] : null, m = via ?? F.marks[goal], last = m?.n === EXIT_MARK, to = new Int8Array(M).fill(-1), left = new Uint16Array(M).fill(65535), best = new Int32Array(M).fill(0x7fffffff), buckets = [];
  const X = (a) => (tile[a] % SIZE) - HALF, Z = (a) => Math.floor(tile[a] / SIZE) - HALF, stuck = new Uint8Array(M);
  for (let a = 0; a < M; a++) stuck[a] = (!m && F.agreed && F.foreign[tile[a]] && !F.agreed[tile[a]]) || F.blockedBy(X(a) + 0.5, Z(a) + 0.5, spans[a].lo) ? 1 : 0;   // (of the next area's ground only what both have agreed on is sure to be there)
  // n: the leg that leads there, if there is one
  const n = via ? F.marks.length + 1 + F.vias.indexOf(via) : m ? goal : F.marks.length && String(F.area?.to) === String(goal) ? F.marks.length : -1, own = n < 0 ? 0 : 1 << n;
  // Off the leg that leads there the shortest walk back to it counts, and hardly how pleasant that is: one who strays wants to be on
  // the right way again. Joining it further on is worth it only where that costs few steps more
  const cost = (a) => {
    if (F.foreign[tile[a]]) return 60;
    if (own && spans[a].leg & own) return 1;
    if (!own && spans[a].line) return 2;
    let c = own ? 8 : 3;
    for (let d = 0; d < 4; d++) if (next[a * 4 + d] < 0) c += own ? 1 : 3;
    return c + (spans[a].wl - spans[a].lo > 0.5 ? 3 : 0);
  };
  // the ways out to another area: its gates on the ground, never a way storeys up over them, which may end at the border
  const doors = m ? [] : F.gates.filter((g) => g.dir[0] === goal[0] && g.dir[1] === goal[1]).map((g) => ({ ...g, y: Math.min(...F.column(g.x, g.z).map((q) => q.lo)) }));
  const put = (a, c) => { best[a] = c; (buckets[c] ??= []).push(a); };
  for (let a = 0; a < M; a++) if (!stuck[a] && (!m ? F.foreign[tile[a]] && doors.some((g) => Math.abs(g.axis ? X(a) + 0.5 - g.x : Z(a) + 0.5 - g.z) <= g.w / 2 && Math.abs(g.axis ? Z(a) - g.z : X(a) - g.x) < 24 && Math.abs(spans[a].lo - g.y) < 3) : via ? spans[a].line && Math.hypot(X(a) - m.x, Z(a) - m.z) < 2.5 && Math.abs(spans[a].lo - m.y) < 0.6 : last ? Math.hypot(X(a) - m.at[0], Z(a) - m.at[2]) < 2 && Math.abs(spans[a].lo - m.at[1]) < 1 : spans[a].line && reached(m, X(a), Z(a), 12.6))) { put(a, 0); left[a] = 0; }
  for (let c = 0; c < buckets.length; c++) for (const a of buckets[c] ?? []) {
    if (best[a] !== c) continue;
    for (let d = 0; d < 4; d++) {
      const i = tile[a] - D4[d][0] - D4[d][1] * SIZE;   // who comes from there goes in direction d
      if (i < 0 || i >= SIZE * SIZE) continue;
      for (let b = first[i]; b < first[i + 1]; b++) { if (next[b * 4 + d] !== a || stuck[b]) continue; const w = c + cost(b); if (w < best[b]) { put(b, w); to[b] = d; left[b] = left[a] + 1; } }
    }
  }
  return { to, left };
}
// the number of the floor at (x, z) nearest to height y, -1 where there is none
export const spanId = (F, net, x, z, y) => {
  let k = -1;
  const i = F.at(x, z), c = F.column(x, z);
  if (c.length) for (let b = net.first[i]; b < net.first[i + 1]; b++) { const by = Math.abs(net.lo[b] - y); if (by < 0.9 && (k < 0 || by < Math.abs(net.lo[k] - y)) && c.some((s) => Math.abs(s.lo - net.lo[b]) < 0.05)) k = b; }
  return k;
};
// Whose way one follows at (x, z), y: of the area one stands in, `here`, unless the way of the one before it, `on`, only cuts across
// this ground (a border winds, and what lies behind a bend may be reached over the neighbour's ground alone). Else the two would
// send him to and fro. Both { A, net }, wayOf(part): wayTo of the goal
export function follow(on, here, x, z, y, wayOf) {
  if (!on || on === here) return here;
  const X = Math.floor(x) - on.A.ox, Z = Math.floor(z) - on.A.oz, a = on.A.inside(X, Z) ? spanId(on.A, on.net, X, Z, y) : -1;
  return a >= 0 && wayOf(on)?.to[a] >= 0 ? on : here;
}
// the place some steps on, or null at the goal
export function ahead(net, to, a, steps) {
  const b0 = a;
  for (let n = 0; n < steps && to[a] >= 0; n++) { const b = net.next[a * 4 + to[a]]; if (b < 0) break; a = b; }   // (a floor on the way may be gone since)
  return a === b0 ? null : a;
}
