// STAGE 1, the terrain
// pictures/pool13: a long blue pool between broad steps and ledges, square lights let into the ceiling, coffers along one
// side, a narrow dark door at the end. vary: the length, and which side steps.
import { grid, panel } from './kit.js';

export function make(vary, rng) {
  const len = 18 + (vary % 3) * 4, w = 15, d = len + 6, tall = 6, flip = vary % 2 === 1, G = grid(w, d), lamps = [], beams = [];
  const X = (x0, x1) => (flip ? [w - 1 - x1, w - 1 - x0] : [x0, x1]), set = (x0, z0, x1, z1, ...s) => { const [a, b] = X(x0, x1); G.set(a, z0, b, z1, ...s); };
  set(1, 1, 13, d - 2, { lo: 0, hi: tall });
  set(5, 3, 10, len, { lo: -1.6, hi: tall, wl: -0.12 });
  set(5, 3, 5, len, { lo: -0.4, hi: tall, wl: -0.12 }); set(10, 3, 10, len, { lo: -0.4, hi: tall, wl: -0.12 }); set(5, len - 1, 10, len, { lo: -0.4, hi: tall, wl: -0.12 }); set(6, len - 2, 9, len - 2, { lo: -0.8, hi: tall, wl: -0.12 });
  set(1, 1, 2, len - 4, { lo: 0.4, hi: tall }); set(1, 1, 1, len - 6, { lo: 0.8, hi: tall });
  for (let z = 4; z < d - 4; z += 5) lamps.push({ kind: 'panel', x: flip ? w - 6.5 : 6.5, z: z + 0.5, r: 1.2, y: tall, power: 1 });
  for (let z = 3; z < len; z += 3) beams.push(z);
  set(7, 0, 8, 0, { lo: 0, hi: 2.4 }); set(11, d - 1, 13, d - 1, { lo: 0, hi: 2.8 });
  lamps.push({ kind: 'sky', x: flip ? w - 8 : 8, z: d / 2, r: 1.8, y: tall, power: 1 });
  const gx = (x0, x1) => X(x0, x1)[0];
  return {
    w, d, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: gx(7, 8), z: 0, dx: 0, dz: -1, y: 0, wide: 2 }, { x: gx(11, 13), z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }],
    start: [gx(12, 12), d - 3],
    args: { x0: flip ? 1.02 : w - 4, x1: flip ? 4 : w - 1.02, tall, beams },
  };
}

export function dress(put, { x0, x1, tall, beams }, KIND) {
  for (const z of beams) {
    const lo = tall - 0.7;
    panel(put, [[x0, lo, z], [x1, lo, z], [x1, lo, z + 1.4], [x0, lo, z + 1.4]], KIND.ceiling);
    for (const u of [z, z + 1.4]) panel(put, [[x0, lo, u], [x1, lo, u], [x1, tall - 0.02, u], [x0, tall - 0.02, u]], KIND.wall);
  }
}
