// What the styles (js/styles/) have in common. P is the place one is given, as js/field-forms.js offers it: one open space with its
// one level y and its one ceiling hi (tall between them), its tiles as a mask T and a list, its box [x0, z0, x1, z1]. Tiles are
// numbers into the area's square; at() turns one into metres
import { SIZE, HALF, levelBy } from '../field-size.js';

export { SIZE, HALF, levelBy };
export const r1 = (v) => Math.round(v * 10) / 10;
export const at = (i) => [(i % SIZE) - HALF, Math.floor(i / SIZE) - HALF];

// is all the block of w x d tiles from (x, z) of the place, and as pick wants it
export const block = (P, x, z, w, d, pick = () => true) => { for (let c = z; c < z + d; c++) for (let a = x; a < x + w; a++) if (a < 0 || c < 0 || a >= SIZE || c >= SIZE || !P.T[c * SIZE + a] || !pick(c * SIZE + a)) return false; return true; };
export const ground = (F, i, s) => { F.spans[i] = [s, ...F.spans[i].slice(1)]; F.h[i] = s.lo; F.wl[i] = s.wl; F.pool[i] = s.wl === s.wl ? 1 : 0; };
// the water goes and the floor comes up to its level
export const drain = (F, P) => { for (const i of P.list) ground(F, i, { lo: P.y, hi: P.hi, wl: NaN, k: 0 }); };

// solid from the floor of the place to its ceiling, and nobody else's: a wall of it may be cut into there
export const rock = (F, P, i, y0 = P.y - 0.5, y1 = P.hi + 0.5) => !F.foreign[i] && !F.keep[i] && !F.column(...at(i)).some((s) => s.lo < y1 && s.hi > y0);

// the largest rectangle of tiles that pick allows, at least `narrow` one way and `long` the other -> { x, z, w, d }
export function biggest(P, pick, narrow, long) {
  const up = new Int32Array(SIZE + 1), [x0, z0, x1, z1] = P.box;
  let best = null;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) up[x] = P.T[z * SIZE + x] && pick(z * SIZE + x) ? up[x] + 1 : 0;
    for (let x = x0; x <= x1; x++) for (let e = x, h = SIZE; e <= x1; e++) {
      h = Math.min(h, up[e]);
      if (h < narrow) break;
      const w = e - x + 1;
      if (Math.min(w, h) >= narrow && Math.max(w, h) >= long && (!best || w * h > best.w * best.d)) best = { x, z: z - h + 1, w, d: h };
    }
  }
  return best;
}

// the straight pieces of wall round the place: [{ tiles, out }], tiles of the place in a row with whole rock behind them, `deep`
// tiles of it, and `free` tiles of the place before them. out: the step from the wall into the place
export function walls(F, P, { least, deep = 3, free = 4 }) {
  const runs = [], fits = (i, out) => { for (let k = 1; k <= deep; k++) if (!rock(F, P, i - out * k)) return false; for (let k = 0; k < free; k++) if (!P.T[i + out * k]) return false; return true; };
  for (const [out, along] of [[1, SIZE], [-1, SIZE], [SIZE, 1], [-SIZE, 1]]) for (const i of P.list) {
    if (!fits(i, out) || (P.T[i - along] && fits(i - along, out))) continue;
    const tiles = [i];
    while (P.T[tiles.at(-1) + along] && fits(tiles.at(-1) + along, out)) tiles.push(tiles.at(-1) + along);
    if (tiles.length >= least) runs.push({ tiles, out, along });
  }
  return runs.sort((a, b) => b.tiles.length - a.tiles.length);
}
// the plane of the wall behind tile i, seen along `out`: { axis, plane, s } (axis 0: x = plane), and how far along it the tile begins
export const planeOf = (i, out) => { const [x, z] = at(i), axis = Math.abs(out) === 1 ? 0 : 1, s = Math.sign(out); return { axis, s, plane: (axis ? z : x) + (s > 0 ? 0 : 1), from: axis ? x : z }; };
// a point `d` before such a wall, `u` along it
export const before = ({ axis, s, plane }, u, y, d) => (axis ? [u, y, plane + s * d] : [plane + s * d, y, u]);

// a free-standing slab of wall, its top level or slanting: solid to the body, drawn by fins() below
//   { x, z, hx, hz, y0, y1, y2 }  y1 the height at the end of lower x (or z), y2 at the other
export const slab = (q) => ({ x: q.x, z: q.z, hx: q.hx, hz: q.hz, y0: q.y0, y1: Math.max(q.y1, q.y2 ?? q.y1), kind: 'slab' });
export function fins(put, list, KIND) {
  for (const { x, z, hx, hz, y0, y1, y2 = y1, roof = false } of list) {
    const long = hx >= hz, L = long ? hx : hz, t = long ? hz : hx, p = (u, y, v) => (long ? [x + u, y, z + v] : [x + v, y, z + u]), n = (u, y, v) => (long ? [u, y, v] : [v, y, u]), a = (long ? x : z) - L, b = a + 2 * L;
    const ao = [y0, roof ? Math.max(y1, y2) : 10000, -10000, -10000];
    for (const s of [-1, 1]) {
      put([p(-L, y0, s * t), p(L, y0, s * t), p(L, y2, s * t), p(-L, y1, s * t)], n(0, 0, s), [[a, y0], [b, y0], [b, y2], [a, y1]], KIND.wall, ao);
      const h = s < 0 ? y1 : y2;
      put([p(s * L, y0, -t), p(s * L, y0, t), p(s * L, h, t), p(s * L, h, -t)], n(s, 0, 0), [[0, y0], [2 * t, y0], [2 * t, h], [0, h]], KIND.wall, ao);
    }
    if (!roof) { const l = Math.hypot(2 * L, y2 - y1); put([p(-L, y1, -t), p(L, y2, -t), p(L, y2, t), p(-L, y1, t)], n(-(y2 - y1) / l, (2 * L) / l, 0), [[a, 0], [b, 0], [b, 2 * t], [a, 2 * t]], KIND.round); }
  }
}
