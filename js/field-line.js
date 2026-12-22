// The main line through the finished world of js/field.js, over whatever floors there are: up the winding gallery of one
// landmark, across an upper land, down a long stair to the next. Every other place then knows how far off the line it is and
// which way leads back to it.
import { SIZE, HALF } from './field-size.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], UP = 0.451, DOWN = 0.701, HEAD = 1.9, FAR = 9999;   // FAR: no way to the line

// numbers every span and lists where a body can go from it: next[id * 4 + d], -1 for nowhere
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
      for (let b = first[o]; b < first[o + 1]; b++) { const t = spans[b], up = t.lo - s.lo; if (up <= UP && -up <= DOWN && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) { next[a * 4 + d] = b; break; } }
    }
  }
  return { spans, tile, first, next };
}

export function layLine(F) {
  const net = network(F), { spans, tile, first, next } = net, M = spans.length;
  const idAt = (x, z, pick) => { const i = F.at(x, z); let b = -1; for (let a = first[i]; a < first[i + 1]; a++) if (b < 0 || pick(spans[a], spans[b])) b = a; return b; };
  const start = idAt(...F.start, (a, b) => a.lo < b.lo), got = new Uint8Array(M), q = [start];
  got[start] = 1;
  for (const a of q) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && !got[b]) { got[b] = 1; q.push(b); } }
  // what a step costs: the middle of broad dry ground is the way to go
  const cost = new Uint8Array(M);
  for (let a = 0; a < M; a++) { let c = 2; for (let d = 0; d < 4; d++) if (next[a * 4 + d] < 0) c += 3; const s = spans[a]; if (s.wl === s.wl) c += s.wl - s.lo > 0.5 ? 3 : 1; if (F.mass[tile[a]] !== 1 && s.k === 2) c += 9; if (Math.hypot((tile[a] % SIZE) - HALF + 0.5 - F.marks[0].x, Math.floor(tile[a] / SIZE) - HALF + 0.5 - F.marks[0].z) < 4.5) c += 200; cost[a] = c; }
  const route = (from, to) => {
    const best = new Int32Array(M * 4).fill(0x7fffffff), back = new Int32Array(M * 4).fill(-1), buckets = [];
    const put = (k, c) => { (buckets[c] ??= []).push(k); };
    for (let d = 0; d < 4; d++) { best[from * 4 + d] = 0; put(from * 4 + d, 0); }
    for (let c = 0; c < buckets.length; c++) for (const k of buckets[c] ?? []) {
      if (best[k] !== c) continue;
      const a = k >> 2, d = k & 3;
      if (a === to) { const out = []; for (let p = k; p >= 0; p = back[p]) if (out.at(-1) !== p >> 2) out.push(p >> 2); return out.reverse(); }
      for (let e = 0; e < 4; e++) { const b = next[a * 4 + e]; if (b < 0) continue; const w = c + cost[b] + (e === d ? 0 : 14), t = b * 4 + e; if (w < best[t]) { best[t] = w; back[t] = k; put(t, w); } }
      if (c > 60000) break;
    }
    return [];
  };
  F.line = [];
  const track = new Set();
  let at = start;
  F.marks.forEach((m, n) => {
    // the first and third landmark are reached at the top of their gallery, the others at the foot
    let to = -1;
    const S = F.shafts[n];
    if (n % 2 === 0) for (let z = S.z; z < S.z + S.w; z++) for (let x = S.x; x < S.x + S.w; x++) { const i = F.at(x, z); for (let a = first[i]; a < first[i + 1]; a++) if (got[a] && spans[a].k === 3 && next[a * 4] >= 0 && next[a * 4 + 1] >= 0 && next[a * 4 + 2] >= 0 && next[a * 4 + 3] >= 0 && (to < 0 || spans[a].lo > spans[to].lo)) to = a; }
    if (to < 0) to = idAt(m.x, m.z, (a, b) => a.lo < b.lo);
    const leg = route(at, to);
    // where it comes back it runs in its own track, not beside it
    for (const a of leg) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0) for (const c of [b, next[b * 4 + ((d + 1) % 4)], next[b * 4 + d]]) if (c >= 0 && !track.has(c)) { track.add(c); cost[c] = Math.min(200, cost[c] + 12); } }
    for (const a of leg) cost[a] = 1;
    if (leg.length) { F.line.push(...(F.line.length ? leg.slice(1) : leg)); at = to; }
    m.step = F.line.length - 1; m.at = [(tile[to] % SIZE) - HALF, spans[to].lo, Math.floor(tile[to] / SIZE) - HALF];
  });
  // how far everything is from the line, and the direction home
  const ring = [...new Set(F.line)];
  for (const s of spans) { s.far = FAR; s.home = -1; s.line = false; }
  for (const a of ring) { spans[a].far = 0; spans[a].line = true; }
  for (const a of ring) for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && spans[b].far === FAR && next[b * 4 + ((d + 2) % 4)] === a) { spans[b].far = spans[a].far + 1; spans[b].home = (d + 2) % 4; ring.push(b); } }
  F.line = F.line.map((a) => ({ x: (tile[a] % SIZE) - HALF, z: Math.floor(tile[a] / SIZE) - HALF, y: spans[a].lo }));
}

