// STAGE 1, the terrain
// The way out lies under water, far down. Near the last landmark a dark doorway in a wall leads into a narrow stairwell. It goes
// down flight after flight, each landing less lit than the one before; only a long way down there
// is water, with a lamp shining in it, and the stairs go on into that. It closes over the eyes, past the lamp all is dark, and round the last corner a high hall opens with a great
// window shining in the wall at its far end.
//
// In the hall of the board over the abyss (js/field-halls.js) there are no stairs: one steps off the end of the board, sinks to the bed,
// and the doorway stands down there, an arch in the wall of the pool. What lies behind is the same.
//
// It is dug when all else is finished, into solid rock: no floor is touched, only the wall where the doorway is. Where there is
// no room for it anywhere a door stands above, as it was.
//   the landmark besides, where one steps off: leap { x, z, y, dx, dz, to: { x, z, y }, wl, arch: { x, z } } the tile at the end of the board, the way one
//   steps off it and where one comes down; its three tiles across have no railing there. hall.gate: the arch { x, z, dx, dz, y, high }
//   a span of it: well, k 3; dive where the water stands over it: one walks on its bed, the eyes at their own height
//   the landmark: out { x, z, y, axis, ux, uz } the last tile, before the window, and the side one comes from; foot [x, y, z]
//   the floor before the doorway; wl the height of the water; at and step are those of the window
import { carve } from './field-ground.js';
import { HALF } from './field-size.js';
import { EXIT_MARK } from './field-areas.js';
import { hash2, mulberry32 } from './rng.js';

const r1 = (v) => Math.round(v * 10) / 10, D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const TALL = 2.6, ROOF = 0.5;   // how high the way is, the least rock round it
const FAR = 48;                  // how far from the landmark it may begin
const DOWN = 12.8, LONG = 46, DEEP = 6;   // the dry stairs go down at least so far and are so many metres to walk; so far under them lies the bed of the last hall
const SEEN = 16;                 // m: the window is not seen from further away than this
const TRIES = 16;                // plans thrown before it is the plain one

