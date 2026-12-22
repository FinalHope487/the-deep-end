// js/field.js world -> geometry, one 16 x 16 m chunk of columns (whole height) at a time. Pure: no THREE, no DOM.
// A face is drawn exactly where air meets solid, so what is seen and what stops a body cannot disagree. Dressing (columns,
// parapets, windows, lamps, the way) is added on top and never lies in the same plane as another face looking the same way.
//
// Every vertex carries: pos, nor, uv (metres), kind, ao (vec4) and ex (vec4).
//   flat faces (floor, ceiling): ao = [wall bits (8), parapet bits (4), stair nose bits (4), 0]; ex = [cx, cz, r, shape]
//     shape 1 soft shadow of a round column, 2 of a square one, 3 a round hole (skylight)
//   upright faces: ao = [floor y the face stands on, ceiling y it runs into, corner a, corner b] (NONE where there is none)

export const CHUNK = 16;
export const KIND = { floor: 0, ceiling: 1, wall: 2, round: 3, paint: 4, pane: 5, lamp: 6, trim: 7, door: 8, sphere: 9, tube: 10 };
export const NONE = -10000;
const HEAD = 1.9, STEP_UP = 0.45, STEP_DOWN = 0.7, HALF = 192;
const RAIL_H = 1.0, RAIL_T = 0.15, STRIPE = 0.35, LIFT = 0.012, LAP = 0.004;   // LAP: faces reach a little past their edge, or light shows through the seams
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
    if (!c) I.chunks.set(k, c = { columns: [], windows: [], lamps: [], way: new Map() });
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
    if (panels.some((p) => Math.abs(p.y - l.y) < 0.1 && Math.abs(p.x - l.x) < p.r + l.r && Math.abs(p.z - l.z) < p.r + l.r)) continue;
    if (I.skies.some((s) => Math.abs(s.y - l.y) < 0.1 && Math.hypot(s.x - l.x, s.z - l.z) < s.r + l.r * 1.5)) continue;
    panels.push(l);
    chunk(l.x, l.z).lamps.push({ sky: false, x: l.x, z: l.z, r: l.r, y: l.y });
  }
  // the way: for each floor tile on the line, the sides the line leaves it by
  const line = F.line;
  for (let k = 0; k < line.length; k++) {
    const p = line[k], m = chunk(p.x, p.z).way, key = `${p.x},${p.z},${cm(p.y)}`;
    let t = m.get(key);
    if (!t) m.set(key, t = { x: p.x, z: p.z, y: cm(p.y), out: new Set(), drop: new Map() });
    for (const q of [line[k - 1], line[k + 1]]) {
      if (!q) continue;
      const d = SIDES.findIndex(([dx, dz]) => q.x - p.x === dx && q.z - p.z === dz);
      if (d < 0) continue;
      t.out.add(d);
      if (cm(q.y) < t.y - 0.02) t.drop.set(d, cm(q.y));   // the higher tile dresses the riser between them
    }
  }
  indexes.set(F, I);
  return I;
}

// ---------- parapets ----------
// bits of the sides of span s of column (x, z) that fall away to lower air and cannot be stepped over
function rails(F, x, z, s) {
  if (s.hi - s.lo < HEAD || s.k === 2) return 0;
  let bits = 0;
  for (let d = 0; d < 4; d++) {
    let step = false, fall = false;
    for (const t of F.column(x + SIDES[d][0], z + SIDES[d][1])) {
      if (t.lo - s.lo <= STEP_UP + 0.01 && s.lo - t.lo <= STEP_DOWN + 0.01 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) step = true;
      // a shelf under water is a pool's edge, not a balcony
      else if (t.lo < s.lo - STEP_DOWN - 0.01 && t.hi > s.lo + 0.25 && !(s.wl > s.lo + 0.05 && t.wl > s.lo)) fall = true;
    }
    if (fall && !step) bits |= 1 << d;
  }
  return bits;
}
const railsAt = (F, x, z, y) => {
  const s = F.column(x, z).find((q) => Math.abs(q.lo - y) < 0.05);
  return s ? rails(F, x, z, s) : 0;
};

