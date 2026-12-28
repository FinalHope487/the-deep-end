// STAGE 1, the terrain
// POOLS: a pool hall where three thick pipes come down the far wall and pour into the water.
// vary: how thick the pipes are, how high their mouths, and how many tiles stand between them.
import { grid, duct } from './kit.js';

export function make(vary, rng) {
  const gap = 4 + (vary % 3), w = 3 * gap + 6, d = 18, tall = 6.4 + (rng() < 0.5 ? 0 : 0.8), r = 0.5 + 0.1 * (vary % 2), mouth = 2 + rng() * 0.8;
  const G = grid(w, d), lamps = [], pipes = [];
  G.set(1, 1, w - 2, d - 2, { lo: 0, hi: tall });
  G.set(3, 1, w - 4, d - 6, { lo: -1.2, hi: tall, wl: -0.1 });
  for (let n = 1; n < 3; n++) G.set(3, d - 5 - n, w - 4, d - 5 - n, { lo: -0.4 * n, hi: tall, wl: -0.1 });
  for (let i = 0; i < 3; i++) pipes.push(3 + gap / 2 + i * gap);
  for (let z = 5; z < d - 2; z += 6) for (const x of [2, w - 2]) lamps.push({ kind: 'panel', x, z, r: 0.7, y: tall, power: 0.8 });
  lamps.push({ kind: 'sky', x: w / 2, z: 8, r: 2.2, y: tall, power: 1 });
  const mid = (w >> 1) - 1;
  G.set(mid, d - 1, mid + 2, d - 1, { lo: 0, hi: 2.8 }); G.set(1, 0, 2, 0, { lo: 0, hi: 2.8 });
  return {
    w, d, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: mid, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 1, z: 0, dx: 0, dz: -1, y: 0, wide: 2 }],
    start: [mid + 1, d - 3],
    args: { pipes, r, mouth, tall },
  };
}

export function dress(put, { pipes, r, mouth, tall }, KIND) {
  const z = 1 + r + 0.05, bend = 0.8;
  for (const x of pipes) {
    const line = [[x, tall - 0.02, z]], fall = [];
    for (let k = 0; k <= 8; k++) { const a = (Math.PI / 2) * (k / 8); line.push([x, mouth + bend - Math.sin(a) * bend, z + bend - Math.cos(a) * bend]); }
    line.push([x, mouth, z + bend + 0.35]);
    duct(put, line, r, KIND.trim);
    for (const k of [0, 1]) duct(put, [[x, mouth, z + bend + 0.2 + k * 0.01], [x, mouth, z + bend + 0.36]], r + 0.07 + k * 0.001, KIND.trim);
    // the water: thinner as it falls further out
    for (let k = 0; k <= 10; k++) { const t = k / 10; fall.push([x, mouth - t * t * (mouth + 0.1), z + bend + 0.36 + t * 1.1]); }
    duct(put, fall, r * 0.45, KIND.slide, [0.45, 0.6, 0.66, 0]);
  }
}