// No two are alike: a way in, a way of going down, and what lies under the water are drawn apart from each other.
// Every plan is put together from the same pieces by one that walks it (Way): blocks of 2 by 2 tiles, flights between them, rooms.
//   ways down   fold: turning back on itself; coil: always round the same way, about rock or about an open shaft with the water far down in it;
//               bend: a corner at every landing, to either side; reach: long flights straight on, with a turn somewhere
//   halls       long: high from the first step; pillars: wide, between two rows of piers; sinking: wide steps down, the ceiling stays where it is;
//               rising: up to a dais; round: a rotunda;
//               corner: it turns, so that one sees the light on the far wall first and the window only from the bend
//   on the way  a level passage or a room between two flights; under water two or three of SWIMS one after the other, in the dark:
//               passage, turns, hump: up some steps and down again, dip: down and up, piers: a room to cross between piers, its way out to one side
// What waits at the end is always the same great window (field-mesh.js): it is the way there that differs.
const HALLS = ['long', 'pillars', 'sinking', 'rising', 'round', 'corner'], INS = ['plain', 'porch', 'room', 'hook'], DOWNS = ['fold', 'coil', 'shaft', 'bend', 'reach'], SWIMS = ['passage', 'turns', 'hump', 'dip', 'piers'];
// Walks through the rock from the floor before the doorway (t 0, s 0 and 1), into the wall (t) and to the side (s). Everything is kept as
// tiles { t, s, lo, hi, part }, bed and ceiling over the doorway's floor; the line goes along the tiles it steps on
class Way {
  constructor() { this.tiles = []; this.at = new Map(); this.way = []; this.lamps = []; this.part = 0; this.walked = 0; }
  put(t, s, lo, hi, shaft = false) { const was = this.at.get(`${t},${s}`); if (was?.lo === r1(lo)) return was; const q = { t, s, lo: r1(lo), hi: r1(hi), part: this.part, shaft }; this.tiles.push(q); if (!shaft) this.at.set(`${t},${s}`, q); return q; }
  fill(t0, s0, t1, s1, lo, high = TALL) { for (let t = Math.min(t0, t1); t <= Math.max(t0, t1); t++) for (let s = Math.min(s0, s1); s <= Math.max(s0, s1); s++) this.put(t, s, lo, lo + high); }
  step(t, s) { const q = this.at.get(`${t},${s}`), p = this.way.at(-1); if (p && p.t === q.t && p.s === q.s) return; q.way = true; this.way.push(q); }
  // along one way, then along the other
  to(t, s, first = 0) {
    for (const k of [first, 1 - first]) for (;;) { const p = this.way.at(-1), left = k ? s - p.s : t - p.t; if (!left) break; this.step(p.t + (k ? 0 : Math.sign(left)), p.s + (k ? Math.sign(left) : 0)); }
  }
  // the block of 2 by 2 whose least corner is (t, s), at height lo
  block(t, s, lo) { this.part++; this.b = { t, s, lo }; this.fill(t, s, t + 1, s + 1, lo); }
  // the tile of the block on its side towards d that is nearest to where one stands
  edge(d) { const { t, s } = this.b, [dt, ds] = D4[d], p = this.way.at(-1), near = (v, a) => Math.min(a + 1, Math.max(a, v)); return dt ? [dt > 0 ? t + 1 : t, near(p.s, s)] : [near(p.t, t), ds > 0 ? s + 1 : s]; }
  // on from the block towards d: n steps of k * 0.4 m down (k 0: level), and a block at the end of them
  go(d, n, k = 1) {
    const [dt, ds] = D4[d], { t, s, lo } = this.b, [a, c] = this.edge(d);
    this.to(a, c, ds ? 0 : 1); this.part++;
    for (let q = 1; q <= n; q++) { const T = t + dt * (dt > 0 ? q + 1 : q), S = s + ds * (ds > 0 ? q + 1 : q); this.fill(T, S, T + (ds ? 1 : 0), S + (dt ? 1 : 0), lo - 0.4 * k * q); }
    this.block(t + dt * (n + 2), s + ds * (n + 2), lo - 0.4 * k * (n + 1));
    this.to(a + dt * (n + 1), c + ds * (n + 1)); this.d = d;
  }
  // on from the block towards d into a room, `long` tiles that way and from -left to right to the side, and to a way out in its far
  // corner: on, or (aside) through the wall there. every: a pier so often, where one does not walk. -> the way it goes on
  room(d, long, left, right, high, aside, every = 0) {
    const [dt, ds] = D4[d], [a, c] = this.edge(d), { lo } = this.b, at = (n, k) => [a + dt * n + ds * k, c + ds * n + dt * k], far = right >= left ? right : -left, sign = Math.sign(far);
    this.to(a, c, ds ? 0 : 1); this.part++;
    const block = [[long - 1, far - sign], [long - 1, far], [long, far - sign], [long, far]];
    for (let n = 1; n <= long; n++) for (let k = -left; k <= right; k++) if (!(every && n % every === 2 && Math.abs(k) % 2 === 0 && k && n < long - 2)) this.put(...at(n, k), lo, lo + high);
    const cells = block.map(([n, k]) => at(n, k));
    this.to(...at(long - 1, 0), ds ? 1 : 0); this.to(...at(long - 1, far - sign));
    this.b = { t: Math.min(...cells.map((q) => q[0])), s: Math.min(...cells.map((q) => q[1])), lo };
    return aside ? D4.findIndex(([x, y]) => x === ds * sign && y === dt * sign) : d;
  }
  // the block made longer to the side d, by two tiles and the wall between two flights
  aside(d) { const [dt, ds] = D4[d], { t, s, lo } = this.b, part = this.part; this.fill(Math.min(t, t + 3 * dt), Math.min(s, s + 3 * ds), Math.max(t, t + 3 * dt) + 1, Math.max(s, s + 3 * ds) + 1, lo); this.part = part; this.b = { t: t + 3 * dt, s: s + 3 * ds, lo }; }
  // a lamp on the wall one comes towards, over the far side of the landing (d: towards that wall)
  lamp(d, t, s) { const q = this.at.get(`${t},${s}`); this.lamps.push({ t, s, lo: q.lo, d }); }
}
const D4back = (d) => (d + 2) % 4;

