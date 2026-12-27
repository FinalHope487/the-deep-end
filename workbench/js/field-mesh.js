// js/field.js world -> geometry, one 16 x 16 m chunk of columns (whole height) at a time. Pure: no THREE, no DOM.
// A face is drawn exactly where air meets solid, so what is seen and what stops a body cannot disagree. Dressing (columns,
// railings, windows, lamps) is added on top and never lies in the same plane as another face looking the same way.
//
// Every vertex carries: pos, nor, uv (metres), kind, ao (vec4) and ex (vec4).
//   flat faces (floor, ceiling): ao = [wall bits (8), then a second line (4) and its offset (5), line (4), the ends of the second (10) and how much is rounded off between the two (6), stair nose bits (4), ends (10) and rounded corners (4, see `arcsOf`), offset] (see `beside`); ex = [cx, cz, r, shape]
//     shape 1 soft shadow of a round column, 2 of a square one, 3 a round hole (skylight), 4 the piece outside the arc of a slant: as dark as
//     the tiles beside it are where they touch the wall
//   upright faces: ao = [floor y the face stands on, ceiling y it runs into, corner a, corner b] (NONE where there is none)

import { COLOURS } from '/v1js/field-slides.js';
import { funnelOf } from '/v1js/field-size.js';
import { SIGN_W, EXIT_W, SIGN_H } from '/v1js/field-signs.js';
import { SPACES } from '/v1js/spaces/index.js';
import { STYLES } from '/v1js/styles/index.js';
import { turner } from '/v1js/field-patch.js';
export const CHUNK = 16;
export const KIND = { floor: 0, ceiling: 1, wall: 2, round: 3, paint: 4, pane: 5, lamp: 6, trim: 7, door: 8, sphere: 9, tube: 10, step: 11, slide: 12 };
export const NONE = -10000;
const HEAD = 1.9, STEP_UP = 0.45, STEP_DOWN = 0.7, HALF = 192;
const LIP = 20000;   // added to the height of a wall's top where that is the lip of a step: dark under it, but without the cove of a ceiling
const LAP = 0.004;   // LAP: faces reach a little past their edge, or light shows through the seams
// 0:+x 1:+z 2:-x 3:-z, then the diagonals
const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const AROUND = [...SIDES, [1, 1], [-1, 1], [-1, -1], [1, -1]];

const cm = (v) => Math.round(v * 100) / 100;
const mod = (a, b) => ((a % b) + b) % b;
const airAt = (F, x, z, y) => F.look(x, z).some((s) => s.lo <= y && s.hi >= y);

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
function box(B, x0, y0, z0, x1, y1, z1, kind, skip = '', ex = ZERO) {
  const ao = [y0, -NONE, NONE, NONE];
  if (!skip.includes('y1')) flat(B, x0, z0, x1, z1, y1, 1, kind, ZERO, ex);
  if (!skip.includes('y0')) flat(B, x0, z0, x1, z1, y0, -1, kind, ZERO, ex);
  if (!skip.includes('x0')) wall(B, 0, x0, z0, z1, y0, y1, -1, kind, ao, ex);
  if (!skip.includes('x1')) wall(B, 0, x1, z0, z1, y0, y1, 1, kind, ao, ex);
  if (!skip.includes('z0')) wall(B, 1, z0, x0, x1, y0, y1, -1, kind, ao, ex);
  if (!skip.includes('z1')) wall(B, 1, z1, x0, x1, y0, y1, 1, kind, ao, ex);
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
const keyOf = (cx, cz) => (cx + 65536) * 131072 + cz + 65536;

// the ceiling found above a lamp, or null
function ceilingOf(F, l) {
  const s = F.look(Math.floor(l.x), Math.floor(l.z)).find((q) => q.hi >= l.y - 0.5 && q.lo < l.y);
  return s ? s.hi : null;
}
const hasCeiling = (F, x, z, y) => F.look(x, z).some((s) => Math.abs(s.hi - y) < 0.02);

// tiles a disc of radius r at (x, z) touches
function discTiles(x, z, r) {
  const out = [];
  for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) {
    if (Math.hypot(Math.max(a - x, 0, x - a - 1), Math.max(c - z, 0, z - c - 1)) < r) out.push([a, c]);
  }
  return out;
}

const chunkIn = (I, x, z) => {
  const k = keyOf(Math.floor(x / CHUNK), Math.floor(z / CHUNK));
  let c = I.chunks.get(k);
  if (!c) I.chunks.set(k, c = { columns: [], windows: [], lamps: [] });
  return c;
};

// a skylight is cut only as wide as the ceiling is one plane; null where there is none
function skyOf(F, l) {
  const y = ceilingOf(F, l);
  if (y === null) return null;
  let r = l.r;
  while (r >= 0.6 && !discTiles(l.x, l.z, r + 0.02).every(([a, c]) => hasCeiling(F, a, c, y))) r -= 0.2;
  return r >= 0.6 ? { x: l.x, z: l.z, r: cm(r), y, power: l.power } : null;
}

// discs by squares of 4 m, to ask only the near ones
function near() {
  const cells = new Map();
  let most = 0;
  return {
    put(o) { const k = keyOf(Math.floor(o.x / 4), Math.floor(o.z / 4)); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(o); most = Math.max(most, o.r); },
    // is there one, of those whose middle may be within reach + its radius of o
    some(o, reach, test) {
      const e = reach + most;
      for (let j = Math.floor((o.z - e) / 4); j <= Math.floor((o.z + e) / 4); j++) for (let i = Math.floor((o.x - e) / 4); i <= Math.floor((o.x + e) / 4); i++) if (cells.get(keyOf(i, j))?.some(test)) return true;
      return false;
    },
  };
}

// the lamps of all chunks, laid out afresh: which panel stays depends on the order of all of them and on the skylights.
// Only measuring a skylight is dear, and that is remembered in I.fits
function layLamps(F, I) {
  for (const c of I.chunks.values()) c.lamps = [];
  I.skies = [];
  const skies = near(), panels = near();
  for (const l of F.lamps) {
    if (l.kind !== 'sky') continue;
    let s = I.fits.get(l);
    if (s === undefined) I.fits.set(l, s = skyOf(F, l));
    if (s) { I.skies.push(s); skies.put(s); }
  }
  for (const s of I.skies) chunkIn(I, s.x, s.z).lamps.push({ sky: true, ...s });
  for (const l of F.lamps) {
    if (l.kind === 'sky') continue;
    if (l.kind === 'wall') { chunkIn(I, l.x, l.z).lamps.push(l); continue; }
    if (panels.some(l, l.r, (p) => Math.abs(p.y - l.y) < 0.1 && Math.abs(p.x - l.x) < p.r + l.r && Math.abs(p.z - l.z) < p.r + l.r)) continue;
    if (skies.some(l, l.r * 1.5, (s) => Math.abs(s.y - l.y) < 0.1 && Math.hypot(s.x - l.x, s.z - l.z) < s.r + l.r * 1.5)) continue;
    panels.put(l);
    chunkIn(I, l.x, l.z).lamps.push({ ...l, sky: false });
  }
  for (const [k, c] of I.chunks) if (!c.columns.length && !c.windows.length && !c.lamps.length) I.chunks.delete(k);
}

export function indexOf(F) {
  let I = indexes.get(F);
  if (I) return I;
  I = { chunks: new Map(), flare: new Map(), skies: [], fits: new WeakMap() };
  for (const c of F.columns) chunkIn(I, c.x, c.z).columns.push(c);
  for (const w of F.windows) chunkIn(I, w.x, w.z).windows.push(w);
  layLamps(F, I);
  indexes.set(F, I);
  return I;
}

// skylights of F whose disc reaches onto the ground of area A are to be measured again: A has come or gone under them
function measureAgain(F, I, A) {
  for (const l of F.lamps) {
    if (l.kind !== 'sky' || Math.max(Math.abs(l.x - A.ox), Math.abs(l.z - A.oz)) > HALF + l.r + 1) continue;
    if (discTiles(l.x, l.z, l.r + 0.02).some(([a, c]) => A.inside(a - A.ox, c - A.oz) && !A.foreign[A.at(a - A.ox, c - A.oz)])) I.fits.delete(l);
  }
}

// after F.add(A): the index as indexOf would make it now
export function indexAdd(F, A) {
  const I = indexes.get(F);
  if (!I) return indexOf(F);
  for (const c of F.columns) if (c.of === A) chunkIn(I, c.x, c.z).columns.push(c);
  for (const w of F.windows) if (w.of === A) chunkIn(I, w.x, w.z).windows.push(w);
  measureAgain(F, I, A);
  layLamps(F, I);
  return I;
}

// after F.drop(A)
export function indexDrop(F, A) {
  const I = indexes.get(F);
  if (!I) return indexOf(F);
  for (const c of I.chunks.values()) { c.columns = c.columns.filter((o) => o.of !== A); c.windows = c.windows.filter((o) => o.of !== A); }
  measureAgain(F, I, A);
  layLamps(F, I);
  return I;
}

// ---------- slides ----------
// is side d of tile (x, z) at height y where a slide begins? There the railing leaves a gap two tiles wide
const mouth = (F, x, z, y, d) => (F.slides ?? []).some(({ entry: e }) => e && e.dx === SIDES[d][0] && e.dz === SIDES[d][1] && Math.abs(e.y - y) < 0.1 && Math.abs(x + 0.5 + e.dx * 0.5 - e.x) < 0.6 && Math.abs(z + 0.5 + e.dz * 0.5 - e.z) < 0.6);
const WALL = 0.035, ROUND = 28, OPEN = 1.7, JOINT = 1.4;   // of the tube: how thick, its sides, how much of its end is cut open (m), from flange to flange (m)

// uv: metres along, and the angle from the underside (-1..1); ex: its colour, then 1 inside
function slide(B, s) {
  const P = s.pts, along = [0], tint = COLOURS[s.colour], frames = [];
  for (let k = 1; k < P.length; k++) along.push(along[k - 1] + Math.hypot(...[0, 1, 2].map((c) => P[k][c] - P[k - 1][c])));
  const long = along.at(-1);
  let side = [1, 0, 0];
  for (let k = 0; k < P.length; k++) {
    const a = P[Math.max(0, k - 1)], b = P[Math.min(P.length - 1, k + 1)], t = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], l = Math.hypot(...t) || 1, f = Math.hypot(t[0], t[2]);
    if (f > 1e-3) side = [-t[2] / f, 0, t[0] / f];
    const [x, y, z] = t.map((v) => v / l);
    frames.push({ o: P[k], t: [x, y, z], side, up: [side[1] * z - side[2] * y, side[2] * x - side[0] * z, side[0] * y - side[1] * x].map((v, _, q) => (q[1] < 0 ? -v : v)) });
  }
  // the end is cut open aslant, down to a trough
  const half = (d) => { const q = Math.min(1, Math.max(0, (d - (long - OPEN)) / OPEN)); return Math.PI * (1 - 0.52 * Math.sqrt(q * (2 - q)) ** 1.3); };
  const at = (f, a, r) => { const c = -Math.cos(a), n = Math.sin(a), d = [0, 1, 2].map((k) => f.up[k] * c + f.side[k] * n); return [f.o.map((v, k) => v + d[k] * r), d]; };
  // (a frame anywhere between two of them)
  const frame = (d) => { let k = 0; while (k < along.length - 2 && along[k + 1] < d) k++; const w = (d - along[k]) / (along[k + 1] - along[k]), a = frames[k], b = frames[k + 1], mix = (p, q) => p.map((v, i) => v + (q[i] - v) * w); return { o: mix(a.o, b.o), t: mix(a.t, b.t), side: mix(a.side, b.side), up: mix(a.up, b.up) }; };
  const skin = (list, r, out, inside) => {
    const rows = list.map(([f, d]) => { const h = half(d), row = []; for (let j = 0; j <= ROUND; j++) { const a = h * (2 * j / ROUND - 1), [p, n] = at(f, a, r); row.push(vert(B, p, n.map((v) => v * out), [d, a / Math.PI], KIND.slide, FREE, [...tint, inside])); } return row; });
    for (let k = 0; k + 1 < rows.length; k++) for (let j = 0; j < ROUND; j++) {
      const a = rows[k][j], b = rows[k][j + 1], c = rows[k + 1][j + 1], d = rows[k + 1][j];
      if (out > 0) B.idx.push(a, c, b, a, d, c); else B.idx.push(a, b, c, a, c, d);
    }
  };
  const all = frames.map((f, k) => [f, along[k]]).filter(([, d]) => d < long - OPEN - 0.02), R = s.r + WALL;
  for (let k = 0; k <= 26; k++) { const d = long - OPEN * (1 - (k / 26) ** 1.6); all.push([frame(d), d]); }   // (finely, where it is cut)
  skin(all, R, 1, 0); skin(all, s.r, -1, 1);
  const quad = (p, n) => face(B, p, n, p.map(() => [0.7, 0.5]), KIND.slide, FREE, [...tint, 0]);
  // the thickness one sees where it is cut
  for (let k = 0; k + 1 < all.length; k++) if (half(all[k + 1][1]) < Math.PI - 1e-3) for (const e of [-1, 1]) {
    const [f, d] = all[k], [g, c] = all[k + 1], n = at(f, e * half(d), 1)[1], up = f.up.map((v, i) => v * 0.8 + n[i] * 0.2);
    quad([at(f, e * half(d), s.r)[0], at(f, e * half(d), R)[0], at(g, e * half(c), R)[0], at(g, e * half(c), s.r)[0]], up);
  }
  const band = (d, w, r, both) => {   // a flange round it
    const f = frame(d - w / 2), g = frame(d + w / 2), h = Math.min(half(d - w / 2), half(d + w / 2));
    for (let j = 0; j < ROUND; j++) {
      const a = h * (2 * j / ROUND - 1), b = h * (2 * (j + 1) / ROUND - 1), m = at(f, (a + b) / 2, 1)[1];
      quad([at(f, a, r)[0], at(f, b, r)[0], at(g, b, r)[0], at(g, a, r)[0]], m);
      quad([at(f, a, both)[0], at(f, b, both)[0], at(f, b, r)[0], at(f, a, r)[0]], f.t.map((v) => -v));
      quad([at(g, a, both)[0], at(g, b, both)[0], at(g, b, r)[0], at(g, a, r)[0]], g.t);
    }
  };
  for (let d = JOINT; d < long - OPEN - 0.3; d += JOINT) band(d, 0.1, R + 0.045, R);
  band(long - 0.05, 0.09, R + 0.03, s.r);
  const f = frames[0], ux = f.t[0], uz = f.t[2], sx = f.side[0], sz = f.side[2], [ox, oy, oz] = f.o, spot = (a, b, c) => [ox + ux * a + sx * b, oy + c, oz + uz * a + sz * b];
  if (s.wall) {
    // out of the wall: a collar, and dark behind it
    band(0.1, 0.2, R + 0.13, R);
    for (let j = 0; j < ROUND; j++) { const a = (j / ROUND) * Math.PI * 2, b = ((j + 1) / ROUND) * Math.PI * 2; face(B, [spot(0.02, 0, 0), spot(0.02, Math.sin(a) * s.r, Math.cos(a) * s.r), spot(0.02, Math.sin(b) * s.r, Math.cos(b) * s.r)], [ux, 0, uz], [[0, 0], [0, 0], [0, 0]], KIND.slide, FREE, [0.004, 0.004, 0.004, 0]); }
  } else {
    // the mouth: a tiled block across the gap in the railing, as thick as a wall, with the round opening in it
    const low = s.entry.y - oy, high = low + 1.86, front = -0.05, back = 0.36, edge = (a) => { const u = Math.sin(a), v = Math.cos(a), t = Math.min(1 / Math.max(1e-6, Math.abs(u)), (v > 0 ? high : low) / (v || 1e-6)); return [u * t, v * t]; };
    const cuts = [...Array(48).keys()].map((k) => (k / 48) * Math.PI * 2).concat([Math.atan2(1, high), -Math.atan2(1, high) + Math.PI * 2, Math.atan2(1, low), Math.PI * 2 - Math.atan2(1, low)]).sort((p, q) => p - q);
    // (laid with the tiles of the walls: their courses go by the world)
    const along = (b) => (sx ? ox * sx : oz * sz) + b, tiled = (q, n) => face(B, q.map((v) => spot(...v)), n, q.map(([d, b, c]) => [Math.abs(n[0] * sx + n[2] * sz) > 0.5 ? d : along(b), n[1] ? d : oy + c]), n[1] < 0 ? KIND.ceiling : n[1] ? KIND.step : KIND.wall);
    for (const [d, n] of [[front, -1], [back, 1]]) cuts.forEach((a, j) => { const b = cuts[(j + 1) % cuts.length] + (j + 1 === cuts.length ? Math.PI * 2 : 0), [p, q] = edge(a), [v, w] = edge(b); tiled([[d, Math.sin(a) * s.r, Math.cos(a) * s.r], [d, p, q], [d, v, w], [d, Math.sin(b) * s.r, Math.cos(b) * s.r]], [ux * n, 0, uz * n]); });
    for (const e of [-1, 1]) tiled([[front, e, low], [back, e, low], [back, e, high], [front, e, high]], [sx * e, 0, sz * e]);
    for (const [c, n] of [[high, 1], [low, -1]]) tiled([[front, -1, c], [back, -1, c], [back, 1, c], [front, 1, c]], [0, n, 0]);
    // a rolled rim in the slide's colour, to take hold of
    for (let j = 0; j < 40; j++) for (let i = 0; i < 8; i++) {
      const g = (a, b) => { const c = s.r + 0.02 + 0.055 * Math.cos(b), h = -0.06 - 0.055 * Math.sin(b); return spot(h, Math.sin(a) * c, Math.cos(a) * c); }, a = (j / 40) * Math.PI * 2, b = ((j + 1) / 40) * Math.PI * 2, u = (i / 8) * Math.PI * 2, v = ((i + 1) / 8) * Math.PI * 2, m = (a + b) / 2, w = (u + v) / 2;
      quad([g(a, u), g(b, u), g(b, v), g(a, v)], [sx * Math.sin(m) * Math.cos(w) - ux * Math.sin(w), Math.cos(m) * Math.cos(w), sz * Math.sin(m) * Math.cos(w) - uz * Math.sin(w)]);
    }
  }
  for (const [x, z, y0, y1] of s.posts) {
    turned(B, x, z, [[0.075, y0], [0.075, y1]], 1, KIND.trim, [y0, -NONE, NONE, NONE], 16);
    turned(B, x, z, [[0.16, y0], [0.16, y0 + 0.05]], 1, KIND.trim, FREE, 16); disc(B, x, z, 0.075, 0.16, y0 + 0.05, 1, KIND.trim, 16);
  }
}

