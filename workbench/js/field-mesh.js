// js/field.js world -> geometry, one 16 x 16 m chunk of columns (whole height) at a time. Pure: no THREE, no DOM.
// A face is drawn exactly where air meets solid, so what is seen and what stops a body cannot disagree. Dressing (columns,
// railings, windows, lamps) is added on top and never lies in the same plane as another face looking the same way.
//
// Every vertex carries: pos, nor, uv (metres), kind, ao (vec4) and ex (vec4).
//   flat faces (floor, ceiling): ao = [wall bits (8), unused (4), stair nose bits (4), 0]; ex = [cx, cz, r, shape]
//     shape 1 soft shadow of a round column, 2 of a square one, 3 a round hole (skylight)
//   upright faces: ao = [floor y the face stands on, ceiling y it runs into, corner a, corner b] (NONE where there is none)

import { SIGN_W, EXIT_W, SIGN_H } from '/v1js/field-signs.js';
export const CHUNK = 16;
export const KIND = { floor: 0, ceiling: 1, wall: 2, round: 3, paint: 4, pane: 5, lamp: 6, trim: 7, door: 8, sphere: 9, tube: 10, step: 11 };
export const NONE = -10000;
const HEAD = 1.9, STEP_UP = 0.45, STEP_DOWN = 0.7, HALF = 192;
const LAP = 0.004;   // LAP: faces reach a little past their edge, or light shows through the seams
// 0:+x 1:+z 2:-x 3:-z, then the diagonals
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const AROUND = [...SIDES, [1, 1], [-1, 1], [-1, -1], [1, -1]];

const cm = (v) => Math.round(v * 100) / 100;
const mod = (a, b) => ((a % b) + b) % b;
const airAt = (F, x, z, y) => F.column(x, z).some((s) => s.lo <= y && s.hi >= y);

// ---------- buffers ----------
function buffer() { return { pos: [], nor: [], uv: [], kind: [], ao: [], ex: [], idx: [] }; }
const ZERO = [0, 0, 0, 0], FREE = [NONE, -NONE, NONE, NONE];

function vert(B, p, n, uv, kind, ao, ex) {
  B.pos.push(p[0], p[1], p[2]); B.nor.push(n[0], n[1], n[2]); B.uv.push(uv[0], uv[1]); B.kind.push(kind);
  B.ao.push(ao[0], ao[1], ao[2], ao[3]); B.ex.push(ex[0], ex[1], ex[2], ex[3]);
  return B.pos.length / 3 - 1;
}

// a triangle or quad p[] that looks along n: the winding is worked out here, so it cannot be inside out
function face(B, p, n, uvs, kind, ao = FREE, ex = ZERO) {
  const [a, b, c] = p;
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2], vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  const flip = (uy * vz - uz * vy) * n[0] + (uz * vx - ux * vz) * n[1] + (ux * vy - uy * vx) * n[2] < 0;
  const at = p.map((q, k) => vert(B, q, n, uvs[k], kind, ao, ex));
  for (let k = 1; k + 1 < at.length; k++) B.idx.push(at[0], at[flip ? k + 1 : k], at[flip ? k : k + 1]);
}

// horizontal rectangle
function flat(B, x0, z0, x1, z1, y, up, kind, ao = ZERO, ex = ZERO) {
  face(B, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, up, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]], kind, ao, ex);
}

// upright rectangle on the plane x = c (axis 0) or z = c (axis 1), from a0 to a1 along it, looking s along the axis
function wall(B, axis, c, a0, a1, y0, y1, s, kind, ao = FREE, ex = ZERO) {
  const p = (a, y) => (axis === 0 ? [c, y, a] : [a, y, c]);
  face(B, [p(a0, y0), p(a1, y0), p(a1, y1), p(a0, y1)], axis === 0 ? [s, 0, 0] : [0, 0, s], [[a0, y0], [a1, y0], [a1, y1], [a0, y1]], kind, ao, ex);
}

// a box; `skip` names faces left out: 'x0', 'x1', 'z0', 'z1', 'y0', 'y1'
function box(B, x0, y0, z0, x1, y1, z1, kind, skip = '') {
  const ao = [y0, -NONE, NONE, NONE];
  if (!skip.includes('y1')) flat(B, x0, z0, x1, z1, y1, 1, kind);
  if (!skip.includes('y0')) flat(B, x0, z0, x1, z1, y0, -1, kind);
  if (!skip.includes('x0')) wall(B, 0, x0, z0, z1, y0, y1, -1, kind, ao);
  if (!skip.includes('x1')) wall(B, 0, x1, z0, z1, y0, y1, 1, kind, ao);
  if (!skip.includes('z0')) wall(B, 1, z0, x0, x1, y0, y1, -1, kind, ao);
  if (!skip.includes('z1')) wall(B, 1, z1, x0, x1, y0, y1, 1, kind, ao);
}

