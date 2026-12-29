// STAGE 1, the terrain
// The bits of ceiling that are left when all else is done: a few tiles, or a strip a metre or two wide, at a height of their own. Such a
// bit hangs as a box, stands up as a notch, or lies as a ledge between two ceilings. How ragged a ceiling is can be measured: by the
// length of its edges. An edge is where two tiles side by side differ in height and it is no slope (equal steps of 0.4 m in a line are
// drawn as one, soffit() in js/field-flights.js). Every bit goes to the height, of those about it, that leaves the shortest edges, as a
// whole or tile by tile, up or down, or on along the slope beside it. It only ever moves where the edges get shorter, so this comes to
// an end. A lintel (a wall at both ends, higher ceiling on both sides) stays.
// Called by tuckCeilings (js/field-lids.js), which brings its own ways of asking for and moving a ceiling
import { STEP } from './field-size.js';
import { bornBy } from './field-slopes.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], eq = (a, b) => Math.abs(a - b) < 0.05, r1 = (v) => Math.round(v * 10) / 10;
const MOST = 16, DEEP = 3, GAIN = 0.6, SKY = 60, FAR = 6, ROOM = 2.4;   // tiles in a bit, and how wide it is; how much shorter the edges must get; no ceiling at all from here on; how far one may come down (a tall shaft is meant); least headroom under it then

