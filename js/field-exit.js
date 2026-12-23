// The way out lies under water. By the skylight of the last landmark the floor goes down in broad steps, into water that stands
// level with the pools about: to the waist, the chest, over the eyes, and on under a ceiling. A landing, a dark passage, one more
// corner, and at the far end of the last reach the door shines.
//
// It is dug when all else is finished, into the rock below: the floor over it stays, only the well one goes down by is taken out
// of it. Whatever could be walked to before can be walked to after, or it is dug somewhere else. Where there is no room for it
// anywhere the door stays above, as it was.
//   a span of it: dive (one walks on its bed, the eyes at their own height, not at the water's), k 3, wl over its ceiling
//   the landmark: out { x, z, y, axis, ux, uz } the door and the side one comes from; wet: the steps begin in a pool, foot [x, y, z] where the steps begin; at and step are those of the door
import { HALF } from './field-size.js';

const r1 = (v) => Math.round(v * 10) / 10, D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const STEPS = 15, OPEN = 7, TALL = 2.6, ROOF = 0.5;   // steps of 0.4 m, so many under open air; how high the way is, and the least rock over it
const FAR = 26;   // how far from the landmark it may begin

// the tiles of it seen from its first step: along (t, from 1) and to the side (s, -1..1), its bed and its ceiling under level 0.
// side: which way it turns first; long: the passage between the corners; back: the last reach runs back under the first
function plan(side, long, back) {
  const tiles = [], bed = r1(-0.4 * STEPS), put = (t, s, lo, hi) => tiles.push({ t, s, lo: r1(lo), hi: hi === null ? null : r1(hi) });
  for (let t = 1; t <= STEPS; t++) for (let s = -1; s <= 1; s++) put(t, s, -0.4 * t, t <= OPEN ? null : -0.4 * t + TALL);
  for (let t = STEPS + 1; t <= STEPS + 3; t++) for (let s = -1; s <= long + 4; s++) put(t, s * side, bed, bed + TALL);
  // the last reach, and the place before the door: higher, and wider by one on either side
  const turn = STEPS + 2, mid = long + 3, on = back ? -1 : 1;
  for (let n = 2; n < 17; n++) { const wide = n >= 11 ? 2 : 1; for (let e = -wide; e <= wide; e++) put(turn + on * n, (mid + e) * side, bed, bed + (n >= 11 ? 5.2 : TALL)); }
  // along the middle of it, from the first step to the door
  const way = [];
  for (let t = 1; t <= turn; t++) way.push([t, 0]);
  for (let s = 1; s <= mid; s++) way.push([turn, s * side]);
  for (let n = 1; n <= 14; n++) way.push([turn + on * n, mid * side]);
  const of = new Map(tiles.map((q) => [`${q.t},${q.s}`, q]));
  return { tiles, way: way.map(([t, s]) => Object.assign(of.get(`${t},${s}`), { way: true })), door: { t: way.at(-1)[0], s: mid * side } };
}
const PLANS = [];
for (const long of [5, 9, 13]) for (const back of [false, true]) for (const side of [1, -1]) PLANS.push(plan(side, long, back));

export function digExit(F) {
  const m = F.marks.find((q) => q.n === 3);
  if (!m || m.step !== F.line.length - 1) return false;
  const before = F.reach(true), at = (x, z) => F.at(x, z);
  const inside = (x, z) => Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 6 && !F.foreign[at(x, z)];
  // nothing of what is there comes near (lo, hi) at (x, z)
  const rock = (x, z, lo, hi) => inside(x, z) && !F.column(x, z).some((s) => s.lo < hi && s.hi > lo) && !(F.by.get(at(x, z)) ?? []).some((c) => c.y0 < hi && c.y1 > lo && !c.gate);
  // where the line may be cut off: it only has to come as far as the landmark
  const line = new Map(); F.line.forEach((p, n) => { const k = at(p.x, p.z); if (!line.has(k)) line.set(k, n); });
  const last = Math.max(0, F.line.length - 12), busy = [...(F.slides ?? []), ...(F.ladders ?? [])];
  const places = [];
  for (let c = -FAR; c <= FAR; c++) for (let a = -FAR; a <= FAR; a++) for (let d = 0; d < 4; d++) {
    const x = m.x + a, z = m.z + c, [fx, fz] = D4[d], on = (t, s) => [x + fx * t - fz * s, z + fz * t + fx * s];
    const s0 = inside(x, z) && F.column(x, z)[0];
    if (!s0 || s0.k !== 0 || s0.wl - s0.lo > 0.6 || s0.hi - s0.lo < 3.5) continue;
    const y = s0.lo, wl = s0.wl > y ? s0.wl : r1(y - 0.1), level = (X, Z) => { const q = inside(X, Z) && F.column(X, Z)[0]; return q && q.k === 0 && Math.abs(q.lo - y) < 0.01 && (q.wl > q.lo ? q.wl : wl) === wl && q.hi - q.lo >= 3 && q.far < 9999 ? q : null; };
    let ok = true;
    for (let t = -1; t <= OPEN && ok; t++) for (let s = -1; s <= 1 && ok; s++) { const [X, Z] = on(t, s), i = at(X, Z); ok = Boolean(level(X, Z)) && !(F.by.get(i) ?? []).some((q) => !q.gate && q.y0 < y + 3) && !(t > 0 && (line.get(i) ?? 1e9) < last && Math.abs(F.line[line.get(i)].y - y) < 0.05); }
    // beside it the same floor, or a wall
    for (let t = 1; t <= OPEN && ok; t++) for (const s of [-2, 2]) { const [X, Z] = on(t, s); if (!level(X, Z) && !rock(X, Z, y - 0.4 * t - 0.5, y + 2.2)) { ok = false; break; } }
    if (!ok || busy.some((q) => Math.hypot(q.x - x, q.z - z) < 11)) continue;
    const [X, Z] = on(4, 0);
    places.push({ x, z, y, wl, on, d, far: Math.hypot(X - m.x, Z - m.z) + (s0.wl > y ? 0 : 1.5) });
  }
  places.sort((a, b) => a.far - b.far);
  let tried = 0;
  for (const P of places) for (const { tiles, way, door } of PLANS) {
    const mine = new Set(tiles.map((q) => at(...P.on(q.t, q.s))));
    if (!tiles.every((q) => q.hi === null || [-1, 0, 1].every((a) => [-1, 0, 1].every((c) => { const [X, Z] = P.on(q.t + a, q.s + c); return ((a || c) && mine.has(at(X, Z))) || rock(X, Z, P.y + q.lo - ROOF, P.y + q.hi + ROOF - 0.01); })))) continue;
    if (dig(F, m, P, tiles, way, door, before)) return true;
    if (++tried > 5) return false;
  }
  return false;
}

