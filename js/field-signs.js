// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.look), writes its own list and nothing else. A hollow, niche or recess it
// wants is cut by a ground file that leaves a list of the places. No import from another placing file: what two need goes to a file of its own.
// Signs belong to where the player is, not to the whole world: they grow ahead of him along the way that leads on to the goal
// of the moment (wayTo), as the original makes them where one comes. When he nears one, the next is made where it can be read
// from the first. A new goal gives new ones, so arrows never contradict each other; one who strays is met by a new one.
// sign: { x, y, z middle of its face, nx, nz the way it faces, how: 'wall' | 'flag' | 'hung' | 'post', roof, floor, foot, side, turn, climb, goal, px, pz }
//    a flag stands out from a wall beside the way and faces who comes; side: at which end of it that wall is, 1 to the reader's right
//    turn: eighths of a full turn to the right from straight on (0 on, 2 right, 6 left; never back or aslant: user 2026-12-27); climb: 1 up, -1 down, 0 level;
//    goal: which landmark it leads to, the last is the way out; px, pz: where one passes it
import { SIZE, HALF, SIGN_W, EXIT_W } from './field-size.js';
import { EXIT_MARK } from './field-areas.js';
import { spanId, ahead } from './field-ways.js';
import { spanAt, floorAt, taken, clear, wallFor } from './field-sight.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const SIGHT = 80;   // metres: beyond, the haze hides a sign

