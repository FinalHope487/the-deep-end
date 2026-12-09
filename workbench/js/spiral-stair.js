// Spiral stair (item 18). Pure geometry: no THREE, DOM or I/O. The mesh (geometry.js) and the light occupancy (makeSolid) both read the SAME ring vertices
// made here, so a tread that is drawn is a tread that is solid. A tread is a prism over `q` flat quadrilateral slices between an inner ring (the core) and
// an outer ring; the rings are polygons of S = q * stepsPerTurn corners, shared by every turn. Tread k (from 0) has its top at baseY + (k + 1) * rise and is
// `thickness` thick, and starts at ring corner (k * q) % S, so tread k + stepsPerTurn lies exactly one turn above tread k.
// Angles: 0 degrees points to +x; CW turns from +x toward +z (the angle grows with the slice number), CCW the other way.

export const SPIRAL_MAX_SLICES = 4096, SPIRAL_MAX_TRIANGLES = 100000;
const EPS = 1e-9;
const sub = (v) => Math.max(1, Math.ceil(v / 0.5));

// slices per step (q) and per turn (S): the outer arc of a slice is at most about 0.25 m and 15 degrees
export function spiralSlicing(radius, stepsPerTurn) {
  const angle = (2 * Math.PI) / stepsPerTurn;
  const q = Math.max(1, Math.ceil((radius * angle) / 0.25), Math.ceil(angle / (Math.PI / 12)));
  return { q, S: q * stepsPerTurn };
}

// An upper bound on the triangles the mesh needs, worked out from the validated numbers alone (before anything is allocated).
export function spiralBudget(s, H, q, S) {
  const T = s.steps, P = s.stepsPerTurn, R = s.radius, r = s.coreRadius, t = s.thickness, K = sub(R - r), V = sub(H);
  return T * q * 4 * K + T * q * 2 * sub(2 * R) * sub(t) + T * 4 * K * sub(t) + S * 2 * sub(2 * r) * (V + Math.ceil(T / P) + 2) + S * 2 * sub(r);
}

// Descriptor of a spiral whose plain numbers are already checked (room.js): ring corners, tread heights, bounds. Throws Error('fields ...') on anything that does not hold.
export function buildSpiral(s, baseY) {
  const R = s.radius, r = s.coreRadius, T = s.steps, P = s.stepsPerTurn, rise = s.rise, t = s.thickness, [cx, cz] = s.center;
  const { q, S } = spiralSlicing(R, P);
  if (!Number.isSafeInteger(S) || S > SPIRAL_MAX_SLICES) throw new Error(`fields "radius" and "stepsPerTurn": the ring would need ${S} slices (at most ${SPIRAL_MAX_SLICES})`);
  const topY = baseY + T * rise, H = topY - baseY;
  const budget = spiralBudget(s, H, q, S);
  if (!(budget <= SPIRAL_MAX_TRIANGLES)) throw new Error(`fields "radius", "steps" and "stepsPerTurn": the stair would need about ${budget} triangles (at most ${SPIRAL_MAX_TRIANGLES})`);
  const sign = s.direction === 'CW' ? 1 : -1, a0 = (s.startAngle * Math.PI) / 180;
  const ringIn = [], ringOut = [];
  for (let j = 0; j < S; j++) {
    const a = a0 + (sign * 2 * Math.PI * j) / S, c = Math.cos(a), sn = Math.sin(a);
    ringIn.push([cx + r * c, cz + r * sn]); ringOut.push([cx + R * c, cz + R * sn]);
  }
  for (const p of [...ringIn, ...ringOut]) if (!Number.isFinite(p[0]) || !Number.isFinite(p[1])) throw new Error('fields "center", "radius" and "coreRadius": a ring corner is not a finite number');
  // The real shape after rounding, every slice (a corner can round differently from its neighbour at large coordinates): first every size, then every polygon.
  const minSize = 0.001 - EPS, dist = (p, q2) => Math.hypot(q2[0] - p[0], q2[1] - p[1]);
  for (let j = 0; j < S; j++) {
    const j2 = (j + 1) % S;
    if (!(dist(ringOut[j], ringOut[j2]) >= minSize)) throw new Error(`fields "radius" and "stepsPerTurn": outer chord ${j} is under 0.001 m at these coordinates`);
    if (!(dist(ringIn[j], ringIn[j2]) >= minSize)) throw new Error(`fields "coreRadius" and "stepsPerTurn": core chord ${j} is under 0.001 m at these coordinates`);
    if (!(dist(ringIn[j], ringOut[j]) >= minSize)) throw new Error(`fields "radius" and "coreRadius": the tread width at corner ${j} is under 0.001 m at these coordinates`);
  }
  // every corner must lie within half a slice of its true angle: spiralContains() finds a slice from the angle and tries only the two next to it
  const wrapAng = (v) => Math.atan2(Math.sin(v), Math.cos(v));
  for (let j = 0; j < S; j++) {
    const want = a0 + (sign * 2 * Math.PI * j) / S;
    for (const ring of [ringIn, ringOut]) if (!(Math.abs(wrapAng(Math.atan2(ring[j][1] - cz, ring[j][0] - cx) - want)) < Math.PI / S)) throw new Error(`fields "center", "radius" and "coreRadius": corner ${j} is more than half a slice off its angle at these coordinates`);
  }
  // the angle limit does not make a slice a real quadrilateral (rounded corners can still line up three in a row), so every slice must be strictly convex turning the way of
  // the stair, and every core slice a real triangle: the tread triangles, the normals and the solid test all need that
  const turn = (p, q2, r2) => (q2[0] - p[0]) * (r2[1] - q2[1]) - (q2[1] - p[1]) * (r2[0] - q2[0]);
  for (let j = 0; j < S; j++) {
    const j2 = (j + 1) % S, quad = [ringIn[j], ringOut[j], ringOut[j2], ringIn[j2]];
    for (let n = 0; n < 4; n++) { const cr = turn(quad[n], quad[(n + 1) % 4], quad[(n + 2) % 4]); if (!Number.isFinite(cr) || !(cr * sign > 0)) throw new Error(`fields "center", "radius" and "coreRadius": slice ${j} is degenerate or not strictly convex at these coordinates`); }
    const ct = turn([cx, cz], ringIn[j], ringIn[j2]);
    if (!Number.isFinite(ct) || !(ct * sign > 0)) throw new Error(`fields "center" and "coreRadius": core triangle ${j} is degenerate or reversed at these coordinates`);
  }
  const treads = [];
  let prevTop = baseY;
  for (let k = 0; k < T; k++) {
    const y1 = baseY + (k + 1) * rise, y0 = y1 - t;
    if (!Number.isFinite(y1) || !(y1 - y0 >= 0.001 - EPS)) throw new Error('fields "thickness" and "rise": a tread is under 0.001 m thick at these heights');
    if (!(y0 - prevTop >= 0.001 - EPS)) throw new Error(k === 0 ? 'fields "rise" and "thickness": the first tread leaves under 0.001 m under it at these heights' : 'fields "rise" and "thickness": two treads leave under 0.001 m between them at these heights');
    treads.push({ y0, y1 }); prevTop = y1;
  }
  if (treads[T - 1].y1 !== topY) throw new Error('fields "rise" and "steps": the last tread does not end at the top of the stair');
  const bounds = { x0: cx - R, x1: cx + R, z0: cz - R, z1: cz + R, y0: baseY, y1: topY };
  if (!(bounds.x1 - bounds.x0 >= 0.001 - EPS) || !(bounds.z1 - bounds.z0 >= 0.001 - EPS)) throw new Error('fields "center" and "radius": the footprint is under 0.001 m across at these coordinates');
  return { baseY, topY, q, S, segmentsPerStep: q, segmentsPerTurn: S, sign, a0, ringIn, ringOut, treads, bounds };
}

