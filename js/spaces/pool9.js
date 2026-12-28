// STAGE 1, the terrain
// pictures/pool9: doorway behind doorway on one axis, each smaller than the last, all standing in still water, dim.
// vary: how many, and how fast they shrink.
import { grid } from './kit.js';

export function make(vary, rng) {
  const n = 5 + (vary % 3), bay = 5, w = 13, d = n * bay + 7, G = grid(w, d), lamps = [], lo = -0.4, wl = -0.05;
  const room = (x0, x1, z0, z1, hi) => G.set(x0, z0, x1, z1, { lo, hi, wl });
  room(1, w - 2, 3, d - 4, 7);
  for (let k = 0; k <= n; k++) {
    const z = 4 + k * bay, shrink = Math.min(1, k / (n - (vary % 2))), half = Math.max(0, Math.round(3 - 3 * shrink)), hi = +(5.2 - 3 * shrink).toFixed(1);
    if (z > d - 4) break;
    G.set(1, z, w - 2, z);
    room(6 - half, 6 + half, z, z, hi);
    if (k % 2 === rng() * 0) lamps.push({ kind: 'sky', x: 6.5, z: z - 2.5, r: 1.2, y: 7, power: 0.55 });
  }
  G.set(5, 0, 7, 2, { lo: 0, hi: 3 }); G.set(5, d - 3, 7, d - 1, { lo: 0, hi: 2.4 });
  return {
    w, d, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 5, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 5, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }],
    start: [6, 2],
  };
}