// -> the plan { tiles, way, lamps, wl, panes }, or null where it would run into itself
function plan(r, { into, down, hall, wing, swims }) {
  const W = new Way(), turn = (d, side) => (d + (side > 0 ? 1 : 3)) % 4, pick = (list) => list[Math.floor(r() * list.length)];
  // --- the way in ---
  let d = 0;
  if (into === 'porch') { W.fill(1, -1, 1, 2, 0, 3.4); W.step(1, 1); W.block(2, 0, 0); W.step(2, 1); }
  else if (into === 'room') {
    // a low room behind the wall, and the stairs begin out of sight of the doorway
    W.fill(1, 0, 1, 1, 0); W.step(1, 1); W.part++;
    const s = wing > 0 ? 0 : -4; W.fill(2, s, 6, s + 5, 0, 3.4); W.step(2, 1);
    const b = wing > 0 ? 4 : -4; W.b = { t: 5, s: b, lo: 0 }; W.to(5, b < 0 ? b + 1 : b, 0); W.lamps.push({ t: 6, s: wing > 0 ? 1 : 0, lo: 0, d: 0 });
  } else { W.block(1, 0, 0); W.step(1, 1); if (into === 'hook') { W.go(0, 3, 0); d = turn(0, wing); W.lamps.push({ t: 7, s: wing > 0 ? 1 : 0, lo: 0, d: 0 }); W.d = d; } }
  // --- the stairs: dry ones, then on into the water until it is deep enough ---
  const run = { fold: pick([5, 7, 7, 9]), coil: pick([3, 4, 5]), shaft: pick([3, 4]), bend: pick([5, 6, 7]), reach: pick([9, 11]) }[down], fall = 0.4 * (run + 1);
  const dry = Math.max(Math.ceil(DOWN / fall - 0.01), Math.ceil(LONG / (run + (down === 'fold' ? 5 : 2)))), wet = Math.ceil((DEEP + (hall === 'rising' ? 1.2 : 0)) / fall - 0.01), from = { ...W.b };
  const round = [];   // where the first four landings lie
  let side = wing;
  const begun = W.way.length, bend = 1 + Math.floor(r() * (dry - 1));
  // (the shaft is one piece from top to bottom, and nothing comes between its flights)
  const halts = down === 'shaft' ? [] : [1 + Math.floor(r() * (dry - 2)), ...(r() < 0.5 ? [1 + Math.floor(r() * (dry - 2))] : [])];
  for (let n = 0; n < dry + wet; n++) {
    W.go(d, run);
    const { t, s } = W.b, [dt, ds] = D4[d], last = n === dry + wet - 1;
    if (n < 4) round.push([t, s]);
    if (n <= dry) W.lamp(d, dt > 0 ? t + 1 : t, ds > 0 ? s + 1 : s);
    if (down === 'fold') { if (!last) { W.aside(turn(d, side)); if (n <= dry) { W.lamps.at(-1).t += D4[turn(d, side)][0]; W.lamps.at(-1).s += D4[turn(d, side)][1]; } } d = last ? d : D4back(d); side = -side; }
    else if (down === 'bend') { side = n % 2 ? pick([1, -1]) : side; if (!last) d = turn(d, side); }
    else if (down === 'reach') { if (n + 1 === bend || n + 1 === dry) d = turn(d, side); }
    else if (!last) d = turn(d, side);
    if (halts.includes(n)) { if (r() < 0.5) W.go(d, pick([2, 3, 5]), 0); else d = W.room(d, pick([5, 6]), ...pick([[1, 3], [3, 1], [2, 2]]), 3.4, down !== 'fold' && r() < 0.5); }
  }
  const wl = r1(from.lo - dry * fall - 0.5), bed = W.b.lo;
  // the shaft in the middle of the coil, open from the first landing down to the last. Its bed is that of the last flights, so that nothing opens into it lower down
  if (down === 'shaft') {
    const t1 = Math.min(...round.map((q) => q[0])) + 2, s1 = Math.min(...round.map((q) => q[1])) + 2;
    for (let t = t1; t < t1 + run; t++) for (let s = s1; s < s1 + run; s++) W.put(t, s, bed, from.lo + TALL, true);
  }
  // --- under water: out of the stairs round a corner ---
  d = turn(d, down === 'coil' || down === 'shaft' ? -side : side);
  return drowned(W, r, { d, hall, swims, wl, bed, dry: begun, names: [into, down] });
}
// the plan of a way that begins under water, behind an arch three metres wide
function sunken(r, { hall, swims, wl }) {
  const W = new Way();
  W.fill(1, -1, 3, 1, 0, GATE); for (const t of [1, 2, 3]) W.step(t, 0);
  W.block(4, 0, 0); W.step(4, 0);
  return drowned(W, r, { d: 0, hall, swims, wl, bed: 0, dry: 0, names: ['arch'] });
}
// along a dark passage, and into the hall
function drowned(W, r, { d, hall, swims, wl, bed, dry, names }) {
  const turn = (e, side) => (e + (side > 0 ? 1 : 3)) % 4, pick = (list) => list[Math.floor(r() * list.length)];
  const long = { long: pick([9, 10, 11]), pillars: 11, sinking: 11, rising: 11, round: 9, corner: 8 }[hall], half = hall === 'round' ? 4 : 3;   // (its corners are rounded by a metre: the window has to fit between them)
  W.go(d, 1 + Math.floor(r() * 2), 0);
  for (const swim of swims) {
    if (swim === 'passage') W.go(d, pick([4, 5, 6]), 0);
    else if (swim === 'turns') { d = turn(d, pick([1, -1])); W.go(d, pick([2, 3]), 0); }
    else if (swim === 'hump') { W.go(d, 3, -1); W.go(d, 3, 1); }
    else if (swim === 'dip') { W.go(d, 3, 1); W.go(d, 3, -1); }
    else d = W.room(d, pick([7, 8]), ...pick([[2, 4], [4, 2], [3, 3]]), 3.8, r() < 0.6, 2 + Math.floor(r() * 2));
  }
  d = turn(d, pick([1, -1])); W.go(d, 2, 0);   // (and one corner more at the end: only from there one sees the window)
  const [dt, ds] = D4[d], [t0, s0] = W.edge(d), over = Math.min(hall === 'rising' ? 6.4 : 5.2, wl - bed - 0.2), at = (n, k) => [t0 + dt * n + ds * k, s0 + ds * n + dt * k];
  W.to(t0, s0, ds ? 0 : 1); W.part++;
  for (let n = 1; n <= long; n++) for (let k = -half; k <= half; k++) {
    const step = hall === 'sinking' ? -Math.min(4, Math.max(0, n - 2)) : hall === 'rising' ? Math.min(3, Math.max(0, n - 5)) : 0;
    if (hall === 'pillars' && Math.abs(k) === 2 && n % 3 === 0) continue;   // (none against the end wall: the window is there)
    if (hall === 'round' && Math.hypot(n - 1 - (long - 1) / 2, k) > long / 2 + 0.2 && Math.abs(k) > 3) continue;
    W.put(...at(n, k), bed + 0.4 * step, bed + over);
  }
  if (hall === 'corner') {
    const to = pick([1, -1]);
    for (let n = 2; n <= 8; n++) for (let k = 4; k <= 9; k++) W.put(...at(n, k * to), bed, bed + over);
    for (let n = 1; n <= 5; n++) W.step(...at(n, 0));
    for (let k = 1; k <= 9; k++) W.step(...at(5, k * to));
  } else for (let n = 1; n <= long; n++) W.step(...at(n, 0));
  const end = W.way.at(-1), axis = W.way.at(-2).t === end.t ? 't' : 's', straight = W.way.length - 1 - W.way.findLastIndex((q) => q[axis] !== end[axis]);
  if (straight > SEEN || !holds(W.tiles)) return null;
  return { tiles: W.tiles, way: W.way, lamps: W.lamps, wl, dry, names: [...names, ...new Set(swims), hall] };
}
// does it keep clear of itself? What follows on each other may touch; all else has rock between
function holds(tiles) {
  const by = new Map();
  for (const q of tiles) { const k = `${q.t},${q.s}`; if (!by.has(k)) by.set(k, []); by.get(k).push(q); }
  for (const q of tiles) for (const [a, c] of [[0, 0], [1, 0], [0, 1]]) for (const o of by.get(`${q.t + a},${q.s + c}`) ?? []) {
    if (o === q || (a + c && (Math.abs(o.part - q.part) < 2 || o.shaft || q.shaft))) continue;
    if (o.lo < q.hi + ROOF - 0.01 && o.hi > q.lo - ROOF + 0.01) return false;
  }
  return !tiles.some((q) => q.lo > -TALL - 2 * ROOF && q.t < 1);   // (nor comes out through the wall it went in by)
}

