// STAGE 1, the terrain
// A round pool under a round hole in the sky, and about the pillar in its middle a white stair that comes out of the water and goes nowhere
import { HALF, levelBy, r1, room, raise, drain } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '螺旋天梯井', from = '', about = '天光直直落進圓池，白色螺旋梯從水底繞著柱子往上，沒有通到哪裡';
export const zones = [1];

export function make(F, P) {
  const B = room(F, P, 13, 13, [18, 18]);
  if (P.strays || !B) return false;
  const size = Math.min(B.w, B.d), cx = B.x - HALF + (B.w >> 1), cz = B.z - HALF + (B.d >> 1), r = Math.min(6, (size - 5) / 2), hi = r1(P.y + 15);
  drain(F, P);   // (first: it puts every ceiling back to where it was)
  if (!raise(F, B.tiles, hi)) return false;
  const pit = { x: cx, z: cz, r, y: P.y, low: r1(P.y - 1.6), wl: levelBy(P.y) };
  F.sink(pit);
  return { pits: [pit], undo: () => { for (const [i, y] of F.sunk ?? []) if (P.T[i] && y === P.y) F.sunk.delete(i); }, lamps: [{ kind: 'sky', x: cx, z: cz, r: 3.4, y: hi, power: 1.8 }], under: B.tiles,
    draw: { x: cx, z: cz, low: pit.low, top: hi, r: 1.1, out: Math.min(3.1, r - 1.2) }, see: [cx, cz], off: 9, tilt: 0.3, reach: { look: numberOf('sky-stair' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}

export function dress(put, { draw: D }, KIND) {
  const N = 28, ring = (r, a) => [D.x + Math.cos(a) * r, D.z + Math.sin(a) * r], at = (r, a, y) => { const [x, z] = ring(r, a); return [x, y, z]; };
  // the pillar
  for (let k = 0; k < N; k++) { const a = (k / N) * 2 * Math.PI, b = ((k + 1) / N) * 2 * Math.PI; put([at(D.r, a, D.low), at(D.r, b, D.low), at(D.r, b, D.top), at(D.r, a, D.top)], [[a, D.low], [b, D.low], [b, D.top], [a, D.top]].map(([q]) => [Math.cos(q), 0, Math.sin(q)]), [[a * D.r, D.low], [b * D.r, D.low], [b * D.r, D.top], [a * D.r, D.top]], KIND.round, [-10000, 10000, -10000, -10000]); }
  // the stair: a step every eighteenth of a turn. It ends in the air, well under the sky
  const step = Math.PI / 9, up = 0.24, n = Math.floor((D.top - 2.2 - D.low) / up), ao = [-10000, 10000, -10000, -10000], uv = (w, h) => [[0, 0], [w, 0], [w, h], [0, h]];
  for (let k = 0; k < n; k++) {
    const a = k * step, b = a + step * 1.04, y1 = D.low + (k + 1) * up, y0 = y1 - 0.42, mid = (a + b) / 2, o = D.out, i = D.r - 0.02;
    put([at(i, a, y1), at(o, a, y1), at(o, b, y1), at(i, b, y1)], [0, 1, 0], [ring(i, a), ring(o, a), ring(o, b), ring(i, b)], KIND.step, [-1, 0, 0, 0], undefined, true);
    put([at(i, a, y0 - up), at(o, a, y0 - up), at(o, b, y0), at(i, b, y0)], [0, -1, 0], [ring(i, a), ring(o, a), ring(o, b), ring(i, b)], KIND.wall, ao, undefined, true);
    put([at(o, a, y0 - up), at(o, b, y0), at(o, b, y1), at(o, a, y1)], [Math.cos(mid), 0, Math.sin(mid)], uv(o * step, y1 - y0), KIND.wall, ao, undefined, true);
    put([at(i, a, y0 - up), at(o, a, y0 - up), at(o, a, y1), at(i, a, y1)], [Math.sin(a), 0, -Math.cos(a)], uv(o - i, y1 - y0 + up), KIND.wall, ao, undefined, true);
    if (k === n - 1) put([at(i, b, y0), at(o, b, y0), at(o, b, y1), at(i, b, y1)], [-Math.sin(b), 0, Math.cos(b)], uv(o - i, y1 - y0), KIND.wall, ao, undefined, true);
  }
}
