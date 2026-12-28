// STAGE 1, the terrain
// pictures/pool4: thin square columns to the ceiling standing in clear water, a stair rising out of it beside a slanting
// parapet, a low dark opening behind. vary: how many columns, how high the stair climbs.
import { grid, panel } from './kit.js';

export function make(vary, rng) {
  const w = 18, d = 20, tall = 6, up = 2 + 0.4 * (vary % 3), steps = Math.round(up / 0.4), G = grid(w, d), columns = [];
  G.set(1, 1, w - 2, d - 2, { lo: -0.4, hi: tall, wl: -0.08 });
  G.set(1, d - 3, w - 2, d - 2, { lo: 0, hi: tall });
  // the stair, going away to the north, and the landing it reaches
  for (let n = 1; n <= steps; n++) G.set(10, 13 - n, 13, 13 - n, { lo: +(n * 0.4 - 0.4).toFixed(1), hi: tall, k: 3 });
  G.set(10, 4, 16, 12 - steps, { lo: up - 0.4, hi: tall });
  G.set(14, 4, 16, 13, { lo: up - 0.4, hi: tall, k: 1 });
  // the dark at the back
  G.set(3, 0, 8, 0, { lo: -0.4, hi: 2, wl: -0.08 });
  const rows = 3 + (vary % 2);
  for (let i = 0; i < rows; i++) { const z = 4 + i * (11 / rows) + rng(); columns.push({ x: 4.5, z, hx: 0.42, y0: -0.4, y1: tall, kind: 'square' }); if (i % 2 === 0) columns.push({ x: 7, z: z - 1.6, hx: 0.3, y0: -0.4, y1: tall, kind: 'square' }); }
  columns.push({ x: 2.2, z: 13, hx: 0.8, y0: -0.4, y1: tall, kind: 'square' });
  const windows = [];
  for (let z = 3; z < d - 4; z += 3) windows.push({ x: 1, z, dx: 1, dz: 0, y0: 1, y1: 5, wide: 1.2, shape: 'capsule' });
  G.set(14, d - 1, 16, d - 1, { lo: 0, hi: 2.8 }); G.set(1, d - 1, 2, d - 1, { lo: 0, hi: 2.8 });
  return {
    w, d, columns, windows,
    lamps: [...[[5, 16], [12, 16], [7, 9], [8, 3]].map(([x, z]) => ({ kind: 'sky', x, z, r: 1.6, y: tall, power: 1 })), { kind: 'panel', x: 13, z: 6, r: 0.9, y: tall, power: 0.8 }],
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 14, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 1, z: d - 1, dx: 0, dz: 1, y: 0, wide: 2 }],
    start: [8, d - 3],
    args: { x: 10, z0: 12, z1: 12 - steps, up: up - 0.4 },
  };
}

export function dress(put, { x, z0, z1, up }, KIND) {
  // the parapet: a slanting wall up the open side of the stair, with a rounded end at its foot
  const h = 0.75, a = x + 0.02, b = x + 0.22;
  for (const u of [a, b]) panel(put, [[u, -0.4, z0 + 0.5], [u, -0.4, z1], [u, up + h, z1], [u, h, z0 + 0.5]], KIND.wall);
  panel(put, [[a, h, z0 + 0.5], [b, h, z0 + 0.5], [b, up + h, z1], [a, up + h, z1]], KIND.round);
  panel(put, [[a, -0.4, z0 + 0.5], [b, -0.4, z0 + 0.5], [b, h, z0 + 0.5], [a, h, z0 + 0.5]], KIND.round);
}
