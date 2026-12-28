// STAGE 1, the terrain
// 四邊寬階往下，中央一方深水 (pool13)
import { ground, drain, r1, SIZE, HALF } from './kit.js';

export const name = '階池', from = 'pool13', about = '四邊寬階往下，中央一方深水';

export function make(F, P) {
  if (P.strays) return false;
  // the largest place for it, a deck of two metres left all round
  const free = P.T.slice();
  for (const i of P.list) if (F.near[i] <= 1) free[i] = 0;
  const up = new Int32Array(SIZE + 1), [x0, z0, x1, z1] = P.box;
  let best = null;
  for (let z = z0; z <= z1; z++) {
    for (let x = x0; x <= x1; x++) up[x] = free[z * SIZE + x] ? up[x] + 1 : 0;
    for (let x = x0; x <= x1; x++) for (let e = x, h = 1e9; e <= x1; e++) { h = Math.min(h, up[e]); if (h < 18) break; const w = e - x + 1; if (w >= 18 && (!best || w * h > best.w * best.d)) best = { x, z: z - h + 1, w, d: h }; }
  }
  if (!best) return false;
  drain(F, P);
  const w = Math.min(34, best.w - 4), d = Math.min(34, best.d - 4), X = best.x + ((best.w - w) >> 1), Z = best.z + ((best.d - d) >> 1), wl = r1(P.y - 0.2);
  for (let c = 0; c < d; c++) for (let a = 0; a < w; a++) {
    const n = Math.min(a, c, w - 1 - a, d - 1 - c), step = n >> 1;   // each step two metres broad
    ground(F, (Z + c) * SIZE + X + a, { lo: r1(step < 3 ? P.y - 0.4 * (step + 1) : P.y - 4.4), hi: P.hi, wl, k: 0 });
  }
  return { basin: [X - HALF, Z - HALF, w, d], see: [X - HALF + (w >> 1), Z - HALF + (d >> 1)], off: (Math.min(w, d) >> 1) + 2, tilt: -0.2, reach: { motif: 'terrace', water: 'none' } };
}
