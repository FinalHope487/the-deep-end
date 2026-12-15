// Column maths (components-plan item 8): one definition of the shape, shared by the parser, the mesh, the solid query and the collision.
// Pure: no three.js, no DOM. A column is { center: [x, z], shape: 'round' | 'square' | 'funnel', baseSize, topSize, height, baseY }.
// Sizes are full diameters (round, funnel) or full side lengths (square). `baseY` is the floor height under it, set by the parser.
// A funnel is a round column that is narrower at the bottom: its radius grows linearly with the height.

const isBox = (c) => c.shape === 'square';

export const columnTop = (c) => c.baseY + c.height;
export const columnMaxHalf = (c) => Math.max(c.baseSize, c.topSize) / 2;

// K4: the half size of a flared funnel as [t, half] (t 0..1 up the height): half = base + (top - base) * t^flare, in segments whose chord is within 0.005 m of the curve
const flareCache = new WeakMap();
export function flareProfile(c) {
  let p = flareCache.get(c);
  if (p) return p;
  const h0 = c.baseSize / 2, h1 = c.topSize / 2, f = (t) => h0 + (h1 - h0) * t ** c.flare;
  let n = Math.max(8, Math.ceil(Math.hypot(h1 - h0, c.height) / 0.25));
  if (n > 4096) throw new RangeError('flare profile exceeds tessellation bounds');
  for (;;) {
    let e = 0;
    for (let i = 0; i < n; i++) for (let k = 1; k < 5; k++) { const t = (i + k / 5) / n; e = Math.max(e, Math.abs(f(t) - f(i / n) - ((f((i + 1) / n) - f(i / n)) * k) / 5)); }
    if (e <= 0.005) break;
    n = Math.ceil(n * 1.25);
    if (n > 4096) throw new RangeError('flare profile exceeds tessellation bounds');
  }
  p = Array.from({ length: n + 1 }, (_, i) => [i / n, f(i / n)]);
  flareCache.set(c, p);
  return p;
}

// half size (radius, or half the side) at the world height y; clamped to the column's own height range
export function columnHalfSizeAt(c, y) {
  const t = Math.max(0, Math.min(1, (y - c.baseY) / c.height));
  if (c.flare > 1) { // K4: the radius follows the sampled flare polyline (the mesh draws its rings from the same one)
    const p = flareProfile(c);
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (p[mid][0] <= t) lo = mid; else hi = mid; }
    return p[lo][1] + ((p[hi][1] - p[lo][1]) * (t - p[lo][0])) / (p[hi][0] - p[lo][0]);
  }
  return (c.baseSize + (c.topSize - c.baseSize) * t) / 2;
}

// is the point (x, y, z) inside the solid column?
export function columnContains(c, x, y, z) {
  if (y < c.baseY || y > columnTop(c)) return false;
  const h = columnHalfSizeAt(c, y), dx = x - c.center[0], dz = z - c.center[1];
  return isBox(c) ? Math.abs(dx) < h && Math.abs(dz) < h : dx * dx + dz * dz < h * h;
}

// Contact of a circle (centre x,z, radius) with the column's horizontal section of half size `halfSize`.
// Returns null when apart, else { nx, nz, push }: move the circle by push along the unit vector (nx, nz) to just touch.
export function columnContact(c, x, z, radius, halfSize) {
  const dx = x - c.center[0], dz = z - c.center[1];
  if (!isBox(c)) {
    const dist = Math.hypot(dx, dz), reach = halfSize + radius;
    if (dist >= reach) return null;
    if (dist < 1e-9) return { nx: 1, nz: 0, push: reach }; // centre on the axis: leave toward +x
    return { nx: dx / dist, nz: dz / dist, push: reach - dist };
  }
  const qx = Math.max(-halfSize, Math.min(halfSize, dx)), qz = Math.max(-halfSize, Math.min(halfSize, dz));
  const ex = dx - qx, ez = dz - qz, d2 = ex * ex + ez * ez;
  if (d2 > 1e-12) {
    if (d2 >= radius * radius) return null;
    const dl = Math.sqrt(d2);
    return { nx: ex / dl, nz: ez / dl, push: radius - dl };
  }
  // centre inside the square: leave through the nearest face (ties: -x, +x, -z, +z)
  const f = [halfSize + dx, halfSize - dx, halfSize + dz, halfSize - dz], m = Math.min(...f);
  const k = f.indexOf(m);
  return { nx: k === 0 ? -1 : k === 1 ? 1 : 0, nz: k === 2 ? -1 : k === 3 ? 1 : 0, push: m + radius };
}

// distance from the point (px, pz) to the axis-aligned rectangle [x0,x1] x [z0,z1], squared
const rectDist2 = (x0, z0, x1, z1, px, pz) => (px - Math.max(x0, Math.min(x1, px))) ** 2 + (pz - Math.max(z0, Math.min(z1, pz))) ** 2;

// grid cells (cx, cz) that the widest section of the column covers with a positive area; may lie outside the plan
export function columnFootprintCells(c, unit) {
  const h = columnMaxHalf(c), [cx, cz] = c.center, out = [];
  for (let z = Math.floor((cz - h) / unit); z <= Math.floor((cz + h) / unit); z++) {
    for (let x = Math.floor((cx - h) / unit); x <= Math.floor((cx + h) / unit); x++) {
      const x0 = x * unit, z0 = z * unit, x1 = x0 + unit, z1 = z0 + unit;
      const hit = isBox(c) ? x1 > cx - h + 1e-9 && x0 < cx + h - 1e-9 && z1 > cz - h + 1e-9 && z0 < cz + h - 1e-9 : rectDist2(x0, z0, x1, z1, cx, cz) < h * h - 1e-12;
      if (hit) out.push([x, z]);
    }
  }
  return out;
}

// do the widest sections of two columns overlap with a positive area?
export function columnsOverlap(a, b) {
  const ha = columnMaxHalf(a), hb = columnMaxHalf(b), dx = Math.abs(a.center[0] - b.center[0]), dz = Math.abs(a.center[1] - b.center[1]);
  if (isBox(a) && isBox(b)) return dx < ha + hb - 1e-9 && dz < ha + hb - 1e-9;
  if (!isBox(a) && !isBox(b)) return Math.hypot(dx, dz) < ha + hb - 1e-9;
  const [box, ball, hbox, hball] = isBox(a) ? [a, b, ha, hb] : [b, a, hb, ha];
  return rectDist2(box.center[0] - hbox, box.center[1] - hbox, box.center[0] + hbox, box.center[1] + hbox, ball.center[0], ball.center[1]) < hball * hball - 1e-12;
}
