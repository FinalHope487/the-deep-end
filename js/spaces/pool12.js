// STAGE 1, the terrain
// pictures/pool12: thick green-tiled walls with round ends, round-headed openings, a tiled walk turning through black
// water, one red lamp far off. vary: how the walls stand. (The picture's turquoise is the world's dark green band tile.)
import { grid, panel, roundHead } from './kit.js';

export function make(vary, rng) {
  const w = 16, d = 20 + (vary % 3) * 3, tall = 5.2, G = grid(w, d), columns = [], walls = [], heads = [], water = { lo: -0.4, hi: tall, wl: -0.08 };
  G.set(1, 1, w - 2, d - 2, water);
  G.set(5, d - 7, 8, d - 2, { lo: 0, hi: tall }); G.set(5, 7, 10, d - 8, { lo: 0, hi: tall }); G.set(8, 1, 10, 6, { lo: 0, hi: tall });
  // walls across, each with its opening
  const rows = [7, d - 8];
  for (const [i, z] of rows.entries()) {
    const gap = i ? 5 + (vary % 2) : 7;
    G.set(1, z, w - 2, z);
    for (const x of [gap, gap - 4 - Math.round(rng())]) { if (x < 1) continue; G.set(x, z, x + 2, z, { ...(x === gap ? { lo: 0 } : water), hi: 3.6, ...(x === gap ? {} : {}) }); heads.push({ axis: 1, at: z + 0.5, mid: x + 1.5, half: 1.5, spring: 2.1 }); }
    walls.push({ z, open: heads.filter((h) => h.at === z + 0.5).map((h) => [h.mid - 1.5, h.mid + 1.5]).sort((p, q) => p[0] - q[0]) });
  }
  columns.push({ x: 3, z: d - 4, r: 1.1, y0: -0.4, y1: tall, kind: 'round' }, { x: 13, z: d - 5, r: 0.8, y0: -0.4, y1: tall, kind: 'round' });
  G.set(5, d - 1, 7, d - 1, { lo: 0, hi: 2.8 }); G.set(8, 0, 10, 0, { lo: 0, hi: 2.8 });
  return {
    w, d, columns,
    lamps: [{ kind: 'panel', x: 6.5, z: d - 4, r: 0.6, y: tall, power: 0.5 }, { kind: 'panel', x: 8, z: 12, r: 0.6, y: tall, power: 0.35 }],
    spans: (x, z) => G.at(x, z),
    gates: [{ x: 5, z: d - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: 8, z: 0, dx: 0, dz: -1, y: 0, wide: 3 }],
    start: [6, d - 3],
    args: { heads, walls, d, w, tall },
  };
}

// (a wall given this is the green mosaic all over, as the band at a pool's edge is)
const MOSAIC = [0, 2, 0, 0];

export function dress(put, { heads, walls, d, w, tall }, KIND) {
  for (const h of heads) roundHead(put, KIND, h);
  // the walls across are tiled green, both faces, round their openings
  const tile = (x0, x1, y0, z) => { if (x1 > x0) panel(put, [[x0, y0, z], [x1, y0, z], [x1, tall - 0.02, z], [x0, tall - 0.02, z]], KIND.wall, MOSAIC); };
  for (const { z, open } of walls) for (const face of [z - 0.015, z + 1.015]) {
    let from = 1;
    for (const [a, b] of open) { tile(from, a, -0.4, face); tile(a, b, 3.6, face); from = b; }
    tile(from, w - 1, -0.4, face);
  }
  // green tile up the side walls, and a lamp that is red
  for (const x of [1.02, w - 1.02]) panel(put, [[x, -0.4, 1], [x, -0.4, d - 1], [x, tall - 0.6, d - 1], [x, tall - 0.6, 1]], KIND.wall, MOSAIC);
  panel(put, [[3.3, 2.2, 1.03], [3.55, 2.2, 1.03], [3.55, 2.38, 1.03], [3.3, 2.38, 1.03]], KIND.slide, [0.9, 0.04, 0.03, 0]);
}
