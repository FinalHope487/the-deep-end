// STAGE 1, the terrain
// A wide blue pool too deep to wade, in its middle a white island nobody gets to, and on that a lifeguard's chair twice as high as it should be,
// with its back to whoever comes. One lamp, straight down on it
import { SIZE, HALF, levelBy, r1, room, raise, drain, ground, cuboid, rod } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '孤島救生高塔', from = '', about = '一大片過不去的藍色深池，正中央一張高得不對勁的救生椅，背對著你';
export const zones = [0, 4];

export function make(F, P, u) {
  const B = room(F, P, 13, 14, [24, 26]);
  if (P.strays || !B) return false;
  drain(F, P);   // (first: it puts every ceiling back to where it was)
  const hi = raise(F, B.tiles, r1(P.y + 11)) ? r1(P.y + 11) : P.hi;
  if (hi - P.y < 6.6) return false;
  const w = B.w - 4, d = B.d - 4, x0 = B.x + 2, z0 = B.z + 2, wl = levelBy(P.y), low = r1(P.y - 2.4), isle = Math.min(w, d) >= 16 ? 6 : 4, ix = x0 + ((w - isle) >> 1), iz = z0 + ((d - isle) >> 1);
  for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) ground(F, z * SIZE + x, { lo: low, hi, wl, k: 0 });
  // (the island stands on the bed as a block of its own: as floor it would be a dry place nobody gets to, and js/field-forms.js takes those back)
  const cx = ix - HALF + isle / 2, cz = iz - HALF + isle / 2;
  // it looks away from the side one most likely comes from
  let best = null;
  for (const i of P.list) if (!best || F.near[i] < F.near[best]) best = i;
  const bx = (best % SIZE) - HALF - cx, bz = Math.floor(best / SIZE) - HALF - cz, axis = Math.abs(bx) > Math.abs(bz) ? 0 : 1, s = -Math.sign(axis ? bz : bx) || (u(1) < 0.5 ? 1 : -1);
  return { slabs: [{ x: cx, z: cz, hx: isle / 2, hz: isle / 2, y0: low, y1: P.y }, { x: cx, z: cz, hx: 0.6, hz: 0.6, y0: P.y, y1: r1(P.y + 5.5) }], lamps: [{ kind: 'panel', shape: 'round', x: cx, z: cz, y: hi, r: 1.1, power: 3.2 }], under: B.tiles,
    draw: { cx, cz, axis, s, y: P.y, low, box: [x0 - HALF, z0 - HALF, x0 - HALF + w, z0 - HALF + d], isle: isle / 2, long: w >= d ? 0 : 1 }, see: [cx, cz], off: 12, tilt: 0.08, reach: { look: numberOf('guard-tower' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}

export function dress(put, { draw: D }, KIND) {
  const white = [0.93, 0.95, 0.93, 0], p = (f, y, v) => (D.axis ? [D.cx + v, y, D.cz + D.s * f] : [D.cx + D.s * f, y, D.cz + v]), y = D.y, top = y + 4.5;
  cuboid(put, [D.cx - D.isle, D.low, D.cz - D.isle], [D.cx + D.isle, y, D.cz + D.isle], KIND.wall, { white: true, skip: 'y' });
  const beam = (a, b, r = 0.045) => rod(put, a, b, r, KIND.slide, white);
  // four legs leaning in, the front pair steeper: f towards where it looks
  for (const v of [-1, 1]) { beam(p(0.95, y, v * 0.85), p(0.42, top, v * 0.42), 0.06); beam(p(-0.95, y, v * 0.85), p(-0.42, top, v * 0.42), 0.06); beam(p(-0.42, top, v * 0.42), p(-0.56, y + 5.5, v * 0.42)); beam(p(-0.5, top + 0.42, v * 0.46), p(0.4, top + 0.42, v * 0.46), 0.03); beam(p(0.4, top, v * 0.46), p(0.4, top + 0.42, v * 0.46), 0.03); }
  // rungs up the back, which is the side one sees
  for (let k = 1; k <= 11; k++) { const t = k / 12, a = 0.95 + (0.42 - 0.95) * t, b = 0.85 + (0.42 - 0.85) * t; beam(p(-a, y + 4.5 * t, -b), p(-a, y + 4.5 * t, b), 0.028); }
  for (const t of [0.33, 0.66]) { const a = 0.95 + (0.42 - 0.95) * t, b = 0.85 + (0.42 - 0.85) * t; for (const v of [-1, 1]) beam(p(-a, y + 4.5 * t, v * b), p(a, y + 4.5 * t, v * b), 0.03); beam(p(a, y + 4.5 * t, -b), p(a, y + 4.5 * t, b), 0.03); }
  const box = (f0, y0, v0, f1, y1, v1) => { const a = p(f0, y0, v0), b = p(f1, y1, v1); cuboid(put, a.map((q, i) => Math.min(q, b[i])), a.map((q, i) => Math.max(q, b[i])), KIND.slide, { ex: white }); };
  box(-0.48, top, -0.46, 0.5, top + 0.06, 0.46);
  for (const h of [0.35, 0.62, 0.89]) box(-0.6, top + h, -0.44, -0.54, top + h + 0.18, 0.44);
  box(0.5, top - 0.9, -0.34, 0.86, top - 0.85, 0.34);   // where the feet would be
  // five lanes on the bed
  const [x0, z0, x1, z1] = D.box, blue = [0.1, 0.305, 0.5, 0], a = D.long ? x0 : z0, b = D.long ? x1 : z1;
  for (let k = 1; k <= 5; k++) { const m = a + ((b - a) * k) / 6, q = (e, l) => (D.long ? [m + e, D.low + 0.012, l] : [l, D.low + 0.012, m + e]), [l0, l1] = D.long ? [z0 + 1, z1 - 1] : [x0 + 1, x1 - 1], mid = D.long ? D.cz : D.cx, over = Math.abs(m - (D.long ? D.cx : D.cz)) < D.isle + 0.2;
    for (const [s, e] of over ? [[l0, mid - D.isle], [mid + D.isle, l1]] : [[l0, l1]]) put([q(-0.14, s), q(0.14, s), q(0.14, e), q(-0.14, e)], [0, 1, 0], [[0, 0.5], [0, 0.6], [0.1, 0.6], [0.1, 0.5]], KIND.slide, undefined, blue); }
}
