// STAGE 1, the terrain
// Shapes several spaces draw themselves (dress), where square tiles do not say it.

// makes a square-topped opening round-headed: the two corners above a half circle are filled, facing both ways. The opening
// lies in the plane `at` of axis (0: x = at, 1: z = at), its middle at `mid` along the other, from `spring` up to spring+half
export function roundHead(put, KIND, { axis, at, mid, half, spring }, n = 12) {
  const top = spring + half;
  const p = (k) => { const t = Math.PI * (k / n); return [mid - Math.cos(t) * half, spring + Math.sin(t) * half]; };
  for (let k = 0; k < n; k++) {
    const [u, y] = p(k), [v, w] = p(k + 1);
    for (const s of [-1, 1]) {
      const q = (a, b) => (axis === 0 ? [at + s * 0.006, b, a] : [a, b, at + s * 0.006]);
      put([q(u, y), q(v, w), q(v, top), q(u, top)], axis === 0 ? [s, 0, 0] : [0, 0, s], [[u, y], [v, w], [v, top], [u, top]], KIND.wall);
    }
  }
}

// a barrel vault along z from x0 to x1, springing at foot, `rise` high, under a flat ceiling at foot + rise
export function vault(put, KIND, { x0, x1, z0, z1, foot, rise }, n = 14) {
  const mid = (x0 + x1) / 2, half = (x1 - x0) / 2, p = (k) => { const t = Math.PI * (k / n); return [mid - Math.cos(t) * half, foot + Math.sin(t) * (rise - 0.02), t]; };
  const nor = (q) => { const u = Math.cos(q) / half, v = -Math.sin(q) / rise, l = Math.hypot(u, v); return [u / l, v / l, 0]; };
  for (let k = 0; k < n; k++) {
    const [a, y, s] = p(k), [b, h, t] = p(k + 1);
    put([[a, y, z0], [b, h, z0], [b, h, z1], [a, y, z1]], [nor(s), nor(t), nor(t), nor(s)], [[z0, a], [z0, b], [z1, b], [z1, a]], KIND.ceiling);
  }
}

// a patch's tiles as a grid of spans, to be carved: at(x, z) = spans, lowest first
export function grid(w, d) {
  const cells = Array.from({ length: w * d }, () => []);
  return {
    set(x0, z0, x1, z1, ...spans) { for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (x >= 0 && z >= 0 && x < w && z < d) cells[z * w + x] = spans.map((s) => ({ ...s })); },
    at: (x, z) => (x >= 0 && z >= 0 && x < w && z < d ? cells[z * w + x] : []),
  };
}

// an upright or slanting flat face in the air, seen from both sides: four points going round it
export function panel(put, p, kind, ex) {
  // (the normal from the first three points: that is what the mesh winds the face by)
  const e = (i, j) => [0, 1, 2].map((k) => p[j][k] - p[i][k]), a = e(0, 1), b = e(0, 2);
  const n = [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]], l = Math.hypot(...n) || 1, u = Math.hypot(...a), v = Math.hypot(...e(0, 3));
  for (const s of [1, -1]) put(p.map((q) => q.map((w, k) => w + (s * n[k] * 0.004) / l)), n.map((w) => (s * w) / l), [[0, 0], [u, 0], [u, v], [0, v]], kind, undefined, ex);
}

// a round duct along a line of points: whole, or only its lower part (arc: half the angle that is kept, from the bottom)
export function duct(put, pts, r, kind, ex, arc = Math.PI, round = 14) {
  const lean = pts.findIndex((o, k) => k && Math.hypot(o[0] - pts[k - 1][0], o[2] - pts[k - 1][2]) > 1e-3);
  let last = null;
  if (lean > 0) { const dx = pts[lean][0] - pts[lean - 1][0], dz = pts[lean][2] - pts[lean - 1][2], l = Math.hypot(dx, dz); last = [-dz / l, 0, dx / l]; }
  const rings = pts.map((o, k) => {
    const a = pts[Math.max(0, k - 1)], b = pts[Math.min(pts.length - 1, k + 1)], t = [0, 1, 2].map((i) => b[i] - a[i]), l = Math.hypot(...t) || 1, [x, y, z] = t.map((v) => v / l);
    const flat = Math.hypot(x, z);
    let side = flat > 1e-3 ? [-z / flat, 0, x / flat] : last ?? [1, 0, 0];
    if (last && side[0] * last[0] + side[2] * last[2] < 0) side = side.map((v) => -v);   // (or the tube is wrung)
    last = side;
    let up = [side[1] * z - side[2] * y, side[2] * x - side[0] * z, side[0] * y - side[1] * x];
    if (up[1] < 0 || (flat <= 1e-3 && up[2] < 0)) up = up.map((v) => -v);
    return Array.from({ length: round + 1 }, (_, j) => { const q = arc * ((2 * j) / round - 1), n = [0, 1, 2].map((i) => -Math.cos(q) * up[i] + Math.sin(q) * side[i]); return [n.map((v, i) => o[i] + v * r), n, [k * 0.4, q]]; });
  });
  for (let k = 0; k + 1 < rings.length; k++) for (let j = 0; j < round; j++) {
    const q = [rings[k][j], rings[k][j + 1], rings[k + 1][j + 1], rings[k + 1][j]];
    // an open trough has an inside and an outside, a little apart
    for (const s of arc < Math.PI ? [1, -1] : [1]) put(q.map((c) => (s > 0 ? c[0] : c[0].map((v, i) => v - c[1][i] * 0.015))), q.map((c) => c[1].map((v) => v * s)), q.map((c) => c[2]), kind, undefined, ex);
  }
}
