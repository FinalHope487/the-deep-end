import { grid, recipe } from './grid.js';

// The stairs start on the low promenade, one step above the basin bottom.
// Upper galleries are solid, as the workbench has one walkable height per cell.
export function levels(seed) {
  const { layout, pick } = recipe('levels', seed);
  const w = 22 + layout, d = 26, g = grid(w, d), objects = [];
  const floor = (x, z, width, depth, digit) => g.rect(x, z, width, depth, digit, g.floor);
  floor(1, 1, w - 2, d - 2, '1');
  const deck = (...box) => floor(...box, '9');
  const pool = (...box) => floor(...box, '0');
  const flight = (x, z, dir) => {
    const wide = dir === 'E' || dir === 'W';
    objects.push({ type: 'stairs', x: [x, x + (wide ? 11 : 1)], z: [z, z + (wide ? 1 : 11)], dir, from: 0.3, to: 2.7, steps: 12 });
  };
  const rail = (from, to) => objects.push({ type: 'railing', from, to, height: 0.95, thickness: 0.055, postSpacing: 1.5 });
  const sky = (x, z, width, depth, round = false) => objects.push({
    type: 'surfaceOpening', surface: 'ceiling', x: [x, x + width - 1], z: [z, z + depth - 1], round,
  });
  const view = (name, pos, look) => objects.push({ type: 'camera', name, pos, look });
  const pier = (x, z) => objects.push({ type: 'column', center: [x, z], shape: 'funnel', baseSize: 1.2, topSize: 3.8, height: 7, flare: 2 });
  objects.push({ type: 'sun', dir: [0.36, -1, 0.24] });
  if (layout === 1) {
    // Balcony on two sides and one long stair beside the water.
    deck(1, 1, w - 2, 5); deck(1, 6, 4, 19);
    const width = pick(12, 14);
    flight(5, 6, 'N'); pool(7, 6, width, pick(14, 16));
    rail([7.3, 5.8], [7 + width, 5.8]); rail([4.8, 6.2], [4.8, 19]);
    sky(8, 7, 7, 7, true); pier(17, 17);
    view('main', [7.5, 4.3, 2.3], [13, 0.9, 13]);
    view('lower', [8, 1.9, 23], [5, 3, 5]);
  } else if (layout === 2) {
    // A high walk between two basins with a second route back up.
    const half = pick(1, 2), length = pick(13, 16);
    deck(1, 1, w - 2, 4); deck(12 - half, 5, half * 2, length);
    pool(5, 5, 7 - half, length); pool(12 + half, 5, 7 - half, length);
    flight(3, 5, 'N'); flight(19, 5, 'N');
    for (const x of [12.15 - half, 11.85 + half]) rail([x, 5.2], [x, 4.7 + length]);
    sky(6, 7, 3, 11); sky(15, 7, 3, 11);
    view('main', [12, 4.3, 16], [12, 2.1, 4]);
    view('lower', [12, 1.9, 23], [14, 2.6, 6]);
  } else if (layout === 3) {
    // Start below a high side terrace. Two transverse flights close a loop.
    deck(17, 1, 7, 24); flight(5, 3, 'E'); flight(5, 20, 'E');
    const shore = pick(4, 7);
    pool(shore, 5, 17 - shore, 15); pier(9, 9); pier(9, 16);
    sky(11, 6, 5, 7); sky(16, 15, 4, 4, true);
    rail([17.2, 5.2], [17.2, 19.8]);
    view('main', [2.5, 1.9, 5.5], [16, 2, 13]);
    view('upper', [20, 4.3, 13], [6, 0.3, 12]);
  } else {
    // Follow a narrow inlet to the end of the elevated diving terrace.
    const left = pick(8, 11), right = pick(15, 17);
    deck(1, 20, w - 2, 5); deck(left, 8, right - left, 12);
    pool(5, 4, 16, 4); pool(5, 8, left - 5, 12); pool(right, 8, 21 - right, 12);
    flight(21, 8, 'S'); sky(9, 3, 8, 8, true);
    for (const x of [left + 0.2, right - 0.2]) rail([x, 8.2], [x, 19.8]);
    view('main', [18.5, 4.3, 22], [12, 2, 9]);
    view('lower', [12, 1.9, 2.5], [13, 2.7, 12]);
    view('tip', [13, 4.3, 9], [13, 0.3, 4]);
  }
  return { id: `trial-levels-${seed}`, format: 2, unit: 1, ceiling: 7, waterLevel: 0.25, floorStep: 0.3,
    grids: { plan: g.rows(), floor: g.rows(g.floor) }, objects };
}
