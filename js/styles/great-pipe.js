// STAGE 1, the terrain
// A pipe one could walk through comes out of the wall high up and pours into a dark basin without end, and the only lamp shines on that
import { SIZE, HALF, levelBy, r1, room, raise, drain, ground } from './kit.js';
import { duct } from '../spaces/kit.js';
import { numberOf } from '../field-looks.js';

export const name = '溢流巨管室', from = 'pool8', about = '一支一人高的彎頭巨管從牆上伸出來，水一直往黑池裡灌，只有那道水柱是亮的';
export const zones = [3];

export function make(F, P, u) {
  const B = room(F, P, 13, 13, [18, 20]);
  if (P.strays || !B) return false;
  // the ceiling is open over the water alone: a shaft, out of whose wall the pipe comes
  const hi = r1(P.y + 9), x0 = B.x + 3, z0 = B.z + 3, w = B.w - 6, d = B.d - 6, wl = levelBy(P.y);
  drain(F, P);
  if (!raise(F, B.tiles.filter((i) => { const x = i % SIZE, z = Math.floor(i / SIZE); return x >= x0 && z >= z0 && x < x0 + w && z < z0 + d; }), hi)) return false;
  for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) ground(F, z * SIZE + x, { lo: r1(P.y - 2.4), hi, wl, k: 0 });
  // out of the end of the block: the lifted ceiling has a wall there above the old one
  const s = u(1) < 0.5 ? 1 : -1, along = B.long, mx = x0 - HALF + w / 2, mz = z0 - HALF + d / 2, wall = along ? B.z - HALF + (s > 0 ? 0 : B.d) : B.x - HALF + (s > 0 ? 0 : B.w), out = Math.min(5.5, (along ? B.d : B.w) / 2 - 1), [fx, fz] = along ? [mx, wall + s * out] : [wall + s * out, mz];
  return { lamps: [{ kind: 'panel', shape: 'round', x: fx, z: fz, y: hi, r: 0.75, power: 2.2 }], under: B.tiles, ...(P.mood ? {} : { sound: 'pour' }), draw: { dry: Boolean(P.mood), along, s, wall, mid: along ? mx : mz, out, y: r1(Math.max(P.hi + 0.9, P.y + 6)), wl, low: r1(P.y - 2.4) }, see: [mx, mz], off: 9, tilt: 0.2, reach: { look: numberOf('great-pipe' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' } };
}

export function dress(put, { draw: D }, KIND) {
  const p = (k, y, v = 0) => (D.along ? [D.mid + v, y, D.wall + D.s * k] : [D.wall + D.s * k, y, D.mid + v]), R = 0.62, line = [p(-0.2, D.y), p(D.out - 0.9, D.y)];
  for (let k = 1; k <= 7; k++) { const a = (k / 7) * (Math.PI / 2); line.push(p(D.out - 0.9 + Math.sin(a) * 0.9, D.y - 0.9 + Math.cos(a) * 0.9)); }
  line.push(p(D.out, D.y - 1.5));
  const iron = [0.05, 0.068, 0.075, 0], dark = [0.02, 0.027, 0.03, 0];
  duct(put, line, R, KIND.slide, iron, Math.PI, 22); duct(put, line.map((q) => [...q]), R - 0.06, KIND.slide, dark, Math.PI, 22);
  for (const k of [0.05, 1.5, D.out - 1.2]) duct(put, [p(k, D.y), p(k + 0.14, D.y)], R + 0.1, KIND.slide, dark, Math.PI, 22);
  duct(put, [p(D.out, D.y - 1.5), p(D.out, D.y - 1.62)], R + 0.1, KIND.slide, dark, Math.PI, 22);
  if (D.dry) { duct(put, [p(D.out, D.y - 1.5), p(D.out, D.y - 1.56)], R - 0.07, KIND.slide, [0.002, 0.003, 0.003, 0], Math.PI, 22); return; }   // (it has stopped)
  // the water: a thick rope of it, widening a little
  const fall = []; for (let k = 0; k <= 10; k++) fall.push(p(D.out, D.y - 1.45 - (k / 10) * (D.y - 1.45 - D.wl + 0.3)));
  for (const [r, c] of [[R - 0.1, [0.5, 0.68, 0.68, 0.3]], [R - 0.2, [0.3, 0.46, 0.47, 0.3]], [R - 0.32, [0.16, 0.27, 0.28, 0.2]]]) duct(put, fall, r, KIND.slide, c, Math.PI, 18);
  // and where it falls, a boil of white and rings that run out from it
  for (let k = 0; k < 34; k++) { const a = k * 2.399963, q = 0.12 + 0.15 * Math.sqrt(k), r = 0.13 - 0.0022 * k, [cx, , cz] = p(D.out + Math.cos(a) * q, 0, Math.sin(a) * q), h = D.wl - 0.02 + 0.2 * Math.exp(-q * 1.6) * (1 + (k % 3)); duct(put, [[cx - r, h, cz], [cx - r * 0.5, h + r * 0.35, cz], [cx + r * 0.5, h + r * 0.35, cz], [cx + r, h, cz]], r * 0.6, KIND.slide, [0.5, 0.64, 0.63, 0], Math.PI, 10); }
  for (const [r, c] of [[1.25, 0.34], [1.9, 0.22], [2.7, 0.14]]) { const ring = []; for (let k = 0; k <= 40; k++) { const a = (k / 40) * Math.PI * 2; ring.push(p(D.out + Math.cos(a) * r, D.wl + 0.005, Math.sin(a) * r)); } duct(put, ring, 0.035, KIND.slide, [c, c * 1.35, c * 1.35, 0], Math.PI, 6); }
}
