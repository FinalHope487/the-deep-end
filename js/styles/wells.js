// STAGE 1, the terrain
// 乾地上一口口深黑的井 (pool11)
import { block, ground, drain, r1, SIZE, HALF } from './kit.js';

export const name = '圓井', from = 'pool11', about = '乾地上一口口深黑的井';

export function make(F, P, u) {
  if (P.strays) return false;
  const square = u(1) < 0.3, r = [2, 2.5, 3][Math.floor(u(2) * 3)], w = square ? 4 : Math.ceil(2 * r), pitch = w + (square ? 4 : 3), lane = (i) => F.near[i] > 1;
  let best = [];
  for (let c = 0; c < pitch; c++) for (let a = 0; a < pitch; a++) {
    const list = [];
    // (round ones stand in the gaps of the row before)
    for (let z = P.box[1] + c, row = 0; z + w <= P.box[3] + 1; z += pitch, row++) for (let x = P.box[0] + a - (square || row % 2 ? 0 : pitch >> 1); x + w <= P.box[2] + 1; x += pitch) if (x > 2 && block(P, x - 2, z - 2, w + 4, w + 4, square ? lane : undefined)) list.push([x, z]);
    if (list.length > best.length) best = list;
  }
  if (best.length < 5) return false;
  drain(F, P);
  const wl = r1(P.y - 0.6), low = r1(P.y - 5.4);
  if (square) for (const [x, z] of best) for (let c = 0; c < w; c++) for (let a = 0; a < w; a++) ground(F, (z + c) * SIZE + x + a, { lo: low, hi: P.hi, wl, k: 0 });
  const pits = square ? [] : best.map(([x, z]) => ({ x: x - HALF + w / 2, z: z - HALF + w / 2, r, y: P.y, low, wl }));
  for (const q of pits) F.sink(q);
  return { pits, undo: () => { for (const [i, y] of F.sunk ?? []) if (P.T[i] && y === P.y) F.sunk.delete(i); }, square, see: [best[0][0] - HALF - 0.5, best[0][1] - HALF + w / 2], off: 6, tilt: -0.35, reach: { motif: 'wells', water: 'none' } };
}
