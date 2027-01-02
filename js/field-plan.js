// STAGE 1, first part: the lie of the land. What is solid and what is open, how high the ground lies, the passages and chambers cut
// out of it, the pools and their water. It gives a first terrain; js/field-trim.js then mends whatever that has of faults, and
// js/field-grow.js says in what order. F: the Field that is being made
import { SIZE, HALF, STEP, TERRACE, levelBy, between, BLOCK } from './field-size.js';
import { combWalls, jogs, SIDES } from './field-comb.js';
import { hash2, mulberry32 } from './rng.js';
import { bordersOf, sameBorders, layDistricts, levelReaches, reachOf, sidesOf } from './field-districts.js';
import { dealtTo } from './field-deal.js';
import { LOOKS, lookOf, mainLook, numberOf } from './field-looks.js';
import { layStairs, layPoolSteps, keepWays, trimPools } from './field-plates.js';
import { sitesOf, markOf, EXIT_MARK, PITCH } from './field-areas.js';

const CELL = 8, B = 4, NB = SIZE / B, N = SIZE * SIZE, D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], r1 = (v) => Math.round(v * 10) / 10;

// the start and the landmarks: in endless mode one hall per area (alternating north/south so adjacent halls are >= 300 m apart,
// with the exit in the opposite corner of the last area); in a closed square arranged round the whole square
export function layMarks(F) {
  const r = mulberry32(hash2(F.seed, 1, 2, 9100)), q = HALF * 0.52, turn = Math.floor(r() * 4), way = r() < 0.5 ? 1 : -1;
  const spot = (k, j) => { const a = ((turn + way * k) * Math.PI) / 2 + Math.PI / 4, s = CELL; return [s * Math.round((Math.cos(a) * q * Math.SQRT2 + (r() - 0.5) * j) / s) + 4, s * Math.round((Math.sin(a) * q * Math.SQRT2 + (r() - 0.5) * j) / s) + 4]; };
  const lift = r() < 0.5 ? 1 : -1, high = [2.4, -4.8, 4.8, 7.2, -2.4, 0];
  if (F.area) {
    // well away from the borders; flip comes from F.base so neighbouring areas always alternate north and south
    const flip = hash2(F.base, 1, 2, 9105) & 1 ? 1 : -1, near = (v) => 4 + 8 * Math.round((v * PITCH + (r() - 0.5) * 14) / 8);
    F.start = !F.area.begins ? null : [4 + 8 * Math.round((r() - 0.5) * 2), 4 + 8 * Math.round((r() - 0.5) * 2)];
    // (where the areas round this one would then see another border than it does, they stand somewhere else)
    const grid = { seed: F.base, sites: sitesOf(F.base, F.area.i, F.area.j), here: [F.area.i, F.area.j], open: F.area.open };
    const seen = (fixed) => bordersOf((a, b, s) => F.u(a, b, s), (s, x, z, w) => F.wide(s, x, z, w), { salt: 9310, fixed, grid }), theirs = F.area.marks.length && seen([]);
    for (let t = 0; t < 40; t++) {
      F.marks = F.area.marks.map((n, k) => ({ n, kind: markOf(n, F.halls).kind, x: near(k || F.area.begins ? 0.2 : -0.2), z: near((n % 2 === 0 ? 0.13 : -0.13) * flip), y: high[n] * lift }));
      if (!F.marks.length || sameBorders(theirs, seen([...(F.start ? [F.start] : []), ...F.marks.map((m) => [m.x, m.z])]))) break;
      F.moves = t + 1;
    }
    return;
  }
  const at = [spot(0, 40), spot(1, 50), spot(2, 50), spot(3, 50)];
  const closed = [0, 1, 3, EXIT_MARK];
  const level = [2.4 * lift, -4.8 * lift, 7.2 * lift, 0].map((v) => Math.max(-7.2, Math.min(7.2, v)));
  F.start = [4 + 8 * Math.round((r() - 0.5) * 3), 4 + 8 * Math.round((r() - 0.5) * 3)];
  F.marks = at.map(([x, z], k) => ({ n: closed[k], kind: markOf(closed[k], F.halls).kind, x, z, y: level[k] }));
}

// The one reach of an area that is a room unlike the rest: of a fair size, well inside the area (the next one knows nothing of it), and
// no part of a hall. -1: there is none
function rareReach(F, D, fixed) {
  if (!F.area) return -1;
  const size = D.sites.map(() => 0);
  for (let i = 0; i < N; i++) if (!D.solid[i]) size[reachOf(D, i)]++;
  let best = -1, worth = -Infinity;
  D.sites.forEach(({ x, z, mine }, k) => {
    if (k < fixed.length || !mine || D.hall?.includes(k) || Math.max(Math.abs(x), Math.abs(z)) > 74 || size[k] < 240 || fixed.some(([a, b]) => Math.hypot(a - x, b - z) < 26)) return;
    const v = F.u(k, 1, 9742) - Math.abs(size[k] - 480) / 480;
    if (v > worth) { best = k; worth = v; }
  });
  return best;
}