// the plans of a world, the one it would like best first
export function plansOf(seed) {
  const r = mulberry32(hash2(seed, 5, 3, 7741)), shuffled = (list) => list.map((v) => [r(), v]).sort((a, b) => a[0] - b[0]).map((q) => q[1]), out = [];
  const decks = [INS, DOWNS, HALLS, SWIMS].map(shuffled);
  // (each time another card of every deck: so that a world with little room still gets something of its own)
  for (let n = 0; n < TRIES; n++) {
    const [into, down, hall, swim] = decks.map((deck, k) => deck[(n + (k ? Math.floor(n / (k + 3)) : 0)) % deck.length]);
    // (some ways down run into themselves more often than others: they are thrown again, or most worlds would get the shaft)
    for (let k = 0, p = null; k < 40 && !p; k++) {
      const others = shuffled(SWIMS.filter((q) => q !== swim));
      p = plan(r, { into, down, hall, wing: r() < 0.5 ? 1 : -1, swims: shuffled([swim, ...others.slice(0, 1 + Math.floor(r() * 2))]) });
      if (p) out.push(p);
    }
  }
  for (const wing of [1, -1]) { const p = plan(() => 0.3, { into: 'plain', down: 'fold', hall: 'long', wing, swims: ['turns'] }); if (p) out.push(p); }
  return out;
}
// the same for the way that begins under water, `wl` over its bed: short enough that nobody tires of wading
const GATE = 3.8, SHORT = [20, 34];
export function sunkenPlansOf(seed, wl) {
  const r = mulberry32(hash2(seed, 5, 3, 7742)), out = [];
  for (let n = 0; n < 200 && out.length < TRIES * 3; n++) {
    const p = sunken(r, { hall: HALLS[Math.floor(r() * HALLS.length)], swims: [SWIMS[Math.floor(r() * SWIMS.length)]], wl });
    if (p && p.way.length >= SHORT[0] && p.way.length <= SHORT[1]) out.push(p);
  }
  return out;
}
// the part of the main line one can walk both ways: up to where one steps off the board
export const upToLeap = (F, line) => { const l = F.marks.find((m) => m.leap)?.leap, k = l ? line.findIndex((p) => p.x === l.x && p.z === l.z && Math.abs(p.y - l.y) < 0.05) : -1; return k < 0 ? line : line.slice(0, k + 1); };
const LIGHT = [1.5, 1.2, 1];   // of the lamps on the landings, going down (the rest as the last one); under water one shines with all the water round it: 3

