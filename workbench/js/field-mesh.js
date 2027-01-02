// STAGE 4, showing (docs/project-rules.md〈模組邊界〉). Reads the finished ground and draws, lights or stops the body by it. No shape is worked out here or
// borrowed from another file of this stage: straightened walls, rounded corners, pits and pool rims belong in the ground (js/, called by js/field.js).
// js/field.js world -> geometry, one 16 x 16 m chunk of columns (whole height) at a time. Pure: no THREE, no DOM.
// A face is drawn exactly where air meets solid, so what is seen and what stops a body cannot disagree. Dressing (columns,
// railings, windows, lamps) is added on top and never lies in the same plane as another face looking the same way.
//
// Every vertex carries: pos, nor, uv (metres), kind, ao (vec4) and ex (vec4).
//   flat faces (floor, ceiling): ao = [wall bits (8), then a second line (4) and its offset (5), line (4), the ends of the second (10) and how much is rounded off between the two (6), stair nose bits (4), ends (10) and rounded corners (8, see `arcsOf`), offset] (see `beside`); ex = [cx, cz, r, shape]
//     shape 1 soft shadow of a round column, 2 of a square one, 3 a round hole (skylight), 4 the piece outside the arc of a slant: as dark as
//     the tiles beside it are where they touch the wall
//   upright faces: ao = [floor y the face stands on, ceiling y it runs into, corner a, corner b] (NONE where there is none)

import { COLOURS } from '/v1js/field-ride.js';
import { HALF, funnelOf } from '/v1js/field-size.js';
import { SIGN_W, EXIT_W, SIGN_H } from '/v1js/field-size.js';
import { SPACES } from '/v1js/spaces/index.js';
import { STYLES } from '/v1js/styles/index.js';
import { turner } from '/v1js/field-turn.js';
import { SIDES, airAt, spanNear, climbs, stepSides, solidAt, soffit } from '/v1js/field-flights.js';
import { RAIL_IN, tileRails, joinRail } from '/v1js/field-rails.js';
import { CORNERS, ARC, JUTS, arcFrom, quadrant, uneven } from '/v1js/field-shape.js';
import { markOf } from '/v1js/field-areas.js';
export const CHUNK = 16;
export const KIND = { floor: 0, ceiling: 1, wall: 2, round: 3, paint: 4, pane: 5, lamp: 6, trim: 7, door: 8, sphere: 9, tube: 10, step: 11, slide: 12 };
export const NONE = -10000;
const HEAD = 1.9, STEP_UP = 0.45, STEP_DOWN = 0.7;
const LIP = 20000;   // added to the height of a wall's top where that is the lip of a step: dark under it, but without the cove of a ceiling
const LAP = 0.004;   // LAP: faces reach a little past their edge, or light shows through the seams
// 0:+x 1:+z 2:-x 3:-z, then the diagonals
const AROUND = [...SIDES, [1, 1], [-1, 1], [-1, -1], [1, -1]];

const cm = (v) => Math.round(v * 100) / 100;
const mod = (a, b) => ((a % b) + b) % b;

// ---------- buffers ----------
function buffer() { return { pos: [], nor: [], uv: [], kind: [], ao: [], ex: [], skin: [], now: [0, 0, 0], idx: [] }; }
// What is put in from here on is made so: [number of a look (js/field-looks.js), the height its walls are divided from, part]. part: 1 the edge of an
// upper floor, 2 a column, 3 plain white
function made(B, skin, part = skin[2] ?? 0) { fill(B); B.now = [skin[0], skin[1], part]; }
function fill(B) { for (let n = B.skin.length / 3, all = B.pos.length / 3; n < all; n++) B.skin.push(...B.now); }
// (the same of a water's surface: only the look counts)
function flows(W, look) { for (let n = W.look.length, all = W.pos.length / 3; n < all; n++) W.look.push(W.now); W.now = look; }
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

// surface of revolution round (x, z), full or partial arc [a0, a1]: profile [[r, y], ...] from the bottom up; out = 1 outside, -1 inside
function arcTurned(B, x, z, profile, a0, a1, out, kind, ao, sides = 24, ex = ZERO) {
  const span = a1 - a0, around = Math.max(1, Math.round(span * profile[0][0] * 3)) / 3;   // whole tiles round the arc
  const rows = profile.map(([r, y], k) => {
    const [ra, ya] = profile[Math.max(0, k - 1)], [rb, yb] = profile[Math.min(profile.length - 1, k + 1)];
    const l = Math.hypot(rb - ra, yb - ya) || 1, nr = (yb - ya) / l, ny = -(rb - ra) / l;
    let v = 0;
    for (let q = 1; q <= k; q++) v += Math.hypot(profile[q][0] - profile[q - 1][0], profile[q][1] - profile[q - 1][1]);
    const row = [];
    for (let i = 0; i <= sides; i++) {
      const a = a0 + (i / sides) * span, c = Math.cos(a), s = Math.sin(a);
      row.push(vert(B, [x + c * r, y, z + s * r], [out * c * nr, out * ny, out * s * nr], [(i / sides) * around, profile[0][1] + v], kind, ao, ex));
    }
    return row;
  });
  for (let k = 0; k + 1 < rows.length; k++) for (let i = 0; i < sides; i++) {
    const a = rows[k][i], b = rows[k][i + 1], c = rows[k + 1][i + 1], d = rows[k + 1][i];
    if (out > 0) B.idx.push(a, d, c, a, c, b); else B.idx.push(a, b, c, a, c, d);
  }
}

function turned(B, x, z, profile, out, kind, ao, sides = 24, ex = ZERO) {
  arcTurned(B, x, z, profile, 0, Math.PI * 2, out, kind, ao, sides, ex);
}

// a disc or ring (full or partial arc [a0, a1]) at height y
function arcDisc(B, x, z, r0, r1, y, a0, a1, up, kind, sides = 24, ao = ZERO, ex = ZERO) {
  const span = a1 - a0;
  for (let i = 0; i < sides; i++) {
    const a = a0 + (i / sides) * span, b = a0 + ((i + 1) / sides) * span;
    const p = (r, t) => [x + Math.cos(t) * r, y, z + Math.sin(t) * r];
    const pts = r0 > 0 ? [p(r0, a), p(r1, a), p(r1, b), p(r0, b)] : [p(0, 0), p(r1, a), p(r1, b)];
    face(B, pts, [0, up, 0], pts.map((q) => [q[0], q[2]]), kind, ao, ex);
  }
}

function disc(B, x, z, r0, r1, y, up, kind, sides = 24, ao = ZERO, ex = ZERO) {
  arcDisc(B, x, z, r0, r1, y, 0, Math.PI * 2, up, kind, sides, ao, ex);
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
  return r >= 0.6 ? { x: l.x, z: l.z, r: cm(r), y, power: l.power, ...(l.hall ? { hall: l.hall } : {}), ...(l.bright ? { bright: l.bright } : {}) } : null;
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
    if (l.kind === 'sky' || l.noMesh) continue;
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
const STEPS = 3;   // to the eye each step is three, a third of a metre deep: one tile
// All three look alike: the first is a piece of the floor and its riser a piece of the wall behind it, the others are built here, and
// each has the shadow of the walls beside it and a darker edge. shade: what the floor of this tile has beside it (shadeOn)
// -> the sides it climbs to (climbs()), and .sides: those it has steps up to (stepSides()), or null
function fineSteps(F, B, x, z, s, ex, shade) {
  const dirs = climbs(F, x, z, s), shape = stepSides(F, x, z, s), lo = cm(s.lo), h = 0.4 / STEPS;
  dirs.sides = shape;
  if (!shape) return dirs;
  // (without the step up itself, which is only behind the last of them, and the corners at its ends)
  const own = shade(), up = shape.reduce((n, d) => n | 1 << d | [0, 1, 2, 3].reduce((q, i) => q | ((i === 0 || i === 3 ? 0 : 2) === d || (i < 2 ? 1 : 3) === d ? 16 << i : 0), 0), 0);
  const tread = (x0, z0, x1, z1, y, fronts) => {
    const e = 0.001, ao = [own[0] - (own[0] & up), own[1], own[2] - (own[2] & 15) + fronts, own[3]];
    face(B, [[x0, y, z0], [x1, y, z0], [x1, y, z1], [x0, y, z1]], [0, 1, 0], [[x0 + e, z0 + e], [x1 - e, z0 + e], [x1 - e, z1 - e], [x0 + e, z1 - e]], KIND.step, ao, ex);
  };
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
      tread(bx[0], bx[1], bx[2], bx[3], y1, 1 << (d + 2) % 4);
      const skip = ['y0', 'y1', 'x0', 'x1', 'z0', 'z1'].filter((f) => f !== front && !(f === (ax === 0 ? 'z0' : 'x0') && !l) && !(f === (ax === 0 ? 'z1' : 'x1') && !r)).join();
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
      box(B, X0, y0, Z0, X1, y1, Z1, KIND.step, ['y0', 'y1', ...open.filter(([, o]) => !o).map(([f]) => f)].join(), ex);
      tread(X0, Z0, X1, Z1, y1, open.reduce((n, [f, o]) => n | (o ? { x1: 1, z1: 2, x0: 4, z0: 8 }[f] : 0), 0));
      if (i === 0 && !covered(i, j, k, -1, 0)) side(0, X0, Z0, Z1, y0, y1, -1);
      if (i === 2 && !covered(i, j, k, 1, 0)) side(0, X1, Z0, Z1, y0, y1, 1);
      if (j === 0 && !covered(i, j, k, 0, -1)) side(1, Z0, X0, X1, y0, y1, -1);
      if (j === 2 && !covered(i, j, k, 0, 1)) side(1, Z1, X0, X1, y0, y1, 1);
    }
  }
  return dirs;
}