// thick solid between the reaches of open space (js/field-districts.js); inside a reach a few of v1's smaller regions are
// solid too, and some stop short of the ceiling
export function layMass(F, view) {
  const { area } = F, fixed = [...(F.start ? [F.start] : []), ...F.marks.map((m) => [m.x, m.z])], f0 = F.start ? 1 : 0;
  const D = layDistricts((a, b, s) => F.u(a, b, s), (s, x, z, w) => (area ? F.wide(s, x, z, w) : F.noise(s, x, z, w)), { salt: 9310, fixed, view, grid: area && { seed: F.base, sites: sitesOf(F.base, area.i, area.j), here: [area.i, area.j], open: area.open, along: F.marks.length ? [area.from, area.to] : null } });
  F.necks = D.links.map(({ at, axis, w, narrow }) => ({ x: at[0], z: at[1], axis, w, narrow }));
  const { level, h } = levelReaches(D, ({ x, z }, k) => (k < f0 ? 0 : k < fixed.length ? F.marks[k - f0].y : TERRACE * Math.round((F.noise(9201, x, z, 88) - 0.5) * between(22, 33, F.far(x, z)) / TERRACE - 2 * F.far(x, z))));
  const rare = rareReach(F, D, fixed);
  F.h = h; F.reaches = D.sites.map(({ x, z }, k) => ({ x, z, y: r1(level[k]), ...character(F, k, 0, F.far(x, z), k === rare ? numberOf(dealtTo(F.base, area.i, area.j).rare) : k < fixed.length ? mainLook(x + F.ox) : lookOf(F.base, x + F.ox, z + F.oz)) })); F.sides = sidesOf(D); F.own = new Uint8Array(N);
  if (area) {
    F.gates = D.links.filter((L) => L.gate).map((L) => ({ x: L.at[0], z: L.at[1], axis: L.axis, w: L.w, dir: L.gate.dir }));
    const gateOf = (dir) => F.gates.find((g) => g.dir[0] === dir[0] && g.dir[1] === dir[1]);
    for (let i = 0; i < N; i++) if (!D.sites[reachOf(D, i)].mine) F.foreign[i] = 1;
    const about = (i, n) => { const x = i % SIZE, z = Math.floor(i / SIZE); for (let c = Math.max(0, z - n); c <= Math.min(SIZE - 1, z + n); c++) for (let a = Math.max(0, x - n); a <= Math.min(SIZE - 1, x + n); a++) F.keep[c * SIZE + a] = 1; };
    for (let i = 0; i < N; i++) if (F.foreign[i] && !F.foreign[i - 1] !== !F.foreign[i + 1]) about(i, 2); else if (F.foreign[i]) F.keep[i] = 1; else if (F.foreign[i - SIZE] || F.foreign[i + SIZE]) about(i, 2);
    // agreed: the ways through the gates, which both areas work out. sill: of those, the tiles about the line between them,
    // with the one ceiling both give them, from nothing but what has been agreed on
    F.agreed = new Uint8Array(N); F.sill = new Map();
    const atLine = (i) => { for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) if (F.foreign[i + a + c * SIZE] !== F.foreign[i]) return true; return false; };
    for (const L of D.links) if (L.gate) {
      if (L.gate.over) {
        const { up, wide, head } = L.gate.over, w = Math.min(wide, L.w);
        (F.overs ??= []).push({ axis: L.axis, from: L.ends[0] - HALF, to: L.ends[1] - HALF, side: L.s0 + ((L.w - w) >> 1) - HALF, w, y: r1(Math.max(L.gate.ya, L.gate.yb) + up), head, dir: L.gate.dir });
      }
      const { ya, yb } = L.gate, high = Math.max(ya, yb), lintel = r1(L.narrow ? high + L.low : Math.max(high + 2.8, Math.min(high + 3.6, Math.min(ya, yb) + 5.2)));
      for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = L.s0 - 30; s < L.s0 + L.w + 30; s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p; if (s >= 0 && s < SIZE && D.way[i]) {
        F.keep[i] = 1; F.agreed[i] = 1;
        // (and what lies open just over the line from it, which only the other area knows to be open)
        if (atLine(i)) for (const o of [i, i + 1, i + 2, i - 1, i - 2, i + SIZE, i + 2 * SIZE, i - SIZE, i - 2 * SIZE]) if (o === i || F.foreign[o] !== F.foreign[i]) F.sill.set(o, Math.max(lintel, F.sill.get(o) ?? lintel));
      } }
    }
    // without a landmark the line goes from gate to gate, to all of them
    const from = area.begins ? null : (area.from && gateOf(area.from)) || F.gates[0];
    if (from) { F.from = from; F.start = [from.x, from.z]; }
    F.stops = area.marks.length ? [area.to && gateOf(area.to)].filter(Boolean) : F.gates.filter((g) => g !== from);
    if (!F.start) F.start = [F.reaches[0].x, F.reaches[0].z].map(Math.round);   // (no gate at all: closed)
  }
  // (none of those stands in the way of a gate)
  const before = new Set();
  for (const g of F.gates ?? []) for (let c = -26; c <= 26; c++) for (let a = -8; a <= 8; a++) { const x = g.x + (g.axis ? a : c), z = g.z + (g.axis ? c : a); if (F.inside(x, z)) before.add(F.regions.tileId(x, z)); }
  for (const m of F.marks) m.y = r1(F.h[F.at(m.x, m.z)]);
  for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) {
    const i = F.at(x, z), rim = Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z);
    F.own[i] = reachOf(D, i);
    if (rim < 4 || D.solid[i] || (F.foreign[i] && !D.way[i])) { F.mass[i] = 1; continue; }
    if (D.way[i]) { F.cap[i] = D.cap[i]; continue; }
    const id = F.regions.tileId(x, z);
    if (id % 2 && !before.has(id) && hash2(F.seed, id % 65536, Math.floor(id / 65536), 9301) / 4294967296 < 0.07) F.mass[i] = 1;
  }
  // the steps in which the sides of a gate fall back leave cracks a metre wide against the rock. Both areas know the rock
  // and the way, so both fill them: blind ones only, two tiles or more
  if (area) {
    const shared = new Set(), rock = (i) => (D.solid[i] && !D.way[i]) || shared.has(i);
    for (let pass = 0; pass < 4; pass++) {
      const fill = [];
      for (const i of F.agreed.keys()) {
        if (!F.agreed[i] || rock(i)) continue;
        for (const [e, f] of [[1, SIZE], [SIZE, 1]]) {
          const crack = (j) => F.agreed[j] && !rock(j) && rock(j + e) && rock(j - e);
          if (!crack(i) || crack(i - f)) continue;   // (from its first tile)
          const run = [i];
          while (crack(run.at(-1) + f)) run.push(run.at(-1) + f);
          if (run.length >= 2 && (rock(i - f) || rock(run.at(-1) + f))) fill.push(...run);
        }
      }
      if (!fill.length) break;
      for (const i of fill) { shared.add(i); F.mass[i] = 1; F.cap[i] = NaN; F.sill.delete(i); }
    }
  }
  for (const m of F.marks) clearRound(F, m.x, m.z, 13);
  if (!area || area.begins) layStart(F);
  if (D.hall) layHall(F, D, level);
  if (area) { F.shut ??= new Set(); for (let i = 0; i < N; i++) if (F.foreign[i] && F.mass[i]) F.shut.add(i); }
}

