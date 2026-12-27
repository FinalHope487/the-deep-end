// The way out lies under water, far down. Near the last landmark a dark doorway in a wall leads into a narrow stairwell. It goes
// down flight after flight, turning back on itself, each landing less lit than the one before; only a long way down there
// is water, with a lamp shining in it, and the stairs go on into that. It closes over the eyes, past the lamp all is dark, and round the last corner a high hall opens with a great
// window shining in the wall at its far end.
//
// It is dug when all else is finished, into solid rock: no floor is touched, only the wall where the doorway is. Where there is
// no room for it anywhere a door stands above, as it was.
//   a span of it: well, k 3; dive where the water stands over it: one walks on its bed, the eyes at their own height
//   the landmark: out { x, z, y, axis, ux, uz } the last tile, before the window, and the side one comes from; foot [x, y, z]
//   the floor before the doorway; wl the height of the water; at and step are those of the window
import { HALF } from './field-size.js';

const r1 = (v) => Math.round(v * 10) / 10, D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const RUN = 7, DROP = 0.4 * (RUN + 1), TALL = 2.6, ROOF = 0.5;   // steps of 0.4 m: tiles of a flight, how far it goes down; how high the way is, the least rock round it
const DRY = 4, WET = 2;                                          // flights
const FAR = 48;                                                  // how far from the landmark it may begin

// the tiles of it seen from the floor before the doorway (t 0, s 0 and 1): into the wall (t), to the side (s), bed and ceiling
// under level 0. The flights lie in two lanes (s 0-1 and 3-4) with a wall between, landings across both ends (t 1-2, 10-11)
function plan(long) {
  const tiles = [], way = [], put = (t, s, lo, high = TALL) => { const q = { t, s, lo: r1(lo), hi: r1(lo + high) }; tiles.push(q); return q; };
  const row = (t, ss, lo, on) => { for (const s of ss) { const q = put(t, s, lo); if (s === on) way.push(q); } };
  row(1, [0, 1], 0, 1); row(2, [0, 1], 0, 1);
  let lo = 0;
  const landings = [];
  for (let n = 0; n < DRY + WET; n++) {
    const back = n % 2, lane = back ? [3, 4] : [0, 1], on = back ? 3 : 1;
    for (let k = 1; k <= RUN; k++) row(back ? 10 - k : 2 + k, lane, lo - 0.4 * k, on);
    lo = r1(lo - DROP);
    // across the landing to the other lane; from the last one the way goes on to the side
    const near = back ? 2 : 10, far = back ? 1 : 11, last = n === DRY + WET - 1, floor = [0, 1, 2, 3, 4].map((s) => put(near, s, lo));
    for (let s = 0; s <= 4; s++) put(far, s, lo);
    way.push(...(last ? [floor[3], floor[4]] : back ? [floor[3], floor[2], floor[1]] : [floor[1], floor[2], floor[3]]));
    landings.push({ t: far, s: 2, lo });
  }
  for (let s = 5; s <= 7; s++) { put(1, s, lo); way.push(put(2, s, lo)); }
  for (let s = 8; s < 8 + long; s++) for (let t = 0; t <= 4; t++) { const q = put(t, s, lo, 5.2); if (t === 2) way.push(q); }
  way.forEach((q) => { q.way = true; });
  return { tiles, way, landings, wl: r1(-DRY * DROP - 0.5) };
}
const PLANS = [12, 9].map(plan), LIGHT = [1.5, 1.2, 1, 1, 3];   // of the lamps on the landings, going down; the last one is under water, which shines with it