// the treads that join the core inside slice j (every turn): their [y0, y1] intervals, lowest first
export function spiralCoreCuts(s, j) {
  const out = [];
  for (let k = Math.floor(j / s.q); k < s.steps; k += s.stepsPerTurn) out.push([s.treads[k].y0, s.treads[k].y1]);
  return out;
}

// is the point (px, pz) inside the convex polygon `pts` (edges and corners count)? Either winding.
function inConvex(pts, px, pz) {
  let neg = false, pos = false;
  for (let i = 0; i < pts.length; i++) {
    const a = pts[i], b = pts[(i + 1) % pts.length], c = (b[0] - a[0]) * (pz - a[1]) - (b[1] - a[1]) * (px - a[0]);
    if (c < 0) neg = true; else if (c > 0) pos = true;
    if (neg && pos) return false;
  }
  return true;
}

// Is the point solid? Core: the triangles centre / two inner corners, from baseY to topY. Tread: the quadrilateral of a slice that the tread covers, while y
// is inside the thickness of that tread. The slice is found from the angle; the two neighbours are tried too, so a point on a slice edge cannot fall between.
export function spiralContains(s, x, y, z) {
  if (y < s.baseY || y > s.topY) return false;
  const b = s.bounds;
  if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) return false;
  const [cx, cz] = s.center, S = s.S, TAU = 2 * Math.PI;
  const rel = ((((Math.atan2(z - cz, x - cx) - s.a0) * s.sign) % TAU) + TAU) % TAU, jc = Math.floor((rel / TAU) * S);
  // the tread whose thickness holds y (their heights never overlap: rise > thickness)
  let k = -1;
  const g = Math.ceil((y - s.baseY) / s.rise) - 1;
  for (const n of [g - 1, g, g + 1]) if (n >= 0 && n < s.steps && y >= s.treads[n].y0 && y <= s.treads[n].y1) { k = n; break; }
  const first = k < 0 ? 0 : (k * s.q) % S;
  for (const dj of [-1, 0, 1]) {
    const j = (((jc + dj) % S) + S) % S, j2 = (j + 1) % S;
    if (inConvex([[cx, cz], s.ringIn[j], s.ringIn[j2]], x, z)) return true;
    if (k >= 0 && ((j - first + S) % S) < s.q && inConvex([s.ringIn[j], s.ringOut[j], s.ringOut[j2], s.ringIn[j2]], x, z)) return true;
  }
  return false;
}