// surface of revolution round (x, z): profile [[r, y], ...] from the bottom up; out = 1 seen from outside, -1 from inside
function turned(B, x, z, profile, out, kind, ao, sides = 24) {
  const around = Math.max(1, Math.round(2 * Math.PI * profile[0][0] * 3)) / 3;   // whole tiles round the shaft
  const rows = profile.map(([r, y], k) => {
    const [ra, ya] = profile[Math.max(0, k - 1)], [rb, yb] = profile[Math.min(profile.length - 1, k + 1)];
    const l = Math.hypot(rb - ra, yb - ya) || 1, nr = (yb - ya) / l, ny = -(rb - ra) / l;
    let v = 0;
    for (let q = 1; q <= k; q++) v += Math.hypot(profile[q][0] - profile[q - 1][0], profile[q][1] - profile[q - 1][1]);
    const row = [];
    for (let i = 0; i <= sides; i++) {
      const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
      row.push(vert(B, [x + c * r, y, z + s * r], [out * c * nr, out * ny, out * s * nr], [(i / sides) * around, profile[0][1] + v], kind, ao, ZERO));
    }
    return row;
  });
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < sides; i++) {
    const a = rows[k][i], b = rows[k][i + 1], c = rows[k + 1][i + 1], d = rows[k + 1][i];
    if (out > 0) B.idx.push(a, d, c, a, c, b); else B.idx.push(a, b, c, a, c, d);
  }
}

// a disc or a ring at height y
function disc(B, x, z, r0, r1, y, up, kind, sides = 24) {
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2, b = ((i + 1) / sides) * Math.PI * 2;
    const p = (r, t) => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
    const pts = r0 > 0 ? [p(r0, a), p(r1, a), p(r1, b), p(r0, b)] : [p(0, 0), p(r1, a), p(r1, b)];
    face(B, pts, [0, up, 0], pts.map((q) => [q[0], q[2]]), kind, ZERO);
  }
}

// ---------- what lies where, sorted once per world ----------
const indexes = new WeakMap();
const keyOf = (cx, cz) => (cx + 64) * 256 + cz + 64;

// the ceiling found above a lamp, or null
function ceilingOf(F, l) {
  const s = F.column(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y);
  return s ? s.hi : null;
}
const hasCeiling = (F, x, z, y) => F.column(x, z).some((s) => Math.abs(s.hi - y) < 0.02);

// tiles a disc of radius r at (x, z) touches
function discTiles(x, z, r) {
  const out = [];
  for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) {
    if (Math.hypot(Math.max(a - x, 0, x - a - 1), Math.max(c - z, 0, z - c - 1)) < r) out.push([a, c]);
  }
  return out;
}

export function indexOf(F) {
  let I = indexes.get(F);
  if (I) return I;
  I = { chunks: new Map(), flare: new Map(), skies: [] };
  const chunk = (x, z) => {
    const k = keyOf(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
    let c = I.chunks.get(k);
    if (!c) I.chunks.set(k, c = { columns: [], windows: [], lamps: [] });
    return c;
  };
  for (const c of F.columns) chunk(c.x, c.z).columns.push(c);
  for (const w of F.windows) chunk(w.x, w.z).windows.push(w);
  // skylights: cut only as wide as the ceiling is one plane
  for (const l of F.lamps) {
    if (l.kind !== 'sky') continue;
    const y = ceilingOf(F, l);
    if (y === null) continue;
    let r = l.r;
    while (r >= 0.6 && !discTiles(l.x, l.z, r + 0.02).every(([a, c]) => hasCeiling(F, a, c, y))) r -= 0.2;
    if (r >= 0.6) I.skies.push({ x: l.x, z: l.z, r: cm(r), y, power: l.power });
  }
  for (const s of I.skies) chunk(s.x, s.z).lamps.push({ sky: true, ...s });
  const panels = [];
  for (const l of F.lamps) {
    if (l.kind === 'sky') continue;
    if (l.kind === 'wall') { chunk(l.x, l.z).lamps.push(l); continue; }
    if (panels.some((p) => Math.abs(p.y - l.y) < 0.1 && Math.abs(p.x - l.x) < p.r + l.r && Math.abs(p.z - l.z) < p.r + l.r)) continue;
    if (I.skies.some((s) => Math.abs(s.y - l.y) < 0.1 && Math.hypot(s.x - l.x, s.z - l.z) < s.r + l.r * 1.5)) continue;
    panels.push(l);
    chunk(l.x, l.z).lamps.push({ sky: false, x: l.x, z: l.z, r: l.r, y: l.y });
  }
  indexes.set(F, I);
  return I;
}

// ---------- railings ----------
const CLIFF = 1.2;   // a drop from here on gets a railing
// bits of the sides of span s of column (x, z) that fall away and cannot be stepped over; a pool's edge counts by its water, not by its bed
function rails(F, x, z, s) {
  if (s.hi - s.lo < HEAD || s.k === 2) return 0;
  let bits = 0;
  for (let d = 0; d < 4; d++) {
    let step = false, fall = false;
    for (const t of F.column(x + SIDES[d][0], z + SIDES[d][1])) {
      if (t.lo - s.lo <= STEP_UP + 0.01 && s.lo - t.lo <= STEP_DOWN + 0.01 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) step = true;
      else if (t.lo < s.lo - STEP_DOWN - 0.01 && t.hi > s.lo + 0.25 && s.lo - (t.wl > t.lo ? t.wl : t.lo) > CLIFF - 0.01) fall = true;
    }
    if (fall && !step) bits |= 1 << d;
  }
  return bits;
}
const railsAt = (F, x, z, y) => {
  const s = F.column(x, z).find((q) => Math.abs(q.lo - y) < 0.05);
  return s ? rails(F, x, z, s) : 0;
};

// a round steel tube from p to q
function tube(B, p, q, r, sides = 8) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d) || 1, t = d.map((v) => v / l), level = Math.abs(t[1]) < 0.9;
  const u = level ? [-t[2], 0, t[0]] : [1, 0, 0], ul = Math.hypot(...u), a = u.map((v) => v / ul), b = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]];
  const ring = (at) => Array.from({ length: sides }, (_, k) => { const w = (k / sides) * Math.PI * 2, n = a.map((v, i) => v * Math.cos(w) + b[i] * Math.sin(w)); return vert(B, at.map((v, i) => v + n[i] * r), n, [k / sides, 0], KIND.trim, ZERO, ZERO); });
  const A = ring(p), Z = ring(q);
  for (let k = 0; k < sides; k++) { const m = (k + 1) % sides; B.idx.push(A[k], A[m], Z[m], A[k], Z[m], Z[k]); }
}
// a rail over one tile, from height y0 at a to y1 at a + 1, along the plane x = c (axis 0) or z = c (axis 1)
function handrail(B, axis, c, a, y0, y1, posts, wallSide = 0) {
  const p = (along, y, off = 0) => (axis === 0 ? [c + off, y, along] : [along, y, c + off]);
  tube(B, p(a, y0 + 0.95), p(a + 1, y1 + 0.95), 0.027);
  if (wallSide) { if (posts.length) { const y = (y0 + y1) / 2 + 0.95; tube(B, p(a + 0.5, y - 0.07), p(a + 0.5, y - 0.01), 0.012, 5); tube(B, p(a + 0.5, y - 0.07), p(a + 0.5, y - 0.07, wallSide * 0.1), 0.012, 5); } return; }
  tube(B, p(a, y0 + 0.5), p(a + 1, y1 + 0.5), 0.014, 6);
  for (const t of posts) { const y = y0 + (y1 - y0) * t, foot = t === 0.5 ? Math.min(y0, y1) + (y0 === y1 ? 0 : 0.13) : t < 0.5 ? y0 : y1; tube(B, p(a + t, Math.min(foot, y)), p(a + t, y + 0.95), 0.02, 6); }
}