// two bars over one tile, from height y0 at a to y1 at a + 1, along the plane x = c (axis 0) or z = c (axis 1)
function handrail(B, axis, c, a, y0, y1, foot, post) {
  const T = 0.022, p = (s, along, y) => (axis === 0 ? [c + s, y, along] : [along, y, c + s]), slope = y1 - y0, long = Math.hypot(1, slope);
  const up = axis === 0 ? [0, 1 / long, -slope / long] : [-slope / long, 1 / long, 0];
  for (const h of [0.5, 0.95]) {
    const A = y0 + h, Z = y1 + h, uv = [[0, 0], [1, 0], [1, 0.04], [0, 0.04]];
    face(B, [p(-T, a, A + T), p(T, a, A + T), p(T, a + 1, Z + T), p(-T, a + 1, Z + T)], up, uv, KIND.trim, ZERO);
    face(B, [p(-T, a, A - T), p(T, a, A - T), p(T, a + 1, Z - T), p(-T, a + 1, Z - T)], up.map((v) => -v), uv, KIND.trim, ZERO);
    for (const s of [-T, T]) face(B, [p(s, a, A - T), p(s, a + 1, Z - T), p(s, a + 1, Z + T), p(s, a, A + T)], axis === 0 ? [Math.sign(s), 0, 0] : [0, 0, Math.sign(s)], uv, KIND.trim, ZERO);
  }
  if (post) { const [x, , z] = p(0, a + 0.5, 0); box(B, x - T, foot, z - T, x + T, (y0 + y1) / 2 + 0.95, z + T, KIND.trim, 'y0'); }
}

// ---------- columns ----------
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
function window_(B, w) {
  const y0 = cm(w.y0), y1 = cm(w.y1);
  const axis = w.dx ? 0 : 1, s = w.dx || w.dz, plane = (axis === 0 ? w.x : w.z) + (s > 0 ? 0 : 1), a = axis === 0 ? w.z : w.x;
  const put = (b0, b1, ya, yb, d0, d1) => {
    const n0 = plane + s * d0, n1 = plane + s * d1, lo = Math.min(n0, n1), hi = Math.max(n0, n1), back = s > 0 ? '0' : '1';
    if (axis === 0) box(B, lo, ya, b0, hi, yb, b1, KIND.trim, `x${back}`); else box(B, b0, ya, lo, b1, yb, hi, KIND.trim, `z${back}`);
  };
  const b0 = a + 0.04, b1 = a + w.w - 0.04;
  wall(B, axis, plane + s * 0.015, b0, b1, y0, y1, s, KIND.pane);
  // frame, a sill and a bar every metre
  put(b0 - 0.08, b1 + 0.08, y0 - 0.1, y0, 0, 0.14);
  put(b0 - 0.08, b1 + 0.08, y1, y1 + 0.08, 0, 0.08);
  put(b0 - 0.08, b0, y0, y1, 0, 0.08);
  put(b1, b1 + 0.08, y0, y1, 0, 0.08);
  for (let m = a + 1; m < a + w.w; m++) put(m - 0.025, m + 0.025, y0, y1, 0.015, 0.06);
  for (let y = y0 + 1.6; y < y1 - 0.5; y += 1.6) put(b0, b1, y - 0.025, y + 0.025, 0.015, 0.05);
}