// look: what it is made of (js/field-looks.js). Some of those say what else the place is to be like
// What a reach is like: one kind of water, one thing that repeats, one height of ceiling. Nothing changes within it
//   water  sheet wall to wall, crossed on causeways; basin with a deck all round; wade everywhere, the way too; or none
//   sun    the windows in its walls, small and far apart: capsules, sashes in storeys, portholes, a single one; or none
//   motif  round, square or funnel columns, or bare
export function character(F, k, land, far, look) {
  const u = (n) => F.u(k, n, 9320 + land * 7), pick = (v, list) => { for (const [name, share] of list) if ((v -= share) < 0) return name; return list.at(-1)[0]; };
  return {
    water: pick(u(1), [['sheet', between(0.48, 0.36, far)], ['basin', between(0.18, 0.04, far)], ['wade', between(0.24, 0.56, far)], ['none', between(0.1, 0.04, far)]]), deep: [0.8, 1.2, 1.6, 2.8][Math.min(3, Math.floor(u(2) * 4 + 1.6 * far))],
    motif: pick(u(3), [['round', between(0.16, 0.22, far)], ['square', between(0.18, 0.26, far)], ['funnel', between(0.1, 0.14, far)], ['bare', 1]]), thick: 0.35 + 0.3 * u(4), gap: u(5) < 0.5 ? 6 : 8,
    tall: r1(between([3.4, 3.8, 4.4, 5.2, 6.8][Math.floor(u(6) * 5)], [2.8, 2.8, 3.2, 7.2, 9.2][Math.floor(u(6) * 5)], far)), lamps: pick(u(8), LOOKS[look].lit), sun: u(9) < 0.75 ? pick(u(10), [['capsule', 0.4], ['sash', 0.32], ['round', 0.12], ['lone', 0.16]]) : null, narrow: u(7) < between(0.5, 0.95, far),   // narrow: its causeways are two metres wide, not four
    ...LOOKS[look].room, look,
  };
}

// The hall one only looks into (js/field-districts.js pickHall): black water a good way under the sills, a high ceiling, and
// wide openings from the places round it. A sill is a drop nobody steps down, so it needs no wall
function layHall(F, D, level) {
  const views = D.links.filter((L) => L.view !== undefined), low = Math.min(...views.map((L) => level[L.view])), high = Math.max(...views.map((L) => level[L.view]));
  const wl = r1(low - 1.6), V = (F.vast = { of: D.hall, wl, top: r1(Math.max(high + 5.6, low + 8.4 + 2.4 * F.u(D.hall[0], 1, 9351))), tiles: [], sills: [] });
  F.vista = new Uint8Array(N); F.shut ??= new Set();
  const sill = new Map();
  for (const L of views) for (let p = L.ends[0]; p < L.ends[1]; p++) {
    // (its own opening only, and nothing that has been agreed on with a neighbour)
    const off = Math.max(0, Math.ceil((Math.abs(p + 0.5 - L.waist) - 2) / 3)) * 3 + 3;
    for (let s = L.s0 - off; s < L.s0 + L.w + off; s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p; if (s >= 0 && s < SIZE && D.way[i] && !F.mass[i] && !F.agreed?.[i]) sill.set(i, r1(level[L.view])); }
  }
  for (const [i, y] of sill) { F.h[i] = y; F.cap[i] = 4; F.shut.add(i); }
  for (let i = 0; i < N; i++) if (D.hall.includes(F.own[i])) {
    const z = Math.floor(i / SIZE), x = i % SIZE;
    if (sill.has(i) || Math.min(x, z, SIZE - 1 - x, SIZE - 1 - z) < 5 || D.solid[i]) continue;
    F.mass[i] = 0; F.cap[i] = NaN; F.vista[i] = 1; F.h[i] = r1(wl - 3.2); F.wl[i] = wl; F.shut.add(i); V.tiles.push(i);
  }
  for (const k of D.hall) Object.assign(F.reaches[k], { y: low, water: 'none', motif: 'hall', sun: 'sash', lamps: 'all', tall: r1(V.top - low) });
  // the row of tiles over the drop, opening by opening: there the piers of an arcade stand
  for (const L of views) {
    const inner = D.hall.includes(D.own[L.axis ? (L.p1 + 1) * NB + L.l : L.l * NB + L.p1 + 1]), p = inner ? L.ends[1] - 1 : L.ends[0], dir = inner ? 1 : -1;
    let run = [];
    const close = () => { if (run.length >= 5) V.sills.push({ axis: L.axis, p: p - HALF, dir, from: run[0], to: run.at(-1) + 1, y: r1(level[L.view]), top: r1(level[L.view] + 4) }); run = []; };
    for (let s = L.s0 - 30; s < L.s0 + L.w + 30; s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p; if (sill.get(i) === r1(level[L.view]) && F.vista[i + (L.axis ? dir * SIZE : dir)] && !V.sills.some((q) => q.axis === L.axis && q.p === p - HALF && s - HALF >= q.from && s - HALF < q.to)) run.push(s - HALF); else close(); }
    close();
  }
}

const HALL_CLEAR = 15, DOOR_CLEAR = 34;   // m between the walls of the room one begins in, its door, and the middle of the first hall