// ---------- flights ----------
const spanNear = (F, x, z, y) => F.column(x, z).find((q) => Math.abs(q.lo - y) < 0.05);
// the sides on which a floor tile goes up by one step as part of a flight of two or more
function climbs(F, x, z, s) {
  const out = [];
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = SIDES[d];
    if (!spanNear(F, x + dx, z + dz, s.lo + 0.4)) continue;
    if (spanNear(F, x + 2 * dx, z + 2 * dz, s.lo + 0.8) || spanNear(F, x - dx, z - dz, s.lo - 0.4)) out.push(d);
  }
  return out;
}
const STEPS = 3;   // to the eye each step is three, a third of a metre deep: one tile
function fineSteps(F, B, x, z, s) {
  const dirs = climbs(F, x, z, s), lo = cm(s.lo), h = 0.4 / STEPS;
  for (const d of dirs) {
    const [dx, dz] = SIDES[d], ax = dx ? 0 : 1, sign = dx || dz;
    // does the same step run on beside it?
    const on = (k) => { const X = x + (dz ? k : 0), Z = z + (dx ? k : 0), t = spanNear(F, X, Z, s.lo); return Boolean(t && climbs(F, X, Z, t).includes(d)) || !airAt(F, X, Z, s.lo + 0.2); };
    const l = on(-1), r = on(1);
    for (let k = 1; k < STEPS; k++) {
      const a = k / STEPS, y0 = lo + h * (k - 1), y1 = lo + h * k, put = (t) => (sign > 0 ? t : 1 - t);
      const u0 = Math.min(put(a), put(1)), u1 = Math.max(put(a), put(1));
      const bx = ax === 0 ? [x + u0, z, x + u1, z + 1] : [x, z + u0, x + 1, z + u1], front = ax === 0 ? (sign > 0 ? 'x0' : 'x1') : (sign > 0 ? 'z0' : 'z1');
      const skip = ['y0', 'x0', 'x1', 'z0', 'z1'].filter((f) => f !== front && !(f === (ax === 0 ? 'z0' : 'x0') && !l) && !(f === (ax === 0 ? 'z1' : 'x1') && !r)).join();
      box(B, bx[0], y0, bx[1], bx[2], y1, bx[3], KIND.step, skip);
    }
  }
  return dirs;
}

// ---------- columns ----------// ---------- columns ----------
const flaring = new WeakMap();
// how wide a funnel may open under its ceiling: every tile it covers must have that very ceiling
function flareOf(F, c) {
  let v = flaring.get(c);
  if (v !== undefined) return v;
  v = c.r;
  for (let R = 2.2; R > c.r + 0.15; R -= 0.2) if (discTiles(c.x, c.z, R).every(([a, b]) => hasCeiling(F, a, b, cm(c.y1)) || hasCeiling(F, a, b, c.y1))) { v = cm(R); break; }
  flaring.set(c, v);
  return v;
}

