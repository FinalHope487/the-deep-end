// STAGE 1, the terrain
// pictures/pool18: an aisle of water going down step by step between tall wall fins, a dark square opening at the end.
// vary: how many steps, how close the fins.
import { grid } from './kit.js';

export function make(vary, rng) {
  const falls = 3 + (vary % 3), run = 5, pitch = rng() < 0.5 ? 3 : 4, w = 13, len = falls * run, d = len + 8, tall = 8, G = grid(w, d), columns = [], lamps = [];
  G.set(1, 1, w - 2, 3, { lo: 0, hi: tall });
  for (let k = 0; k < falls; k++) { const lo = +(-0.4 * (k + 1)).toFixed(1); G.set(1, 4 + k * run, w - 2, 3 + (k + 1) * run, { lo, hi: tall, wl: +(lo + 0.28).toFixed(2) }); }
  const bottom = +(-0.4 * falls).toFixed(1);
  G.set(1, len + 4, w - 2, d - 2, { lo: bottom, hi: tall, wl: +(bottom + 0.28).toFixed(2) });
  G.set(5, d - 1, 7, d - 1, { lo: bottom, hi: +(bottom + 2.2).toFixed(1) }); G.set(5, 0, 7, 0, { lo: 0, hi: 2.8 });
  for (let z = 4; z < d - 3; z += pitch) for (const x of [3, w - 3]) columns.push({ x, z: z + 0.5, hx: 0.9, hz: 0.45, y0: bottom, y1: tall, kind: 'pier' });
  for (let z = 4; z < d - 2; z += 7) lamps.push({ kind: 'sky', x: 6.5, z, r: 1.3, y: tall, power: 0.9 });
  return {
    w, d, columns, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 5, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 5, z: d - 1, dx: 0, dz: 1, y: bottom, wide: 3 }],
    start: [6, 2],
  };
}