export function digExit(F) {
  const m = F.marks.find((q) => q.n === EXIT_MARK);
  if (!m || m.step !== F.line.length - 1) return false;
  const inside = (x, z) => Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 6 && !F.foreign[F.at(x, z)];
  // nothing of what is there comes near (lo, hi) at (x, z)
  const rock = (x, z, lo, hi) => inside(x, z) && !F.column(x, z).some((s) => s.lo < hi && s.hi > lo) && !(F.by.get(F.at(x, z)) ?? []).some((c) => c.y0 < hi && c.y1 > lo);
  if (stepOff(F, m, inside, rock)) return true;
  const busy = [...(F.slides ?? []), ...(F.ladders ?? [])], places = [];
  for (let c = -FAR; c <= FAR; c++) for (let a = -FAR; a <= FAR; a++) {
    const x = m.x + a, z = m.z + c;
    if (!inside(x, z)) continue;
    for (const s0 of F.column(x, z)) {
      if (s0.wl > s0.lo || s0.far > 9000 || s0.hi - s0.lo < TALL + 0.2 || s0.k === 3 || Math.abs(s0.lo - m.y) > 0.5) continue;
      const y = s0.lo;
      for (let d = 0; d < 4; d++) for (const side of [1, -1]) {
        const [fx, fz] = D4[d], on = (t, s) => [x + fx * t - fz * s * side, z + fz * t + fx * s * side];
        // dry level floor before it, two metres deep, and a wall that is whole beside it and over it
        const floor = (t, s) => { const [X, Z] = on(t, s), q = inside(X, Z) && F.column(X, Z).find((o) => Math.abs(o.lo - y) < 0.01); return q && !(q.wl > q.lo) && q.hi - y >= TALL + 0.2 && !F.blockedBy(X + 0.5, Z + 0.5, y); };
        if (!floor(0, 0) || !floor(0, 1) || !floor(-1, 0) || !floor(-1, 1) || ![-1, 0, 1, 2].every((s) => rock(...on(1, s), y - ROOF, y + TALL + ROOF))) continue;
        const [X, Z] = on(0.5, 0.5), beside = (q, r) => Math.hypot(q.x + 0.5 - X, q.z + 0.5 - Z) < r;
        if (busy.some((q) => beside(q, 6)) || F.windows.some((w) => beside(w, 3.5) && w.y0 < y + 4)) continue;
        places.push({ x, z, y, d, on, broad: floor(0, -1) && floor(0, 2), far: Math.hypot(X - m.x, Z - m.z) });
      }
    }
  }
  places.sort((a, b) => a.far - b.far);
  // (the plan it likes best that has room anywhere, as near to the landmark as it can be)
  let tried = 0;
  for (const p of plansOf(F.seed)) for (const P of places) {
    if (P.cut || (p.names[0] === 'porch' && !P.broad) || !fits(P, p, rock)) continue;
    if (dig(F, m, P, p)) return true;
    P.cut = true;   // (nobody gets from the line to it)
    if (++tried > 5) return false;
  }
  return false;
}

