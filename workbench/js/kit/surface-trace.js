// Item 2, method 1: nearest-triangle ray queries against the room mesh (one BVH, built at load), for the local bounce light of indirect.js.
// Pure JavaScript, no THREE. trace() returns the nearest hit with t > T_MIN, or null:
//   { triangle, t, u, v, front }  u, v = barycentric weights of the triangle's 2nd and 3rd vertex; front = the ray meets the side the normals face.
// Both faces block a ray; the caller decides what a back face gives (nothing).
const LEAF = 8, T_MIN = 1e-6;

export function createSurfaceTracer(surf) {
  const P = surf.pos, I = surf.idx, N = surf.nor, nTri = I.length / 3;
  if (nTri === 0) return { trace: () => null };

  const lo = new Float64Array(nTri * 3);
  const hi = new Float64Array(nTri * 3);
  const cen = new Float64Array(nTri * 3); // doubles, like the positions: a rounded box could drop a real hit
  for (let t = 0; t < nTri; t++) {
    const i0 = I[t * 3] * 3, i1 = I[t * 3 + 1] * 3, i2 = I[t * 3 + 2] * 3;
    const t3 = t * 3;
    for (let a = 0; a < 3; a++) {
      const p0 = P[i0 + a], p1 = P[i1 + a], p2 = P[i2 + a];
      let mn = p0, mx = p0;
      if (p1 < mn) mn = p1; else if (p1 > mx) mx = p1;
      if (p2 < mn) mn = p2; else if (p2 > mx) mx = p2;
      lo[t3 + a] = mn;
      hi[t3 + a] = mx;
      cen[t3 + a] = (p0 + p1 + p2) / 3;
    }
  }

  // Upper bound for a binary tree over nTri triangles with leaf size <= LEAF
  const maxNodes = Math.max(1, nTri * 2);
  const bLo = new Float64Array(maxNodes * 3);
  const bHi = new Float64Array(maxNodes * 3);
  const bLeft = new Int32Array(maxNodes);
  const bRight = new Int32Array(maxNodes);
  const bStart = new Int32Array(maxNodes);
  const bCount = new Int32Array(maxNodes);
  const order = Int32Array.from({ length: nTri }, (_, i) => i);
  let nodeCount = 0;

  function build(start, end) {
    let lx = Infinity, ly = Infinity, lz = Infinity;
    let hx = -Infinity, hy = -Infinity, hz = -Infinity;
    let clx = Infinity, cly = Infinity, clz = Infinity;
    let chx = -Infinity, chy = -Infinity, chz = -Infinity;
    for (let i = start; i < end; i++) {
      const t3 = order[i] * 3;
      const a0 = lo[t3], a1 = lo[t3 + 1], a2 = lo[t3 + 2];
      const b0 = hi[t3], b1 = hi[t3 + 1], b2 = hi[t3 + 2];
      const c0 = cen[t3], c1 = cen[t3 + 1], c2 = cen[t3 + 2];
      if (a0 < lx) lx = a0; if (a1 < ly) ly = a1; if (a2 < lz) lz = a2;
      if (b0 > hx) hx = b0; if (b1 > hy) hy = b1; if (b2 > hz) hz = b2;
      if (c0 < clx) clx = c0; if (c1 < cly) cly = c1; if (c2 < clz) clz = c2;
      if (c0 > chx) chx = c0; if (c1 > chy) chy = c1; if (c2 > chz) chz = c2;
    }
    const id = nodeCount++;
    const id3 = id * 3;
    bLo[id3] = lx; bLo[id3 + 1] = ly; bLo[id3 + 2] = lz;
    bHi[id3] = hx; bHi[id3 + 1] = hy; bHi[id3 + 2] = hz;
    const count = end - start;
    if (count > LEAF) {
      const sx = chx - clx, sy = chy - cly, sz = chz - clz;
      const ax = sx >= sy && sx >= sz ? 0 : sy >= sz ? 1 : 2;
      const run = Array.from(order.subarray(start, end)).sort((p, q) => cen[p * 3 + ax] - cen[q * 3 + ax] || p - q);
      order.set(run, start);
      const mid = (start + end) >> 1;
      bLeft[id] = build(start, mid);
      bRight[id] = build(mid, end);
      bStart[id] = 0;
      bCount[id] = 0;
    } else {
      bLeft[id] = -1;
      bRight[id] = -1;
      bStart[id] = start;
      bCount[id] = count;
    }
    return id;
  }
  build(0, nTri);

  // Pre-pack triangles in BVH leaf order (stride 9: v0x,v0y,v0z, e1x,e1y,e1z, e2x,e2y,e2z)
  // so leaf traversal does zero index indirection and zero allocations.
  const packed = new Float64Array(nTri * 9);
  const triIdx = new Int32Array(nTri);
  for (let i = 0; i < nTri; i++) {
    const t = order[i];
    triIdx[i] = t;
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const p = i * 9;
    const ax = P[a], ay = P[a + 1], az = P[a + 2];
    packed[p] = ax; packed[p + 1] = ay; packed[p + 2] = az;
    packed[p + 3] = P[b] - ax; packed[p + 4] = P[b + 1] - ay; packed[p + 5] = P[b + 2] - az;
    packed[p + 6] = P[c] - ax; packed[p + 7] = P[c + 1] - ay; packed[p + 8] = P[c + 2] - az;
  }

  // Preallocated traversal stack (trace is synchronous and non-reentrant).
  const stack = new Int32Array(128);

  function trace(o, d, maxDistance) {
    const ox = o[0], oy = o[1], oz = o[2];
    const dx = d[0], dy = d[1], dz = d[2];
    const invX = 1 / dx, invY = 1 / dy, invZ = 1 / dz;
    const zeroX = dx === 0, zeroY = dy === 0, zeroZ = dz === 0;

    let bestTri = -1, bestT = maxDistance, bestU = 0, bestV = 0;
    let sp = 0;
    stack[sp++] = 0;

    while (sp > 0) {
      const id = stack[--sp];
      const id3 = id * 3;

      // Inlined slab test against node AABB
      let t0 = 0, t1 = bestT;
      if (zeroX) {
        if (ox < bLo[id3] || ox > bHi[id3]) continue;
      } else {
        let ta = (bLo[id3] - ox) * invX, tb = (bHi[id3] - ox) * invX;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) continue;
      }
      if (zeroY) {
        if (oy < bLo[id3 + 1] || oy > bHi[id3 + 1]) continue;
      } else {
        let ta = (bLo[id3 + 1] - oy) * invY, tb = (bHi[id3 + 1] - oy) * invY;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) continue;
      }
      if (zeroZ) {
        if (oz < bLo[id3 + 2] || oz > bHi[id3 + 2]) continue;
      } else {
        let ta = (bLo[id3 + 2] - oz) * invZ, tb = (bHi[id3 + 2] - oz) * invZ;
        if (ta > tb) { const s = ta; ta = tb; tb = s; }
        if (ta > t0) t0 = ta;
        if (tb < t1) t1 = tb;
        if (t0 > t1) continue;
      }

      const left = bLeft[id];
      if (left < 0) {
        const start = bStart[id];
        const end = start + bCount[id];
        for (let i = start; i < end; i++) {
          const p = i * 9;
          const e1x = packed[p + 3], e1y = packed[p + 4], e1z = packed[p + 5];
          const e2x = packed[p + 6], e2y = packed[p + 7], e2z = packed[p + 8];
          const px = dy * e2z - dz * e2y;
          const py = dz * e2x - dx * e2z;
          const pz = dx * e2y - dy * e2x;
          const det = e1x * px + e1y * py + e1z * pz;
          if (det > -1e-12 && det < 1e-12) continue;
          const inv = 1 / det;
          const sx = ox - packed[p], sy = oy - packed[p + 1], sz = oz - packed[p + 2];
          const u = (sx * px + sy * py + sz * pz) * inv;
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y;
          const qy = sz * e1x - sx * e1z;
          const qz = sx * e1y - sy * e1x;
          const v = (dx * qx + dy * qy + dz * qz) * inv;
          if (v < 0 || u + v > 1) continue;
          const tt = (e2x * qx + e2y * qy + e2z * qz) * inv;
          if (tt <= T_MIN) continue;
          const t = triIdx[i];
          if (tt < bestT || (tt === bestT && (bestTri < 0 || t < bestTri))) {
            bestT = tt;
            bestTri = t;
            bestU = u;
            bestV = v;
          }
        }
      } else {
        const right = bRight[id];
        // Push farther child first using entry t0 estimate along dominant axis
        const l3 = left * 3, r3 = right * 3;
        let dl = 0, dr = 0;
        if (!zeroX) {
          const lx = ((dx > 0 ? bLo[l3] : bHi[l3]) - ox) * invX;
          const rx = ((dx > 0 ? bLo[r3] : bHi[r3]) - ox) * invX;
          if (lx > dl) dl = lx;
          if (rx > dr) dr = rx;
        }
        if (!zeroY) {
          const ly = ((dy > 0 ? bLo[l3 + 1] : bHi[l3 + 1]) - oy) * invY;
          const ry = ((dy > 0 ? bLo[r3 + 1] : bHi[r3 + 1]) - oy) * invY;
          if (ly > dl) dl = ly;
          if (ry > dr) dr = ry;
        }
        if (!zeroZ) {
          const lz = ((dz > 0 ? bLo[l3 + 2] : bHi[l3 + 2]) - oz) * invZ;
          const rz = ((dz > 0 ? bLo[r3 + 2] : bHi[r3 + 2]) - oz) * invZ;
          if (lz > dl) dl = lz;
          if (rz > dr) dr = rz;
        }
        if (dl <= dr) {
          if (dr <= bestT) stack[sp++] = right;
          if (dl <= bestT) stack[sp++] = left;
        } else {
          if (dl <= bestT) stack[sp++] = left;
          if (dr <= bestT) stack[sp++] = right;
        }
      }
    }

    if (bestTri < 0) return null;
    const w = 1 - bestU - bestV;
    const a = I[bestTri * 3] * 3, b = I[bestTri * 3 + 1] * 3, c = I[bestTri * 3 + 2] * 3;
    const nd = (w * N[a] + bestU * N[b] + bestV * N[c]) * dx
      + (w * N[a + 1] + bestU * N[b + 1] + bestV * N[c + 1]) * dy
      + (w * N[a + 2] + bestU * N[b + 2] + bestV * N[c + 2]) * dz;
    return { triangle: bestTri, t: bestT, u: bestU, v: bestV, front: nd < 0 };
  }
  return { trace };
}
