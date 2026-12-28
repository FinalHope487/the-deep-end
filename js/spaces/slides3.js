// STAGE 1, the terrain
// POOLS: a tall white hall, and three open chutes side by side, red, ochre and blue, coming down into deep water.
// vary: how high they start and how far out they reach. (They are to look at: riding them needs the mesh to know open chutes.)
import { grid, duct } from './kit.js';

const TINTS = [[0.62, 0.045, 0.035], [0.86, 0.5, 0.05], [0.035, 0.3, 0.46]];

export function make(vary, rng) {
  const w = 20, d = 24, high = 4.4 + 0.8 * (vary % 3), tall = high + 5.6, reach = 9 + rng() * 2, G = grid(w, d), windows = [], lamps = [];
  G.set(1, 1, w - 2, d - 2, { lo: 0, hi: tall });
  G.set(1, 6, w - 2, d - 3, { lo: -1.6, hi: tall, wl: -0.1 });
  G.set(1, 6, 3, d - 3, { lo: 0, hi: tall }); G.set(w - 4, 6, w - 2, d - 3, { lo: 0, hi: tall });
  G.set(4, 1, w - 5, 5, { lo: 0, hi: +(high - 0.4).toFixed(1) }, { lo: high, hi: tall });   // the platform they leave from, open under it
  for (let n = 1; n * 0.4 < high - 0.01; n++) G.set(1, 5 + Math.ceil(high / 0.4) - n, 3, 5 + Math.ceil(high / 0.4) - n, { lo: +(n * 0.4).toFixed(1), hi: tall, k: 3 });
  G.set(1, 1, 3, 5, { lo: high, hi: tall });
  const chutes = TINTS.map((tint, i) => {
    const x = 6.5 + i * 3.5, pts = [];
    for (let k = 0; k <= 24; k++) { const u = k / 24, e = u * u * (3 - 2 * u); pts.push([+(x + Math.sin(u * Math.PI * (i - 1 || 1.6)) * 0.9).toFixed(2), +(high + 0.3 - e * (high - 0.15)).toFixed(2), +(5.6 + u * reach).toFixed(2)]); }
    return { pts, tint };
  });
  for (let z = 4; z < d - 2; z += 4) for (const [x, dx] of [[1, 1], [w - 2, -1]]) if (z > 11) windows.push({ x, z, dx, dz: 0, y0: 1.2, y1: tall - 3, wide: 1.2, shape: 'capsule' });
  for (const x of [6, 14]) for (let z = 6; z < d - 2; z += 7) lamps.push({ kind: 'sky', x, z, r: 1.4, y: tall, power: 1 });
  G.set(8, 0, 10, 0, { lo: 0, hi: 2.8 }); G.set(8, d - 1, 10, d - 1, { lo: 0, hi: 2.8 });
  G.set(1, d - 2, w - 2, d - 2, { lo: 0, hi: tall });
  return {
    w, d, windows, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 8, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 8, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }],
    start: [9, d - 3],
    args: { chutes },
  };
}

export function dress(put, { chutes }, KIND) {
  for (const { pts, tint } of chutes) duct(put, pts, 0.62, KIND.slide, [...tint, 0], Math.PI * 0.55);
}
