import { rng } from '../rng.js';
import { grid } from './grid.js';

// Four landings around one basin, clockwise from NW. Each edge is derived
// from its endpoints. Water also connects the low landings across the middle.
export function shore(seed) {
  if (!Number.isSafeInteger(seed) || seed < 1) throw new RangeError('Invalid shore seed');
  const random = rng('shore', seed);
  const mask = 1 + Math.floor(random() * 14); // exclude all-low and all-high
  const high = [0, 1, 2, 3].map(i => Boolean(mask & (1 << i)));
  const changes = [0, 1, 2, 3].filter(i => high[i] !== high[(i + 1) % 4]);
  // Cutting at most one transition keeps every landing connected by dry land.
  const cut = random() < 0.5 ? -1 : changes[Math.floor(random() * changes.length)];
  const start = Math.floor(random() * 4);
  const g = grid(26, 26);
  const objects = [{ type: 'sun', dir: [0.36, -1, 0.24] }];
  const corners = [[1, 1], [19, 1], [19, 19], [1, 19]];
  const floor = (x, z, w, d, upper) => g.rect(x, z, w, d, upper ? '9' : '1', g.floor);
  for (const [i, [x, z]] of corners.entries()) {
    floor(x, z, 6, 6, high[i]);
    const isStart = i === start;
    objects.push({ type: 'camera', name: isStart ? 'main' : 'bank' + i,
      pos: [x + 3, high[i] ? 4.3 : 1.9, z + 3], look: [13, 1.2, 13] });

    const next = high[(i + 1) % 4];
    const horizontal = i % 2 === 0;
    const width = 3 + Math.floor(random() * 3);
    const a = horizontal ? 7 : (i === 1 ? 25 - width : 1);
    const b = horizontal ? (i === 2 ? 25 - width : 1) : 7;
    const w = horizontal ? 12 : width, d = horizontal ? width : 12;
    if (i === cut) {
      // A solid wing hides the other landing. The pool continues around its tip.
      if (horizontal) g.rect(9, i === 0 ? 1 : 14, 5, 11, '#');
      else g.rect(i === 1 ? 14 : 1, 9, 11, 5, '#');
    } else if (high[i] === next) {
      floor(a, b, w, d, next);
      if (next) {
        const line = [b + d - 0.2, a + 0.2, b + 0.2, a + w - 0.2][i];
        objects.push({ type: 'railing', from: horizontal ? [7, line] : [line, 7],
          to: horizontal ? [19, line] : [line, 19], height: 0.95, thickness: 0.055, postSpacing: 1.5 });
      }
    } else {
      floor(a, b, w, d, false);
      objects.push({ type: 'stairs', x: [a, a + w - 1], z: [b, b + d - 1],
        dir: (next ? 'ESWN' : 'WNES')[i], from: 0.3, to: 2.7, steps: 12 });
    }
  }
  const cx = cut === 1 ? 9 : cut === 3 ? 17 : 13;
  const cz = cut === 0 ? 17 : cut === 2 ? 9 : 13;
  objects.push({ type: 'surfaceOpening', surface: 'ceiling', x: [cx - 3, cx + 2],
    z: [cz - 3, cz + 2], round: true });
  for (const sign of [-1, 1]) {
    const center = cut === 1 || cut === 3 ? [cx, cz + sign * 5] : [cx + sign * 5, cz];
    objects.push({ type: 'column', center, shape: 'funnel', baseSize: 1.3, topSize: 3.4, height: 7, flare: 2 });
  }
  return { id: `trial-shore-${seed}`, format: 2, unit: 1, ceiling: 7, waterLevel: 0.25, floorStep: 0.3,
    grids: { plan: g.rows(), floor: g.rows(g.floor) }, objects };
}
