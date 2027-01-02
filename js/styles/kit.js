// STAGE 1, the terrain
// What the styles (js/styles/) have in common. P is the place one is given, as js/field-forms.js offers it: one open space with its
// one level y and its one ceiling hi (tall between them), its tiles as a mask T and a list, its box [x0, z0, x1, z1]. Tiles are
// numbers into the area's square; at() turns one into metres
import { ground, lower } from '../field-ground.js';
import { SIZE, HALF, levelBy } from '../field-size.js';
import { duct } from '../spaces/kit.js';

export { SIZE, HALF, levelBy, ground };
export const r1 = (v) => Math.round(v * 10) / 10;
export const at = (i) => [(i % SIZE) - HALF, Math.floor(i / SIZE) - HALF];

// is all the block of w x d tiles from (x, z) of the place, and as pick wants it
export const block = (P, x, z, w, d, pick = () => true) => { for (let c = z; c < z + d; c++) for (let a = x; a < x + w; a++) if (a < 0 || c < 0 || a >= SIZE || c >= SIZE || !P.T[c * SIZE + a] || !pick(c * SIZE + a)) return false; return true; };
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

// ---------- for the places with a name (js/field-looks.js MARKED) ----------
// the ceiling over these tiles goes up to hi. false, and nothing done, where something lies over one of them
export function raise(F, tiles, hi) {
  if (tiles.some((i) => F.spans[i].length > 1 || F.foreign[i] || F.keep[i] || F.air.get(i)?.length)) return false;
  for (const i of tiles) lower(F, i, hi);
  return true;
}
// the largest rectangle of the place with nothing over it and off the main line, cut down to at most w x d (the long way first) about its middle.
// -> { x, z, w, d (tiles), cx, cz (metres, its middle), long: 0 along x, 1 along z, tiles }
export function room(F, P, narrow, long, most = [narrow, long]) {
  const B = biggest(P, (i) => F.near[i] > 1 && F.spans[i].length === 1, narrow, long);
  if (!B) return null;
  const along = B.w >= B.d ? 0 : 1, w = Math.min(B.w, along ? most[0] : most[1]), d = Math.min(B.d, along ? most[1] : most[0]), x = B.x + ((B.w - w) >> 1), z = B.z + ((B.d - d) >> 1), tiles = [];
  for (let c = z; c < z + d; c++) for (let a = x; a < x + w; a++) tiles.push(c * SIZE + a);
  return { x, z, w, d, cx: x - HALF + w / 2, cz: z - HALF + d / 2, long: along, tiles };
}
// a box: put as dress() is given it, its two corners, what it is made of; white: of plain white tiles
export function cuboid(put, [x0, y0, z0], [x1, y1, z1], kind, { ex, white = false, skip = '' } = {}) {
  const ao = [-10000, 10000, -10000, -10000], f = (name, p, n, uv) => { if (!skip.includes(name)) put(p, n, uv, kind, ao, ex, white); };
  f('x', [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]], [-1, 0, 0], [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]);
  f('X', [[x1, y0, z0], [x1, y0, z1], [x1, y1, z1], [x1, y1, z0]], [1, 0, 0], [[z0, y0], [z1, y0], [z1, y1], [z0, y1]]);
  f('z', [[x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0]], [0, 0, -1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  f('Z', [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]], [0, 0, 1], [[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
  f('y', [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]], [0, -1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
  f('Y', [[x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1]], [0, 1, 0], [[x0, z0], [x1, z0], [x1, z1], [x0, z1]]);
}
// a straight rod from a to b, of whatever it is made of
export const rod = (put, a, b, r, kind, ex, round = 10) => duct(put, [a, b], r, kind, ex, Math.PI, round);
// a few digits in little squares, as they are stencilled on: at(x, y) is a point x to the right and y up from their lower left corner; n: which way they look
const ROWS = { 0: ['111', '101', '101', '101', '111'], 1: ['010', '110', '010', '010', '111'], 2: ['111', '001', '111', '100', '111'], 3: ['111', '001', '111', '001', '111'], 4: ['101', '101', '111', '001', '001'], 5: ['111', '100', '111', '001', '111'], 6: ['111', '100', '111', '101', '111'], 7: ['111', '001', '010', '010', '010'], 8: ['111', '101', '111', '101', '111'], 9: ['111', '101', '111', '001', '111'] };
export function digits(put, text, at, n, size, kind, ex) {
  [...text].forEach((c, k) => ROWS[c].forEach((row, j) => { for (let i = 0; i < 3; i++) if (row[i] === '1') { let e = i; while (row[e + 1] === '1') e++; const x0 = (k * 4 + i) * size, x1 = (k * 4 + e + 1) * size, y0 = (4 - j) * size, y1 = y0 + size; put([at(x0, y0), at(x1, y0), at(x1, y1), at(x0, y1)], n, [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], kind, undefined, ex); i = e; } }));
}