// where one begins there is a single picture: one way along a wall, a wide sheet of dark
// water beside it, one bright opening at its end
function layStart(F) {
  const [sx, sz] = F.start, m = F.marks.find((q) => q.n === 0) ?? F.marks[0], c = [sx + 2, sz + 2], len = 30, first = Math.abs(m.x - sx) > Math.abs(m.z - sz) ? 0 : 1, hand = F.u(1, 2, 9331) < 0.5 ? 1 : -1;
  // towards the landmark if it can be; but its walls keep off the great hall, or they would stand in the middle of it, and its door does
  // not give onto it, or one is there before one has seen anything
  const from = (axis, dir, side) => { const p = (axis ? m.z - c[1] : m.x - c[0]) * dir, s = (axis ? m.x - c[0] : m.z - c[1]) * side, off = (v, lo, hi) => Math.max(0, lo - v, v - hi); return Math.min(Math.hypot(off(p, -8, len + 3), off(s, -8, 24)), Math.hypot(off(p, 8, 14), off(s, 20, 47)), Math.hypot(p - 27, s + 12) - DOOR_CLEAR + HALL_CLEAR); };
  const ways = [first, 1 - first].flatMap((axis) => [hand, -hand].map((side) => [axis, Math.sign(axis ? m.z - sz : m.x - sx) || 1, side])), ALL = [...ways, ...ways.map(([axis, dir, side]) => [axis, -dir, side])];
  const [axis, dir, side] = ALL.find((w) => from(...w) >= HALL_CLEAR) ?? ALL.reduce((p, q) => (from(...q) > from(...p) ? q : p)), a = side > 0 ? -4 : -20, b = a + 24, H = (F.hall = { axis, dir, x: c[0], z: c[1], len, side });   // the lane runs in the middle of a 4 m block
  const tile = (p, s) => { const q = dir > 0 ? p : -1 - p; return axis ? [c[0] + s, c[1] + q] : [c[0] + q, c[1] + s]; };
  H.tiles = []; F.shut = new Set();   // no way is cut through the walls of it
  for (let p = -8; p < len + 3; p++) for (let s = a - 4; s < b + 4; s++) {
    const [x, z] = tile(p, s);
    if (Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z) < 5) continue;
    const i = F.at(x, z), door = p >= len - 5 && p < len - 1;   // the way out lies round the corner: only its light is seen
    F.own[i] = 0; F.h[i] = F.reaches[0].y;
    if (p >= -6 && p < len && s >= a && s < b) { F.mass[i] = 0; F.cap[i] = NaN; H.tiles.push(i); } else if (door && (side > 0 ? s < a : s >= b)) { F.mass[i] = 0; F.cap[i] = 3; } else { F.mass[i] = 1; F.shut.add(i); }
  }
  const out = side > 0 ? a - 4 : b + 3;   // the last row of the doorway
  for (let q = 1; q <= 9; q++) for (let p = len - 8; p < len + 2; p++) { const [x, z] = tile(p, out - side * q); if (Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z) >= 5) { const i = F.at(x, z); F.mass[i] = 0; F.cap[i] = NaN; F.own[i] = 0; F.h[i] = F.reaches[0].y; } }
  // and across the water a channel runs off into the dark, nobody knows where to
  for (let q = 0; q < 26; q++) for (let p = 9; p < 13; p++) { const [x, z] = tile(p, side > 0 ? b + q : a - 1 - q); if (Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z) < 5) break; const i = F.at(x, z); F.mass[i] = 0; F.cap[i] = NaN; F.own[i] = 0; F.h[i] = F.reaches[0].y; H.tiles.push(i); for (const e of [-1, 1]) { const [X, Z] = tile(p + (p === 9 ? -1 : 1), side > 0 ? b + q + (e > 0 && q === 25 ? 1 : 0) : a - 1 - q - (e > 0 && q === 25 ? 1 : 0)); if ((p === 9 || p === 12) && F.inside(X, Z)) F.mass[F.at(X, Z)] = 1; } }
  for (let p = 8; p < 14; p++) { const [x, z] = tile(p, side > 0 ? b + 26 : a - 27); if (F.inside(x, z)) F.mass[F.at(x, z)] = 1; }
  [H.lx, H.lz] = tile(len - 3, out - side * 4);
  H.path = []; for (let p = -4; p < len; p++) for (let s = -2; s < 2; s++) H.path.push(F.at(...tile(p, s)));
  F.start = c;
  const f = side > 0 ? -1 : 1;   // here they stand beyond the water
  Object.assign(F.reaches[0], { facing: [0, 2, 1, 3].indexOf(D4.findIndex(([a, b]) => (axis ? a === f && !b : b === f && !a))), water: 'sheet', deep: 1.6, motif: 'square', sun: 'capsule', thick: 0.4, gap: 6, tall: 5.2 });
}

function clearRound(F, x, z, r) { for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) if (F.inside(a, c) && Math.min(a + HALF, c + HALF, HALF - 1 - a, HALF - 1 - c) >= 4) F.mass[F.at(a, c)] = 0; }

// the walls of the ground once all that is cut out of them is cut: no small jogs (js/field-comb.js)
export function comb(F) {
  const solid = F.mass.map((m) => (m === 1 ? 1 : 0)), hall = F.byHall(), near = (i) => { for (const d of [0, 1, -1, SIZE, -SIZE, 2, -2, 2 * SIZE, -2 * SIZE]) if (F.keep[i + d]) return true; return hall[i] === 1; };
  const free = (i) => { const x = i % SIZE, z = Math.floor(i / SIZE); return x > 5 && z > 5 && x < SIZE - 6 && z < SIZE - 6 && !near(i) && !F.vista?.[i] && !F.shut?.has(i); };
  const round = (i) => { const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return F.marks.some((m) => Math.abs(x - m.x) < 13 && Math.abs(z - m.z) < 13) || Math.hypot(x - F.start[0], z - F.start[1]) < 4; };
  F.combed = combWalls(solid, SIZE, { fill: (i) => free(i) && F.near[i] > 1 && !round(i) && F.cap[i] !== F.cap[i], cut: free, done: (i, from) => { F.h[i] = F.h[from]; F.cap[i] = F.cap[from]; F.own[i] = F.own[from]; } });
  for (let i = 0; i < N; i++) if (solid[i]) { F.mass[i] = 1; } else if (F.mass[i] === 1) F.mass[i] = 0;
}

// cheapest way over the 4 m blocks: straight on if it can, round a mass sooner than through it
function route(F, [ax, az], [bx, bz], dear = 60) {
  const cell = (v) => Math.floor((v + HALF) / B), s = cell(az) * NB + cell(ax), e = cell(bz) * NB + cell(bx), cost = new Float64Array(NB * NB * 4).fill(Infinity), from = new Int32Array(NB * NB * 4).fill(-1), q = [];
  const push = (c, k) => { q.push([c, k]); let i = q.length - 1; while (i) { const p = (i - 1) >> 1; if (q[p][0] <= q[i][0]) break; [q[p], q[i]] = [q[i], q[p]]; i = p; } };
  const pop = () => { const o = q[0], l = q.pop(); if (q.length) { q[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= q.length) break; if (c + 1 < q.length && q[c + 1][0] < q[c][0]) c++; if (q[i][0] <= q[c][0]) break; [q[i], q[c]] = [q[c], q[i]]; i = c; } } return o; };
  for (let d = 0; d < 4; d++) { cost[s * 4 + d] = 0; push(0, s * 4 + d); }
  while (q.length) {
    const [c, k] = pop(), b = k >> 2, d = k & 3;
    if (c > cost[k]) continue;
    if (b === e) { const out = []; for (let p = k; p >= 0; p = from[p]) { const v = p >> 2; if (out.at(-1) !== v) out.push(v); } return out.reverse().map((v) => [(v % NB) * B - HALF + 2, Math.floor(v / NB) * B - HALF + 2]); }
    const x = b % NB, z = Math.floor(b / NB), y = F.h[F.at(x * B - HALF + 2, z * B - HALF + 2)];
    D4.forEach(([dx, dz], n) => {
      const X = x + dx, Z = z + dz;
      if (X < 1 || Z < 1 || X >= NB - 1 || Z >= NB - 1) return;
      const i = F.at(X * B - HALF + 2, Z * B - HALF + 2), w = c + 1 + (n === d ? 0 : 1.6) + (F.mass[i] ? dear : 0) + (F.shut?.has(i) ? 4000 : 0) + Math.abs(F.h[i] - y) * 0.5, t = (Z * NB + X) * 4 + n;
      if (w < cost[t]) { cost[t] = w; from[t] = k; push(w, t); }
    });
  }
  return [];
}