// ---------- lamps ----------
function lamp(F, B, l) {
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

// ---------- the way ----------
function way(B, t) {
  const h = STRIPE / 2, cx = t.x + 0.5, cz = t.z + 0.5, y = t.y + LIFT;
  const rect = (x0, z0, x1, z1) => flat(B, x0, z0, x1, z1, y, 1, KIND.paint);
  rect(cx - h, cz - h, cx + h, cz + h);
  for (const d of t.out) {
    if (d === 0) rect(cx + h, cz - h, t.x + 1, cz + h);
    else if (d === 1) rect(cx - h, cz + h, cx + h, t.z + 1);
    else if (d === 2) rect(t.x, cz - h, cx - h, cz + h);
    else rect(cx - h, t.z, cx + h, cz - h);
  }
  for (const [d, low] of t.drop) {
    const [dx, dz] = SIDES[d], axis = dx ? 0 : 1, s = dx || dz, edge = axis === 0 ? t.x + (dx > 0 ? 1 : 0) : t.z + (dz > 0 ? 1 : 0), mid = axis === 0 ? cz : cx;
    wall(B, axis, edge + s * LIFT, mid - h, mid + h, low, y, s, KIND.paint);
  }
}

// an arrow set in the floor, pointing to side d
function arrow(B, x, z, y, d) {
  const [dx, dz] = SIDES[d], at = (f, s) => [x + 0.5 + dx * f - dz * s, y + LIFT, z + 0.5 + dz * f + dx * s];
  const put = (p) => face(B, p, [0, 1, 0], p.map((q) => [q[0], q[2]]), KIND.paint, ZERO);
  put([at(-0.34, -0.08), at(0.04, -0.08), at(0.04, 0.08), at(-0.34, 0.08)]);
  put([at(0.04, -0.26), at(0.36, 0), at(0.04, 0.26)]);
}

// ---------- one chunk ----------
export function meshChunk(F, cx, cz) {
  const I = indexOf(F), B = buffer(), W = { pos: [], depth: [], idx: [] };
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
      const rb = rails(F, x, z, s);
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
      addFlat(x, z, lo, 1, KIND.floor, [low, rb, nose, 0], under.get(foot) ?? ZERO);
      addFlat(x, z, hi, -1, KIND.ceiling, [high, 0, 0, 0], over.get(head) ?? ZERO);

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
          // beside steps a sloping steel handrail; elsewhere a tiled parapet
          const on = (k) => [lo - 0.4, lo, lo + 0.4].find((q) => railsAt(F, x + (dz ? k : 0), z + (dx ? k : 0), q) >> d & 1), before = on(-1), after = on(1);
          if ([before, after].some((q) => q !== undefined && Math.abs(q - lo) > 0.2)) {
            handrail(B, axis, c + look * 0.08, a, lo + ((before ?? lo) - lo) / 2, lo + ((after ?? lo) - lo) / 2, lo, mod(a, 3) === 0);
            continue;
          }
        }
        if (rb >> d & 1) cellsOf(rail, `${d}|${c}|${lo}`, { d, axis, c, y: lo, h: Math.min(RAIL_H, hi - lo), look }).set(a, [x, z]);

      }

      // the inner corner where two parapets of the neighbours meet in a point
      if (s.hi - s.lo >= HEAD) for (const [sx, sz, dX, dZ] of [[1, 1, 0, 1], [-1, 1, 2, 1], [-1, -1, 2, 3], [1, -1, 0, 3]]) {
        if ((rb >> dX | rb >> dZ) & 1) continue;
        if ((railsAt(F, x, z + sz, lo) >> dX & 1) && (railsAt(F, x + sx, z, lo) >> dZ & 1)) posts.push([x + (sx > 0 ? 1 - RAIL_T : 0), lo, z + (sz > 0 ? 1 - RAIL_T : 0)]);
      }

      if (wl !== null) {
        const depth = cm(wl - lo);
        cellsOf(wet, `${wl}|${depth}`, { y: wl, depth }).set((z - z0) * CHUNK + x - x0, true);
      }
      if (!s.line && s.home >= 0 && s.far > 8 && mod(x, 10) === 5 && mod(z, 10) === 5) arrow(B, x, z, lo, s.home);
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
  for (const g of rail.values()) runs(g.cells, (a0, a1, first, lastTile) => {
    // the runs along x give way to those along z at a corner, so that their tops never lie on one another
    let b0 = a0, b1 = a1;
    if (g.axis === 1) {
      if (railsAt(F, first[0], first[1], g.y) >> 2 & 1) b0 += RAIL_T;
      if (railsAt(F, lastTile[0], lastTile[1], g.y) & 1) b1 -= RAIL_T;
    }
    const t0 = g.look < 0 ? g.c - RAIL_T : g.c, t1 = t0 + RAIL_T;
    if (g.axis === 0) box(B, t0, g.y, b0, t1, g.y + g.h, b1, KIND.wall, 'y0'); else box(B, b0, g.y, t0, b1, g.y + g.h, t1, KIND.wall, 'y0');
  });
  for (const [x, y, z] of posts) box(B, x, y, z, x + RAIL_T, y + RAIL_H, z + RAIL_T, KIND.wall, 'y0');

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
    for (const w of mine.windows) window_(B, w);
    for (const l of mine.lamps) lamp(F, B, l);
    for (const t of mine.way.values()) way(B, t);
  }
  return { solid: pack(B), water: { pos: new Float32Array(W.pos), depth: new Float32Array(W.depth), idx: new Uint32Array(W.idx) } };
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
export function meshMarks(F) {
  return F.marks.map((m, n) => {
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
      // a great white sphere that floats
      const R = 3.6, c = y + 8, profile = [];
      for (let k = 0; k <= 20; k++) { const a = -Math.PI / 2 + (Math.PI * k) / 20; profile.push([Math.max(0.001, Math.cos(a) * R), c + Math.sin(a) * R]); }
      turned(B, x, z, profile, 1, KIND.sphere, FREE, 40);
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
