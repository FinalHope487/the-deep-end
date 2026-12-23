// The slides of js/field.js: closed tubes that leave a high edge, wind down through open air and let one go over water.
// Every point of one is tried for clear air first, so none runs through a wall. Those in the hall are only looked at.
//   { x, z, pts: [[x, y, z]...] the middle line, r, colour, entry: { x, z, y, dx, dz } | null, land: { x, z, y }, posts: [[x, z, y0, y1]], wall }
import { hash2, mulberry32 } from './rng.js';
import { SIZE, HALF } from './field-size.js';

const N = SIZE * SIZE, R = 0.78, GAP = 0.98, STEP = 0.35, HEAD = 1.9;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const r2 = (v) => Math.round(v * 100) / 100;
export const COLOURS = [[0.86, 0.50, 0.05], [0.62, 0.045, 0.035], [0.035, 0.30, 0.46], [0.10, 0.36, 0.19]];   // ochre, red, blue, green

// a middle line from (x, y, z) along (dx, dz): level, then falling round an arc of radius bend, then level for the last bit
// end: how high it is to come out. turn: +1, -1 or 0 straight on
function line(x, y, z, dx, dz, end, { bend, turn, slope, lead }) {
  const pts = [[x, y, z]], drop = y - end, long = lead + drop / slope + 2.4;
  let a = Math.atan2(dz, dx), h = y;
  for (let s = 0; s < long - 1e-6; s += STEP) {
    const k = Math.min(1, Math.max(0, (s - lead) / (long - lead - 0.9))), flat = k * k * (3 - 2 * k);
    if (s > lead * 0.7 && s < long - 1.6) a += (turn * STEP) / bend;
    x += Math.cos(a) * STEP; z += Math.sin(a) * STEP; h = y - drop * flat;
    pts.push([r2(x), r2(h), r2(z)]);
  }
  return { pts, a };
}

// the air round a point of the line: the span it lies in, or null where the tube would touch anything
function airAt(F, [x, y, z], low) {
  let floor = -Infinity;
  for (const [a, c] of [[0, 0], [GAP, 0], [-GAP, 0], [0, GAP], [0, -GAP], [0.7, 0.7], [-0.7, 0.7], [0.7, -0.7], [-0.7, -0.7]]) {
    const X = Math.floor(x + a), Z = Math.floor(z + c);
    if (!F.inside(X, Z) || F.keep?.[F.at(X, Z)] || F.foreign[F.at(X, Z)]) return null;
    const s = F.column(X, Z).find((q) => q.lo <= y - (low ? 0.2 : GAP) && q.hi >= y + GAP);
    if (!s) return null;
    floor = Math.max(floor, s.wl > s.lo ? s.wl : s.lo);
    if (F.by.get(F.at(X, Z))?.some((q) => q.y0 < y + GAP && q.y1 > y - GAP && Math.hypot(q.x - x, q.z - z) < (q.r ?? Math.hypot(q.hx, q.hz)) + GAP)) return null;
  }
  return floor;
}

// from where does one get back to the start? Tile -> bits, as Field.reach, the other way round
function backTo(F) {
  const got = new Uint32Array(N), s = F.at(...F.start), q = [[...F.start, F.column(...F.start)[0]]];
  got[s] = 1;
  for (const [x, z, b] of q) for (const [dx, dz] of (F.climbs(x, z, b).forEach(([X, Z, n, a]) => { const o = F.at(X, Z); if (!(got[o] >>> n & 1)) { got[o] |= 1 << n; q.push([X, Z, a]); } }), D4)) {
    const o = F.at(x + dx, z + dz);
    F.column(x + dx, z + dz).forEach((a, n) => {
      if (got[o] >>> n & 1 || b.lo - a.lo > F.stepUp + 1e-3 || a.lo - b.lo > F.stepDown + 1e-3 || Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) < HEAD || F.blockedBy(x + dx + 0.5, z + dz + 0.5, a.lo)) return;
      got[o] |= 1 << n; q.push([x + dx, z + dz, a]);
    });
  }
  return got;
}

