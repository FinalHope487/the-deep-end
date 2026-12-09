// Item 2, method 1: nearest-triangle ray queries against the room mesh (one BVH, built at load), for the local bounce light of indirect.js.
// Pure JavaScript, no THREE. trace() returns the nearest hit with t > T_MIN, or null:
//   { triangle, t, u, v, front }  u, v = barycentric weights of the triangle's 2nd and 3rd vertex; front = the ray meets the side the normals face.
// Both faces block a ray; the caller decides what a back face gives (nothing).
const LEAF = 8, T_MIN = 1e-6;

export function createSurfaceTracer(surf) {
  const P = surf.pos, I = surf.idx, N = surf.nor, nTri = I.length / 3;
  const lo = new Float64Array(nTri * 3), hi = new Float64Array(nTri * 3), cen = new Float64Array(nTri * 3); // doubles, like the positions: a rounded box could drop a real hit
  for (let t = 0; t < nTri; t++) for (let a = 0; a < 3; a++) {
    const p0 = P[I[t * 3] * 3 + a], p1 = P[I[t * 3 + 1] * 3 + a], p2 = P[I[t * 3 + 2] * 3 + a];
    lo[t * 3 + a] = Math.min(p0, p1, p2); hi[t * 3 + a] = Math.max(p0, p1, p2); cen[t * 3 + a] = (p0 + p1 + p2) / 3;
  }
  // median-split BVH: nodes hold a box; a leaf holds a run of `order`, an inner node its two children
  const order = Int32Array.from({ length: nTri }, (_, i) => i);
  const nodes = []; // { lo:[3], hi:[3], left, right, start, count }
  function build(start, end) {
    const b = { lo: [Infinity, Infinity, Infinity], hi: [-Infinity, -Infinity, -Infinity], left: -1, right: -1, start, count: end - start };
    const cl = [Infinity, Infinity, Infinity], ch = [-Infinity, -Infinity, -Infinity];
    for (let i = start; i < end; i++) { const t = order[i]; for (let a = 0; a < 3; a++) { b.lo[a] = Math.min(b.lo[a], lo[t * 3 + a]); b.hi[a] = Math.max(b.hi[a], hi[t * 3 + a]); cl[a] = Math.min(cl[a], cen[t * 3 + a]); ch[a] = Math.max(ch[a], cen[t * 3 + a]); } }
    const id = nodes.length; nodes.push(b);
    if (end - start > LEAF) {
      const ax = ch[0] - cl[0] >= ch[1] - cl[1] && ch[0] - cl[0] >= ch[2] - cl[2] ? 0 : ch[1] - cl[1] >= ch[2] - cl[2] ? 1 : 2;
      const run = Array.from(order.subarray(start, end)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax] || p - q);
      order.set(run, start);
      const mid = (start + end) >> 1;
      b.left = build(start, mid); b.right = build(mid, end); b.count = 0;
    }
    return id;
  }
  if (nTri > 0) build(0, nTri);

  // slab test; a zero direction component is parallel to that slab: inside it or a miss
  function boxHit(b, o, inv, d, tMax) {
    let t0 = 0, t1 = tMax;
    for (let a = 0; a < 3; a++) {
      if (d[a] === 0) { if (o[a] < b.lo[a] || o[a] > b.hi[a]) return false; continue; }
      let ta = (b.lo[a] - o[a]) * inv[a], tb = (b.hi[a] - o[a]) * inv[a];
      if (ta > tb) { const s = ta; ta = tb; tb = s; }
      if (ta > t0) t0 = ta; if (tb < t1) t1 = tb;
      if (t0 > t1) return false;
    }
    return true;
  }
  // two-sided Moller-Trumbore
  function triHit(t, o, d) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const e1x = P[b] - P[a], e1y = P[b + 1] - P[a + 1], e1z = P[b + 2] - P[a + 2];
    const e2x = P[c] - P[a], e2y = P[c + 1] - P[a + 1], e2z = P[c + 2] - P[a + 2];
    const px = d[1] * e2z - d[2] * e2y, py = d[2] * e2x - d[0] * e2z, pz = d[0] * e2y - d[1] * e2x;
    const det = e1x * px + e1y * py + e1z * pz;
    if (Math.abs(det) < 1e-12) return null;
    const inv = 1 / det, sx = o[0] - P[a], sy = o[1] - P[a + 1], sz = o[2] - P[a + 2];
    const u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) return null;
    const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x;
    const v = (d[0] * qx + d[1] * qy + d[2] * qz) * inv; if (v < 0 || u + v > 1) return null;
    const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
    return tt > T_MIN ? [tt, u, v] : null;
  }

  function trace(o, d, maxDistance) {
    if (nTri === 0) return null;
    const inv = [1 / d[0], 1 / d[1], 1 / d[2]];
    let best = null, bestT = maxDistance; // a hit exactly at maxDistance counts
    const stack = [0];
    while (stack.length) {
      const b = nodes[stack.pop()];
      if (!boxHit(b, o, inv, d, bestT)) continue;
      if (b.left < 0) {
        for (let i = b.start; i < b.start + b.count; i++) {
          const t = order[i], h = triHit(t, o, d);
          if (h && (h[0] < bestT || (h[0] === bestT && (best === null || t < best.triangle)))) { bestT = h[0]; best = { triangle: t, t: h[0], u: h[1], v: h[2] }; }
        }
      } else { stack.push(b.left, b.right); }
    }
    if (best) {
      const w = 1 - best.u - best.v, a = I[best.triangle * 3] * 3, b = I[best.triangle * 3 + 1] * 3, c = I[best.triangle * 3 + 2] * 3;
      const nd = (w * N[a] + best.u * N[b] + best.v * N[c]) * d[0] + (w * N[a + 1] + best.u * N[b + 1] + best.v * N[c + 1]) * d[1] + (w * N[a + 2] + best.u * N[b + 2] + best.v * N[c + 2]) * d[2];
      best.front = nd < 0;
    }
    return best;
  }
  return { trace };
}
