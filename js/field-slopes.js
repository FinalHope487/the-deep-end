// STAGE 1, the terrain
// The ceiling over a flight of steps goes up with it as one smooth slant, as the underside of a flight does. The spaces at its foot
// and its head each brought a ceiling of their own, and over the steps they met in a stair of odd heights. Here every row of the
// flight gets one height: that of the ceiling at the foot, then a step (0.4 m) more with each row, up to the ceiling at the head.
// Such a line of equal steps is drawn as one slope (soffit(), js/field-flights.js). What is left over at the top is one straight edge.
// Called by tuckCeilings (js/field-lids.js), which brings its own ways of asking for and moving a ceiling
import { SIZE, HALF, STEP } from './field-size.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], near = (a, b) => Math.abs(a - b) < 0.05, r1 = (v) => Math.round(v * 10) / 10;
const SLOPED = 2.6, LEVEL = 2.4, LIP = 0.36;   // m: least height of a slanting ceiling over its step (at the lower end of the tile it is a step less), and of a level one; an edge smaller than this looks like a mistake

const mode = (list) => { const n = new Map(); for (const y of list) n.set(y, (n.get(y) ?? 0) + 1); return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0]; };

// is this ceiling the underside of another flight? Then it has its own slant and does not come down
export const bornBy = (F, x, z, s) => { const c = F.column(x, z), t = c[c.indexOf(s) + 1]; return Boolean(t) && t.k === 3 && t.lo - s.hi < STEP + 0.05; };

export function slopeCeilings(F, { own, next, lift, raise }) {
  const held = new Set(), seen = new Set(), count = { sloped: 0, left: 0 };
  const on = (x, z, y) => F.column(x, z).find((s) => near(s.lo, y) && s.k !== 2 && s.hi - s.lo >= 1.9);
  const climbs = (x, z, y, d) => { const [dx, dz] = D4[d]; return on(x + dx, z + dz, y + STEP) && (on(x + 2 * dx, z + 2 * dz, y + 2 * STEP) || on(x - dx, z - dz, y - STEP)); };
  for (let z0 = -HALF + 4; z0 < HALF - 4; z0++) for (let x0 = -HALF + 4; x0 < HALF - 4; x0++) for (const s0 of F.column(x0, z0)) for (let d = 0; d < 4; d++) {
    const name = (x, z, y) => `${d}:${x},${z},${r1(y)}`;
    if (s0.k === 2 || seen.has(name(x0, z0, s0.lo)) || !on(x0, z0, s0.lo) || !climbs(x0, z0, s0.lo, d)) continue;
    // the flight: rows across it, each a step higher than the one before
    const [dx, dz] = D4[d], tiles = [[x0, z0, on(x0, z0, s0.lo), 0]], mine = new Set([s0]);
    seen.add(name(x0, z0, s0.lo));
    for (const [x, z, s, r] of tiles) for (const [a, c, up] of [[dx, dz, 1], [-dx, -dz, -1], [dz, dx, 0], [-dz, -dx, 0]]) {
      const t = on(x + a, z + c, s.lo + STEP * up);
      if (!t || mine.has(t) || !climbs(x + a, z + c, t.lo, d)) continue;
      seen.add(name(x + a, z + c, t.lo)); mine.add(t); tiles.push([x + a, z + c, t, r + up]);
    }
    const rows = new Map();
    for (const t of tiles) (rows.get(t[3]) ?? rows.set(t[3], []).get(t[3])).push(t);
    const from = Math.min(...rows.keys()), to = Math.max(...rows.keys());
    const beyond = (r, way) => mode(rows.get(r).map(([x, z, s]) => next(s, x + dx * way, z + dz * way)?.hi).filter((y) => y !== undefined));
    const low = beyond(from, -1) ?? mode(rows.get(from).map((t) => t[2].hi)), high = beyond(to, 1) ?? mode(rows.get(to).map((t) => t[2].hi));
    if (high - low < STEP - 0.01 || !tiles.every(([x, z]) => own(x, z))) continue;
    // may this tile's ceiling be at y? (sloped: it falls a step within the tile)
    const may = ([x, z, s], y, sloped) => {
      if (held.has(s) && !near(y, s.hi)) return false;   // (the corner tile of a flight that turns: the first slant over it stays whole)
      if (y - Math.max(s.lo, s.wl > s.lo ? s.wl : s.lo) < (sloped ? SLOPED : LEVEL) - 0.01) return false;
      if (Math.abs(y - s.hi) < 0.01) return true;
      if (y > s.hi && lift(x, z, s, y).top < y - 0.01) return false;
      if (y < s.hi && bornBy(F, x, z, s)) return false;
      // (an upper storey that looks out over the steps keeps its view)
      if (y < s.hi && D4.some(([a, c]) => F.column(x + a, z + c).some((t) => !mine.has(t) && t.lo > s.lo + 1.7 && t.lo < s.hi - 0.3 && t.lo > y - 1.9))) return false;
      // beside the flight nothing that was one level ceiling with it may be left higher or lower
      return [[dz, dx], [-dz, -dx]].every(([a, c]) => { const t = next(s, x + a, z + c); return !t || mine.has(t) || (y < s.hi ? t.hi <= y + 0.05 : t.hi < s.hi - 0.05); });
    };
    let best = null;
    for (let first = from; first <= to; first++) {
      const at = (r) => (r < first ? low : r1(Math.min(high, low + STEP * (r - first + 1))));
      if (at(to) - low < STEP - 0.01) continue;
      const edge = r1(high - at(to)), whole = near((high - low) / STEP, Math.round((high - low) / STEP));
      const full = first + Math.floor((high - low) / STEP + 0.01) - 1;   // the row where it comes to the ceiling at the head
      const cost = tiles.reduce((n, [, , s, r]) => n + Math.abs(at(r) - s.hi), 0) / rows.size / (tiles.length / rows.size) + (full < to && !whole ? 3 : 0) + (edge > 0.05 ? (edge < LIP ? 2 : 0.5 + edge * 0.5) : 0);
      if (best && cost >= best.cost) continue;
      if (tiles.every((t) => may(t, at(t[3]), t[3] >= first && t[3] <= full))) best = { cost, at, first };
    }
    if (!best) { if (tiles.some(([, , s]) => !near(s.hi, low) && !near(s.hi, high))) count.left++; continue; }
    for (const [x, z, s, r] of tiles) { const y = best.at(r); if (y > s.hi + 0.01) raise(x, z, s, y); else if (y < s.hi) s.hi = y; held.add(s); }
    count.sloped++;
  }
  F.sloped = count;
  return held;
}
