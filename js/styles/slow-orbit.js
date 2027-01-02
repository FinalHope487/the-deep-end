// STAGE 1, the terrain
// Twelve black rings and one white ball twice a man's height go round and round on still blue water, a quarter of a turn a minute
// (moved and drawn by workbench/js/field-floats-mesh.js)
import { SIZE, HALF, levelBy, r1, room, raise, drain, ground } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '公轉巨球圓池', from = '', about = '圓池裡一顆比人還高的白球和十二個黑色泳圈，以極慢的速度繞著中心轉，沒有人推';
export const zones = [2];

export function make(F, P) {
  const B = room(F, P, 15, 15, [22, 22]);
  if (P.strays || !B) return false;
  drain(F, P);
  const hi = raise(F, B.tiles, r1(P.y + 10)) ? r1(P.y + 10) : P.hi, n = Math.min(B.w, B.d) - 2, R = n / 2, x0 = B.x + ((B.w - n) >> 1), z0 = B.z + ((B.d - n) >> 1), wl = levelBy(P.y), cx = x0 - HALF + R, cz = z0 - HALF + R;
  if (hi - P.y < 4.4) return false;
  for (let z = z0; z < z0 + n; z++) for (let x = x0; x < x0 + n; x++) { const q = Math.hypot(x + 0.5 - HALF - cx, z + 0.5 - HALF - cz); if (q < R) ground(F, z * SIZE + x, { lo: r1(P.y - (q > R - 1.9 ? 0.4 : 0.8)), hi, wl, k: 0 }); }
  return { orbit: { still: Boolean(P.mood), x: cx, z: cz, y: wl, r: r1(R - 3.1), out: r1(R - 1.2) }, lamps: [{ kind: 'panel', shape: 'round', x: cx, z: cz, y: hi, r: 2.4, power: 3 }], under: B.tiles, draw: { cx, cz, hi, R }, see: [cx, cz], off: 10, tilt: -0.04,
    reach: { look: numberOf('slow-orbit' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}
// a ring under the ceiling, round the one great lamp
export function dress(put, { draw: D }, KIND) {
  const n = 40, r0 = 2.5, r1_ = 2.9, h = 0.35;
  for (let k = 0; k < n; k++) {
    const a = (k / n) * Math.PI * 2, b = ((k + 1) / n) * Math.PI * 2, p = (t, r, y) => [D.cx + Math.cos(t) * r, y, D.cz + Math.sin(t) * r], m = (a + b) / 2, o = [Math.cos(m), 0, Math.sin(m)];
    put([p(a, r1_, D.hi - h), p(b, r1_, D.hi - h), p(b, r1_, D.hi), p(a, r1_, D.hi)], o, [[k * 0.4, 0], [k * 0.4 + 0.4, 0], [k * 0.4 + 0.4, h], [k * 0.4, h]], KIND.ceiling);
    put([p(a, r0, D.hi - h), p(b, r0, D.hi - h), p(b, r0, D.hi), p(a, r0, D.hi)], o.map((v) => -v), [[k * 0.4, 0], [k * 0.4 + 0.4, 0], [k * 0.4 + 0.4, h], [k * 0.4, h]], KIND.ceiling);
    put([p(a, r0, D.hi - h), p(b, r0, D.hi - h), p(b, r1_, D.hi - h), p(a, r1_, D.hi - h)], [0, -1, 0], [[k * 0.4, 0], [k * 0.4 + 0.4, 0], [k * 0.4 + 0.4, 0.4], [k * 0.4, 0.4]], KIND.ceiling);
  }
}
