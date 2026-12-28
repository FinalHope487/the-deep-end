// STAGE 0, pure reckoning
// Keeps the eye off everything that is drawn. The body is stopped by square tiles, but walls are drawn slanted and corners
// round, up to a third of a metre from those tiles: a body in a corner could look out behind the wall. So the eye is a small
// ball that follows the body and is held off by the drawn triangles themselves. It goes there in short steps from where it
// was, always on the side of the wall it started on. Pure: no THREE, no DOM.
export const BALL = 0.2;                       // farther than any corner of the near plane reaches
const STEP = 0.08, LOST = 0.9, ROUNDS = 5;     // farther than LOST from the body it has been set down somewhere else

// the point of triangle t (nine numbers from o on) nearest to (x, y, z)
const P = [0, 0, 0];
function nearest(t, o, x, y, z) {
  const ax = t[o], ay = t[o + 1], az = t[o + 2], abx = t[o + 3] - ax, aby = t[o + 4] - ay, abz = t[o + 5] - az, acx = t[o + 6] - ax, acy = t[o + 7] - ay, acz = t[o + 8] - az;
  const apx = x - ax, apy = y - ay, apz = z - az, d1 = abx * apx + aby * apy + abz * apz, d2 = acx * apx + acy * apy + acz * apz;
  const put = (v, w) => { P[0] = ax + abx * v + acx * w; P[1] = ay + aby * v + acy * w; P[2] = az + abz * v + acz * w; };
  if (d1 <= 0 && d2 <= 0) return put(0, 0);
  const bx = apx - abx, by = apy - aby, bz = apz - abz, d3 = abx * bx + aby * by + abz * bz, d4 = acx * bx + acy * by + acz * bz;
  if (d3 >= 0 && d4 <= d3) return put(1, 0);
  const vc = d1 * d4 - d3 * d2;
  if (vc <= 0 && d1 >= 0 && d3 <= 0) return put(d1 / (d1 - d3), 0);
  const cx = apx - acx, cy = apy - acy, cz = apz - acz, d5 = abx * cx + aby * cy + abz * cz, d6 = acx * cx + acy * cy + acz * cz;
  if (d6 >= 0 && d5 <= d6) return put(0, 1);
  const vb = d5 * d2 - d1 * d6;
  if (vb <= 0 && d2 >= 0 && d6 <= 0) return put(0, d2 / (d2 - d6));
  const va = d3 * d6 - d5 * d4;
  if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) { const w = (d4 - d3) / (d4 - d3 + d5 - d6); return put(1 - w, w); }
  const n = 1 / (va + vb + vc);
  return put(vb * n, vc * n);
}

// from: where the eye is, to: where the body has it -> where it goes. each(x, y, z, r, fn): fn(list, offset) for every
// triangle that may be within r of the point
export function follow(from, to, each) {
  let [x, y, z] = from;
  const far = Math.hypot(to[0] - x, to[1] - y, to[2] - z);
  if (!(far < LOST)) [x, y, z] = to;
  const n = far < LOST ? Math.max(1, Math.ceil(far / STEP)) : 1;
  let last = [x, y, z];
  for (let k = 0; k < n; k++) {
    const left = n - k;
    x += (to[0] - x) / left; y += (to[1] - y) / left; z += (to[2] - z) / left;
    let deep = 0;
    for (let round = 0; round < ROUNDS; round++) {
      // away from the one face it is deepest in
      deep = 1e-4;
      let px = 0, py = 0, pz = 0;
      each(x, y, z, BALL, (t, o) => {
        nearest(t, o, x, y, z);
        const dx = x - P[0], dy = y - P[1], dz = z - P[2], d = Math.hypot(dx, dy, dz);
        if (BALL - d > deep && d > 1e-6) { deep = BALL - d; px = (dx / d) * deep; py = (dy / d) * deep; pz = (dz / d) * deep; }
      });
      if (deep <= 1e-4) break;
      x += px; y += py; z += pz;
    }
    // no way out of here: it stays where it was
    if (deep > BALL * 0.5) [x, y, z] = last;
    last = [x, y, z];
  }
  return [x, y, z];
}

// The triangles of one mesh by squares of 2 m, for each() above: { x0, z0, w, first, list }
const CELL = 2;
export function gridOf(pos, idx) {
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  for (let i = 0; i < pos.length; i += 3) { x0 = Math.min(x0, pos[i]); x1 = Math.max(x1, pos[i]); z0 = Math.min(z0, pos[i + 2]); z1 = Math.max(z1, pos[i + 2]); }
  if (!(x1 >= x0)) return { x0: 0, z0: 0, w: 0, h: 0, first: new Uint32Array(1), list: new Uint32Array(0) };
  x0 = Math.floor(x0 / CELL); z0 = Math.floor(z0 / CELL);
  const w = Math.floor(x1 / CELL) - x0 + 1, h = Math.floor(z1 / CELL) - z0 + 1, first = new Uint32Array(w * h + 1);
  const cells = (t, fn) => {
    const a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    const i0 = Math.floor(Math.min(pos[a], pos[b], pos[c]) / CELL) - x0, i1 = Math.floor(Math.max(pos[a], pos[b], pos[c]) / CELL) - x0;
    const j0 = Math.floor(Math.min(pos[a + 2], pos[b + 2], pos[c + 2]) / CELL) - z0, j1 = Math.floor(Math.max(pos[a + 2], pos[b + 2], pos[c + 2]) / CELL) - z0;
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) fn(j * w + i);
  };
  for (let t = 0; t < idx.length; t += 3) cells(t, (k) => { first[k + 1]++; });
  for (let k = 0; k < w * h; k++) first[k + 1] += first[k];
  const list = new Uint32Array(first[w * h]), at = first.slice(0, -1);
  for (let t = 0; t < idx.length; t += 3) cells(t, (k) => { list[at[k]++] = t; });
  return { x0, z0, w, h, first, list };
}
const T = new Float64Array(9);
// fn(list, offset) for the triangles of { grid, pos, idx } about (x, y, z)
export function around({ grid: g, pos, idx }, x, y, z, r, fn) {
  const i0 = Math.max(0, Math.floor((x - r) / CELL) - g.x0), i1 = Math.min(g.w - 1, Math.floor((x + r) / CELL) - g.x0), j0 = Math.max(0, Math.floor((z - r) / CELL) - g.z0), j1 = Math.min(g.h - 1, Math.floor((z + r) / CELL) - g.z0);
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) for (let k = g.first[j * g.w + i]; k < g.first[j * g.w + i + 1]; k++) {
    const t = g.list[k], a = idx[t] * 3, b = idx[t + 1] * 3, c = idx[t + 2] * 3;
    if (Math.min(pos[a + 1], pos[b + 1], pos[c + 1]) > y + r || Math.max(pos[a + 1], pos[b + 1], pos[c + 1]) < y - r) continue;
    for (let q = 0; q < 3; q++) { T[q] = pos[a + q]; T[q + 3] = pos[b + q]; T[q + 6] = pos[c + q]; }
    fn(T, 0);
  }
}
