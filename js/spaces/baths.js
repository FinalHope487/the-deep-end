// STAGE 1, the terrain
// POOLS: a tall bath hall with two arcades one over the other along one side, arched windows across the water.
// A stair goes up to the first arcade. vary: how long the hall is, and how deep the pool.
import { grid } from './kit.js';

const TIERS = [[0, 3.2], [3.6, 6.8], [7.2, 10.4]];

export function make(vary, rng) {
  const bays = 5 + (vary % 3), w = 22, d = bays * 4 + 4, tall = 11.2, deep = rng() < 0.5 ? 1.2 : 1.6;
  const G = grid(w, d), columns = [], arches = [], windows = [], lamps = [], span = ([lo, hi]) => ({ lo, hi });
  G.set(5, 1, w - 2, d - 2, { lo: 0, hi: tall });
  G.set(1, 1, 4, d - 2, ...TIERS.map(span));
  G.set(9, 4, w - 5, d - 5, { lo: -deep, hi: tall, wl: -0.1 });
  for (let n = 1; n < 4; n++) G.set(9, 3 + n, w - 5, 3 + n, { lo: Math.max(-deep, -0.4 * n), hi: tall, wl: -0.1 });   // steps into the water
  // the stair: from 0.4 near the south end up to the first arcade
  for (let n = 1; n <= 9; n++) G.set(1, d - 2 - n, 2, d - 2 - n, { lo: +(n * 0.4).toFixed(1), hi: 6.8, k: 3 }, span(TIERS[2]));
  for (let k = 0; k <= bays; k++) {
    const z = 2 + k * 4;
    for (const [lo, hi] of TIERS) columns.push({ x: 5, z, hx: 0.45, y0: lo, y1: hi, kind: 'pier' });
    columns.push({ x: 5, z, hx: 0.45, y0: TIERS[2][1], y1: tall, kind: 'pier' });
    if (k === bays) break;
    for (const [lo, hi] of TIERS) arches.push({ x: 5, z: z + 2, axis: 0, half: 1.55, thick: 0.45, y: lo, top: hi });
    for (const [lo] of TIERS) windows.push({ x: 1, z: z + 1, dx: 1, dz: 0, y0: lo + 0.8, y1: lo + 2.4, wide: 0.8, shape: 'capsule' });
    windows.push({ x: w - 2, z: z + 1, dx: -1, dz: 0, y0: 1, y1: 6.5, wide: 1.5, shape: 'capsule' });
    if (k % 2 === 0) lamps.push({ kind: 'sky', x: 13, z: z + 2, r: 1.6, y: tall, power: 1 });
  }
  G.set(9, 0, 11, 0, { lo: 0, hi: 2.8 }); G.set(9, d - 1, 11, d - 1, { lo: 0, hi: 2.8 });
  return {
    w, d, columns, arches, windows, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 9, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 9, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }],
    start: [7, 2],
  };
}