const solidPost = (F, c, x, z) => F.by.get(F.at(x, z))?.some((o) => o !== c && o.hx === 0.5 && o.x === x + 0.5 && o.z === z + 0.5 && o.y0 <= c.y0 + 0.01 && o.y1 >= c.y1 - 0.01);

function column(F, B, c) {
  if (c.kind === 'core') return;   // drawn with the landmarks
  const y0 = cm(c.y0), y1 = cm(c.y1), x = Math.floor(c.x), z = Math.floor(c.z);
  // air goes on above its head: it needs a top
  const open = F.column(x, z).some((s) => s.lo < y1 - 0.05 && s.hi > y1 + 0.05);
  const ao = [y0, open ? -NONE : y1, NONE, NONE];
  if (c.r !== undefined) {
    if (c.kind === 'funnel') {
      const R = open ? c.r : flareOf(F, c), neck = y1 - (y1 - y0) * 0.3, profile = [[c.r, y0]];
      for (let k = 0; k <= 8; k++) profile.push([c.r + (R - c.r) * (k / 8) ** 2.4, neck + (y1 - neck) * Math.sin((k / 8) * Math.PI * 0.5)]);
      turned(B, c.x, c.z, profile, 1, KIND.round, ao);
    } else {
      // a low base and a collar under the ceiling give the shaft fine edges
      turned(B, c.x, c.z, [[c.r, y0 + 0.09], [c.r, open ? y1 : y1 - 0.09]], 1, KIND.round, ao);
      turned(B, c.x, c.z, [[c.r + 0.05, y0], [c.r + 0.05, y0 + 0.09]], 1, KIND.round, ao);
      disc(B, c.x, c.z, c.r, c.r + 0.05, y0 + 0.09, 1, KIND.round);
      if (!open) {
        turned(B, c.x, c.z, [[c.r + 0.05, y1 - 0.09], [c.r + 0.05, y1]], 1, KIND.round, ao);
        disc(B, c.x, c.z, c.r, c.r + 0.05, y1 - 0.09, -1, KIND.round);
      }
    }
    if (open) disc(B, c.x, c.z, 0, c.r, y1, 1, KIND.floor);
    return;
  }
  const h = c.hx, post = h === 0.5;
  for (let d = 0; d < 4; d++) {
    const [dx, dz] = SIDES[d];
    if (post && solidPost(F, c, x + dx, z + dz)) continue;
    const axis = dx ? 0 : 1, s = dx || dz, mid = axis === 0 ? c.z : c.x;
    wall(B, axis, (axis === 0 ? c.x : c.z) + s * h, mid - h, mid + h, y0, y1, s, KIND.wall, ao);
  }
  if (open) flat(B, c.x - h, c.z - h, c.x + h, c.z + h, y1, 1, KIND.floor);
  if (!post) {
    const e = h + 0.05;
    box(B, c.x - e, y0, c.z - e, c.x + e, y0 + 0.09, c.z + e, KIND.round, 'y0');
    if (!open) box(B, c.x - e, y1 - 0.09, c.z - e, c.x + e, y1, c.z + e, KIND.round, 'y1');
  }
}

// ---------- windows ----------
// A window is a bright hole in a thick wall. Its depth is worked out in the shader from the way one looks into it (ex: half
// width, half height, corner radius); G takes the glow on the wall round it
function window_(B, w, G) {
  const axis = w.dx ? 0 : 1, s = w.dx || w.dz, plane = (axis === 0 ? w.x : w.z) + (s > 0 ? 0 : 1), mid = (axis === 0 ? w.z : w.x) + 0.5, hx = w.wide / 2, hy = (w.y1 - w.y0) / 2, y = w.y0 + hy;
  const at = (u, v, d) => (axis === 0 ? [plane + s * d, y + v, mid + u] : [mid + u, y + v, plane + s * d]), n = axis === 0 ? [s, 0, 0] : [0, 0, s];
  const quad = (X, a, b, d, kind, ex) => face(X, [at(-a, -b, d), at(a, -b, d), at(a, b, d), at(-a, b, d)], n, [[-a, -b], [a, -b], [a, b], [-a, b]], kind, ZERO, ex);
  quad(B, hx, hy, 0.012, KIND.pane, [hx, hy, w.shape === 'capsule' ? hx : 0.02, w.shape === 'capsule' ? 0 : 1]);
  quad(G, hx + 1.1, hy + 1.1, 0.03, KIND.pane, [hx, hy, w.shape === 'capsule' ? hx : 0.02, 0]);
  if (w.shape !== 'sash') return;
  const put = (u0, u1, v0, v1, d) => { const p = at(u0, v0, 0), q = at(u1, v1, d); box(B, Math.min(p[0], q[0]), p[1], Math.min(p[2], q[2]), Math.max(p[0], q[0]), q[1], Math.max(p[2], q[2]), KIND.trim, axis === 0 ? (s > 0 ? 'x0' : 'x1') : s > 0 ? 'z0' : 'z1'); };
  put(-hx - 0.07, hx + 0.07, hy, hy + 0.07, 0.05); put(-hx - 0.09, hx + 0.09, -hy - 0.08, -hy, 0.1);
  put(-hx - 0.07, -hx, -hy, hy, 0.05); put(hx, hx + 0.07, -hy, hy, 0.05);
}