// There is no line to see. What leads on is one warm lamp at a time: from where each hangs the next is in plain view, and it
// comes on when the one before is reached. -> F.beacons [{ x, z, y floor, top the height it hangs at, hung }]
// The original leads to each of its zones by that zone's own colour: a faint glow, and a sound from over there. So do these, by
// the landmark they lead to; the way out is white
export const GUIDE_TINTS = [[1, 0.84, 0.42], [0.37, 0.88, 0.77], [0.36, 0.5, 1], [1, 1, 1]];
export function layBeacons(F) {
  const L = F.line, spanOf = (p) => F.column(p.x, p.z).find((q) => Math.abs(q.lo - p.y) < 0.05);
  const topOf = (p) => { const s = spanOf(p); return s.hi - s.lo > 4.6 ? p.y + 3.4 : s.hi; };
  const line = (a, b) => {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) * 2) || 1, y0 = a.y + 1.6, y1 = topOf(b) - 0.2;
    for (let k = 1; k < n; k++) { const t = k / n, x = a.x + 0.5 + (b.x - a.x) * t, z = a.z + 0.5 + (b.z - a.z) * t, y = y0 + (y1 - y0) * t; if (!F.column(Math.floor(x), Math.floor(z)).some((s) => s.lo < y && s.hi > y) || F.blockedBy(x, z, y - 1, 0)) return false; }
    return true;
  };
  // in view from where the one before hangs and from the steps just before and after it
  const clear = (i, k) => [0, -1, 1, 2].every((d) => { const p = L[i + d]; return !p || line(p, L[k]); });
  F.beacons = [];
  for (let i = 0; i < L.length - 4;) {
    let j = i + 1;
    for (let k = i + 2, miss = 0; k < Math.min(L.length, i + 50) && miss < 8; k++) { if (Math.hypot(L[k].x - L[i].x, L[k].z - L[i].z) > 38 || Math.abs(L[k].y - L[i].y) > 4) break; if (clear(i, k)) { j = k; miss = 0; } else miss++; }
    j = Math.max(j, Math.min(L.length - 1, i + 2));
    const p = L[j], s = spanOf(p), hung = s.hi - s.lo > 4.6;
    F.beacons.push({ x: p.x + 0.5, z: p.z + 0.5, y: p.y, top: hung ? p.y + 3.4 : s.hi, roof: s.hi, hung, at: j, leg: Math.max(0, F.marks.findIndex((m) => j <= m.step)) });
    i = j;
  }
}

// is lamp l in view for an eye at (x, z) on a floor at height y?
export function seesBeacon(F, x, z, y, l, most = 45) {
  const far = Math.hypot(l.x - x, l.z - z), n = Math.ceil(far * 2) || 1, y0 = y + 1.6, y1 = l.top - 0.2;
  if (far > most) return false;
  for (let k = 1; k < n; k++) { const t = k / n, a = x + (l.x - x) * t, c = z + (l.z - z) * t, h = y0 + (y1 - y0) * t; if (!F.column(Math.floor(a), Math.floor(c)).some((s) => s.lo < h && s.hi > h) || F.blockedBy(a, c, h - 1, 0)) return false; }
  return true;
}
// for one who has lost sight of it: the lamp in view that is furthest along, but not beyond the one lit; -1 for none
export function beaconFor(F, x, z, y, ahead) {
  for (let k = Math.min(ahead, F.beacons.length - 1); k >= 0; k--) if (Math.abs(F.beacons[k].y - y) < 6 && Math.hypot(F.beacons[k].x - x, F.beacons[k].z - z) > 2 && seesBeacon(F, x, z, y, F.beacons[k])) return k;
  return -1;
}
