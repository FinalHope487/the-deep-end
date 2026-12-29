// Broken bits about flights of steps, counted over the whole of a map and not from pictures:
//   ceiling   a few tiles of ceiling within 3 m of a flight at a height of their own. Not counted: the underside of the floor of an upper
//             storey (it is where that floor is), a lintel (a wall at both ends, higher ceiling on both sides), and what is too low to stand in (the hollow at the foot of a flight)
//   floor     a few tiles of floor there that are no step and at a height of their own
//   lanes     two lanes of one flight that begin at another step
//   level     beside a step a lane that goes on level there, and only then down
// What is left lies against the side of an upper storey's floor, mostly, and cannot move; so each map has a limit. It only ever goes down.
//   node workbench/field-frag-check.mjs [seed ...] [-v]     (-v: where they are)
import { Field } from '../js/field.js';
import { HALF, SLAB } from '../js/field-size.js';
import { climbs, soffit, SIDES } from '../js/field-flights.js';

const LIMIT = { 28: { ceiling: 21, floor: 8, lanes: 0, level: 0 }, 67: { ceiling: 21, floor: 7, lanes: 1, level: 0 } };
const args = process.argv.slice(2), loud = args.includes('-v'), seeds = args.filter((q) => q !== '-v').map(Number);
const H = HALF - 6, NEAR = 3, eq = (a, b) => Math.abs(a - b) < 0.05;
let fails = 0;

for (const seed of seeds.length ? seeds : [28, 67]) {
  const F = Field.from(new Field(seed).pack()), tiles = [], of = new Map(), near = new Set();
  for (let z = -H; z < H; z++) for (let x = -H; x < H; x++) for (const s of F.look(x, z)) {
    if (s.dive || s.well || s.k === 2) continue;
    const t = { x, z, s, lo: s.lo, hi: s.hi, up: climbs(F, x, z, s), slope: soffit(F, x, z, s) >= 0 };
    of.set(s, t); tiles.push(t);
    if (t.up.length) for (let c = -NEAR; c <= NEAR; c++) for (let a = -NEAR; a <= NEAR; a++) near.add(`${x + a},${z + c}`);
  }
  const beside = (t, d) => F.look(t.x + SIDES[d][0], t.z + SIDES[d][1]).map((s) => of.get(s)).filter((q) => q && q.lo < t.hi - 0.05 && q.hi > t.lo + 0.05);
  const pieces = (list, one, all = list) => {   // (all: what a piece may take in, its first tile is of the list)
    const within = new Set(all), seen = new Set(), out = [];
    for (const first of list) {
      if (seen.has(first)) continue;
      const piece = [first];
      seen.add(first);
      for (const t of piece) for (let d = 0; d < 4; d++) for (const q of beside(t, d)) if (within.has(q) && !seen.has(q) && one(t, q)) { seen.add(q); piece.push(q); }
      out.push(piece);
    }
    return out;
  };
  const thin = (piece) => { const at = new Set(piece.map((t) => `${t.x},${t.z}`)); return !piece.some((t) => at.has(`${t.x + 1},${t.z}`) && at.has(`${t.x},${t.z + 1}`) && at.has(`${t.x + 1},${t.z + 1}`)); };
  const small = (piece, most, strip) => (piece.length <= most || (thin(piece) && piece.length <= strip)) && piece.some((t) => near.has(`${t.x},${t.z}`));
  // (three equal steps in a row and more are a slope, and its first and last row are no bits)
  const inSlope = (t) => [0, 1, 2, 3].some((d) => [0.4, -0.4].some((by) => { let q = t; for (let n = 0; n < 3 && q; n++) { const y = q.hi + by; q = beside(q, d).find((w) => eq(w.hi, y)); } return Boolean(q); }));
  const topStep = (t) => [0, 1, 2, 3].some((d) => beside(t, d).some((q) => eq(q.lo, t.lo - 0.4) && beside(q, d).some((o) => eq(o.lo, t.lo - 0.8))));
  const underFloor = (t) => { const c = F.look(t.x, t.z), over = c[c.indexOf(t.s) + 1]; return Boolean(over) && over.lo - t.hi < SLAB + 0.05; };
  const lintel = (p) => {
    const at = new Set(p), side = [0, 1, 2, 3].map((d) => p.filter((t) => !beside(t, d).some((q) => at.has(q))).map((t) => beside(t, d)));
    return [0, 1].some((d) => [d, d + 2].every((k) => side[k].every((l) => !l.length)) && [1 - d, 3 - d].every((k) => side[k].some((l) => l.some((q) => q.hi > p[0].hi))));
  };
  const found = {
    ceiling: pieces(tiles.filter((t) => !t.slope), (a, b) => eq(a.hi, b.hi)).filter((p) => small(p, 4, 14) && p.some((t) => [0, 1, 2, 3].some((d) => beside(t, d).some((q) => !p.includes(q)))) && !p.some(inSlope)
      && p.some((t) => t.hi - t.lo >= 1.9 && !underFloor(t)) && !lintel(p)),
    // (the step at its own height counts with it: the inner tile of a flight that turns is no bit)
    floor: pieces(tiles.filter((t) => !t.s.ghost && !t.up.length), (a, b) => !b.s.ghost && eq(a.lo, b.lo), tiles).filter((p) => small(p, 3, 5) && !(p[0].s.wl > p[0].lo) && p.some((t) => t.hi - t.lo >= 1.9)
      && !p.some((t) => [0, 1, 2, 3].some((d) => !beside(t, (d + 2) % 4).length && beside(t, d).some((q) => q.up.includes((d + 2) % 4) && eq(q.lo + 0.4, t.lo))) || topStep(t))),   // (a top step against a wall)
    lanes: pieces(tiles.filter((t) => t.up.length === 1 && [1, 3].some((k) => beside(t, (t.up[0] + k) % 4).some((q) => !q.s.ghost && q.up.length === 1 && q.up[0] === t.up[0] && Math.abs(q.lo - t.lo) > 0.1 && Math.abs(q.lo - t.lo) < 1.7))), (a, b) => Math.abs(a.lo - b.lo) < 1.7),
    level: pieces(tiles.filter((t) => t.up.length === 1 && t.s.k === 3 && [1, 3].some((k) => beside(t, (t.up[0] + k) % 4).some((q) => !q.s.ghost && !q.up.length && q.s.k === 3 && eq(q.lo, t.lo)
      && beside(q, t.up[0]).some((o) => eq(o.lo, q.lo)) && beside(q, (t.up[0] + 2) % 4).some((o) => eq(o.lo, q.lo - 0.4))))), (a, b) => Math.abs(a.lo - b.lo) < 1.3),
  };
  for (const [kind, list] of Object.entries(found)) {
    const most = LIMIT[seed]?.[kind], bad = list.length > most;
    if (bad) fails++;
    console.log(`${bad ? 'FAIL' : most === undefined ? 'INFO' : 'PASS'} [${seed}] ${kind}: ${list.length} bits${most === undefined ? ' (no limit is kept for this map)' : ` (<=${most})`}`);
    if (loud) for (const p of list) { const t = p[p.length >> 1]; console.log(`     ${t.x}, ${t.z}  floor ${t.lo.toFixed(1)} ceiling ${t.hi.toFixed(1)}  ${p.length} tiles`); }
  }
  if (!tiles.some((t) => t.up.length)) { fails++; console.log(`FAIL [${seed}] no flights: nothing was checked`); }
}
console.log(`FAILS ${fails}`);
process.exitCode = fails ? 1 : 0;