// ---------- lamps ----------
function lamp(F, B, l) {
  if (l.kind === 'wall') {
    // a round bulkhead lamp: a steel ring on the wall and a glass in it
    const { x, y, z, nx, nz } = l, N = 20, bx = x - nx * 0.08, bz = z - nz * 0.08, at = (r, k, d) => { const a = (k / N) * Math.PI * 2; return [bx + nz * r * Math.cos(a) + nx * d, y + r * Math.sin(a), bz - nx * r * Math.cos(a) + nz * d]; };
    for (let k = 0; k < N; k++) {
      const a = ((k + 0.5) / N) * Math.PI * 2, side = [nz * Math.cos(a), Math.sin(a), -nx * Math.cos(a)], uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
      face(B, [at(0.17, k, 0), at(0.17, k + 1, 0), at(0.17, k + 1, 0.07), at(0.17, k, 0.07)], side, uv, KIND.trim);
      face(B, [at(0.14, k, 0.07), at(0.17, k, 0.07), at(0.17, k + 1, 0.07), at(0.14, k + 1, 0.07)], [nx, 0, nz], uv, KIND.trim);
      face(B, [at(0, k, 0.09), at(0.14, k, 0.07), at(0.14, k + 1, 0.07)], [nx, 0, nz], uv.slice(0, 3), KIND.lamp);
    }
    return;
  }
  if (l.sky) {
    const h = Math.min(2.4, 0.6 + l.r * 0.35), y = l.y;
    // ao: the heights of the mouth and of the pane above it, for the daylight that grows towards the top
    turned(B, l.x, l.z, [[l.r, y], [l.r, y + h]], -1, KIND.tube, [y, y + h, NONE, NONE], 32);
    disc(B, l.x, l.z, 0, l.r, y + h, -1, KIND.lamp, 32);
    disc(B, l.x, l.z, l.r, l.r + 0.12, y - 0.04, -1, KIND.trim, 32);
    turned(B, l.x, l.z, [[l.r, y - 0.04], [l.r, y]], -1, KIND.trim, FREE, 32);
    turned(B, l.x, l.z, [[l.r + 0.12, y - 0.04], [l.r + 0.12, y]], 1, KIND.trim, FREE, 32);
    return;
  }
  for (let c = Math.floor(l.z - l.r); c < l.z + l.r; c++) for (let a = Math.floor(l.x - l.r); a < l.x + l.r; a++) {
    if (!hasCeiling(F, a, c, l.y)) continue;
    const x0 = Math.max(a, l.x - l.r), x1 = Math.min(a + 1, l.x + l.r), z0 = Math.max(c, l.z - l.r), z1 = Math.min(c + 1, l.z + l.r);
    if (x1 - x0 > 0.01 && z1 - z0 > 0.01) flat(B, x0, z0, x1, z1, l.y - 0.015, -1, KIND.lamp);
  }
}

// ---------- the underside of flights ----------
// a ceiling that comes down by one step to each next tile is one smooth slope: the side it falls to, or -1
const ceilingAt = (F, x, z, y) => F.column(x, z).some((q) => Math.abs(q.hi - y) < 0.05);
function soffit(F, x, z, s) {
  if (s.hi - s.lo < 2.2) return -1;
  for (let d = 0; d < 4; d++) { const [dx, dz] = SIDES[d]; if (ceilingAt(F, x + dx, z + dz, s.hi - 0.4) && ceilingAt(F, x - dx, z - dz, s.hi + 0.4)) return d; }
  return -1;
}
function slope(F, B, x, z, hi, d) {
  const [dx, dz] = SIDES[d], y = (px, pz) => hi - 0.4 * (dx ? (dx > 0 ? px : 1 - px) : dz > 0 ? pz : 1 - pz), l = Math.hypot(1, 0.4), n = [-dx * 0.4 / l, -1 / l, -dz * 0.4 / l];
  const q = [[0, 0], [1, 0], [1, 1], [0, 1]];
  face(B, q.map(([a, b]) => [x + a, y(a, b), z + b]), n, q.map(([a, b]) => [x + a, z + b]), KIND.ceiling, ZERO);
  // its cheeks, where the air beside it goes higher
  for (const k of [(d + 1) % 4, (d + 3) % 4]) {
    const [sx, sz] = SIDES[k];
    if (!airAt(F, x + sx, z + sz, hi - 0.05)) continue;
    const c = sx ? x + (sx > 0 ? 1 : 0) : z + (sz > 0 ? 1 : 0), p = (t, h) => (sx ? [c, h, z + t] : [x + t, h, c]), low = (dx || dz) > 0 ? 1 : 0;
    face(B, [p(0, hi), p(1, hi), p(low, hi - 0.4)], [sx, 0, sz], [[0, hi], [1, hi], [low, hi - 0.4]], KIND.wall);
  }
}

