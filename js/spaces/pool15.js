// STAGE 1, the terrain
// pictures/pool15: tall thin walls one behind another, their openings never in line, ankle-deep water. vary: how many, how
// far apart. (The picture's pink evening light is not something the world's lamps have.)
import { grid } from './kit.js';

export function make(vary, rng) {
  const n = 3 + (vary % 3), gap = 4 + (vary % 2), w = 18, d = n * gap + 7, tall = 5.6, G = grid(w, d), lamps = [], windows = [];
  const water = (hi) => ({ lo: -0.4, hi, wl: -0.12 });
  G.set(1, 1, w - 2, d - 2, water(tall));
  let last = 2;
  for (let k = 0; k < n; k++) {
    const z = 4 + k * gap;
    G.set(1, z, w - 2, z);
    let x = 2 + Math.floor(rng() * 4);
    if (Math.abs(x - last) < 3) x = last > 5 ? 2 : last + 5;
    last = x;
    G.set(x, z, x + 2, z, water(4.2)); G.set(x + 7, z, x + 8 + (k % 2), z, water(3.4));
    lamps.push({ kind: 'sky', x: 9, z: z + gap / 2, r: 1.4, y: tall, power: 1 });
  }
  for (let z = 2; z < d - 2; z += gap) windows.push({ x: w - 2, z, dx: -1, dz: 0, y0: 0.6, y1: 4.2, wide: 1.6, shape: 'sash' });
  G.set(8, 0, 10, 0, { lo: 0, hi: 2.8 }); G.set(8, d - 1, 10, d - 1, { lo: 0, hi: 2.8 });
  return {
    w, d, lamps, windows,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 8, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 8, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }],
    start: [9, d - 3],
  };
}
