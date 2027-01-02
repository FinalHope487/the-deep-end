// STAGE 0, pure reckoning
// What of all there is a world gets. No world has everything: of the twenty places with a name it is dealt ten, of the six tales its
// signs can tell two, so that the next world shows what this one had not (measured: work of 2027-01-02, docs/field-remake.md). Areas are
// made one by one and know nothing of each other; this table is how they still never show the same place twice.
//   dealOf(seed) -> { named: [[id, spare]], rare: [id], mood: [''], led: { named, rare: [] }, tales: [main, side], plain: [[id]], drawn: [[kind]] }   the lists by area of the main line
//   dealtTo(seed, i, j) -> { named: [id], rare: id, mood: '' | '-b', led: { named, rare } }   for one area; led: the main line itself goes by it
import { hash2, mulberry32 } from './rng.js';
import { PLAIN, TALE_NAMES } from './field-tales.js';

// in which of the five worlds a landmark is at home (its style file draws it, js/styles/)
export const HOMES = [
  ['white-arches', 'sky-stair', 'guard-tower', 'shower-woods', 'eight-mouths'],
  ['shower-woods', 'eight-mouths', 'locker-hall', 'great-pipe', 'guard-tower', 'sky-stair'],
  ['slow-orbit', 'hung-pool', 'sky-stair', 'white-arches', 'black-pool'],
  ['black-pool', 'great-pipe', 'locker-hall', 'hung-pool', 'shower-woods'],
  ['black-pool', 'hung-pool', 'slow-orbit', 'guard-tower'],
];
export const RARE_IDS = ['red-steam', 'rose-hall', 'lead-doors', 'ten-windows', 'sunset', 'chess-well', 'rust-tank', 'pearl-vault', 'sick-green', 'black-gold'];
// what is drawn instead of written, world by world (js/field-giants.js)
const DRAWN = [[], ['swimmer', 'holes', 'tally'], ['tally', 'eyes', 'ruler', 'swimmer', 'holes'], ['hands', 'eyes', 'holes', 'ruler', 'tally'], ['ruler', 'hands', 'swimmer', 'eyes']];

const AREAS = HOMES.length, kept = new Map();
export function dealOf(seed) {
  if (kept.has(seed)) return kept.get(seed);
  const r = mulberry32(hash2(seed, 20, 10, 8123)), shuffled = (list) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // one to each world that is at home there, none twice; the worlds with the least choice first
  const pick = (left, from) => {
    if (!left.length) return [];
    for (const id of shuffled(HOMES[left[0]])) { if (from.has(id)) continue; const rest = pick(left.slice(1), new Set([...from, id])); if (rest) return [[left[0], id], ...rest]; }
    return null;
  };
  const order = [4, 3, 0, 2, 1], first = new Map(pick(order, new Set())), spare = new Map();
  for (const z of order) { const id = shuffled(HOMES[z]).find((q) => ![...first.values(), ...spare.values()].includes(q)); if (id) spare.set(z, id); }   // (where the ground will not take the first)
  const at = r() < 0.5 ? 0 : 1, tales = shuffled(TALE_NAMES).slice(0, 2);
  const deal = {
    named: [...Array(AREAS).keys()].map((z) => [first.get(z), ...(spare.has(z) ? [spare.get(z)] : [])]), rare: shuffled(RARE_IDS).slice(0, AREAS),
    // one who only follows the signs comes by one landmark, early, and two of the rooms: so much that he knows there is such a thing
    mood: [...Array(AREAS)].map(() => (r() < 0.45 ? '-b' : '')),   // a landmark as it is, or as it should not be
    led: { named: at, rare: at ? [2, 4] : [1, 3] }, tales,
    plain: PLAIN.map((ids, z) => shuffled(ids).slice(0, z ? 2 : 3)), drawn: DRAWN.map((kinds) => shuffled(kinds).slice(0, 3)),
  };
  if (kept.size > 8) kept.clear();
  kept.set(seed, deal);
  return deal;
}
const mod = (a, n) => ((a % n) + n) % n;
export function dealtTo(seed, i, j) {
  const deal = dealOf(seed), z = Math.min(AREAS - 1, Math.max(0, i));
  if (!j && i === z) return { named: deal.named[z], rare: deal.rare[z], mood: deal.mood[z], led: { named: deal.led.named === z, rare: deal.led.rare.includes(z) } };
  // beside the main line and beyond its end: of the same ten again, whichever would stand there
  const h = hash2(seed, i, j, 8131), may = deal.named.map(([id]) => id).filter((id) => HOMES[z].includes(id));
  return { named: may.length ? [may[mod(h, may.length)]] : [], rare: deal.rare[mod(h >>> 5, AREAS)], mood: h & 4096 ? '-b' : '', led: { named: false, rare: false } };
}