export function layLane(F) {
  F.way = [];
  let p = F.start;
  for (const m of F.marks) { m.step = F.way.length; const r = route(F, p, [m.x, m.z]); F.way.push(...(F.way.length ? r.slice(1) : r)); p = [m.x, m.z]; m.step = F.way.length - 1; }
  for (const g of F.stops ?? []) { const r = route(F, p, [g.x, g.z]); F.way.push(...(F.way.length ? r.slice(1) : r)); p = [g.x, g.z]; }
  const q = [];
  for (let k = 0; k + 1 < F.way.length; k++) {
    const [ax, az] = F.way[k], [bx, bz] = F.way[k + 1];
    for (let t = 0; t <= B; t++) for (const [ox, oz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
      const x = ax + (Math.sign(bx - ax) * t) + ox, z = az + (Math.sign(bz - az) * t) + oz, i = F.at(x, z);
      if (!F.lane[i]) { F.lane[i] = 1; F.near[i] = 0; q.push([x, z]); }
    }
  }
  for (const [x, z] of q) { const n = F.near[F.at(x, z)]; if (n < 40) for (const [dx, dz] of D4) if (F.inside(x + dx, z + dz) && F.near[F.at(x + dx, z + dz)] === 255) { F.near[F.at(x + dx, z + dz)] = n + 1; q.push([x + dx, z + dz]); } }
  // where no way leads through a mass it makes one: a squeeze
  for (let i = 0; i < N; i++) if (F.near[i] <= 1 && F.mass[i] && !F.keep[i]) { F.mass[i] = 0; F.cap[i] = 2.8; }
}

// the plates keep their level; broad stairs join them
export function settle(F) {
  const { mask, stairs } = layStairs(F.h, (i) => !F.mass[i] && !F.keep[i] && !F.vista?.[i], (k) => F.u(k, 1, 9402), 0.1);
  F.stairMask = mask; F.flights = stairs;
  // where the lane itself comes to a drop there is always a stair, as wide as the lane, let into the higher side
  const q = [];
  for (let i = 0; i < N; i++) if (F.near[i] <= 1) q.push(i);
  // (where the lane turns is a level landing, so that every flight is straight)
  const turn = new Map();
  F.way.forEach(([x, z], k) => { const p = F.way[k - 1], n = F.way[k + 1]; if (p && n && (n[0] - x !== x - p[0] || n[1] - z !== z - p[1])) for (let c = -2; c < 2; c++) for (let a = -2; a < 2; a++) turn.set(F.at(x + a, z + c), [x, z]); });
  const lower = (o, y) => { if (F.mass[o] || F.keep[o] || F.near[o] > 1 || F.h[o] <= y + 0.01) return; F.h[o] = r1(y); mask[o] = 5; q.push(o); };
  // (never onto the lane one begins on: where waiting for a corner would carry a flight there, the flights within
  // so many metres of it are laid as they come)
  const hall = F.hall?.path ?? [], was = [F.h.slice(), mask.slice(), q.length], level = hall.map((i) => F.h[i]);
  for (const far of [0, 24, 40, Infinity]) {
  for (const i of q) for (const [dx, dz] of D4) {
    const o = i + dx + dz * SIZE;
    if (F.near[o] > 1 || F.mass[o] || F.h[o] <= F.h[i] + STEP + 0.01) continue;
    // (where it turns before the top of a flight it stays level, round the corner, and climbs in one piece beyond)
    const near = far && Math.hypot((o % SIZE) - HALF - F.hall.x, Math.floor(o / SIZE) - HALF - F.hall.z) < far;
    const rows = near ? 0 : Math.round((F.h[o] - F.h[i]) / STEP); let soon = false;
    for (let k = 0; k < rows && !soon; k++) { const b = o + (dx + dz * SIZE) * k; soon = turn.has(b) && F.h[b] > F.h[i] + STEP + 0.01; }
    const y = F.h[i] + (soon ? 0 : STEP), T = turn.get(o);
    if (T) { for (let c = -2; c < 2; c++) for (let a = -2; a < 2; a++) lower(F.at(T[0] + a, T[1] + c), y); } else lower(o, y);
  }
  if (hall.every((i, k) => F.h[i] === level[k]) || far === Infinity) return;
  F.h.set(was[0]); mask.set(was[1]); q.length = was[2];
  }
}

// Would a way two metres wide that comes out on tile (x, z), going (dx, dz), have straight wall on both sides of it for `side` metres?
function inWall(F, x, z, dx, dz, side) {
  return Array.from({ length: 2 * side }, (_, n) => (n < side ? n - side : n - side + 2)).every((n) => { const a = x + (dz ? n : 0), c = z + (dx ? n : 0); return F.inside(a, c) && !F.mass[F.at(a, c)] && F.mass[F.at(a - dx, c - dz)]; });
}

// a chamber in the thick of a mass, with one narrow way in from open ground
export function cutChambers(F) {
  F.doorways = new Set();   // the tiles of the ways into them
  const kept = (a, c) => { for (let q = 0; q < B; q++) for (let p = 0; p < B; p++) if (F.keep[F.at(a * B - HALF + p, c * B - HALF + q)]) return true; return false; };
  const seen = new Uint8Array(NB * NB), solid = (a, c) => a > 0 && c > 0 && a < NB - 1 && c < NB - 1 && D4.concat([[0, 0]]).every(([p, q]) => F.mass[F.at(a * B - HALF + 2 + p, c * B - HALF + 2 + q)] === 1) && !kept(a, c);
  for (let c = 1; c < NB - 1; c++) for (let a = 1; a < NB - 1; a++) {
    if (seen[c * NB + a] || !solid(a, c)) continue;
    let best = null;
    for (let d = 2; d <= 6; d++) for (let w = 2; w <= 6; w++) { let ok = true; for (let q = 0; q < d && ok; q++) for (let p = 0; p < w && ok; p++) ok = solid(a + p, c + q) && !seen[(c + q) * NB + a + p]; if (ok && w * d >= 6 && (!best || w * d > best.w * best.d)) best = { w, d }; }
    if (!best) continue;
    for (let q = 0; q < best.d; q++) for (let p = 0; p < best.w; p++) seen[(c + q) * NB + a + p] = 1;
    const x0 = a * B - HALF + 1, z0 = c * B - HALF + 1, x1 = x0 + best.w * B - 2, z1 = z0 + best.d * B - 2;   // two metres of mass left between any two, one at the face
    const doors = [];
    for (let t = 2; t < x1 - x0 - 3; t++) doors.push([x0 + t, z0 - 1, 0, -1], [x0 + t, z1, 0, 1]);
    for (let t = 2; t < z1 - z0 - 3; t++) doors.push([x0 - 1, z0 + t, -1, 0], [x1, z0 + t, 1, 0]);
    const fit = [];
    for (const [x, z, dx, dz] of doors) for (let k = 1; k < 7; k++) {
      const X = x + dx * k, Z = z + dz * k;
      if (!F.inside(X, Z) || !F.inside(X + (dz ? 1 : 0), Z + (dx ? 1 : 0))) break;
      const i = F.at(X, Z), j = F.at(X + (dz ? 1 : 0), Z + (dx ? 1 : 0));
      if (F.keep[i] || F.keep[j] || F.vista?.[i] || F.vista?.[j]) break;
      if (F.mass[i] || F.mass[j]) { if (F.mass[i] && F.mass[j]) continue; break; }
      if (Math.abs(F.h[i] - F.h[j]) < 0.01) fit.push({ x, z, dx, dz, k, y: F.h[i] });
      break;
    }
    if (!fit.length || F.u(a, c, 9601) > 0.2) continue;
    // (not in a corner, within or without: wall on either side of it, if there is such a place, and as long as will not be evened out)
    const n0 = Math.floor(F.u(a, c, 9602) * fit.length), from = [...fit.slice(n0), ...fit.slice(0, n0)], within = (q) => (q.dz ? Math.min(q.x - x0, x1 - 2 - q.x) : Math.min(q.z - z0, z1 - 2 - q.z)), set = (side) => from.find((q) => within(q) >= side && inWall(F, q.x + q.dx * q.k, q.z + q.dz * q.k, q.dx, q.dz, side)), D = set(BLOCK) ?? set(3) ?? set(2) ?? fit[n0], sink = F.u(a, c, 9603) < 0.45 ? 0.8 : 0, y = D.y, tall = r1(2.8 + 2.8 * F.u(a, c, 9604));
    for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const i = F.at(x, z), n = Math.min(x - x0, z - z0, x1 - 1 - x, z1 - 1 - z); F.mass[i] = 0; F.h[i] = r1(y - Math.min(sink, STEP * Math.max(0, n))); F.cap[i] = tall + (y - F.h[i]); }
    for (let k = 0; k < D.k; k++) for (let s = 0; s < 2; s++) { const i = F.at(D.x + D.dx * k + (D.dz ? s : 0), D.z + D.dz * k + (D.dx ? s : 0)); F.mass[i] = 0; F.h[i] = y; F.cap[i] = 2.4; F.doorways.add(i); }
    F.chambers.push({ x0, z0, x1, z1, y, sink, door: D });
  }
}

