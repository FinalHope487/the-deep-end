// STAGE 1, the terrain
// 一道道頂到天花的厚牆，門洞對齊或錯開 (pool9, pool15)
import { lower, shutUp } from '../field-ground.js';
import { r1, SIZE, HALF } from './kit.js';

export const name = '重門', from = 'pool9、pool15', about = '一道道頂到天花的厚牆，門洞對齊或錯開';

export function make(F, P, u) {
  if (P.tall < 2.8 || P.tall > 7) return false;
  const [x0, z0, x1, z1] = P.box, shift = u(2) < 0.4, at = (axis, p, s) => (axis ? s * SIZE + p : p * SIZE + s), rock = (i) => F.mass[i] === 1 && !F.foreign[i] && !F.spans[i].some((s) => s.lo < P.y + 1.5 && s.hi > P.y + 1.5);
  let best = null;
  for (let t = 0; t < 16; t++) {
    // walls two metres thick, eight apart, across axis
    const axis = (t >> 3) ^ (u(1) < 0.5 ? 1 : 0), [a0, a1, b0, b1] = axis ? [x0, x1, z0, z1] : [z0, z1, x0, x1], runs = [];
    for (let p = a0 + (t & 7); p + 1 <= a1; p += 8) {
      let run = null;
      const close = (s, whole) => { if (run && whole && s - run >= 6) runs.push({ p, from: run, to: s }); run = null; };
      for (let s = b0; s <= b1 + 1; s++) {
        const pair = [at(axis, p, s), at(axis, p + 1, s)], here = pair.every((i) => P.T[i]);
        if (here && run === null && [0, 1].every((e) => rock(at(axis, p + e, s - 1)))) run = s;
        else if (!here && run !== null) close(s, pair.every(rock));
      }
    }
    // room before and behind all of a wall (without trapping a narrow strip against a cliff or deep pool edge), or none at all
    const edge = (i, y0) => rock(i) || Math.abs((F.spans[i]?.[0]?.lo ?? P.y) - y0) > 0.7;
    const clear = (p, s, dir) => {
      const first = at(axis, p + dir, s);
      if (rock(first)) return 0;
      const y0 = F.spans[first]?.[0]?.lo ?? P.y;
      let n = 0;
      while (n < 4 && !edge(at(axis, p + dir * (n + 1), s), y0)) n++;
      return n;
    };
    const good = runs.filter(({ p, from, to }) => { for (let s = from; s < to; s++) for (const [q, d] of [[p, -1], [p + 1, 1]]) { const n = clear(q, s, d); if (n > 0 && n < 4) return false; } return true; });
    const long = good.reduce((n, r) => n + r.to - r.from, 0);
    if (good.length >= 2 && (!best || long > best.long)) best = { axis, runs: good, long };
  }
  if (!best) return false;
  const { axis, runs } = best, mid = Math.round(runs.reduce((n, r) => n + r.from + r.to, 0) / runs.length / 2), top = r1(P.y + 3), sheets = [], doors = [];
  runs.forEach(({ p, from, to }, n) => {
    const open = new Uint8Array(to - from), cut = (c) => { const a = Math.max(from, Math.min(to - 4, c - 2)); for (let s = a; s < a + 4; s++) open[s - from] = 1; };
    // where one walks through it; then on the line they all share, and in a long one here and there besides
    let seg = null;
    for (let s = from; s <= to; s++) {
      const i = at(axis, p, s), way = s < to && (F.walk[i] > 0 || F.walk[at(axis, p + 1, s)] > 0) && !F.pool[i];
      if (way && seg === null) seg = s;
      if (!way && seg !== null) { cut(Math.floor((seg + s) / 2)); if (s - seg > 14) { cut(seg + 2); cut(s - 2); } seg = null; }
    }
    const c = mid + (shift ? [0, 5, -4][n % 3] : 0), spare = (v) => v - 3 >= from && v + 3 <= to && !open.slice(Math.max(0, v - 4 - from), v + 4 - from).some(Boolean);
    for (const v of [c, c - 12, c + 12, c - 24, c + 24]) if (spare(v)) cut(v);
    if (!open.some(Boolean)) cut(Math.floor((from + to) / 2));
    for (let s = from; s < to; s++) for (const i of [at(axis, p, s), at(axis, p + 1, s)]) {
      const was = F.spans[i][0];
      if (open[s - from]) { if (was.hi > top + 0.3) lower(F, i, top); } else shutUp(F, i);
    }
    sheets.push([axis, p - HALF, from - HALF, to - HALF]); doors.push(from - HALF + open.indexOf(1) + 2);
  });
  const n = sheets.length >> 1, p = sheets[n][1] + 1;   // to be seen from before a door, the others behind it
  return { sheets, see: axis ? [p, doors[n]] : [doors[n], p], along: axis ? 0 : 1 };
}
