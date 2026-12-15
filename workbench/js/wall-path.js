// Wall path maths (components-plan item 16): one definition of a curved or slanted wall, shared by the parser, the mesh, the solid
// query, the light and the collision. Pure: no three.js, no DOM.
// A path is { points: [[x, z], ...] (m), bulge: [b per segment], thickness, caps: 'flat' | 'round', closed }. Seen from above
// (y up, x to the right, z toward the viewer), "left" of a direction (dx, dz) is (dz, -dx). bulge = tan(arc angle / 4): 0 is straight,
// a positive value turns the path to the left (the arc's centre is on the left), 1 is a half circle.
// The footprint is one polygon (an open path) or two loops (a closed ring), built from the centre line sampled every SAMPLE m on arcs
// and every LINE_STEP m on straight parts, offset by thickness / 2 with mitred joints. Everything else reads that polygon, so the mesh,
// the light and the body see the same wall.

export const SAMPLE = 0.25, LINE_STEP = 0.5, CAP_STEP = 0.25, MAX_TURN = (150 * Math.PI) / 180;
// an arc step turns by at most ARC_TURN, so a small ring still has 16 samples and the inner mitre stays short; a bulge whose arc sags
// less than MIN_SAG m from its chord is straight (a tiny bulge would put the centre at infinity)
export const ARC_TURN = Math.PI / 8, MIN_SAG = 1e-6, MAX_SAMPLES = 4096;
const left = (dx, dz) => [dz, -dx];

// the arc of a segment a -> b with bulge t, or null for a straight one: { c: [x, z], r, a0 (atan2 angle of a), sweep (signed), len }
export function segmentArc(a, b, t) {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  if ((Math.abs(t) * L) / 2 < MIN_SAG) return null;
  const theta = 4 * Math.atan(Math.abs(t)), sg = Math.sign(t);
  const r = L / (2 * Math.sin(theta / 2)), s = (Math.abs(t) * L) / 2;
  const [lx, lz] = left((b[0] - a[0]) / L, (b[1] - a[1]) / L), m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
  const c = [m[0] + sg * lx * (r - s), m[1] + sg * lz * (r - s)];
  // a left turn seen from above runs toward smaller atan2(z, x) angles
  return { c, r, a0: Math.atan2(a[1] - c[1], a[0] - c[0]), sweep: -sg * theta, len: r * theta };
}

// samples of one segment: every SAMPLE m and every ARC_TURN on an arc, every LINE_STEP m on a straight one
const segmentSamples = (len, arc) => Math.max(1, Math.ceil(len / (arc ? SAMPLE : LINE_STEP)), arc ? Math.ceil(Math.abs(arc.sweep) / ARC_TURN) : 1);
const capSamples = (h) => Math.max(4, Math.ceil((Math.PI * h) / CAP_STEP));

// the number of points the outline will have, counted before any is made (the parser refuses a path over MAX_SAMPLES); Infinity if a
// number is not finite
export function pathSampleCount(path) {
  let n = 1;
  for (let i = 0; i + 1 < path.points.length; i++) {
    const a = path.points[i], b = path.points[i + 1], arc = segmentArc(a, b, path.bulge[i] ?? 0), len = arc ? arc.len : Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (!Number.isFinite(len)) return Infinity;
    n += segmentSamples(len, arc);
  }
  if (!path.closed && path.caps === 'round') n += 2 * capSamples(path.thickness / 2);
  return Number.isFinite(n) ? n : Infinity;
}

