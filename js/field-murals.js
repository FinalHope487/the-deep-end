// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.look), writes its own list and nothing else. A hollow, niche or recess it
// wants is cut by a ground file that leaves a list of the places. No import from another placing file: what two need goes to a file of its own.
// What hangs on the walls of an area: plain data, the same from the same seed. Few, and where there is a reason for one:
// depths above the water they name, rules where one comes to the water, a floor number by the stairs; and, as `odd` rises,
// things a pool should not have on its walls. Positions are the area's own (add A.ox, A.oz for the world's).
// The mesh smooths stepped walls off the tile grid: `moved(x, z, y)` says whether it moves the grid point there
// (js of the mesh: outlines(F, F.windows).shift(x, z, y).moved). Without it marks may stand clear of a smoothed wall.
// `art` is the list of marks there are (ART of workbench/js/field-art.js).
//   layMurals(F, { art, odd, gap, most, moved }) -> [{ art, x, y, z, nx, nz, w, h, how, wear, depth? }]     x y z: the middle of the mark, on the wall
import { HALF } from './field-size.js';

const WAYS = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const POOL_RULES = ['deep-water', 'no-diving', 'refilling', 'no-lifeguard', 'no-swim-alone', 'lane-4'];
const EDGE_RULES = ['wet-floor', 'no-running', 'shower-first', 'rinse-feet', 'no-food', 'no-shoes', 'closing'];
const FLOORS = ['floor-b1', 'floor-1', 'floor-2', 'floor-3'];
const WRONG = ['depth-abyss', 'depth-negative', 'depth-repeated'];

