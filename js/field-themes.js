// STAGE 0, pure reckoning
// What a part of the world is remembered by: the colour of the light one sees it in, and the few things that stand there
// (js/field-props.js). A theme goes with the open spaces (the sites of js/field-areas.js), some two by two of them to a theme, and
// is worked out from the seed and the place alone: the same from either side of a border.
//
// The tiles themselves are white everywhere. The colour is a filter over the whole picture, chosen by where one IS, not by what
// one looks at: so two places seen at once never differ in colour, and on the way through a neck it passes slowly from one to
// the next. low: for what is dim, high: for what is lit; both as bright as white, so that no place gets lighter or darker by it.
import { hash2 } from './rng.js';

const even = (r, g, b) => { const l = 0.3 * r + 0.55 * g + 0.15 * b; return [r / l, g / l, b / l]; };
// (held back: the tiles are to be seen as white ones in a coloured light, and what is dim takes more of it than what is lit)
const some = (c, k) => even(...c.map((v) => 1 + (v - 1) * k));
const theme = (name, from, high, low, put) => ({ name, from, high: some(high, 0.65), low: some(low, 0.8), put });
// from: the pictures it is taken from. put: [what, share] of the arrangements of js/field-props.js
export const THEMES = [
  theme('cream', [3, 10, 14], [1.07, 1.0, 0.80], [0.98, 1.02, 0.88], [['benches', 0.6], ['plant', 0.25], ['clock', 0.4]]),
  theme('ice', [1, 6, 11], [0.90, 1.02, 1.12], [0.78, 1.04, 1.26], [['blocks', 0.7], ['guard', 0.45], ['clock', 0.4]]),
  theme('olive', [20], [1.08, 1.01, 0.72], [0.99, 1.04, 0.74], [['lockers', 0.75], ['clock', 0.3]]),
  theme('lavender', [13, 18], [1.03, 0.95, 1.20], [0.98, 0.91, 1.36], [['balls', 0.6], ['plant', 0.45]]),
  theme('teal', [2, 16], [0.88, 1.06, 0.98], [0.62, 1.14, 1.04], [['showers', 0.75], ['benches', 0.25]]),
  theme('peach', [15], [1.20, 0.94, 0.80], [1.13, 0.92, 0.96], [['loungers', 0.7], ['plant', 0.2]]),
  theme('ash', [19], [1.01, 1.0, 0.97], [1.0, 1.0, 1.0], [['plants', 0.7], ['chair', 0.2]]),
  theme('night', [5, 8, 21], [0.86, 1.04, 1.07], [0.52, 1.07, 1.30], [['chair', 0.6], ['stacks', 0.25]]),
];
export const PLAIN = { high: [1, 1, 1], low: [1, 1, 1] };

const PART = 104;   // metres from the middle of one part to the next
const u = (seed, i, j, k) => hash2(seed, i, j, 9400 + k) / 4294967296;
// the part of the world (x, z) belongs to
function partOf(seed, x, z) {
  let best = null;
  const I = Math.floor(x / PART), J = Math.floor(z / PART);
  for (let j = J - 1; j <= J + 1; j++) for (let i = I - 1; i <= I + 1; i++) {
    const d = Math.hypot((i + 0.25 + 0.5 * u(seed, i, j, 0)) * PART - x, (j + 0.25 + 0.5 * u(seed, i, j, 1)) * PART - z);
    if (!best || d < best.d) best = { d, i, j };
  }
  return best;
}
// The theme of the open space whose site lies at (x, z) of the world. No two parts beside each other, not even at a corner, are
// alike; and one always begins in plain white (a game starts within a few steps of the origin), so that the first colour is met
export function themeOf(seed, x, z) {
  const { from, turned, order } = orderOf(seed), a = partOf(seed, x, z), i = a.i - from.i, j = a.j - from.j, n = order.length;
  return order[(((turned ? j + 3 * i : i + 3 * j) % n) + n) % n];
}
// in what order they lie about the beginning: another one for every seed
const orders = new Map();
function orderOf(seed) {
  if (!orders.has(seed)) {
    const order = THEMES.filter((t) => t.name !== 'ash');
    for (let k = order.length - 1; k > 0; k--) { const o = Math.floor(u(seed, k, 0, 2) * (k + 1)); [order[k], order[o]] = [order[o], order[k]]; }
    orders.set(seed, { from: partOf(seed, 0, 0), turned: u(seed, 0, 0, 3) < 0.5, order: [THEMES.find((t) => t.name === 'ash'), ...order] });
  }
  return orders.get(seed);
}
