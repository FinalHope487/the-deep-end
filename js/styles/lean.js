// STAGE 1, the terrain
// One long wall folds over a little above one's head and goes on as a slanting ceiling; along its foot low dark mouths with
// leaning sides (pool10)
import { carve } from '../field-ground.js';
import { SIZE, r1, walls, planeOf, before } from './kit.js';

export const name = '折成斜天花的牆', from = 'pool10', about = '一面長牆在頭頂上方折成斜天花，牆腳一排斜邊暗口';

export function make(F, P) {
  if (P.tall < 4.2 || P.tall > 9) return false;
  const run = walls(F, P, { least: 12, deep: 4, free: 7 })[0];
  if (!run) return false;
  const { tiles, out } = run, spring = r1(P.y + 2.4), reach = r1(Math.min(5, (P.hi - spring) * 1.25)), W = planeOf(tiles[0], out), mouths = [], under = [];
  for (const i of tiles) for (let k = 0; k < Math.ceil(reach) + 1; k++) if (P.T[i + out * k]) under.push(i + out * k);
  for (let k = 2; k + 4 <= tiles.length; k += 5) {
    const pair = [tiles[k], tiles[k + 1]], s = pair.map((i) => F.spans[i][0]);
    if (s[0].lo !== s[1].lo) continue;
    const base = s[0].wl > s[0].lo ? s[0].wl : s[0].lo, hi = r1(base + 1.3);
    for (const i of pair) for (let d = 1; d <= 2; d++) { P.touch(i - out * d); carve(F, i - out * d, { lo: s[0].lo, hi, wl: s[0].wl, k: 2 }); }
    mouths.push([W.from + k, s[0].lo, hi]);
  }
  return { off: 9, tilt: 0.15, see: tileOf(tiles[tiles.length >> 1]), draw: [{ ...W, u0: W.from, u1: W.from + tiles.length, spring, y: P.y, hi: P.hi, reach, mouths }], under, reach: { motif: 'bare', sun: null, lamps: 'all' } };
}
const tileOf = (i) => [(i % SIZE) - SIZE / 2, Math.floor(i / SIZE) - SIZE / 2];

export function dress(put, { draw }, KIND) {
  for (const W of draw) {
    const { u0, u1, spring, y, hi, reach, mouths, axis, s } = W, top = hi - 0.01, long = Math.hypot(reach, top - spring), n = (across, y) => (axis ? [0, y, s * across] : [s * across, y, 0]), along = (v) => (axis ? [v, 0, 0] : [0, 0, v]);
    put([before(W, u0, spring, 0.01), before(W, u1, spring, 0.01), before(W, u1, top, reach), before(W, u0, top, reach)], n((top - spring) / long, -reach / long), [[u0, spring], [u1, spring], [u1, spring + long], [u0, spring + long]], KIND.wall);
    // the ends, where it does not run into a wall: they go on from the walls beside them, and are as dark as those by floor and ceiling
    for (const [u, e] of [[u0, -1], [u1, 1]]) put([before(W, u, spring, 0), before(W, u, top, reach), before(W, u, top, 0)], along(e), [[0, spring], [reach, top], [0, top]], KIND.wall, [y, hi, -10000, -10000]);
    // a wedge in each mouth makes one side of it lean
    for (const [u, y0, y1] of mouths) {
      const w = 0.8, l = Math.hypot(w, y1 - y0);
      put([before(W, u, y0, 0.004), before(W, u + w, y1, 0.004), before(W, u, y1, 0.004)], n(1, 0), [[u, y0], [u + w, y1], [u, y1]], KIND.wall, [y0, hi, -10000, -10000]);
      put([before(W, u, y0, 0), before(W, u + w, y1, 0), before(W, u + w, y1, -2), before(W, u, y0, -2)], along(1).map((v) => v * (y1 - y0) / l).map((v, k) => (k === 1 ? -w / l : v)), [[0, 0], [l, 0], [l, 2], [0, 2]], KIND.wall);
    }
  }
}