// can its face be read by one standing at (x, z) on a floor at height y?
export function readsSign(F, x, z, y, s, most = 45) {
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  return d < most && d > 0.3 && (dx * s.nx + dz * s.nz) / d > 0.3 && Math.abs(s.y - y) < 9 && clear(F, x, y + 1.6, z, s.x + s.nx * 0.12, s.y, s.z + s.nz * 0.12);
}
// open level floor all round, and off the main line: a post here is in nobody's way
function free(F, x, z, y) {
  if (taken(F, x + 0.5, z + 0.5, y, y + 2.3, 1.2)) return false;
  for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const s = F.column(x + a, z + b).find((q) => Math.abs(q.lo - y) < 0.05); if (!s || s.line || F.blockedBy(x + a + 0.5, z + b + 0.5, y)) return false; }
  return true;
}
// where a sign may be for one who comes from (vx, vz) and passes p: on walls, out from a wall beside him, from the ceiling, on a
// post. w: half its width; cost: how much sooner one would take another place
function* places(F, p, vx, vz, w = SIGN_W / 2) {
  const s = floorAt(F, p.x, p.z, p.y);
  if (!s || s.well) return;   // (in the stairwell down to the way out there is one way only)
  const long = Math.hypot(vx - p.x, vz - p.z) || 1, toward = D4.map(([x, z]) => [x, z, (x * (vx - p.x) + z * (vz - p.z)) / long]);
  const facing = toward.filter((d) => d[2] > 0.35).sort((a, b) => b[2] - a[2]);
  const base = { goal: 0, floor: p.y, px: p.x + 0.5, pz: p.z + 0.5 };
  if (!facing.length) return;
  const wall = (x0, z0, nx, nz, most, cost) => {
    for (let k = 0; k <= most; k++) {
      const x = x0 - nx * k, z = z0 - nz * k, y = p.y + 1.95;
      if (!spanAt(F, x, z, y)) return null;
      if (wallFor(F, x, z, y, nx, nz)) return { ...base, how: 'wall', nx, nz, y, x: nx ? x + (nx > 0 ? 0 : 1) : x + 0.5, z: nz ? z + (nz > 0 ? 0 : 1) : z + 0.5, cost: cost + k * 0.5 };
    }
    return null;
  };
  // the wall one walks towards, or beside that
  for (const [nx, nz] of facing) for (let side = 0; side <= FAR_SIDE; side++) for (const e of side ? [1, -1] : [1]) { const at = wall(p.x + (nz ? side * e : 0), p.z + (nx ? side * e : 0), nx, nz, FAR_WALL, side * 0.6); if (at) yield at; }
  // out from the wall one walks along, over his head: only so can a sign beside the way say straight on
  const [fx, fz] = facing[0];
  for (const e of [1, -1]) for (let k = 0; k <= FAR_FLAG; k++) {
    const mx = -fz * e, mz = fx * e, x = p.x - mx * k, z = p.z - mz * k, y = p.y + 2.4;   // (mx, mz): from the wall to the way
    if (!spanAt(F, x, z, y)) break;
    if (!wallFor(F, x, z, y, mx, mz)) continue;
    const out = w + 0.1, at = { x: mx ? x + (mx > 0 ? 0 : 1) + mx * out : x + 0.5, z: mz ? z + (mz > 0 ? 0 : 1) + mz * out : z + 0.5 };
    // (room for the whole of it, and before it)
    if (![0, 1].every((n) => [0, 1].every((g) => { const a = x + mx * n + fx * g, c = z + mz * n + fz * g; return spanAt(F, a, c, y - 0.35) && spanAt(F, a, c, y + 0.35) && !F.blockedBy(a + 0.5, c + 0.5, y - 1.2, 0); })) || taken(F, at.x, at.z, y - 0.35, y + 0.35, w + 0.1)) break;
    yield { ...base, ...at, how: 'flag', nx: fx, nz: fz, y, side: mx * fz - mz * fx > 0 ? -1 : 1, cost: k * 0.5 };
    break;
  }
  // the walls one walks along: read from the side, coming near
  for (const [nx, nz, d] of toward) if (Math.abs(d) <= 0.35) { const at = wall(p.x, p.z, nx, nz, FAR_SIDE, 4); if (at) yield at; }
  const [nx, nz] = facing[0];
  // over the way itself if the ceiling is low enough there, else over the floor beside it, or a little before or behind that
  const hang = (side, fore) => {
    const x = p.x + (nz ? side : 0) - nx * fore, z = p.z + (nx ? side : 0) - nz * fore, q = side || fore ? floorAt(F, x, z, p.y) : s, high = q ? q.hi - p.y : 0;
    if (high < 3 || high > 9 || ![-1, 0, 1].every((k) => { const t = spanAt(F, x + (nz ? k : 0), z + (nx ? k : 0), p.y + 2.6); return t && t.hi >= q.hi - 0.05; })) return null;
    // clear of the columns with the whole breadth of it
    if (F.columns.some((c) => { const e = (c.r ?? c.hx) + 0.1, along = Math.abs(nz ? c.x - x - 0.5 : c.z - z - 0.5), off = Math.abs(nz ? c.z - z - 0.5 : c.x - x - 0.5); return along < EXIT_W / 2 + e && off < 0.15 + e && c.y0 < p.y + 3.1 && c.y1 > p.y + 2.1; })) return null;
    return { ...base, how: 'hung', nx, nz, y: p.y + 2.62, x: x + 0.5, z: z + 0.5, roof: q.hi, cost: side || fore ? 2 : 0 };
  };
  seek: for (const fore of [0, 2, -2, 3, -3]) for (const side of [0, 2, -2, 4, -4, 5, -5]) { const at = hang(side, fore); if (at) { yield at; break seek; } }
  for (const side of [4, -4, 3, -3]) {
    const x = p.x + (nz ? side : 0), z = p.z + (nx ? side : 0), q = floorAt(F, x, z, p.y);
    if (q && free(F, x, z, q.lo) && !(q.wl - q.lo > 0.5) && !F.blockedBy(x + 0.5, z + 0.5, q.lo, 0.5) && [-1, 1].every((k) => spanAt(F, x + (nz ? k : 0), z + (nx ? k : 0), p.y + 2))) { yield { ...base, how: 'post', nx, nz, y: q.lo + 1.95, foot: q.lo, x: x + 0.5, z: z + 0.5, cost: 0 }; break; }
  }
}