// a round arch between two piers: its two faces from the curve up to the ceiling, and the underside
function arch(B, a) {
  const n = 16, rise = Math.min(a.rise ?? 1.3, a.top - a.y - 2.2), foot = a.top - rise - 0.2, p = (k) => { const t = Math.PI * (1 - k / n); return [Math.cos(t) * a.half, foot + Math.sin(t) * rise]; }, spot = (u, y, d) => (a.axis ? [a.x + u, y, a.z + d] : [a.x + d, y, a.z + u]), out = (d) => (a.axis ? [0, 0, d] : [d, 0, 0]);
  const put = (u, y) => [(a.axis ? a.x : a.z) + u, y];
  for (let k = 0; k < n; k++) {
    const [u, y] = p(k), [v, w] = p(k + 1), m = Math.PI * (1 - (k + 0.5) / n), inn = [-Math.cos(m), -Math.sin(m) * 1.1];
    for (const d of [-1, 1]) face(B, [spot(u, y, d * a.thick), spot(v, w, d * a.thick), spot(v, a.top, d * a.thick), spot(u, a.top, d * a.thick)], out(d), [put(u, y), put(v, w), put(v, a.top), put(u, a.top)], KIND.wall, [NONE, a.top, NONE, NONE]);
    face(B, [spot(u, y, -a.thick), spot(u, y, a.thick), spot(v, w, a.thick), spot(v, w, -a.thick)], a.axis ? [inn[0], inn[1], 0] : [0, inn[1], inn[0]], [[0, k * 0.24], [0.9, k * 0.24], [0.9, k * 0.24 + 0.24], [0, k * 0.24 + 0.24]], KIND.round, FREE);
  }
}

// ---------- railings ----------
const CLIFF = 1.2;   // a drop from here on gets a railing
// bits of the sides of span s of column (x, z) that fall away and cannot be stepped over; a pool's edge counts by its water, not by its bed
function rails(F, x, z, s) {
  if (s.hi - s.lo < HEAD || s.k === 2 || s.ghost) return 0;
  let bits = 0;
  for (let d = 0; d < 4; d++) {
    let step = false, fall = false;
    for (const t of F.look(x + SIDES[d][0], z + SIDES[d][1])) {
      if (t.lo - s.lo <= STEP_UP + 0.01 && s.lo - t.lo <= STEP_DOWN + 0.01 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) step = true;
      else if (!t.ghost && t.lo < s.lo - STEP_DOWN - 0.01 && t.hi > s.lo + 0.25 && s.lo - (t.wl > t.lo ? t.wl : t.lo) > CLIFF - 0.01) fall = true;
    }
    if (fall && !step && !mouth(F, x, z, s.lo, d)) bits |= 1 << d;
  }
  return bits;
}
const railsAt = (F, x, z, y) => {
  const s = F.look(x, z).find((q) => Math.abs(q.lo - y) < 0.05);
  return s ? rails(F, x, z, s) : 0;
};

// a round steel tube from p to q
function tube(B, p, q, r, sides = 8, ends = 0) {
  const d = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], l = Math.hypot(...d) || 1, t = d.map((v) => v / l), level = Math.abs(t[1]) < 0.9;
  const u = level ? [-t[2], 0, t[0]] : [1, 0, 0], ul = Math.hypot(...u), a = u.map((v) => v / ul), b = [t[1] * a[2] - t[2] * a[1], t[2] * a[0] - t[0] * a[2], t[0] * a[1] - t[1] * a[0]];
  const ring = (at) => Array.from({ length: sides }, (_, k) => { const w = (k / sides) * Math.PI * 2, n = a.map((v, i) => v * Math.cos(w) + b[i] * Math.sin(w)); return vert(B, at.map((v, i) => v + n[i] * r), n, [k / sides, 0], KIND.trim, ZERO, ZERO); });
  const A = ring(p), Z = ring(q);
  for (let k = 0; k < sides; k++) { const m = (k + 1) % sides; B.idx.push(A[k], A[m], Z[m], A[k], Z[m], Z[k]); }
  // ends: 1 closes it at p, 2 at q
  for (const [bit, at, look] of [[1, p, -1], [2, q, 1]]) if (ends & bit) {
    const n = t.map((v) => v * look), rim = Array.from({ length: sides }, (_, k) => { const w = (k / sides) * Math.PI * 2 * look; return vert(B, at.map((v, i) => v + (a[i] * Math.cos(w) + b[i] * Math.sin(w)) * r), n, [k / sides, 0], KIND.trim, ZERO, ZERO); });
    for (let k = 1; k + 1 < sides; k++) B.idx.push(rim[0], rim[k], rim[k + 1]);
  }
}
// a steel pool ladder: two bent rails that stand up over the deck and go down the wall, with treads between them
function ladder(B, l) {
  const at = (side, out, y) => [l.x + l.nz * side + l.nx * out, y, l.z - l.nx * side + l.nz * out], R = 0.021, foot = Math.max(l.bed, l.h1 - 1.9);
  for (const w of [-0.26, 0.26]) {
    // foot on the deck, up, over in a half circle, and down into the water
    const line = [[-0.52, l.h1], [-0.52, l.h1 + 0.62]];
    for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; line.push([-0.21 - 0.31 * Math.cos(a), l.h1 + 0.62 + 0.24 * Math.sin(a)]); }
    line.push([0.1, l.h1 + 0.62], [0.1, foot + 0.3], [0.02, foot + 0.24]);
    for (let k = 0; k + 1 < line.length; k++) tube(B, at(w, ...line[k]), at(w, ...line[k + 1]), R, 8);
    tube(B, at(w, -0.52, l.h1), at(w, -0.52, l.h1 + 0.02), 0.05, 12);
  }
  for (let y = l.h1 - 0.22; y > foot + 0.25; y -= 0.28) for (const d of [0.07, 0.115, 0.16]) tube(B, at(-0.26, d, y), at(0.26, d, y), 0.014, 6);
}
const RAIL_IN = 0.08;   // how far in from the edge or the wall a rail runs, on the wall or on posts alike
// One piece of rail over the side of a tile: between the points ends, at the heights y. g: the piece (tileRails); mates: what goes
// on from either end (joinRail), or null
function railPiece(B, g, ends, y, mates) {
  const [p, q] = ends, at = (t, h, back = 0) => [p[0] + (q[0] - p[0]) * t - g.n[0] * back, h, p[1] + (q[1] - p[1]) * t - g.n[1] * back];
  const straight = mates.map((m) => Boolean(m) && m.ahead), stop = (straight[0] ? 0 : 1) | (straight[1] ? 0 : 2), mid = (y[0] + y[1]) / 2;
  tube(B, at(0, y[0] + 0.95), at(1, y[1] + 0.95), 0.027, 8, stop);
  if (g.wall) {
    if (mod(g.a, 2) === 0) { tube(B, at(0.5, mid + 0.88), at(0.5, mid + 0.94), 0.012, 5); tube(B, at(0.5, mid + 0.88), at(0.5, mid + 0.88, RAIL_IN), 0.012, 5); }
    return;
  }
  tube(B, at(0, y[0] + 0.5), at(1, y[1] + 0.5), 0.014, 6, stop);
  const post = (t, foot) => { const h = y[0] + (y[1] - y[0]) * t; tube(B, at(t, Math.min(foot, h)), at(t, h + 0.95), 0.02, 6); };
  // one post where two pieces meet at an angle or with a rail on the wall, and one a little in from an end that goes nowhere
  for (const k of [0, 1]) {
    const m = mates[k];
    if (!m) post(k ? 0.97 : 0.03, g.lo);
    else if (m.wall || (!m.ahead && m.later)) post(k, g.lo);
  }
  if (mod(g.a, 2) === 0 && mates.every((m) => m && !m.wall && m.ahead)) post(0.5, Math.min(...y) + (y[0] === y[1] ? 0 : 0.13));
}

