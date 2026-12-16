import { grid, recipe } from './grid.js';

// Long walls carve passages out of the same continuous floor. The gaps beside
// them stay open so the player can circle back without using the arch again.
export function flow(seed) {
  const { layout, pick } = recipe('flow', seed);
  const w = 36 + 2 * layout, d = 42 + 2 * layout;
  const g = grid(w, d), ceiling = 4.8;
  g.rect(0, 0, w, d, '2', g.floor);
  const objects = [{ type: 'sun', dir: [0.5, -1, 0.28] }];
  const pool = (...box) => g.rect(...box, '0', g.floor);
  const pier = (x, z) => g.rect(x, z, 3, 3, '#');
  const sky = (x, z, width, depth, round = false) => objects.push({ type: 'surfaceOpening',
    surface: 'ceiling', x: [x, x + width - 1], z: [z, z + depth - 1], round });
  function divider(x, z, length, arches, vertical = false) {
    g.rect(x, z, vertical ? 3 : length, vertical ? length : 3, '#');
    for (const at of arches) {
      const cell = vertical ? [x, at] : [at, z];
      objects.push({ type: 'doorway', cell, side: vertical ? 'W' : 'N', width: 3, height: 3.4, archRise: 1.45 });
    }
  }
  const view = (name, x, z, tx, tz) => objects.push({ type: 'camera', name,
    pos: [x / 2, 1.9, z / 2], look: [tx / 2, 1.6, tz / 2] });
  if (layout === 1) {
    // A wading gallery passes beneath two of three arches.
    pool(4, 8, 19, 30); divider(1, pick(17, 21), 31, [pick(5, 7), pick(14, 16), 24]);
    sky(5, 11, 19, 4); sky(9, 25, 12, 12, true);
    pier(27, 29); pier(27, 36);
    view('main', 24, 5, 14, 23);
  } else if (layout === 2) {
    // Two parallel aisles, alternating openings and a shared pool at the end.
    pool(4, 6, 13, 33); pool(17, 32, 19, 7);
    divider(pick(18, 21), 1, pick(28, 30), [pick(4, 9), pick(18, 21)], true);
    for (const z of [6, 14, 22]) pier(31, z);
    sky(7, 8, 7, 17); sky(17, 33, 16, 5);
    view('main', 26, 4, 21, 27);
  } else if (layout === 3) {
    // Opposite gaps stagger the path through three courts.
    pool(5, 9, 31, 31);
    const gap = pick(6, 10);
    divider(1, 15, w - gap - 2, [pick(7, 14)]); divider(gap, 29, w - gap - 1, [pick(21, 29)]);
    sky(23, 6, 9, 6); sky(14, 19, 10, 8, true); sky(7, 34, 5, 9);
    view('main', 18, 4, 11, 18);
  } else {
    // A thick island leaves a narrow dry lane and a wide flooded route.
    pool(5, 6, 17, 37); pool(22, 35, 16, 8);
    const arches = [16, pick(26, 30)];
    for (const z of [17, 29]) divider(14, z, 23, arches);
    g.rect(22, 20, 3, 9, '#');
    sky(6, 9, 9, 7); sky(26, 21, 6, 6, true); sky(10, 36, 20, 5);
    view('main', 5, 4, 24, 22);
  }
  view('far', w - 4, d - 4, 12, 12);
  return { id: `trial-flow-${seed}`, format: 2, unit: 0.5, ceiling, waterLevel: 0.25, floorStep: 0.15,
    grids: { plan: g.rows(), floor: g.rows(g.floor) }, objects };
}