// How thick they may stand. Metres one WALKS from a sign to the next: a wall between two of them parts them as far as the way
// round it is long; but two that can be seen at once are as near as they look. On along the way they may follow sooner than
// where one turns back
const ON = 16, BACK = 26;
const FAR_WALL = 9, FAR_SIDE = 6, FAR_FLAG = 4;   // metres from the way to a wall that will still do
const OFF = 5;   // metres off the way is as far as a sign may be
const WAIT = { wall: 0, flag: 0, hung: 26, post: 60 };   // metres without a sign before one that is on no wall will do
const AHEAD = 80, GONE = 130, STRAY = 12, ASTRAY = 8;   // metres: how near a sign one is when the next is made; how far off one is dropped; how far one goes the wrong way before one tells
const run = (look, hidden) => { for (;;) { const { value, done } = look.next(hidden); if (done) return value; } };
export class Signs {
  constructor(F, net) { this.F = F; this.net = net; this.all = []; this.goal = -1; this.since = 0; this.from = null; this.low = 65535; this.head = null; this.job = null; this.pace = Infinity; }   // pace: places looked at in one call, that no frame is a long one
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
  // way: wayTo of the goal. seen(s): is it before his eyes at this moment? -> { made, gone }, at most one made in a call
  update({ x, z, y }, goal, way, seen = () => false) {
    this.mind();
    const F = this.F, gone = [], here = spanId(F, this.net, Math.floor(x), Math.floor(z), y), { left } = way;
    if (goal !== this.goal) { this.goal = goal; this.since = STRAY; this.low = 65535; }
    // Nothing comes or goes before his eyes: what stands in the open between him and it waits, unless he looks elsewhere
    const open = (s) => Math.hypot(s.x - x, s.z - z) < SIGHT && clear(F, x, y + 1.6, z, s.x + s.nx * 0.12, s.y, s.z + s.nz * 0.12);
    const hidden = (s) => !open(s) || (!seen(s) && Math.hypot(s.x - x, s.z - z) > 6);
    this.all = this.all.filter((s) => { const go = (Math.hypot(s.x - x, s.z - z) > GONE || s.goal !== goal) && hidden(s); if (go) gone.push(s); return !go; });
    if (this.from) this.since += Math.min(2, Math.hypot(x - this.from[0], z - this.from[1]));
    this.from = [x, z];
    // the way he is heading, over the last two metres
    const turned = !this.head || Math.hypot(x - this.head.x, z - this.head.z) > 2;
    if (turned) { const h = this.head, dx = h ? x - h.x : 0, dz = h ? z - h.z : 0; this.head = { x, z, d: Math.hypot(dx, dz) > 6 || (!dx && !dz) ? -1 : Math.abs(dx) > Math.abs(dz) ? (dx > 0 ? 0 : 2) : dz > 0 ? 1 : 3 }; }
    if (here >= 0) this.low = Math.min(this.low, left[here]);
    const now = this.all.filter((s) => s.goal === goal);
    if (now.some((s) => readsSign(F, x, z, y, s))) this.since = 0;
    // (looked for once in two metres: where there was no place a step before there is none now)
    if (!this.job && turned && here >= 0 && left[here] < 65535) {
      // the next one after each he comes near, long before he gets there
      const s = now.find((q) => !q.led && Math.hypot(q.x - x, q.z - z) < AHEAD);
      // he missed one and goes the wrong way: the next stands before him where he is going, not behind his back, and sends him back
      // (unless one stands there already: who walks to and fro meets the same signs again)
      const ways = [];
      if (s) ways.push(() => ({ look: this.next(s.id, way, s), done: (q) => { if (q || q === false) s.led = true; } }));
      if (left[here] > this.low + ASTRAY && this.head.d >= 0) ways.push(() => ({ look: this.turnBack(here, this.head.d, way), done: (q) => { if (q) this.low = left[here]; } }));
      if (this.since >= STRAY || left[here] > this.low + ASTRAY) ways.push(() => ({ look: this.next(here, way, null), done: () => {} }));
      if (ways.length) this.job = ways[(this.turn = (this.turn ?? 0) + 1) % ways.length]();   // (in turns: none of them keeps the others waiting)
      if (this.job) this.job.goal = goal;
    }
    if (this.job && this.job.goal !== goal) this.job = null;
    let made = null;
    for (let n = 0; this.job && n < this.pace; n++) {
      const { value, done } = this.job.look.next(hidden);
      if (!done) continue;
      // (he has gone on since the search began)
      if (value && hidden(value) && !this.beside(value) && !this.crowded(value.id, way) && !this.crowdedAt(value, way)) made = value;
      this.job.done(value ? made : value); this.job = null;
    }
    if (made) { this.all.push(made); this.since = 0; }
    return { made, gone };
  }
  // the first sign from a place he is still to come to
  seed(x, z, y, goal, way) {
    this.mind();
    if (this.all.some((s) => s.goal === goal)) return null;
    this.goal = goal;
    const v = spanId(this.F, this.net, x, z, y), s = v < 0 ? null : run(this.next(v, way, null), () => true) || null;
    if (s) this.all.push(s);
    return s;
  }
  // on along his heading, and round the corner where that ends: the first place he does not see yet but will read on coming near
  *turnBack(here, d, way) {
    let hidden = yield;
    const { next } = this.net, walk = [here], { to } = way;
    let a = here;
    while (walk.length < 44 && next[a * 4 + d] >= 0) walk.push(a = next[a * 4 + d]);
    if (this.met(walk)) return null;
    const tries = [walk, ...[1, 3].map((e) => { const w = walk.slice(-9); let b = a; for (let n = 0; n < 14 && next[b * 4 + ((d + e) % 4)] >= 0; n++) w.push(b = next[b * 4 + ((d + e) % 4)]); return w; })];
    for (const how of ['flag', 'wall', 'hung']) for (const w of tries) for (let k = 4; k < w.length; k += 1) {
      hidden = yield;
      if (to[w[k]] < 0 || this.crowded(w[k], way)) continue;
      const v = this.at(w[Math.max(0, k - 8)]), p = this.at(w[k]);
      for (const s of places(this.F, p, v.x, v.z, this.half())) {
        if (s.how !== how || !hidden(s) || !readsSign(this.F, v.x + 0.5, v.z + 0.5, v.y, s) || this.crowdedAt(s, way) || this.beside(s)) continue;
        if (this.point(s, w[k], way) && this.plain(s, v)) return s;
      }
    }
    return null;
  }
  // is there a sign to the goal that one reads on these steps?
  met(ids) { const now = this.all.filter((s) => s.goal === this.goal); return now.length > 0 && ids.some((a, k) => { if (k % 4) return false; const p = this.at(a); return now.some((s) => readsSign(this.F, p.x + 0.5, p.z + 0.5, p.y, s, 30)); }); }
  at(a) { const i = this.net.tile[a], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return { x, z, y: this.net.lo[a] }; }
  // the floor before a sign: on a far wall that is some way from where one passes it
  foot(q) { return spanId(this.F, this.net, Math.floor(q.x + q.nx * 0.5), Math.floor(q.z + q.nz * 0.5), q.floor); }
  // how far one walks from sign q to every place within BACK metres
  round(q) {
    if (!q.round) {
      const { next } = this.net, list = [q.id, this.foot(q)].filter((a, k, l) => a >= 0 && l.indexOf(a) === k), got = (q.round = new Map(list.map((a) => [a, 0])));
      for (let k = 0; k < list.length; k++) { const a = list[k], n = got.get(a) + 1; if (n > BACK) break; for (let d = 0; d < 4; d++) { const b = next[a * 4 + d]; if (b >= 0 && !got.has(b)) { got.set(b, n); list.push(b); } } }
    }
    return q.round;
  }
  // Is one who passes a too near to a sign already, by the way he walks? It is enough to be ON metres further along than the one before
  crowded(a, { left }, back = false) {
    return this.all.some((q) => { const n = this.round(q).get(a); return n !== undefined && n < (!back && q.goal === this.goal && left[a] < left[q.id] && Math.abs(left[q.id] - left[a] - n) < 8 ? ON : BACK); });
  }
  crowdedAt(s, way, back = false) { const a = this.foot(s); return a >= 0 && this.crowded(a, way, back); }
  // or would it be seen together with one that is as near as that, or crowd a place that has enough already?
  beside(s, back = false) {
    let near = 0;
    for (const q of this.all) {
      const d = Math.hypot(q.x - s.x, q.z - s.z);
      if (d < (back ? BACK : ON) && Math.abs(q.y - s.y) < 9 && clear(this.F, q.x + q.nx * 0.3, q.y, q.z + q.nz * 0.3, s.x + s.nx * 0.3, s.y, s.z + s.nz * 0.3)) return true;
      if (q.goal === this.goal && d < 28 && ++near >= 3) return true;
    }
    return false;
  }
  // can one walk straight from p to q, with room on either side?
  straight(p, q) {
    const dx = q.x - p.x, dz = q.z - p.z, l = Math.hypot(dx, dz), n = Math.ceil(l * 3);
    for (const e of [-0.3, 0.3]) for (let k = 1, y = p.y; k <= n; k++) {
      const s = floorAt(this.F, Math.floor(p.x + 0.5 + (dx * k) / n - (dz / l) * e), Math.floor(p.z + 0.5 + (dz * k) / n + (dx / l) * e), y);
      if (!s) return false;
      y = s.lo;
    }
    return true;
  }
  half() { return (this.goal === EXIT_MARK ? EXIT_W : SIGN_W) / 2; }
  // Does one who does as arrow t of sign s says get on? From a he walks that way as far as five metres and is nearer to the goal
  // with every step but one. Beside an opening fewer will do, if the way goes on through that
  leads(s, a, t, { to, left }) {
    const { next } = this.net, ahead4 = D4.findIndex(([x, z]) => x === -s.nx && z === -s.nz), d = (ahead4 + t / 2) % 4;
    let b = a, n = 0;
    while (n < 5 && next[b * 4 + d] >= 0) {
      b = next[b * 4 + d]; n++;
      if (left[b] > left[a] - n + 1) return false;
      if (s.how === 'wall' && t && n < 3 && to[b] === ahead4) { let c = b, k = 0; while (k < 3 && next[c * 4 + ahead4] >= 0) { c = next[c * 4 + ahead4]; k++; } if (k === 3) return left[c] < left[b]; }
    }
    return n >= 3;
  }
  // gives sign s, which one passes at a, its arrow: the way on from the place before the sign itself, as seen by one who reads it:
  // straight on if it can be, else left or right. Never straight on upon a wall: that would send him into it; it shows the opening
  // beside it. null: no arrow would be true there, so it is no place for a sign
  point(s, a, way) {
    const { to } = way, under = this.foot(s), from = s.how === 'wall' ? under : a;
    if (from < 0 || under < 0 || way.left[from] === 65535) return null;
    // (towards the farthest place of the way he can walk straight to: round a corner it would point into the wall)
    const p = this.at(from), far = this.at(ahead(this.net, to, from, 12) ?? from);
    let q = p;
    for (let n = 1; n <= 12; n++) { const b = ahead(this.net, to, from, n); if (b === null) break; const o = this.at(b); if (n < 4 || this.straight(p, o)) q = o; }
    const fx = -s.nx, fz = -s.nz, dx = q.x - p.x, dz = q.z - p.z;
    if (!dx && !dz) return null;
    const on = Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz) / (Math.PI / 4), side = on < 0 ? 6 : 2;
    if (Math.abs(on) > 2.6) return null;
    const turn = (Math.abs(on) <= 1 ? [0, side] : Math.abs(on) <= 1.5 ? [side, 0] : [side]).find((t) => (t || s.how !== 'wall') && this.leads(s, from, t, way) && (under === from || this.leads(s, under, t, way)));
    if (turn === undefined) return null;
    s.turn = turn;
    s.climb = far.y - p.y > 1.1 ? 1 : far.y - p.y < -1.1 ? -1 : 0;
    s.id = a; s.goal = this.goal;
    return s;
  }
  // can one who reads it at v walk straight up to it? Else (over a pit, past a corner) its arrow would mean nothing to him yet
  plain(s, v) { const f = s.how === 'wall' ? this.foot(s) : s.id; return f >= 0 && this.straight(v, this.at(f)); }
  // is the way so narrow at a, going towards b, that whoever goes there comes through? (7 m at most from side to side)
  neck(a, b) {
    const { next } = this.net, p = this.at(a), q = this.at(b), d = Math.abs(q.x - p.x) > Math.abs(q.z - p.z) ? 1 : 0;
    let wide = 1;
    for (const e of [d, d + 2]) for (let c = a; wide < 8 && next[c * 4 + e] >= 0; wide++) c = next[c * 4 + e];
    return wide < 8;
  }
  // The next sign on the way from v (where sign `after` is passed; null: where he stands). It is read some steps before one gets to
  // it, and best where the way bends. null: there is a place, but he would see it come; false: no place at all
  *next(v, way, after) {
    let hidden = yield;
    const F = this.F, { next } = this.net, { to } = way, ids = [v];
    while (ids.length < 96 && to[ids.at(-1)] >= 0) { const b = next[ids.at(-1) * 4 + to[ids.at(-1)]]; if (b < 0) break; ids.push(b); }
    const P = ids.map((a) => this.at(a)), bend = (k) => { const a = P[Math.max(0, k - 5)], b = P[k], c = P[Math.min(P.length - 1, k + 6)], ax = b.x - a.x, az = b.z - a.z, cx = c.x - b.x, cz = c.z - b.z, n = Math.hypot(ax, az) * Math.hypot(cx, cz); return n ? 1 - (ax * cx + az * cz) / n : 0; };
    const first = after ? ON : 4, last = Math.min(P.length - 4, first + 56), reads = (p, s) => readsSign(F, p.x + 0.5, p.z + 0.5, p.y, s);
    let best = null, waits = false;
    for (let k = first; k <= last; k += 2) {
      if (best && k > best.k + 26) break;
      if (this.crowded(ids[k], way)) continue;
      hidden = yield;
      const v0 = P[Math.max(0, k - 10)], v1 = P[Math.max(0, k - 6)], worth = 14 * Math.min(1.2, bend(k)) + (this.neck(ids[k], ids[k + 3]) ? 6 : 0) - 0.35 * (k - first);
      if (v0.x === P[k].x && v0.z === P[k].z) continue;
      for (const s of places(F, P[k], v0.x, v0.z, this.half())) {
        if (k - first + this.since < WAIT[s.how] && !(way.left[v] > this.low + ASTRAY && s.how !== 'post')) continue;
        const off = Math.min(...P.slice(Math.max(0, k - 6), k + 15).map((q) => Math.hypot(q.x + 0.5 - s.x, q.z + 0.5 - s.z)));
        if (off > OFF || !this.point(s, ids[k], way)) continue;
        // (straight on is what one follows without a thought)
        const gain = worth - s.cost - off + (s.turn ? 0 : 6) - (s.how === 'hung' ? 14 : s.how === 'post' ? 30 : 0);
        if (best && gain <= best.gain) continue;
        if (!reads(v0, s) || !reads(v1, s) || !this.plain(s, v1) || this.crowdedAt(s, way) || this.beside(s)) continue;
        if (s.how === 'post' && P.some((q) => Math.hypot(q.x + 0.5 - s.x, q.z + 0.5 - s.z) < 2.5)) continue;   // the way itself stays clear
        if (!hidden(s)) { waits = true; continue; }
        best = { ...s, k, gain };
      }
    }
    return best ?? (waits ? null : false);
  }
}
