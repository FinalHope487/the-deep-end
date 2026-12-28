// STAGE 1, the terrain
// POOLS: a round tunnel wound with a spiral band, a bright room at the far end.
// vary: how long, how tight the winding, and the colour of the band.
import { grid, duct } from './kit.js';

const TINTS = [[0.035, 0.3, 0.3], [0.62, 0.045, 0.035], [0.035, 0.2, 0.46]];
const CY = 1.1, R = 2.45;

export function make(vary) {
  const len = 20 + (vary % 3) * 6, w = 11, d = len + 10, G = grid(w, d);
  G.set(3, 3, 7, len + 2, { lo: 0, hi: 3.6 });
  G.set(2, len + 3, 8, d - 2, { lo: 0, hi: 5.2 });
  G.set(4, 0, 6, 2, { lo: 0, hi: 2.8 }); G.set(4, d - 1, 6, d - 1, { lo: 0, hi: 2.8 });
  return {
    w, d,
    lamps: [{ kind: 'sky', x: 5.5, z: len + 6, r: 2.4, y: 5.2, power: 1 }, ...[0.3, 0.7].map((u) => ({ kind: 'panel', x: 5.5, z: 3 + Math.round(len * u), r: 0.5, y: 3.6, power: 0.5 }))],
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 4, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 4, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }],
    start: [5, 4],
    args: { z0: 3, z1: len + 3, turns: 0.16 + 0.05 * (vary % 2), tint: TINTS[vary % 3] },
  };
}

export function dress(put, { z0, z1, turns, tint }, KIND) {
  const N = 48, open = Math.acos(CY / R), a0 = open, a1 = Math.PI * 2 - open;   // (from the floor round to the floor; 0 is straight down)
  const p = (a, z) => [[5.5 - Math.sin(a) * (R - 0.02), CY - Math.cos(a) * (R - 0.02), z], [Math.sin(a), Math.cos(a), 0]];
  // three starts of a helix: a stripe's edges slant, so it is drawn along them and not in squares
  const period = 1 / (3 * turns), lean = (j) => (j / N) / turns, clamp = (z) => Math.min(z1, Math.max(z0, z));
  for (let j = 0; j < N; j++) {
    const a = a0 + ((a1 - a0) * j) / N, b = a0 + ((a1 - a0) * (j + 1)) / N;
    for (let m = Math.floor((z0 + lean(0)) / period) - 1; m * period - lean(j + 1) < z1; m++) for (const [from, to, band] of [[0, 0.36, true], [0.36, 1, false]]) {
      const za = [clamp((m + from) * period - lean(j)), clamp((m + to) * period - lean(j))], zb = [clamp((m + from) * period - lean(j + 1)), clamp((m + to) * period - lean(j + 1))];
      if (za[0] === za[1] && zb[0] === zb[1]) continue;
      const q = [p(a, za[0]), p(b, zb[0]), p(b, zb[1]), p(a, za[1])];
      put(q.map((c) => c[0]), q.map((c) => c[1]), [[za[0], a * R], [zb[0], b * R], [zb[1], b * R], [za[1], a * R]], band ? KIND.slide : KIND.wall, undefined, band ? [...tint, 0] : undefined);
    }
  }
  // the rings at both ends, out to the square of the passage
  for (const z of [z0 + 0.01, z1 - 0.01]) for (let j = 0; j < N; j++) {
    const a = a0 + ((a1 - a0) * j) / N, b = a0 + ((a1 - a0) * (j + 1)) / N, out = (t) => { const x = -Math.sin(t), y = -Math.cos(t), k = Math.min(Math.abs(x) > 1e-3 ? 2.5 / Math.abs(x) : 99, y > 1e-3 ? (3.6 - CY) / y : 99, y < -1e-3 ? CY / -y : 99); return [5.5 + x * Math.max(k, R), CY + y * Math.max(k, R), z]; };
    put([p(a, z)[0], p(b, z)[0], out(b), out(a)], [0, 0, z < z1 - 1 ? -1 : 1], [[0, a], [0, b], [1, b], [1, a]], KIND.round);
  }
  duct(put, [[5.5, CY, z1 - 0.12], [5.5, CY, z1]], 0.001, KIND.trim);
}
