// STAGE 1, the terrain
// One white round arch behind another down a long straight channel of clear water, and nothing but white light at its end
import { SIZE, HALF, levelBy, r1, room, raise, drain, ground, cuboid } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '無盡白拱水渠', from = 'pool19', about = '一條筆直的水渠，白色圓拱一道接一道，盡頭是一整面白光';
export const zones = [0, 2];

export function make(F, P, u) {
  const B = room(F, P, 8, 21, [9, 44]);
  if (P.strays || !B) return false;
  drain(F, P);   // (first: it puts every ceiling back to where it was)
  const top = raise(F, B.tiles, r1(P.y + 7)) ? r1(P.y + 7) : P.hi;
  if (top - P.y < 4) return false;
  const axis = B.long, L = B.long ? B.d : B.w, W = B.long ? B.w : B.d, x0 = B.x - HALF, z0 = B.z - HALF, mid = W / 2, half = 2.3, rise = Math.min(half, top - P.y - 1.4), far = u(1) < 0.5 ? 1 : -1;
  const tile = (p, s) => (B.long ? (B.z + p) * SIZE + B.x + s : (B.z + s) * SIZE + B.x + p), arches = [], cols = [];
  const m = Math.floor(mid);
  // two steps down on either side, each low enough to climb out again
  for (let p = 1; p < L - 1; p++) for (let s = m - 2; s < m + 2; s++) ground(F, tile(p, s), { lo: r1(P.y - (s === m - 2 || s === m + 1 || p === 1 || p === L - 2 ? 0.4 : 0.8)), hi: top, wl: levelBy(P.y), k: 0 });
  for (let p = 3, n = 0; p < L - 2; p += 3, n++) {
    const at = (v) => (B.long ? { x: x0 + m + v, z: z0 + p + 0.5 } : { x: x0 + p + 0.5, z: z0 + m + v });
    const legs = [-1, 1].map((e) => ({ ...at(e * (half + 0.4)), hx: 0.4, hz: 0.4, y0: P.y, y1: top, kind: 'pier' }));
    cols.push(...legs);
    // beside the channel a walk a step and a half wide and then the wall, or one would stand in a hall and not in a passage. Here and there it is open
    for (const e of [-1, 1]) if (p + 3 < L - 2 && n % 4 !== (e > 0 ? 1 : 3)) { const side = e * (W / 2 - 0.2); cols.push(B.long ? { x: x0 + m + side, z: z0 + p + 2, hx: 0.2, hz: 1.5, y0: P.y, y1: top, kind: 'pier' } : { x: x0 + p + 2, z: z0 + m + side, hx: 1.5, hz: 0.2, y0: P.y, y1: top, kind: 'pier' }); } arches.push({ ...at(0), axis, half, thick: 0.4, rise, y: r1(P.y + top - P.y - 1.4 - rise - 0.2), top, legs });
  }
  if (arches.length < 4) return false;
  const end = far > 0 ? L : 0, [ex, ez] = B.long ? [x0 + m, z0 + end] : [x0 + end, z0 + m];
  const lamps = [0.25, 0.75].map((q) => ({ kind: 'panel', shape: 'round', noMesh: true, x: B.long ? ex : ex - far * 1.2, z: B.long ? ez - far * 1.2 : ez, r: 1.2, y: r1(P.y + (top - P.y) * q), power: 1.6 }));
  return { cols, arches, lamps, under: B.tiles, draw: { long: B.long, ex, ez, far, y: P.y, top, w: W / 2 - 0.05 }, see: [ex, ez], eye: B.long ? [x0 + m, z0 + L / 2 - far * (L / 2 - 0.5)] : [x0 + L / 2 - far * (L / 2 - 0.5), z0 + m], reach: { look: numberOf('white-arches' + P.mood), motif: 'nave', water: 'none', sun: null, lamps: 'none' } };
}

// the end of it: one white field from the water to the ceiling
export function dress(put, { draw: D }, KIND) {
  const e = -D.far * 0.03, n = D.long ? [0, 0, -D.far] : [-D.far, 0, 0], p = (v, y) => (D.long ? [D.ex + v, y, D.ez + e] : [D.ex + e, y, D.ez + v]), w = Math.min(D.w, 3);
  put([p(-w, D.y + 0.02), p(w, D.y + 0.02), p(w, D.top - 0.3), p(-w, D.top - 0.3)], n, [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.lamp);
  for (const s of [-1, 1]) { const a = p(s * w, D.y), b = p(s * (w + 0.12), D.top - 0.2); cuboid(put, [Math.min(a[0], b[0]) - (D.long ? 0 : 0.1), D.y, Math.min(a[2], b[2]) - (D.long ? 0.1 : 0)], [Math.max(a[0], b[0]) + (D.long ? 0 : 0.1), D.top - 0.2, Math.max(a[2], b[2]) + (D.long ? 0.1 : 0)], KIND.wall); }
}