// One great sheet of water to a reach instead of many small pools. Causeways lead over it from every neck to the middle, and
// they run together with the lane where they can
export function sinkPools(F) {
  F.pool = new Uint8Array(N); F.rim = new Float32Array(N); F.walk = new Uint8Array(N);
  for (const i of F.vast?.tiles ?? []) { F.pool[i] = 1; F.rim[i] = F.vast.wl; }
  for (let i = 0; i < N; i++) if (F.near[i] <= 1) F.walk[i] = F.near[i] ? 1 : 2;
  for (const i of F.hall?.path ?? []) F.walk[i] = 2;
  // dry ground at the foot of each landmark: wide ring for core and skylight (skylight cuts its central pool right after)
  const dryHall = new Uint8Array(N);
  for (const m of F.marks) {
    const w = m.kind === 'inverted' || m.kind === 'abyss' ? 13 : m.kind === 'skylight' ? 8 : m.kind === 'ring' ? 7 : m.kind === 'core' ? 5 : 3;
    for (let c = -w; c <= w; c++) for (let a = -w; a <= w; a++) if (F.inside(m.x + a, m.z + c)) {
      const idx = F.at(m.x + a, m.z + c);
      F.walk[idx] = 2;
      if (m.kind === 'inverted' || m.kind === 'ring' || m.kind === 'abyss') dryHall[idx] = 1;
    }
  }
  for (const n of F.necks) {
    const near = F.reaches.map((R, k) => [Math.hypot(R.x - n.x, R.z - n.z), k]).sort((a, b) => a[0] - b[0]).slice(0, 2);
    for (const [, k] of near) {
      const w = (k === 0 && F.hall) || F.foreign[F.at(Math.max(-HALF, Math.min(HALF - 1, Math.floor(F.reaches[k].x))), Math.max(-HALF, Math.min(HALF - 1, Math.floor(F.reaches[k].z))))] ? [] : route(F, [n.x, n.z], [F.reaches[k].x, F.reaches[k].z]);
      for (let q = 0; q + 1 < w.length; q++) { const [ax, az] = w[q], [bx, bz] = w[q + 1]; for (let t = 0; t <= B; t++) for (let a = -2; a < 2; a++) for (let c = -2; c < 2; c++) { const i = F.at(ax + Math.sign(bx - ax) * t + a, az + Math.sign(bz - az) * t + c); F.walk[i] = Math.max(F.walk[i], a > -2 && a < 1 && c > -2 && c < 1 ? 2 : 1); } }
    }
  }
  const wall = fromWall(F), ok = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const R = F.reaches[F.own[i]];
    if (F.mass[i] || F.keep[i] || F.vista?.[i] || dryHall[i] || F.cap[i] === F.cap[i] || R.water === 'none' || (R.water !== 'wade' && F.walk[i] > (R.narrow ? 1 : 0)) || (R.water === 'basin' && wall[i] < 5)) continue;
    let flat = true;
    for (let c = -1; c <= 1 && flat; c++) for (let a = -1; a <= 1; a++) { const o = i + a + c * SIZE; if (!F.mass[o] && (Math.abs(F.h[o] - F.h[i]) > 0.01 || F.own[o] !== F.own[i])) { flat = false; break; } }
    if (flat) ok[i] = 1;
  }
  trimPools(ok, SIZE);
  // their edges as straight as the walls: what is no pool counts as the rock here, and a jog becomes deck
  const deck = ok.map((v) => 1 - v);
  for (let n = 0; n < 6; n++) {
    // between two pools one can walk: three metres of deck, or more
    for (const d of [1, SIZE]) for (let i = SIZE * 4; i < N - SIZE * 4; i++) if (deck[i] && !deck[i - d]) { let l = 1; while (l < 3 && deck[i + d * l]) l++; if (l < 3 && ![0, 1].some((q) => q < l && F.mass[i + d * q])) for (; l < 3; l++) deck[i + d * l] = 1; }
    combWalls(deck, SIZE, { fill: () => true, cut: () => false });
    // what cannot be evened out, as a slant with one step too long, goes with the block of 4 x 4 it is in: a pool may always be smaller
    const left = jogs(deck, SIZE).map((q) => q.i + SIDES(SIZE)[q.k]);
    if (!left.length) break;
    for (const o of left) { const x = (o % SIZE) & ~3, z = Math.floor(o / SIZE) & ~3; for (let c = 0; c < 4; c++) for (let a = 0; a < 4; a++) deck[(z + c) * SIZE + x + a] = 1; }
  }
  for (let i = 0; i < N; i++) if (deck[i]) ok[i] = 0;
  trimPools(ok, SIZE);
  const tiles = new Set(), seen = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (!ok[s] || seen[s]) continue;
    const list = [s]; seen[s] = 1;
    for (const v of list) for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (ok[o] && !seen[o] && F.own[o] === F.own[s]) { seen[o] = 1; list.push(o); } }
    if (list.length < 40) continue;   // no puddles
    const R = F.reaches[F.own[s]], deep = R.water === 'wade' ? STEP : R.deep;
    for (const i of list) { F.rim[i] = F.h[i]; F.pool[i] = 1; tiles.add(i); }
    for (const i of list) F.h[i] = r1(F.rim[i] - deep);
  }
  keepWays(F.h, tiles, F.rim, (i) => !F.mass[i]);
  layPoolSteps(F.h, tiles, F.rim, (i) => !F.mass[i], (k) => F.u(Math.round(k * 2), 2, 9704));
  strand(F);
}