// the centre line: samples { p: [x, z], s (length along the path), corner (a joint between two segments or an end) }
export function centreLine(path) {
  const pts = path.points, out = [];
  let s = 0;
  for (let i = 0; i + 1 < pts.length; i++) {
    const a = pts[i], b = pts[i + 1], arc = segmentArc(a, b, path.bulge[i] ?? 0);
    const len = arc ? arc.len : Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = segmentSamples(len, arc);
    for (let k = i === 0 ? 0 : 1; k <= n; k++) {
      const f = k / n;
      const p = arc ? [arc.c[0] + arc.r * Math.cos(arc.a0 + arc.sweep * f), arc.c[1] + arc.r * Math.sin(arc.a0 + arc.sweep * f)] : [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      if (k === n) p.splice(0, 2, b[0], b[1]); // the segment ends exactly on its point
      out.push({ p, s: s + len * f, corner: k === 0 || k === n });
    }
    s += len;
  }
  return out;
}

// the outline: for every centre sample the left and right offset points, and per sample the unit direction of the next stretch.
// Returns { line, lefts, rights, dirs, normals (mitre directions, unit), closed, total (centre-line length) }.
export function outline(path) {
  const line = centreLine(path), closed = path.closed, h = path.thickness / 2, total = line.at(-1).s;
  if (closed) line.pop(); // the last sample repeats the first
  const m = line.length;
  const dirAt = (i) => { const a = line[i].p, b = line[(i + 1) % m].p, l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  const dirs = [], lefts = [], rights = [], normals = [];
  for (let i = 0; i < m; i++) dirs.push(closed || i < m - 1 ? dirAt(i) : dirs[i - 1]);
  for (let i = 0; i < m; i++) {
    const dIn = closed ? dirs[(i - 1 + m) % m] : i === 0 ? dirs[0] : dirs[i - 1], dOut = dirs[i];
    const nIn = left(...dIn), nOut = left(...dOut);
    let nx = nIn[0] + nOut[0], nz = nIn[1] + nOut[1], l = Math.hypot(nx, nz);
    if (l < 1e-9) { nx = nOut[0]; nz = nOut[1]; l = 1; } // a full turn back: refused by the parser
    nx /= l; nz /= l;
    const k = h / Math.max(1e-9, nx * nOut[0] + nz * nOut[1]); // mitre length
    const p = line[i].p;
    lefts.push([p[0] + nx * k, p[1] + nz * k]); rights.push([p[0] - nx * k, p[1] - nz * k]); normals.push([nx, nz]);
  }
  return { line, lefts, rights, dirs, normals, closed, total };
}

// the end caps of an open path, as point lists from the left offset to the right offset (both included), going round the outside
export function capPoints(path, o) {
  if (o.closed) return { start: [], end: [] };
  const h = path.thickness / 2, last = o.line.length - 1;
  const cap = (centre, from, d) => { // half circle around centre, from the left offset (from) round the outside (direction d) to the right one
    if (path.caps !== 'round') return [];
    const S = capSamples(h), a0 = Math.atan2(from[1] - centre[1], from[0] - centre[0]);
    const turn = Math.sign((Math.cos(a0 + 0.1) - Math.cos(a0)) * d[0] + (Math.sin(a0 + 0.1) - Math.sin(a0)) * d[1]) || 1; // start toward d
    const pts = [];
    for (let k = 1; k < S; k++) { const a = a0 + turn * (Math.PI * k) / S; pts.push([centre[0] + h * Math.cos(a), centre[1] + h * Math.sin(a)]); }
    return pts;
  };
  const dEnd = o.dirs[last], dStart = o.dirs[0];
  return {
    end: [o.lefts[last], ...cap(o.line[last].p, o.lefts[last], dEnd), o.rights[last]],
    start: [o.rights[0], ...cap(o.line[0].p, o.rights[0], [-dStart[0], -dStart[1]]), o.lefts[0]],
  };
}

// the footprint as closed loops of [x, z] (even-odd: a ring is two loops)
export function footprint(path) {
  const o = outline(path);
  if (o.closed) return { o, loops: [o.lefts, o.rights] };
  const caps = capPoints(path, o);
  return { o, loops: [[...o.lefts, ...caps.end.slice(1, -1), ...[...o.rights].reverse(), ...caps.start.slice(1, -1)]] };
}

// a prepared path for the queries: loops, bounding box, top and bottom
export function preparePath(path) {
  const { o, loops } = footprint(path);
  return prepareLoops(loops, o);
}
// the same for any footprint given as closed loops (K7: the rounded platform has no centre line, so o is null)
export function prepareLoops(loops, o = null) {
  const all = loops.flat();
  const box = { x0: Math.min(...all.map((p) => p[0])), x1: Math.max(...all.map((p) => p[0])), z0: Math.min(...all.map((p) => p[1])), z1: Math.max(...all.map((p) => p[1])) };
  const prep = { o, loops, box };
  // per edge j -> j + 1 of each loop, the unit normal toward the free side, probed at the edge's middle (a corner can lie on another edge)
  prep.edgeNormals = loops.map((loop) => loop.map((a, j) => {
    const b = loop[(j + 1) % loop.length], ex = b[0] - a[0], ez = b[1] - a[1], l = Math.hypot(ex, ez) || 1, nx = ez / l, nz = -ex / l;
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2, probe = Math.max(1e-6, l * 1e-3);
    return footprintContains(prep, mx + nx * probe, mz + nz * probe) ? [-nx, -nz] : [nx, nz];
  }));
  return prep;
}

// is (x, z) inside the footprint?
export function footprintContains(prep, x, z) {
  const b = prep.box;
  if (x < b.x0 || x > b.x1 || z < b.z0 || z > b.z1) return false;
  let inside = false;
  for (const loop of prep.loops) {
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [xi, zi] = loop[i], [xj, zj] = loop[j];
      if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
    }
  }
  return inside;
}

// the nearest point of the footprint's edge to (x, z): { q: [x, z], d2, li (loop), j (edge from point j to j + 1), t (0..1 along it) }
function nearestEdge(prep, x, z) {
  let best = { q: null, d2: Infinity };
  for (let li = 0; li < prep.loops.length; li++) {
    const loop = prep.loops[li];
    for (let i = 0, j = loop.length - 1; i < loop.length; j = i++) {
      const [ax, az] = loop[j], [bx, bz] = loop[i], ex = bx - ax, ez = bz - az, l2 = ex * ex + ez * ez;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * ex + (z - az) * ez) / l2)) : 0;
      const qx = ax + ex * t, qz = az + ez * t, d2 = (x - qx) ** 2 + (z - qz) ** 2;
      if (d2 < best.d2) best = { q: [qx, qz], d2, li, j, t };
    }
  }
  return best;
}

