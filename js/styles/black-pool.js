// STAGE 1, the terrain
// A square of black water in the floor, twelve metres deep, and one white diving tower at its edge that nobody can get up to
import { SIZE, HALF, levelBy, r1, room, raise, drain, ground, cuboid } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '深水黑池', from = '', about = '地板中央裂開一塊黑水，直直往下十二公尺，池邊一座上不去的白跳台';
export const zones = [3, 4];
const LEG = 0.22;

export function make(F, P, u) {
  const B = room(F, P, 14, 14, [22, 24]);
  if (P.strays || !B) return false;
  drain(F, P);   // (first: it puts every ceiling back to where it was)
  const hi = raise(F, B.tiles, r1(P.y + 10)) ? r1(P.y + 10) : P.hi, w = Math.min(14, B.w - 6), d = Math.min(14, B.d - 6), x0 = B.x + ((B.w - w) >> 1), z0 = B.z + ((B.d - d) >> 1), wl = levelBy(P.y), low = r1(P.y - 12);
  for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) ground(F, z * SIZE + x, { lo: low, hi, wl, k: 0 });
  // the tower stands at the middle of a long side and looks across the short way
  const axis = w <= d ? 0 : 1, s = u(1) < 0.5 ? 1 : -1, mx = x0 - HALF + w / 2, mz = z0 - HALF + d / 2, edge = (axis ? mz : mx) - s * (axis ? d : w) / 2, top = r1(wl + Math.min(3, hi - wl - 2.6));
  const at = (k, v) => (axis ? [mx + v, edge + s * k] : [edge + s * k, mz + v]), [tx, tz] = at(-1.1, 0);
  // (one leg, thin as a fin: from any side it is a board held out over the water, and never a white box that hides the pool)
  return { slabs: [{ x: tx, z: tz, hx: axis ? LEG : 0.8, hz: axis ? 0.8 : LEG, y0: P.y, y1: top }], lamps: [{ kind: 'panel', shape: 'square', x: mx, z: mz, y: hi, r: 2.6, power: 3.4 }], under: B.tiles,
    draw: { axis, s, edge, mid: axis ? mx : mz, top, y: P.y, wl, low, box: [x0 - HALF, z0 - HALF, x0 - HALF + w, z0 - HALF + d] }, see: [mx, mz], eye: at((axis ? d : w) + 1.6, (axis ? w : d) * 0.3), tilt: -0.16, reach: { look: numberOf('black-pool' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}

export function dress(put, { draw: D }, KIND) {
  const box = (k0, v0, y0, k1, v1, y1, more) => { const a = D.edge + D.s * k0, b = D.edge + D.s * k1, lo = Math.min(a, b), hi = Math.max(a, b); cuboid(put, D.axis ? [D.mid + v0, y0, lo] : [lo, y0, D.mid + v0], D.axis ? [D.mid + v1, y1, hi] : [hi, y1, D.mid + v1], KIND.wall, { white: true, ...more }); };
  box(-1.9, -LEG, D.y, -0.3, LEG, D.top);           // the leg
  box(-2, -0.75, D.top, 3.5, 0.75, D.top + 0.22);   // and its board, far out over the water
  // every two metres down a red mark on the black wall
  const [x0, z0, x1, z1] = D.box, red = [0.56, 0.1, 0.1, 0];
  for (let y = D.wl - 1; y > D.low + 0.5; y -= 2) for (const s of [0, 1]) {
    const X = s ? x1 - 0.02 : x0 + 0.02, Z = s ? z1 - 0.02 : z0 + 0.02, n = s ? -1 : 1, uv = [[0, 0], [1, 0], [1, 0.1], [0, 0.1]];
    put([[X, y, z0], [X, y, z1], [X, y + 0.12, z1], [X, y + 0.12, z0]], [n, 0, 0], uv, KIND.slide, undefined, red);
    put([[x0, y, Z], [x1, y, Z], [x1, y + 0.12, Z], [x0, y + 0.12, Z]], [0, 0, n], uv, KIND.slide, undefined, red);
  }
}
