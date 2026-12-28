// STAGE 1, the terrain
// Nothing meets at an edge: walls run over into the ceiling in a round, and thick columns open out into it (pool7)
import { r1, walls, planeOf, before, SIZE } from './kit.js';

export const name = '弧頂水窟', from = 'pool7', about = '牆面彎成天花，粗柱往上張開，整片像被水磨圓';
export const level = true;

export function make(F, P) {
  if (P.tall < 3 || P.tall > 6) return false;
  const r = r1(Math.min(1.6, P.tall * 0.38)), draw = [], under = [];
  for (const { tiles, out, along } of walls(F, P, { least: 3, deep: 1, free: 2 })) {
    const W = planeOf(tiles[0], out), ends = [tiles[0] - along, tiles.at(-1) + along].map((i) => !P.T[i] && !F.column((i % SIZE) - SIZE / 2, Math.floor(i / SIZE) - SIZE / 2).some((s) => s.hi > P.hi - r && s.lo < P.hi));
    draw.push({ ...W, u0: W.from, u1: W.from + tiles.length, r, hi: P.hi, ends });
    for (const i of tiles) under.push(i, i + out);
  }
  if (draw.reduce((n, q) => n + q.u1 - q.u0, 0) < 30) return false;
  return { tilt: 0.2, see: before(draw[0], (draw[0].u0 + draw[0].u1) / 2, 0, 1).filter((_, k) => k !== 1), draw, under, reach: { motif: 'funnel', thick: 0.6, gap: 8, sun: null } };
}

export function dress(put, { draw }, KIND) {
  const N = 8;
  for (const W of draw) {
    const { axis, s, u0, u1, r, hi, ends } = W, top = hi - 0.008, p = (u, k) => { const t = (Math.PI / 2) * (k / N); return before(W, u, top - r + Math.sin(t) * r, 0.008 + (1 - Math.cos(t)) * r); };
    const n = (k) => { const t = (Math.PI / 2) * (k / N), c = Math.cos(t) * s; return axis ? [0, -Math.sin(t), c] : [c, -Math.sin(t), 0]; }, v = (k) => hi - r + (Math.PI / 2) * (k / N) * r;
    for (let k = 0; k < N; k++) put([p(u0, k), p(u1, k), p(u1, k + 1), p(u0, k + 1)], [n(k), n(k), n(k + 1), n(k + 1)], [[u0, v(k)], [u1, v(k)], [u1, v(k + 1)], [u0, v(k + 1)]], KIND.wall);
    // closed off where it ends in the open
    [[u0, -1], [u1, 1]].forEach(([u, e], q) => { if (!ends[q]) for (let k = 0; k < N; k++) put([p(u, k), p(u, k + 1), before(W, u, top, 0)], axis ? [e, 0, 0] : [0, 0, e], [[0, 0], [1, 0], [0, 1]], KIND.round); });
  }
}
