// POOLS: a white deck with round openings, railed, looking down into a flooded storey under it.
// vary: how many openings, how wide, and where.
import { grid } from './kit.js';

export function make(vary, rng) {
  const w = 26, d = 26, G = grid(w, d), want = 2 + (vary % 3), holes = [], columns = [], lamps = [];
  const deep = -4.8, water = -3.9, high = 4.4;
  const under = { lo: deep, hi: -0.4, wl: water };
  for (let t = 0; holes.length < want && t < 200; t++) {
    const r = 2.4 + rng() * (want > 3 ? 1 : 2), x = 4 + r + rng() * (w - 8 - 2 * r), z = 4 + r + rng() * (d - 8 - 2 * r);
    if (holes.every((h) => Math.hypot(h.x - x, h.z - z) > h.r + r + 2.2)) holes.push({ x: Math.round(x), z: Math.round(z), r: Math.round(r * 2) / 2 });
  }
  G.set(1, 1, w - 2, d - 2, under, { lo: 0, hi: high });
  for (const h of holes) for (let z = 0; z < d; z++) for (let x = 0; x < w; x++) if (Math.hypot(x + 0.5 - h.x, z + 0.5 - h.z) < h.r) G.set(x, z, x, z, { lo: deep, hi: high, wl: water });
  G.set(11, 0, 13, 0, { lo: 0, hi: 2.8 }); G.set(11, d - 1, 13, d - 1, { lo: 0, hi: 2.8 });
  const open = (x, z) => holes.some((h) => Math.hypot(x - h.x, z - h.z) < h.r + 1.2);
  for (let z = 5; z < d - 3; z += 6) for (let x = 5; x < w - 3; x += 6) if (!open(x + 0.5, z + 0.5)) columns.push({ x: x + 0.5, z: z + 0.5, r: 0.4, y0: deep, y1: -0.4, kind: 'round' });
  for (let z = 4; z < d; z += 6) for (let x = 4; x < w; x += 6) lamps.push({ kind: 'panel', x, z, r: 1.1, y: high, power: 1 });
  for (const h of holes) lamps.push({ kind: 'panel', x: h.x, z: h.z + h.r + 1.5, r: 0.7, y: -0.4, power: 0.8 });
  return {
    w, d, columns, lamps,
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 11, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }, { x: 11, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }],
    start: [12, 2],
  };
}
