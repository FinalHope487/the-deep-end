// STAGE 1, the terrain
// pictures/pool21: a dark pool under great blocks of ceiling hung at different heights, small round lights, rails at the
// steps down. vary: the blocks and where the lights are.
import { grid, duct } from './kit.js';

export function make(vary, rng) {
  const w = 18, d = 20 + (vary % 3) * 4, G = grid(w, d), lamps = [], columns = [];
  for (let z = 1; z < d - 1; z += 4) for (let x = 1; x < w - 1; x += 4) {
    const hi = [3.2, 3.6, 4.4, 5.6][Math.floor(rng() * 4)], water = z > 3 && z < d - 5;
    for (let b = z; b < Math.min(z + 4, d - 1); b++) for (let a = x; a < Math.min(x + 4, w - 1); a++) {
      const dry = a >= w - 5 || !water;
      G.set(a, b, a, b, dry ? { lo: 0, hi } : { lo: a === w - 6 ? -0.4 : -0.8, hi, wl: -0.1 });
    }
    if (rng() < 0.55) lamps.push({ kind: 'panel', x: x + 2.2, z: Math.min(z + 2.2, d - 2), r: 0.3, y: hi, power: 0.5 });
  }
  for (const [x, z] of [[3, 9], [7, d - 8]]) columns.push({ x, z, hx: 1, y0: -0.8, y1: 6, kind: 'square' });
  G.set(8, 0, 10, 0, { lo: 0, hi: 2.4 }); G.set(14, d - 1, 16, d - 1, { lo: 0, hi: 2.8 });
  return {
    w, d, columns, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 14, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 8, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }],
    start: [15, d - 3],
    args: { x: w - 5, z: [8, 12] },
  };
}

export function dress(put, { x, z }, KIND) {
  for (const u of z) duct(put, [[x + 0.7, 0, u], [x + 0.55, 0.85, u], [x + 0.1, 0.95, u], [x - 0.6, 0.45, u], [x - 0.75, -0.6, u]], 0.04, KIND.trim);
}
