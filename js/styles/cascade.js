// STAGE 1, the terrain
// Down the middle an aisle of water goes a step lower every few metres, between tall fins of wall in pairs (pool18)
import { SIZE, HALF, r1, biggest, ground, drain, slab, fins } from './kit.js';

export const name = '階階下降的水道', from = 'pool18', about = '中軸的水面一階階往下，兩側是成對的高壁柱';

export function make(F, P) {
  if (P.strays || P.tall < 3.4 || P.tall > 9) return false;
  const best = biggest(P, (i) => F.near[i] > 1, 11, 22);
  if (!best) return false;
  drain(F, P);
  const across = best.w >= best.d ? 0 : 1, W = across ? best.w : best.d, L = Math.min(across ? best.d : best.w, 34), wide = Math.min(8, W - 6), s0 = (W - wide) >> 1, n = L < 30 ? 3 : 4, run = Math.floor((L - 8) / n);   // stages, metres of each
  const tile = (p, s) => (across ? (best.z + p) * SIZE + best.x + s : (best.z + s) * SIZE + best.x + p), start = Math.floor((L - run * n - 2) / 2), fall = 0.3, film = 0.1, deep = (k) => 0.4 + fall * k, bed = r1(P.y - deep(n - 1));   // the first stage lies a little deeper under the deck
  const lay = (p, lo, wl) => { for (let s = s0; s < s0 + wide; s++) ground(F, tile(p, s), { lo: r1(lo), hi: P.hi, wl: wl > lo ? Math.round(wl * 100) / 100 : NaN, k: 0 }); };
  // a film of water on each stage, held at its end by a sill as high as itself; one can step up again over that
  for (let k = 0; k < n; k++) for (let p = 0; p < run; p++) { const lo = P.y - deep(k), sill = p === run - 1 && k < n - 1; lay(start + k * run + p, sill ? lo + film : lo, sill ? NaN : lo + film); }
  for (let k = Math.ceil((P.y - bed) / 0.4 - 0.01) - 1, p = start + n * run; k > 0; k--, p++) lay(p, P.y - 0.4 * k, NaN);   // and up at the far end, whole steps from the deck down
  const slabs = [], long = 0.75, thin = 0.2;
  for (let p = start + 1; p + 1 < start + n * run; p += 4) for (const s of [s0 - 0.8, s0 + wide + 0.8]) { const [a, c] = [across ? s : p + 1, across ? p + 1 : s]; slabs.push({ x: best.x + a - HALF, z: best.z + c - HALF, hx: across ? long : thin, hz: across ? thin : long, y0: P.y, y1: P.hi, roof: true }); }
  return { slabs, basin: [best.x - HALF, best.z - HALF, best.w, best.d], see: [best.x - HALF + (best.w >> 1), best.z - HALF + (best.d >> 1)], along: across, reach: { motif: 'cascade', water: 'none' } };
}
export const dress = (put, { slabs }, KIND) => fins(put, slabs, KIND);