export function digExit(F) {
  const m = F.marks.find((q) => q.n === 3);
  if (!m || m.step !== F.line.length - 1) return false;
  const inside = (x, z) => Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 6 && !F.foreign[F.at(x, z)];
  // nothing of what is there comes near (lo, hi) at (x, z)
  const rock = (x, z, lo, hi) => inside(x, z) && !F.column(x, z).some((s) => s.lo < hi && s.hi > lo) && !(F.by.get(F.at(x, z)) ?? []).some((c) => c.y0 < hi && c.y1 > lo);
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
        if (busy.some((q) => beside(q, 6)) || F.windows.some((w) => beside(w, 3.5) && w.y0 < y + 4) || F.lamps.some((l) => l.kind === 'wall' && beside(l, 2.5) && Math.abs(l.y - y) < 4)) continue;
        places.push({ x, z, y, d, on, far: Math.hypot(X - m.x, Z - m.z) });
      }
    }
  }
  places.sort((a, b) => a.far - b.far);
  let tried = 0;
  for (const P of places) for (const p of PLANS) {
    if (!p.tiles.every((q) => { for (let a = -1; a <= 1; a++) for (let c = -1; c <= 1; c++) if ((q.lo < 0 || q.t + a > 0) && !rock(...P.on(q.t + a, q.s + c), P.y + q.lo - ROOF, P.y + q.hi + ROOF - 0.01)) return false; return true; })) continue;
    if (dig(F, m, P, p)) return true;
    if (++tried > 5) return false;
  }
  return false;
}

function dig(F, m, P, { tiles, way, landings, wl: deep }) {
  const path = lead(F, P);
  if (!path) return false;
  const { y, on, d } = P, k = F.marks.indexOf(m), leg = 1 << k, wl = r1(y + deep), under = (q) => y + q.lo < wl - 0.01;
  for (const q of tiles) {
    const i = F.at(...on(q.t, q.s)), wet = under(q);
    F.spans[i] = [...(F.spans[i] ?? F.build(i)), { lo: r1(y + q.lo), hi: r1(y + q.hi), wl: wet ? wl : NaN, k: 3, far: q.way ? 0 : 1, home: -1, line: q.way === true, ...(q.way ? { leg } : {}), well: true, ...(wet ? { dive: true } : {}) }].sort((a, b) => a.lo - b.lo);
  }
  // the door that stood above goes
  F.columns = F.columns.filter((c) => !c.gate);
  for (const [i, list] of F.by) if (list.some((c) => c.gate)) F.by.set(i, list.filter((c) => !c.gate));
  // the line leaves for it where that is shortest, and goes down it along the middle, from step to step
  const cut = F.line.findLastIndex((p) => p.x === path[0].x && p.z === path[0].z && Math.abs(p.y - path[0].y) < 0.05), at = (p) => F.column(p.x, p.z).find((q) => Math.abs(q.lo - p.y) < 0.05);
  for (const p of F.line.splice(cut + 1)) { const s = at(p); s.line = false; s.leg &= ~leg; }
  for (const p of path.slice(1)) { F.line.push(p); at(p).leg |= leg; }
  for (const p of F.line) { const s = at(p); s.line = true; s.far = 0; }
  const down = way.map((q) => { const [x, z] = on(q.t, q.s); return { x, z, y: r1(y + q.lo) }; }), end = down.at(-1), ago = down.at(-2);
  F.line.push(...down);
  // a lamp on the end wall of each dry landing and of the first under water
  const [fx, fz] = D4[d];
  landings.slice(0, LIGHT.length).forEach((q, n) => {
    const [x, z] = on(q.t, q.s), way_ = q.t > 5 ? -1 : 1, nx = fx * way_, nz = fz * way_;
    F.lamps.push({ kind: 'wall', nx, nz, y: r1(y + q.lo + 2), r: 0.17, power: LIGHT[n], x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5 });
  });
  const ux = ago.x - end.x, uz = ago.z - end.z;
  m.out = { x: end.x, z: end.z, y: end.y, axis: ux ? 0 : 1, ux, uz, wl };
  const p = path.at(-1); m.foot = [p.x, p.y, p.z];
  m.step = F.line.length - 1; m.at = [end.x, end.y, end.z];
  return true;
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
