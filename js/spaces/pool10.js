// STAGE 1, the terrain
// pictures/pool10: a water hall whose one wall folds over into a slanting ceiling, with low slant-sided openings along its
// foot. vary: how far it leans, how many openings.
import { grid, panel } from './kit.js';

export function make(vary, rng) {
  const bays = 4 + (vary % 3), w = 16, d = bays * 5 + 4, tall = 6.4, spring = 2.4, lean = 4 + rng() * 2, G = grid(w, d), lamps = [], mouths = [];
  const water = (hi) => ({ lo: -0.4, hi, wl: -0.06 });
  G.set(4, 1, w - 2, d - 2, water(tall));
  for (let k = 0; k < bays; k++) { const z = 3 + k * 5; G.set(1, z, 3, z + 1, water(2)); mouths.push(z); lamps.push({ kind: 'panel', x: w - 3, z: z + 2, r: 0.9, y: tall, power: 1 }); }
  G.set(8, 0, 10, 0, { lo: 0, hi: 2.8 }); G.set(8, d - 1, 10, d - 1, { lo: 0, hi: 2.8 });
  for (let z = 4; z < d - 3; z += 6) lamps.push({ kind: 'sky', x: w - 4.5, z, r: 1.5, y: tall, power: 1 });
  return {
    w, d, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 8, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 8, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }],
    start: [11, 3],
    args: { x: 4, z0: 1, z1: d - 1, spring, tall, lean, mouths },
  };
}

export function dress(put, { x, z0, z1, spring, tall, lean, mouths }, KIND) {
  const a = x + 0.01, b = x + lean;
  panel(put, [[a, spring, z0], [a, spring, z1], [b, tall - 0.02, z1], [b, tall - 0.02, z0]], KIND.wall);
  for (const z of [z0 + 0.02, z1 - 0.02]) panel(put, [[a, spring, z], [b, tall - 0.02, z], [a, tall - 0.02, z], [a, spring + 0.01, z]], KIND.wall);
  // the far side of each opening leans
  for (const z of mouths) panel(put, [[x - 0.02, -0.4, z + 2 - 0.01], [x - 0.02, 2, z + 2 - 0.01], [x - 0.9, 2, z + 2 - 0.01], [x - 0.02, -0.39, z + 2 - 0.02]], KIND.wall);
}