// Contact of a circle (centre x, z, radius) with the footprint, or null. As columnContact: { nx, nz, push } moves the circle out.
export function pathContact(prep, x, z, radius) {
  const b = prep.box;
  if (x + radius <= b.x0 || x - radius >= b.x1 || z + radius <= b.z0 || z - radius >= b.z1) return null;
  const { q, d2, li, j, t } = nearestEdge(prep, x, z), dl = Math.sqrt(d2);
  if (dl < 1e-9) { // the centre is on the edge: push it out toward the free side
    const ns = prep.edgeNormals[li], m = ns.length, n1 = ns[j];
    const corner = t < 1e-9 ? ns[(j - 1 + m) % m] : t > 1 - 1e-9 ? ns[(j + 1) % m] : null;
    if (!corner) return { nx: n1[0], nz: n1[1], push: radius };
    // on a corner: along the bisector of the two face normals, far enough to clear the nearer face line of both (an inner corner needs more)
    let bx = n1[0] + corner[0], bz = n1[1] + corner[1];
    const bl = Math.hypot(bx, bz);
    if (bl < 1e-9) return { nx: n1[0], nz: n1[1], push: radius };
    bx /= bl; bz /= bl;
    const reach = radius / Math.max(1e-3, bx * n1[0] + bz * n1[1]), near = (k) => { const e = nearestEdge(prep, q[0] + bx * k, q[1] + bz * k); return !footprintContains(prep, q[0] + bx * k, q[1] + bz * k) && e.d2 >= (radius - 1e-9) ** 2; };
    return { nx: bx, nz: bz, push: near(radius) ? radius : reach };
  }
  if (!footprintContains(prep, x, z)) {
    if (dl >= radius - 1e-9) return null; // touching (within rounding) is not overlapping
    return { nx: (x - q[0]) / dl, nz: (z - q[1]) / dl, push: radius - dl };
  }
  return { nx: (q[0] - x) / dl, nz: (q[1] - z) / dl, push: dl + radius };
}

