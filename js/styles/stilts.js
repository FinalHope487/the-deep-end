// STAGE 1, the terrain
// Thin square columns up to the ceiling in twos and threes, and walls that stand alone with a slanting top, all in clear water one
// wades through (pool4)
import { SIZE, HALF, levelBy, r1, at, block, ground, slab, fins } from './kit.js';

export const name = '細柱與斜頂牆', from = 'pool4', about = '頂天的細高方柱成組站在淺水裡，中間立著斜頂的獨立牆';

export function make(F, P, u) {
  if (P.tall < 3.4 || P.tall > 9 || P.strays) return false;
  // the dry floor goes ankle-deep under water, but for the last metre before a way out
  const N8 = [1, -1, SIZE, -SIZE, SIZE + 1, SIZE - 1, 1 - SIZE, -1 - SIZE], open = (i) => F.column(...at(i)).some((s) => s.lo < P.y + 1.9 && s.hi > P.y + 0.1);
  for (const i of P.list) if (!F.pool[i] && N8.every((d) => P.T[i + d] || !open(i + d))) ground(F, i, { lo: r1(P.y - 0.4), hi: P.hi, wl: levelBy(P.y), k: 0 });
  const cols = [], slabs = [], G = 9, a0 = Math.floor(u(1) * G), c0 = Math.floor(u(2) * G), turn = u(3) < 0.5;
  for (const i of P.list) {
    const x = i % SIZE, z = (i - x) / SIZE, col = Math.floor((x - a0) / G), row = Math.floor((z - c0) / G);
    if ((x - a0 + G * 60) % G || (z - c0 + G * 60) % G || !block(P, x - 3, z - 3, 7, 7) || F.near[i] <= 3) continue;
    const X = x - HALF + 0.5, Z = z - HALF + 0.5, foot = (px, pz) => F.spans[(Math.floor(pz) + HALF) * SIZE + Math.floor(px) + HALF][0].lo;
    if ((col + row) % 2 === 0) for (const [p, q, h] of [[-0.9, 0, 0.42], [1.1, 0.8, 0.2], [1.4, -1, 0.2]]) { const [px, pz] = turn ? [X + p, Z + q] : [X + q, Z + p]; cols.push({ x: px, z: pz, hx: h, hz: h, y0: foot(px, pz), y1: P.hi, kind: 'square' }); }
    // (a wall only where the floor is even about it: on a causeway between two pools it would shut the way)
    else if ([-3, 0, 3].every((c) => [-3, 0, 3].every((a) => Math.abs(foot(X + a, Z + c) - foot(X, Z)) < 0.45))) {
      const flip = u(4) < 0.5, top = [r1(P.y + 0.9), r1(P.y + Math.min(2.8, P.tall - 0.7))], y0 = Math.min(...[-2, 0, 2].map((k) => (turn ? foot(X + k, Z) : foot(X, Z + k))));
      slabs.push({ x: X, z: Z, hx: turn ? 2.4 : 0.14, hz: turn ? 0.14 : 2.4, y0, y1: top[flip ? 0 : 1], y2: top[flip ? 1 : 0] });
    }
  }
  return cols.length < 6 || !slabs.length ? false : { cols, slabs, see: [slabs[0].x, slabs[0].z], reach: { motif: 'stilts', water: 'wade' } };
}
export const dress = (put, { slabs }, KIND) => fins(put, slabs, KIND);