// Most pools cannot be left again. One that a slide ends in gets a steel ladder up its side: from the bed about span l of tile
// (x, z) the nearest straight bit of rim with a deck above that one gets to and back from. -> { x, z, nx, nz, bed, h0, h1 } | null
// (h0 is where a climber's feet are when the head is just out of the water)
function ladderFrom(F, x, z, l, got, back, tubes) {
  const seen = new Set([F.at(x, z)]), q = [[x, z]];
  const deck = (X, Z, dx, dz, s) => {
    const list = F.column(X + dx, Z + dz), n = list.findIndex((t) => t.lo - s.lo > 0.7 && t.lo - s.lo < 4 && t.lo - s.wl < 0.7 && t.hi - t.lo >= HEAD && s.hi >= t.lo + HEAD), i = F.inside(X + dx, Z + dz) ? F.at(X + dx, Z + dz) : 0;
    return n >= 0 && list[n].k !== 3 && (got[i] & back[i]) >>> n & 1 && !F.blockedBy(X + dx + 0.5, Z + dz + 0.5, list[n].lo) ? list[n] : null;
  };
  for (const [X, Z] of q) {
    const s = F.column(X, Z).find((t) => Math.abs(t.lo - l.lo) < 0.05);
    if (Math.hypot(X - x, Z - z) > 2.5 && !F.blockedBy(X + 0.5, Z + 0.5, s.lo)) for (const [dx, dz] of D4) {
      const t = deck(X, Z, dx, dz, s);
      if (!t || ![-1, 1].every((k) => { const a = X + dz * k, c = Z + dx * k; return F.column(a, c).some((w) => Math.abs(w.lo - s.lo) < 0.05) && deck(a, c, dx, dz, s)?.lo === t.lo; })) continue;
      if ([0, 1].some((k) => through(tubes, X + dx * k + 0.5, Z + dz * k + 0.5, s.lo, t.lo + 1.9, k ? 1.6 : 0.7))) continue;   // no tube where one climbs, and room to go on at the top
      return { x: X + 0.5 + dx * 0.5, z: Z + 0.5 + dz * 0.5, nx: -dx + 0, nz: -dz + 0, bed: s.lo, h0: r2(Math.max(s.lo, s.wl - 1.45)), h1: t.lo };
    }
    if (q.length < 1400) for (const [dx, dz] of D4) {
      const a = X + dx, c = Z + dz;
      if (F.inside(a, c) && !F.foreign[F.at(a, c)] && !seen.has(F.at(a, c)) && F.column(a, c).some((t) => Math.abs(t.lo - l.lo) < 0.05 && t.wl === l.wl)) { seen.add(F.at(a, c)); q.push([a, c]); }
    }
  }
  return null;
}

// level ground, or the bed of one water, two metres about (x, z)? No tube hangs low over steps: one could not get by
function level(F, [x, y, z]) {
  let at = null;
  for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) {
    const s = F.column(Math.floor(x) + a, Math.floor(z) + c).filter((q) => q.lo < y + 0.5 && q.hi > y).at(-1);
    if (!s) continue;
    if (s.k === 3 || (at !== null && Math.abs(s.lo - at) > 0.05 && Math.abs(s.lo - at) < 0.75)) return false;
    at ??= s.lo;
  }
  return true;
}

// does one of these tubes go through the upright from y0 to y1 at (x, z), w metres about it?
const through = (tubes, x, z, y0, y1, w) => tubes.some((pts) => pts.some((p) => p[1] - R < y1 && p[1] + R > y0 && Math.hypot(p[0] - x, p[2] - z) < R + w));

