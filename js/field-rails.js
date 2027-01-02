// STAGE 2, asked of the finished ground
// Where a railing goes: on posts where the floor falls away, on the wall beside a flight. One rule for all edges.
import { SIDES, airAt, climbs, along } from './field-flights.js';
const HEAD = 1.9, STEP_UP = 0.45, STEP_DOWN = 0.7;
const cm = (v) => Math.round(v * 100) / 100;
// is side d of tile (x, z) at height y where a slide begins? There the railing leaves a gap two tiles wide
export const mouth = (F, x, z, y, d) => (F.slides ?? []).some(({ entry: e }) => e && e.dx === SIDES[d][0] && e.dz === SIDES[d][1] && Math.abs(e.y - y) < 0.1 && Math.abs(x + 0.5 + e.dx * 0.5 - e.x) < 0.6 && Math.abs(z + 0.5 + e.dz * 0.5 - e.z) < 0.6)
  || (F.marks ?? []).some(({ leap: l }) => l && l.dx === SIDES[d][0] && l.dz === SIDES[d][1] && Math.abs(l.y - y) < 0.1 && Math.abs((x - l.x) * l.dx + (z - l.z) * l.dz) < 0.1 && Math.abs((x - l.x) * l.dz + (z - l.z) * l.dx) < 1.6);   // (nor is there one where one steps off the board into the deep, js/field-exit.js)
const CLIFF = 1.2;   // a drop from here on gets a railing; beside a flight any that cannot be stepped over does, so that the rail goes with it from its foot
// bits of the sides of span s of column (x, z) that fall away and cannot be stepped over; a pool's edge counts by its water, not by its bed
export function rails(F, x, z, s) {
  if (s.hi - s.lo < CLIFF || s.k === 2 || s.ghost) return 0;   // (by what is seen, not by where one can stand: a flight that runs in under a ceiling keeps its rail)
  const up = climbs(F, x, z, s);
  let bits = 0;
  for (let d = 0; d < 4; d++) {
    const cliff = up.some((q) => (q & 1) !== (d & 1)) ? STEP_DOWN + 0.02 : CLIFF;
    let step = false, fall = false;
    for (const t of F.look(x + SIDES[d][0], z + SIDES[d][1])) {
      if (t.lo - s.lo <= STEP_UP + 0.01 && s.lo - t.lo <= STEP_DOWN + 0.01 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) step = true;
      else if (!t.ghost && t.lo < s.lo - STEP_DOWN - 0.01 && t.hi > s.lo + 0.25 && s.lo - (t.wl > t.lo ? t.wl : t.lo) > cliff - 0.01) fall = true;
    }
    if (fall && !step && !mouth(F, x, z, s.lo, d)) bits |= 1 << d;
  }
  return bits;
}
export const railsAt = (F, x, z, y) => {
  const s = F.look(x, z).find((q) => Math.abs(q.lo - y) < 0.05);
  return s ? rails(F, x, z, s) : 0;
};

// is there wall enough beside side d of span s for a rail on it?
export const holds = (F, x, z, s, d) => ![0.2, 1].some((q) => airAt(F, x + SIDES[d][0], z + SIDES[d][1], s.lo + q));
// every piece of rail of span s of tile (x, z), one for each side that has one: { p, q: the ends of that side where the outline
// has them, n: the way from it into the tile, y: the heights at p and q, wall: on the wall or on posts }
export function tileRails(F, O, x, z, s) {
  const out = [];
  if (s.ghost) return out;
  const lo = cm(s.lo), steel = rails(F, x, z, s), up = s.k === 2 ? [] : climbs(F, x, z, s);
  for (let d = 0; d < 4; d++) {
    // (one rule for all: on posts where the floor falls away, on the wall where a flight has one beside it, and along a flight always aslant)
    const bit = steel >> d & 1, y = along(lo, d, up);
    if (!bit && !(y && holds(F, x, z, s, d))) continue;
    const [p, q] = [[[x + 1, z], [x + 1, z + 1]], [[x, z + 1], [x + 1, z + 1]], [[x, z], [x, z + 1]], [[x, z], [x + 1, z]]][d].map(([X, Z]) => { const v = O.shift(X, Z, lo); return [X + v.x, Z + v.z]; });
    const l = Math.hypot(q[0] - p[0], q[1] - p[1]);
    if (l < 0.05) continue;
    let n = [-(q[1] - p[1]) / l, (q[0] - p[0]) / l];
    if (n[0] * SIDES[d][0] + n[1] * SIDES[d][1] > 0) n = [-n[0], -n[1]];
    out.push({ d, p, q, n, y: y ?? [lo, lo], wall: !bit, lo, a: d & 1 ? x : z, name: `${x},${z},${lo},${d}` });
  }
  return out;
}
// Where the pieces about an end of g meet, two by two. Every piece that is asked about a point finds the same pieces there and pairs
// them alike, whichever chunk it is drawn in: those closest in height first, then those that go on straight; more than a step
// apart, each ends for itself. near(x, z): all pieces of the tile. -> for end k of g: { y, e: [x, z] of the tube's end, mate }
export function joinRail(near, g, k) {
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
export const RAIL_IN = 0.08;   // how far in from the edge or the wall a rail runs, on the wall or on posts alike