export function settleBits(F, { all, own, next, lift, raise }) {
  const touching = (s, x, z, d) => F.column(x + D4[d][0], z + D4[d][1]).filter((t) => t.k !== 2 && t.lo < s.hi - 0.3 && t.hi > s.lo + 0.3);
  const goes = (s, x, z, d, by) => touching(s, x, z, d).some((t) => eq(t.hi, s.hi + by));
  const slopes = (s, x, z) => [0, 1].find((d) => [STEP, -STEP].some((by) => goes(s, x, z, d, by) && goes(s, x, z, d + 2, -by))) ?? -1;
  // the length of the edges round the tiles of a list (weighed: a high one counts for a little more), as far as they lie between two heights
  const edges = (list, from, to) => {
    const about = new Map();
    for (const [x, z] of list) for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) if (Math.abs(a) + Math.abs(c) <= 2) about.set(F.at(x + a, z + c), [x + a, z + c]);
    let sum = 0;
    for (const [x, z] of about.values()) for (const s of F.column(x, z)) {
      if (s.k === 2 || s.lo > to || s.hi < from) continue;
      const on = slopes(s, x, z);
      for (let d = 0; d < 4; d++) for (const t of touching(s, x, z, d)) {
        const by = t.hi - s.hi, X = x + D4[d][0], Z = z + D4[d][1];
        if (eq(by, 0)) { if ((on < 0) !== (slopes(t, X, Z) < 0)) sum += 0.3; continue; }   // (a slope beside a level piece: a wedge)
        if (eq(Math.abs(by), STEP) && (goes(s, x, z, (d + 2) % 4, -by) || goes(t, X, Z, d, by))) continue;
        sum += 0.5 + 0.05 * Math.min(3, Math.abs(by));
      }
    }
    return sum;
  };
  const mayDown = (x, z, s, y) => s.hi - y < FAR && y - (s.wl > s.lo ? s.wl : s.lo) >= ROOM - 0.01 && !bornBy(F, x, z, s)
    && D4.every(([dx, dz]) => { const t = next(s, x + dx, z + dz); return !t || y - t.lo >= ROOM - 0.11; })
    // (nor may it shut the view out of an upper storey)
    && !D4.some(([dx, dz]) => F.column(x + dx, z + dz).some((t) => t.lo > s.lo + 1.7 && t.lo < s.hi - 0.3 && t.lo > y - 1.9));
  const may = ([x, z, s], y) => eq(y, s.hi) || (y > s.hi ? lift(x, z, s, y).top >= y - 0.01 : mayDown(x, z, s, y));
  // would these tiles be better off at y? Then they go there
  const move = (list, y) => {
    if (y > SKY || !list.every((t) => may(t, y))) return 0;
    const was = list.map((t) => t[2].hi), from = Math.min(...list.map((t) => t[2].lo)), to = Math.max(y, ...was), before = edges(list, from, to);
    for (const t of list) t[2].hi = y;
    const gain = before - edges(list, from, to) - (y < was[0] ? 0.1 : 0);
    list.forEach((t, n) => { t[2].hi = was[n]; });
    return gain;
  };
  const set = (list, y) => { for (const [x, z, s] of list) if (y > s.hi) raise(x, z, s, y); else s.hi = y; };
  // the level piece a tile is part of, or null: it is a slope, or too large for a bit
  const piece = (x0, z0, s0) => {
    if (slopes(s0, x0, z0) >= 0) return null;
    const P = [[x0, z0, s0]], seen = new Set([s0]);
    for (const [x, z, s] of P) for (let d = 0; d < 4; d++) for (const t of touching(s, x, z, d)) {
      const X = x + D4[d][0], Z = z + D4[d][1];
      if (seen.has(t) || !eq(t.hi, s0.hi) || slopes(t, X, Z) >= 0) continue;
      if (P.length === MOST) return null;
      seen.add(t); P.push([X, Z, t]);
    }
    const wide = (k) => Math.max(...P.map((o) => o[k])) - Math.min(...P.map((o) => o[k])) + 1;
    return Math.min(wide(0), wide(1)) <= DEEP && P.every(([x, z, s]) => own(x, z) && s.hi - s.lo >= 1.9) ? P : null;
  };
  // the heights about a piece on each of its sides (null: a wall), and is it a lintel?
  const sides = (P) => {
    const mine = new Set(P.map((t) => t[2])), side = [[], [], [], []], others = [];
    for (const [x, z, s] of P) for (let d = 0; d < 4; d++) {
      const list = touching(s, x, z, d);
      if (!list.length) side[d].push(null);
      for (const t of list) if (!mine.has(t)) { side[d].push(t.hi); if (!eq(t.hi, s.hi)) others.push([x + D4[d][0], z + D4[d][1], t]); }
    }
    const wall = (d) => side[d].length > 0 && side[d].every((y) => y === null), high = (d) => side[d].some((y) => y > P[0][2].hi);
    return { side, others, lintel: [0, 1].some((d) => wall(d) && wall(d + 2) && high(1 - d) && high(3 - d)) };
  };
  let moved = 0;
  for (let pass = 0; pass < 6; pass++) {
    const seen = new Set();
    let changed = 0;
    for (const [x0, z0] of all) for (const s0 of [...F.column(x0, z0)]) {
      if (s0.k === 2 || seen.has(s0)) continue;
      seen.add(s0);
      // (nearly every tile lies in the middle of a large ceiling: a look at its four sides tells)
      if (![0, 1, 2, 3].some((d) => touching(s0, x0, z0, d).some((t) => !eq(t.hi, s0.hi)))) continue;
      const P = piece(x0, z0, s0);
      if (!P) continue;
      for (const t of P) seen.add(t[2]);
      const { side, others, lintel } = sides(P), heights = new Set();
      if (lintel) continue;
      for (const y of side.flat()) if (y !== null) for (const by of [0, STEP, -STEP]) heights.add(r1(y + by));
      let best = null;
      const look = (list) => { for (const y of heights) { const gain = move(list, y); if (gain >= GAIN && (!best || gain > best.gain + 0.01)) best = { gain, list, y }; } };
      look(P);
      if (P.length > 1) for (const t of P) look([t]);
      // (two bits one beside the other, neither of which is better off alone)
      if (!best) { const asked = new Set(); for (const t of others) if (!asked.has(t[2])) { const Q = piece(...t); for (const q of Q ?? [t]) asked.add(q[2]); if (Q && !sides(Q).lintel) look([...P, ...Q]); } }
      if (best) { set(best.list, best.y); changed++; }
    }
    moved += changed;
    if (!changed) break;
  }
  return moved;
}