// posts under it, from what lies below: in the middle of a tile, or whoever goes by from tile to tile would catch on them
function postsOf(F, pts, r) {
  const out = [], off = (k) => Math.hypot(pts[k][0] - Math.floor(pts[k][0]) - 0.5, pts[k][2] - Math.floor(pts[k][2]) - 0.5);
  for (let first = 6; first < pts.length - 5; first += 11) {
    // (not through its own coils further down, nor through another)
    const clear = (q) => { const X = Math.floor(pts[q][0]), Z = Math.floor(pts[q][2]), y = pts[q][1], f = F.column(X, Z).find((t) => t.lo <= y && t.hi >= y); return !f || !through([pts.slice(0, Math.max(0, q - 9)), pts.slice(q + 10), ...F.slides.map((t) => t.pts)], X + 0.5, Z + 0.5, f.lo, y - r, 0.2); };
    let k = -1;
    for (let q = first; q < Math.min(first + 8, pts.length - 4); q++) if ((k < 0 || off(q) < off(k)) && clear(q)) k = q;
    if (k < 0) continue;
    const [x, y, z] = pts[k], X = Math.floor(x), Z = Math.floor(z), s = F.column(X, Z).find((q) => q.lo <= y && q.hi >= y);
    if (!s || off(k) > 0.22 || y - r - s.lo < 0.6 || !level(F, [x, s.lo + 0.4, z]) || busy(F, X, Z, s.lo, 3)) continue;
    const a = pts[k - 1], b = pts[k + 1], flat = Math.hypot(b[0] - a[0], b[2] - a[2]), up = Math.hypot(flat, b[1] - a[1]) / flat;   // (a tube aslant is thicker from below)
    out.push([X + 0.5, Z + 0.5, s.lo, r2(y - r * up - 0.075)]);
  }
  return out;
}

// does the main line come by here, or is a gate to another area near?
const busy = (F, x, z, y, r) => F.line.some((p) => Math.abs(p.y - y) < 2.2 && Math.hypot(p.x - x, p.z - z) < r) || (F.gates ?? []).some((g) => Math.hypot(g.x - x, g.z - z) < 34);

// what stands in the way where the tube hangs low: whole tiles, for the same reason
function solidsOf(F, low, r) {
  const tiles = new Map();
  for (const [x, y, z] of low) for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) {
    const X = Math.floor(x) + a, Z = Math.floor(z) + c, k = `${X},${Z}`, had = tiles.get(k);
    if (Math.hypot(X + 0.5 - x, Z + 0.5 - z) > r + 0.3) continue;
    tiles.set(k, { x: X + 0.5, z: Z + 0.5, hx: 0.5, hz: 0.5, y0: Math.min(y - r, had?.y0 ?? 99), y1: Math.max(y + r, had?.y1 ?? -99), kind: 'slide' });
  }
  return [...tiles.values()];
}