// grid cells (cx, cz) the footprint covers with a positive area (cells whose rectangle meets the polygon's inside)
export function pathCells(prep, unit) {
  const b = prep.box, out = [];
  const segHitsRect = (ax, az, bx, bz, x0, z0, x1, z1) => { // Liang-Barsky, strictly inside the open rectangle
    let t0 = 0, t1 = 1;
    const dx = bx - ax, dz = bz - az;
    for (const [p, q] of [[-dx, ax - x0], [dx, x1 - ax], [-dz, az - z0], [dz, z1 - az]]) {
      if (p === 0) { if (q <= 0) return false; continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) return false; if (r > t0) t0 = r; } else { if (r < t0) return false; if (r < t1) t1 = r; }
    }
    return t1 - t0 > 1e-9;
  };
  for (let cz = Math.floor(b.z0 / unit); cz <= Math.floor(b.z1 / unit); cz++) {
    for (let cx = Math.floor(b.x0 / unit); cx <= Math.floor(b.x1 / unit); cx++) {
      const x0 = cx * unit, z0 = cz * unit, x1 = x0 + unit, z1 = z0 + unit;
      let hit = footprintContains(prep, x0 + unit / 2, z0 + unit / 2);
      for (const loop of prep.loops) {
        if (hit) break;
        for (let i = 0, j = loop.length - 1; i < loop.length && !hit; j = i++) hit = segHitsRect(loop[j][0], loop[j][1], loop[i][0], loop[i][1], x0, z0, x1, z1);
      }
      if (hit) out.push([cx, cz]);
    }
  }
  return out;
}

// the sharpest turn of the centre line at a joint (radians) and the smallest arc radius: the parser's checks
export function pathShape(path) {
  let turn = 0, radius = Infinity, shortest = Infinity;
  const pts = path.points, segs = pts.length - 1;
  const tangents = []; // [start direction, end direction] per segment
  for (let i = 0; i < segs; i++) {
    const a = pts[i], b = pts[i + 1], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    shortest = Math.min(shortest, L);
    const arc = segmentArc(a, b, path.bulge[i] ?? 0);
    if (!arc) { const d = [(b[0] - a[0]) / L, (b[1] - a[1]) / L]; tangents.push([d, d]); continue; }
    radius = Math.min(radius, arc.r);
    const tan = (ang) => { const s = Math.sign(arc.sweep); return [-Math.sin(ang) * s, Math.cos(ang) * s]; };
    tangents.push([tan(arc.a0), tan(arc.a0 + arc.sweep)]);
  }
  const joints = path.closed ? segs : segs - 1;
  for (let i = 0; i < joints; i++) {
    const d0 = tangents[i][1], d1 = tangents[(i + 1) % segs][0];
    turn = Math.max(turn, Math.acos(Math.max(-1, Math.min(1, d0[0] * d1[0] + d0[1] * d1[1]))));
  }
  return { turn, radius, shortest };
}

