// STAGE 1, the terrain
// Level ground. A land is made of flat plates; where two of them meet there is a clean drop, and only here and there a broad
// straight stair, let into the higher one. (Ground that steps down everywhere reads as heaped blocks.)
import { SIZE, STEP, TERRACE } from './field-size.js';

const CELL = 8, NC = SIZE / CELL, ROWS = Math.round(TERRACE / STEP) - 1;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

// h: heights by tile, changed in place; open(i): is there ground; u(k): a number 0..1 for candidate k; more: how many stairs
// beyond those that are needed to join the plates. -> mask, 1 on every tile of a stair and of its landings
export function layStairs(h, open, u, more = 0.12) {
  const N = SIZE * SIZE, of = new Int32Array(N).fill(-1), used = new Uint8Array(N), up = [];
  let n = 0;
  for (let s = 0; s < N; s++) {
    if (of[s] >= 0 || !open(s)) continue;
    const q = [s]; of[s] = n;
    for (const v of q) for (const [dx, dz] of D4) { const x = (v % SIZE) + dx, z = Math.floor(v / SIZE) + dz, o = z * SIZE + x; if (x < 0 || z < 0 || x >= SIZE || z >= SIZE || of[o] >= 0 || !open(o) || Math.abs(h[o] - h[s]) > 0.01) continue; of[o] = n; q.push(o); }
    up.push(n++);
  }
  const root = (a) => { while (up[a] !== a) a = up[a] = up[up[a]]; return a; };
  // every stretch of border, a cell long, where the ground on one side lies one terrace higher
  const all = new Map();
  for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) D4.forEach(([dx, dz], d) => {
    let run = [], best = [];
    const row = (t, k) => { const x = dx ? (dx > 0 ? i * CELL + CELL - 1 : i * CELL) + dx * k : i * CELL + t, z = dz ? (dz > 0 ? j * CELL + CELL - 1 : j * CELL) + dz * k : j * CELL + t; return x < 1 || z < 1 || x >= SIZE - 1 || z >= SIZE - 1 ? -1 : z * SIZE + x; };
    for (let t = 0; t <= CELL; t++) {
      let ok = t < CELL;
      const lo = ok ? row(t, 0) : -1;
      for (let k = -1; k <= ROWS + 2 && ok; k++) { const v = row(t, k); ok = v >= 0 && open(v) && Math.abs(h[v] - h[lo] - (k > 0 ? TERRACE : 0)) < 0.01; }
      if (ok) run.push(t); else { if (run.length > best.length) best = run; run = []; }
    }
    if (best.length >= 3) all.set(`${i},${j},${d}`, { i, j, d, row, ts: best, lo: of[row(best[0], 0)], hi: of[row(best[0], 1)] });
  });
  const lay = (c) => {
    const foot = [];
    for (const t of c.ts) for (let k = -1; k <= ROWS + 2; k++) { const v = c.row(t, k); if (used[v] && used[v] !== c.d + 1) return false; foot.push(v); }
    for (const v of foot) used[v] = c.d + 1;
    for (const t of c.ts) for (let k = 1; k <= ROWS; k++) { const v = c.row(t, k); h[v] = Math.round((h[c.row(t, 0)] + STEP * k) * 10) / 10; }
    c.laid = true;
    return true;
  };
  const list = [...all.values()].map((c, k) => ({ c, v: u(k) })).sort((a, b) => a.v - a.c.ts.length * 0.05 - (b.v - b.c.ts.length * 0.05));
  let stairs = 0;
  for (const { c, v } of list) {
    if (c.laid) continue;
    const a = root(c.lo), b = root(c.hi);
    if ((a === b && v > more) || !lay(c)) continue;
    up[a] = b; stairs++;
    // it runs on along the border when the border does
    for (const s of [-1, 1]) for (let k = 1; k < 4; k++) { const [dx, dz] = D4[c.d], o = all.get(`${c.i + (dz ? s * k : 0)},${c.j + (dx ? s * k : 0)},${c.d}`); if (!o || o.laid || o.lo !== c.lo || o.hi !== c.hi || u(o.i * 97 + o.j * 13 + 5000) > 0.6 || !lay(o)) break; }
  }
  return { mask: used, stairs };
}