// things out in the deep water that lead nowhere: a bare platform, or a flight that climbs out of it and ends at the ceiling
function strand(F) {
  F.reaches.forEach((R, k) => {
    if (!['sheet', 'basin'].includes(R.water) || R.deep < 1 || F.u(k, 1, 9341) > 0.6) return;
    const stair = F.u(k, 2, 9341) < 0.55, axis = F.u(k, 3, 9341) < 0.5 ? 0 : 1, rows = Math.round((R.tall + R.deep - 0.6) / STEP), long = stair ? rows : 4, wide = stair ? 3 : 4;
    let best = null;
    for (let t = 0; t < 160; t++) {
      const x = Math.round(R.x + (F.u(k, t, 9342) - 0.5) * 44), z = Math.round(R.z + (F.u(k, t, 9343) - 0.5) * 44), list = [];
      let ok = true;
      for (let p = -3; p < long + 3 && ok; p++) for (let s = -3; s < wide + 3 && ok; s++) { const X = x + (axis ? s : p), Z = z + (axis ? p : s), i = F.inside(X, Z) ? F.at(X, Z) : -1; ok = i >= 0 && F.pool[i] === 1 && F.own[i] === k && Math.abs(F.h[i] - R.y + R.deep) < 0.01; if (p >= 0 && p < long && s >= 0 && s < wide) list.push([i, p]); }
      if (ok) { best = list; break; }
    }
    if (!best) return;
    for (const [i, p] of best) { F.h[i] = stair ? r1(R.y - R.deep + STEP * (p + 1)) : R.y; if (stair) F.cap[i] = Math.max(0.5, r1(R.y + R.tall - F.h[i])); F.pool[i] = F.h[i] < R.y - 0.2 ? 1 : 0; }
    (F.strays ??= []).push({ x: (best[0][0] % SIZE) - HALF, z: Math.floor(best[0][0] / SIZE) - HALF, stair, axis });
  });
}

function fromWall(F) {
  const d = new Uint8Array(N).fill(255), q = [];
  for (let i = 0; i < N; i++) if (F.mass[i]) { d[i] = 0; q.push(i); }
  for (const i of q) if (d[i] < 40) for (const [dx, dz] of D4) { const x = (i % SIZE) + dx, z = Math.floor(i / SIZE) + dz, o = z * SIZE + x; if (x >= 0 && z >= 0 && x < SIZE && z < SIZE && d[o] === 255) { d[o] = d[i] + 1; q.push(o); } }
  return d;
}

