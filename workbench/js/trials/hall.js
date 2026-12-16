import { grid, recipe } from './grid.js';

// Basin rectangles are carved out of a single, walkable tile deck.
// Columns, light wells and the first view follow the chosen layout.
export function hall(seed) {
  const { layout, pick } = recipe('hall', seed);
  const w = 28, d = 34, g = grid(w, d), ceiling = [0, 6, 8, 6.5, 7][layout];
  g.rect(0, 0, w, d, '1', g.floor);
  const basin = (...box) => g.rect(...box, '0', g.floor);
  const objects = [];
  const column = (x, z, size, flare = 0) => objects.push({ type: 'column', center: [x, z],
    shape: flare ? 'funnel' : 'round', baseSize: size, topSize: size + flare, height: ceiling, ...(flare ? { flare: 2.2 } : {}) });
  const sky = (x, z, width, depth, round = false) => objects.push({ type: 'surfaceOpening',
    surface: 'ceiling', x: [x, x + width - 1], z: [z, z + depth - 1], round });
  const view = (name, x, z, look) => objects.push({ type: 'camera', name, pos: [x, 1.9, z], look });

  if (layout === 1) {
    const edge = pick(20, 25), start = pick(5, 7);
    basin(3, start, edge - 3, 30 - start);
    const count = pick(2, 4);
    for (let i = 0; i < count; i++) column(7, start + 3 + i * (24 - start) / (count - 1), 1.2);
    g.rect(w - 1, 5, 1, 23, '=');
    objects.push({ type: 'opening', wall: 'E', from: 5, to: 28, sill: 2.1, head: 5.7 },
      { type: 'sun', dir: [-1, -0.24, 0.28] });
    view('main', 3, 3, [14, 1.5, 18]);
  } else if (layout === 2) {
    const width = pick(9, 11);
    for (const x of [2, w - width - 2]) {
      basin(x, 6, width, 25);
      sky(x + 2, 8, width - 4, 18);
      for (const z of [8, 17, 26]) column(x + 1, z, 1.2);
    }
    objects.push({ type: 'sun', dir: [0.42, -1, 0.28] });
    view('main', 14, 5, [14, 1.6, 23]);
  } else if (layout === 3) {
    const corner = pick(17, 21);
    basin(2, 5, 13, 26); basin(15, corner, 11, 31 - corner);
    g.rect(18, 1, 9, Math.min(14, corner - pick(4, 7)), '#');
    for (const [x, z] of [[6, 10], [6, 23], [22, 25]]) column(x, z, 1.5, 3.5);
    sky(9, 15, 10, 10, true);
    objects.push({ type: 'sun', dir: [-0.42, -1, 0.3] });
    view('main', 16.5, 6, [12, 2.1, 21]);
  } else {
    basin(2, 3, pick(11, 16), pick(12, 14)); basin(12, 18, 14, 13);
    g.rect(1, 21, 8, 12, '#'); g.rect(19, 1, 8, 13, '#');
    for (const [x, z] of [[6, 7], [10, 13], [16, 23], [22, 27]]) column(x, z, 1.35);
    sky(3, 10, 5, 5, true); sky(18, 19, 6, 6, true);
    objects.push({ type: 'sun', dir: [0.6, -1, 0.2] });
    view('main', 2.5, 18.5, [15, 1.5, 16]);
  }
  view('far', 24, 32, [11, 1.4, 14]);
  return { id: `trial-hall-${seed}`, format: 2, unit: 1, ceiling, waterLevel: 0.25, floorStep: 0.3,
    grids: { plan: g.rows(), floor: g.rows(g.floor) }, objects };
}
