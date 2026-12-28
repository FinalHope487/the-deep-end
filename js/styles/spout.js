// STAGE 1, the terrain
// A low ceiling over black water, pipes coming down the wall into it, and one bent over that pours without end (pool8, pool1)
import { r1, walls, planeOf, before } from './kit.js';
import { duct } from '../spaces/kit.js';

export const name = '出水管暗池', from = 'pool8、pool1', about = '低天花下的黑水，牆邊豎著水管，一支彎頭一直往池裡吐水';
export const level = true;

export function make(F, P) {
  if (P.tall > 5.6) return false;
  const deep = (i) => F.pool[i] && F.spans[i][0].wl - F.spans[i][0].lo > 0.7;
  const draw = [];
  for (const { tiles, out } of walls(F, P, { least: 6, deep: 1, free: 3 })) {
    const wet = tiles.filter((i) => deep(i) && deep(i + out) && deep(i + out * 2));
    if (wet.length < 5) continue;
    const i = wet[wet.length >> 1], W = planeOf(i, out), { wl, lo } = F.spans[i][0];
    draw.push({ ...W, u: W.from + 0.5, wl, lo, hi: P.hi, pour: draw.length % 2 === 0 });
    if (draw.length >= 4) break;
  }
  return draw.length < 2 ? false : { off: 5, see: before(draw[0], draw[0].u, 0, 0.5).filter((_, k) => k !== 1), taken: draw.map((W) => { const [x, , z] = before(W, W.u, 0, 0); return { x, z }; }), draw, reach: { lamps: 'none', sun: null, motif: 'round', gap: 8 } };
}

export function dress(put, { draw }, KIND) {
  for (const W of draw) {
    const { u, wl, lo, hi, pour } = W, p = (v, y, d) => before(W, v, y, d);
    if (!pour) { for (const v of [u - 0.22, u + 0.2]) { duct(put, [p(v, hi, 0.2), p(v, lo, 0.2)], 0.13, KIND.trim); for (const y of [wl + 0.7, hi - 0.6]) duct(put, [p(v, y, 0.2), p(v, y + 0.1, 0.2)], 0.17, KIND.trim); } continue; }
    const top = wl + 1.9, bend = 0.42, line = [p(u, lo, 0.25), p(u, top, 0.25)], fall = [];
    for (let k = 1; k <= 10; k++) { const a = Math.PI * (k / 10); line.push(p(u, top + Math.sin(a) * bend, 0.25 + bend - Math.cos(a) * bend)); }
    duct(put, line, 0.16, KIND.trim);
    for (let k = 0; k <= 8; k++) { const t = k / 8; fall.push(p(u, top - t * t * (top - wl + 0.05), 0.25 + 2 * bend + t * 0.5)); }
    duct(put, fall, 0.12, KIND.slide, [0.45, 0.6, 0.66, 0]);
  }
}