// ---------- round pits ----------
// The floor is cut in a true circle (as the ceiling for a skylight); here is the shaft under it, its bed and its water. An open one has a railing
// How wide a pit is and which tiles it takes is GROUND WORK (stage 1): only the drawing belongs here.
function pit(B, W, c) {
  const { x, z, wide: r, top: y, y0: low } = c, sides = Math.min(96, Math.max(48, Math.round(r * 24))), around = Math.max(1, Math.round(2 * Math.PI * r * 3)) / 3, wl = c.wl > low ? cm(c.wl) : null;
  const ex = wl === null ? ZERO : [cm(Math.ceil((wl - 0.01) / 0.4) * 0.4), y - low > 6 ? 3 : 1, 0, 0], ao = [c.open ? NONE : low, -NONE, NONE, NONE];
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
    const h = l.bright ? Math.min(3.0, 0.8 + l.r * 0.25) : Math.min(2.4, 0.6 + l.r * 0.35), y = l.y, sides = l.r > 6 ? 64 : 32;
    const glow = l.bright ? 1 : l.hall === 'core' || l.hall === 'ring' ? 0.85 : 0;
    // ao: the heights of the mouth and of the pane above it, for the daylight that grows towards the top
    turned(B, l.x, l.z, [[l.r, y], [l.r, y + h]], -1, KIND.tube, [y, y + h, NONE, NONE], sides, [0, glow, 0, 0]);
    disc(B, l.x, l.z, 0, l.r, y + h, -1, KIND.tube, sides, [y, y + h, NONE, NONE], [1, glow, 0, 0]);
    disc(B, l.x, l.z, l.r, l.r + 0.05, y - 0.04, -1, KIND.trim, sides);
    turned(B, l.x, l.z, [[l.r, y - 0.04], [l.r, y]], -1, KIND.trim, FREE, sides);
    turned(B, l.x, l.z, [[l.r + 0.05, y - 0.04], [l.r + 0.05, y]], 1, KIND.trim, FREE, sides);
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
// (its corners are moved with the walls that stand there, or a gap would open between them)
function slope(F, B, O, x, z, hi, d, ex, level, ao) {
  const [dx, dz] = SIDES[d], y = (px, pz) => hi - 0.4 * (dx ? (dx > 0 ? px : 1 - px) : dz > 0 ? pz : 1 - pz), l = Math.hypot(1, 0.4), n = [-dx * 0.4 / l, -1 / l, -dz * 0.4 / l];
  const e = LAP * 1.5, q = [[-e, -e], [1 + e, -e], [1 + e, 1 + e], [-e, 1 + e]], to = (a, b) => O.shift(x + Math.round(a), z + Math.round(b), cm(y(Math.round(a), Math.round(b))));
  face(B, q.map(([a, b]) => { const v = to(a, b); return [x + a + v.x, y(a, b), z + b + v.z]; }), n, q.map(([a, b]) => [x + Math.min(0.999, Math.max(0.001, a)), z + Math.min(0.999, Math.max(0.001, b))]), KIND.ceiling, ao, ex);
  // its cheeks, where the air beside it goes higher; not where the same slope goes on: they would show below it as fine lines
  // (it does not under the head of a column or a skylight: there the ceiling stays level, see `level`)
  for (const k of [(d + 1) % 4, (d + 3) % 4]) {
    const [sx, sz] = SIDES[k];
    if (!airAt(F, x + sx, z + sz, hi - 0.05) || F.look(x + sx, z + sz).some((s) => Math.abs(s.hi - hi) < 0.02 && !level.has(`${x + sx},${z + sz},${cm(s.hi)}`) && soffit(F, x + sx, z + sz, s) === d)) continue;
    const c = sx ? x + (sx > 0 ? 1 : 0) : z + (sz > 0 ? 1 : 0), p = (t, h) => { const v = O.shift(sx ? c : x + Math.round(t), sx ? z + Math.round(t) : c, cm(y(sx ? 0 : Math.round(t), sx ? Math.round(t) : 0))); return sx ? [c + v.x, h, z + t + v.z] : [x + t + v.x, h, c + v.z]; }, low = (dx || dz) > 0 ? 1 : 0;
    // (shaded as the wall it is a piece of, on the side of the tile beside it. In a hollow under a flight it goes on from the flight's own side: no cove at its top)
    const t = F.look(x + sx, z + sz).find((q) => q.lo < hi - 0.05 && q.hi > hi - 0.05), a = sx ? z : x, foot = t && hi - 0.4 - t.lo < 0.75 ? cm(t.lo) : NONE, top = t && !(t.ghost && Math.abs(t.hi - hi) < 0.05) && t.hi - hi < 0.9 ? cm(t.hi) : -NONE;
    const ends = [-1, 1].reduce((n, q, i) => n | (runsOut(F, x + sx, z + sz, k ^ 2, q, hi - 0.4, hi, foot, top) << (2 * i)), 0);
    face(B, [p(low ? -e : 0, hi + e), p(low ? 1 : 1 + e, hi + e), p(low, hi - 0.4 - e)], [sx, 0, sz], [[low ? -e : 0, hi + e], [low ? 1 : 1 + e, hi + e], [low, hi - 0.4 - e]].map(([t, h]) => [(sx ? z : x) + t, h]), KIND.wall, [foot, top, a, a + 1], [0, 0, ends, 0.38]);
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

// How tiles go round an arc of radius r between two walls that lead away from it along u, from the points `ends`: the joints of both run
// on into it, with a whole number of tiles between them. -> where each stands along its wall (in tiles), which way they count,
// how many tiles in all (T), and where on the arc one count takes over from the other
function tilesRound(u, r, ends) {
  const ways = u.map((o) => { const a = Math.round(Math.atan2(o[1], o[0]) / (Math.PI / 4)) * (Math.PI / 4), q = Math.abs(Math.cos(a) * o[0] + Math.sin(a) * o[1]) > 0.9998 ? [Math.cos(a), Math.sin(a)] : o; return q[0] < -0.001 || (q[0] < 0.001 && q[1] < 0) ? [-q[0], -q[1]] : q; });
  const long = r * Math.acos(Math.max(-1, Math.min(1, -(u[0][0] * u[1][0] + u[0][1] * u[1][1])))) * 3, [a, b] = ends.map((p, k) => (p[0] * ways[k][0] + p[1] * ways[k][1]) * 3), [da, db] = u.map((o, k) => Math.sign(o[0] * ways[k][0] + o[1] * ways[k][1]) * (k ? 1 : -1));
  const fa = da > 0 ? Math.ceil(a - 1e-6) - a : a - Math.floor(a + 1e-6), fb = db > 0 ? b - Math.floor(b + 1e-6) : Math.ceil(b - 1e-6) - b, some = Math.max(0, Math.floor(long - fa - fb)), whole = (fa + some + fb) * (fa + some + 1 + fb) < long * long ? some + 1 : some, T = Math.max(0.01, fa + whole + fb);
  return { a, b, da, db, T, joint: (fa + whole) / T };
}
// The shade along an arc, from that of the wall it goes on from to that of the one it leads to ([{ foot, top }, { foot, top }]): the
// change is all in the arc, and neither wall has to know of it. What only one of them has runs out towards the other
// -> { at(v): [foot, top] at the part v (0 to 1) of it, ends: the bits of a wall's ends (field-wall-shade.js, vEx.z) }
function turnOf([p, q]) {
  const has = [p, q].map((s) => ({ foot: s.foot > NONE, top: s.top !== -NONE })), lip = (s) => s.top > LIP / 2;
  // (the lip of a step and a ceiling are not one thing)
  if (has[0].top && has[1].top && lip(p) !== lip(q)) has[lip(p) ? 0 : 1].top = false;
  const of = (k, none) => (v) => (has[0][k] && has[1][k] ? p[k] + (q[k] - p[k]) * v : has[0][k] ? p[k] : has[1][k] ? q[k] : none), foot = of('foot', NONE), top = of('top', -NONE), out = (k) => (has[0][k] === has[1][k] ? 0 : has[0][k] ? 4 : 1);
  return { at: (v) => [foot(v), top(v)], ends: out('foot') | (out('top') << 1) };
}
// A quarter of a round upright from angle to angle round (cx, cz); out: 1 seen from outside, -1 from inside. (px, pz): the square
// corner it stands for; shade: that of the walls at either end (turnOf). The joints of the two walls run on into it: they lie at whole tiles from that corner, so from either end
// it is the same piece of a tile to the first joint, and between those there is a whole number of tiles, a little wider or
// narrower than on the wall. The last tile counts from the far wall, being one with the tile there
function quarter(B, cx, cz, r, from, y0, y1, out, [px, pz], shade, skin) {
  const f = r * 3 - Math.floor(r * 3 + 1e-6), T = Math.max(f ? 0 : 1, Math.round((r * Math.PI * 3) / 2 - 2 * f)) + 2 * f, joint = (T - f) / T;
  const end = (t) => { const c = Math.round(Math.cos(t)), at = c ? cz : cx, to = c ? pz : px; return [at, Math.sign(to - at)]; }, [ua, wa] = end(from), [ub, wb] = end(from + Math.PI / 2);
  const point = (q) => { const t = from + (q / ARC) * (Math.PI / 2); return [Math.cos(t), Math.sin(t)]; }, long = (r * Math.PI) / 2, { at: shadeAlong, ends } = turnOf(shade), ex = [skin[0], skin[1], ends, 0.4 * long];
  for (let k = 0; k < ARC; k++) {
    const A = point(k), Z = point(k + 1), cut = joint * ARC - k, stops = cut > 1e-6 && cut < 1 - 1e-6 ? [0, cut, 1] : [0, 1];
    for (let i = 0; i + 1 < stops.length; i++) {
      const last = k + (stops[i] + stops[i + 1]) / 2 > joint * ARC, p = [stops[i], stops[i + 1]].map((w) => { const v = (k + w) / ARC; return [A[0] + (Z[0] - A[0]) * w, A[1] + (Z[1] - A[1]) * w, last ? ub + wb * (T / 3) * (1 - v) : ua + wa * (T / 3) * v, v]; });
      const at = [[p[0], y0], [p[1], y0], [p[1], y1], [p[0], y1]].map(([[c, s, u, v], y]) => { const l = Math.hypot(c, s); return vert(B, [cx + c * r, y, cz + s * r], [out * c / l, 0, out * s / l], [u, y], KIND.wall, [...shadeAlong(v), u - v * long, u + (1 - v) * long], ex); });
      if (out > 0) B.idx.push(at[0], at[3], at[2], at[0], at[2], at[1]); else B.idx.push(at[0], at[1], at[2], at[0], at[2], at[3]);
    }
  }
}
// the level piece between a square corner (px, pz) and the arc round (cx, cz), as triangles [[x, z] x 3]
const gusset = (px, pz, cx, cz, r, from) => Array.from({ length: ARC }, (_, k) => [[px, pz], ...[k, k + 1].map((q) => { const t = from + (q / ARC) * (Math.PI / 2); return [cx + Math.cos(t) * r, cz + Math.sin(t) * r]; })]);
const level = (B, tri, y, up, kind, ex = ZERO, ao = ZERO, uv = tri) => face(B, tri.map(([a, c]) => [a, y, c]), [0, up, 0], uv, kind, ao, ex);

// ---------- one chunk ----------
export function meshChunk(F, cx, cz) {
  const I = indexOf(F), B = buffer(), G = buffer(), W = { pos: [], depth: [], look: [], now: 0, idx: [] };
  const x0 = cx * CHUNK, z0 = cz * CHUNK, mine = I.chunks.get(keyOf(cx, cz));

  const O = F.shape();
  // shadows of column feet and heads, and skylight holes, by tile
  const under = new Map(), over = new Map();
  const far = (x, z, [a, b, rr, shape]) => { const qx = Math.max(x - a, 0, a - x - 1), qz = Math.max(z - b, 0, b - z - 1); return (shape === 1 ? Math.hypot(qx, qz) : Math.max(qx, qz)) - rr; };
// (a tile in reach of two columns goes by the nearer, and keeps the other to be shared out between them: addFlat)
  const mark = (map, x, z, y, ex) => {
    const k = `${x},${z},${cm(y)}`, old = map.get(k);
    if (ex[3] === 3) { map.set(k, ex); return; }
    const d = far(x, z, ex);
    if (d >= 0.55 || old?.[3] === 3) return;
    if (old && far(x, z, old) <= d) { if (!old.other || far(x, z, old.other) > d) old.other = ex; return; }
    if (old) ex.other = old;
    map.set(k, ex);
  };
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
    // between two round columns of one width it is cut along the line midway, where the shadows of both are alike
    if (ex.other && ex[3] === 1 && ex.other[3] === 1 && ex[2] === ex.other[2]) {
      const e = 0.001, two = [ex, ex.other], n = [two[1][0] - ex[0], two[1][1] - ex[1]], side = ([a, c]) => (a - (ex[0] + two[1][0]) / 2) * n[0] + (c - (ex[1] + two[1][1]) / 2) * n[1];
      const ring = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]], at = ring.map(side);
      if (at.some((v) => v < -1e-6) && at.some((v) => v > 1e-6)) {
        two.forEach((own, i) => {
          const part = ring.flatMap((q, k) => { const m = (k + 1) % 4, f = at[k] / (at[k] - at[m]), keep = i ? at[k] >= 0 : at[k] <= 0; return [...(keep ? [q] : []), ...(at[k] * at[m] < 0 ? [[q[0] + (ring[m][0] - q[0]) * f, q[1] + (ring[m][1] - q[1]) * f]] : [])]; });
          const out = (v, o) => (v === o ? v - LAP : v === o + 1 ? v + LAP : v), inside = (v, o) => Math.min(o + 1 - e, Math.max(o + e, v));
          if (part.length > 2) face(B, part.map(([a, c]) => [out(a, x), y, out(c, z)]), [0, up, 0], part.map(([a, c]) => [inside(a, x), inside(c, z)]), kind, ao, own);
        });
        return;
      }
    }
    cellsOf(flats, `${up}|${y}|${ao.join()}|${ex.join()}|${B.now.join()}`, { y, up, kind, ao: [...ao], ex, skin: B.now }).set((z - z0) * CHUNK + x - x0, true);
  };

  // the rails of a tile (all its storeys), asked of its neighbours too
  const railed = new Map(), railsOf = (x, z) => { const name = `${x},${z}`; let v = railed.get(name); if (!v) railed.set(name, v = F.look(x, z).flatMap((s) => tileRails(F, O, x, z, s))); return v; };

  // the corners of the tile (x, z) at height y that are rounded where slants end: those taken off it, and those across which it gets a bit
  const bows = (x, z, y) => CORNERS.map(([a, c]) => { const w = O.part(x + a, z + c, y, x, z); return w ? { w, off: w.tile[0] === x && w.tile[1] === z } : null; });
  // what is left of a tile: its outline, [x, z, and the same two within the square tile, by which it is shaded]
  const left = (x, z, y, cuts) => CORNERS.flatMap(([a, c], n) => {
    const v = O.shift(x + a, z + c, y), e = 0.001, own = [a ? 1 - e : e, c ? 1 - e : e];
    if (cuts[n]?.r) {
      const { r } = cuts[n], sx = a ? 1 : -1, sz = c ? 1 : -1, from = quadrant(sx, sz);
      return Array.from({ length: ARC + 1 }, (_, k) => { const t = from + (k / ARC) * (Math.PI / 2), X = x + a - sx * r + Math.cos(t) * r, Z = z + c - sz * r + Math.sin(t) * r; return [X, Z, Math.min(x + 1 - e, Math.max(x + e, X)), Math.min(z + 1 - e, Math.max(z + e, Z))]; });
    }
    if (!cuts[n]?.off) return [[x + a + (v.moved ? v.x : (2 * a - 1) * LAP), z + c + (v.moved ? v.z : (2 * c - 1) * LAP), x + own[0], z + own[1]]];
    const { w } = cuts[n], arc = arcFrom(w, n), pts = [CORNERS[(n + 3) % 4], CORNERS[(n + 1) % 4]], P = pts.map(([i, j]) => { const q = O.shift(x + i, z + j, y); return [x + i + q.x, z + j + q.z]; });
    const share = arc.map(([X, Z]) => { const d = [X - w.corner[0], Z - w.corner[1]], [p, q] = P.map((m) => [m[0] - w.corner[0], m[1] - w.corner[1]]), k = p[0] * q[1] - p[1] * q[0]; return [(d[0] * q[1] - d[1] * q[0]) / k, (p[0] * d[1] - p[1] * d[0]) / k]; });
    return arc.map(([X, Z], k) => [X, Z, ...[0, 1].map((i) => (i ? z : x) + Math.min(1 - e, Math.max(e, CORNERS[n][i] + share[k][0] * (pts[0][i] - CORNERS[n][i]) + share[k][1] * (pts[1][i] - CORNERS[n][i]))))]);
  });
  // the bits it gets, as triangles
  const gains = (cuts) => cuts.filter((q) => q && !q.off).map(({ w }) => ({ w, tris: w.pts.slice(1).map((p, k) => [w.corner, w.pts[k], p]) }));
  const roundFlat = (x, z, y, up, kind, ao, ex) => {
    // (a square corner is off where there is air above this face and below it)
    const cuts = bows(x, z, y).map((q, n) => { if (q) return q; const u = O.upright(x, z, n), at = (h) => u.runs.some((t) => t.air && t.from < h && t.to > h); return u && at(y - 0.05) && at(y + 0.05) ? { off: true, r: u.r } : null; });
    if (cuts.some((q) => q?.off)) { const ring = left(x, z, y, cuts), m = CORNERS.map(([a, c]) => O.shift(x + a, z + c, y)).reduce((q, w) => [q[0] + w.x / 8, q[1] + w.z / 8], [x + 0.5, z + 0.5]); face(B, [[m[0], y, m[1]], ...ring.map(([a, c]) => [a, y, c]), [ring[0][0], y, ring[0][1]]], [0, up, 0], [[x + 0.5, z + 0.5], ...ring.map((q) => [q[2], q[3]]), [ring[0][2], ring[0][3]]], kind, ao, ex); } else addFlat(x, z, y, up, kind, ao, ex);
    // (under a wall that stands there it is as dark as at the foot of any)
    // (where the tile knows the arc, by how far it is from that, as the tile itself)
    const by = [ao[0] - (ao[0] & 255), ao[1], ao[2] & 16368, ao[3]], mid = [x + 0.5, z + 0.5];
    for (const { w, tris } of gains(cuts)) for (const t of tris) {
      if (Math.abs((up > 0 ? w.from : w.to) - y) > 0.02) level(B, t, y, up, kind); else if (ao.bow && ao.bow.corner[0] === w.corner[0] && ao.bow.corner[1] === w.corner[1]) level(B, t, y, up, kind, ex, by, [mid, mid, mid]); else level(B, t, y, up, kind, [...w.mid, 0, 4]);
    }
  };
  // The upright face of such an arc, y0 to y1. The joints of the two sides run on into it, with a whole number of tiles between them
  const bowWall = (w, y0, y1, shade, skin) => {
    const n = w.pts.length - 1, { a, b, da, db, T, joint: share } = tilesRound(w.u, w.r, [w.pts[0], w.pts[n]]), joint = share * n, { at, ends } = turnOf(shade), step = Math.hypot(w.pts[1][0] - w.pts[0][0], w.pts[1][1] - w.pts[0][1]), ex = [skin[0], skin[1], ends, 0.4 * step * n];
    for (let k = 0; k < n; k++) {
      const stops = joint > k + 1e-4 && joint < k + 1 - 1e-4 ? [k, joint, k + 1] : [k, k + 1];
      for (let i = 0; i + 1 < stops.length; i++) {
        const last = (stops[i] + stops[i + 1]) / 2 > joint, p = [stops[i], stops[i + 1]].map((q) => { const f = q - k, X = w.pts[k][0] + (w.pts[k + 1][0] - w.pts[k][0]) * f, Z = w.pts[k][1] + (w.pts[k + 1][1] - w.pts[k][1]) * f, m = (q / n) * T, l = (w.air ? 1 : -1) / Math.hypot(w.mid[0] - X, w.mid[1] - Z); return { X, Z, q, u: (last ? b - db * (T - m) : a + da * m) / 3, n: [(w.mid[0] - X) * l, 0, (w.mid[1] - Z) * l] }; });
        const v = [[p[0], y0 - LAP], [p[1], y0 - LAP], [p[1], y1 + LAP], [p[0], y1 + LAP]].map(([q, y]) => vert(B, [q.X, y, q.Z], q.n, [q.u, y], KIND.wall, [...at(q.q / n), q.u - q.q * step, q.u + (n - q.q) * step], ex)), out = -(p[1].Z - p[0].Z) * p[0].n[0] + (p[1].X - p[0].X) * p[0].n[2] > 0;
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
  // make is rounded, how far from it the arc begins (cm) goes with them (from 64 on: the second wall ends in a rounded corner, see `cutShort`), and `bow` of what comes back is that corner
    const beside = (x, z, h, bits, nose = 0) => {
    if (!bits) return [0, 0, nose, 0];
    let rest = null;
    const lines = [], seen = new Set(), end = (t) => Math.max(0, Math.min(31, Math.round(t * 4) + 16));
    // a straight wall that begins at E, `from` along it, and goes on by `way` (-1, 1): where it ends within t in a rounded corner that juts
    // out, it goes that far only, and `turn` says which of JUTS that is
    const cutShort = (E, away, t, from, way) => {
      for (let k = 0.5; k < 2; k++) for (const at of [way * k, -way * k]) {
        const on = [x + 0.5 + away[1] * at, z + 0.5 - away[0] * at].map((v, i) => (away[i] ? E[i] : v)), b = (at - from) * way > 0.01 && at < t[1] + 0.01 && at > t[0] - 0.01 ? O.band(on[0], on[1], h) : null;
        if (b && !b.hollow) { const e = way > 0 ? [t[0], at] : [at, t[1]]; return { ends: end(e[0]) + 32 * end(e[1]), turn: 2 * JUTS.indexOf(b.r) + (way > 0 ? 1 : 0) }; }
      }
      return { ends: end(t[0]) + 32 * end(t[1]) };
    };
    for (let c = -1; c <= 2; c++) for (let a = -1; a <= 2; a++) {
      const X = x + a, Z = z + c, v = O.shift(X, Z, h);
      // where a slant runs into a straight wall in the middle of a tile's side, the rest of that side and the next are the straight wall's
      if (v.moved && Math.abs(v.x) + Math.abs(v.z) === 0.5 && !(v.x && v.z)) {
        const s = v.x ? 0 : 1, to = Math.sign(v.x || v.z), mid = [x + 0.5, z + 0.5], E = [X + v.x, Z + v.z], d = SIDES.findIndex((q) => q[1 - s] === Math.sign(mid[1 - s] - E[1 - s]));
        const on = (mid[s] - E[s]) * to;
        if (Math.abs(mid[1 - s] - E[1 - s]) === 0.5 && (on === 0 || on === 1) && !airAt(F, x - SIDES[d][0], z - SIDES[d][1], h)) {
          const run = s ? -SIDES[d][0] : SIDES[d][1], t = [-on * to * run, (2 - on) * to * run].sort((m, n) => m - n);
          rest = { line: 5 + d, mid: SIDES[d][0] * mid[0] + SIDES[d][1] * mid[1], off: SIDES[d][0] * E[0] + SIDES[d][1] * E[1], away: SIDES[d], ...cutShort(E, SIDES[d], t, -on * to * run, to * run) };
        }
      }
      if (!v.moved || Math.abs(v.x) !== 0.25 || Math.abs(v.z) !== 0.25) continue;
      const ux = Math.sign(v.x), uz = Math.sign(v.z), open = (e) => airAt(F, Math.floor(X + ux * e), Math.floor(Z + uz * e), h), towards = ux * (x + 0.5 - X - v.x) + uz * (z + 0.5 - Z - v.z) >= 0 ? 1 : -1, side = (e) => { const a = open(e), b = open(-e); return a !== b ? (a ? 1 : -1) : a ? towards : 0; }, way = side(0.5) || side(1.5) || towards;
      // (of the two tiles that lie across the corner one is air and one rock; on a slant that is so every other time, else ask one on)
      const sx = ux * way, sz = uz * way, off = sx * (X + v.x) + sz * (Z + v.z), far = (sx * (x + 0.5) + sz * (z + 0.5) - off) / Math.SQRT2;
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
      // (nor does one see it through rock: behind a wall a tile thick another room may have a slant of its own)
      const t = Math.min(to, Math.max(from, 0));
      if (far < 0 && !airAt(F, Math.floor(x + 0.5 - (sx * far) / Math.SQRT2 + sz * t), Math.floor(z + 0.5 - (sz * far) / Math.SQRT2 - sx * t), h)) continue;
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
        const t = [0, long].map((l) => (n[1] * (w.corner[0] + u[0] * l - mid[0]) - n[0] * (w.corner[1] + u[1] * l - mid[1])) / (even ? 1 : 2)), [start] = t;
        t.sort((m, k) => m - k);
        lines.push({ line: even ? 5 + SIDES.findIndex((d) => d[0] === n[0] && d[1] === n[1]) : 1 + (n[0] > 0 ? 1 : 0) + (n[1] > 0 ? 2 : 0), mid: n[0] * mid[0] + n[1] * mid[1], off: n[0] * w.corner[0] + n[1] * w.corner[1], away: n, ...(even ? cutShort(w.corner, n, t, start, Math.sign(n[1] * u[0] - n[0] * u[1])) : { ends: end(t[0]) + 32 * end(t[1]) }) });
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
    const cut = bow ? Math.round(Math.hypot(bow.pts[0][0] - bow.corner[0], bow.pts[0][1] - bow.corner[1]) * 100) : two?.turn ? 64 + two.turn : 0;
    const ao = [two ? bits + 256 * (two.line + 16 * (Math.round((two.off - two.mid) * 2) + 16)) : bits, one.line + (two ? 16 * two.ends : 0) + 16384 * cut, nose + 16 * one.ends, one.off];
    ao.bow = bow;
    return ao;
  };

  // Which corners of the tile (x, z) meet a jutting corner of the walls that is rounded: the shadow on its floor (up) or ceiling goes
  // round the arc there, not round the square corner. bits: the rock about it (AROUND); two bits for each corner in the order of its last four: which of JUTS it is
  const arcsOf = (x, z, h, bits) => {
    let arcs = 0;
    for (let i = 0; i < 4; i++) {
      const [sx, sz] = AROUND[4 + i], a = bits >> (sx > 0 ? 0 : 2) & 1, b = bits >> (sz > 0 ? 1 : 3) & 1, c = bits >> 4 + i & 1;
      if (a + b + c !== 1) continue;
      const q = O.band(x + (sx > 0 ? 1 : 0), z + (sz > 0 ? 1 : 0), h);
      if (q && !q.hollow) arcs |= JUTS.indexOf(q.r) << 2 * i;
    }
    return arcs;
  };
  // What a floor (up) or a ceiling of tile (x, z) at height y is shaded by: the rock and the steps down about it. One sum for whole tiles
  // and for the bits of them that a rounded corner fills in
  const nosesOf = (x, z, y) => SIDES.reduce((n, [dx, dz], d) => (F.look(x + dx, z + dz).some((t) => !t.ghost && y - t.lo > 0.15 && y - t.lo < STEP_DOWN + 0.01 && !(t.wl > t.lo + 0.02)) ? n | 1 << d : n), 0);
  // (falls: the side a slope goes down to, from the height top. Where it goes on there is no wall before or behind it. At its corners the tile before or after counts, a step higher or lower: a wall that begins there
  // has its shadow run out in this tile and not break off between the two)
  const shadeOn = (x, z, y, up, falls = -1, top = y) => {
    let bits = 0;
    const beyond = (way) => { const at = [x + SIDES[falls][0] * way, z + SIDES[falls][1] * way], t = F.look(...at).find((q) => Math.abs((q.slant ?? q.hi) - top + 0.4 * way) < 0.05); return t && [t, soffit(F, ...at, t) === falls]; }, after = falls < 0 ? null : beyond(1), before = falls < 0 ? null : beyond(-1), down = after?.[1] ? 0.4 : 0;   // (after the foot of a slope the ceiling is level)
    const level = up ? y + 0.2 : y - 0.2, h = cm(y) + (up ? 0.1 : -0.1);
    for (let d = 0; d < 8; d++) {
      if ((after && d === falls) || (before && d === (falls + 2) % 4)) continue;
      const col = F.look(x + AROUND[d][0], z + AROUND[d][1]), on = falls < 0 || d < 4 ? 0 : AROUND[d][0] * SIDES[falls][0] + AROUND[d][1] * SIDES[falls][1], by = level - (on > 0 ? down : 0.4 * on);
      if (!col.some((t) => t.lo <= by && t.hi >= by)) bits |= 1 << d;
    }
    const ao = beside(x, z, h, bits, up ? nosesOf(x, z, y) : 0);
    ao[2] += 16384 * arcsOf(x, z, h, ao[0] & 255);
    return ao;
  };
  // How deep the water is at a point of its surface; what that does to its look is up to the shader (field-scene.js). Where tiles of
  // another depth meet, it goes over evenly from corner to corner, each having the mean of the tiles about it, across chunks too.
  // -> null: all the same here; else the depth at any point of the tile
  const depthOf = (x, z, wl) => { const s = F.look(x, z).find((q) => q.wl > q.lo + 0.02 && cm(q.wl) === wl); return s ? cm(wl - cm(s.lo)) : null; };
  const depthAt = (a, c, wl) => { const n = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([i, k]) => depthOf(a + i, c + k, wl)).filter((v) => v !== null); return n.reduce((q, v) => q + v, 0) / n.length; };
  const sloped = (x, z, wl, depth) => {
    if (![-1, 0, 1].some((c) => [-1, 0, 1].some((a) => (depthOf(x + a, z + c, wl) ?? depth) !== depth))) return null;
    const D = [[0, 0], [1, 0], [1, 1], [0, 1]].map(([a, c]) => { const v = O.shift(x + a, z + c, wl); return { d: depthAt(x + a, z + c, wl), x: x + a + v.x, z: z + c + v.z }; });
    return (X, Z) => {
      const own = D.find((q) => Math.abs(q.x - X) < 2 * LAP && Math.abs(q.z - Z) < 2 * LAP);   // (a corner, wherever it was moved to)
      if (own) return own.d;
      const u = Math.min(1, Math.max(0, X - x)), v = Math.min(1, Math.max(0, Z - z));
      return (D[0].d * (1 - u) + D[1].d * u) * (1 - v) + (D[3].d * (1 - u) + D[2].d * u) * v;
    };
  };

  const wetTo = (s) => (s.wl > s.lo + 0.02 && !(s.dive && s.wl >= s.hi) ? cm(s.wl) : null), skinOf = (s) => (wetTo(s) === null && !s.dive ? ZERO : [cm(Math.ceil((s.wl - 0.01) / 0.4) * 0.4), s.dive ? 2 : 1, 0, 0]);
  // what a wall ends in at height h, seen from a floor at lo under a ceiling at hi
  const topAt = (h, lo, hi) => (Math.abs(h - hi) < 0.02 ? hi : h - lo <= 0.45 && h < hi - 0.05 ? LIP + h + 0.22 : -NONE);
  // How the part ya to yb of the wall on side d of span s of tile (x, z) is shaded at its end e (-1, 1 along it): the floor it stands on
  // (foot) and what it ends in (top). One sum for the flat of the wall and for the arcs that go on from it
  const shadeAt = (x, z, s, d, e, ya, yb) => {
    const lo = cm(s.lo), hi = cm(s.hi), [dx, dz] = SIDES[d];
    // (a riser is dark under the lip of the step above; not the side of a flight: that is one face from its foot to its head)
    const riser = yb - ya <= 0.45 && yb < hi - 0.05 && Math.abs(ya - lo) < 0.02 && !F.look(x + dx, z + dz).some((t) => Math.abs(cm(t.lo) - yb) < 0.02 && climbs(F, x + dx, z + dz, t).some((q) => (q & 1) !== (d & 1)));
    // (a wall that begins a little above the floor, or ends a little under the ceiling, still has some of their shadow)
    const E = edgeOf(F, x, z, s, d, e), slant = E.slant && !riser;
    return { riser, slant, foot: ya - lo >= 0.75 ? NONE : slant ? E.foot : lo, top: riser ? LIP + yb + 0.22 : hi - yb >= 0.9 ? -NONE : slant ? E.top : hi };
  };
  // the shade at height h of the wall that goes from the point (X, Z) towards d (SIDES), `off` metres along it, for an arc from y0 to y1 that ends there
  const wallShadeAt = (X, Z, d, h, off, y0, y1) => {
    const [dx, dz] = SIDES[d], x = Math.min(X, X + dx), z = Math.min(Z, Z + dz);
    for (const [tile, side] of dx ? [[[x, z], 3], [[x, z - 1], 1]] : [[[x, z], 2], [[x - 1, z], 0]]) {
      const s = F.look(...tile).find((t) => t.lo < h && t.hi > h), over = F.look(tile[0] + SIDES[side][0], tile[1] + SIDES[side][1]);
      if (!s || over.some((t) => t.lo < h && t.hi > h)) continue;
      let ya = cm(s.lo), yb = cm(s.hi);
      for (const t of over) { if (t.hi < h) ya = Math.max(ya, cm(t.hi)); if (t.lo > h) yb = Math.min(yb, cm(t.lo)); }
      const [near, far] = [-1, 1].map((n) => shadeAt(...tile, s, side, n * (dx + dz), ya, yb)), at = (k) => (Math.abs(near[k]) > 9000 ? near[k] : near[k] + (far[k] - near[k]) * Math.min(1, off)), foot = at('foot'), top = at('top');
      // (a floor or a ceiling too far off to darken any of the arc is none)
      return { foot: foot < y0 - 0.75 ? NONE : foot, top: top < LIP / 2 && top > y1 + 0.9 ? -NONE : top };
    }
    return { foot: NONE, top: -NONE };
  };
  // the rounded square corners of tile (x, z), each in full: its arcs, and the floors, ceilings and water of what they cut off
  // what the air at (x, y, z) is the air of; of rock: that of the place beside it
  const skinBy = (x, z, y) => { for (const [a, c] of [[0, 0], ...AROUND]) { const s = F.look(x + a, z + c).find((t) => t.lo < y + 0.05 && t.hi > y - 0.05); if (s) return F.skin(x + a, z + c, s); } return [0, y, 0]; };
  const roundSquare = (x, z, k) => {
    const u = O.upright(x, z, k);
    if (!u) return;
    const { r, X: px, Z: pz, runs, mine } = u, sx = CORNERS[k][0] ? -1 : 1, sz = CORNERS[k][1] ? -1 : 1, X = px + sx * r, Z = pz + sz * r, a = quadrant(-sx, -sz), tris = gusset(px, pz, X, Z, r, a), own = F.look(x, z), e = 0.001;
    for (const b of mine) {
      const air = b.spans.filter(Boolean), shade = [sx > 0 ? 0 : 2, sz > 0 ? 1 : 3].map((d) => wallShadeAt(px, pz, d, (b.from + b.to) / 2, r, b.from, b.to));
      const open = runs.some((t) => t.air && t.from < b.to + 0.05 && t.to > b.to + 0.05) && !b.hollow, own = skinBy(x, z, (b.from + b.to) / 2);
      made(B, own); flows(W, own[0]);
      quarter(B, X, Z, r, a, b.from - LAP, b.to + (open ? 0 : LAP), b.hollow ? -1 : 1, [px, pz], Math.abs(Math.cos(a)) > 0.5 ? shade.reverse() : shade, skinOf(air.find((t) => t.dive || wetTo(t) !== null) ?? air[0]));
      if (b.hollow) continue;
      for (const wl of new Set(air.map(wetTo).filter((h) => h !== null && h > b.from && h < b.to))) {
        // (as deep as the water beside it: these bits lie in the corner of a tile that is rock itself)
        const base = W.pos.length / 3, deep = depthAt(px, pz, wl);
        for (const t of tris) for (const [q, c] of t) { W.pos.push(q, wl, c); W.depth.push(deep); }
        W.idx.push(...tris.flatMap((_, i) => [0, 1, 2].map((n) => base + i * 3 + n)));
      }
      // (this bit of ceiling is level: where the underside of a flight comes down beside it, what is left between them is closed)
      for (const [i, j] of [[0, 1], [1, 0]]) {
        const E = [i ? x - sx : x, j ? z - sz : z], t = F.look(...E).find((q) => Math.abs(q.hi - b.to) < 0.02), d = t && !over.has(`${E},${cm(t.hi)}`) ? soffit(F, ...E, t) : -1;
        if (d < 0) continue;
        const ends = [[px, pz], [px + (i ? 0 : sx * r), pz + (j ? 0 : sz * r)]], y = ends.map(([q, c]) => { const w = d & 1 ? c - E[1] : q - E[0]; return b.to - 0.4 * (SIDES[d][0] + SIDES[d][1] > 0 ? w : 1 - w); }), p = [[...ends[0], b.to], [...ends[1], b.to], [...ends[1], y[1]], [...ends[0], y[0]]];
        if (y.every((h) => h > b.to - 0.01)) continue;
        // (it goes on from the wall across the corner, so it has the shade of that)
        const V = [i ? x : x - sx, j ? z : z - sz], v = F.look(...V).find((q) => q.lo < b.to - 0.2 && q.hi > b.to - 0.2), from = b.to - 0.4;
        const ao = v ? [from - v.lo < 0.75 ? cm(v.lo) : NONE, v.hi - b.to < 0.9 ? cm(v.hi) : -NONE, NONE, NONE] : FREE;
        face(B, p.map(([q, c, h]) => [q, h, c]), [i ? sx : 0, 0, j ? sz : 0], p.map(([q, c, h]) => [i ? c : q, h]), KIND.wall, ao, skinOf(t));
      }
    }
    // its floors and ceilings, where the tile has none at that height itself. The dark edge of a tread beside it runs on over it
    const ways = [sx > 0 ? 2 : 0, sz > 0 ? 3 : 1];
    // (below the lowest band and above the highest there is rock)
    for (let i = 0; i <= runs.length; i++) {
      const below = Boolean(runs[i - 1]?.air), above = Boolean(runs[i]?.air), up = above ? 1 : -1, y = cm(i ? runs[i - 1].to : runs[0].from);
      if (below === above || own.some((t) => Math.abs((up > 0 ? t.lo : t.hi) - y) < 0.02)) continue;
      made(B, skinBy(x, z, y + 0.1 * up));
      const on = up > 0 ? ways.reduce((n, d, i) => n | (F.look(x + SIDES[d][0], z + SIDES[d][1]).some((t) => Math.abs(t.lo - y) < 0.02) ? 0 : nosesOf(x + SIDES[ways[1 - i]][0], z + SIDES[ways[1 - i]][1], y) & 1 << d), 0) : 0;
      const b = mine.find((q) => !q.hollow && Math.abs((up > 0 ? q.from : q.to) - y) < 0.02);
      // (it is as green as the floor or ceiling beside it, down in the way out)
      const by = ways.flatMap((d) => F.look(x + SIDES[d][0], z + SIDES[d][1])).find((t) => t.dive && Math.abs((up > 0 ? t.lo : t.hi) - y) < 0.02), drowned = by && skinOf(by);
      // (shaded from within the square of the rock, with the shadow of a column too; the shader counts the corners from the one opposite)
      for (const t of tris) level(B, t, y, up, up > 0 ? KIND.floor : KIND.ceiling, (up > 0 ? under : over).get(`${x},${z},${y}`) ?? drowned, b ? [0, 0, on + 16384 * (JUTS.indexOf(r) << 2 * ((k + 2) % 4)), 0] : shadeOn(x, z, y, up > 0), t.map(([q, c]) => [Math.min(x + 1 - e, Math.max(x + e, q)), Math.min(z + 1 - e, Math.max(z + e, c))]));
    }
  };

  for (let z = z0; z < z0 + CHUNK; z++) for (let x = x0; x < x0 + CHUNK; x++) {
    for (let k = 0; k < 4; k++) roundSquare(x, z, k);
    for (const s of F.look(x, z)) {
      const lo = cm(s.lo), hi = cm(s.hi), wl = wetTo(s);   // (full up to its ceiling it has no surface)
      // wherever water touches a wall there is a course of mosaic: the one the water stands in, up to the first joint above it
      // (2: down in the way out all that is under water is of it, floor, steps and ceiling too)
      const skin = skinOf(s), bare = s.dive ? skin : ZERO, own = F.skin(x, z, s);
      made(B, own); flows(W, own[0]);
      const up = s.k === 2 ? [] : fineSteps(F, B, x, z, s, skin, () => shadeOn(x, z, s.lo, true)), kindOf = (d, riser) => (riser && up.sides?.includes(d) ? KIND.step : KIND.wall);   // (the riser of the first of the fine steps)
      const foot = `${x},${z},${lo}`, head = `${x},${z},${hi}`;
      roundFlat(x, z, lo, 1, KIND.floor, shadeOn(x, z, s.lo, true), under.get(foot) ?? bare);
      const falls = over.has(head) ? -1 : soffit(F, x, z, s);
      if (falls < 0) roundFlat(x, z, hi, -1, KIND.ceiling, shadeOn(x, z, s.hi, false), over.get(head) ?? bare); else slope(F, B, O, x, z, hi, falls, bare, over, shadeOn(x, z, Math.max(s.hi - 0.4, (s.lo + s.hi) / 2 + 0.2), false, falls, s.hi));

      const seen = [], topOf = (h) => topAt(h, lo, hi);
      // the arcs where slants end, seen from this tile: from the one within the angle, or if that is rock from the one across
      for (const [n, [a, c]] of CORNERS.entries()) for (const h of new Set([lo + 0.1, ...O.bends(x + a, z + c).filter((q) => q >= lo && q < hi - 0.1).map((q) => q + 0.1)])) {
        const w = O.round(x + a, z + c, h), mine = w && (w.air ? w.tile : w.gain).every((v, k) => v === (k ? z : x));
        if (!mine || (seen[n] ??= new Set()).has(w)) continue;
        seen[n].add(w);
        const ya = Math.max(lo, w.from), yb = Math.min(hi, w.to);
        const ways = Object.keys(w.at).map(Number).sort((p, q) => (w.at[p] === w.pts[0] ? 0 : 1) - (w.at[q] === w.pts[0] ? 0 : 1));
        bowWall(w, ya, yb, ways.map((d) => wallShadeAt(x + a, z + c, d, (ya + yb) / 2, Math.hypot(w.at[d][0] - x - a, w.at[d][1] - z - c), ya, yb)), skin);
      }
      for (let d = 0; d < 4; d++) {
        const [dx, dz] = SIDES[d], open = F.look(x + dx, z + dz);
        const axis = dx ? 0 : 1, c = dx ? x + (dx > 0 ? 1 : 0) : z + (dz > 0 ? 1 : 0), a = dx ? z : x, look = -(dx || dz);
        // the rounded corners at either end of this side that take something off its walls
        const near = [0, 1].map((n) => O.bands(dx ? c : a + n, dx ? a + n : c).filter((b) => (b.x === x && b.z === z) || (b.x === x + dx && b.z === z + dz)));
        // the parts of this span the neighbour has no air beside
        let y = lo;
        const put = (ya, yb) => {
          if (yb - ya < 0.015 || (d === falls && ya > hi - 0.42)) return;   // (behind the slope of a flight's underside nobody sees it)
          // (a corner can be round on a part of the height only: the wall is drawn in pieces then, each shaded as the whole)
          const at = [...new Set([ya, ...near.flat().flatMap((b) => [cm(b.from), cm(b.to)]).filter((h) => h > ya + 0.015 && h < yb - 0.015), yb])].sort((p, q) => p - q);
          for (let i = 0; i + 1 < at.length; i++) piece(ya, yb, at[i], at[i + 1], ...near.map((l) => l.find((b) => b.from < (at[i] + at[i + 1]) / 2 && b.to > (at[i] + at[i + 1]) / 2)));
        };
        const piece = (ya, yb, sa, sb, bl, br) => {
          // (the edge of a floor one looks at from below and from above is a course of its own, or what is of two kinds would meet in a bare line)
          made(B, own, own[2] || (ya > lo + 0.5 && yb < hi - 0.5 && yb - ya < 1.3 ? 1 : 0));
          const cl = bl?.r ?? 0, cr = br?.r ?? 0;
          const side = (n) => { const X = dx ? c : a + n, Z = dx ? a + n : c; const r = n ? -cr : cl; return [sa, ...O.bends(X, Z).filter((h) => h > sa + 0.001 && h < sb - 0.001), sb].map((h) => { const v = O.shift(X, Z, h), w = O.round(X, Z, h)?.at[(dx ? 1 : 0) + (n ? 2 : 0)]; return { x: w ? w[0] : X + v.x + (dx ? 0 : r), z: w ? w[1] : Z + v.z + (dx ? r : 0), y: h, v, n, w }; }); };
          const left = side(0), right = side(1), ends = [...left, ...right];
          if (ends.some((q) => q.v.moved || q.w)) {
            // a piece of a slanting wall. It is lit as the whole line is, and its tiles run on along it
            const nx = dx ? look : 0, nz = dx ? 0 : look, l0 = Math.hypot(right[0].x - left[0].x, right[0].z - left[0].z) || 1;
            const own = [(right[0].x - left[0].x) / l0, (right[0].z - left[0].z) / l0], turn = Math.round(Math.atan2(own[1], own[0]) / (Math.PI / 4)) * (Math.PI / 4), whole = Math.abs(Math.cos(turn) * own[0] + Math.sin(turn) * own[1]) > 0.9998, way = whole ? [Math.cos(turn), Math.sin(turn)] : own, along = way[0] < -0.001 || (way[0] < 0.001 && way[1] < 0) ? [-way[0], -way[1]] : way;
            // (its shadows run out as those of a straight wall do, towards an end where the places about that corner are of another height)
            const at = (q) => q.x * along[0] + q.z * along[1], shade = [-1, 1].map((e) => shadeAt(x, z, s, d, e, ya, yb)), { foot, top: head } = shade[0];
            const other = (n) => ((n ? br : bl) || (n ? right : left)[0].w ? 0 : uneven(F, dx ? c : a + n, dx ? a + n : c, ya, yb, foot, head));
            const [p0, p1] = [at(left[0]), at(right[0])], ends = p0 < p1 ? other(0) | (other(1) << 2) : other(1) | (other(0) << 2), ex = [skin[0], skin[1], ends, 0.4 * Math.min(0.95, l0)];
            const put1 = (q) => {
              let m = [own[1], -own[0]];
              if (m[0] * nx + m[1] * nz < 0) m = [-m[0], -m[1]];
              if (m[0] * nx + m[1] * nz < 0.05) m = [nx, nz];
              const y = q.y + (q.y === sa ? -LAP : q.y === sb ? LAP : 0);
              return vert(B, [q.x, y, q.z], [m[0], 0, m[1]], [q.x * along[0] + q.z * along[1], y], kindOf(d, shade[0].riser), [shade[q.n].foot, shade[q.n].top, Math.min(p0, p1), Math.max(p0, p1)], ex);
            };
            const l = left.map(put1), w = right.map(put1), out = -(right[0].z - left[0].z) * nx + (right[0].x - left[0].x) * nz > 0;   // winding by the side it looks to
            for (let i = 0, k = 0; i + 1 < l.length || k + 1 < w.length;) {
              const up = k + 1 >= w.length || (i + 1 < l.length && left[i + 1].y <= right[k + 1].y), t = up ? [l[i], w[k], l[i + 1]] : [l[i], w[k], w[k + 1]];
              if (up) i++; else k++;
              B.idx.push(t[0], t[out ? 1 : 2], t[out ? 2 : 1]);
            }
            return;
          }
          const E = [-1, 1].map((e) => shadeAt(x, z, s, d, e, ya, yb)), { foot: bot, top } = E[0];
          const shutBy = (e) => yb - ya > 0.5 && !F.look(x + (dz ? e : 0), z + (dx ? e : 0)).some((t) => t.lo < yb - 0.05 && t.hi > ya + 0.05);
          if (E[0].slant) {
            const p = (n, h) => (axis === 0 ? [c, h, a + n] : [a + n, h, c]), nor = axis === 0 ? [look, 0, 0] : [0, 0, look];
            const foot = E.map((q) => q.foot), head = E.map((q) => q.top);
            const ends = [-1, 1].reduce((n, e, k) => n | (((k ? br : bl) ? 0 : runsOut(F, x, z, d, e, ya, yb, foot[k], head[k])) << (2 * k)) | (!(k ? cr : cl) && shutBy(e) ? 16 << k : 0), 0), ex = [skin[0], skin[1], ends, 0.4 * Math.min(0.95, 1 - cl - cr)], n0 = cl || -LAP, n1 = 1 - (cr || -LAP), mix = (q, n) => (Math.abs(q[0]) > 9000 || q[0] === q[1] ? q[0] : q[0] + (q[1] - q[0]) * Math.min(1, Math.max(0, n)));
            const at = [[n0, sa - LAP], [n1, sa - LAP], [n1, sb + LAP], [n0, sb + LAP]].map(([n, h]) => vert(B, p(n, h), nor, [a + n, h], KIND.wall, [mix(foot, n), mix(head, n), a + cl, a + 1 - cr], ex));
            if ((axis === 0) === (look > 0)) B.idx.push(at[0], at[2], at[1], at[0], at[3], at[2]); else B.idx.push(at[0], at[1], at[2], at[0], at[2], at[3]);
            return;
          }
          // it is dark in a corner. One that is there on a part of the height only, above a floor beside it or under a ceiling, is none:
          // its shadow would break off
          const kind = kindOf(d, E[0].riser);
          cellsOf(walls, `${d}|${c}|${sa}|${sb}|${ya}|${yb}|${bot}|${top}|${kind}|${skin.join()}|${B.now.join()}`, { kind, skin: B.now, d, axis, c, y0: sa, y1: sb, ya, yb, look, bot, top, ex: skin }).set(a, [!cl && shutBy(-1), !cr && shutBy(1), cl, cr]);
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
        const slope = sloped(x, z, wl, depth), deep = (a, c) => (slope ? slope(a, c) : depth);
        const cuts = bows(x, z, wl), poly = (list) => { const base = W.pos.length / 3; for (const [a, c] of list) { W.pos.push(a, wl, c); W.depth.push(deep(a, c)); } for (let k = 1; k + 1 < list.length; k++) { const [i, j] = [list[k], list[k + 1]], up = (i[0] - list[0][0]) * (j[1] - list[0][1]) - (i[1] - list[0][1]) * (j[0] - list[0][0]) > 0; W.idx.push(base, base + (up ? k + 1 : k), base + (up ? k : k + 1)); } };
        for (const { tris } of gains(cuts)) tris.forEach(poly);
        if (cuts.some((q) => q?.off)) { const ring = left(x, z, wl, cuts); poly([[x + 0.5, z + 0.5], ...ring, ring[0]]); continue; }
        if (p) { const base = W.pos.length / 3; for (const [a, c] of p) { W.pos.push(a, wl, c); W.depth.push(deep(a, c)); } W.idx.push(base, base + 2, base + 1, base, base + 3, base + 2); } else if (slope) { waterQuad(W, x, z, x + 1, z + 1, wl, 0); W.depth.splice(-4, 4, slope(x, z), slope(x + 1, z), slope(x + 1, z + 1), slope(x, z + 1)); } else cellsOf(wet, `${wl}|${depth}|${own[0]}`, { y: wl, depth, look: own[0] }).set((z - z0) * CHUNK + x - x0, true);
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
    const goes = (a, e) => { const [x, z] = g.axis === 0 ? [here, a] : [a, here], n = runsOut(F, x, z, g.d, e, g.ya, g.yb, g.bot, lip ? -NONE : g.top); if (!lip) return n;
      // (the shadow under the lip of a step, where the wall beside goes on higher or is the side of a flight)
      const X = x + (g.axis ? e : 0), Z = z + (g.axis ? 0 : e), P = X + SIDES[g.d][0], Q = Z + SIDES[g.d][1], on = F.look(P, Q).find((t) => t.lo < g.yb + 0.1 && t.hi > g.yb + 0.1);
      return airAt(F, X, Z, g.yb + 0.1) && (!on || (Math.abs(on.lo - g.yb) < 0.05 && climbs(F, P, Q, on).some((q) => (q & 1) !== (g.d & 1)))) ? n | 2 : n;
    };
    // (64, 128: the riser of a step, and a plain wall in one plane with it, or a rounded corner, goes on there. With 2, 8 unless that
    // wall is but a step high too: the lip above throws the same shadow on both then)
    const plain = (a, e) => { const [x, z] = g.axis === 0 ? [here, a + e] : [a + e, here], h = g.yb - 0.06, q = F.look(x, z).find((t) => t.lo < h && t.hi > h); if (!q || airAt(F, x + SIDES[g.d][0], z + SIDES[g.d][1], h) || (Math.abs(q.lo - g.ya) < 0.05 && stepSides(F, x, z, q)?.includes(g.d))) return 0; return g.yb - q.lo <= 0.45 && airAt(F, x + SIDES[g.d][0], z + SIDES[g.d][1], g.yb + 0.1) ? 1 : 2; };
    const on = g.kind === KIND.step ? [[0, 64, 66][first[2] || bent(a0) ? 1 : plain(a0, -1)], [0, 128, 136][lastBits[3] || bent(a1) ? 1 : plain(a1 - 1, 1)]] : [0, 0], ends = on[0] | on[1] | (first[2] || bent(a0) ? 0 : goes(a0, -1)) | ((lastBits[3] || bent(a1) ? 0 : goes(a1 - 1, 1)) << 2) | (first[0] ? 16 : 0) | (lastBits[1] ? 32 : 0);
    made(B, g.skin);
    wall(B, g.axis, g.c, a0 + (first[2] || -LAP), a1 - (lastBits[3] || -LAP), g.y0 - LAP, g.y1 + LAP, g.look, g.kind, [g.bot, g.top, a0 + first[2], a1 - lastBits[3]], [g.ex[0], g.ex[1], ends, 0.4 * Math.min(0.95, a1 - a0 - first[2] - lastBits[3])]);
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
    made(B, g.skin);
    face(B, [[x0, g.y, z0], [x1, g.y, z0], [x1, g.y, z1], [x0, g.y, z1]], [0, g.up, 0], [[a + e, b + e], [c - e, b + e], [c - e, d - e], [a + e, d - e]], g.kind, g.ao, g.ex);
  });
  for (const g of wet.values()) rects(g.cells, (a, b, c, d) => { flows(W, g.look); waterQuad(W, a, b, c, d, g.y, g.depth); });
  flows(W, 0);

  for (const q of F.slides ?? []) if (Math.floor(q.x / CHUNK) * CHUNK === x0 && Math.floor(q.z / CHUNK) * CHUNK === z0) slide(B, q);
  for (const q of F.ladders ?? []) if (Math.floor(q.x / CHUNK) * CHUNK === x0 && Math.floor(q.z / CHUNK) * CHUNK === z0) ladder(B, q);
  for (const q of F.arches ?? []) if (Math.floor(q.x / CHUNK) * CHUNK === x0 && Math.floor(q.z / CHUNK) * CHUNK === z0) { made(B, skinBy(Math.floor(q.x), Math.floor(q.z), q.y + 0.5)); arch(B, q); }
  // what a patch, or a style of open space, draws itself: turned and put where the patch is. A normal for the whole face, or one for each point
  for (const q of F.patches ?? []) if ((SPACES[q.name] ?? STYLES[q.name])?.dress && Math.floor(q.x / CHUNK) === cx && Math.floor(q.z / CHUNK) === cz) {
    const own = F.skin(q.x, q.z, { k: 0, lo: 0 });
    const T = turner(q, q.X, q.Z, q.turn), at = ([x, y, z]) => { const [a, c] = T.point(x, z); return [a, y + q.Y, c]; }, to = ([x, y, z]) => { const [a, c] = T.way(x, z); return [a, y, c]; };
    (SPACES[q.name] ?? STYLES[q.name]).dress((p, n, uvs, kind, ao = FREE, ex = ZERO, white = false) => {
      const each = Array.isArray(n[0]), first = B.pos.length / 3;
      made(B, own, white ? 3 : 0);
      face(B, p.map(at), to(each ? n[0] : n), uvs, kind, kind === KIND.floor || kind === KIND.ceiling ? ZERO : ao, ex);
      if (each) n.forEach((m, k) => B.nor.splice((first + k) * 3, 3, ...to(m)));
    }, q.args, KIND);
  }
  if (mine) {
    for (const c of mine.columns) { const own = skinBy(Math.floor(c.x), Math.floor(c.z), c.kind === 'pit' ? c.top + 0.3 : c.y0 + 0.5); if (c.kind === 'pit') { made(B, own); flows(W, own[0]); pit(B, W, c); } else { made(B, own, 2); column(F, B, c); } }
    for (const w of mine.windows) { made(B, skinBy(w.x, w.z, w.y0 + 0.5)); window_(B, w, G); }
    for (const l of mine.lamps) { made(B, skinBy(Math.floor(l.x), Math.floor(l.z), l.y - 0.3)); lamp(F, B, l); }
  }
  return { solid: pack(B), glow: pack(G), water: { pos: new Float32Array(W.pos), depth: new Float32Array(W.depth), look: new Float32Array(W.look), idx: new Uint32Array(W.idx) } };
}

// the water's surface, seen from above and from below (its material draws both sides)
function waterQuad(W, x0, z0, x1, z1, y, depth) {
  const base = W.pos.length / 3;
  for (const [x, z] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { W.pos.push(x, y, z); W.depth.push(depth); }
  W.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
}

function pack(B) {
  fill(B);
  return { pos: new Float32Array(B.pos), nor: new Float32Array(B.nor), uv: new Float32Array(B.uv), kind: new Float32Array(B.kind), ao: new Float32Array(B.ao), ex: new Float32Array(B.ex), skin: new Float32Array(B.skin), idx: new Uint32Array(B.idx) };
}

// ---------- the landmarks ----------
export const forgetIndex = (F) => indexes.delete(F);
export function meshMarks(F, marks = F.marks) {
  return marks.map((m) => {
    const kind = m.kind ?? markOf(m.n)?.kind;
    const B = buffer(), { x, z } = m.out ?? m, col = F.look(x, z);
    const s = col[0] ?? { lo: m.y, hi: m.y + 19 }; made(B, F.skin(Math.floor(x), Math.floor(z), { k: 0, lo: m.y }));
    const y = m.out ? cm(m.out.y) : cm(s.lo), top = cm(col.at(-1)?.hi ?? s.hi);
    if (kind === 'core') {
      // A monumental hollow column with a walkable doorway at ground level and a glowing circular well straight to the skylight
      const H = m.hall ?? { rIn: 1.8, rOut: 2.6, doorH: 3.2, doorVis: 0.54, doorAngle: 0 };
      const { rIn, rOut, doorH, doorVis, doorAngle } = H, rBase = rOut + 0.45, dTop = cm(y + doorH);
      const a0 = doorAngle + doorVis, a1 = doorAngle + Math.PI * 2 - doorVis;
      const radialWall = (a, ra, rb, ya, yb, sign) => {
        const c = Math.cos(a), sn = Math.sin(a), n = [sign * sn, 0, -sign * c], len = rb - ra;
        face(B, [[x + c * ra, ya, z + sn * ra], [x + c * rb, ya, z + sn * rb], [x + c * rb, yb, z + sn * rb], [x + c * ra, yb, z + sn * ra]], n, [[0, ya], [len, ya], [len, yb], [0, yb]], KIND.wall, [ya === y ? y : NONE, yb === dTop ? dTop : -NONE, NONE, NONE]);
      };
      // Outer shell below lintel (broken for doorway) + base plinth with clean radial end caps
      arcTurned(B, x, z, [[rOut, y], [rOut, dTop]], a0, a1, 1, KIND.round, [y, -NONE, NONE, NONE], 40);
      arcTurned(B, x, z, [[rBase, y], [rBase, y + 0.5]], a0, a1, 1, KIND.round, [y, -NONE, NONE, NONE], 40);
      arcDisc(B, x, z, rOut, rBase, y + 0.5, a0, a1, 1, KIND.round, 40);
      radialWall(a0, rOut, rBase, y, y + 0.5, 1);
      radialWall(a1, rOut, rBase, y, y + 0.5, -1);
      // Outer shell above lintel (full ring up into skylight drum) + banded ribs every 4.8 m
      turned(B, x, z, [[rOut, dTop], [rOut, top + 0.25]], 1, KIND.round, [NONE, top, NONE, NONE], 48);
      for (let h = y + 4.8; h < top - 1; h += 4.8) {
        turned(B, x, z, [[rOut + 0.22, h], [rOut + 0.22, h + 0.32]], 1, KIND.round, FREE, 48);
        disc(B, x, z, rOut, rOut + 0.22, h + 0.32, 1, KIND.round, 48);
        disc(B, x, z, rOut, rOut + 0.22, h, -1, KIND.round, 48);
      }
      // Doorway jambs & lintel soffit connecting outer and inner walls
      radialWall(a0, rIn, rOut, y, dTop, 1);
      radialWall(a1, rIn, rOut, y, dTop, -1);
      arcDisc(B, x, z, rIn, rOut, dTop, doorAngle - doorVis, doorAngle + doorVis, -1, KIND.ceiling, 12);
      // Inner cylindrical well: tiled lower/mid wall with subtle vertical rings, opening into a blazing white sky well at the top
      const glowFrom = Math.max(dTop + 1, top - 5.5), wellTop = cm(top + 1.8);
      arcTurned(B, x, z, [[rIn, y], [rIn, dTop]], a0, a1, -1, KIND.round, [y, -NONE, NONE, NONE], 36);
      turned(B, x, z, [[rIn, dTop], [rIn, glowFrom]], -1, KIND.round, [NONE, -NONE, NONE, NONE], 40);
      for (let h = y + 4.8; h < glowFrom - 0.6; h += 4.8) {
        turned(B, x, z, [[rIn - 0.08, h], [rIn - 0.08, h + 0.22]], -1, KIND.round, FREE, 40);
        disc(B, x, z, rIn - 0.08, rIn, h + 0.22, 1, KIND.round, 40);
        disc(B, x, z, rIn - 0.08, rIn, h, -1, KIND.round, 40);
      }
      turned(B, x, z, [[rIn, glowFrom], [rIn, wellTop]], -1, KIND.tube, [glowFrom, wellTop, NONE, NONE], 40, [0, 1, 0, 0]);
      disc(B, x, z, 0, rIn, wellTop, -1, KIND.tube, 40, [glowFrom, wellTop, NONE, NONE], [1, 1, 0, 0]);
    } else if (kind === 'skylight') {
      // Giant skylight replaces the old white funnel: ceiling opening is drawn by lamp(), soft static shaft by meshBeams()
    } else if (kind === 'inverted' && m.hall) {
      // A complete upside-down swimming pool suspended from the ceiling: basin walls, green waterline, tiled lane lines,
      // floating lane ropes, inverted steel ladders, inverted diving tower & board, and starting blocks.
      const H = m.hall, { axis, deckHx, deckHz, poolHx, poolHz, top, bedY, deckY, waterY, diveSign, hasDive, lanes, ladderAt } = H;
      const deckL = axis === 0 ? deckHx : deckHz, deckW = axis === 0 ? deckHz : deckHx;
      const poolL = axis === 0 ? poolHx : poolHz, poolW = axis === 0 ? poolHz : poolHx;
      const pt = (u, h, v) => (axis === 0 ? [x + u, h, z + v] : [x + v, h, z + u]);
      const rBox = (u0, y0, v0, u1, y1, v1, k, skip = '', ex = ZERO) => {
        const a0 = Math.min(u0, u1), a1 = Math.max(u0, u1), b0 = Math.min(v0, v1), b1 = Math.max(v0, v1);
        if (axis === 0) box(B, x + a0, y0, z + b0, x + a1, y1, z + b1, k, skip, ex);
        else box(B, x + b0, y0, z + a0, x + b1, y1, z + a1, k, skip, ex);
      };
      const rFlat = (u0, v0, u1, v1, h, up, k, ex = ZERO) => {
        const a0 = Math.min(u0, u1), a1 = Math.max(u0, u1), b0 = Math.min(v0, v1), b1 = Math.max(v0, v1);
        if (axis === 0) flat(B, x + a0, z + b0, x + a1, z + b1, h, up, k, ZERO, ex);
        else flat(B, x + b0, z + a0, x + b1, z + a1, h, up, k, ZERO, ex);
      };
      const rWallU = (u, v0, v1, y0, y1, s, k, ao = FREE, ex = ZERO) => {
        const b0 = Math.min(v0, v1), b1 = Math.max(v0, v1);
        if (axis === 0) wall(B, 0, x + u, z + b0, z + b1, y0, y1, s, k, ao, ex);
        else wall(B, 1, z + u, x + b0, x + b1, y0, y1, s, k, ao, ex);
      };
      const rWallV = (v, u0, u1, y0, y1, s, k, ao = FREE, ex = ZERO) => {
        const a0 = Math.min(u0, u1), a1 = Math.max(u0, u1);
        if (axis === 0) wall(B, 1, z + v, x + a0, x + a1, y0, y1, s, k, ao, ex);
        else wall(B, 0, x + v, z + a0, z + a1, y0, y1, s, k, ao, ex);
      };
      const seaEx = [9999, 2, 0, 0], bandEx = [cm(waterY + 0.42), 1, 0, 0];
      // Outer skirt walls up to the real ceiling + inverted tiled deck surround
      rWallU(-deckL, -deckW, deckW, deckY, top + 0.04, -1, KIND.wall, [NONE, top, NONE, NONE]);
      rWallU(deckL, -deckW, deckW, deckY, top + 0.04, 1, KIND.wall, [NONE, top, NONE, NONE]);
      rWallV(-deckW, -deckL, deckL, deckY, top + 0.04, -1, KIND.wall, [NONE, top, NONE, NONE]);
      rWallV(deckW, -deckL, deckL, deckY, top + 0.04, 1, KIND.wall, [NONE, top, NONE, NONE]);
      rFlat(-deckL, -deckW, -poolL, deckW, deckY, -1, KIND.floor);
      rFlat(poolL, -deckW, deckL, deckW, deckY, -1, KIND.floor);
      rFlat(-poolL, -deckW, poolL, -poolW, deckY, -1, KIND.floor);
      rFlat(-poolL, poolW, poolL, deckW, deckY, -1, KIND.floor);
      // Coping lip around the inverted pool rim
      const cp = 0.22, ch = 0.09;
      rBox(-poolL - cp, deckY - ch, -poolW - cp, -poolL, deckY, poolW + cp, KIND.wall, 'y1');
      rBox(poolL, deckY - ch, -poolW - cp, poolL + cp, deckY, poolW + cp, KIND.wall, 'y1');
      rBox(-poolL, deckY - ch, -poolW - cp, poolL, deckY, -poolW, KIND.wall, 'y1');
      rBox(-poolL, deckY - ch, poolW, poolL, deckY, poolW + cp, KIND.wall, 'y1');
      // Four inner basin walls with inverted green-mosaic waterline band + recessed underwater strip lights
      rWallU(-poolL, -poolW, poolW, deckY, bedY, 1, KIND.wall, FREE, bandEx);
      rWallU(poolL, -poolW, poolW, deckY, bedY, -1, KIND.wall, FREE, bandEx);
      rWallV(-poolW, -poolL, poolL, deckY, bedY, 1, KIND.wall, FREE, bandEx);
      rWallV(poolW, -poolL, poolL, deckY, bedY, -1, KIND.wall, FREE, bandEx);
      for (const s of [-1, 1]) for (let k = 0; k < 4; k++) {
        const lu = -poolL + ((k + 0.5) / 4) * (2 * poolL);
        rWallV(s * (poolW - 0.02), lu - 0.38, lu + 0.38, waterY + 0.82, waterY + 1.18, -s, KIND.lamp);
      }
      // Inverted pool floor + dark-teal swimming lane lines, T-bars & end-wall target crosses
      rFlat(-poolL, -poolW, poolL, poolW, bedY, -1, KIND.floor);
      const laneW = (2 * poolW) / lanes, barU = Math.max(1.5, poolL - 1.25);
      for (let k = 0; k < lanes; k++) {
        const vc = -poolW + (k + 0.5) * laneW;
        rFlat(-barU, vc - 0.14, barU, vc + 0.14, bedY - 0.015, -1, KIND.floor, seaEx);
        for (const s of [-1, 1]) {
          rFlat(s * barU - 0.14, vc - 0.62, s * barU + 0.14, vc + 0.62, bedY - 0.015, -1, KIND.floor, seaEx);
          rWallU(s * (poolL - 0.02), vc - 0.45, vc + 0.45, waterY + 1.05, waterY + 1.25, -s, KIND.wall, FREE, seaEx);
          rWallU(s * (poolL - 0.02), vc - 0.10, vc + 0.10, waterY + 0.72, waterY + 1.58, -s, KIND.wall, FREE, seaEx);
        }
      }
      // Floating lane ropes with alternating cyan & white buoys suspended at the downward water surface
      const buoyY = waterY - 0.04, buoyStep = 0.62;
      for (let k = 1; k < lanes; k++) {
        const vr = -poolW + k * laneW;
        tube(B, pt(-poolL, buoyY, vr), pt(poolL, buoyY, vr), 0.016, 6);
        let idx = 0;
        for (let u = -poolL + 0.35; u < poolL - 0.35; u += buoyStep, idx++) {
          const endZone = Math.abs(u) > poolL - 2.6;
          const col = endZone ? (idx % 2 ? [0.85, 0.24, 0.22, 0] : [0.94, 0.96, 0.98, 0]) : (idx % 2 ? [0.10, 0.58, 0.78, 0] : [0.92, 0.96, 0.98, 0]);
          rBox(u - 0.20, buoyY - 0.065, vr - 0.065, u + 0.20, buoyY + 0.065, vr + 0.065, KIND.slide, '', col);
        }
      }
      // Four upside-down curved steel pool ladders gripping the inverted deck & climbing UP into the water
      const invLadder = (uPos, vSide) => {
        const atL = (du, out, h) => pt(uPos + du, h, vSide * (poolW - out));
        const R = 0.032, topRung = Math.min(bedY - 0.3, deckY + 2.1);
        for (const du of [-0.30, 0.30]) {
          const line = [[-0.56, deckY], [-0.56, deckY - 0.74]];
          for (let k = 1; k < 8; k++) { const a = (k / 8) * Math.PI; line.push([-0.21 - 0.35 * Math.cos(a), deckY - 0.74 - 0.28 * Math.sin(a)]); }
          line.push([0.14, deckY - 0.74], [0.14, topRung], [0.02, topRung + 0.06]);
          for (let k = 0; k + 1 < line.length; k++) tube(B, atL(du, ...line[k]), atL(du, ...line[k + 1]), R, 8);
          tube(B, atL(du, -0.56, deckY), atL(du, -0.56, deckY - 0.04), 0.065, 10);
        }
        for (let h = deckY + 0.22; h < topRung - 0.1; h += 0.32) {
          for (const d of [0.10, 0.15]) tube(B, atL(-0.30, d, h), atL(0.30, d, h), 0.018, 6);
        }
      };
      for (const vSide of [-1, 1]) for (const lu of ladderAt ?? []) invLadder(lu, vSide);
      // Upside-down diving tower & cantilevered diving board hanging downward from one end
      if (hasDive) {
        const s = diveSign, inn = -s, uEdge = s * poolL, uBack = uEdge - inn * 1.1;
        const towerBot = deckY - 2.65, boardBot = deckY - 2.82, uTip = uEdge + inn * 4.0;
        // Solid stepped white-tiled pedestal hanging down from the inverted deck (no floating treads)
        rBox(uEdge - inn * 0.92, towerBot, -0.46, uEdge + inn * 0.18, deckY, 0.46, KIND.wall, 'y1');
        for (let st = 0; st < 5; st++) {
          const sy = deckY - 0.44 * (st + 1), su0 = uEdge - inn * (0.92 + 0.24 * (st + 1)), su1 = uEdge - inn * (0.92 + 0.24 * st);
          rBox(su0, sy, -0.36, su1, deckY, 0.36, KIND.wall, 'y1');
          rFlat(su0, -0.36, su1, 0.36, sy, -1, KIND.floor);
        }
        // Cantilevered white diving board + dark-teal non-slip underside strip + steel fulcrum
        rBox(uBack, boardBot, -0.38, uTip, towerBot, 0.38, KIND.floor);
        rFlat(uEdge + inn * 0.2, -0.32, uTip - inn * 0.08, 0.32, boardBot - 0.012, -1, KIND.floor, seaEx);
        tube(B, pt(uEdge + inn * 0.65, towerBot + 0.08, -0.42), pt(uEdge + inn * 0.65, towerBot + 0.08, 0.42), 0.045, 10, 3);
        // Brushed-steel upside-down handrails hanging down below the diving board & climbing back up the steps
        const railY = boardBot - 0.92, uRailEnd = uEdge + inn * 2.25, uStepTop = uEdge - inn * 2.12;
        for (const rv of [-0.36, 0.36]) {
          tube(B, pt(uBack, railY, rv), pt(uRailEnd, railY, rv), 0.028, 8, 3);
          tube(B, pt(uBack, boardBot - 0.48, rv), pt(uRailEnd, boardBot - 0.48, rv), 0.016, 6, 3);
          tube(B, pt(uBack, railY, rv), pt(uStepTop, deckY - 0.92, rv), 0.026, 8, 3);
          tube(B, pt(uStepTop, deckY, rv), pt(uStepTop, deckY - 0.92, rv), 0.024, 8);
          for (const pu of [uBack + inn * 0.08, uEdge, uRailEnd - inn * 0.06]) tube(B, pt(pu, boardBot, rv), pt(pu, railY, rv), 0.024, 8);
          tube(B, pt(uBack, deckY, rv), pt(uBack, railY, rv), 0.028, 8);
        }
      }
      // Upside-down starting blocks along the opposite end, one per lane
      const opp = -diveSign, uOpp = opp * (poolL + 0.52);
      for (let k = 0; k < lanes; k++) {
        const vc = -poolW + (k + 0.5) * laneW;
        rBox(uOpp - 0.28, deckY - 0.72, vc - 0.28, uOpp + 0.28, deckY, vc + 0.28, KIND.wall, 'y1');
        rBox(uOpp - 0.34, deckY - 0.82, vc - 0.32, uOpp + 0.34, deckY - 0.72, vc + 0.32, KIND.floor);
        tube(B, pt(uOpp - opp * 0.32, deckY - 0.78, vc - 0.24), pt(uOpp - opp * 0.32, deckY - 0.78, vc + 0.24), 0.018, 6, 3);
      }
    } else if (kind === 'broken' && m.hall) {
      // Empty shaft: staggered cantilevered white-tiled broken stairs, doorless balconies, and giant dark upper wall openings
      const H = m.hall;
      // Exact wall-frame mapping matching js/field-halls.js toWorld(): inward moves by -dx*inn / -dz*inn
      const wPt = (d, wallOff, u, h, inn) => {
        const [dx, dz] = SIDES[d], ux = -dz, uz = dx;
        return [x + (dx ? wallOff - dx * inn : ux * u), h, z + (dz ? wallOff - dz * inn : uz * u)];
      };
      const wBox = (d, wallOff, u0, y0, in0, u1, y1, in1, k, skip = '') => {
        const p0 = wPt(d, wallOff, u0, y0, in0), p1 = wPt(d, wallOff, u1, y1, in1);
        box(B, Math.min(p0[0], p1[0]), Math.min(y0, y1), Math.min(p0[2], p1[2]), Math.max(p0[0], p1[0]), Math.max(y0, y1), Math.max(p0[2], p1[2]), k, skip);
      };
      const railSeg = (p, q, posts = 2) => {
        const topP = [p[0], p[1] + 0.95, p[2]], topQ = [q[0], q[1] + 0.95, q[2]];
        const midP = [p[0], p[1] + 0.50, p[2]], midQ = [q[0], q[1] + 0.50, q[2]];
        tube(B, topP, topQ, 0.027, 8, 3);
        tube(B, midP, midQ, 0.014, 6, 3);
        for (let k = 0; k <= posts; k++) {
          const t = k / posts;
          const bx = p[0] + (q[0] - p[0]) * t, by = p[1] + (q[1] - p[1]) * t, bz = p[2] + (q[2] - p[2]) * t;
          tube(B, [bx, by, bz], [bx, by + 0.95, bz], 0.02, 6);
        }
      };

      // 1. Giant dark upper wall openings (parallax deep-recessed pitch-black tunnels + crisp white-tiled surround frame)
      // Align quad +u with shader's along2 = vec3(abs(n.z), 0, abs(n.x)) so 3D perspective parallax is exact on all 4 walls
      for (const v of H.voids ?? []) {
        const [dx, dz] = SIDES[v.d], n = [-dx, 0, -dz], hx = (v.u1 - v.u0) / 2, hy = (v.y1 - v.y0) / 2;
        const uMid = (v.u0 + v.u1) / 2, yMid = (v.y0 + v.y1) / 2;
        const [cx, , cz] = wPt(v.d, v.wallOff, uMid, yMid, 0.025);
        const ax = Math.abs(n[2]), az = Math.abs(n[0]);
        const qAt = (du, dv) => [cx + ax * du, yMid + dv, cz + az * du];
        face(B, [qAt(-hx, -hy), qAt(hx, -hy), qAt(hx, hy), qAt(-hx, hy)], n, [[-hx, -hy], [hx, -hy], [hx, hy], [-hx, hy]], KIND.pane, ZERO, [hx, hy, 0.03, -1.0]);
        // Crisp proud white-tiled lintel & jamb architrave frame around the dark void
        const fw = 0.26, fd = 0.18;
        wBox(v.d, v.wallOff, v.u0 - fw, v.y1, 0, v.u1 + fw, v.y1 + fw, fd, KIND.wall);
        wBox(v.d, v.wallOff, v.u0 - fw, v.y0 - fw, 0, v.u1 + fw, v.y0, fd, KIND.wall);
        wBox(v.d, v.wallOff, v.u0 - fw, v.y0, 0, v.u0, v.y1, fd, KIND.wall);
        wBox(v.d, v.wallOff, v.u1, v.y0, 0, v.u1 + fw, v.y1, fd, KIND.wall);
      }

      // 2. Doorless white-tiled cantilevered balconies (blank wall behind, stepped corbel underside, 3-sided steel railings)
      for (const b of H.balconies ?? []) {
        wBox(b.d, b.wallOff, b.u0, b.y - 0.36, 0, b.u1, b.y, b.proj, KIND.wall, 'y1,y0');
        const c0 = wPt(b.d, b.wallOff, b.u0, b.y, 0), c1 = wPt(b.d, b.wallOff, b.u1, b.y, b.proj);
        flat(B, Math.min(c0[0], c1[0]), Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), Math.max(c0[2], c1[2]), b.y, 1, KIND.floor);
        flat(B, Math.min(c0[0], c1[0]), Math.min(c0[2], c1[2]), Math.max(c0[0], c1[0]), Math.max(c0[2], c1[2]), b.y - 0.36, -1, KIND.ceiling);
        wBox(b.d, b.wallOff, b.u0 + 0.25, b.y - 0.72, 0, b.u1 - 0.25, b.y - 0.36, b.proj * 0.55, KIND.wall, 'y1');
        const pL0 = wPt(b.d, b.wallOff, b.u0 + 0.08, b.y, 0.08), pL1 = wPt(b.d, b.wallOff, b.u0 + 0.08, b.y, b.proj - 0.08);
        const pR0 = wPt(b.d, b.wallOff, b.u1 - 0.08, b.y, 0.08), pR1 = wPt(b.d, b.wallOff, b.u1 - 0.08, b.y, b.proj - 0.08);
        railSeg(pL0, pL1, 2);
        railSeg(pR0, pR1, 2);
        railSeg(pL1, pR1, Math.max(2, Math.round((b.u1 - b.u0) / 1.4)));
      }

      // 3. Staggered cantilevered white-tiled broken staircases: crisp treads, shaded risers, smooth sloped soffit & sheared broken ends
      for (const st of H.stairs ?? []) {
        const N = st.steps, rise = (st.y1 - st.y0) / N, slab = 0.42;
        const [dx, dz] = SIDES[st.d], ux = -dz, uz = dx;
        if (st.mode === 'jut') {
          const run = st.proj / N;
          const yStart = st.dir > 0 ? st.y0 : st.y1, yEnd = st.dir > 0 ? st.y1 : st.y0;
          const bot0 = yStart - slab, bot1 = yEnd - slab;
          const slopeLen = Math.hypot(st.proj, bot1 - bot0) || 1;
          const sofN = [-dx * (-(bot1 - bot0) / slopeLen), -st.proj / slopeLen, -dz * (-(bot1 - bot0) / slopeLen)];
          // Smooth sloped plaster soffit underneath
          const sA = wPt(st.d, st.wallOff, st.u0, bot0, 0), sB = wPt(st.d, st.wallOff, st.u1, bot0, 0);
          const sC = wPt(st.d, st.wallOff, st.u1, bot1, st.proj), sD = wPt(st.d, st.wallOff, st.u0, bot1, st.proj);
          face(B, [sA, sB, sC, sD], sofN, [[0, 0], [st.u1 - st.u0, 0], [st.u1 - st.u0, slopeLen], [0, slopeLen]], KIND.ceiling, ZERO);
          // Crisp sheared vertical broken end face at tip (inDist = st.proj)
          const eA = wPt(st.d, st.wallOff, st.u0, bot1, st.proj), eB = wPt(st.d, st.wallOff, st.u1, bot1, st.proj);
          const eC = wPt(st.d, st.wallOff, st.u1, yEnd, st.proj), eD = wPt(st.d, st.wallOff, st.u0, yEnd, st.proj);
          face(B, [eA, eB, eC, eD], [-dx, 0, -dz], [[st.u0, bot1], [st.u1, bot1], [st.u1, yEnd], [st.u0, yEnd]], KIND.wall, FREE);
          for (let k = 0; k < N; k++) {
            const in0 = k * run, in1 = (k + 1) * run;
            const sy = st.dir > 0 ? st.y0 + (k + 1) * rise : st.y1 - k * rise;
            const b0 = bot0 + (bot1 - bot0) * (k / N), b1 = bot0 + (bot1 - bot0) * ((k + 1) / N);
            // White-tiled tread (KIND.floor)
            const q0 = wPt(st.d, st.wallOff, st.u0, sy, in0), q1 = wPt(st.d, st.wallOff, st.u1, sy, in1);
            flat(B, Math.min(q0[0], q1[0]), Math.min(q0[2], q1[2]), Math.max(q0[0], q1[0]), Math.max(q0[2], q1[2]), sy, 1, KIND.floor);
            // Shaded riser (KIND.step so steps separate sharply from treads)
            const rIn = st.dir > 0 ? in0 : in1, rN = st.dir > 0 ? [dx, 0, dz] : [-dx, 0, -dz];
            if ((st.dir > 0 && k > 0) || (st.dir < 0 && k < N - 1)) {
              const rA = wPt(st.d, st.wallOff, st.u0, sy - rise, rIn), rB = wPt(st.d, st.wallOff, st.u1, sy - rise, rIn);
              const rC = wPt(st.d, st.wallOff, st.u1, sy, rIn), rD = wPt(st.d, st.wallOff, st.u0, sy, rIn);
              face(B, [rA, rB, rC, rD], rN, [[st.u0, sy - rise], [st.u1, sy - rise], [st.u1, sy], [st.u0, sy]], KIND.step, FREE);
            }
            // Side cheeks (KIND.wall) connecting tread down to smooth sloped soffit
            for (const [su, sgn] of [[st.u0, -1], [st.u1, 1]]) {
              const cA = wPt(st.d, st.wallOff, su, b0, in0), cB = wPt(st.d, st.wallOff, su, b1, in1);
              const cC = wPt(st.d, st.wallOff, su, sy, in1), cD = wPt(st.d, st.wallOff, su, sy, in0);
              face(B, [cA, cB, cC, cD], [ux * sgn, 0, uz * sgn], [[in0, b0], [in1, b1], [in1, sy], [in0, sy]], KIND.wall, FREE);
            }
          }
          const ya = st.dir > 0 ? st.y0 + rise : st.y1, yb = st.dir > 0 ? st.y1 : st.y0 + rise;
          for (const ru of [st.u0 + 0.08, st.u1 - 0.08]) {
            railSeg(wPt(st.d, st.wallOff, ru, ya, 0.08), wPt(st.d, st.wallOff, ru, yb, st.proj - 0.08), 3);
          }
        } else {
          const len = st.u1 - st.u0, run = len / N;
          const yStart = st.dir > 0 ? st.y0 : st.y1, yEnd = st.dir > 0 ? st.y1 : st.y0;
          const bot0 = yStart - slab, bot1 = yEnd - slab;
          const slopeLen = Math.hypot(len, bot1 - bot0) || 1;
          const sofN = [ux * (-(bot1 - bot0) / slopeLen), -len / slopeLen, uz * (-(bot1 - bot0) / slopeLen)];
          // Smooth sloped soffit underneath
          const sA = wPt(st.d, st.wallOff, st.u0, bot0, 0), sB = wPt(st.d, st.wallOff, st.u0, bot0, st.proj);
          const sC = wPt(st.d, st.wallOff, st.u1, bot1, st.proj), sD = wPt(st.d, st.wallOff, st.u1, bot1, 0);
          face(B, [sA, sB, sC, sD], sofN, [[0, 0], [st.proj, 0], [st.proj, slopeLen], [0, slopeLen]], KIND.ceiling, ZERO);
          // Sheared vertical broken end faces at BOTH ends (u0 and u1)
          for (const [eu, ey, eb, sgn] of [[st.u0, yStart + (st.dir > 0 ? rise : 0), bot0, -1], [st.u1, yEnd + (st.dir < 0 ? rise : 0), bot1, 1]]) {
            const eA = wPt(st.d, st.wallOff, eu, eb, 0), eB = wPt(st.d, st.wallOff, eu, eb, st.proj);
            const eC = wPt(st.d, st.wallOff, eu, ey, st.proj), eD = wPt(st.d, st.wallOff, eu, ey, 0);
            face(B, [eA, eB, eC, eD], [ux * sgn, 0, uz * sgn], [[0, eb], [st.proj, eb], [st.proj, ey], [0, ey]], KIND.wall, FREE);
          }
          for (let k = 0; k < N; k++) {
            const su0 = st.u0 + k * run, su1 = st.u0 + (k + 1) * run;
            const sy = st.dir > 0 ? st.y0 + (k + 1) * rise : st.y1 - k * rise;
            const b0 = bot0 + (bot1 - bot0) * (k / N), b1 = bot0 + (bot1 - bot0) * ((k + 1) / N);
            // White-tiled tread
            const q0 = wPt(st.d, st.wallOff, su0, sy, 0), q1 = wPt(st.d, st.wallOff, su1, sy, st.proj);
            flat(B, Math.min(q0[0], q1[0]), Math.min(q0[2], q1[2]), Math.max(q0[0], q1[0]), Math.max(q0[2], q1[2]), sy, 1, KIND.floor);
            // Shaded riser
            const ru = st.dir > 0 ? su0 : su1, rN = st.dir > 0 ? [-ux, 0, -uz] : [ux, 0, uz];
            if ((st.dir > 0 && k > 0) || (st.dir < 0 && k < N - 1)) {
              const rA = wPt(st.d, st.wallOff, ru, sy - rise, 0), rB = wPt(st.d, st.wallOff, ru, sy - rise, st.proj);
              const rC = wPt(st.d, st.wallOff, ru, sy, st.proj), rD = wPt(st.d, st.wallOff, ru, sy, 0);
              face(B, [rA, rB, rC, rD], rN, [[0, sy - rise], [st.proj, sy - rise], [st.proj, sy], [0, sy]], KIND.step, FREE);
            }
            // Outer white-tiled cheek facing into the shaft
            const cA = wPt(st.d, st.wallOff, su0, b0, st.proj), cB = wPt(st.d, st.wallOff, su1, b1, st.proj);
            const cC = wPt(st.d, st.wallOff, su1, sy, st.proj), cD = wPt(st.d, st.wallOff, su0, sy, st.proj);
            face(B, [cA, cB, cC, cD], [-dx, 0, -dz], [[su0, b0], [su1, b1], [su1, sy], [su0, sy]], KIND.wall, FREE);
          }
          const ya = st.dir > 0 ? st.y0 + rise : st.y1, yb = st.dir > 0 ? st.y1 : st.y0 + rise;
          railSeg(wPt(st.d, st.wallOff, st.u0 + 0.08, ya, st.proj - 0.08), wPt(st.d, st.wallOff, st.u1 - 0.08, yb, st.proj - 0.08), 4);
          tube(B, wPt(st.d, st.wallOff, st.u0 + 0.08, ya + 0.95, 0.09), wPt(st.d, st.wallOff, st.u1 - 0.08, yb + 0.95, 0.09), 0.025, 8, 3);
        }
      }
    } else if (kind === 'funnel') {
      // Legacy fallback if explicitly requested
      const { r: wide, mouth, y: low } = funnelOf(s), neck = low + 1.2, ao = [NONE, top, NONE, NONE];
      turned(B, x, z, [[mouth, low], [mouth, neck], [wide, top]], 1, KIND.round, ao, 48);
      turned(B, x, z, [[mouth - 0.14, low], [mouth - 0.14, neck], [wide - 0.14, top]], -1, KIND.tube, [low - 2 * (top - low), top, NONE, NONE], 48);
      disc(B, x, z, mouth - 0.14, mouth, low, -1, KIND.trim, 48);
    } else if (kind === 'ring') {
      // Deep-teal glazed tile column ring framing a bottomless central black pool under a focused cold-white ring beam
      const H = m.hall ?? { ringR: 4.1, colR: 0.34, poolR: 3.15, ringH: cm(Math.min(top, y + 18)) };
      const { ringR = 4.1, colR = 0.34, poolR = 3.15 } = H, h = Math.min(top, H.ringH ?? y + 18);
      const teal = [0, 3, 0, 0];
      // Low deep-teal coping curb around the central black well
      const curbOut = cm(poolR + 0.28), curbH = 0.07;
      turned(B, x, z, [[poolR, y], [poolR, y + curbH]], -1, KIND.round, FREE, 48, teal);
      turned(B, x, z, [[curbOut, y], [curbOut, y + curbH]], 1, KIND.round, FREE, 48, teal);
      disc(B, x, z, poolR, curbOut, y + curbH, 1, KIND.floor, 48, ZERO, teal);
      // 8 monumental deep-teal glazed columns with stepped plinths and capitals
      for (const [a, c] of m.ring ?? []) {
        turned(B, x + a, z + c, [[colR + 0.14, y], [colR + 0.14, y + 0.24]], 1, KIND.round, [y, -NONE, NONE, NONE], 24, teal);
        disc(B, x + a, z + c, colR, colR + 0.14, y + 0.24, 1, KIND.round, 24, ZERO, teal);
        turned(B, x + a, z + c, [[colR + 0.16, y + 0.24], [colR + 0.16, y + 0.28]], 1, KIND.trim, FREE, 24);
        disc(B, x + a, z + c, colR + 0.14, colR + 0.16, y + 0.28, 1, KIND.trim, 24);
        turned(B, x + a, z + c, [[colR, y + 0.24], [colR, h - 0.9]], 1, KIND.round, [y, h - 0.72, NONE, NONE], 24, teal);
        turned(B, x + a, z + c, [[colR + 0.11, h - 0.9], [colR + 0.11, h - 0.72]], 1, KIND.round, FREE, 24, teal);
        disc(B, x + a, z + c, colR, colR + 0.11, h - 0.9, -1, KIND.round, 24, ZERO, teal);
      }
      // Heavy deep-teal entablature ring beam with crisp inner steel collar framing the cold-white shaft
      const bOut = cm(ringR + 0.44), bIn = cm(ringR - 0.44), bBot = cm(h - 0.72);
      turned(B, x, z, [[bOut, bBot], [bOut, h]], 1, KIND.round, FREE, 48, teal);
      turned(B, x, z, [[bIn, bBot], [bIn, h]], -1, KIND.round, FREE, 48, teal);
      disc(B, x, z, bIn, bOut, bBot, -1, KIND.round, 48, ZERO, teal);
      disc(B, x, z, bIn, bOut, h, 1, KIND.round, 48, ZERO, teal);
      turned(B, x, z, [[bIn - 0.04, bBot + 0.06], [bIn - 0.04, bBot + 0.14]], -1, KIND.trim, FREE, 48);
      disc(B, x, z, bIn - 0.04, bIn, bBot + 0.06, -1, KIND.trim, 48);
    } else if (kind === 'abyss' && m.hall) {
      // Underwater sunken arcade colonnade & slow-breathing submerged exit-precursor glow (cleanly cantilevered white diving board needs no underwater posts)
      const H = m.hall, { arches = [] } = H, ox = m.of?.ox ?? 0, oz = m.of?.oz ?? 0;
      const teal = [0, 3, 0, 0];
      // Sunken arcade piers, rounded arches and slow-pulsing underwater exit-precursor glow (revealed only when peering down into the deep green water)
      const drawSunkenArch = (a, idx) => {
        const ax = a.x + ox, az = a.z + oz, { axis, half, thick, y: ay, top: aTop } = a;
        const pierH = aTop - ay, rise = Math.min(1.2, pierH * 0.42), foot = aTop - rise - 0.14;
        for (const sgn of [-1, 1]) {
          const cx = axis === 0 ? ax + sgn * (half + thick) : ax, cz = axis === 0 ? az : az + sgn * (half + thick);
          box(B, cx - thick, ay, cz - thick, cx + thick, aTop, cz + thick, KIND.wall, 'y0', teal);
        }
        const n = 14, ptU = (k) => { const t = Math.PI * (1 - k / n); return [Math.cos(t) * half, foot + Math.sin(t) * rise]; };
        const spot = (u, h, d) => (axis === 0 ? [ax + u, h, az + d] : [ax + d, h, az + u]);
        const out = (d) => (axis === 0 ? [0, 0, d] : [d, 0, 0]);
        for (let k = 0; k < n; k++) {
          const [u, h] = ptU(k), [v, w] = ptU(k + 1), mid = Math.PI * (1 - (k + 0.5) / n), inn = [-Math.cos(mid), -Math.sin(mid) * 1.1];
          for (const d of [-1, 1]) face(B, [spot(u, h, d * thick), spot(v, w, d * thick), spot(v, aTop, d * thick), spot(u, aTop, d * thick)], out(d), [[u, h], [v, w], [v, aTop], [u, aTop]], KIND.wall, FREE, teal);
          face(B, [spot(u, h, -thick), spot(u, h, thick), spot(v, w, thick), spot(v, w, -thick)], axis === 0 ? [inn[0], inn[1], 0] : [0, inn[1], inn[0]], [[0, k * 0.24], [0.8, k * 0.24], [0.8, k * 0.24 + 0.24], [0, k * 0.24 + 0.24]], KIND.round, FREE, teal);
        }
        if (axis === 0) flat(B, ax - half - thick * 2, az - thick, ax + half + thick * 2, az + thick, aTop, 1, KIND.floor, ZERO, teal);
        else flat(B, ax - thick, az - half - thick * 2, ax + thick, az + half + thick * 2, aTop, 1, KIND.floor, ZERO, teal);
        if (a.glow) {
          // Soft sunken luminous aperture standing inside the underwater arch, prefiguring the underwater exit window
          const phase = idx * 1.15;
          const halfW = a.portal ? 1.15 : 0.78, dy0 = cm(ay + 0.2), dy1 = cm(Math.min(foot + 0.55, ay + (a.portal ? 2.6 : 1.9)));
          const gEx = [phase, a.portal ? 1.0 : 0.62, 0, 1.0];
          for (const sgn of [-1, 1]) {
            const p0 = spot(-halfW, dy0, sgn * 0.04), p1 = spot(halfW, dy0, sgn * 0.04), p2 = spot(halfW, dy1, sgn * 0.04), p3 = spot(-halfW, dy1, sgn * 0.04);
            face(B, [p0, p1, p2, p3], out(sgn), [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.door, FREE, gEx);
          }
          // Subtle upward halo on the pool bed right beneath the portal arch
          if (a.portal) {
            const p0 = spot(-halfW, ay + 0.06, -0.7), p1 = spot(halfW, ay + 0.06, -0.7), p2 = spot(halfW, ay + 0.06, 0.7), p3 = spot(-halfW, ay + 0.06, 0.7);
            face(B, [p0, p1, p2, p3], [0, 1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.door, ZERO, [phase, 0.78, 0, 1.0]);
          }
        }
      };
      arches.forEach(drawSunkenArch);
      // the way out: an arch before the hole in the wall, with a line of light all round its inside
      if (H.gate) {
        const { x: gx, z: gz, dx: gdx, dz: gdz, y: gy, high } = H.gate, thick = 0.34, half = 1.5, axis = gdx ? 1 : 0, g = { x: gx - gdx * thick, z: gz - gdz * thick, axis, half, thick, y: gy, top: cm(gy + high + 0.1), glow: false };
        drawSunkenArch(g, 0);
        const rise = Math.min(1.2, (high + 0.1) * 0.42), foot = g.top - rise - 0.14, n = 18, lit = [0, 2.2, 0, 1], c = [g.x + ox, g.z + oz], at = (u, h, d) => (axis ? [c[0] + d, h, c[1] + u] : [c[0] + u, h, c[1] + d]), into = (a, b) => (axis ? [0, b, a] : [a, b, 0]);
        const line = [[-half, gy + 0.05], ...Array.from({ length: n + 1 }, (_, k) => { const t = Math.PI * (1 - k / n); return [Math.cos(t) * half, foot + Math.sin(t) * rise]; }), [half, gy + 0.05]], W = 0.11, out = -(gdx || gdz);
        for (let k = 0; k + 1 < line.length; k++) {
          const [u, h] = line[k], [v, w] = line[k + 1], l = Math.hypot(v - u, w - h) || 1, inn = [(w - h) / l, -(v - u) / l], p = (q, e, d) => at(q[0] + inn[0] * e, q[1] + inn[1] * e, d);
          // (the inside of the arch, and a narrow rim of it towards the pool)
          face(B, [p(line[k], 0.02, -W), p(line[k], 0.02, W), p(line[k + 1], 0.02, W), p(line[k + 1], 0.02, -W)], into(...inn), [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.door, FREE, lit);
          const d = out * (thick + 0.012); face(B, [p(line[k], -0.12, d), p(line[k], 0, d), p(line[k + 1], 0, d), p(line[k + 1], -0.12, d)], axis ? [out, 0, 0] : [0, 0, out], [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.door, FREE, lit);
        }
      }
    } else if (kind === 'exit' && m.out) {
      // the way out under water: one great window in the wall at its end, let deep into it as all of them are
      const { ux, uz } = m.out;
      window_(B, { x, z, dx: ux, dz: uz, wide: 3.3, y0: y + 0.3, y1: y + 4.8, shape: 'capsule' }, buffer());
    } else if (kind === 'exit') {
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

// Static soft volumetric light beams for skylight and ring halls: pure geometry from terrain-recorded m.hall (no runtime shape guessing)
export function meshBeams(F, marks = F.marks) {
  const pos = [], nor = [], uv = [], idx = [];
  const sides = 44;
  for (const m of marks) {
    const kind = m.kind ?? markOf(m.n)?.kind;
    if ((kind !== 'skylight' && kind !== 'ring') || !m.hall) continue;
    const isRing = kind === 'ring';
    const { skyR = isRing ? 3.2 : 10.2, top, wl, poolWl, y0 } = m.hall;
    const bot = cm(isRing ? (poolWl ?? y0) : (wl ?? y0)), hi = cm(top + 0.08), dy = hi - bot;
    if (!(dy > 1)) continue;
    const layers = isRing ? [[0.42, 0.46], [0.72, 0.28]] : [[0.30, 0.50], [0.50, 0.38], [0.74, 0.24]];
    const taper = isRing ? 0.82 : 0.68;
    for (const [scale, weight] of layers) {
      const rTop = skyR * scale, rBot = rTop * taper, dr = rTop - rBot, nl = Math.hypot(dy, dr) || 1, nr = dy / nl, ny = -dr / nl;
      const base = pos.length / 3;
      for (let i = 0; i <= sides; i++) {
        const a = (i / sides) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
        pos.push(m.x + c * rBot, bot, m.z + s * rBot, m.x + c * rTop, hi, m.z + s * rTop);
        nor.push(c * nr, ny, s * nr, c * nr, ny, s * nr);
        uv.push(weight, 0, weight, 1);
      }
      for (let i = 0; i < sides; i++) {
        const a = base + i * 2, b = a + 2, c = b + 1, d = a + 1;
        idx.push(a, d, c, a, c, b);
      }
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor), uv: new Float32Array(uv), idx: new Uint32Array(idx) };
}

// Downward-facing water surface for inverted ceiling pools: pure geometry read from terrain-recorded m.hall
export function meshHallWater(F, marks = F.marks) {
  const pos = [], depth = [], idx = [];
  for (const m of marks) {
    const kind = m.kind ?? markOf(m.n)?.kind;
    if (kind !== 'inverted' || !m.hall) continue;
    const { poolHx, poolHz, waterY, bedY } = m.hall, d = cm(Math.max(0.5, bedY - waterY));
    const x0 = m.x - poolHx, x1 = m.x + poolHx, z0 = m.z - poolHz, z1 = m.z + poolHz;
    const base = pos.length / 3;
    for (const [px, pz] of [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]) { pos.push(px, waterY, pz); depth.push(d); }
    idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
  }
  return { pos: new Float32Array(pos), depth: new Float32Array(depth), idx: new Uint32Array(idx) };
}