// Basins have upright sides and a flat bed, and most are only to look at. Where one would cut ground off from ground it is
// made shallow instead, to wade through.
// h: heights, changed in place; tiles: Set of basin tiles; rim: the height of the deck round each; open(i): is there ground
export function keepWays(h, tiles, rim, open) {
  const N = SIZE * SIZE;
  const parts = (y) => { const of = new Int32Array(N).fill(-1), size = []; for (let s = 0; s < N; s++) { if (of[s] >= 0 || !open(s)) continue; const q = [s], me = size.length; of[s] = me; let dry = 0; for (const v of q) { if (!tiles.has(v)) dry++; for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (o >= 0 && o < N && of[o] < 0 && open(o) && Math.abs(y(o) - y(v)) < STEP + 0.01) { of[o] = me; q.push(o); } } } size.push(dry); } return { of, size }; };
  const whole = parts((i) => (tiles.has(i) ? rim[i] : h[i]));
  for (let pass = 0; pass < 6; pass++) {
    const now = parts((i) => h[i]), main = new Map();
    for (let i = 0; i < N; i++) if (now.of[i] >= 0 && !tiles.has(i)) { const w = whole.of[i], m = main.get(w); if (m === undefined || now.size[now.of[i]] > now.size[m]) main.set(w, now.of[i]); }
    const q = [], seen = new Set();
    for (const i of tiles) if (rim[i] - h[i] > STEP + 0.01 && D4.some(([dx, dz]) => { const o = i + dx + dz * SIZE; return !tiles.has(o) && now.of[o] >= 0 && now.size[now.of[o]] >= 12 && now.of[o] !== main.get(whole.of[o]); })) { q.push(i); seen.add(i); }
    if (!q.length) return;
    for (const i of q) { for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (tiles.has(o) && !seen.has(o) && Math.abs(h[o] - h[i]) < 0.01 && Math.abs(rim[o] - rim[i]) < 0.01) { seen.add(o); q.push(o); } } }
    for (const i of q) h[i] = Math.round((rim[i] - STEP) * 10) / 10;
  }
}

// a few of the large ones have one broad flight of steps let into a side. u(k): numbers 0..1
export function layPoolSteps(h, tiles, rim, open, u) {
  const N = SIZE * SIZE, of = new Int32Array(N).fill(-1);
  let n = 0;
  for (const s of tiles) {
    if (of[s] >= 0) continue;
    const list = [s], me = n++, bed = h[s], y = rim[s];
    of[s] = me;
    for (const v of list) for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (of[o] < 0 && tiles.has(o) && Math.abs(h[o] - bed) < 0.01 && Math.abs(rim[o] - y) < 0.01) { of[o] = me; list.push(o); } }
    const rows = Math.round((y - bed) / STEP) - 1;
    if (rows < 1 || y - bed > 1.5) continue;
    const runs = [];
    D4.forEach(([dx, dz], d) => {
      const lines = new Map();
      for (const v of list) {
        const o = v + dx + dz * SIZE;
        if (tiles.has(o) || !open(o) || Math.abs(h[o] - y) > 0.01) continue;
        let room = true;
        for (let r = 1; r <= rows && room; r++) { const w = v - (dx + dz * SIZE) * r; room = of[w] === me; }
        if (!room) continue;
        const x = v % SIZE, z = Math.floor(v / SIZE), key = dx ? x : z;
        (lines.get(key) ?? lines.set(key, []).get(key)).push(dx ? z : x);
      }
      for (const [key, at] of lines) { at.sort((a, b) => a - b); for (let i = 0, j = 1; j <= at.length; j++) if (j === at.length || at[j] !== at[j - 1] + 1) { if (j - i >= 2) runs.push({ d, key, a: at[i], w: j - i }); i = j; } }
    });
    runs.sort((a, b) => b.w - a.w || a.d - b.d || a.key - b.key || a.a - b.a);
    if (list.length < 60 || !runs.length || runs[0].w < 5 || u(s + 0.25) > 0.3) continue;
    const many = 1;
    for (let k = 0; k < many; k++) {
      const R = runs[k], [dx, dz] = D4[R.d], w = Math.min(R.w, 5 + Math.floor(u(s + k) * 4)), a = R.a + Math.floor((R.w - w) * u(s + k + 0.5));
      for (let t = a; t < a + w; t++) for (let r = 0; r < rows; r++) { const x = dx ? R.key - dx * r : t, z = dx ? t : R.key - dz * r; h[z * SIZE + x] = Math.round((y - STEP * (r + 1)) * 10) / 10; }
    }
  }
}