// ---------- flights ----------
const spanNear = (F, x, z, y) => F.look(x, z).find((q) => !q.ghost && Math.abs(q.lo - y) < 0.05);
// does the floor at (x, z), height lo, go on up to side d as a flight of two or more?
function rises(F, x, z, lo, d) {
  const [dx, dz] = SIDES[d];
  return Boolean(spanNear(F, x + dx, z + dz, lo + 0.4) && (spanNear(F, x + 2 * dx, z + 2 * dz, lo + 0.8) || spanNear(F, x - dx, z - dz, lo - 0.4)));
}
// the sides on which a floor tile goes up by one step as part of a flight of two or more
function climbs(F, x, z, s) {
  const out = [];
  if (s.ghost) return out;
  for (let d = 0; d < 4; d++) {
    if (!rises(F, x, z, s.lo, d)) continue;
    const [dx, dz] = SIDES[d];
    // (a pool's bed, its rim and the foot of a flight beside it make such a line too, one tile wide: steps that lead out of water
    // are wider than that)
    const wet = [-1, 0, 1, 2].some((k) => F.look(x + k * dx, z + k * dz).some((t) => !t.ghost && !t.dive && Math.abs(t.lo - s.lo - 0.4 * k) < 0.05 && t.wl > t.lo));
    if (wet && ![-1, 1].some((k) => { const X = x + dz * k, Z = z + dx * k, t = spanNear(F, X, Z, s.lo); return t && rises(F, X, Z, t.lo, d); })) continue;
    out.push(d);
  }
  return out;
}
// The sides a floor tile has fine steps up to, or null: those it climbs, and in the corner of a sunk floor the two sides of which
// the neighbours along them climb one each. With two at right angles the steps of both are there, as one L
function stepSides(F, x, z, s) {
  if (s.ghost) return null;
  const any = new Set(climbs(F, x, z, s)), at = (a, c, y) => spanNear(F, a, c, y), goes = (a, c, d) => { const t = at(a, c, s.lo); return Boolean(t) && climbs(F, a, c, t).includes(d); };
  for (let d = 0; d < 4; d++) {
    const e = (d + 1) % 4, [ax, az] = SIDES[d], [bx, bz] = SIDES[e];
    if (at(x + ax, z + az, s.lo + 0.4) && at(x + bx, z + bz, s.lo + 0.4) && goes(x - bx, z - bz, d) && goes(x - ax, z - az, e)) any.add(d).add(e);
  }
  return any.size ? [...any] : null;
}
// is the third (i along x, j along z) of a tile with steps up to those sides solid in step k (1, 2)?
const solidAt = (sides, i, j, k) => Boolean(sides) && sides.some((d) => [i, j, 2 - i, 2 - j][d] >= k);
// the rail on the wall on side d of span s of tile (x, z), where a flight runs along one: { y0, y1 } its heights at either end of
// the tile, or null. up: the sides the tile climbs to (climbs(), none on a block)
function wallRail(F, x, z, s, d, up) {
  const e = up.find((q) => (q & 1) !== (d & 1)), lo = cm(s.lo), [dx, dz] = SIDES[d];
  if (e === undefined || rails(F, x, z, s) >> d & 1 || [0.2, 1, 1.7].some((q) => airAt(F, x + dx, z + dz, lo + q))) return null;
  const rise = SIDES[e][0] + SIDES[e][1] > 0;
  return { y0: lo + (rise ? 0 : 0.4), y1: lo + (rise ? 0.4 : 0) };
}
// every piece of rail of span s of tile (x, z), one for each side that has one: { p, q: the ends of that side where the outline
// has them, n: the way from it into the tile, y: the heights at p and q, wall: on the wall or on posts }
function tileRails(F, O, x, z, s) {
  const out = [];
  if (s.ghost) return out;
  const lo = cm(s.lo), steel = rails(F, x, z, s), up = s.k === 2 ? [] : climbs(F, x, z, s);
  for (let d = 0; d < 4; d++) {
    const bit = steel >> d & 1, w = bit ? null : wallRail(F, x, z, s, d, up);
    if (!bit && !w) continue;
    const [p, q] = [[[x + 1, z], [x + 1, z + 1]], [[x, z + 1], [x + 1, z + 1]], [[x, z], [x, z + 1]], [[x, z], [x + 1, z]]][d].map(([X, Z]) => { const v = O.shift(X, Z, lo); return [X + v.x, Z + v.z]; });
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 0.05) continue;
    let n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    if (n[0] * SIDES[d][0] + n[1] * SIDES[d][1] > 0) n = [-n[0], -n[1]];
    out.push({ d, p, q, n, y: bit ? [lo, lo] : [w.y0, w.y1], wall: !bit, lo, a: d & 1 ? x : z, name: `${x},${z},${lo},${d}` });
  }
  return out;
}
// Where the pieces about an end of g meet, two by two. Every piece that is asked about a point finds the same pieces there and pairs
// them alike, whichever chunk it is drawn in: those closest in height first, then those that go on straight; more than a step
// apart, each ends for itself. near(x, z): all pieces of the tile. -> for end k of g: { y, e: [x, z] of the tube's end, mate }
function joinRail(near, g, k) {
  const P = k ? g.q : g.p, ends = [];
  for (let z = Math.floor(P[1]) - 1; z <= Math.floor(P[1]) + 1; z++) for (let x = Math.floor(P[0]) - 1; x <= Math.floor(P[0]) + 1; x++) for (const h of near(x, z)) {
    for (const [j, Q, R] of [[0, h.p, h.q], [1, h.q, h.p]]) if (Math.hypot(Q[0] - P[0], Q[1] - P[1]) < 0.01) { const l = Math.hypot(R[0] - Q[0], R[1] - Q[1]); ends.push({ h, y: h.y[j], far: h.y[1 - j], u: [(R[0] - Q[0]) / l, (R[1] - Q[1]) / l], name: `${h.name},${j}` }); }
  }
  // the height two ends take where they meet: that of the rail on the wall, else the higher
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1], pairs = [], meet = (a, b) => (a.h.wall === b.h.wall ? Math.max(a.y, b.y) : a.h.wall ? a.y : b.y);
  ends.sort((a, b) => (a.name < b.name ? -1 : 1));
  for (let i = 0; i < ends.length; i++) for (let j = i + 1; j < ends.length; j++) {
    const a = ends[i], b = ends[j], dy = Math.abs(a.y - b.y);
    const to = meet(a, b);   // (nor if that would tip either piece into a steep tube)
    if (dy <= 0.41 && dot(a.u, b.u) <= 0.9 && Math.abs(to - a.far) <= 0.41 && Math.abs(to - b.far) <= 0.41) pairs.push({ a, b, cost: dy * 10 + 1 + dot(a.u, b.u) });
  }
  const mine = `${g.name},${k}`, used = new Set(), own = ends.find((e) => e.name === mine), inward = (n) => [P[0] + n[0] * RAIL_IN, P[1] + n[1] * RAIL_IN];
  let other = null;
  for (const { a, b } of pairs.sort((p, q) => p.cost - q.cost)) {
    if (used.has(a) || used.has(b)) continue;
    used.add(a).add(b);
    if (a === own) other = b; else if (b === own) other = a;
  }
  if (!own || !other) return { y: g.y[k], e: inward(g.n), mate: null };
  const m = other.h, y = meet(own, other), u = own.u, v = other.u, cross = u[0] * v[1] - u[1] * v[0];
  // where the two lines, each in from its own edge, cross; lines that run on alike: in from the point by the mean of the two
  let e = null;
  if (Math.abs(cross) > 0.15) {
    const d = [(m.n[0] - g.n[0]) * RAIL_IN, (m.n[1] - g.n[1]) * RAIL_IN], t = (d[0] * v[1] - d[1] * v[0]) / cross, at = inward(g.n);
    e = [at[0] + u[0] * t, at[1] + u[1] * t];
    if (Math.hypot(e[0] - P[0], e[1] - P[1]) > 0.3) e = null;
  }
  if (!e) { const sum = [g.n[0] + m.n[0], g.n[1] + m.n[1]], l = Math.hypot(...sum); e = inward(l < 0.1 ? (own.name < other.name ? g.n : m.n) : [sum[0] / l, sum[1] / l]); }
  return { y, e, mate: { wall: m.wall, ahead: dot(u, v) < -0.9, later: own.name < other.name } };
}
const STEPS = 3;   // to the eye each step is three, a third of a metre deep: one tile
// -> the sides it climbs to (climbs()), and .drawn: whether it has steps at all
function fineSteps(F, B, x, z, s, ex) {
  const dirs = climbs(F, x, z, s), shape = stepSides(F, x, z, s), lo = cm(s.lo), h = 0.4 / STEPS;
  dirs.drawn = Boolean(shape);
  if (!shape) return dirs;
  // is third (i, j) of step k hidden on the side towards (gx, gz) of the tile: by rock, or by what the tile there has
  const shapes = new Map(), covered = (i, j, k, gx, gz) => {
    const X = x + gx, Z = z + gz, t = spanNear(F, X, Z, s.lo), name = `${gx},${gz}`;
    if (!airAt(F, X, Z, s.lo + 0.2)) return true;
    if (!t) return false;
    let other = shapes.get(name);
    if (other === undefined) shapes.set(name, other = stepSides(F, X, Z, t));
    return solidAt(other, gx ? (gx > 0 ? 0 : 2) : i, gz ? (gz > 0 ? 0 : 2) : j, k);
  };
  const side = (axis, c, a0, a1, y0, y1, way) => {
    const t = F.look(x + (axis === 0 ? way : 0), z + (axis === 0 ? 0 : way)).find((q) => q.lo < y0 + 0.05 && q.hi > y1);
    wall(B, axis, c, a0, a1, y0, y1, way, KIND.wall, t ? [cm(t.lo), cm(t.hi), NONE, NONE] : FREE, ex);
  };
  if (shape.length === 1) {
    const [d] = shape, [dx, dz] = SIDES[d], ax = dx ? 0 : 1, sign = dx || dz;
    // does the same step run on beside it?
    const on = (k) => { const gx = dz ? k : 0, gz = dx ? k : 0; return [1, 2].every((n) => [0, 1, 2].every((q) => { const i = gx ? (gx > 0 ? 2 : 0) : q, j = gz ? (gz > 0 ? 2 : 0) : q; return !solidAt(shape, i, j, n) || covered(i, j, n, gx, gz); })); };
    const l = on(-1), r = on(1);
    for (let k = 1; k < STEPS; k++) {
      const a = k / STEPS, y0 = lo + h * (k - 1), y1 = lo + h * k, put = (t) => (sign > 0 ? t : 1 - t);
      const u0 = Math.min(put(a), put(1)), u1 = Math.max(put(a), put(1));
      const bx = ax === 0 ? [x + u0, z, x + u1, z + 1] : [x, z + u0, x + 1, z + u1], front = ax === 0 ? (sign > 0 ? 'x0' : 'x1') : (sign > 0 ? 'z0' : 'z1');
      const skip = ['y0', 'x0', 'x1', 'z0', 'z1'].filter((f) => f !== front && !(f === (ax === 0 ? 'z0' : 'x0') && !l) && !(f === (ax === 0 ? 'z1' : 'x1') && !r)).join();
      box(B, bx[0], y0, bx[1], bx[2], y1, bx[3], KIND.step, `${skip},${ax === 0 ? 'z0,z1' : 'x0,x1'}`, ex);
      const has = (f) => !skip.includes(f), sides = ax === 0 ? [['z0', 1, bx[1], -1], ['z1', 1, bx[3], 1]] : [['x0', 0, bx[0], -1], ['x1', 0, bx[2], 1]];
      for (const [f, axis, c, way] of sides) if (has(f)) side(axis, c, ax === 0 ? bx[0] : bx[1], ax === 0 ? bx[2] : bx[3], y0, y1, way);
    }
    return dirs;
  }
  // a corner: third by third, so that no two pieces lie in one another
  for (let k = 1; k < STEPS; k++) {
    const y0 = lo + h * (k - 1), y1 = lo + h * k;
    for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
      if (!solidAt(shape, i, j, k)) continue;
      const X0 = x + i / 3, X1 = x + (i + 1) / 3, Z0 = z + j / 3, Z1 = z + (j + 1) / 3;
      const open = [['x0', i > 0 && !solidAt(shape, i - 1, j, k)], ['x1', i < 2 && !solidAt(shape, i + 1, j, k)], ['z0', j > 0 && !solidAt(shape, i, j - 1, k)], ['z1', j < 2 && !solidAt(shape, i, j + 1, k)]];
      box(B, X0, y0, Z0, X1, y1, Z1, KIND.step, ['y0', ...open.filter(([, o]) => !o).map(([f]) => f)].join(), ex);
      if (i === 0 && !covered(i, j, k, -1, 0)) side(0, X0, Z0, Z1, y0, y1, -1);
      if (i === 2 && !covered(i, j, k, 1, 0)) side(0, X1, Z0, Z1, y0, y1, 1);
      if (j === 0 && !covered(i, j, k, 0, -1)) side(1, Z0, X0, X1, y0, y1, -1);
      if (j === 2 && !covered(i, j, k, 0, 1)) side(1, Z1, X0, X1, y0, y1, 1);
    }
  }
  return dirs;
}

// ---------- columns ----------// ---------- round pits ----------
// The floor is cut in a true circle (as the ceiling for a skylight); here is the shaft under it, its bed and its water. An open one has a railing
function pit(B, W, c) {
  const { x, z, wide: r, top: y, y0: low } = c, sides = Math.min(96, Math.max(48, Math.round(r * 24))), around = Math.max(1, Math.round(2 * Math.PI * r * 3)) / 3, wl = c.wl > low ? cm(c.wl) : null;
  const ex = wl === null ? ZERO : [cm(Math.ceil((wl - 0.01) / 0.4) * 0.4), 1, 0, 0], ao = [c.open ? NONE : low, -NONE, NONE, NONE];
  const at = (k, q = r) => { const a = (k / sides) * Math.PI * 2; return [x + Math.cos(a) * q, z + Math.sin(a) * q, Math.cos(a), Math.sin(a)]; };
  for (let k = 0; k < sides; k++) {
    const p = [k, k + 1].map((q) => [...at(q), (q / sides) * around]), v = [[p[0], low], [p[1], low], [p[1], y], [p[0], y]].map(([[X, Z, cos, sin, u], h]) => vert(B, [X, h, Z], [-cos, 0, -sin], [u, h], KIND.wall, ao, ex));
    B.idx.push(v[0], v[1], v[2], v[0], v[2], v[3]);
    if (wl !== null) { const base = W.pos.length / 3; for (const [X, Z] of [[x, z], p[0], p[1]]) { W.pos.push(X, wl, Z); W.depth.push(cm(wl - low)); } W.idx.push(base, base + 2, base + 1); }
    if (c.open) { const [a, b] = [at(k, r + 0.1), at(k + 1, r + 0.1)]; tube(B, [a[0], y + 0.95, a[1]], [b[0], y + 0.95, b[1]], 0.027, 8); tube(B, [a[0], y + 0.5, a[1]], [b[0], y + 0.5, b[1]], 0.014, 6); }
  }
  if (!c.open) disc(B, x, z, 0, r, low, 1, KIND.floor, sides);
  if (c.open) for (let k = 0, n = Math.round((2 * Math.PI * r) / 1.6); k < n; k++) { const [a, b] = at((k / n) * sides, r + 0.1); tube(B, [a, y, b], [a, y + 0.95, b], 0.02, 6); }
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
  if (['core', 'mark', 'hung', 'slide', 'slab'].includes(c.kind)) return;   // drawn with the landmarks, the slides, and by the styles
  const y0 = cm(c.y0), y1 = cm(c.y1), x = Math.floor(c.x), z = Math.floor(c.z);
  // air goes on above its head: it needs a top
  const open = F.look(x, z).some((s) => s.lo < y1 - 0.05 && s.hi > y1 + 0.05);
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
    disc(B, l.x, l.z, l.r, l.r + 0.05, y - 0.04, -1, KIND.trim, 32);
    turned(B, l.x, l.z, [[l.r, y - 0.04], [l.r, y]], -1, KIND.trim, FREE, 32);
    turned(B, l.x, l.z, [[l.r + 0.05, y - 0.04], [l.r + 0.05, y]], 1, KIND.trim, FREE, 32);
    return;
  }
  // a shallow fitting under the ceiling: a white rim and the glass in it, round or with corners
  const y = l.y - 0.05, e = 0.018;
  if (l.shape === 'round') {
    disc(B, l.x, l.z, 0, l.r, y, -1, KIND.lamp, 28);
    disc(B, l.x, l.z, l.r, l.r + e, y - 0.015, -1, KIND.ceiling, 28);
    turned(B, l.x, l.z, [[l.r, y - 0.015], [l.r, y]], -1, KIND.ceiling, FREE, 28);
    turned(B, l.x, l.z, [[l.r + e, y - 0.015], [l.r + e, l.y]], 1, KIND.ceiling, FREE, 28);
    return;
  }
  const hx = l.hx ?? l.r, hz = l.hz ?? l.r, x0 = l.x - hx, x1 = l.x + hx, z0 = l.z - hz, z1 = l.z + hz, uv = [[0, 0], [1, 0], [1, 1], [0, 1]];
  flat(B, x0, z0, x1, z1, y, -1, KIND.lamp);
  for (const [a, b, c, d] of [[x0 - e, z0 - e, x1 + e, z0], [x0 - e, z1, x1 + e, z1 + e], [x0 - e, z0, x0, z1], [x1, z0, x1 + e, z1]]) flat(B, a, b, c, d, y - 0.015, -1, KIND.ceiling);
  for (const [a, b, c, d, n] of [[x0 - e, z0 - e, x1 + e, z0 - e, [0, 0, -1]], [x0 - e, z1 + e, x1 + e, z1 + e, [0, 0, 1]], [x0 - e, z0 - e, x0 - e, z1 + e, [-1, 0, 0]], [x1 + e, z0 - e, x1 + e, z1 + e, [1, 0, 0]]]) face(B, [[a, y - 0.015, b], [c, y - 0.015, d], [c, l.y, d], [a, l.y, b]], n, uv, KIND.ceiling);
}