const MOST = 4;
export function laySlides(F) {
  const r = mulberry32(hash2(F.seed, 7, 1, 9360));
  F.slides = []; F.ladders = []; F.slideTries = 0;
  if (F.vast) inHall(F, mulberry32(hash2(F.seed, 7, 2, 9360)));
  const hall = new Set(F.vast?.tiles);
  let got = F.reach();
  let back = backTo(F);
  const edges = [], lower = [];   // over a deep drop, and over one of a storey only
  for (let i = 0; i < N; i += 1) {
    if (!got[i] || F.foreign[i] || F.keep[i]) continue;
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    F.column(x, z).forEach((s, n) => {
      if (!(got[i] >>> n & 1) || s.k === 3 || s.wl > s.lo || s.hi - s.lo < 2.2) return;
      D4.forEach(([dx, dz], d) => {
        const [px, pz] = [Math.abs(dz), Math.abs(dx)], over = (a, c, h) => F.column(a, c).some((t) => t.lo < s.lo - h && t.hi >= s.lo + 2), deep = (a, c) => over(a, c, 2.3);
        // two tiles of edge beside each other, and floor to come from
        if (!deep(x + dx, z + dz) || !deep(x + dx + px, z + dz + pz) || !F.column(x + px, z + pz).some((t) => t.lo === s.lo && t.wl !== t.wl)) return;
        if (![1, 2].every((k) => [0, 1].every((q) => F.column(x - dx * k + px * q, z - dz * k + pz * q).some((t) => Math.abs(t.lo - s.lo) < 0.01) && !F.blockedBy(x - dx * k + px * q + 0.5, z - dz * k + pz * q + 0.5, s.lo)))) return;
        (over(x + dx, z + dz, 3.4) && over(x + dx + px, z + dz + pz, 3.4) ? edges : lower).push({ x, z, y: s.lo, d, dx, dz, px, pz });
      });
    });
  }
  let dear = 0;   // asking whether a way is cut off takes long: not too often
  for (let t = 0; t < 24000 && dear < (F.slides.some((s) => s.entry) ? 9 : 26) && edges.length + lower.length && F.slides.filter((s) => s.entry).length < MOST; t++) {
    const low1 = t >= 14000 && !F.slides.some((s) => s.entry) && lower.length, from = low1 || !edges.length ? lower : edges, e = from[Math.floor(r() * from.length)];
    // by the main line first, where one comes past
    if (t < 5000 && F.near[F.at(e.x, e.z)] > 26) continue;
    // the middle of the two tiles, on their outer side
    const X = e.x + 0.5 + e.dx * 0.5 + e.px * 0.5, Z = e.z + 0.5 + e.dz * 0.5 + e.pz * 0.5;
    if (F.slides.some((s) => s.entry && Math.hypot(s.x - X, s.z - Z) < (t < 9000 ? 60 : 34))) continue;
    const col = F.column(e.x + e.dx * 4, e.z + e.dz * 4);
    const below = col.filter((s) => s.lo < e.y - (low1 ? 2.2 : 3.2) && s.hi > e.y - 1);
    // long ones first; and never down onto a flight of steps
    if (!below.length || below.at(-1).k === 3 || ((t < 3000 || (t > 5000 && t < 9000)) && e.y - below.at(-1).lo < 6.5)) continue;
    const f = below.at(-1), ground = f.wl > f.lo ? f.wl : f.lo, turn = r() < 0.12 ? 0 : r() < 0.5 ? 1 : -1;
    const { pts, a } = line(X, r2(e.y + R + 0.03), Z, e.dx, e.dz, r2(ground + R + (f.wl > f.lo ? 0.28 : 0.12)), t < 8000 || F.slides.some((q) => q.entry) ? { bend: 2.4 + 5 * r() * r(), turn, slope: 0.34 + 0.26 * r(), lead: 0.9 + 3 * r() * r() } : { bend: 1.9 + 2 * r(), turn, slope: 0.46 + 0.22 * r(), lead: 0.8 });   // (tight and steep where nothing else has found room)
    F.slideTries++;
    if (pts.length < (low1 ? 16 : 26) || pts.length > 190) continue;
    const end = pts.at(-1), land = [end[0] + Math.cos(a) * 1.1, end[2] + Math.sin(a) * 1.1], lx = Math.floor(land[0]), lz = Math.floor(land[1]), ln = F.inside(lx, lz) ? F.column(lx, lz).findIndex((s) => s.lo <= end[1] && s.hi > end[1] + 1) : -1;
    if (ln < 0) continue;
    const l = F.column(lx, lz)[ln], free = (got[F.at(lx, lz)] & back[F.at(lx, lz)]) >>> ln & 1;
    if (!free && (hall.has(F.at(lx, lz)) || !(l.wl > l.lo + 0.7))) continue;   // onto dry ground nobody comes to, or away from
    if (l.k === 3 || end[1] - R - l.lo > (l.wl > l.lo ? 4 : 0.7) || end[1] - R < (l.wl > l.lo ? l.wl : l.lo) - 0.05 || F.blockedBy(land[0], land[1], l.lo)) continue;
    // clear all the way; over floor one walks on it keeps head room, but for its last metres
    let ok = true, low = [];
    for (let k = 3; k < pts.length && ok; k++) {
      const under = airAt(F, pts[k], k > pts.length - 8);
      if (under === null) ok = false;
      else if (pts[k][1] - R - under < 2.05) low.push(pts[k]);
    }
    // it never comes near itself, nor another
    for (let k = 0; k < pts.length && ok; k += 2) for (let q = k + 14; q < pts.length; q += 2) if (Math.hypot(pts[k][0] - pts[q][0], pts[k][1] - pts[q][1], pts[k][2] - pts[q][2]) < R * 2 + 0.35) { ok = false; break; }
    if (ok && F.slides.some((s) => s.pts.some((p) => pts.some((q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 2.4)))) ok = false;
    if (ok && (F.slides.some((s) => s.posts.some(([x, z, y0, y1]) => through([pts], x, z, y0, y1, 0.2))) || F.ladders.some((q) => [-0.5, 0.5].some((k) => through([pts], q.x + q.nx * k, q.z + q.nz * k, q.bed, q.h1 + 1.9, k < 0 ? 1.6 : 0.7))))) ok = false;
    if (!ok || low.length > 26 || !low.every((p) => level(F, p)) || low.some(([x, y, z]) => busy(F, x, z, y - R, 3.5))) continue;
    const ladder = free ? null : ladderFrom(F, lx, lz, l, got, back, [pts, ...F.slides.map((s) => s.pts)]);
    if (!free && !ladder) continue;
    // where it is low the body goes round it; nothing may be cut off by that
    const solid = solidsOf(F, low, R).filter((c) => Math.abs(c.x - land[0]) > 0.85 || Math.abs(c.z - land[1]) > 0.85), posts = postsOf(F, pts, R);
    const before = F.columns.length;
    dear++;
    for (const c of solid) F.add(c);
    for (const [x, z, y0, y1] of posts) F.add({ x, z, r: 0.12, y0, y1, kind: 'slide' });
    const still = !F.blockedBy(land[0], land[1], l.lo), now = still && kept(F, got, F.columns.slice(before));
    if (!now) { const gone = new Set(F.columns.splice(before)); for (const [k, list] of F.by) if (list.some((c) => gone.has(c))) F.by.set(k, list.filter((c) => !gone.has(c))); continue; }
    got = now;
    if (ladder) { F.ladders.push(ladder); got = F.reach(); back = backTo(F); }
    F.slides.push({ x: X, z: Z, pts, r: R, colour: Math.floor(r() * COLOURS.length), entry: { x: X, z: Z, y: e.y, dx: e.dx, dz: e.dz }, land: { x: r2(land[0]), z: r2(land[1]), y: l.lo, wl: l.wl }, posts, wall: false });
  }
}

// does all round the new solids still hang together? If so, what one gets to now
function kept(F, got, solid) {
  if (!solid.length) return got;
  const now = F.reach();
  let lost = 0;
  const near = (i) => solid.some((c) => Math.hypot((i % SIZE) - HALF + 0.5 - c.x, Math.floor(i / SIZE) - HALF + 0.5 - c.z) < 2.2);
  for (let i = 0; i < N && lost < 5; i++) if (got[i] & ~now[i] && !near(i)) lost++;
  return lost < 5 ? now : null;
}

// one or two in the hall: out of a wall high up, round and down to a hand's breadth over the black water
function inHall(F, r) {
  const V = F.vast, want = V.tiles.length > 2600 ? 2 : 1;
  let made = 0;
  for (let t = 0; t < 9000 && made < want; t++) {
    const i = V.tiles[Math.floor(r() * V.tiles.length)], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, [dx, dz] = D4[Math.floor(r() * 4)];
    if (F.column(x - dx, z - dz).length || F.column(x - dx + dz, z - dz + dx).length || F.column(x - dx - dz, z - dz - dx).length) continue;   // its back to a wall
    const y = r2(V.top - 1.5 - 1.6 * r()), X = x + 0.5 - dx * 0.5, Z = z + 0.5 - dz * 0.5, turn = r() < 0.5 ? 1 : -1;
    const { pts } = line(X, y, Z, dx, dz, r2(V.wl + R + 0.35), { bend: 2.8 + 3.5 * r(), turn: r() < (t < 5000 ? 0.12 : 0.5) ? 0 : turn, slope: 0.38 + 0.4 * r(), lead: 1.2 + 4 * r() });
    if (pts.slice(3).some((p) => airAt(F, p, false) === null && airAt(F, p, true) === null)) continue;
    let ok = true;
    for (let k = 0; k < pts.length && ok; k += 2) for (let q = k + 14; q < pts.length; q += 2) if (Math.hypot(pts[k][0] - pts[q][0], pts[k][1] - pts[q][1], pts[k][2] - pts[q][2]) < R * 2 + 0.35) { ok = false; break; }
    if (!ok || F.slides.some((s) => s.pts.some((p) => pts.some((q) => Math.hypot(p[0] - q[0], p[2] - q[2]) < 5)))) continue;
    F.slides.push({ x: X, z: Z, pts, r: R, colour: made, entry: null, land: null, posts: postsOf(F, pts, R), wall: true }); made++;
  }
}

// ---------- riding ----------
// the slide whose mouth a body at (x, z), standing at height y and moving along (fx, fz), walks into
export function mouthAt(slides, x, z, y, fx, fz) {
  for (const s of slides) {
    const e = s.entry;
    if (!e || Math.abs(e.y - y) > 0.1) continue;
    const out = (x - e.x) * e.dx + (z - e.z) * e.dz, side = Math.abs((x - e.x) * e.dz - (z - e.z) * e.dx);
    if (out > -0.75 && out < 0.2 && side < 0.7 && fx * e.dx + fz * e.dz > 0.5) return s;
  }
  return null;
}

// one ride: call step(dt) every frame till done. at: where the eye is; yaw, pitch, roll: where it looks by itself
export class Ride {
  constructor(slide, yaw, pitch) {
    const { pts } = slide;
    this.slide = slide; this.s = 0; this.v = 1.6; this.done = false; this.acc = [0];
    for (let k = 1; k < pts.length; k++) this.acc.push(this.acc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]));
    this.long = this.acc.at(-1); this.yaw = yaw; this.pitch = pitch; this.roll = 0;
    this.at = pts[0].slice();
  }
  point(s) {
    const { pts } = this.slide, { acc } = this;
    s = Math.max(0, Math.min(this.long - 1e-6, s));
    let k = Math.min(pts.length - 2, Math.floor(s / this.long * (pts.length - 1)));
    while (k > 0 && acc[k] > s) k--;
    while (k < pts.length - 2 && acc[k + 1] <= s) k++;
    const t = (s - acc[k]) / (acc[k + 1] - acc[k]), a = pts[k], b = pts[k + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  step(dt) {
    const p = this.point(this.s - 0.5), q = this.point(this.s + 0.5), far = this.point(this.s + 2.2), here = this.point(this.s), fall = (p[1] - q[1]) / Math.max(0.2, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
    this.v = Math.max(1.6, Math.min(8.5, this.v + (9.8 * fall * 0.62 - 0.045 * this.v * this.v - 0.35) * dt));
    this.s += this.v * dt;
    const dx = far[0] - here[0], dy = far[1] - here[1], dz = far[2] - here[2], flat = Math.hypot(dx, dz), turn = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)), ease = Math.min(1, dt * 6);
    if (flat > 0.3) {
      const by = turn(Math.atan2(-dx, -dz), this.yaw);
      this.yaw += by * ease; this.pitch += (Math.atan2(dy, flat) * 0.8 - this.pitch) * ease;
      this.roll += (Math.max(-0.2, Math.min(0.2, by * 0.45)) - this.roll) * Math.min(1, dt * 3);
    }
    const g = this.point(this.s), low = 0.12 * Math.min(1, this.s);   // the eye of somebody lying back
    this.at = [g[0], g[1] - low, g[2]];
    if (this.s >= this.long - 0.05) this.done = true;
  }
}
