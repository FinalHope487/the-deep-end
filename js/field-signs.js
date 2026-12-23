// Signs belong to where the player is, not to the whole world: they grow ahead of him along the way that leads on to the goal
// of the moment (wayTo), as the original makes them where one comes. When he nears one, the next is made where it can be read
// from the first. A new goal gives new ones, so arrows never contradict each other; one who strays is met by a new one.
// sign: { x, y, z middle of its face, nx, nz the way it faces, how: 'wall' | 'hung' | 'post', roof, floor, foot, turn, climb, goal, px, pz }
//    turn: eighths of a full turn to the right from straight on (0 on, 2 right, 4 back, 6 left); climb: 1 up, -1 down, 0 level;
//    goal: which landmark it leads to, the last is the way out; px, pz: where one passes it
import { SIZE, HALF } from './field-size.js';

export const SIGN_W = 0.96, EXIT_W = 1.5, SIGN_H = 0.46;   // those to the way out are wider: they say so
// has one got to landmark m? Its whole shaft counts, with the gallery round it, on any storey
export const reached = (m, x, z, half = 13.5) => Math.max(Math.abs(x - m.x), Math.abs(z - m.z)) < half;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

const spanAt = (F, x, z, y) => F.column(x, z).find((s) => s.lo < y && s.hi > y);
// is the straight line between two points in the air?
export function clear(F, ax, ay, az, bx, by, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2) || 1;
  for (let k = 1; k < n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t; if (!spanAt(F, Math.floor(x), Math.floor(z), y) || F.blockedBy(x, z, y - 1, -0.1)) return false; }
  return true;
}
// can its face be read by one standing at (x, z) on a floor at height y?
export function readsSign(F, x, z, y, s, most = 45) {
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  return d < most && d > 0.3 && (dx * s.nx + dz * s.nz) / d > 0.3 && Math.abs(s.y - y) < 9 && clear(F, x, y + 1.6, z, s.x + s.nx * 0.12, s.y, s.z + s.nz * 0.12);
}
const floorAt = (F, x, z, y) => F.column(x, z).find((s) => Math.abs(s.lo - y) < 0.75);
// lamps on walls and windows by the 16 m square they are in: a sign asks about its own corner only
const things = new WeakMap(), none = [];
function thingsAt(F, x, z) {
  let I = things.get(F);
  if (!I) {
    things.set(F, I = new Map());
    const put = (v, key) => { for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) { const k = `${Math.floor(v.x / 16) + a},${Math.floor(v.z / 16) + c}`; if (!I.has(k)) I.set(k, { lamps: [], windows: [] }); I.get(k)[key].push(v); } };
    for (const l of F.lamps) if (l.kind === 'wall') put(l, 'lamps');
    for (const w of F.windows) put(w, 'windows');
  }
  return I.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`) ?? { lamps: none, windows: none };
}
// Does a thing that stands or hangs about (F.props, js/field-props.js: known only once the map is made) take the place of a sign?
const taken = (F, x, z, y0, y1, r) => F.props?.some((q) => q.y0 < y1 && q.y1 > y0 && Math.hypot(q.x - x, q.z - z) < r + q.r) ?? false;
// a flat piece of wall wide enough for a sign, looking along (nx, nz), whose air tile is (x, z)
export function wallFor(F, x, z, y, nx, nz) {
  const X = x + 0.5 - nx * 0.42, Z = z + 0.5 - nz * 0.42;
  const { lamps, windows } = thingsAt(F, x, z);
  if (taken(F, X, Z, y - 0.35, y + 0.35, 0.6)) return false;
  if (lamps.some((l) => l.nx === nx && l.nz === nz && Math.hypot(l.x - X, l.z - Z) < 1.6 && Math.abs(l.y - y) < 0.7)) return false;
  for (let k = -1; k <= 1; k++) {
    const a = x + (nz ? k : 0), c = z + (nx ? k : 0);
    if (!spanAt(F, a, c, y - 0.3) || !spanAt(F, a, c, y + 0.35) || F.blockedBy(a + 0.5, c + 0.5, y - 1.2, 0)) return false;
    if (F.column(a - nx, c - nz).some((s) => s.lo < y + 0.35 && s.hi > y - 0.35)) return false;
    if (windows.some((w) => w.dx === nx && w.dz === nz && w.x === a && w.z === c && w.y0 < y + 0.6 && w.y1 > y - 0.6)) return false;
  }
  return true;
}
// open level floor all round, and off the main line: a post here is in nobody's way
function free(F, x, z, y) {
  if (taken(F, x + 0.5, z + 0.5, y, y + 2.3, 1.2)) return false;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const s = F.column(x + a, z + b).find((q) => Math.abs(q.lo - y) < 0.05); if (!s || s.line || F.blockedBy(x + a + 0.5, z + b + 0.5, y)) return false; }
  return true;
}
// where a sign may stand for one who comes from (vx, vz) and passes p, best kind first
function* places(F, p, vx, vz) {
  const s = floorAt(F, p.x, p.z, p.y);
  if (!s || s.well) return;   // (in the stairwell down to the way out there is one way only)
  const facing = D4.map(([x, z]) => [x, z, (x * (vx - p.x) + z * (vz - p.z)) / (Math.hypot(vx - p.x, vz - p.z) || 1)]).filter((d) => d[2] > 0.35).sort((a, b) => b[2] - a[2]);
  const base = { goal: 0, floor: p.y, px: p.x + 0.5, pz: p.z + 0.5 };
  const before = (nx, nz, side, most, gain) => {
    for (let k = 0; k <= most; k++) {
      const x = p.x + (nz ? side : 0) - nx * k, z = p.z + (nx ? side : 0) - nz * k, y = p.y + 1.95;
      if (!spanAt(F, x, z, y)) return null;
      if (wallFor(F, x, z, y, nx, nz)) return { ...base, how: 'wall', nx, nz, y, x: nx ? x + (nx > 0 ? 0 : 1) : x + 0.5, z: nz ? z + (nz > 0 ? 0 : 1) : z + 0.5, gain: gain - k };
    }
    return null;
  };
  let any = false;
  for (const [nx, nz] of facing) { const at = before(nx, nz, 0, 8, 8); if (at) { yield at; any = true; } }
  const [nx, nz] = facing[0] ?? [];
  if (nx === undefined) return;
  // over the way itself if the ceiling is low enough there, else over the floor beside it, or a little before or behind that
  const hang = (side, fore) => {
    const x = p.x + (nz ? side : 0) - nx * fore, z = p.z + (nx ? side : 0) - nz * fore, q = side || fore ? floorAt(F, x, z, p.y) : s, high = q ? q.hi - p.y : 0;
    if (high < 3 || high > 9 || ![-1, 0, 1].every((k) => { const t = spanAt(F, x + (nz ? k : 0), z + (nx ? k : 0), p.y + 2.6); return t && t.hi >= q.hi - 0.05; })) return null;
    // clear of the columns with the whole breadth of it
    if (F.columns.some((c) => { const e = (c.r ?? c.hx) + 0.1, along = Math.abs(nz ? c.x - x - 0.5 : c.z - z - 0.5), off = Math.abs(nz ? c.z - z - 0.5 : c.x - x - 0.5); return along < EXIT_W / 2 + e && off < 0.15 + e && c.y0 < p.y + 3.1 && c.y1 > p.y + 2.1; })) return null;
    return { ...base, how: 'hung', nx, nz, y: p.y + 2.62, x: x + 0.5, z: z + 0.5, roof: q.hi, gain: side || fore ? 1 : 3 };
  };
  seek: for (const fore of [0, 2, -2, 3, -3]) for (const side of [0, 2, -2, 4, -4, 5, -5]) { const at = hang(side, fore); if (at) { yield at; any = true; break seek; } }
  // a wall beside the way
  if (!any) beside: for (const [a, b] of facing) for (const side of [1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6]) { const at = before(a, b, side, 6, 0); if (at && floorAt(F, Math.floor(at.x + a * 0.5), Math.floor(at.z + b * 0.5), p.y)) { yield at; break beside; } }
  // a post, well beside the way: only where there is neither wall nor ceiling for one (js next)
  for (const side of [4, -4, 3, -3]) {
    const x = p.x + (nz ? side : 0), z = p.z + (nx ? side : 0), q = floorAt(F, x, z, p.y);
    if (q && free(F, x, z, q.lo) && !(q.wl - q.lo > 0.5) && !F.blockedBy(x + 0.5, z + 0.5, q.lo, 0.5) && [-1, 1].every((k) => spanAt(F, x + (nz ? k : 0), z + (nx ? k : 0), p.y + 2))) { yield { ...base, how: 'post', nx, nz, y: q.lo + 1.95, foot: q.lo, x: x + 0.5, z: z + 0.5, gain: 0 }; break; }
  }
}

// Which way to go from every place to a goal. net: js/field-line.js network(F). -> for every span the step to take (0-3 as in
// D4), -1 at the goal and where no way leads there, and how many steps are left. Broad dry ground is cheap, and the main line
// cheaper still; ground of the next area is no short cut, or two areas would send one to and fro over their border
// goal: the number of a landmark of F, or a side [di, dj] with an area beyond
export function wayTo(F, net, goal) {
  const { spans, tile, first, next } = net, M = spans.length, m = F.marks[goal], last = m?.n === 3, to = new Int8Array(M).fill(-1), left = new Uint16Array(M).fill(65535), best = new Int32Array(M).fill(0x7fffffff), buckets = [];
  const X = (a) => (tile[a] % SIZE) - HALF, Z = (a) => Math.floor(tile[a] / SIZE) - HALF, stuck = new Uint8Array(M);
  for (let a = 0; a < M; a++) stuck[a] = (!m && F.agreed && F.foreign[tile[a]] && !F.agreed[tile[a]]) || F.blockedBy(X(a) + 0.5, Z(a) + 0.5, spans[a].lo) ? 1 : 0;   // (of the next area's ground only what both have agreed on is sure to be there)
  const cost = (a) => { if (F.foreign[tile[a]]) return 60; if (spans[a].line) return 2; let c = 3; for (let d = 0; d < 4; d++) if (next[a * 4 + d] < 0) c += 3; return c + (spans[a].wl - spans[a].lo > 0.5 ? 3 : 0); };
  // the ways out to another area: its gates on the ground, never a way storeys up over them, which may end at the border
  const doors = m ? [] : F.gates.filter((g) => g.dir[0] === goal[0] && g.dir[1] === goal[1]).map((g) => ({ ...g, y: Math.min(...F.column(g.x, g.z).map((q) => q.lo)) }));
  const put = (a, c) => { best[a] = c; (buckets[c] ??= []).push(a); };
  for (let a = 0; a < M; a++) if (!stuck[a] && (!m ? F.foreign[tile[a]] && doors.some((g) => Math.abs(g.axis ? X(a) + 0.5 - g.x : Z(a) + 0.5 - g.z) <= g.w / 2 && Math.abs(g.axis ? Z(a) - g.z : X(a) - g.x) < 24 && Math.abs(spans[a].lo - g.y) < 3) : last ? Math.hypot(X(a) - m.at[0], Z(a) - m.at[2]) < 2 && Math.abs(spans[a].lo - m.at[1]) < 1 : spans[a].line && reached(m, X(a), Z(a), 12.6))) { put(a, 0); left[a] = 0; }
  for (let c = 0; c < buckets.length; c++) for (const a of buckets[c] ?? []) {
    if (best[a] !== c) continue;
    for (let d = 0; d < 4; d++) {
      const i = tile[a] - D4[d][0] - D4[d][1] * SIZE;   // who comes from there goes in direction d
      if (i < 0 || i >= SIZE * SIZE) continue;
      for (let b = first[i]; b < first[i + 1]; b++) { if (next[b * 4 + d] !== a || stuck[b]) continue; const w = c + cost(b); if (w < best[b]) { put(b, w); to[b] = d; left[b] = left[a] + 1; } }
    }
  }
  return { to, left };
}
// the number of the floor at (x, z) nearest to height y, -1 where there is none
export const spanId = (F, net, x, z, y) => {
  let k = -1;
  const i = F.at(x, z), c = F.column(x, z);
  if (c.length) for (let b = net.first[i]; b < net.first[i + 1]; b++) { const by = Math.abs(net.lo[b] - y); if (by < 0.9 && (k < 0 || by < Math.abs(net.lo[k] - y)) && c.some((s) => Math.abs(s.lo - net.lo[b]) < 0.05)) k = b; }
  return k;
};
// Whose way one follows at (x, z), y: of the area one stands in, `here`, unless the way of the one before it, `on`, only cuts across
// this ground (a border winds, and what lies behind a bend may be reached over the neighbour's ground alone). Else the two would
// send him to and fro. Both { A, net }, wayOf(part): wayTo of the goal
export function follow(on, here, x, z, y, wayOf) {
  if (!on || on === here) return here;
  const X = Math.floor(x) - on.A.ox, Z = Math.floor(z) - on.A.oz, a = on.A.inside(X, Z) ? spanId(on.A, on.net, X, Z, y) : -1;
  return a >= 0 && wayOf(on)?.to[a] >= 0 ? on : here;
}
// the place some steps on, or null at the goal
export function ahead(net, to, a, steps) {
  const b0 = a;
  for (let n = 0; n < steps && to[a] >= 0; n++) { const b = net.next[a * 4 + to[a]]; if (b < 0) break; a = b; }   // (a floor on the way may be gone since)
  return a === b0 ? null : a;
}

const APART = 9;   // metres between two signs to the same goal on one storey
const AHEAD = 45, GONE = 100, STRAY = 18;   // metres: how near a sign one is when the next is made; how far off one is dropped; how far one goes without, or the wrong way
export class Signs {
  constructor(F, net) { this.F = F; this.net = net; this.all = []; this.goal = -1; this.since = 0; this.from = null; this.low = 65535; this.head = this.tried = null; }
  // way: wayTo of the goal. seen(s): would it come into being before his eyes? -> { made, gone }, at most one made in a call
  // floors taken away since the net was made: no step leads onto them any more
  mind() {
    const { F, net } = this;
    for (this.minded ??= 0; this.minded < (F.lost?.length ?? 0); this.minded++) {
      const [i, y] = F.lost[this.minded];
      for (let a = net.first[i]; a < net.first[i + 1]; a++) if (Math.abs(net.lo[a] - y) < 0.05) for (let d = 0; d < 4; d++) {
        const o = i + D4[d][0] + D4[d][1] * SIZE;
        for (let b = net.first[o]; b < net.first[o + 1]; b++) for (let e = 0; e < 4; e++) if (net.next[b * 4 + e] === a) net.next[b * 4 + e] = -1;
      }
    }
  }
  update({ x, z, y }, goal, { to, left }, seen = () => false) {
    this.mind();
    const F = this.F, gone = [], here = spanId(F, this.net, Math.floor(x), Math.floor(z), y);
    if (goal !== this.goal) { this.goal = goal; this.since = STRAY; this.low = 65535; }
    this.all = this.all.filter((s) => { const go = Math.hypot(s.x - x, s.z - z) > GONE || (s.goal !== goal && !readsSign(F, x, z, y, s)); if (go) gone.push(s); return !go; });
    if (this.from) this.since += Math.min(2, Math.hypot(x - this.from[0], z - this.from[1]));
    this.from = [x, z];
    // the way he is heading, over the last two metres
    if (!this.head || Math.hypot(x - this.head.x, z - this.head.z) > 2) { const h = this.head, dx = h ? x - h.x : 0, dz = h ? z - h.z : 0; this.head = { x, z, d: Math.hypot(dx, dz) > 6 || (!dx && !dz) ? -1 : Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : dz > 0 ? 1 : 3 }; }
    if (here >= 0) this.low = Math.min(this.low, left[here]);
    const now = this.all.filter((s) => s.goal === goal);
    let made = null;
    for (const s of now) if (!s.led && Math.hypot(s.x - x, s.z - z) < AHEAD) { s.led = true; made = this.next(s.id, to); if (made) break; }
    // he missed one and goes the wrong way: the next stands before him where he is going, not behind his back, and sends him back
    // (unless one stands there already: who walks to and fro meets the same signs again)
    if (!made && here >= 0 && left[here] < 65535 && left[here] > this.low + STRAY && this.head.d >= 0 && this.tried !== this.head) {
      this.tried = this.head;   // once in two metres
      made = this.turnBack(here, this.head.d, to, seen);
      if (made) { this.low = left[here]; this.since = 0; }
    }
    if (!made && now.some((s) => readsSign(F, x, z, y, s))) this.since = 0;
    else if (!made && this.since >= STRAY && here >= 0) {
      // made where he does not see it come: from here, or from some steps on
      for (const n of [0, 8, 14]) { const v = n ? ahead(this.net, to, here, n) : here; if (v === null) break; const s = this.next(v, to); if (s && !seen(s)) { made = s; break; } }
      this.since = made ? 0 : STRAY - 4;
    }
    if (made) this.all.push(made);
    return { made, gone };
  }
  // the first sign from a place he is still to come to
  seed(x, z, y, goal, { to }) {
    this.mind();
    if (this.all.some((s) => s.goal === goal)) return null;
    this.goal = goal;
    const v = spanId(this.F, this.net, x, z, y), s = v < 0 ? null : this.next(v, to);
    if (s) this.all.push(s);
    return s;
  }
  // on along his heading, and round the corner where that ends: the first place he does not see yet but will read on coming near
  turnBack(here, d, to, seen) {
    const { next } = this.net, walk = [here];
    let a = here;
    while (walk.length < 44 && next[a * 4 + d] >= 0) walk.push(a = next[a * 4 + d]);
    const { x, z, y } = this.at(here);
    if (this.met(walk) || this.all.filter((s) => s.goal === this.goal && Math.abs(s.floor - y) < 2.4 && Math.hypot(s.x - x, s.z - z) < 28).length > 1) return null;
    const tries = [walk, ...[1, 3].map((e) => { const w = walk.slice(-9); let b = a; for (let n = 0; n < 14 && next[b * 4 + ((d + e) % 4)] >= 0; n++) w.push(b = next[b * 4 + ((d + e) % 4)]); return w; })];
    for (const post of [false, true]) for (const w of tries) for (let k = 8; k < w.length; k++) {
      if (to[w[k]] < 0) continue;
      const v = this.at(w[k - 8]), p = this.at(w[k]);
      for (const s of places(this.F, p, v.x, v.z)) {
        if ((s.how === 'post') !== post || this.near(s) || seen(s) || !readsSign(this.F, v.x + 0.5, v.z + 0.5, v.y, s)) continue;
        return this.point(s, w[k], to);
      }
    }
    return null;
  }
  // is there a sign to the goal that one reads on these steps?
  met(ids) { const now = this.all.filter((s) => s.goal === this.goal); return now.length > 0 && ids.some((a, k) => { if (k % 4) return false; const p = this.at(a); return now.some((s) => readsSign(this.F, p.x + 0.5, p.z + 0.5, p.y, s, 30)); }); }
  // (or three to this goal about there already: that is enough, however often one comes by)
  near(s) { return this.all.filter((q) => q.goal === this.goal && Math.hypot(q.x - s.x, q.z - s.z) < 20 && Math.abs(q.y - s.y) < 2.4).length > 2 || this.all.some((q) => q.goal === this.goal ? Math.hypot(q.x - s.x, q.z - s.z) < APART && Math.abs(q.y - s.y) < 2.4 : Math.hypot(q.x - s.x, q.z - s.z) < 3 && Math.abs(q.y - s.y) < 1.5); }
  at(a) { const i = this.net.tile[a], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return { x, z, y: this.net.lo[a] }; }
  // gives sign s, which one passes at a, its arrow: where the way is some steps on, as seen by one who reads it
  point(s, a, to) {
    const p = this.at(a), q = this.at(ahead(this.net, to, a, 7) ?? a), far = this.at(ahead(this.net, to, a, 12) ?? a), fx = -s.nx, fz = -s.nz, dx = q.x - p.x, dz = q.z - p.z;
    s.turn = dx || dz ? (Math.round(Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz) / (Math.PI / 4)) + 8) % 8 : 0;
    s.climb = far.y - p.y > 1.1 ? 1 : far.y - p.y < -1.1 ? -1 : 0;
    s.id = a; s.goal = this.goal;
    return s;
  }
  // the furthest place along the way from v where a sign can be read from v; null if one stands there already, or at the goal
  next(v, to) {
    const F = this.F, { next } = this.net, at = (a) => this.at(a);
    const ids = [v], reads = (p, s) => readsSign(F, p.x + 0.5, p.z + 0.5, p.y, s);
    while (ids.length < 72 && to[ids.at(-1)] >= 0) { const b = next[ids.at(-1) * 4 + to[ids.at(-1)]]; if (b < 0) break; ids.push(b); }
    if (ids.length < 5) return null;
    const P = ids.map(at), here = P[0];
    if (this.all.some((s) => s.goal === this.goal && s.id !== v && reads(here, s) && P.some((p, k) => k > 2 && Math.abs(p.x + 0.5 - s.px) < 1.6 && Math.abs(p.z + 0.5 - s.pz) < 1.6 && Math.abs(p.y - s.floor) < 1.2))) return null;
    const best = {}, plain = {};
    let end = 3;
    while (end < Math.min(P.length, 60) && Math.hypot(P[end].x - here.x, P[end].z - here.z) <= 42 && Math.abs(P[end].y - here.y) <= 5) end++;
    // from the far end inwards: the first few that can be read settle it
    for (let k = end - 1; k >= 3 && !(best.fixed && best.fixed.gain + best.fixed.k >= k + 8); k--) {
      const p = P[k];
      for (const s of places(F, p, here.x, here.z)) {
        const kind = s.how === 'post' ? 'post' : 'fixed';
        if (this.near(s)) continue;
        if (kind === 'post' && P.some((q) => Math.hypot(q.x + 0.5 - s.x, q.z + 0.5 - s.z) < 2.5)) continue;   // the way itself stays clear
        plain[kind] = { ...s, k };
        if (s.gain + k > (best[kind] ? best[kind].gain + best[kind].k : -1) && reads(here, s) && reads(P[1], s)) best[kind] = { ...s, k };
      }
    }
    // on a wall or from the ceiling if there is any such place, even one a little further round the corner
    const s = best.fixed ?? plain.fixed ?? best.post ?? plain.post;
    return s && this.point(s, ids[s.k], to);
  }
}

// small round lamps on the wall: where the main line goes through a narrow way one in about nine metres, and where no other
// light is near it, so that nobody has to go on into black
export function wallLamps(F) {
  const put = [];
  let run = 0;
  F.line.forEach((p, i) => {
    const n = F.line[i + 1], s = floorAt(F, p.x, p.z, p.y);
    if (!n || !s) return;
    const dx = n.x - p.x, dz = n.z - p.z, y = p.y + 2.05, free = (e) => { let k = 1; while (k < 7 && spanAt(F, p.x + dz * e * k, p.z + dx * e * k, y)) k++; return k; };
    const narrow = free(1) + free(-1) <= 7;
    if (!narrow) run = 0;
    else if (run++ < 2) return;
    if (!narrow && [...F.lamps, ...F.windows].some((l) => { const h = l.y ?? l.y0; return Math.hypot(l.x - p.x, l.z - p.z) < 11 && h > p.y && h < p.y + 9 && clear(F, p.x + 0.5, p.y + 1.6, p.z + 0.5, l.x + (l.dx ?? 0) * 0.6, h - 0.3, l.z + (l.dz ?? 0) * 0.6); })) return;
    if (put.some((l) => Math.abs(l.y - y) < 2.5 && Math.hypot(l.x - p.x, l.z - p.z) < 9)) return;
    for (const [nx, nz] of [[dz, dx], [-dz, -dx]]) for (let k = 0; k <= (narrow ? 3 : 9); k++) {
      const x = p.x - nx * k, z = p.z - nz * k;
      if (!spanAt(F, x, z, y)) break;
      if (!wallFor(F, x, z, y, nx, nz)) continue;
      const l = { kind: 'wall', nx, nz, y, r: 0.17, power: narrow ? 0.34 : 0.6, x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5 };
      put.push(l);
      return;
    }
  });
  // and on the stairs that go through the thick of the rock, wherever they are
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (F.foreign[i]) continue;
    const X = (i % SIZE) - HALF, Z = Math.floor(i / SIZE) - HALF;
    for (const s of F.column(X, Z)) {
      if (s.k !== 3 || s.hi - s.lo < 2.3) continue;
      // (a high one only in a shaft: by an open place it has the light of that)
      const y = s.lo + 2.05, wall = ([dx, dz]) => { for (let k = 1; k <= 5; k++) if (!spanAt(F, X + dx * k, Z + dz * k, y)) return true; return false; };
      if (s.hi - s.lo > 7 && !((wall(D4[0]) && wall(D4[1])) || (wall(D4[2]) && wall(D4[3])))) continue;
      const by = (l) => { const h = l.y ?? l.y0; return h > s.lo && h < s.lo + 9 && Math.hypot(l.x - X, l.z - Z) < (l.kind === 'wall' ? 7 : 6); };
      if (put.some(by) || F.lamps.some(by)) continue;
      const at = D4.find(([nx, nz]) => wallFor(F, X, Z, y, nx, nz));
      if (at) { const [nx, nz] = at; put.push({ kind: 'wall', nx, nz, y, r: 0.17, power: 0.95 * Math.max(1, (s.hi - s.lo) / 4.2), x: nx ? X + (nx > 0 ? 0.08 : 0.92) : X + 0.5, z: nz ? Z + (nz > 0 ? 0.08 : 0.92) : Z + 0.5 }); }
    }
  }
  F.lamps.push(...put);
}