// is there room for the whole plan at P?
const fits = (P, p, rock) => p.tiles.every((q) => { for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) if ((q.lo < 0 || q.t + a > 0) && !rock(...P.on(q.t + a, q.s + c), P.y + q.lo - ROOF, P.y + q.hi + ROOF - 0.01)) return false; return true; });

// off the end of the board, down through the black water and out by the arch in the wall of the pool, the one straight on if it can be
function stepOff(F, m, inside, rock) {
  const last = F.marks.find((q) => q.n === EXIT_MARK - 1), H = last?.hall, b = H?.board;
  if (!b) return false;
  const bedAt = (x, z) => inside(x, z) && F.column(x, z).find((s) => Math.abs(s.lo - H.bed) < 0.05 && s.wl > s.lo + 2), from = { x: b.tipX + b.dx, z: b.tipZ + b.dz };
  if (!bedAt(from.x, from.z)) return false;
  const to = lead(F, { on: () => [b.entryX, b.entryZ], y: H.y0 });   // from the line to the foot of the board
  if (!to) return false;
  const wl = bedAt(from.x, from.z).wl, places = [], ahead = D4.findIndex(([x, z]) => x === b.dx && z === b.dz);
  for (const [n, d] of [ahead, (ahead + 1) % 4, (ahead + 3) % 4].entries()) for (let o = 0; o <= 12; o++) {
    const off = o & 1 ? (o + 1) / 2 : -o / 2, [fx, fz] = D4[d];
    let x = from.x + (n ? b.dx * off : -fz * off), z = from.z + (n ? b.dz * off : fx * off);
    if (!bedAt(x, z)) continue;
    while (bedAt(x + fx, z + fz)) { x += fx; z += fz; }
    for (const side of [1, -1]) {
      const on = (t, s) => [x + fx * t - fz * s * side, z + fz * t + fx * s * side];
      if ([-2, -1, 0, 1, 2].every((s) => (Math.abs(s) > 1 || bedAt(...on(0, s))) && rock(...on(1, s), H.bed - ROOF, H.bed + GATE + ROOF))) places.push({ x, z, y: H.bed, d, on, far: n * 20 + Math.abs(off) });
    }
  }
  places.sort((p, q) => p.far - q.far);
  for (const p of sunkenPlansOf(F.seed, r1(wl - H.bed))) for (const P of places) {
    if (!fits(P, p, rock)) continue;
    // over the bed to the arch: along the board first, then to the side
    const path = [], put = (x, z, y) => { const q = path.at(-1); if (!q || q.x !== x || q.z !== z) path.push({ x, z, y }); }, go = (x, z, X, Z, y) => { for (;;) { put(x, z, y); if (x === X && z === Z) return; if (x !== X) x += Math.sign(X - x); else z += Math.sign(Z - z); } };
    const up = (x, z) => F.column(x, z).filter((s) => s.lo >= H.y0 - 0.01 && s.lo <= b.deckY + 0.05).at(-1)?.lo;
    go(b.entryX, b.entryZ, b.tipX, b.tipZ, 0);
    for (const q of path) q.y = up(q.x, q.z);
    const bed = path.length;
    if (b.dx) go(from.x, from.z, P.x, P.z, H.bed); else { go(from.x, from.z, from.x, P.z, H.bed); go(from.x, P.z, P.x, P.z, H.bed); }
    if (path.slice(bed).some((q) => !bedAt(q.x, q.z))) continue;
    // the whole bed is ground one walks on, the eyes under water
    for (let z = H.bounds[1]; z < H.bounds[3]; z++) for (let x = H.bounds[0]; x < H.bounds[2]; x++) { const s = bedAt(x, z); if (s) { s.dive = true; s.far = 1; } }
    relay(F, m, to, path.slice(1));
    const [fx, fz] = D4[P.d];
    H.gate = { x: P.x + 0.5 + fx * 0.5, z: P.z + 0.5 + fz * 0.5, dx: fx, dz: fz, y: H.bed, high: GATE };
    m.leap = { x: b.tipX, z: b.tipZ, y: b.deckY, dx: b.dx, dz: b.dz, to: { ...from, y: H.bed }, wl, arch: { x: H.gate.x, z: H.gate.z } };
    hollow(F, m, P, { ...p, wl: r1(wl - P.y) });
    m.x = b.tipX; m.z = b.tipZ; m.foot = [b.tipX, b.deckY, b.tipZ];
    // light on either side of the arch, so that one sees from the board where to go
    for (const s of [-2, 2]) { const [x, z] = P.on(0, s); if (bedAt(x, z)) F.fittings.push({ kind: 'wall', nx: -fx, nz: -fz, y: r1(H.bed + 2.6), r: 0.17, power: 3, x: fx ? x + (fx > 0 ? 0.92 : 0.08) : x + 0.5, z: fz ? z + (fz > 0 ? 0.92 : 0.08) : z + 0.5 }); }
    return true;
  }
  return false;
}