// ---------- the underside of flights ----------
// a ceiling that comes down by one step to each next tile is one smooth slope: the side it falls to, or -1
const ceilingAt = (F, x, z, y) => F.look(x, z).some((q) => Math.abs((q.was ?? q.hi) - y) < 0.05);   // (was: of a thickened landing)
export function soffit(F, x, z, s) {
  // (under the foot of a flight it goes on down to the floor)
  if ((s.hi - s.lo < 2.2 && !s.ghost) || s.was !== undefined) return -1;
  for (let d = 0; d < 4; d++) { const [dx, dz] = SIDES[d]; if ((ceilingAt(F, x + dx, z + dz, s.hi - 0.4) || (s.ghost && s.hi - s.lo < 0.75 && !airAt(F, x + dx, z + dz, s.lo + 0.1))) && ceilingAt(F, x - dx, z - dz, s.hi + 0.4)) return d; }
  // the first metre under a landing at the head of a flight carries the slant on, up to the landing's own underside
  const over = (X, Z, hi) => F.column(X, Z).some((t) => (t.k === 3 || (s.ghost && t.k !== 2)) && Math.abs(t.lo - hi - 0.4) < 0.05);   // (in the hollow under a flight by the heights alone: its lower steps can be plain floor)
  if (over(x, z, s.hi)) for (let d = 0; d < 4; d++) {
    const [dx, dz] = SIDES[d], t = F.look(x + dx, z + dz).find((q) => Math.abs(q.hi - s.hi + 0.4) < 0.05);
    if (t && over(x + dx, z + dz, t.hi) && ceilingAt(F, x + dx * 2, z + dz * 2, t.hi - 0.4) && soffit(F, x + dx, z + dz, t) === d) return d;
  }
  return -1;
}
// (its corners are moved with the walls that stand there, or a gap would open between them)
function slope(F, B, O, x, z, hi, d, ex, level) {
  const [dx, dz] = SIDES[d], y = (px, pz) => hi - 0.4 * (dx ? (dx > 0 ? px : 1 - px) : dz > 0 ? pz : 1 - pz), l = Math.hypot(1, 0.4), n = [-dx * 0.4 / l, -1 / l, -dz * 0.4 / l];
  const e = LAP * 1.5, q = [[-e, -e], [1 + e, -e], [1 + e, 1 + e], [-e, 1 + e]], to = (a, b) => O.shift(x + Math.round(a), z + Math.round(b), cm(y(Math.round(a), Math.round(b))));
  face(B, q.map(([a, b]) => { const v = to(a, b); return [x + a + v.x, y(a, b), z + b + v.z]; }), n, q.map(([a, b]) => [x + a, z + b]), KIND.ceiling, ZERO, ex);
  // its cheeks, where the air beside it goes higher; not where the same slope goes on: they would show below it as fine lines
  // (it does not under the head of a column or a skylight: there the ceiling stays level, see `level`)
  for (const k of [(d + 1) % 4, (d + 3) % 4]) {
    const [sx, sz] = SIDES[k];
    if (!airAt(F, x + sx, z + sz, hi - 0.05) || F.look(x + sx, z + sz).some((s) => Math.abs(s.hi - hi) < 0.02 && !level.has(`${x + sx},${z + sz},${cm(s.hi)}`) && soffit(F, x + sx, z + sz, s) === d)) continue;
    const c = sx ? x + (sx > 0 ? 1 : 0) : z + (sz > 0 ? 1 : 0), p = (t, h) => { const v = O.shift(sx ? c : x + Math.round(t), sx ? z + Math.round(t) : c, cm(y(sx ? 0 : Math.round(t), sx ? Math.round(t) : 0))); return sx ? [c + v.x, h, z + t + v.z] : [x + t + v.x, h, c + v.z]; }, low = (dx || dz) > 0 ? 1 : 0;
    const t = F.look(x + sx, z + sz).find((q) => q.lo < hi - 0.05 && q.hi > hi - 0.05);
    face(B, [p(low ? -e : 0, hi + e), p(low ? 1 : 1 + e, hi + e), p(low, hi - 0.4 - e)], [sx, 0, sz], [[low ? -e : 0, hi + e], [low ? 1 : 1 + e, hi + e], [low, hi - 0.4 - e]].map(([t, h]) => [(sx ? z : x) + t, h]), KIND.wall, t ? [cm(t.lo), t.ghost && Math.abs(t.hi - hi) < 0.05 ? -NONE : cm(t.hi), NONE, NONE] : FREE);   // (in a hollow under a flight it goes on from the flight's own side: no cove at its top)
  }
}

// How high the floor and the ceiling stand at the wall on side d of span s of tile (x, z), at its end e (-1, 1 along the wall):
// beside a flight both go up with it in one line, not step by step, and so does the shadow they leave on the wall
function edgeOf(F, x, z, s, d, e) {
  const along = (q) => q >= 0 && (q & 1) !== (d & 1), far = (q) => SIDES[q][0] + SIDES[q][1] === e;
  const up = s.k === 2 ? -1 : climbs(F, x, z, s).find(along) ?? -1, down = soffit(F, x, z, s);
  return { foot: cm(s.lo) + (up >= 0 && far(up) ? 0.4 : 0), top: cm(s.hi) - (along(down) && far(down) ? 0.4 : 0), slant: up >= 0 || along(down) };
}
// Where the floor or the ceiling at a wall ends and the wall itself goes on in the same plane, their shadow on it and the cove run
// out towards that end, or a line would stand upright in an even wall. The part from y0 to y1 of the wall on side d of tile (x, z),
// at its end e, with that foot and top there -> 1: the foot's shadow runs out, 2: the top's
function runsOut(F, x, z, d, e, y0, y1, foot, top) {
  const [dx, dz] = SIDES[d], X = x + (dz ? e : 0), Z = z + (dx ? e : 0), list = F.look(X, Z);
  const other = (y, k, was) => { const t = y > y0 && y < y1 && !airAt(F, X + dx, Z + dz, y) ? list.find((q) => q.lo < y && q.hi > y) : null; return Boolean(t) && Math.abs(edgeOf(F, X, Z, t, d, -e)[k] - was) > 0.02; };
  return (foot > NONE && [0.05, 0.35, 0.65].some((h) => other(foot + h, 'foot', foot)) ? 1 : 0) | (top < -NONE && [0.05, 0.35, 0.65].some((h) => other(top - h, 'top', top)) ? 2 : 0);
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
    if (s.how === 'flag') for (const v of [-h * 0.6, h * 0.6]) tube(A, at(s.side * w, v, 0), at(s.side * (w + 0.2), v, 0), 0.018, 6);   // (into the wall)
    if (s.how === 'post') { const p = at(0, -h, -0.02); tube(A, [p[0], s.foot, p[2]], p, 0.035, 10); disc(A, p[0], p[2], 0, 0.17, s.foot + 0.02, 1, KIND.trim, 20); }
    const n = faces.pos.length / 3, d = thick + 0.004, [ua, v0, ub, v1] = rectOf(s), crop = (ub - ua) * (0.5 - w / EXIT_W), u0 = ua + crop, u1 = ub - crop;
    faces.pos.push(...at(-w, -h, d), ...at(w, -h, d), ...at(w, h, d), ...at(-w, h, d));
    faces.uv.push(u0, v0, u1, v0, u1, v1, u0, v1);
    faces.idx.push(n, n + 1, n + 2, n, n + 2, n + 3);
  }
  return [pack(A), faces];
}

// ---------- slanting outlines ----------
// The world is made of square tiles, so a slanting wall or pool edge comes as stairs. Here the points the tiles meet in are moved
// onto the line those stairs mean: walls, floors, ceilings and water all ask for the same points, so nothing comes apart. The
// body still meets the square tiles; no point moves further than half a tile
const BOW = 0.6, RUN = 3, SLANT = 3, STILL = { x: 0, z: 0, moved: false };
const TURN = [[1, 0], [0, 1], [-1, 0], [0, -1]];
// the arc of a rounded corner (outlines, round) from the side one comes to first, going round the tile whose n-th corner it is: (0, 0), (1, 0), (1, 1), (0, 1)
export const arcFrom = (w, n) => (w.at[(n + 1) % 4] === w.pts[0] ? w.pts : [...w.pts].reverse());

// How tiles go round an arc of radius r between two walls that lead away from it along u, from the points `ends`: the joints of both run
// on into it, with a whole number of tiles between them. -> where each stands along its wall (in tiles), which way they count,
// how many tiles in all (T), and where on the arc one count takes over from the other
function tilesRound(u, r, ends) {
  const ways = u.map((o) => { const a = Math.round(Math.atan2(o[1], o[0]) / (Math.PI / 4)) * (Math.PI / 4), q = Math.abs(Math.cos(a) * o[0] + Math.sin(a) * o[1]) > 0.9998 ? [Math.cos(a), Math.sin(a)] : o; return q[0] < -0.001 || (q[0] < 0.001 && q[1] < 0) ? [-q[0], -q[1]] : q; });
  const long = r * Math.acos(Math.max(-1, Math.min(1, -(u[0][0] * u[1][0] + u[0][1] * u[1][1])))) * 3, [a, b] = ends.map((p, k) => (p[0] * ways[k][0] + p[1] * ways[k][1]) * 3), [da, db] = u.map((o, k) => Math.sign(o[0] * ways[k][0] + o[1] * ways[k][1]) * (k ? 1 : -1));
  const fa = da > 0 ? Math.ceil(a - 1e-6) - a : a - Math.floor(a + 1e-6), fb = db > 0 ? b - Math.floor(b + 1e-6) : Math.ceil(b - 1e-6) - b, some = Math.max(0, Math.floor(long - fa - fb)), whole = (fa + some + fb) * (fa + some + 1 + fb) < long * long ? some + 1 : some, T = Math.max(0.01, fa + whole + fb);
  return { a, b, da, db, T, joint: (fa + whole) / T };
}
// where the places about the corner (X, Z) of a wall from ya to yb have another floor (1) or ceiling (2) than its own: its shadows run out there
function uneven(F, X, Z, ya, yb, foot, head) {
  const near = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([i, j]) => F.look(X + i, Z + j)), is = (k, was, h) => h > ya && h < yb && near.some((l) => l.some((t) => t.lo < h && t.hi > h && Math.abs(cm(t[k]) - was) > 0.02));
  return (foot > NONE && [0.05, 0.35, 0.65].some((h) => is('lo', foot, foot + h)) ? 1 : 0) | (head < -NONE && [0.05, 0.35, 0.65].some((h) => is('hi', head, head - h)) ? 2 : 0);
}

