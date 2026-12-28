// STAGE 1, the terrain
// A row of windows from the floor nearly to the ceiling along one wall, and all their light lying on dark water (pool5, ppool12)
import { SIZE, r1, at, walls } from './kit.js';

export const name = '落地高窗', from = 'pool5、ppool12', about = '一整排頂天落地的亮窗，倒影拉長在暗水上';
export const level = true;

export function make(F, P) {
  if (P.tall < 3.6 || P.tall > 9) return false;
  // before them there has to be water to lie in, no further off than one sees it from the wall
  const wet = ({ tiles, out }) => { let n = 0; for (const i of tiles) for (let k = 0; k < 10; k++) if (P.T[i + out * k] && F.pool[i + out * k]) n++; return n / (tiles.length * 10); };
  const run = walls(F, P, { least: 11, free: 8 }).find((q) => wet(q) > 0.3);
  if (!run) return false;
  const { tiles, out } = run, dx = Math.abs(out) === 1 ? out : 0, dz = dx ? 0 : out / SIZE, windows = [], n = Math.floor((tiles.length - 2) / 3), first = (tiles.length - (n * 3 - 2)) >> 1;
  for (let k = 0; k < n; k++) { const i = tiles[first + k * 3], [x, z] = at(i), y0 = r1(Math.max(P.y, F.spans[i][0].lo) + 0.2); windows.push({ x, z, dx, dz, w: 1, y0, y1: r1(Math.min(P.hi - 0.5, y0 + 5.6)), shape: 'plain', wide: 1.3 }); }
  return { windows, see: at(tiles[tiles.length >> 1]), reach: { sun: null, lamps: 'none', motif: 'bare' } };
}
