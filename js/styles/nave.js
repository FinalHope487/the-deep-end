// STAGE 1, the terrain
// Round arch behind round arch in one long row, a narrow channel of water running down the middle under them (pool19)
import { SIZE, HALF, levelBy, r1, biggest, ground, drain } from './kit.js';

export const name = '拱廊水渠', from = 'pool19', about = '一道接一道的大圓拱，中央一條細水渠直直穿過';

export function make(F, P) {
  if (P.strays || P.tall < 3.8 || P.tall > 8) return false;
  const best = biggest(P, () => true, 10, 20);
  if (!best) return false;
  const across = best.w >= best.d ? 0 : 1, W = across ? best.w : best.d, L = across ? best.d : best.w, mid = W >> 1, tile = (p, s) => (across ? (best.z + p) * SIZE + best.x + s : (best.z + s) * SIZE + best.x + p);
  const cols = [], arches = [], half = 2.55, thick = 0.3, foot = half + 0.45;
  for (let p = 2; p + 2 < L; p += 3) {
    const pair = [-1, 1].map((e) => { const s = mid + e * foot, [a, c] = across ? [s, p + 0.5] : [p + 0.5, s]; return { x: r1(best.x - HALF + a), z: r1(best.z - HALF + c), hx: 0.45, hz: 0.45, y0: P.y, y1: P.hi, kind: 'pier' }; });
    // (none where one walks through)
    if ([-1, 1].some((e) => [-1, 0].some((d) => F.near[tile(p, Math.floor(mid + e * foot + d + 0.5))] <= 1))) continue;
    cols.push(...pair);
    arches.push({ x: (pair[0].x + pair[1].x) / 2, z: (pair[0].z + pair[1].z) / 2, axis: across, half, thick, rise: half, y: P.y, top: P.hi, legs: pair });
  }
  if (arches.length < 5) return false;
  drain(F, P);
  for (let p = 1; p < L - 1; p++) for (const s of [mid - 1, mid]) ground(F, tile(p, s), { lo: r1(P.y - 0.4), hi: P.hi, wl: levelBy(P.y), k: 0 });
  return { cols, arches, basin: [best.x - HALF, best.z - HALF, best.w, best.d], see: [best.x - HALF + (best.w >> 1), best.z - HALF + (best.d >> 1)], along: across, reach: { motif: 'nave', water: 'none' } };
}
