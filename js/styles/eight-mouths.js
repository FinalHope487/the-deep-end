// STAGE 1, the terrain
// The ceiling of a long white gallery slants down to the water, and where it meets it lie square black mouths in a row. In the sixth there is light
import { SIZE, levelBy, r1, walls, planeOf, before, drain, raise, ground, cuboid } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '斜切八洞水廊', from = '', about = '整面白牆斜斜壓向綠水，貼著水面開了一排方形黑洞，第六個裡面有光';
export const zones = [0, 1];
const DEEP = 9, PITCH = 4;   // rows out from the wall; a mouth and a pier

export function make(F, P) {
  const R = walls(F, P, { least: 17, deep: 1, free: DEEP }).find((q) => q.tiles.every((i) => { for (let k = 0; k < DEEP; k++) if (F.near[i + q.out * k] < 2 || F.spans[i + q.out * k].length !== 1) return false; return true; }));
  if (P.strays || !R) return false;
  const n = Math.min(8, Math.floor((R.tiles.length - 1) / PITCH)), L = n * PITCH + 1, from = (R.tiles.length - L) >> 1, run = R.tiles.slice(from, from + L), rows = (a, b) => run.flatMap((i) => Array.from({ length: b - a }, (_, k) => i + R.out * (a + k)));
  if (n < 4) return false;
  drain(F, P);
  const all = rows(0, DEEP), hi = raise(F, all, r1(P.y + 7)) ? r1(P.y + 7) : P.hi, wl = levelBy(P.y), brow = r1(wl + 1.32), lo = r1(P.y - 0.8);
  if (hi - P.y < 4) return false;
  run.forEach((i, p) => { for (let k = 0; k < 7; k++) { const shallow = k === 6 || (k >= 2 && (p === 0 || p === L - 1)); ground(F, i + R.out * k, { lo: shallow ? r1(P.y - 0.4) : lo, hi: k < 2 ? brow : hi, wl, k: 0 }); } });
  const W = planeOf(run[0], R.out), slabs = [];
  for (let p = 0; p < L; p += PITCH) { const wide = p === 0 || p === L - 1 ? 1 : 1, [x, , z] = before(W, W.from + p + wide / 2, 0, 1); slabs.push({ x, z, hx: W.axis ? wide / 2 : 1, hz: W.axis ? 1 : wide / 2, y0: lo, y1: brow }); }
  const spot = (p, d) => { const [x, , z] = before(W, W.from + p, 0, d); return [x, z]; }, lamps = Array.from({ length: n }, (_, k) => { const [x, z] = spot(k * PITCH + 2.5, 7.5); return { kind: 'panel', shape: 'round', noMesh: true, x, z, y: r1(hi - 0.1), r: 0.5, power: 1.15 }; });
  const [mx, mz] = spot(L / 2, 2);
  return { slabs, lamps, under: all, draw: { mood: P.mood, W, L, n, y: P.y, wl, lo, brow, hi, lean: Math.min(5, hi - brow) }, see: [mx, mz], off: 8, reach: { look: numberOf('eight-mouths' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}

export function dress(put, { draw: D, slabs }, KIND) {
  const q = (p, y, d) => before(D.W, D.W.from + p, y, d), s = D.W.s, flat = (v) => (D.W.axis ? [0, v[1], v[0]] : [v[0], v[1], 0]), side = (v) => (D.W.axis ? [v, 0, 0] : [0, 0, v]);
  for (const c of slabs ?? []) cuboid(put, [c.x - c.hx, c.y0, c.z - c.hz], [c.x + c.hx, c.y1, c.z + c.hz], KIND.wall, { skip: 'yY' });
  // the slant, in strips: where a shaft of light from a slit over against it falls, and where none does
  const l = Math.hypot(D.lean, D.hi - D.brow), n = flat([(s * (D.hi - D.brow)) / l, -D.lean / l]), strips = [];
  for (let k = 0; k < D.n; k++) strips.push([k * 4, k * 4 + 1.5, false], [k * 4 + 1.5, k * 4 + 3.1, true], [k * 4 + 3.1, k * 4 + 4, false]);
  strips.push([D.L - 1, D.L, false]);
  for (const [a, b, lit] of strips) {
    const e = lit ? 0.55 : 0;   // (the light falls aslant)
    put([q(a, D.brow, 2), q(b, D.brow, 2), q(b + e * (b < D.L ? 1 : 0), D.hi, 2 + D.lean), q(a + (a > 0 ? e : 0), D.hi, 2 + D.lean)], n, [[a, 0], [b, 0], [b + e, l], [a + e, l]], KIND.wall);
    if (lit) put([q(a, D.brow + 0.05, 2.06), q(b, D.brow + 0.05, 2.06), q(b + e, D.hi - 0.1, 2.03 + D.lean), q(a + e, D.hi - 0.1, 2.03 + D.lean)], n, [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], KIND.slide, undefined, D.mood ? [0.05, 0.035, 0.032, 0] : [1.35, 1.24, 1.0, 0]);
  }
  for (const [p, m] of [[0, -1], [D.L, 1]]) put([q(p, D.brow, 2), q(p, D.hi, 2), q(p, D.hi, 2 + D.lean), q(p, D.brow, 2)], side(m), [[0, D.brow], [0, D.hi], [D.lean, D.hi], [0, D.brow]], KIND.wall);
  for (let k = 0; k < D.n; k++) {
    // the slits the light comes from, and the black at the back of each mouth
    const a = k * 4 + 1.9, slit = [q(a, D.hi - 0.02, 7.2), q(a + 0.9, D.hi - 0.02, 7.2), q(a + 0.9, D.hi - 0.02, 8.8), q(a, D.hi - 0.02, 8.8)];
    put(slit, [0, -1, 0], [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.lamp);
    const glow = k === Math.min(5, D.n - 1);
    put([q(k * 4 + 1, D.lo, 0.05), q(k * 4 + 4, D.lo, 0.05), q(k * 4 + 4, D.brow, 0.05), q(k * 4 + 1, D.brow, 0.05)], flat([s, 0]), [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], KIND.slide, undefined, D.mood && (k === 2 || k === 5) ? [0.34, 0.03, 0.025, 0] : [0.006, 0.01, 0.011, 0]);
    if (glow) put([q(k * 4 + 2.1, D.wl + 0.25, 0.08), q(k * 4 + 2.9, D.wl + 0.25, 0.08), q(k * 4 + 2.9, D.wl + 1, 0.08), q(k * 4 + 2.1, D.wl + 1, 0.08)], flat([s, 0]), [[0, 0], [1, 0], [1, 1], [0, 1]], KIND.door, undefined, [0, 0.5, 0, 1]);
  }
}