// (free: as if nothing but a window could hold a slant: what field-even-check.mjs compares with)
export function outlines(F, windows, free = false) {
  const air = new Map(), done = new Map(), corners = new Map();
  const open = (x, z, y) => { const k = `${x},${z},${y}`; let v = air.get(k); if (v === undefined) air.set(k, v = F.look(x, z).some((s) => s.lo < y && s.hi > y)); return v; };
  // the ways an outline goes on from point (x, z) at height y: 0-3 as in TURN
  const ends = (x, z, y) => { const a = open(x, z - 1, y), b = open(x, z, y), c = open(x - 1, z, y), d = open(x - 1, z - 1, y), out = []; if (a !== b) out.push(0); if (b !== c) out.push(1); if (c !== d) out.push(2); if (d !== a) out.push(3); return out; };
  const straight = (x, z, y, d) => { for (let n = 0; n < RUN; n++) { x += TURN[d][0]; z += TURN[d][1]; const e = ends(x, z, y); if (e.length !== 2) return true; if (n < RUN - 1 && !e.includes(d)) return false; } return true; };
  // a true corner has a good piece of straight wall on both sides: it is not smoothed but rounded (below)
  const corner = (x, z, y) => { const k = `${x},${z},${y}`; let v = corners.get(k); if (v === undefined) { const e = ends(x, z, y); corners.set(k, v = e.length === 2 && (e[0] ^ e[1]) !== 2 && e.every((d) => straight(x, z, y, d))); } return v; };
  // A wall is straight, or it has corners, or it goes at 45 degrees: nothing between. The straight pieces from (x, z) on in
  // direction d, as lengths; the last one may run on
  const pieces = (x, z, y, d) => {
    const out = [];
    let l = 0;
    for (let n = 0; n < SLANT + RUN + 1; n++) {
      x += TURN[d][0]; z += TURN[d][1]; l++;
      const e = ends(x, z, y);
      if (e.length !== 2) break;
      if (!e.includes(d)) { const to = e.find((q) => q !== (d ^ 2)); out.push([l, to]); l = 0; d = to; if (out.length > SLANT) break; } else if (l >= RUN) break;
    }
    if (l) out.push([l, d]);
    return out;
  };
  // on a slant (single steps, SLANT of them or more, always to the same two sides) every point goes onto the one line through the
  // middles of the steps; its first and last point slide along the wall they end
  const fixed = (x, z, y) => { const q = pieceAt(x, z, y); return !q || pane(x, z, y) || (!free && (q.held || (q.mixed && ends(x, z, y).join() !== ends(x, z, q.mid).join()))); };
  // (an upright moves by its longest stretch: where that is of a wall that goes another way than the one at height y, it cannot follow
  // this one. A railing goes with a straightened edge)
  const pane = (x, z, y) => windows.some((w) => w.y0 < y + 4 && w.y1 > y - 4 && Math.abs(w.x + 0.5 - x) < 1.6 && Math.abs(w.z + 0.5 - z) < 1.6);
  const slant = (x, z, y) => {
    const e = ends(x, z, y);
    if (e.length !== 2 || (e[0] ^ e[1]) === 2) return null;   // (in the middle of a straight piece)
    const arms = e.map((d) => pieces(x, z, y, d)), count = (k, other) => { let n = 0, d = e[k]; while (arms[k][n]?.[0] === 1 && d === (n % 2 ? other : e[k])) d = arms[k][n++][1]; return n; };
    const steps = [0, 1].map((k) => count(k, e[1 - k] ^ 2)), tip = steps[0] + steps[1] < SLANT ? [0, 1].find((k) => arms[1 - k][0]?.[0] > 1 && count(k, e[1 - k]) >= SLANT) : undefined;   // tip: here the slant ends in a point, at a wall that goes back beside it
    if (steps[0] + steps[1] < SLANT && tip === undefined) return null;
    // (where one point must stay, beside a flight or a window, only that one does. The point before it then lies where the line
    // meets the side of the step that leads there, so there too the wall goes at 45 degrees or square)
    const stop = [false, false];
    for (const k of [0, 1]) {
      const ways = [e[k], tip === undefined ? e[1 - k] ^ 2 : e[1 - k]];
      let X = x, Z = z, d = e[k];
      for (let n = 0; n <= SLANT * 12; n++) {
        X += TURN[d][0]; Z += TURN[d][1];
        const f = ends(X, Z, y);
        if (f.length !== 2) return null;
        if (fixed(X, Z, y)) { stop[k] = n === 0; break; }
        const to = f.find((v) => v !== (d ^ 2));
        if (to === d) break;
        if (!ways.includes(to)) { if (!ends(X + TURN[to][0], Z + TURN[to][1], y).includes(to)) return null; break; }
        d = to;
      }
    }
    if (stop[0] && stop[1]) return null;
    if (tip !== undefined) { if (stop[tip]) return null; const w = TURN[e[1 - tip]]; return { x: -w[0] / 2, z: -w[1] / 2, moved: true }; }
    const [p, q] = e.map((d) => TURN[d]);
    if (steps[0] && steps[1] && (stop[0] || stop[1])) { const w = stop[0] ? p : q; return { x: w[0] / 2, z: w[1] / 2, moved: true }; }
    if (steps[0] && steps[1]) return { x: (p[0] + q[0]) / 4, z: (p[1] + q[1]) / 4, moved: true };
    if (stop[steps[0] ? 0 : 1]) return null;
    const wall = steps[0] ? q : p;
    return { x: wall[0] / 2, z: wall[1] / 2, moved: true };
  };
  const at = (x, z, y) => (pane(x, z, y) ? null : slant(x, z, y));
  // the levels at which the upright line through (x, z) may bend: every wall that ends on this line asks for the same ones
  const lines = new Map();
  const bends = (x, z) => { const k = `${x},${z}`; let v = lines.get(k); if (!v) lines.set(k, v = [...new Set([[0, 0], [-1, 0], [0, -1], [-1, -1]].flatMap(([a, c]) => F.look(x + a, z + c).flatMap((s) => [cm(s.lo), cm(s.hi)])))].sort((p, q) => p - q)); return v; };
  // An upright line moves as one piece from end to end, or tall walls would lean and twist: by what its longest stretch asks for
  const uprights = new Map(), pieceAt = (x, z, y) => upright(x, z).find((q) => y > q.from - 0.015 && y < q.to + 0.015);
  const upright = (x, z) => {
    const name = `${x},${z}`, known = uprights.get(name);
    if (known) return known;
    const L = bends(x, z), out = [];
    let run = null;
    for (let i = 0; i + 1 < L.length; i++) {
      const mid = cm((L[i] + L[i + 1]) / 2), long = L[i + 1] - L[i];
      if (long < 0.015) continue;
      const ways = ends(x, z, mid).join();
      if (!ways) { run = null; continue; }
      if (!run) out.push(run = { from: L[i], to: 0, best: 0, mid, ways });
      if (run.ways !== ways) run.mixed = true;   // (the wall goes on another way further up)
      run.to = L[i + 1];
      if (long > run.best) { run.best = long; run.mid = mid; }
    }
    for (const q of out) q.held = [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([a, c]) => F.look(x + a, z + c).some((t) => (t.k === 3 && Math.abs(t.hi - q.from) < 0.05) || (t.lo > q.from - 0.35 && t.lo < q.to + 0.35 && (t.k === 3 || [0, 1, 2, 3].some((d) => mouth(F, x + a, z + c, t.lo, d)) || climbs(F, x + a, z + c, t).length))));
    uprights.set(name, out);
    return out;
  };
  const parts = (x, z) => upright(x, z).map((q) => ({ ...q, v: q.held && !free ? STILL : at(x, z, q.mid) ?? STILL }));
  const partAt = (x, z, y) => { const k = `${x},${z}`; let v = done.get(k); if (!v) done.set(k, v = parts(x, z)); return v.find((q) => y > q.from - 0.015 && y < q.to + 0.015); };
  const shift = (x, z, y) => partAt(x, z, y)?.v ?? STILL;
  // Where a slant ends, or meets another, the corner is rounded: the outline leaves its two sides BOW before the corner and goes over
  // in an arc. One tile lies within the angle, or two where a slant runs into a straight wall (the point lies on one line of the
  // squares then): what the arc takes off such a tile goes to the one across the wall, at every height alike.
  // -> { tile, gain: the tile across, air: is `tile` air, pts: the arc, mid, r, at: { way (as in TURN): where the arc begins on that
  // side }, parts: what each tile within takes, the same shape of thing with its own stretch of the arc; from, to } or null
  const spot = (x, z, y) => { const v = shift(x, z, y); return [x + v.x, z + v.z, v.moved]; };
  const sides = (x, z, y) => { const e = ends(x, z, y); return e.length === 2 ? e.map((d) => spot(x + TURN[d][0], z + TURN[d][1], y)) : null; };
  const angle = ([x, z], [a, b]) => { const u = [a[0] - x, a[1] - z], v = [b[0] - x, b[1] - z], l = Math.hypot(...u), m = Math.hypot(...v); return l < 0.05 || m < 0.05 ? 0 : Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / l / m))); };
  const turned = (x, z, y) => { const q = sides(x, z, y); return q && Math.PI - angle(spot(x, z, y), q) > 0.2; };
  const bow = (x, z, q) => {
    const y = q.mid, e = ends(x, z, y);
    if (q.mixed || q.held || q.to - q.from < 0.2 || e.length !== 2 || corner(x, z, y) || pane(x, z, y)) return null;
    const near = e.map((d) => [x + TURN[d][0], z + TURN[d][1]]), E = spot(x, z, y), P = near.map(([a, c]) => spot(a, c, y));
    if (![E, ...P].some((v) => v[2]) || near.some(([a, c], k) => [q.from + 0.05, q.to - 0.05].some((h) => { const v = spot(a, c, h); return v[0] !== P[k][0] || v[1] !== P[k][1]; }))) return null;
    const about = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([a, c]) => [x + a, z + c]);
    if (about.some(([a, c]) => F.look(a, c).some((t) => (t.dive || t.ghost) && t.lo < q.to + 0.5 && t.hi > q.from - 0.5) || railsAt(F, a, c, q.to))) return null;
    const phi = angle(E, P), l = P.map((v) => Math.hypot(v[0] - E[0], v[1] - E[1])), u = P.map((v, k) => [(v[0] - E[0]) / l[k], (v[1] - E[1]) / l[k]]), across = (a, c) => a[0] * c[1] - a[1] * c[0];
    const onLine = (e[0] ^ e[1]) === 2;
    if (phi < 0.5 || Math.PI - phi < 0.2 || (!onLine && across(u[0], u[1]) * across(TURN[e[0]], TURN[e[1]]) <= 0)) return null;
    // (where a side's shadows run out towards its other end, enough of it is left for that)
    const t = Math.min(BOW, ...l.map((v, k) => v * Math.min(uneven(F, ...near[k], q.from, q.to, q.from, q.to) ? 0.6 : 0.92, turned(...near[k], y) ? 0.46 : 0.92)));
    if (t < 0.1) return null;
    const rad = t * Math.tan(phi / 2), half = [u[0][0] + u[1][0], u[0][1] + u[1][1]], h = Math.hypot(...half), far = t / Math.cos(phi / 2), mid = [E[0] + (half[0] / h) * far, E[1] + (half[1] / h) * far];
    // the squares within the angle, and across the wall from each. On a line of the squares there are two, one for each side, and
    // they meet on the edge that goes from the point into the angle
    const square = (a, c) => [x + Math.min(0, TURN[a][0] + TURN[c][0]), z + Math.min(0, TURN[a][1] + TURN[c][1])];
    const beyond = (e[0] + 1) % 4, i = !onLine ? null : half[0] * TURN[beyond][0] + half[1] * TURN[beyond][1] > 0 ? beyond : beyond ^ 2;
    const tiles = onLine ? [square(e[0], i), square(e[1], i)] : [square(e[0], e[1])], gains = onLine ? [square(e[0], i ^ 2), square(e[1], i ^ 2)] : [square(e[0] ^ 2, e[1] ^ 2)];
    // (a tile is drawn out from its middle: that has to lie well within what is left of it)
    if (tiles.some((m) => ((m[0] + 0.5 - E[0]) * half[0] + (m[1] + 0.5 - E[1]) * half[1]) / h < far - rad + 0.1)) return null;
    const a0 = Math.atan2(E[1] + u[0][1] * t - mid[1], E[0] + u[0][0] * t - mid[0]), turn = (Math.PI - phi) * -Math.sign(across(u[0], u[1])), n = Math.max(3, Math.ceil(Math.abs(turn) / 0.2));
    const pts = Array.from({ length: n + 1 }, (_, k) => [mid[0] + Math.cos(a0 + (turn * k) / n) * rad, mid[1] + Math.sin(a0 + (turn * k) / n) * rad]);
    const w = { tile: tiles[0], gain: gains[0], air: open(...tiles[0], y), corner: [E[0], E[1]], pts, mid, r: rad, u, at: { [e[0]]: pts[0], [e[1]]: pts[n] }, laid: tilesRound(u, rad, [pts[0], pts[n]]), from: q.from, to: q.to };
    if (!onLine) return { ...w, parts: [w] };
    // where that edge crosses the arc (the arc as drawn, in straight bits)
    const Q = spot(x + TURN[i][0], z + TURN[i][1], y), d = [Q[0] - E[0], Q[1] - E[1]];
    for (let k = 0; k < n; k++) {
      const s = [pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]], o = [pts[k][0] - E[0], pts[k][1] - E[1]], c = across(d, s), f = across(o, d) / c;
      if (!c || f < 0 || f > 1 || across(o, s) / c <= 0) continue;
      const M = [pts[k][0] + s[0] * f, pts[k][1] + s[1] * f];
      return { ...w, parts: [{ ...w, pts: [...pts.slice(0, k + 1), M], at: { [e[0]]: pts[0], [i]: M } }, { ...w, tile: tiles[1], gain: gains[1], pts: [M, ...pts.slice(k + 1)], at: { [i]: M, [e[1]]: pts[n] } }] };
    }
    return null;
  };
  const round = (x, z, y) => { const q = partAt(x, z, y); if (!q) return null; if (q.bow === undefined) q.bow = bow(x, z, q); return q.bow; };
  // what the arc about point (X, Z) does to tile (x, z): takes off it, or gives it
  const part = (X, Z, y, x, z) => round(X, Z, y)?.parts.find((p) => (p.tile[0] === x && p.tile[1] === z) || (p.gain[0] === x && p.gain[1] === z));
  return { shift, corner, bends, round, part };
}

// ---------- rounded corners ----------
// Upright edges are rounded, where two whole walls meet: what the body bumps into stays the square corner, a hand's breadth off.
// A corner is judged by its own tiles only, so that both walls, and both chunks, come to the same radius
export const OUT = 0.5;
const IN = 0.5, WIDE_IN = 0.95, ARC = 7;
const same = (F, x, z, lo, hi) => F.look(x, z).find((t) => cm(t.lo) === lo && cm(t.hi) === hi);
const shut = (F, x, z, y0, y1) => !F.look(x, z).some((t) => t.lo < y1 - 0.02 && t.hi > y0 + 0.02);
const windowBy = (windows, px, pz, y0, y1) => windows.some((w) => w.y0 < y1 && w.y1 > y0 && Math.hypot(w.x + 0.5 - px, w.z + 0.5 - pz) < 0.9 + w.wide / 2 + WIDE_IN);
// how far up from lo the solid on side (dx, dz) of the tile goes, if it is whole: hi, or the edge of a deck
function wallTop(F, x, z, dx, dz, lo, hi) {
  // (a low edge is a step to climb, unless water stands at it: then it is the rim of a shallow pool)
  const me = same(F, x, z, lo, hi), least = me && me.wl > me.lo + 0.02 ? 0.3 : 0.45;
  let top = hi;
  for (const t of F.look(x + dx, z + dz)) { const a = cm(t.lo), b = cm(t.hi); if (b <= lo || a >= hi) continue; if (a <= lo + least) return null; top = Math.min(top, a); }
  return top;
}
// the corner of tile (x, z) towards (sx, sz), both sides solid: { r, top } or null
function hollow(F, O, windows, x, z, sx, sz, lo, hi) {
  if (!O.corner(x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), cm(lo + 0.2))) return null;
  const top = wallTop(F, x, z, sx, 0, lo, hi);
  if (top === null || top !== wallTop(F, x, z, 0, sz, lo, hi) || (top < hi && !shut(F, x + sx, z + sz, lo, top))) return null;
  if (windowBy(windows, x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), lo, top) || O.shift(x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), lo).moved) return null;
  // wider where both walls run on
  const on = (a, c, dx, dz) => same(F, x + a, z + c, lo, hi) && wallTop(F, x + a, z + c, dx, dz, lo, hi) === top;
  return { r: on(-sx, 0, 0, sz) && on(0, -sz, sx, 0) ? WIDE_IN : IN, top };
}
// the corner of the solid that juts out towards tile (x, z) from (sx, sz): is it whole from floor to ceiling, with level floor round it?
// Or it is the corner of a deck over a basin. -> how high it goes, or null (0 is a height)
function jut(F, O, windows, x, z, sx, sz, lo, hi) {
  if (!O.corner(x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), cm(lo + 0.2))) return null;
  if (hi - lo <= 1 || !same(F, x, z, lo, hi) || !same(F, x + sx, z, lo, hi) || !same(F, x, z + sz, lo, hi)) return null;
  const top = wallTop(F, x + sx, z, 0, sz, lo, hi);
  if (top === null || (top < hi && rails(F, x + sx, z + sz, F.look(x + sx, z + sz).find((t) => cm(t.lo) === top)))) return null;
  return shut(F, x + sx, z + sz, lo, top) && !O.shift(x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), lo).moved && !windowBy(windows, x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), lo, top) ? top : null;
}
// A quarter of a round upright from angle to angle round (cx, cz); out: 1 seen from outside, -1 from inside. (px, pz): the square
// corner it stands for. The joints of the two walls run on into it: they lie at whole tiles from that corner, so from either end
// it is the same piece of a tile to the first joint, and between those there is a whole number of tiles, a little wider or
// narrower than on the wall. The last tile counts from the far wall, being one with the tile there
function quarter(B, cx, cz, r, from, y0, y1, out, [px, pz], ao, ex) {
  const f = r * 3 - Math.floor(r * 3 + 1e-6), T = Math.max(1, Math.round((r * Math.PI * 3) / 2 - 2 * f)) + 2 * f, joint = (T - f) / T;
  const end = (t) => { const c = Math.round(Math.cos(t)), at = c ? cz : cx, to = c ? pz : px; return [at, Math.sign(to - at)]; }, [ua, wa] = end(from), [ub, wb] = end(from + Math.PI / 2);
  const point = (q) => { const t = from + (q / ARC) * (Math.PI / 2); return [Math.cos(t), Math.sin(t)]; };
  for (let k = 0; k < ARC; k++) {
    const A = point(k), Z = point(k + 1), cut = joint * ARC - k, stops = cut > 1e-6 && cut < 1 - 1e-6 ? [0, cut, 1] : [0, 1];
    for (let i = 0; i + 1 < stops.length; i++) {
      const last = k + (stops[i] + stops[i + 1]) / 2 > joint * ARC, p = [stops[i], stops[i + 1]].map((w) => { const v = (k + w) / ARC; return [A[0] + (Z[0] - A[0]) * w, A[1] + (Z[1] - A[1]) * w, last ? ub + wb * (T / 3) * (1 - v) : ua + wa * (T / 3) * v]; });
      const at = [[p[0], y0], [p[1], y0], [p[1], y1], [p[0], y1]].map(([[c, s, u], y]) => { const l = Math.hypot(c, s); return vert(B, [cx + c * r, y, cz + s * r], [out * c / l, 0, out * s / l], [u, y], KIND.wall, ao, ex); });
      if (out > 0) B.idx.push(at[0], at[3], at[2], at[0], at[2], at[1]); else B.idx.push(at[0], at[1], at[2], at[0], at[2], at[3]);
    }
  }
}
// the level piece between a square corner (px, pz) and the arc round (cx, cz), as triangles [[x, z] x 3]
const gusset = (px, pz, cx, cz, r, from) => Array.from({ length: ARC }, (_, k) => [[px, pz], ...[k, k + 1].map((q) => { const t = from + (q / ARC) * (Math.PI / 2); return [cx + Math.cos(t) * r, cz + Math.sin(t) * r]; })]);
const level = (B, tri, y, up, kind, ex = ZERO, ao = ZERO, uv = tri) => face(B, tri.map(([a, c]) => [a, y, c]), [0, up, 0], uv, kind, ao, ex);
// the angle a quarter begins at that lies towards (sx, sz) of its middle
const quadrant = (sx, sz) => (sx > 0 ? (sz > 0 ? 0 : 1.5) : sz > 0 ? 0.5 : 1) * Math.PI;

