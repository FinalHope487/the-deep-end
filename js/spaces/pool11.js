// STAGE 1, the terrain
// pictures/pool11: a square deep well in a white tiled floor, a stair with rails going down into the water, a raised ledge,
// a dark slot in the far wall. vary: how wide and how deep the well is.
import { grid, duct } from './kit.js';

export function make(vary, rng) {
  const side = 6 + (vary % 3), steps = 6 + (vary % 2) * 2, deep = -steps * 0.4, w = side + 6, d = side + 7, tall = 4.8 + (rng() < 0.5 ? 0 : 0.6), wl = -0.8, G = grid(w, d);
  G.set(1, 1, w - 2, d - 2, { lo: 0, hi: tall });
  G.set(3, 3, side + 2, side + 2, { lo: deep, hi: tall, wl });
  for (let n = 1; n < steps; n++) if (n <= side) G.set(3, 3 + side - n, 4, 3 + side - n, { lo: +(deep + n * 0.4).toFixed(1), hi: tall, wl, k: 3 });
  for (let n = 1; n <= side; n++) { const lo = +Math.min(0, deep + n * 0.4).toFixed(1); G.set(3, side + 3 - n, 4, side + 3 - n, { lo, hi: tall, ...(lo < wl ? { wl } : {}), k: 3 }); }
  // the dark slot in the far wall, and the opening under the water
  G.set(5, 0, side, 0, { lo: 0.8, hi: 1.2 }); G.set(side + 3, side - 1, side + 3, side, { lo: deep + 0.4, hi: deep + 1.6, wl: deep + 1.6 });
  // the ledge before the well
  G.set(3, side + 3, side + 2, side + 3, { lo: 0.4, hi: tall });
  G.set(1, d - 1, 3, d - 1, { lo: 0, hi: 2.8 }); G.set(w - 1, 2, w - 1, 4, { lo: 0, hi: 2.8 });
  return {
    w, d,
    lamps: [{ kind: 'sky', x: 3 + side / 2, z: 3 + side / 2, r: 1.8, y: tall, power: 1 }, { kind: 'panel', x: 2, z: d - 2.5, r: 0.7, y: tall, power: 1 }, { kind: 'panel', x: w - 2.5, z: d - 2.5, r: 0.7, y: tall, power: 1 }],
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 1, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: w - 1, z: 2, dx: 1, dz: 0, y: 0, wide: 3 }],
    start: [w - 3, d - 2],
    args: { x: 5, top: 3, foot: 3 + side, deep: Math.max(deep, -side * 0.4) },
  };
}

export function dress(put, { x, top, foot, deep }, KIND) {
  for (const u of [3.08, x - 0.08]) {
    const run = foot - top, at = (t) => [u, deep * (1 - t) + 0.95, foot - run * t];
    duct(put, [at(0.05), at(0.5), at(0.98), [u, 0.95, top - 0.3]], 0.04, KIND.trim);
    for (const t of [0.15, 0.55, 0.95]) duct(put, [[u, deep * (1 - t), foot - run * t], [u, deep * (1 - t) + 0.95, foot - run * t]], 0.03, KIND.trim);
  }
}
