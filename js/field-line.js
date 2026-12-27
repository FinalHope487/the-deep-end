// The main line through the finished world of js/field.js, over whatever floors there are: up the winding gallery of one
// landmark, across an upper land, down a long stair to the next. Every other place then knows how far off the line it is and
// which way leads back to it. Each leg keeps off the ground of those before it, as far as that is no great way round. leg, on a
// span of the line: which legs run over it, a bit for each landmark in the order of F.marks, the next for the way on to a gate.
import { SIZE, HALF } from './field-size.js';
import { cameBy, trodden } from './field-signs.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], UP = 0.451, DOWN = 0.701, HEAD = 1.9, FAR = 9999;   // FAR: no way to the line
const SHUN = [12, 6, 3], ROUND = 1.7, SPARE = 60;  // what a step on such ground costs besides, tried in turn; how much longer than the short way a leg may be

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
  return { spans, tile, first, next, lo: Float64Array.from(spans, (s) => s.lo) };
}

export function layLine(F) {
  const net = network(F), { spans, tile, first, next } = net, M = spans.length;
  const idAt = (x, z, pick) => { const i = F.at(x, z); let b = -1; for (let a = first[i]; a < first[i + 1]; a++) if (b < 0 || pick(spans[a], spans[b])) b = a; return b; };
  const start = idAt(...F.start, (a, b) => a.lo < b.lo), got = new Uint8Array(M), q = [start];
  got[start] = 1;
  for (const a of q) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && !got[b]) { got[b] = 1; q.push(b); } }
  // what a step costs: the middle of broad dry ground is the way to go
  const cost = new Uint8Array(M), core = F.marks[0];
  for (let a = 0; a < M; a++) { let c = 2; for (let d = 0; d < 4; d++) if (next[a * 4 + d] < 0) c += 3; const s = spans[a]; if (s.wl === s.wl) c += s.wl - s.lo > 0.5 ? 3 : 1; if (F.mass[tile[a]] !== 1 && s.k === 2) c += 9; if (core && Math.hypot((tile[a] % SIZE) - HALF + 0.5 - core.x, Math.floor(tile[a] / SIZE) - HALF + 0.5 - core.z) < 4.5) c += 200; cost[a] = c; }
  const route = (from, to, old = null, shun = 0) => {
    const best = new Int32Array(M * 4).fill(0x7fffffff), back = new Int32Array(M * 4).fill(-1), buckets = [];
    const put = (k, c) => { (buckets[c] ??= []).push(k); };
    for (let d = 0; d < 4; d++) { best[from * 4 + d] = 0; put(from * 4 + d, 0); }
    for (let c = 0; c < buckets.length; c++) for (const k of buckets[c] ?? []) {
      if (best[k] !== c) continue;
      const a = k >> 2, d = k & 3;
      if (a === to) { const out = []; for (let p = k; p >= 0; p = back[p]) if (out.at(-1) !== p >> 2) out.push(p >> 2); return out.reverse(); }
      for (let e = 0; e < 4; e++) { const b = next[a * 4 + e]; if (b < 0) continue; const w = c + cost[b] + (e === d ? 0 : 14) + (old?.[b] ? shun : 0), t = b * 4 + e; if (w < best[t]) { best[t] = w; back[t] = k; put(t, w); } }
      if (c > 60000) break;
    }
    return [];
  };
  F.line = [];
  const track = new Set(), place = (a) => ({ x: (tile[a] % SIZE) - HALF, z: Math.floor(tile[a] / SIZE) - HALF, y: spans[a].lo });
  const came = [];   // where one has been who follows it
  let at = start;
  // the way on that goes least over old ground, of those that are not too long
  const onward = (from, to) => {
    const short = route(from, to);
    if (!came.length || !short.length) return short;
    const old = trodden(net, came, place(from)), again = (leg) => leg.reduce((n, a) => n + old[a], 0), most = Math.max(short.length * ROUND, short.length + SPARE);
    let best = short, n = again(short);
    for (const shun of n ? SHUN : []) { const leg = route(from, to, old, shun), k = again(leg); if (leg.length <= most && k < n) { best = leg; n = k; } }
    return best;
  };
  const walked = (n, leg) => { for (const a of leg) { cost[a] = 1; if (F.marks.length) spans[a].leg = (spans[a].leg ?? 0) | (1 << n); } };
  F.marks.forEach((m, n) => {
    // the first and third landmark are reached at the top of their gallery, the others at the foot
    let to = -1;
    const S = F.shafts[n];
    if (m.n % 2 === 0) for (let z = S.z; z < S.z + S.w; z++) for (let x = S.x; x < S.x + S.w; x++) { const i = F.at(x, z); for (let a = first[i]; a < first[i + 1]; a++) if (got[a] && spans[a].k === 3 && next[a * 4] >= 0 && next[a * 4 + 1] >= 0 && next[a * 4 + 2] >= 0 && next[a * 4 + 3] >= 0 && (to < 0 || spans[a].lo > spans[to].lo)) to = a; }
    // (where no gallery has come about: at the foot, and beside the thick core, not in it)
    if (to < 0) for (const [a, c] of m.n === 0 ? [[5, 0], [-5, 0], [0, 5], [0, -5], [4, 4], [-4, 4], [4, -4], [-4, -4]] : []) { const id = idAt(m.x + a, m.z + c, (p, q) => p.lo < q.lo); if (id >= 0 && got[id]) { to = id; break; } }
    if (to < 0) to = idAt(m.x, m.z, (a, b) => a.lo < b.lo);
    const leg = onward(at, to);
    // where it comes back it runs in its own track, not beside it
    for (const a of leg) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0) for (const c of [b, next[b * 4 + ((d + 1) % 4)], next[b * 4 + d]]) if (c >= 0 && !track.has(c)) { track.add(c); cost[c] = Math.min(200, cost[c] + 12); } }
    walked(n, leg); came.push(...cameBy(m, leg.map(place)));
    // (the signs lead over the border by the nearest gate, the line by one: to the first landmark one may have come from any of them)
    if (!n && F.from) {
      F.byways = F.gates.filter((g) => g !== F.from && String(g.dir) === String(F.from.dir)).flatMap((g) => { const id = idAt(g.x, g.z, (a, b) => a.lo < b.lo); return got[id] ? cameBy(m, route(id, to).map(place)) : []; });
      came.push(...F.byways);
    }
    if (leg.length) { F.line.push(...(F.line.length ? leg.slice(1) : leg)); at = to; }
    m.step = F.line.length - 1; m.at = [(tile[to] % SIZE) - HALF, spans[to].lo, Math.floor(tile[to] / SIZE) - HALF];
  });
  for (const g of F.stops ?? []) { const to = idAt(g.x, g.z, (a, b) => a.lo < b.lo), leg = F.marks.length ? onward(at, to) : route(at, to); walked(F.marks.length, leg); if (leg.length) { F.line.push(...(F.line.length ? leg.slice(1) : leg)); at = to; } }
  // how far everything is from the line, and the direction home
  const ring = [...new Set(F.line)];
  for (const s of spans) { s.far = FAR; s.home = -1; s.line = false; }
  for (const a of ring) { spans[a].far = 0; spans[a].line = true; }
  for (const a of ring) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && spans[b].far === FAR && next[b * 4 + ((d + 2) % 4)] === a) { spans[b].far = spans[a].far + 1; spans[b].home = (d + 2) % 4; ring.push(b); } }
  F.line = F.line.map(place);
}
