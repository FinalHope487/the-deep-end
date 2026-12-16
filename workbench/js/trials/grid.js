import { rng } from '../rng.js';

// Cycle construction types for coverage. Dimensions vary independently within
// the clearance allowed by each type, even when two seeds share its topology.
export function recipe(theme, seed) {
  if (!Number.isSafeInteger(seed) || seed < 1) throw new RangeError('Invalid trial seed');
  const random = rng('trial', theme, seed);
  return { layout: 1 + (seed - 1) % 4, pick: (min, max) => min + Math.floor(random() * (max - min + 1)) };
}

// Integer cell coordinates, with a solid perimeter unless an opening is cut.
export function grid(w, d) {
  if (![w, d].every(n => Number.isInteger(n) && n >= 3)) throw new RangeError('Invalid trial dimensions');
  const plan = Array.from({ length: d }, (_, z) =>
    Array.from({ length: w }, (_, x) => x && z && x < w - 1 && z < d - 1 ? '.' : '#'));
  const floor = Array.from({ length: d }, () => Array(w).fill('0'));
  function rect(x, z, width, depth, char, target = plan) {
    if (![x, z, width, depth].every(Number.isInteger) || x < 0 || z < 0 || width < 1 || depth < 1 ||
        x + width > w || z + depth > d || typeof char !== 'string' || char.length !== 1) {
      throw new RangeError(`Invalid trial rectangle at ${x},${z} (${width}×${depth})`);
    }
    for (let j = z; j < z + depth; j++) target[j].fill(char, x, x + width);
  }
  return { plan, floor, rect, rows: (target = plan) => target.map(row => row.join('')) };
}