// The outline of a pool is made of whole pieces: no arms under four metres wide, no nicks and knobs a metre or two deep where
// two long sides meet. Tiles are only taken away. A long run of short steps is a slanting side and stays: the drawing makes
// one line of it
export function trimPools(ok, size) {
  const D = [1, size, -1, -size], LEAST = 4, SHORT = 2, SLANT = 6;
  const slot = (i, d) => { let n = 1; for (let o = i + d; ok[o] && n < LEAST; o += d) n++; for (let o = i - d; ok[o] && n < LEAST; o -= d) n++; return n < LEAST; };
  for (let pass = 0; pass < 60; pass++) {
    const off = new Set(), seen = new Set();
    let narrow = [];
    for (let i = 0; i < ok.length; i++) if (ok[i] && (slot(i, 1) || slot(i, size))) narrow.push(i);
    while (narrow.length) {
      for (const i of narrow) ok[i] = 0;
      const by = new Set();
      for (const i of narrow) for (const d of D) for (let n = 1; n < LEAST; n++) if (ok[i + d * n]) by.add(i + d * n);
      narrow = [...by].filter((i) => slot(i, 1) || slot(i, size));
    }
    for (let first = 0; first < ok.length; first++) for (let side = 0; side < 4; side++) {
      if (!ok[first] || ok[first + D[side]] || seen.has(first * 4 + side)) continue;
      // once round, in straight pieces: { i, k, n, before, after }  n tiles with their side k open, from tile i on; the turns: 1 the pool ends, -1 it widens
      const parts = [];
      let i = first, k = side, part = { i, k, n: 0, before: 0, after: 0 };
      do {
        seen.add(i * 4 + k); part.n++;
        const e = D[(k + 1) % 4];
        if (ok[i + e] && !ok[i + e + D[k]]) { i += e; continue; }
        const turn = ok[i + e] ? -1 : 1;
        if (turn < 0) { i += e + D[k]; k = (k + 3) % 4; } else k = (k + 1) % 4;
        part.after = turn; parts.push(part); part = { i, k, n: 0, before: turn, after: 0 };
      } while (i !== first || k !== side);
      if (part.n) { if (parts.length) { parts[0].i = part.i; parts[0].n += part.n; parts[0].before = part.before; } }
      const M = parts.length, short = (n) => parts[(n + M) % M].n <= SHORT;
      for (let n = 0; n < M; n++) {
        const p = parts[n];
        if (!short(n) || p.before === p.after) continue;
        let chain = 1;
        for (let a = n + 1; short(a) && chain < SLANT; a++) chain++;
        for (let a = n - 1; short(a) && chain < SLANT; a--) chain++;
        if (chain >= SLANT || (short(n - 1) && short(n + 1))) continue;   // (from the ends of a short run inwards)
        // the layer that stands out beyond the further of the two sides it joins
        const e = D[(p.k + 1) % 4], out = p.after > 0 ? e : -e, top = p.after > 0 ? p.i + e * (p.n - 1) : p.i;
        for (let q = top; ok[q] && !ok[q + out]; q -= D[p.k]) for (let t = 0; t < p.n; t++) off.add(q - out * t);
      }
    }
    if (!off.size) break;
    for (const i of off) ok[i] = 0;
  }
}