export function layMurals(F, { art, odd = 0, gap = 17, most = 60, moved = () => false }) {
  const byName = new Map(art.map((a) => [a.name, a]));
  const groupOf = (g, not = []) => art.filter((a) => a.group === g && !not.includes(a.name)).map((a) => a.name);
  const DEPTHS = art.filter((a) => a.group === 'depth');
  const HANDS = groupOf('hand'), FACILITY = groupOf('facility', ['lane-4']), ODD = groupOf('odd', WRONG);
  let seed = (F.seed ^ 0x6d757261) >>> 0;
  const r = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const inner = (x, z) => x >= -HALF + 6 && z >= -HALF + 6 && x < HALF - 6 && z < HALF - 6;
  // (a landing where a flight turns was made thicker last, js/field-under.js: the marks are dealt by the ceilings before that, for the same reason)
  const air = (x, z, y0, y1) => F.before(x, z).some((s) => s.lo < y1 && s.hi > y0);
  // The stairwell down to the way out is dug last. What hangs elsewhere is drawn as if it were not there, or one doorway less wall
  // would deal all of an area's marks anew; only where a mark would hang in that doorway is it seen (flat)
  const rest = (x, z) => F.before(x, z).filter((s) => !s.well);
  const floorAt = (x, z, y) => F.before(x, z).find((s) => Math.abs(s.lo - y) < 0.05);

  // every tile face of wall a mark could hang on, in a shuffled order
  const faces = [];
  for (let z = -HALF + 6; z < HALF - 6; z++) for (let x = -HALF + 6; x < HALF - 6; x++) {
    if (F.foreign[F.at(x, z)]) continue;
    for (const s of rest(x, z)) {
      if (s.hi - s.lo < 2.6) continue;
      for (let d = 0; d < 4; d++) { const [dx, dz] = WAYS[d]; if (!rest(x + dx, z + dz).some((t) => t.lo < s.lo + 2.6 && t.hi > s.lo - 0.1)) faces.push([x, z, d, s, r()]); }
    }
  }
  faces.sort((a, b) => a[4] - b[4]);

  // a flat piece of wall: the tile itself and `side` tiles either way along it, air before it and solid behind, from y0 to y1
  const flat = (x, z, d, floor, y0, y1, side) => {
    const [dx, dz] = WAYS[d], ax = Math.abs(dz), az = Math.abs(dx);
    for (let k = -side; k <= side; k++) {
      const X = x + ax * k, Z = z + az * k;
      if (!inner(X, Z) || F.foreign[F.at(X, Z)]) return false;
      const s = floorAt(X, Z, floor);
      if (!s || s.hi < y1 + 0.55 || air(X + dx, Z + dz, y0 - 0.25, y1 + 0.25)) return false;
    }
    // the two ends of each of these tile faces stay where the grid has them
    for (let k = -side; k <= side + 1; k++) {
      const px = x + (dx > 0 ? 1 : 0) + ax * k, pz = z + (dz > 0 ? 1 : 0) + az * k;
      if (moved(px, pz, y0) || moved(px, pz, (y0 + y1) / 2) || moved(px, pz, y1)) return false;
    }
    return true;
  };
  const inTheWay = (cx, cz, y0, y1) => F.taken?.some((q) => Math.hypot(q.x - cx, q.z - cz) < 1.6) || F.windows.some((q) => Math.hypot(q.x + 0.5 - cx, q.z + 0.5 - cz) < 1.8 && q.y0 < y1 + 0.3 && q.y1 > y0 - 0.3)
    || F.lamps.some((l) => l.nx !== undefined && Math.hypot(l.x - cx, l.z - cz) < 1.6 && Math.abs(l.y - (y0 + y1) / 2) < 1.4)
    || F.arches.some((a) => Math.hypot(a.x - cx, a.z - cz) < 3 && y1 > a.y - 0.3)
    || F.marks.some((m) => Math.hypot(m.x - cx, m.z - cz) < 9)
    || F.slides.some((q) => q.pts.some(([px, py, pz]) => Math.hypot(px - cx, pz - cz) < 1.8 && py > y0 - 1 && py < y1 + 1));

  const out = [], spots = [], used = new Map();
  // the one of a list that has hung least often so far
  const spare = (n) => byName.get(n).group === 'depth' || (used.get(n) ?? 0) < 2;   // no picture more than twice, depths apart
  const pick = (list) => { let best = null, least = Infinity; for (const n of list) { if (!spare(n)) continue; const k = (used.get(n) ?? 0) + r() * 0.9; if (k < least) { least = k; best = n; } } return best; };
  const near = (x, y, z, how) => spots.some((p) => Math.abs(p[1] - y) < 4 && Math.hypot(p[0] - x, p[2] - z) < how);
  const hang = (name, x, z, d, y) => {
    const a = byName.get(name), [dx, dz] = WAYS[d];
    used.set(name, (used.get(name) ?? 0) + 1);
    out.push({ art: name, x: x + 0.5 + dx * 0.5, y: Math.round(y * 100) / 100, z: z + 0.5 + dz * 0.5, nx: -dx, nz: -dz, w: a.w, h: a.h, how: a.how, wear: Math.round((0.15 + 0.7 * r() * r()) * 100) / 100, ...(a.depth === undefined ? {} : { depth: a.depth }) });
  };
  const waterNear = (x, z, y) => { for (const [dx, dz] of WAYS) for (let n = 1; n <= 3; n++) { const s = rest(x + dx * n, z + dz * n).find((q) => q.wl > q.lo + 0.15 && Math.abs(q.wl - y) < 0.7); if (s) return true; } return false; };
  const stairNear = (x, z, y) => { for (let c = -3; c <= 3; c++) for (let a = -3; a <= 3; a++) if (rest(x + a, z + c).some((s) => s.k === 3 && Math.abs(s.lo - y) < 2.5)) return true; return false; };

  for (const [x, z, d, s] of faces) {
    if (out.length >= most) break;
    const [dx, dz] = WAYS[d], cx = x + 0.5 + dx * 0.5, cz = z + 0.5 + dz * 0.5, water = s.wl > s.lo + 0.12 ? s.wl - s.lo : 0;
    const strange = r() < odd * 0.6;
    // where its middle would hang: at the height of the eye, over the floor or over the water one wades in
    const floor = water ? s.wl : s.lo;
    let y = floor + 1.57, name = null, beside = null;
    if (near(cx, y, cz, gap) || F.blockedBy(x + 0.5, z + 0.5, s.lo)) continue;
    if (water) {
      const mark = DEPTHS.reduce((best, a) => (Math.abs(a.depth - water) < Math.abs(best.depth - water) ? a : best), DEPTHS[0]);
      // never a number that is not true, unless it is meant to be wrong
      if (strange) name = pick(WRONG);
      else if (Math.abs(mark.depth - water) <= 0.051 && r() < 0.75) { name = mark.name; if (r() < 0.3) beside = water > 1.5 ? 'deep-water' : 'no-diving'; }
      else name = pick(POOL_RULES);
    } else if (strange) name = pick(ODD);
    else if (waterNear(x, z, s.lo)) name = pick(EDGE_RULES);
    else if (stairNear(x, z, s.lo)) name = pick([FLOORS[s.lo < -2 ? 0 : s.lo < 2 ? 1 : s.lo < 5 ? 2 : 3]]);
    else if (r() < 0.5) name = pick(FACILITY);
    else if (r() < 0.45) name = pick(HANDS);
    if (!name) continue;
    const a = byName.get(name);
    if (a.depth !== undefined) y = s.wl + 0.98;   // a depth stays low, just above the water it tells of
    else if (a.how === 'chalk' || a.how === 'stain') y = water ? s.wl + 0.98 : s.lo + 0.5 + Math.max(a.h / 2, 0.75);
    else if (a.how === 'mould') y = floor + a.h / 2 + 0.02;   // damp climbs from the floor, or from the water
    if (!flat(x, z, d, s.lo, y - a.h / 2, y + a.h / 2, a.w > 1 ? 2 : 1) || inTheWay(cx, cz, y - a.h / 2, y + a.h / 2)) continue;
    hang(name, x, z, d, y);
    spots.push([cx, y, cz]);
    // a second plate a metre along the same wall
    if (beside && spare(beside)) {
      const b = byName.get(beside), ax = Math.abs(dz), az = Math.abs(dx), way = r() < 0.5 ? 1 : -1, X = x + ax * way, Z = z + az * way, by = s.wl + 1.57;
      if (flat(X, Z, d, s.lo, by - b.h / 2, by + b.h / 2, 1) && !inTheWay(cx + ax * way, cz + az * way, by - b.h / 2, by + b.h / 2)) hang(beside, X, Z, d, by);
    }
  }
  // (and one that such a landing now covers is left out)
  return out.filter((m) => { const x = Math.floor(m.x + m.nx * 0.5), z = Math.floor(m.z + m.nz * 0.5), top = m.y + m.h / 2; for (let k = -1; k <= 1; k++) if (F.thick?.get(F.at(x + k * Math.abs(m.nz), z + k * Math.abs(m.nx)))?.some(([was, hi]) => hi < top + 0.3 && was > m.y)) return false; return true; });
}
