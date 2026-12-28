// STAGE 1, the terrain
// The strictest of them: a long pool on one axis, the same row of square columns on either side, the same rows of square lamps (pool6, pool20)
import { SIZE, HALF, levelBy, r1, biggest, ground, drain } from './kit.js';

export const name = '中軸長池', from = 'pool6、pool20', about = '一座長池左右完全對稱，兩排方柱與成列的燈板';

export function make(F, P) {
  if (P.strays || P.tall > 6.5) return false;
  const best = biggest(P, (i) => F.near[i] > 1, 14, 24);
  if (!best) return false;
  drain(F, P);
  const across = best.w >= best.d ? 0 : 1, W = across ? best.w : best.d, L = across ? best.d : best.w, wide = Math.min(12, W - 8) & ~1, s0 = (W - wide) >> 1, cols = [];
  for (let p = 3; p < L - 3; p++) for (let s = s0; s < s0 + wide; s++) ground(F, across ? (best.z + p) * SIZE + best.x + s : (best.z + s) * SIZE + best.x + p, { lo: r1(P.y - 1.6), hi: P.hi, wl: levelBy(P.y), k: 0 });
  const n = Math.max(3, Math.round((L - 8) / 5)), gap = (L - 8) / (n - 1);
  for (let k = 0; k < n; k++) for (const s of [s0 - 1.5, s0 + wide + 1.5]) { const p = 4 + k * gap; cols.push({ x: best.x - HALF + (across ? s : p), z: best.z - HALF + (across ? p : s), hx: 0.42, hz: 0.42, y0: P.y, y1: P.hi, kind: 'square' }); }
  return { cols, basin: [best.x - HALF, best.z - HALF, best.w, best.d], see: [best.x - HALF + (best.w >> 1), best.z - HALF + (best.d >> 1)], along: across, reach: { motif: 'axis', water: 'none', lamps: 'all', lampKind: 'square' } };
}
