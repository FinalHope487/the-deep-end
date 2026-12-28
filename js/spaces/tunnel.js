// STAGE 1, the terrain
// POOLS: a vaulted walk with long capsule windows at even steps down both sides and a dark door at the end.
// vary: how long it is, how close the windows stand, and whether water runs down the middle.
import { grid, vault } from './kit.js';

export function make(vary, rng) {
  const len = 24 + (vary % 3) * 8, gap = rng() < 0.5 ? 3 : 4, channel = vary % 2 === 1, w = 9, d = len + 6;
  const G = grid(w, d), windows = [], foot = 2.4, rise = 2.2, hi = foot + rise;
  G.set(2, 3, 6, len + 2, { lo: 0, hi });
  if (channel) G.set(4, 5, 4, len, { lo: -0.4, hi, wl: -0.1 });
  G.set(3, 0, 5, 2, { lo: 0, hi: 3 });
  G.set(3, len + 3, 4, d - 1, { lo: 0, hi: 2.4 });   // the dark door
  for (let z = 5; z <= len; z += gap) for (const [x, dx] of [[2, 1], [6, -1]]) windows.push({ x, z, dx, dz: 0, y0: 0.55, y1: 2.35, wide: 0.8, shape: 'capsule' });
  return {
    w, d, windows,
    lamps: [{ kind: 'panel', x: 4.5, z: 1.5, r: 0.6, y: 3, power: 0.6 }],
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 3, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 3, z: d - 1, dx: 0, dz: 1, y: 0, wide: 2 }],
    start: [3, 4],
    args: { x0: 2, x1: 7, z0: 3, z1: len + 3, foot, rise },
  };
}

export function dress(put, args, KIND) { vault(put, KIND, args); }