// What is wrong with a prepared footprint, or null. The parser refuses: a side that runs backward along its stretch (the inner mitre of a
// tight corner or a thick wall folds back), a loop whose edges cross or touch (the path crosses itself, or a cap reaches the wall), and for
// a ring two loops that cross or do not nest. Edges are compared in a sweep along x, so a long path stays quick.
export function footprintProblem(prep) {
  const o = prep.o, m = o.line.length, stretches = o.closed ? m : m - 1;
  for (let i = 0; i < stretches; i++) {
    const j = (i + 1) % m, d = o.dirs[i];
    for (const side of [o.lefts, o.rights]) if (!((side[j][0] - side[i][0]) * d[0] + (side[j][1] - side[i][1]) * d[1] > 1e-6)) return `the ${side === o.lefts ? 'left' : 'right'} face folds back near (${o.line[i].p.map((v) => +v.toFixed(3)).join(', ')}): the wall is too thick for this corner or curve`;
  }
  const edges = [];
  prep.loops.forEach((loop, li) => { for (let i = 0; i < loop.length; i++) edges.push({ li, i, n: loop.length, a: loop[i], b: loop[(i + 1) % loop.length] }); });
  for (const e of edges) { e.x0 = Math.min(e.a[0], e.b[0]); e.x1 = Math.max(e.a[0], e.b[0]); e.z0 = Math.min(e.a[1], e.b[1]); e.z1 = Math.max(e.a[1], e.b[1]); }
  edges.sort((p, q) => p.x0 - q.x0);
  const orient = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
  const onSeg = (a, b, c) => Math.min(a[0], b[0]) - 1e-12 <= c[0] && c[0] <= Math.max(a[0], b[0]) + 1e-12 && Math.min(a[1], b[1]) - 1e-12 <= c[1] && c[1] <= Math.max(a[1], b[1]) + 1e-12;
  const meet = (p, q) => {
    const d1 = orient(p.a, p.b, q.a), d2 = orient(p.a, p.b, q.b), d3 = orient(q.a, q.b, p.a), d4 = orient(q.a, q.b, p.b), eps = 1e-12;
    if (((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps))) return true;
    return (Math.abs(d1) <= eps && onSeg(p.a, p.b, q.a)) || (Math.abs(d2) <= eps && onSeg(p.a, p.b, q.b)) || (Math.abs(d3) <= eps && onSeg(q.a, q.b, p.a)) || (Math.abs(d4) <= eps && onSeg(q.a, q.b, p.b));
  };
  const active = [];
  for (const e of edges) {
    for (let k = active.length - 1; k >= 0; k--) if (active[k].x1 < e.x0 - 1e-9) active.splice(k, 1);
    for (const f of active) {
      if (f.z1 < e.z0 - 1e-9 || e.z1 < f.z0 - 1e-9) continue;
      if (f.li === e.li && (Math.abs(f.i - e.i) === 1 || Math.abs(f.i - e.i) === e.n - 1)) continue; // neighbours share a corner
      if (meet(e, f)) return `the wall crosses or touches itself near (${+e.a[0].toFixed(3)}, ${+e.a[1].toFixed(3)})`;
    }
    active.push(e);
  }
  if (prep.loops.length === 2) {
    const [A, B] = prep.loops, inA = (p) => footprintContains({ box: prep.box, loops: [A] }, p[0], p[1]), inB = (p) => footprintContains({ box: prep.box, loops: [B] }, p[0], p[1]);
    if (!inA(B[0]) && !inB(A[0])) return 'the two faces of the ring do not nest';
  }
  return null;
}

// K3: a straight wall whose top slants from height at the first point to heightTo at the last (the check in room.js allows only two points, no bulge).
// slant = { x0, z0, dx, dz (unit), L, top0, top1 } with absolute top heights; s is the distance along the line, clamped to 0..L (the caps keep the end heights).
export function slantOf(p, baseY) {
  const [a, b] = p.points, L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  return { x0: a[0], z0: a[1], dx: (b[0] - a[0]) / L, dz: (b[1] - a[1]) / L, L, top0: baseY + p.height, top1: baseY + p.heightTo };
}
export const slantTopAtS = (sl, s) => sl.top0 + (sl.top1 - sl.top0) * Math.max(0, Math.min(1, s / sl.L));
// the top of a wall path above (x, z): its slanted top, or topY for an ordinary wall
export function wallTopAt(p, x, z) {
  const sl = p.slant;
  return sl === undefined ? p.topY : slantTopAtS(sl, (x - sl.x0) * sl.dx + (z - sl.z0) * sl.dz);
}
