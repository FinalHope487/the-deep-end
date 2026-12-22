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

// Basins have upright sides. A body gets in and out by steps let into one side, or a few in a long one.
// h: heights, changed in place; pool(i): is it basin; rim: the height of the deck round each basin tile; open(i): is there
// ground to stand on; u(k): numbers 0..1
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
    let edge = 0;
    D4.forEach(([dx, dz], d) => {
      const lines = new Map();
      for (const v of list) {
        const o = v + dx + dz * SIZE;
        if (tiles.has(o) || !open(o) || Math.abs(h[o] - y) > 0.01) continue;
        edge++;
        let room = true;
        for (let r = 1; r <= rows && room; r++) { const w = v - (dx + dz * SIZE) * r; room = of[w] === me; }
        if (!room) continue;
        const x = v % SIZE, z = Math.floor(v / SIZE), key = dx ? x : z;
        (lines.get(key) ?? lines.set(key, []).get(key)).push(dx ? z : x);
      }
      for (const [key, at] of lines) { at.sort((a, b) => a - b); for (let i = 0, j = 1; j <= at.length; j++) if (j === at.length || at[j] !== at[j - 1] + 1) { if (j - i >= 2) runs.push({ d, key, a: at[i], w: j - i }); i = j; } }
    });
    runs.sort((a, b) => b.w - a.w || a.d - b.d || a.key - b.key || a.a - b.a);
    if (!runs.length) {   // too small for it: it steps down all round
      const far = new Map(), q = [];
      for (const v of list) if (D4.some(([dx, dz]) => { const o = v + dx + dz * SIZE; return !tiles.has(o) && open(o); })) { far.set(v, 1); q.push(v); }
      for (const v of q) for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (of[o] === me && !far.has(o)) { far.set(o, far.get(v) + 1); q.push(o); } }
      for (const v of list) h[v] = Math.round(Math.max(bed, y - STEP * (far.get(v) ?? 9)) * 10) / 10;
      continue;
    }
    const many = Math.min(runs.length, 1 + Math.floor(edge / 70));
    for (let k = 0; k < many; k++) {
      const R = runs[k], [dx, dz] = D4[R.d], w = Math.min(R.w, 3 + Math.floor(u(s + k) * 5)), a = R.a + Math.floor((R.w - w) * u(s + k + 0.5));
      for (let t = a; t < a + w; t++) for (let r = 0; r < rows; r++) { const x = dx ? R.key - dx * r : t, z = dx ? t : R.key - dz * r; h[z * SIZE + x] = Math.round((y - STEP * (r + 1)) * 10) / 10; }
    }
  }
}
