// STAGE 1, the terrain
// 一排排厚柱撐著圓拱，站在水裡 (pool2, pool19)
import { block, SIZE, HALF } from './kit.js';

export const name = '拱列', from = 'pool2、pool19', about = '一排排厚柱撐著圓拱，站在水裡';
export const level = true;

export function make(F, P, u) {
  if (P.tall < 3.5 || P.tall > 7) return false;
  // rows eight metres apart, piers four; along or across, and where they start: as many as can stand clear of the main way
  let best = null;
  for (let t = 0; t < 64; t++) {
    const axis = (t >> 5) ^ (u(1) < 0.5 ? 1 : 0), row = t & 7, step = (t >> 3) & 3, put = new Map();
    for (const i of P.list) {
      const x = i % SIZE, z = (i - x) / SIZE, [p, q] = axis ? [x, z] : [z, x];
      if (q % 8 !== row || p % 4 !== step || !block(P, x - 1, z - 1, 3, 3) || F.near[i] <= 1 || (F.walk[i] > 1 && !F.pool[i])) continue;
      put.set(i, [x, z]);
    }
    const spans = [...put.keys()].filter((i) => put.has(i + (axis ? 4 : 4 * SIZE))).length;
    if (!best || spans > best.spans) best = { axis, put, spans };
  }
  if (best.spans < 8) return false;
  const { axis, put } = best, on = axis ? 4 : 4 * SIZE, cols = [], arches = [];
  for (const [i, [x, z]] of put) {
    if (!put.has(i + on) && !put.has(i - on)) continue;   // no pier without an arch
    cols.push({ x: x - HALF + 0.5, z: z - HALF + 0.5, hx: 0.45, hz: 0.45, y0: F.spans[i][0].lo, y1: P.hi, kind: 'pier' });
    if (put.has(i + on)) arches.push({ x: x - HALF + (axis ? 2.5 : 0.5), z: z - HALF + (axis ? 0.5 : 2.5), axis, half: 1.55, thick: 0.45, y: P.y, top: P.hi });
  }
  const mid = arches[arches.length >> 1];
  return { cols, arches, see: [mid.x, mid.z], reach: { motif: 'arcade' } };
}