// the line leaves its course for `to` (its first place lies on it) where that is shortest, and goes on by `path` alone
function relay(F, m, to, path) {
  const cut = F.line.findLastIndex((q) => q.x === to[0].x && q.z === to[0].z && Math.abs(q.y - to[0].y) < 0.05);
  const leg = 1 << F.marks.indexOf(m), at = (p) => F.column(p.x, p.z).find((q) => Math.abs(q.lo - p.y) < 0.05);
  // the door that stood above goes
  F.columns = F.columns.filter((c) => !c.gate);
  for (const [i, list] of F.by) if (list.some((c) => c.gate)) F.by.set(i, list.filter((c) => !c.gate));
  for (const p of F.line.splice(cut + 1)) { const s = at(p); s.line = false; s.leg &= ~leg; }
  for (const p of [...to.slice(1), ...path]) { F.line.push(p); at(p).leg |= leg; }
  for (const p of F.line) { const s = at(p); s.line = true; s.far = 0; }
}

function dig(F, m, P, p) {
  const path = lead(F, P);
  if (!path) return false;
  relay(F, m, path, []);
  hollow(F, m, P, p);
  const q = path.at(-1); m.foot = [q.x, q.y, q.z];
  return true;
}
// the plan itself: its hollows, the line through them, its lamps, and where it ends
function hollow(F, m, P, { tiles, way, lamps, wl: deep, names }) {
  const { y, on } = P, leg = 1 << F.marks.indexOf(m), wl = r1(y + deep), under = (q) => y + q.lo < wl - 0.01;
  for (const q of tiles) {
    const i = F.at(...on(q.t, q.s)), wet = under(q);
    carve(F, i, { lo: r1(y + q.lo), hi: r1(y + q.hi), wl: wet ? wl : NaN, k: 3, far: q.way ? 0 : 1, home: -1, line: q.way === true, ...(q.way ? { leg } : {}), well: true, ...(wet ? { dive: true } : {}) });
  }
  const down = way.map((q) => { const [x, z] = on(q.t, q.s); return { x, z, y: r1(y + q.lo) }; }), end = down.at(-1), ago = down.at(-2);
  F.line.push(...down);
  // a lamp on the wall one comes towards on each dry landing and on the first under water; where the stairs go straight on, on the wall beside one
  const air = ([x, z], h) => F.column(x, z).some((s) => s.lo < h && s.hi > h);
  lamps.forEach((q, n) => {
    const [x, z] = on(q.t, q.s), h = y + q.lo + 2, dir = [q.d, (q.d + 1) % 4, (q.d + 3) % 4].find((e) => !air(on(q.t + D4[e][0], q.s + D4[e][1]), h));
    if (dir === undefined) return;
    const [X, Z] = on(q.t + D4[dir][0], q.s + D4[dir][1]), nx = x - X, nz = z - Z;
    F.fittings.push({ kind: 'wall', nx, nz, y: r1(h), r: 0.17, power: under(q) ? 3 : LIGHT[Math.min(n, LIGHT.length - 1)], x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5 });
  });
  const ux = ago.x - end.x, uz = ago.z - end.z;
  m.out = { x: end.x, z: end.z, y: end.y, axis: ux ? 0 : 1, ux, uz, wl, names };
  m.step = F.line.length - 1; m.at = [end.x, end.y, end.z];
}