// every open piece of ground joins the rest: a passage is cut to it, or, when it is small, it is filled
export function join(F) {
  F.cuts = [];
  // what both areas work out stays as it is; but rock further than three metres from the line is nobody's but ours, and may be
  // opened when there is no other way to a large piece
  const inland = (o) => { if (F.foreign[o]) return false; for (let c = -3; c <= 3; c++) for (let a = -3; a <= 3; a++) if (F.foreign[o + a + c * SIZE]) return false; return true; }, loosened = new Set(), tried = new Set();   // (tried: a cut that would have to be made again met what is held, and leads nowhere)
  const held = (o, loose) => F.keep[o] && !(loose && inland(o));
  const gated = (list) => F.gates.some((g) => list.includes(F.at(g.x, g.z)));   // (a way over the border is never walled up for being small)
  for (let round = 0; round < 400; round++) {
    const got = F.flood(), done = new Uint8Array(N);
    let piece = null;
    for (let s = 0; s < N && !piece; s++) {
      if (F.mass[s] || got[s] || done[s] || F.pool[s]) continue;
      const list = [s]; done[s] = 1;
      for (const v of list) for (const [dx, dz] of D4) { const x = (v % SIZE) + dx, z = Math.floor(v / SIZE) + dz, o = z * SIZE + x; if (!F.mass[o] && !got[o] && !done[o] && Math.abs(F.h[o] - F.h[v]) < STEP + 0.01) { done[o] = 1; list.push(o); } }
      if (list.length < 50 && !gated(list)) { if (list.every((v) => D4.every(([dx, dz]) => F.mass[v + dx + dz * SIZE] || done[v + dx + dz * SIZE]))) for (const v of list) F.mass[v] = 1; continue; }
      piece = list;
    }
    if (!piece) return;
    // the nearest reached ground, as the crow flies, then a passage two metres wide, stepping as it goes
    let best = null;
    // (a large piece looks further, and may cross a basin on a causeway)
    for (const [reach, loose] of piece.length > 300 || gated(piece) ? [[60], [200], [60, true]] : [[60]]) if (!best && !(loose && loosened.has(piece[0]))) for (let k = 0; k < piece.length; k += reach > 60 ? 3 : 5) { const v = piece[k], x = v % SIZE, z = Math.floor(v / SIZE); for (const [dx, dz] of D4) for (let n = 1; n < reach; n++) { const X = x + dx * n, Z = z + dz * n, o = Z * SIZE + X; if (X < 4 || Z < 4 || X >= SIZE - 5 || Z >= SIZE - 5 || held(o, loose) || F.vista?.[o] || (F.pool[o] && !F.mass[o] && (reach < 100 || F.rim[o] - F.h[o] >= 4))) break; if (got[o] && !F.pool[o]) { const need = Math.ceil(Math.abs(F.h[o] - F.h[v]) / STEP - 0.01), c = n + Math.max(0, need - n) * 40; if ((!best || c < best.c) && !tried.has(`${[v, dx, dz, n]}`)) best = { c, x, z, dx, dz, n, a: F.h[v], b: F.h[o], need, loose }; break; } } }
    if (!best) {
      // (never the larger part for the sake of the smaller: then one comes in by another gate)
      const gate = piece.length > got.reduce((n, v) => n + v, 0) && F.gates.find((g) => { const o = F.at(g.x, g.z); return done[o] && piece.includes(o); });
      if (gate) { for (let v = 0; v < N; v++) if (got[v]) F.mass[v] = 1; F.from = gate; F.start = [gate.x, gate.z]; } else for (const v of piece) F.mass[v] = 1;
      continue;
    }
    tried.add(`${[best.z * SIZE + best.x, best.dx, best.dz, best.n]}`);
    if (best.loose) loosened.add(piece[0]);
    // where the drop is longer than the way, the steps run back into the higher side
    F.cuts.push([best.x - HALF, best.z - HALF, best.dx, best.dz, best.n, best.a, best.b, piece.length]);
    const { x, z, dx, dz, n, a, b, need } = best, back = Math.max(0, need - n) + 1, hi = a > b;
    for (let k = hi ? -back : 0; k <= n + (hi ? 0 : back); k++) for (let s = 0; s < 2; s++) {
      const X = x + dx * k + (dz ? s : 0), Z = z + dz * k + (dx ? s : 0), o = Z * SIZE + X;
      if (X < 4 || Z < 4 || X >= SIZE - 4 || Z >= SIZE - 4) continue;
      if (held(o, best.loose)) continue;
      const y = hi ? Math.min(a, b + STEP * Math.max(0, n - k)) : Math.min(b, a + STEP * Math.max(0, k)), was = F.mass[o];
      if (was) { F.mass[o] = 0; F.cap[o] = 2.6; F.h[o] = r1(y); } else if (hi ? k <= n : k >= 0) { F.h[o] = r1(y); F.pool[o] = 0; }
    }
  }
}

// each body of water has one level for the whole of it
export function pourWater(F) {
  // below its lowest rim
  const seenPool = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (!F.pool[s] || seenPool[s]) continue;
    const list = [s]; seenPool[s] = 1;
    let rim = Infinity, wet = false;
    for (const v of list) { if (F.wl[v] === F.wl[v]) wet = true; for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (F.mass[o]) continue; if (!F.pool[o]) rim = Math.min(rim, F.h[o]); else if (!seenPool[o]) { seenPool[o] = 1; list.push(o); } } }
    if (wet || rim === Infinity) continue;
    const y = levelBy(rim);
    for (const v of list) if (y > F.h[v] + 0.08) F.wl[v] = y;
  }
  // dry ground that was left lower than the water beside it belongs to that water, bed and all
  const low = (v) => !F.mass[v] && !F.pool[v] && !F.keep[v] && !F.foreign[v], held = [];
  for (let s = 0; s < N; s++) if (F.pool[s] && F.wl[s] === F.wl[s]) held.push(s);
  for (const s of held) for (const [dx, dz] of D4) { const v = s + dx + dz * SIZE; if (v < 0 || v >= N || !low(v) || F.h[v] > F.wl[s] - 0.05) continue; for (const k of ['pool', 'rim', 'h', 'wl', 'vista']) if (F[k]) F[k][v] = F[k][s]; held.push(v); }
}

function highOf(F, i) { const l = F.floors.get(i); return l ? Math.max(F.h[i], ...l.map((f) => f.y)) : undefined; }

// one level ceiling to a reach, and high ones only over the landmarks
export function raiseCeiling(F) {
  for (let i = 0; i < N; i++) {
    const R = F.reaches[F.own[i]], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, m = F.marks.find((q) => Math.abs(x - q.x) < 13 && Math.abs(z - q.z) < 13);
    F.top[i] = Math.max(m ? m.y + 19 : r1(R.y + R.tall), (F.pool[i] ? F.rim[i] : highOf(F, i) ?? F.h[i]) + 2.8);
  }
}