// ---------- the signs ----------
// -> their casings, posts and rods as one mesh, and their faces: { pos, uv, idx }; rectOf: the picture of a sign, [u0, v0, u1, v1]
export function meshSigns(signs, rectOf, exit) {
  const A = buffer(), faces = { pos: [], uv: [], idx: [] }, h = SIGN_H / 2;
  for (const s of signs) {
    const w = (s.goal === exit ? EXIT_W : SIGN_W) / 2, { x, y, z, nx, nz } = s, thick = 0.09, back = s.how === 'wall' ? 0 : thick;
    const at = (u, v, d) => [x + nz * u + nx * d, y + v, z - nx * u + nz * d];   // u: to the reader's right
    const block = (u0, u1, v0, v1, d0, d1) => { const p = at(u0, v0, d0), q = at(u1, v1, d1); box(A, Math.min(p[0], q[0]), p[1], Math.min(p[2], q[2]), Math.max(p[0], q[0]), q[1], Math.max(p[2], q[2]), KIND.trim); };
    block(-w - 0.03, w + 0.03, -h - 0.03, h + 0.03, -back, thick);
    if (s.how === 'hung') for (const u of [-w * 0.7, w * 0.7]) { const p = at(u, h, 0); tube(A, p, [p[0], s.roof, p[2]], 0.012, 5); }
    if (s.how === 'post') { const p = at(0, -h, -0.02); tube(A, [p[0], s.foot, p[2]], p, 0.035, 10); disc(A, p[0], p[2], 0, 0.17, s.foot + 0.02, 1, KIND.trim, 20); }
    const n = faces.pos.length / 3, d = thick + 0.004, [ua, v0, ub, v1] = rectOf(s), crop = (ub - ua) * (0.5 - w / EXIT_W), u0 = ua + crop, u1 = ub - crop;
    faces.pos.push(...at(-w, -h, d), ...at(w, -h, d), ...at(w, h, d), ...at(-w, h, d));
    faces.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    faces.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return [pack(A), faces];
}

// ---------- one chunk ----------
export function meshChunk(F, cx, cz) {
  const I = indexOf(F), B = buffer(), G = buffer(), W = { pos: [], depth: [], idx: [] };
  const x0 = cx * CHUNK, z0 = cz * CHUNK, mine = I.chunks.get(keyOf(cx, cz));

  // shadows of column feet and heads, and skylight holes, by tile
  const under = new Map(), over = new Map();
  const mark = (map, x, z, y, ex) => map.set(`${x},${z},${cm(y)}`, ex);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const near = I.chunks.get(keyOf(cx + dx, cz + dz));
    if (!near) continue;
    for (const c of near.columns) {
      const round = c.r !== undefined, r = round ? c.r : c.hx, shape = round ? 1 : 2;
      const top = c.kind === 'funnel' ? flareOf(F, c) : r;
      for (const [rr, map, y] of [[r, under, c.y0], [top, over, c.y1]]) {
        const e = rr + 0.6;
        for (let z = Math.floor(c.z - e); z <= c.z + e; z++) for (let x = Math.floor(c.x - e); x <= c.x + e; x++) mark(map, x, z, y, [c.x, c.z, rr, shape]);
      }
    }
    for (const l of near.lamps) if (l.sky) for (const [a, c] of discTiles(l.x, l.z, l.r + 0.02)) mark(over, a, c, l.y, [l.x, l.z, l.r, 3]);
  }

  const flats = new Map(), walls = new Map(), rail = new Map(), wet = new Map(), posts = [];
  const cellsOf = (map, key, data) => {
    let g = map.get(key);
    if (!g) map.set(key, g = { ...data, cells: new Map() });
    return g.cells;
  };
  const addFlat = (x, z, y, up, kind, ao, ex) => {
    cellsOf(flats, `${up}|${y}|${ao.join()}|${ex.join()}`, { y, up, kind, ao: [...ao], ex }).set((z - z0) * CHUNK + x - x0, true);
  };

  for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
    for (const s of F.column(x, z)) {
      const lo = cm(s.lo), hi = cm(s.hi), wl = s.wl > s.lo + 0.02 ? cm(s.wl) : null;
      const rb = rails(F, x, z, s), up = s.k === 2 ? [] : fineSteps(F, B, x, z, s);
      // wherever water touches a wall there is a band of mosaic: from one course under the pool's rim to one above it
      const rim = wl === null ? null : cm(Math.ceil((wl - 0.01) / 0.4) * 0.4);
      let low = 0, high = 0, nose = 0;
      for (let d = 0; d < 8; d++) {
        const X = x + AROUND[d][0], Z = z + AROUND[d][1], col = F.column(X, Z);
        if (!col.some((t) => t.lo <= s.lo + 0.2 && t.hi >= s.lo + 0.2)) low |= 1 << d;
        if (!col.some((t) => t.lo <= s.hi - 0.2 && t.hi >= s.hi - 0.2)) high |= 1 << d;
        if (d < 4 && col.some((t) => s.lo - t.lo > 0.15 && s.lo - t.lo < STEP_DOWN + 0.01)) nose |= 1 << d;
      }
      const foot = `${x},${z},${lo}`, head = `${x},${z},${hi}`;
      addFlat(x, z, lo, 1, KIND.floor, [low, 0, nose, 0], under.get(foot) ?? ZERO);
      const falls = over.has(head) ? -1 : soffit(F, x, z, s);
      if (falls < 0) addFlat(x, z, hi, -1, KIND.ceiling, [high, 0, 0, 0], over.get(head) ?? ZERO); else slope(F, B, x, z, hi, falls);

      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDES[d], open = F.column(x + dx, z + dz);
        const axis = dx ? 0 : 1, c = dx ? x + (dx > 0 ? 1 : 0) : z + (dz > 0 ? 1 : 0), a = dx ? z : x, look = -(dx || dz);
        // the parts of this span the neighbour has no air beside
        let y = lo;
        const put = (ya, yb) => {
          if (yb - ya < 0.015) return;
          const mid = (ya + yb) / 2, riser = yb - ya <= 0.45 && yb < hi - 0.05;
          // a short riser is dark under the lip of the step above
          const bot = Math.abs(ya - lo) < 0.02 ? lo : NONE, top = Math.abs(yb - hi) < 0.02 ? hi : riser ? yb + 0.22 : -NONE;
          const ca = !airAt(F, x - (dz ? 1 : 0), z - (dx ? 1 : 0), mid), cb = !airAt(F, x + (dz ? 1 : 0), z + (dx ? 1 : 0), mid);
          cellsOf(walls, `${d}|${c}|${ya}|${yb}|${bot}|${top}|${rim}`, { axis, c, y0: ya, y1: yb, look, bot, top, rim }).set(a, [ca, cb]);
        };
        for (const t of open) {
          const ta = cm(t.lo), tb = cm(t.hi);
          if (tb <= y || ta >= hi) continue;
          if (ta > y) put(y, ta);
          y = Math.max(y, tb);
        }
        if (hi > y) put(y, hi);

        if (rb >> d & 1) {
          // a steel railing: sloping beside steps, level along a cliff
          const on = (k) => [lo + 0.4, lo, lo - 0.4].find((q) => railsAt(F, x + (dz ? k : 0), z + (dx ? k : 0), q) >> d & 1), before = on(-1), after = on(1);
          const y0 = Math.max(lo, before ?? lo), y1 = Math.max(lo, after ?? lo);
          handrail(B, axis, c + look * 0.08, a, y0, y1, [...(before === undefined ? [0.03] : []), ...(mod(a, 2) === 0 && before !== undefined && after !== undefined ? [0.5] : []), ...(after === undefined ? [0.97] : [])]);
        } else {
          // where a flight runs along a wall: a dark band that climbs with it, and a rail on brackets
          const e = up.find((q) => (q & 1) !== (d & 1));
          if (e !== undefined && [0.2, 1, 1.7].every((q) => !airAt(F, x + dx, z + dz, lo + q))) {
            const rise = SIDES[e][0] + SIDES[e][1] > 0, y0 = lo + (rise ? 0 : 0.4), y1 = lo + (rise ? 0.4 : 0), at = c + look * 0.006, p = (q, h) => (axis === 0 ? [at, h, q] : [q, h, at]);
            face(B, [p(a, y0 - 0.1), p(a + 1, y1 - 0.1), p(a + 1, y1 + 0.75), p(a, y0 + 0.75)], axis === 0 ? [look, 0, 0] : [0, 0, look], [[a, y0 - 0.1], [a + 1, y1 - 0.1], [a + 1, y1 + 0.75], [a, y0 + 0.75]], KIND.wall, FREE, [0, 2, 0, 0]);
            handrail(B, axis, c + look * 0.1, a, y0, y1, mod(a, 2) === 0 ? [0.5] : [], -look);
          }
        }

      }

      if (wl !== null) {
        const depth = cm(wl - lo);
        cellsOf(wet, `${wl}|${depth}`, { y: wl, depth }).set((z - z0) * CHUNK + x - x0, true);
      }
    }
  }

  // runs of neighbouring tiles along an edge
  const runs = (cells, fn) => {
    const at = [...cells.keys()].sort((p, q) => p - q);
    for (let i = 0, j = 1; i < at.length; j++) if (j >= at.length || at[j] !== at[j - 1] + 1) { fn(at[i], at[j - 1] + 1, cells.get(at[i]), cells.get(at[j - 1])); i = j; }
  };
  for (const g of walls.values()) runs(g.cells, (a0, a1, first, lastBits) => {
    wall(B, g.axis, g.c, a0 - LAP, a1 + LAP, g.y0 - LAP, g.y1 + LAP, g.look, KIND.wall, [g.bot, g.top, first[0] ? a0 : NONE, lastBits[1] ? a1 : NONE], g.rim === null ? ZERO : [g.rim, 1, 0, 0]);
  });
  // greedy rectangles of equal tiles
  const rects = (cells, fn) => {
    const order = [...cells.keys()].sort((p, q) => p - q);
    for (const cell of order) {
      if (!cells.has(cell)) continue;
      const i = cell % CHUNK, j = Math.floor(cell / CHUNK);
      let w = 1, h = 1;
      while (i + w < CHUNK && cells.has(cell + w)) w++;
      for (; j + h < CHUNK; h++) {
        let all = true;
        for (let k = 0; k < w && all; k++) all = cells.has(cell + k + h * CHUNK);
        if (!all) break;
      }
      for (let b = 0; b < h; b++) for (let a = 0; a < w; a++) cells.delete(cell + a + b * CHUNK);
      fn(x0 + i, z0 + j, x0 + i + w, z0 + j + h);
    }
  };
  for (const g of flats.values()) rects(g.cells, (a, b, c, d) => {
    // the uv stays just inside the tiles: the contact shadow is read from it and must not take a neighbour's side
    const e = 0.001, x0 = a - LAP, z0 = b - LAP, x1 = c + LAP, z1 = d + LAP;
    face(B, [[x0, g.y, z0], [x1, g.y, z0], [x1, g.y, z1], [x0, g.y, z1]], [0, g.up, 0], [[a + e, b + e], [c - e, b + e], [c - e, d - e], [a + e, d - e]], g.kind, g.ao, g.ex);
  });
  for (const g of wet.values()) rects(g.cells, (a, b, c, d) => waterQuad(W, a, b, c, d, g.y, g.depth));

  if (mine) {
    for (const c of mine.columns) column(F, B, c);
    for (const w of mine.windows) window_(B, w, G);
    for (const l of mine.lamps) lamp(F, B, l);
  }
  return { solid: pack(B), glow: pack(G), water: { pos: new Float32Array(W.pos), depth: new Float32Array(W.depth), idx: new Uint32Array(W.idx) } };
}

