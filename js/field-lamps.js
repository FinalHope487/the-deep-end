// Lamps, once the grid of them hangs (light() of js/field.js): each to where it has room, and one more wherever it is dark
import { SIZE, HALF } from './field-size.js';
import { wallFor } from './field-signs.js';

const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];

// a lamp in the ceiling keeps clear of the heads of the columns, and all of it lies in one ceiling: else it moves to the nearest
// place that has room for it. Where there is none it goes, unless it would only have hung over an edge
export function settleLamps(F) {
  const under = (x, z, r, y) => { for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) if (!F.column(a, c).some((s) => Math.abs(s.hi - y) < 0.05)) return false; return true; };
  const by = new Map();
  for (const c of F.columns) if (c.kind !== 'slide') { const k = `${Math.floor(c.x / 8)},${Math.floor(c.z / 8)}`; (by.get(k) ?? by.set(k, []).get(k)).push(c); }
  const hits = (x, z, r, y) => {
    for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) for (const c of by.get(`${Math.floor(x / 8) + a},${Math.floor(z / 8) + b}`) ?? []) {
      if (c.y1 < y - 0.3 || c.y0 > y) continue;
      const e = (c.kind === 'funnel' ? 2.2 : (c.r ?? c.hx) + 0.05) + 0.1;
      if (Math.hypot(Math.max(0, Math.abs(c.x - x) - r), Math.max(0, Math.abs(c.z - z) - r)) < e) return true;
    }
    return false;
  };
  const near = []; for (let c = -4; c <= 4; c++) for (let a = -4; a <= 4; a++) near.push([a, c, Math.hypot(a, c)]);
  near.sort((p, q) => p[2] - q[2]);
  F.moved = [0, 0];
  const kept = [], full = (x, z, r, y) => kept.some((m) => Math.abs(m.y - y) < 0.1 && Math.abs(m.x - x) < m.r + r + 0.5 && Math.abs(m.z - z) < m.r + r + 0.5);
  const good = (l, x, z) => !F.foreign[F.at(x, z)] && under(x, z, l.r, l.y) && !hits(x, z, l.r, l.y) && !full(x, z, l.r, l.y);
  for (const l of F.lamps) {
    if (l.kind === 'wall' || l.r > 2 || good(l, l.x, l.z)) { kept.push(l); continue; }
    // (a round skylight with no room for it becomes a square lamp)
    for (const as of l.kind === 'sky' ? [l, { ...l, kind: 'panel', r: 0.9 }] : [l]) {
      const to = near.find(([a, c]) => good(as, l.x + a, l.z + c));
      if (to) { F.moved[0]++; kept.push({ ...as, x: l.x + to[0], z: l.z + to[1] }); break; }
      if (as.kind === 'sky') continue;
      if (hits(l.x, l.z, as.r, l.y) || full(l.x, l.z, as.r, l.y)) F.moved[1]++; else kept.push(as);
    }
  }
  F.lamps = kept;
}

// Nobody stands in the dark: from every place there is a lamp, a window or a skylight not too far off as the light goes, round
// the corners and not through walls. Where there is none a weak one hangs
export function lightDark(F, far = 14) {
  const N = SIZE * SIZE, first = new Int32Array(N + 1), spans = [], tile = [];
  for (let i = 0; i < N; i++) { first[i] = spans.length; for (const s of F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) { spans.push(s); tile.push(i); } }
  first[N] = spans.length;
  const dist = new Uint8Array(spans.length).fill(255), hall = new Set(F.vast?.tiles);
  const spread = (from) => {
    for (const a of from) dist[a] = 0;
    for (const a of from) {
      const i = tile[a], x = i % SIZE, z = (i - x) / SIZE, s = spans[a], d = dist[a] + 1;
      if (d > far) continue;
      for (const [dx, dz] of D4) {
        if (x + dx < 0 || z + dz < 0 || x + dx >= SIZE || z + dz >= SIZE) continue;
        const o = i + dx + dz * SIZE;
        for (let b = first[o]; b < first[o + 1]; b++) if (dist[b] > d && Math.min(s.hi, spans[b].hi) - Math.max(s.lo, spans[b].lo) >= 1.2) { dist[b] = d; from.push(b); }
      }
    }
  };
  const spanOf = (x, z, y) => { if (!F.inside(x, z)) return -1; const i = F.at(x, z); for (let b = first[i]; b < first[i + 1]; b++) if (spans[b].lo - 0.1 <= y && spans[b].hi + 0.1 >= y) return b; return -1; };
  spread([...F.lamps.map((l) => spanOf(Math.floor(l.x), Math.floor(l.z), l.y - (l.kind === 'wall' ? 0 : 0.3))), ...F.windows.map((w) => spanOf(w.x, w.z, (w.y0 + w.y1) / 2))].filter((a) => a >= 0));
  const put = [], floorOf = (s) => (s.wl > s.lo ? s.wl : s.lo);
  const flat = (x, z, y) => [[0, 0], [-1, 0], [0, -1], [-1, -1]].every(([a, c]) => F.column(x + a, z + c).some((q) => Math.abs(q.hi - y) < 0.05) && !F.blockedBy(x + a + 0.5, z + c + 0.5, y - 1, 0.6));
  for (let a = 0; a < spans.length; a++) {
    const s = spans[a], i = tile[a];
    if (dist[a] <= far || s.hi - floorOf(s) < 1.9 || F.foreign[i] || hall.has(i)) continue;
    const X = (i % SIZE) - HALF, Z = Math.floor(i / SIZE) - HALF;
    if (Math.max(Math.abs(X), Math.abs(Z)) > HALF - 6) continue;
    // a few metres in from where it gets dark
    let at = null;
    for (let c = 0; c <= 6 && !at; c++) for (const [x, z] of [[X + c, Z + c], [X + c, Z], [X, Z + c], [X + (c >> 1), Z + c], [X + c, Z + (c >> 1)]]) {
      const b = spanOf(x, z, s.lo + 1.2);
      if (b < 0 || dist[b] <= far || F.foreign[tile[b]]) continue;
      if (s.hi - s.lo < 7 && flat(x, z, spans[b].hi)) { at = { kind: 'panel', x, z, r: 0.7, y: spans[b].hi, power: 0.5 * Math.max(1, (spans[b].hi - spans[b].lo) / 4.2), b }; break; }
      const y = floorOf(spans[b]) + 2.05, w = spans[b].hi > y + 0.4 && D4.find(([nx, nz]) => wallFor(F, x, z, y, nx, nz));
      if (w) { const [nx, nz] = w; at = { kind: 'wall', nx, nz, y, r: 0.17, power: 0.75, x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5, b }; break; }
    }
    if (!at) continue;
    const { b, ...l } = at;
    put.push(l); spread([b]);
  }
  F.lamps.push(...put); F.weak = put.length;
}