// the shortest way from the line's last leg to the doorway, over what is level or a step off
function lead(F, P) {
  const key = (x, z, y) => `${x},${z},${r1(y)}`, line = new Set(F.line.slice(F.marks[F.marks.length - 2]?.step ?? 0).map((p) => key(p.x, p.z, p.y))), [x0, z0] = P.on(0, 1);
  const q = [{ x: x0, z: z0, y: P.y, back: null }], seen = new Set([key(x0, z0, P.y)]);
  for (let n = 0; n < q.length && n < 20000; n++) {
    const a = q[n];
    if (line.has(key(a.x, a.z, a.y))) { const out = []; for (let p = a; p; p = p.back) out.push({ x: p.x, z: p.z, y: p.y }); return out; }
    const s = F.column(a.x, a.z).find((c) => Math.abs(c.lo - a.y) < 0.05);
    for (const [dx, dz] of D4) {
      const x = a.x + dx, z = a.z + dz;
      for (const t of F.column(x, z)) {
        // (from the line to here, so the step is the other way about)
        if (a.y - t.lo > 0.451 || t.lo - a.y > 0.701 || Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) < 1.9 || seen.has(key(x, z, t.lo)) || F.blockedBy(x + 0.5, z + 0.5, t.lo) || F.sunk?.get(F.at(x, z)) === t.lo) continue;
        seen.add(key(x, z, t.lo)); q.push({ x, z, y: t.lo, back: a });
      }
    }
  }
  return null;
}