// the water's surface, seen from above and from below (its material draws both sides)
function waterQuad(W, x0, z0, x1, z1, y, depth) {
  const base = W.pos.length / 3;
  for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { W.pos.push(x, y, z); W.depth.push(depth); }
  W.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

function pack(B) {
  return { pos: new Float32Array(B.pos), nor: new Float32Array(B.nor), uv: new Float32Array(B.uv), kind: new Float32Array(B.kind), ao: new Float32Array(B.ao), ex: new Float32Array(B.ex), idx: new Uint32Array(B.idx) };
}

// ---------- the four landmarks ----------
export const forgetIndex = (F) => indexes.delete(F);
export function meshMarks(F, marks = F.marks) {
  return marks.map((m) => {
    const n = m.n;
    const B = buffer(), x = m.x, z = m.z, col = F.column(x, z);
    const s = col[0] ?? { lo: m.y, hi: m.y + 19 }, y = cm(s.lo), top = cm(s.hi);
    if (n === 0) {
      // a thick round core, banded every few metres
      const ao = [y, top, NONE, NONE];
      turned(B, x, z, [[2.6, y], [2.6, top]], 1, KIND.round, ao, 40);
      turned(B, x, z, [[3.1, y], [3.1, y + 0.5]], 1, KIND.round, ao, 40);
      disc(B, x, z, 2.6, 3.1, y + 0.5, 1, KIND.round, 40);
      for (let h = y + 4.8; h < top - 1; h += 4.8) {
        turned(B, x, z, [[2.85, h], [2.85, h + 0.35]], 1, KIND.round, FREE, 40);
        disc(B, x, z, 2.6, 2.85, h + 0.35, 1, KIND.round, 40);
        disc(B, x, z, 2.6, 2.85, h, -1, KIND.round, 40);
      }
    } else if (n === 1) {
      // nothing: an empty shaft with daylight falling down it
    } else if (n === 2) {
      // a ring of slim columns under a ring beam
      const h = Math.min(top, y + 17);
      for (let k = 0; k < 10; k++) {
        const a = (k / 10) * Math.PI * 2;
        turned(B, x + Math.cos(a) * 3.4, z + Math.sin(a) * 3.4, [[0.2, y], [0.2, h - 0.5]], 1, KIND.round, [y, h - 0.5, NONE, NONE], 16);
      }
      turned(B, x, z, [[3.75, h - 0.5], [3.75, h]], 1, KIND.round, FREE, 40);
      turned(B, x, z, [[3.05, h - 0.5], [3.05, h]], -1, KIND.round, FREE, 40);
      disc(B, x, z, 3.05, 3.75, h - 0.5, -1, KIND.round, 40);
      disc(B, x, z, 3.05, 3.75, h, 1, KIND.round, 40);
    } else {
      // the way out: a glowing doorway, facing where the line comes from
      const before = F.line[Math.max(0, F.line.length - 5)];
      const alongX = Math.abs(before.x - x) >= Math.abs(before.z - z);   // the door is crossed along x
      const put = (a0, a1, ya, yb, d, kind) => (alongX ? box(B, x + 0.5 - d, ya, z + 0.5 + a0, x + 0.5 + d, yb, z + 0.5 + a1, kind) : box(B, x + 0.5 + a0, ya, z + 0.5 - d, x + 0.5 + a1, yb, z + 0.5 + d, kind));
      put(-1.9, -1.3, y, y + 4.2, 0.3, KIND.trim);
      put(1.3, 1.9, y, y + 4.2, 0.3, KIND.trim);
      put(-1.9, 1.9, y + 4.2, y + 4.9, 0.3, KIND.trim);
      for (const side of [1, -1]) {
        const axis = alongX ? 0 : 1, c = (alongX ? x : z) + 0.5 + side * 0.02, mid = (alongX ? z : x) + 0.5;
        wall(B, axis, c, mid - 1.3, mid + 1.3, y + 0.02, y + 4.2, side, KIND.door);
      }
    }
    return pack(B);
  });
}