// ---------- one chunk ----------
export function meshChunk(F, cx, cz) {
  const I = indexOf(F), B = buffer(), G = buffer(), W = { pos: [], depth: [], idx: [] };
  const x0 = cx * CHUNK, z0 = cz * CHUNK, mine = I.chunks.get(keyOf(cx, cz)), windows = [];
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) windows.push(...(I.chunks.get(keyOf(cx + dx, cz + dz))?.windows ?? []));

  const O = outlines(F, windows);
  // shadows of column feet and heads, and skylight holes, by tile
  const under = new Map(), over = new Map();
  const mark = (map, x, z, y, ex) => map.set(`${x},${z},${cm(y)}`, ex);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
    const near = I.chunks.get(keyOf(cx + dx, cz + dz));
    if (!near) continue;
    for (const c of near.columns) {
      if (c.kind === 'hung') continue;
      if (c.kind === 'pit') { for (const [a, b] of discTiles(c.x, c.z, c.wide + 0.02)) { mark(under, a, b, c.top, [c.x, c.z, c.wide, 3]); if (c.open) mark(over, a, b, c.y0, [c.x, c.z, c.wide, 3]); } continue; }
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
  // the four points of a tile at height y, if any of them is moved
  const bentTile = (x, z, y) => { const p = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]].map(([a, c]) => { const v = O.shift(a, c, y); return [a + v.x, c + v.z, v.moved, a, c]; }); if (!p.some((q) => q[2])) return null;
    // (a tile with a corner pushed in is cut in two along the line from that corner)
    const half = (a, b, c) => (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]);
    return Math.min(half(p[0], p[1], p[2]), half(p[0], p[2], p[3])) >= Math.min(half(p[1], p[2], p[3]), half(p[1], p[3], p[0])) ? p : [p[1], p[2], p[3], p[0]];
  };
  const addFlat = (x, z, y, up, kind, ao, ex) => {
    const p = bentTile(x, z, y);
    if (p) { const e = 0.001, mx = x + 0.5, mz = z + 0.5; face(B, p.map(([a, c, moved]) => [moved ? a : a + Math.sign(a - mx) * LAP, y, moved ? c : c + Math.sign(c - mz) * LAP]), [0, up, 0], p.map((q) => [q[3] === x ? x + e : x + 1 - e, q[4] === z ? z + e : z + 1 - e]), kind, ao, ex); return; }
    cellsOf(flats, `${up}|${y}|${ao.join()}|${ex.join()}`, { y, up, kind, ao: [...ao], ex }).set((z - z0) * CHUNK + x - x0, true);
  };

  // the rails of a tile (all its storeys), asked of its neighbours too
  const railed = new Map(), railsOf = (x, z) => { const name = `${x},${z}`; let v = railed.get(name); if (!v) railed.set(name, v = F.look(x, z).flatMap((s) => tileRails(F, O, x, z, s))); return v; };

  // the corners of the tile (x, z) at height y that are rounded where slants end: those taken off it, and those across which it gets a bit
  const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];
  const bows = (x, z, y) => CORNERS.map(([a, c]) => { const w = O.part(x + a, z + c, y, x, z); return w ? { w, off: w.tile[0] === x && w.tile[1] === z } : null; });
  // what is left of a tile: its outline, [x, z, and the same two within the square tile, by which it is shaded]
  const left = (x, z, y, cuts) => CORNERS.flatMap(([a, c], n) => {
    const v = O.shift(x + a, z + c, y), e = 0.001, own = [a ? 1 - e : e, c ? 1 - e : e];
    if (!cuts[n]?.off) return [[x + a + (v.moved ? v.x : (2 * a - 1) * LAP), z + c + (v.moved ? v.z : (2 * c - 1) * LAP), x + own[0], z + own[1]]];
    const { w } = cuts[n], arc = arcFrom(w, n), pts = [CORNERS[(n + 3) % 4], CORNERS[(n + 1) % 4]], P = pts.map(([i, j]) => { const q = O.shift(x + i, z + j, y); return [x + i + q.x, z + j + q.z]; });
    const share = arc.map(([X, Z]) => { const d = [X - w.corner[0], Z - w.corner[1]], [p, q] = P.map((m) => [m[0] - w.corner[0], m[1] - w.corner[1]]), k = p[0] * q[1] - p[1] * q[0]; return [(d[0] * q[1] - d[1] * q[0]) / k, (p[0] * d[1] - p[1] * d[0]) / k]; });
    return arc.map(([X, Z], k) => [X, Z, ...[0, 1].map((i) => (i ? z : x) + Math.min(1 - e, Math.max(e, CORNERS[n][i] + share[k][0] * (pts[0][i] - CORNERS[n][i]) + share[k][1] * (pts[1][i] - CORNERS[n][i]))))]);
  });
  // the bits it gets, as triangles
  const gains = (cuts) => cuts.filter((q) => q && !q.off).map(({ w }) => ({ w, tris: w.pts.slice(1).map((p, k) => [w.corner, w.pts[k], p]) }));
  const roundFlat = (x, z, y, up, kind, ao, ex) => {
    const cuts = bows(x, z, y);
    if (cuts.some((q) => q?.off)) { const ring = left(x, z, y, cuts), m = CORNERS.map(([a, c]) => O.shift(x + a, z + c, y)).reduce((q, w) => [q[0] + w.x / 8, q[1] + w.z / 8], [x + 0.5, z + 0.5]); face(B, [[m[0], y, m[1]], ...ring.map(([a, c]) => [a, y, c]), [ring[0][0], y, ring[0][1]]], [0, up, 0], [[x + 0.5, z + 0.5], ...ring.map((q) => [q[2], q[3]]), [ring[0][2], ring[0][3]]], kind, ao, ex); } else addFlat(x, z, y, up, kind, ao, ex);
    // (under a wall that stands there it is as dark as at the foot of any)
    // (where the tile knows the arc, by how far it is from that, as the tile itself)
    const by = [ao[0] - (ao[0] & 255), ao[1], ao[2] & 16368, ao[3]], mid = [x + 0.5, z + 0.5];
    for (const { w, tris } of gains(cuts)) for (const t of tris) {
      if (Math.abs((up > 0 ? w.from : w.to) - y) > 0.02) level(B, t, y, up, kind); else if (ao.bow && ao.bow.corner[0] === w.corner[0] && ao.bow.corner[1] === w.corner[1]) level(B, t, y, up, kind, ex, by, [mid, mid, mid]); else level(B, t, y, up, kind, [...w.mid, 0, 4]);
    }
  };
  // The upright face of such an arc, y0 to y1. The joints of the two sides run on into it, with a whole number of tiles between them
  const bowWall = (w, y0, y1, ao, ex) => {
    const n = w.pts.length - 1, { a, b, da, db, T } = w.laid, joint = w.laid.joint * n;
    for (let k = 0; k < n; k++) {
      const stops = joint > k + 1e-4 && joint < k + 1 - 1e-4 ? [k, joint, k + 1] : [k, k + 1];
      for (let i = 0; i + 1 < stops.length; i++) {
        const last = (stops[i] + stops[i + 1]) / 2 > joint, p = [stops[i], stops[i + 1]].map((q) => { const f = q - k, X = w.pts[k][0] + (w.pts[k + 1][0] - w.pts[k][0]) * f, Z = w.pts[k][1] + (w.pts[k + 1][1] - w.pts[k][1]) * f, m = (q / n) * T, l = (w.air ? 1 : -1) / Math.hypot(w.mid[0] - X, w.mid[1] - Z); return { X, Z, u: (last ? b - db * (T - m) : a + da * m) / 3, n: [(w.mid[0] - X) * l, 0, (w.mid[1] - Z) * l] }; });
        const v = [[p[0], y0 - LAP], [p[1], y0 - LAP], [p[1], y1 + LAP], [p[0], y1 + LAP]].map(([q, y]) => vert(B, [q.X, y, q.Z], q.n, [q.u, y], KIND.wall, ao, ex)), out = -(p[1].Z - p[0].Z) * p[0].n[0] + (p[1].X - p[0].X) * p[0].n[2] > 0;
        if (out) B.idx.push(v[0], v[1], v[2], v[0], v[2], v[3]); else B.idx.push(v[0], v[2], v[1], v[0], v[3], v[2]);
      }
    }
  };

  // Can the tiles about the rounded corner at (x, z) be told of its arc? Each has room for one corner only, so not where another is
  // near, unless at the other end of a straight wall of its own (each tile then sees to the nearer); nor at a narrow
  // wedge, whose arc begins too far off. There the shadows go to the sharp corner
  const faces = (w, v) => !v.air && w.u.some((u) => (Math.abs(u[0]) > 0.999 || Math.abs(u[1]) > 0.999) && Math.abs(u[0] * (v.corner[1] - w.corner[1]) - u[1] * (v.corner[0] - w.corner[0])) < 0.01 && u[0] * (v.corner[0] - w.corner[0]) + u[1] * (v.corner[1] - w.corner[1]) > 0);
  const told = (x, z, h) => {
    const w = O.round(x, z, h);
    if (!w || w.air) return false;
    if (w.told === undefined) {
      w.told = w.u[0][0] * w.u[1][0] + w.u[0][1] * w.u[1][1] < 0.5;
      for (let c = -3; c <= 3 && w.told; c++) for (let a = -3; a <= 3 && w.told; a++) { const v = O.round(x + a, z + c, h); if (v && v !== w && Math.hypot(v.corner[0] - w.corner[0], v.corner[1] - w.corner[1]) < 2.5 && !faces(w, v)) w.told = false; }
    }
    return w.told;
  };
  // The shadow and the hollow plaster along a straightened wall go by the line the wall is drawn on, not by the squares the ground
  // is made of: those would leave a dark spot at every step of them. For the tile (x, z) with its face at height y, the wall being
  // looked for at height h: [bits, line, nose and ends, offset]: line 1-4 which way that wall looks (1, +1 to the east, +2 to the south),
  // or 5-8 one of SIDES for a straight wall,
  // offset where it lies: x and z, each with the sign of that way, add up to it there. At a corner there are two
  // walls: the second is packed in with the bits and the line, its offset from the middle of the tile, in halves. If the corner they
  // make is rounded, how far from it the arc begins (cm) goes with them, and `bow` of what comes back is that corner
  const beside = (x, z, h, bits, nose = 0) => {
    if (!bits) return [0, 0, nose, 0];
    let rest = null;
    const lines = [], seen = new Set(), end = (t) => Math.max(0, Math.min(31, Math.round(t * 4) + 16));
    for (let c = -1; c <= 2; c++) for (let a = -1; a <= 2; a++) {
      const X = x + a, Z = z + c, v = O.shift(X, Z, h);
      // where a slant runs into a straight wall in the middle of a tile's side, the rest of that side and the next are the straight wall's
      if (v.moved && Math.abs(v.x) + Math.abs(v.z) === 0.5 && !(v.x && v.z)) {
        const s = v.x ? 0 : 1, to = Math.sign(v.x || v.z), mid = [x + 0.5, z + 0.5], E = [X + v.x, Z + v.z], d = SIDES.findIndex((q) => q[1 - s] === Math.sign(mid[1 - s] - E[1 - s]));
        const on = (mid[s] - E[s]) * to;
        if (Math.abs(mid[1 - s] - E[1 - s]) === 0.5 && (on === 0 || on === 1) && !airAt(F, x - SIDES[d][0], z - SIDES[d][1], h)) {
          const run = s ? -SIDES[d][0] : SIDES[d][1], t = [-on * to * run, (2 - on) * to * run].sort((m, n) => m - n);
          rest = { line: 5 + d, mid: SIDES[d][0] * mid[0] + SIDES[d][1] * mid[1], off: SIDES[d][0] * E[0] + SIDES[d][1] * E[1], ends: end(t[0]) + 32 * end(t[1]), away: SIDES[d] };
        }
      }
      if (!v.moved || Math.abs(v.x) !== 0.25 || Math.abs(v.z) !== 0.25) continue;
      const open = (e) => airAt(F, Math.floor(X + Math.sign(v.x) * e), Math.floor(Z + Math.sign(v.z) * e), h), way = open(0.5) && !open(-0.5) ? 1 : open(-0.5) && !open(0.5) ? -1 : 0;
      // (of the two tiles that lie across the corner one is air and one rock; on a slant that is so every other time, else ask one on)
      const sx = Math.sign(v.x) * (way || (open(1.5) ? 1 : -1)), sz = Math.sign(v.z) * (way || (open(1.5) ? 1 : -1)), off = sx * (X + v.x) + sz * (Z + v.z), far = (sx * (x + 0.5) + sz * (z + 0.5) - off) / Math.SQRT2;
      if (far > 1.5 || far < -1.5) continue;
      // how far that wall goes, about here, from the middle of the tile (1 is a tile across): its points lie half apart or a
      // little more at an end, and where one is missing it ends, though another may go on in the same line behind a recess
      const along = (P, Q) => (sz * (P - x - 0.5) - sx * (Q - z - 0.5)) / 2, own = along(X + v.x, Z + v.z), line = `${sx},${sz},${off},${own}`;
      if (seen.has(line)) continue;
      const on = [];
      for (let q = -3; q <= 4; q++) for (let b = -3; b <= 4; b++) { const w = O.shift(x + b, z + q, h); if (w.moved && Math.abs(sx * (x + b + w.x) + sz * (z + q + w.z) - off) < 0.01) on.push(along(x + b + w.x, z + q + w.z)); }
      on.sort((m, n) => m - n);
      let from = own, to = own;
      for (const t of on) if (t > to && t - to < 0.8) to = t;
      for (const t of on.reverse()) if (t < from && from - t < 0.8) from = t;
      for (const t of on) if (t >= from && t <= to) seen.add(`${sx},${sz},${off},${t}`);
      const past = Math.max(0, from, -to) * Math.SQRT2, gap = Math.hypot(far, past);
      // (no air lies behind a wall)
      if (from === to || gap > 1.5 || (far < 0 && past < 0.1)) continue;
      lines.push({ sx, sz, mid: sx * (x + 0.5) + sz * (z + 0.5), off, from, to, along, gap, line: 1 + (sx > 0 ? 1 : 0) + (sz > 0 ? 2 : 0), ends: end(from) + 32 * end(to) });
    }
    lines.sort((m, n) => m.gap - n.gap);
    // (two slants, one from either end of a short straight wall: this tile lies before that, at the nearer end)
    if (lines.length > 1) for (let c = 0; c <= 1; c++) for (let a = 0; a <= 1; a++) {
      const X = x + a, Z = z + c, w = O.round(X, Z, h);
      if (!w || !told(X, Z, h) || Math.hypot(w.corner[0] - x - 0.5, w.corner[1] - z - 0.5) > 0.51) continue;
      const mine = lines.filter((q) => Math.abs(q.sx * w.corner[0] + q.sz * w.corner[1] - q.off) < 0.01);
      if (mine.length === 1) { lines.length = 0; lines.push(mine[0]); rest = null; }
    }
    if (lines.length === 1 && !rest) {
      // a tile that sees one of the walls of a rounded corner has to know the other, or it would go round a sharp end there
      const [q] = lines, mid = [x + 0.5, z + 0.5];
      let w = null, best = Infinity;
      for (let c = -1; c <= 2; c++) for (let a = -1; a <= 2; a++) {
        const v = O.round(x + a, z + c, h), gap = v ? Math.hypot(v.corner[0] - mid[0], v.corner[1] - mid[1]) : Infinity;
        if (gap < best && Math.abs(q.sx * v.corner[0] + q.sz * v.corner[1] - q.off) < 0.01 && told(x + a, z + c, h)) { best = gap; w = v; }
      }
      const u = w?.u.find((v) => Math.abs(q.sx * v[0] + q.sz * v[1]) > 0.1);
      if (u) {
        const out = Math.sign(u[1] * (w.mid[0] - w.corner[0]) - u[0] * (w.mid[1] - w.corner[1])), n = [-u[1] * out, u[0] * out].map(Math.round), even = !n[0] || !n[1];
        // (as far as it goes, up to 2 m)
        let long = even ? 0 : 2;
        while (long < 2 && !airAt(F, Math.floor(w.corner[0] + u[0] * (long + 0.25) - n[0] * 0.25), Math.floor(w.corner[1] + u[1] * (long + 0.25) - n[1] * 0.25), h)) long += 0.5;
        const t = [0, long].map((l) => (n[1] * (w.corner[0] + u[0] * l - mid[0]) - n[0] * (w.corner[1] + u[1] * l - mid[1])) / (even ? 1 : 2)).sort((m, k) => m - k);
        lines.push({ line: even ? 5 + SIDES.findIndex((d) => d[0] === n[0] && d[1] === n[1]) : 1 + (n[0] > 0 ? 1 : 0) + (n[1] > 0 ? 2 : 0), mid: n[0] * mid[0] + n[1] * mid[1], off: n[0] * w.corner[0] + n[1] * w.corner[1], ends: end(t[0]) + 32 * end(t[1]), away: n });
        // (the squares of rock behind it are that wall)
        for (let d = 0; d < 8; d++) { const X = x + AROUND[d][0] + 0.5 - w.corner[0], Z = z + AROUND[d][1] + 0.5 - w.corner[1], on = X * u[0] + Z * u[1], r = n[0] * X + n[1] * Z; if (on > 0 && on < long && r < 0 && r > -1) bits &= ~(1 << d); }
      }
    }
    if (!lines.length) return [bits, 0, nose, 0];
    if (lines.length === 1 && rest) { lines.push(rest); for (let d = 0; d < 8; d++) if (AROUND[d][0] * rest.away[0] + AROUND[d][1] * rest.away[1] < 0) bits &= ~(1 << d); }
    const [one, two] = lines;
    // what is left of the squares: rock that is not of this wall
    for (const { sx, sz, off, from, to, along } of lines.slice(0, 2).filter((q) => q.sx)) for (let d = 0; d < 8; d++) if (bits >> d & 1) { const X = x + AROUND[d][0] + 0.5, Z = z + AROUND[d][1] + 0.5, r = (sx * X + sz * Z - off) / Math.SQRT2, q = along(X, Z); if (r < 0.4 && q > from - 0.1 && q < to + 0.1) bits &= ~(1 << d); }
    let bow = null;
    const on = (q, [X, Z]) => Math.abs((q.sx ?? q.away[0]) * X + (q.sz ?? q.away[1]) * Z - q.off) < 0.01;
    if (two) for (let c = -1; c <= 2 && !bow; c++) for (let a = -1; a <= 2 && !bow; a++) { const w = O.round(x + a, z + c, h); if (w && told(x + a, z + c, h) && on(one, w.corner) && on(two, w.corner) && [0, 1].every((k) => { const p = w.pts[k ? w.pts.length - 1 : 0]; return on(one, p) || on(two, p); })) bow = w; }
    const cut = bow ? Math.round(Math.hypot(bow.pts[0][0] - bow.corner[0], bow.pts[0][1] - bow.corner[1]) * 100) : 0;
    const ao = [two ? bits + 256 * (two.line + 16 * (Math.round((two.off - two.mid) * 2) + 16)) : bits, one.line + (two ? 16 * two.ends : 0) + 16384 * cut, nose + 16 * one.ends, one.off];
    ao.bow = bow;
    return ao;
  };

  // may the corners round this span be rounded? (not beside steps and galleries)
  const plainAt = (x, z, lo, hi) => { const s = same(F, x, z, lo, hi); return s && s.k !== 3 && hi - lo > 0.9 && (s.k === 2 || !stepSides(F, x, z, s)); };
  const juts = (x, z, sx, sz, lo, hi) => {
    const top = jut(F, O, windows, x, z, sx, sz, lo, hi);
    if (top === null || !plainAt(x, z, lo, hi) || !plainAt(x + sx, z, lo, hi) || !plainAt(x, z + sz, lo, hi)) return null;
    const deck = top < hi && F.look(x + sx, z + sz).find((t) => cm(t.lo) === top);
    return deck && (deck.k === 3 || climbs(F, x + sx, z + sz, deck).length) ? null : top;
  };
  // Which corners of the tile (x, z) meet a jutting corner of the walls that is rounded: the shadow on its floor (up) or ceiling goes
  // round the arc there, not round the square corner. bits: the rock about it (AROUND); one bit for each corner in the order of its last four
  const arcsOf = (x, z, lo, hi, bits, up) => {
    let arcs = 0;
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = AROUND[4 + i], a = bits >> (sx > 0 ? 0 : 2) & 1, b = bits >> (sz > 0 ? 1 : 3) & 1, c = bits >> 4 + i & 1;
      if (a + b + c !== 1) continue;
      const top = a ? juts(x, z + sz, sx, -sz, lo, hi) : b ? juts(x + sx, z, -sx, sz, lo, hi) : juts(x, z, sx, sz, lo, hi);
      if (up ? top !== null : top === hi) arcs |= 1 << i;
    }
    return arcs;
  };
  // is this corner of a deck tile taken off?
  const lost = (x, z, sx, sz, y) => F.look(x + sx, z + sz).some((t) => t.lo < y - 0.3 && t.hi > y && juts(x + sx, z + sz, -sx, -sz, cm(t.lo), cm(t.hi)) === y);
  // The water darkens with its depth, which would end as if cut with a knife where one tile is deeper than the next. So where the
  // water about a tile (at the same level) is of another depth, the depth goes over from corner to corner. A corner is between the
  // mean and the deepest of the tiles that meet there (a mean alone leaves steps under water as white as they were), and every
  // tile that has it asks the same, across chunks too. -> null: all the same here; else the depth at any point of the tile
  const depthOf = (x, z, wl) => { const s = F.look(x, z).find((q) => !q.dive && q.wl > q.lo + 0.02 && cm(q.wl) === wl); return s ? cm(wl - cm(s.lo)) : null; };
  const sloped = (x, z, wl, depth) => {
    if (![-1, 0, 1].some((c) => [-1, 0, 1].some((a) => (depthOf(x + a, z + c, wl) ?? depth) !== depth))) return null;
    const at = (a, c) => { const n = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([i, k]) => depthOf(a + i, c + k, wl)).filter((v) => v !== null); return (n.reduce((q, v) => q + v, 0) / n.length + Math.max(...n)) / 2; };
    const D = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, c]) => { const v = O.shift(x + a, z + c, wl); return { d: at(x + a, z + c), x: x + a + v.x, z: z + c + v.z }; });
    return (X, Z) => {
      const own = D.find((q) => Math.abs(q.x - X) < 2 * LAP && Math.abs(q.z - Z) < 2 * LAP);   // (a corner, wherever it was moved to)
      if (own) return own.d;
      const u = Math.min(1, Math.max(0, X - x)), v = Math.min(1, Math.max(0, Z - z));
      return (D[0].d * (1 - u) + D[1].d * u) * (1 - v) + (D[3].d * (1 - u) + D[2].d * u) * v;
    };
  };

  for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
    for (const s of F.look(x, z)) {
      const lo = cm(s.lo), hi = cm(s.hi), wl = s.wl > s.lo + 0.02 && !(s.dive && s.wl >= s.hi) ? cm(s.wl) : null;   // (full up to its ceiling it has no surface)
      // wherever water touches a wall there is a band of mosaic: from one course under the pool's rim to one above it
      // (2: down in the way out all that is under water is of it, floor, steps and ceiling too)
      const rim = wl === null && !s.dive ? null : cm(Math.ceil((s.wl - 0.01) / 0.4) * 0.4), skin = rim === null ? ZERO : [rim, s.dive ? 2 : 1, 0, 0], bare = s.dive ? skin : ZERO;
      const up = s.k === 2 ? [] : fineSteps(F, B, x, z, s, bare);
      let low = 0, high = 0, nose = 0;
      for (let d = 0; d < 8; d++) {
        const X = x + AROUND[d][0], Z = z + AROUND[d][1], col = F.look(X, Z);
        if (!col.some((t) => t.lo <= s.lo + 0.2 && t.hi >= s.lo + 0.2)) low |= 1 << d;
        if (!col.some((t) => t.lo <= s.hi - 0.2 && t.hi >= s.hi - 0.2)) high |= 1 << d;
        if (d < 4 && col.some((t) => !t.ghost && s.lo - t.lo > 0.15 && s.lo - t.lo < STEP_DOWN + 0.01 && !(t.wl > t.lo + 0.02))) nose |= 1 << d;
      }
      const lit = (h, bits, up, n) => { const ao = beside(x, z, h, bits, n); ao[2] += 16384 * arcsOf(x, z, lo, hi, ao[0] & 255, up); return ao; };
      const foots = lit(lo + 0.1, low, true, nose), foot = `${x},${z},${lo}`, head = `${x},${z},${hi}`;
      const off = s.k === 3 || up.length || up.drawn ? [] : [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([sx, sz]) => lost(x, z, sx, sz, lo));
      if (off.includes(true)) {
        // the tile without the corners that are rounded off
        const e = 0.001, ring = [[-1, -1], [1, -1], [1, 1], [-1, 1]].flatMap(([sx, sz], n) => {
          const px = x + (sx > 0 ? 1 : 0), pz = z + (sz > 0 ? 1 : 0);
          if (!off[n]) { const v = O.shift(px, pz, lo); return [v.moved ? [px + v.x, pz + v.z] : [px + sx * LAP, pz + sz * LAP]]; }   // (moved with the walls, as every tile)
          const a = quadrant(sx, sz);
          return Array.from({ length: ARC + 1 }, (_, k) => { const t = a + (k / ARC) * (Math.PI / 2); return [px - sx * OUT + Math.cos(t) * OUT, pz - sz * OUT + Math.sin(t) * OUT]; });
        });
        face(B, [[x + 0.5, lo, z + 0.5], ...ring.map(([q, c]) => [q, lo, c]), [ring[0][0], lo, ring[0][1]]], [0, 1, 0], [[x + 0.5, z + 0.5], ...ring, ring[0]].map(([q, c]) => [Math.min(x + 1 - e, Math.max(x + e, q)), Math.min(z + 1 - e, Math.max(z + e, c))]), KIND.floor, foots, under.get(foot) ?? ZERO);
      } else roundFlat(x, z, lo, 1, KIND.floor, foots, under.get(foot) ?? bare);
      const falls = over.has(head) ? -1 : soffit(F, x, z, s);
      if (falls < 0) roundFlat(x, z, hi, -1, KIND.ceiling, lit(hi - 0.1, high, false, 0), over.get(head) ?? bare); else slope(F, B, O, x, z, hi, falls, bare, over);

      const seen = [], round = plainAt(x, z, lo, hi), topOf = (h) => (Math.abs(h - hi) < 0.02 ? hi : h - lo <= 0.45 && h < hi - 0.05 ? LIP + h + 0.22 : -NONE);
      // the arcs where slants end, seen from this tile: from the one within the angle, or if that is rock from the one across
      for (const [n, [a, c]] of CORNERS.entries()) for (const h of new Set([lo + 0.1, ...O.bends(x + a, z + c).filter((q) => q >= lo && q < hi - 0.1).map((q) => q + 0.1)])) {
        const w = O.round(x + a, z + c, h), mine = w && (w.air ? w.tile : w.gain).every((v, k) => v === (k ? z : x));
        if (!mine || (seen[n] ??= new Set()).has(w)) continue;
        seen[n].add(w);
        const ya = Math.max(lo, w.from), yb = Math.min(hi, w.to);
        // (its shadows are those of the walls it joins: none where theirs have run out)
        const foot = ya - lo < 0.75 ? lo : NONE, head = Math.abs(ya - lo) < 0.02 && yb < hi - 0.02 ? topOf(yb) : hi - yb < 0.9 ? hi : -NONE, out = uneven(F, x + a, z + c, ya, yb, foot, head);
        bowWall(w, ya, yb, [out & 1 ? NONE : foot, out & 2 ? -NONE : head, NONE, NONE], skin);
      }
      if (round) for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
        const px = x + (sx > 0 ? 1 : 0), pz = z + (sz > 0 ? 1 : 0); const ex = skin;
        const h = hollow(F, O, windows, x, z, sx, sz, lo, hi);
        if (h) {
          const X = px - sx * h.r, Z = pz - sz * h.r, a = quadrant(sx, sz);
          quarter(B, X, Z, h.r, a, lo - LAP, h.top + LAP, -1, [px, pz], [lo, topOf(h.top), NONE, NONE], ex);
          if (h.top < hi) for (const t of gusset(px, pz, X, Z, h.r, a)) level(B, t, h.top, 1, KIND.floor);
          continue;
        }
        const high = juts(x, z, sx, sz, lo, hi);
        if (high !== null) {
          const X = px + sx * OUT, Z = pz + sz * OUT, a = quadrant(-sx, -sz);
          quarter(B, X, Z, OUT, a, lo - LAP, high + (high === hi ? LAP : 0), 1, [px, pz], [lo, topOf(high), NONE, NONE], ex);
          // (what it adds to the floor and the ceiling lies in the square of the rock: shaded from there, with the shadow of a column too)
          const own = `${x + sx},${z + sz}`, e = 0.001, i = sx < 0 ? (sz < 0 ? 0 : 3) : sz < 0 ? 1 : 2, ao = [0, 0, 16384 << i, 0];
          for (const t of gusset(px, pz, X, Z, OUT, a)) {
            const uv = t.map(([q, c]) => [sx > 0 ? Math.max(px + e, q) : Math.min(px - e, q), sz > 0 ? Math.max(pz + e, c) : Math.min(pz - e, c)]);
            level(B, t, lo, 1, KIND.floor, under.get(`${own},${lo}`), ao, uv); if (high === hi) level(B, t, hi, -1, KIND.ceiling, over.get(`${own},${hi}`), ao, uv);
            if (wl !== null) { const base = W.pos.length / 3; for (const [q, c] of t) { W.pos.push(q, wl, c); W.depth.push(cm(wl - lo)); } W.idx.push(base, base + 1, base + 2); }
          }
          // (that bit of ceiling is level: where the underside of a flight comes down beside it, what is left between them is closed)
          if (high === hi) for (const [i, k] of [[0, sz], [sx, 0]]) {
            const t = same(F, x + i, z + k, lo, hi), d = t && !over.has(`${x + i},${z + k},${hi}`) ? soffit(F, x + i, z + k, t) : -1;
            if (d < 0 || SIDES[d][0] !== i || SIDES[d][1] !== k) continue;
            const q = [px + i * OUT, pz + k * OUT];
            face(B, [[px, hi, pz], [q[0], hi, q[1]], [q[0], hi - 0.4 * OUT, q[1]]], [i ? 0 : sx, 0, k ? 0 : sz], [[i ? px : pz, hi], [i ? q[0] : q[1], hi], [i ? q[0] : q[1], hi - 0.4 * OUT]], KIND.wall, [lo, topOf(hi), NONE, NONE], ex);
          }
        }
      }

      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDES[d], open = F.look(x + dx, z + dz);
        const axis = dx ? 0 : 1, c = dx ? x + (dx > 0 ? 1 : 0) : z + (dz > 0 ? 1 : 0), a = dx ? z : x, look = -(dx || dz);
        // what a rounded corner takes off this wall at its end towards e (-1, 1 along it)
        const cut = (e, ya, yb) => {
          if (!round || ya !== lo) return 0;
          const h = hollow(F, O, windows, x, z, dx || e, dz || e, lo, hi);
          if (h) return h.top === yb ? h.r : 0;
          const X = x + (dx ? 0 : e), Z = z + (dz ? 0 : e);   // from there the solid beside this wall is seen to end
          return juts(X, Z, dx || -e, dz || -e, lo, hi) === yb ? OUT : 0;
        };
        // the parts of this span the neighbour has no air beside
        let y = lo;
        const put = (ya, yb) => {
          if (yb - ya < 0.015 || (d === falls && ya > hi - 0.42)) return;   // (behind the slope of a flight's underside nobody sees it)
          const side = (n) => { const X = dx ? c : a + n, Z = dx ? a + n : c; return [ya, ...O.bends(X, Z).filter((h) => h > ya + 0.001 && h < yb - 0.001), yb].map((h) => { const v = O.shift(X, Z, h), w = O.round(X, Z, h)?.at[(dx ? 1 : 0) + (n ? 2 : 0)]; return { x: w ? w[0] : X + v.x, z: w ? w[1] : Z + v.z, y: h, v, n, w }; }); };
          const left = side(0), right = side(1), ends = [...left, ...right];
          if (ends.some((q) => q.v.moved || q.w)) {
            // a piece of a slanting wall. It is lit as the whole line is, and its tiles run on along it
            const nx = dx ? look : 0, nz = dx ? 0 : look, l0 = Math.hypot(right[0].x - left[0].x, right[0].z - left[0].z) || 1;
            const own = [(right[0].x - left[0].x) / l0, (right[0].z - left[0].z) / l0], turn = Math.round(Math.atan2(own[1], own[0]) / (Math.PI / 4)) * (Math.PI / 4), whole = Math.abs(Math.cos(turn) * own[0] + Math.sin(turn) * own[1]) > 0.9998, way = whole ? [Math.cos(turn), Math.sin(turn)] : own, along = way[0] < -0.001 || (way[0] < 0.001 && way[1] < 0) ? [-way[0], -way[1]] : way;
            // (its shadows run out as those of a straight wall do, towards an end where the places about that corner are of another height)
            const at = (q) => q.x * along[0] + q.z * along[1], foot = ya - lo < 0.75 ? lo : NONE, head = Math.abs(ya - lo) < 0.02 && yb < hi - 0.02 ? topOf(yb) : hi - yb < 0.9 ? hi : -NONE;
            const other = (n) => uneven(F, dx ? c : a + n, dx ? a + n : c, ya, yb, foot, head);
            const [p0, p1] = [at(left[0]), at(right[0])], ends = p0 < p1 ? other(0) | (other(1) << 2) : other(1) | (other(0) << 2), ao = [foot, head, Math.min(p0, p1), Math.max(p0, p1)], ex = [skin[0], skin[1], ends, 0.4 * Math.min(0.95, l0)];
            const put1 = (q) => {
              let m = [own[1], -own[0]];
              if (m[0] * nx + m[1] * nz < 0) m = [-m[0], -m[1]];
              if (m[0] * nx + m[1] * nz < 0.05) m = [nx, nz];
              const y = q.y + (q.y === ya ? -LAP : q.y === yb ? LAP : 0);
              return vert(B, [q.x, y, q.z], [m[0], 0, m[1]], [q.x * along[0] + q.z * along[1], y], KIND.wall, ao, ex);
            };
            const l = left.map(put1), w = right.map(put1), out = -(right[0].z - left[0].z) * nx + (right[0].x - left[0].x) * nz > 0;   // winding by the side it looks to
            for (let i = 0, k = 0; i + 1 < l.length || k + 1 < w.length;) {
              const up = k + 1 >= w.length || (i + 1 < l.length && left[i + 1].y <= right[k + 1].y), t = up ? [l[i], w[k], l[i + 1]] : [l[i], w[k], w[k + 1]];
              if (up) i++; else k++;
              B.idx.push(t[0], t[out ? 1 : 2], t[out ? 2 : 1]);
            }
            return;
          }
          const riser = yb - ya <= 0.45 && yb < hi - 0.05 && Math.abs(ya - lo) < 0.02 && !open.some((t) => Math.abs(cm(t.lo) - yb) < 0.02 && climbs(F, x + dx, z + dz, t).some((q) => (q & 1) !== (d & 1)));   // (not the side of a flight: that is one face from its foot to its head)
          // a short riser is dark under the lip of the step above
          // (a wall that begins a little above the floor, or ends a little under the ceiling, still has some of their shadow)
          const bot = ya - lo < 0.75 ? lo : NONE, top = riser ? LIP + yb + 0.22 : hi - yb < 0.9 ? hi : -NONE;
          const shutBy = (e) => yb - ya > 0.5 && !F.look(x + (dz ? e : 0), z + (dx ? e : 0)).some((t) => t.lo < yb - 0.05 && t.hi > ya + 0.05), E = [-1, 1].map((e) => edgeOf(F, x, z, s, d, e));
          if (E[0].slant && !riser && !cut(-1, ya, yb) && !cut(1, ya, yb)) {
            const p = (n, h) => (axis === 0 ? [c, h, a + n] : [a + n, h, c]), nor = axis === 0 ? [look, 0, 0] : [0, 0, look];
            const foot = E.map((q) => (bot > NONE ? q.foot : NONE)), head = E.map((q) => (top < -NONE ? q.top : -NONE));
            const ends = [-1, 1].reduce((n, e, k) => n | (runsOut(F, x, z, d, e, ya, yb, foot[k], head[k]) << (2 * k)) | (shutBy(e) ? 16 << k : 0), 0), ex = [skin[0], skin[1], ends, 0.38];
            const at = [[-LAP, ya - LAP], [1 + LAP, ya - LAP], [1 + LAP, yb + LAP], [-LAP, yb + LAP]].map(([n, h]) => vert(B, p(n, h), nor, [a + n, h], KIND.wall, [foot[n > 0.5 ? 1 : 0], head[n > 0.5 ? 1 : 0], a, a + 1], ex));
            if ((axis === 0) === (look > 0)) B.idx.push(at[0], at[2], at[1], at[0], at[3], at[2]); else B.idx.push(at[0], at[1], at[2], at[0], at[2], at[3]);
            return;
          }
          // it is dark in a corner. One that is there on a part of the height only, above a floor beside it or under a ceiling, is none:
          // its shadow would break off
          const cl = cut(-1, ya, yb), cr = cut(1, ya, yb);
          cellsOf(walls, `${d}|${c}|${ya}|${yb}|${bot}|${top}|${skin.join()}`, { d, axis, c, y0: ya, y1: yb, look, bot, top, ex: skin }).set(a, [!cl && shutBy(-1), !cr && shutBy(1), cl, cr]);
        };
        for (const t of open) {
          const ta = cm(t.lo), tb = cm(t.hi);
          if (tb <= y || ta >= hi) continue;
          if (ta > y) put(y, ta);
          y = Math.max(y, tb);
        }
        if (hi > y) put(y, hi);

        const g = railsOf(x, z).find((q) => q.d === d && q.lo === lo);
        if (g) { const two = [0, 1].map((k) => joinRail(railsOf, g, k)); railPiece(B, g, two.map((q) => q.e), two.map((q) => q.y), two.map((q) => q.mate)); }

      }

      if (wl !== null) {
        const depth = cm(wl - lo);
        const p = bentTile(x, z, wl);
        if (s.dive && !p) {
          // over the steps that lead down into it the depth goes evenly from one to the next, and one sees some way down
          const at = (a, c) => { let n = 0, sum = 0; for (const [i, k] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) { const t = F.look(a + i, c + k).find((q) => q.dive && q.hi > q.wl); if (t) { n++; sum += t.wl - t.lo; } } return 0.3 + Math.max(0, sum / n - 0.5) * 0.4; };
          waterQuad(W, x, z, x + 1, z + 1, wl, 0); W.depth.splice(-4, 4, at(x, z), at(x + 1, z), at(x + 1, z + 1), at(x, z + 1));
          continue;
        }
        const slope = s.dive ? null : sloped(x, z, wl, depth), deep = (a, c) => (slope ? slope(a, c) : depth);
        const cuts = s.dive ? [] : bows(x, z, wl), poly = (list) => { const base = W.pos.length / 3; for (const [a, c] of list) { W.pos.push(a, wl, c); W.depth.push(deep(a, c)); } for (let k = 1; k + 1 < list.length; k++) { const [i, j] = [list[k], list[k + 1]], up = (i[0] - list[0][0]) * (j[1] - list[0][1]) - (i[1] - list[0][1]) * (j[0] - list[0][0]) > 0; W.idx.push(base, base + (up ? k + 1 : k), base + (up ? k : k + 1)); } };
        for (const { tris } of gains(cuts)) tris.forEach(poly);
        if (cuts.some((q) => q?.off)) { const ring = left(x, z, wl, cuts); poly([[x + 0.5, z + 0.5], ...ring, ring[0]]); continue; }
        if (p) { const base = W.pos.length / 3; for (const [a, c] of p) { W.pos.push(a, wl, c); W.depth.push(deep(a, c)); } W.idx.push(base, base + 2, base + 1, base, base + 3, base + 2); } else if (slope) { waterQuad(W, x, z, x + 1, z + 1, wl, 0); W.depth.splice(-4, 4, slope(x, z), slope(x + 1, z), slope(x + 1, z + 1), slope(x, z + 1)); } else cellsOf(wet, `${wl}|${depth}`, { y: wl, depth }).set((z - z0) * CHUNK + x - x0, true);
      }
    }
  }

  // runs of neighbouring tiles along an edge
  const runs = (cells, fn) => {
    const at = [...cells.keys()].sort((p, q) => p - q);
    for (let i = 0, j = 1; i < at.length; j++) if (j >= at.length || at[j] !== at[j - 1] + 1) { fn(at[i], at[j - 1] + 1, cells.get(at[i]), cells.get(at[j - 1])); i = j; }
  };
  for (const g of walls.values()) runs(g.cells, (a0, a1, first, lastBits) => {
    // bits: 1, 4 the floor's shadow runs out and 2, 8 the ceiling's, at either end; 16, 32 a corner there
    const lip = g.top > LIP / 2, here = g.look > 0 ? g.c : g.c - 1, bent = (a) => [O.shift, O.round].some((ask) => { const v = ask(g.axis === 0 ? g.c : a, g.axis === 0 ? a : g.c, cm((g.y0 + g.y1) / 2)); return v && v.moved !== false; });
    const goes = (a, e) => { const [x, z] = g.axis === 0 ? [here, a] : [a, here], n = runsOut(F, x, z, g.d, e, g.y0, g.y1, g.bot, lip ? -NONE : g.top); if (!lip) return n;
      // (the shadow under the lip of a step, where the wall beside goes on higher or is the side of a flight)
      const X = x + (g.axis ? e : 0), Z = z + (g.axis ? 0 : e), P = X + SIDES[g.d][0], Q = Z + SIDES[g.d][1], on = F.look(P, Q).find((t) => t.lo < g.y1 + 0.1 && t.hi > g.y1 + 0.1);
      return airAt(F, X, Z, g.y1 + 0.1) && (!on || (Math.abs(on.lo - g.y1) < 0.05 && climbs(F, P, Q, on).some((q) => (q & 1) !== (g.d & 1)))) ? n | 2 : n;
    };
    const ends = (first[2] || bent(a0) ? 0 : goes(a0, -1)) | (lastBits[3] || bent(a1) ? 0 : goes(a1 - 1, 1) << 2) | (first[0] ? 16 : 0) | (lastBits[1] ? 32 : 0);
    wall(B, g.axis, g.c, a0 + (first[2] || -LAP), a1 - (lastBits[3] || -LAP), g.y0 - LAP, g.y1 + LAP, g.look, KIND.wall, [g.bot, g.top, a0, a1], [g.ex[0], g.ex[1], ends, 0.4 * Math.min(0.95, a1 - a0 - first[2] - lastBits[3])]);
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

  for (const q of F.slides ?? []) if (Math.floor(q.x / CHUNK) * CHUNK === x0 && Math.floor(q.z / CHUNK) * CHUNK === z0) slide(B, q);
  for (const q of F.ladders ?? []) if (Math.floor(q.x / CHUNK) * CHUNK === x0 && Math.floor(q.z / CHUNK) * CHUNK === z0) ladder(B, q);
  for (const q of F.arches ?? []) if (Math.floor(q.x / CHUNK) * CHUNK === x0 && Math.floor(q.z / CHUNK) * CHUNK === z0) arch(B, q);
  // what a patch, or a style of open space, draws itself: turned and put where the patch is. A normal for the whole face, or one for each point
  for (const q of F.patches ?? []) if ((SPACES[q.name] ?? STYLES[q.name])?.dress && Math.floor(q.x / CHUNK) === cx && Math.floor(q.z / CHUNK) === cz) {
    const T = turner(q, q.X, q.Z, q.turn), at = ([x, y, z]) => { const [a, c] = T.point(x, z); return [a, y + q.Y, c]; }, to = ([x, y, z]) => { const [a, c] = T.way(x, z); return [a, y, c]; };
    (SPACES[q.name] ?? STYLES[q.name]).dress((p, n, uvs, kind, ao = FREE, ex = ZERO) => {
      const each = Array.isArray(n[0]), first = B.pos.length / 3;
      face(B, p.map(at), to(each ? n[0] : n), uvs, kind, kind === KIND.floor || kind === KIND.ceiling ? ZERO : ao, ex);
      if (each) n.forEach((m, k) => B.nor.splice((first + k) * 3, 3, ...to(m)));
    }, q.args, KIND);
  }
  if (mine) {
    for (const c of mine.columns) if (c.kind === 'pit') pit(B, W, c); else column(F, B, c);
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
    const B = buffer(), { x, z } = m.out ?? m, col = F.look(x, z);
    const s = col[0] ?? { lo: m.y, hi: m.y + 19 }, y = m.out ? cm(m.out.y) : cm(s.lo), top = cm(s.hi);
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
      // an empty shaft, and from its sky a great white funnel that lets the daylight down
      const { r: wide, mouth, y: low } = funnelOf(s), neck = low + 1.2, ao = [NONE, top, NONE, NONE];
      turned(B, x, z, [[mouth, low], [mouth, neck], [wide, top]], 1, KIND.round, ao, 48);
      turned(B, x, z, [[mouth - 0.14, low], [mouth - 0.14, neck], [wide - 0.14, top]], -1, KIND.tube, [low - 2 * (top - low), top, NONE, NONE], 48);
      disc(B, x, z, mouth - 0.14, mouth, low, -1, KIND.trim, 48);
    } else if (n === 2) {
      // a ring of slim columns under a ring beam
      const h = Math.min(top, y + 17);
      for (const [a, c] of m.ring ?? []) {
        turned(B, x + a, z + c, [[0.36, y], [0.36, y + 0.16]], 1, KIND.trim, FREE, 20);
        disc(B, x + a, z + c, 0.26, 0.36, y + 0.16, 1, KIND.trim, 20);
        turned(B, x + a, z + c, [[0.26, y], [0.26, h - 0.5]], 1, KIND.round, [y, h - 0.5, NONE, NONE], 20);
      }
      turned(B, x, z, [[3.75, h - 0.5], [3.75, h]], 1, KIND.round, FREE, 40);
      turned(B, x, z, [[3.05, h - 0.5], [3.05, h]], -1, KIND.round, FREE, 40);
      disc(B, x, z, 3.05, 3.75, h - 0.5, -1, KIND.round, 40);
      disc(B, x, z, 3.05, 3.75, h, 1, KIND.round, 40);
    } else if (m.out) {
      // the way out under water: one great window in the wall at its end, let deep into it as all of them are
      const { ux, uz } = m.out;
      window_(B, { x, z, dx: ux, dz: uz, wide: 3.3, y0: y + 0.3, y1: y + 4.8, shape: 'capsule' }, buffer());
    } else {
      // where there was no room for that: a glowing doorway, facing where the line comes from
      const alongX = m.across === 0;
      const put = (a0, a1, ya, yb, d, kind) => (alongX ? box(B, x + 0.5 - d, ya, z + 0.5 + a0, x + 0.5 + d, yb, z + 0.5 + a1, kind) : box(B, x + 0.5 + a0, ya, z + 0.5 - d, x + 0.5 + a1, yb, z + 0.5 + d, kind));
      put(-2.05, -1.45, y, y + 4.2, 0.3, KIND.trim);
      put(1.45, 2.05, y, y + 4.2, 0.3, KIND.trim);
      put(-2.05, 2.05, y + 4.2, y + 4.9, 0.3, KIND.trim);
      for (const side of [1, -1]) {
        const axis = alongX ? 0 : 1, c = (alongX ? x : z) + 0.5 + side * 0.02, mid = (alongX ? z : x) + 0.5;
        wall(B, axis, c, mid - 1.45, mid + 1.45, y + 0.02, y + 4.2, side, KIND.door);
      }
    }
    return pack(B);
  });
}