function dig(F, m, P, tiles, way, door, before) {
  const { y, wl, on, d } = P, was = new Map(), at = (q) => F.at(...on(q.t, q.s));
  const columns = F.columns, by = new Map(F.by);
  for (const q of tiles) {
    const i = at(q), old = F.spans[i] ?? F.build(i);
    was.set(i, old);
    const s = { lo: r1(y + q.lo), hi: q.hi === null ? old[0].hi : r1(y + q.hi), wl, k: 3, far: q.way ? 0 : 1, home: -1, line: q.way, dive: true };
    F.spans[i] = q.hi === null ? [s, ...old.slice(1)] : [s, ...old];
  }
  // the door that stood above goes
  F.columns = columns.filter((c) => !c.gate);
  for (const [i, list] of by) if (list.some((c) => c.gate)) F.by.set(i, list.filter((c) => !c.gate));
  // all that was to be reached still is, and the door is
  const now = F.reach(true), [dx, dz] = on(door.t, door.s), end = F.at(dx, dz);
  let ok = Boolean(now[end] & 1);
  for (let i = 0; i < before.length && ok; i++) if (before[i]) ok = was.has(i) ? (F.spans[i].length === was.get(i).length ? before[i] >> 1 << 1 >>> 0 : before[i] << 1 >>> 0) === (now[i] >> 1 << 1 >>> 0) : (before[i] & ~now[i]) === 0;
  const path = ok && lead(F, P, was);
  if (!path) { for (const [i, s] of was) F.spans[i] = s; F.columns = columns; F.by = by; return false; }
  // the line goes on down it: along the middle, from step to step
  const cut = F.line.findIndex((p) => p.x === path[0].x && p.z === path[0].z && Math.abs(p.y - path[0].y) < 0.05);
  const down = way.map((q) => { const [x, z] = on(q.t, q.s); return { x, z, y: r1(y + q.lo) }; });
  for (const p of F.line.slice(cut + 1)) { const s = F.column(p.x, p.z).find((q) => Math.abs(q.lo - p.y) < 0.05); if (s && !s.dive) s.line = false; }
  F.line.length = cut + 1;
  for (const p of path.slice(1)) { const s = F.column(p.x, p.z).find((q) => Math.abs(q.lo - p.y) < 0.05); s.line = true; s.far = 0; F.line.push(p); }
  F.line.push(...down);
  const ago = down.at(-2), ux = ago.x - dx, uz = ago.z - dz;   // where one comes from
  m.out = { x: dx, z: dz, y: r1(y - 0.4 * STEPS), axis: ux ? 0 : 1, ux, uz, wl, wet: wl > y };
  for (const e of [-1.75, 1.75]) F.add({ x: dx + 0.5 + (ux ? 0 : e), z: dz + 0.5 + (ux ? e : 0), hx: 0.3, hz: 0.3, y0: m.out.y, y1: r1(m.out.y + 4.2), kind: 'mark' });   // its posts
  m.foot = [P.x, y, P.z]; m.down = d;
  m.step = F.line.length - 1; m.at = [dx, m.out.y, dz];
  return true;
}

// the shortest way from the line to the first step, over what is level with it or a step off
function lead(F, P, dug) {
  const key = (x, z, y) => `${x},${z},${r1(y)}`, on = new Map();
  for (const p of F.line) if (!dug.has(F.at(p.x, p.z)) || F.column(p.x, p.z).some((s) => !s.dive && Math.abs(s.lo - p.y) < 0.05)) on.set(key(p.x, p.z, p.y), p);
  const q = [{ x: P.x, z: P.z, y: P.y, back: null }], seen = new Set([key(P.x, P.z, P.y)]);
  for (let n = 0; n < q.length && n < 9000; n++) {
    const a = q[n];
    if (on.has(key(a.x, a.z, a.y))) { const out = []; for (let p = a; p; p = p.back) out.push({ x: p.x, z: p.z, y: p.y }); return out; }
    const s = F.column(a.x, a.z).find((c) => Math.abs(c.lo - a.y) < 0.05);
    for (const [dx, dz] of D4) {
      const x = a.x + dx, z = a.z + dz;
      for (const t of F.column(x, z)) {
        // (from the line to here, so the step is the other way about)
        if (t.dive || a.y - t.lo > 0.451 || t.lo - a.y > 0.701 || Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) < 1.9 || seen.has(key(x, z, t.lo)) || F.blockedBy(x + 0.5, z + 0.5, t.lo) || F.sunk?.get(F.at(x, z)) === t.lo) continue;
        seen.add(key(x, z, t.lo)); q.push({ x, z, y: t.lo, back: a });
      }
    }
  }
  return null;
}
