// STAGE 1, the terrain
// Wide and narrow. There is one open space, and masses press into it from the sides. Where two of them come nearest there is
// a neck: a few metres wide and only a few metres long, opening out at once on both sides like the waist of an hourglass, so
// that one sees through it into the next wide part. There are no passages. From any wide part two or three necks lead on.
import { SIZE, HALF, STEP, TERRACE } from './field-size.js';
import { combWalls } from './field-comb.js';
import { gatesOf, nearBorder, PITCH } from './field-areas.js';

const B = 4, NB = SIZE / B, N = SIZE * SIZE;
const D4 = [1, SIZE, -1, -SIZE];
// how far the sides of a way fall back: a metre for every metre, one line at 45 degrees. At a border three for every three: square
// corners, for there both areas must come to the same, whatever else each of them knows
const flare = (p, waist, gate) => { const d = Math.max(0, Math.ceil(Math.abs(p + 0.5 - waist) - 2)); return gate ? Math.ceil(d / 3) * 3 : d; };

// the two sites block (i, j) lies nearest to, first and second, and how much nearer the first is
function nearestTwo(sites, noise, salt, i, j) {
  const x = i * B - HALF + 2, z = j * B - HALF + 2, X = x + (noise(salt + 2, x, z, 34) - 0.5) * 34, Z = z + (noise(salt + 3, x, z, 34) - 0.5) * 34;
  let a = -1, b = -1, da = Infinity, db = Infinity;
  sites.forEach((s, k) => { const d = Math.hypot(s.x - X, s.z - Z); if (d < da) { b = a; db = da; a = k; da = d; } else if (d < db) { b = k; db = d; } });
  return [a, b, db - da < 7 + 13 * noise(salt + 4, x, z, 26)];
}
const besides = (fixed, q, spacing) => fixed.every(([a, b]) => Math.hypot(a - q.x, b - q.z) > spacing * 0.72);
// Places of one area's own take the place of the lattice's near them, and the areas round it know nothing of that. What they see of
// its borders: the gates, and what is solid along the line
export function bordersOf(u, noise, { salt, spacing = 46, fixed, grid }) {
  const D = layDistricts(u, noise, { salt, spacing, fixed, grid, rough: true }), sites = [...fixed.map(([x, z]) => ({ x, z, area: grid.here })), ...grid.sites.filter((q) => besides(fixed, q, spacing))];
  const at = Array.from({ length: NB * NB }, (_, c) => { const [a, , close] = nearestTwo(sites, noise, salt, c % NB, Math.floor(c / NB)); return sites[a].area.join() + (close ? '#' : ''); });
  return { gates: D.links.filter((L) => L.gate).map((L) => [...L.at, L.axis, L.w, ...L.gate.dir, L.gate.ya, L.gate.yb].join()).join(' '), at };
}
export function sameBorders(P, Q) {
  if (P.gates !== Q.gates) return false;
  const area = (v) => v.replace('#', '');
  return P.at.every((v, c) => v === Q.at[c] || ![1, -1, NB, -NB].some((d) => P.at[c + d] !== undefined && area(P.at[c + d]) !== area(v)));
}

// u(a, b, salt) 0..1, noise(salt, x, z, wave) 0..1; fixed: [[x, z]] places that lie in the middle of a reach
// view: 0, 1, 2...: one or two of the reaches become a hall that is only looked into, in the best place for it, the next best... (see pickHall)
// grid: for one area of several (js/field-areas.js) { seed, sites, here: [i, j], open: [[di, dj]] borders with an area beyond }
export function layDistricts(u, noise, { salt, spacing = 46, fixed = [], squeeze = 0.66, extra = 0.2, grid = null, view = null, rough = false }) {
  const sites = fixed.map(([x, z]) => ({ x, z, mine: true })), n = Math.ceil(SIZE / spacing);
  if (grid) { for (const q of grid.sites) if (besides(fixed, q, spacing)) sites.push({ ...q, mine: q.area[0] === grid.here[0] && q.area[1] === grid.here[1] }); } else for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const x = (i + 0.5 + (u(i, j, salt) - 0.5) * 0.7) * (SIZE / n) - HALF, z = (j + 0.5 + (u(i, j, salt + 1) - 0.5) * 0.7) * (SIZE / n) - HALF;
    if (fixed.every(([a, b]) => Math.hypot(a - x, b - z) > spacing * 0.72)) sites.push({ x, z, mine: true });
  }
  const own = new Int16Array(NB * NB), pair = new Int32Array(NB * NB), thick = new Uint8Array(NB * NB);
  for (let j = 0; j < NB; j++) for (let i = 0; i < NB; i++) {
    const x = i * B - HALF + 2, z = j * B - HALF + 2, [a, b, close] = nearestTwo(sites, noise, salt, i, j), c = j * NB + i;
    own[c] = a; pair[c] = Math.min(a, b) * 1000 + Math.max(a, b);
    if (close && !fixed.some(([p, q]) => Math.hypot(p - x, q - z) < 15)) thick[c] = 1;
  }
  // straight ways through the solid, by the two reaches they would join
  const ways = new Map();
  for (const axis of [0, 1]) for (let l = 2; l < NB - 2; l++) for (let p = 2, from = -1; p < NB - 2; p++) {
    const c = axis ? p * NB + l : l * NB + p;
    if (thick[c]) continue;
    if (from >= 0 && p - from > 1 && p - from <= 7) {
      const a = own[axis ? from * NB + l : l * NB + from], b = own[c];
      if (a !== b) { const k = Math.min(a, b) * 1000 + Math.max(a, b); (ways.get(k) ?? ways.set(k, []).get(k)).push({ axis, l, p0: from + 1, p1: p - 1 }); }
    }
    from = p;
  }
  const up = sites.map((_, k) => k), root = (a) => { while (up[a] !== a) a = up[a]; return a; }, degree = new Uint8Array(sites.length), links = [];
  // the borders first: both sides come to the same gates
  const best = (list) => {
    const mid = list.reduce((s, w) => s + (w.axis ? w.l : (w.p0 + w.p1) / 2), 0) / list.length, mz = list.reduce((s, w) => s + (w.axis ? (w.p0 + w.p1) / 2 : w.l), 0) / list.length;
    const far = (w) => Math.hypot((w.axis ? w.l : (w.p0 + w.p1) / 2) - mid, (w.axis ? (w.p0 + w.p1) / 2 : w.l) - mz) + (w.p1 - w.p0) * 1.2;
    return list.reduce((s, q) => (far(q) < far(s) ? q : s));
  };
  const gates = [];
  for (const [di, dj] of grid?.open ?? []) {
    const axis = di ? 0 : 1, at = ((di || dj) * PITCH) / 2, there = [grid.here[0] + di, grid.here[1] + dj], pairs = [];
    for (const [k, list] of ways) {
      const P = [sites[Math.floor(k / 1000)], sites[k % 1000]], out = P.find((q) => !q.mine), mine = P.find((q) => q.mine);
      if (!out || !mine?.key || out.area[0] !== there[0] || out.area[1] !== there[1]) continue;
      // blocks are counted from the middle of the border, so that both sides count alike
      const seen = list.filter((w) => [w.p0 - 1, w.p1 + 1].every((v) => nearBorder((w.axis ? [w.l, v] : [v, w.l]).map((c) => c * B - HALF + 2), axis, at)));
      if (!seen.length) continue;
      const w = best(seen), first = di + dj > 0 ? mine : out;
      pairs.push({ a: first, b: first === mine ? out : mine, w: { ...w, ...(w.axis === axis ? { p0: w.p0, p1: w.p1 } : {}) }, k });
    }
    for (const g of gatesOf(grid.seed, pairs, axis, HALF)) gates.push({ ...g, dir: [di, dj] });
  }
  const hall = view !== null ? pickHall({ nth: view, sites, own, pair, thick, ways, gates, fixed: fixed.length, u, salt }) : null;
  if (hall) for (const { k, list, out } of hall.views) links.push({ ...best(list), a: Math.floor(k / 1000), b: k % 1000, narrow: false, v: 0.3 + 0.7 * u(k % 65536, 10, salt + 5), low: 3, view: out });
  // (the main line, in an area it runs through: from where one comes in to its landmarks and on to the next area. The ways that lie
  // along it are joined first, or the one way there is from place to place wanders all over the area before it gets there)
  const spot = (w) => (w.axis ? [w.l * B - HALF + 2, ((w.p0 + w.p1 + 1) * B) / 2 - HALF] : [((w.p0 + w.p1 + 1) * B) / 2 - HALF, w.l * B - HALF + 2]), gateOn = (dir) => { const g = dir && gates.find((q) => q.dir[0] === dir[0] && q.dir[1] === dir[1]); return g ? [spot(g.w)] : []; };
  const course = grid?.along ? [...gateOn(grid.along[0]), ...fixed, ...gateOn(grid.along[1])] : [];
  const astray = (list) => {
    if (course.length < 2) return 0;
    const [x, z] = spot(best(list)); let d = Infinity;
    for (let n = 1; n < course.length; n++) { const [ax, az] = course[n - 1], [bx, bz] = course[n], l = (bx - ax) ** 2 + (bz - az) ** 2 || 1, t = Math.min(1, Math.max(0, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l)); d = Math.min(d, Math.hypot(ax + t * (bx - ax) - x, az + t * (bz - az) - z)); }
    return 1.6 * Math.min(1, d / 48);
  };
  for (const [k, list] of [...ways].map((e) => [e[0], e[1], u(e[0] % 65536, 7, salt + 5) + astray(e[1])]).sort((p, q) => p[2] - q[2] || p[0] - q[0])) {
    const a = Math.floor(k / 1000), b = k % 1000, joined = root(a) === root(b);
    if (!sites[a].mine || !sites[b].mine || hall?.of.includes(a) || hall?.of.includes(b)) continue;
    if (joined && (u(k % 65536, 8, salt + 5) > extra || degree[a] > 2 || degree[b] > 2)) continue;
    const w = best(list);
    up[root(a)] = root(b); degree[a]++; degree[b]++;
    links.push({ ...w, a, b, narrow: u(k % 65536, 9, salt + 5) < squeeze, v: u(k % 65536, 10, salt + 5), low: 2.3 + 0.8 * u(k % 65536, 11, salt + 5) });
  }
  for (const g of gates) links.push({ ...g.w, a: Math.floor(g.k / 1000), b: g.k % 1000, narrow: g.narrow, v: g.v, low: g.low, gate: g });
  const solid = new Uint8Array(N), cap = new Float32Array(N).fill(NaN), way = new Uint8Array(N);
  for (let z = 0; z < SIZE; z++) for (let x = 0; x < SIZE; x++) solid[z * SIZE + x] = thick[Math.floor(z / B) * NB + Math.floor(x / B)];
  // the border is opened by gates alone: other necks keep a block away from it
  const mine = (c) => sites[own[c]].mine, rim = new Uint8Array(NB * NB);
  if (grid) for (let c = 0; c < NB * NB; c++) { const i = c % NB; rim[c] = !mine(c) || (i && !mine(c - 1)) || (i < NB - 1 && !mine(c + 1)) || (c >= NB && !mine(c - NB)) || (c < NB * NB - NB && !mine(c + NB)) ? 1 : 0; }
  for (const L of links) {
    const w = L.narrow ? 2 + Math.floor(L.v * 3) : 9 + 2 * Math.floor(L.v * 4), waist = Math.round(((L.p0 + L.p1 + 1) * B) / 2), s0 = L.l * B + 2 - Math.floor(w / 2);
    // (a flight is six metres long, a wall may be no more than four thick)
    const thin = L.view === undefined ? 4 : 0, from = Math.min(L.p0 * B, waist - thin), to = Math.max((L.p1 + 1) * B, waist + thin);
    for (let p = from; p < to; p++) {
      // the waist is four metres long; from there the sides fall back a metre for every metre: one line at 45 degrees
      const wide = flare(p, waist, L.gate), off = Math.ceil(wide / 3);
      for (let s = s0 - wide; s < s0 + w + wide; s++) {
        const i = L.axis ? p * SIZE + s : s * SIZE + p;
        if (s < 5 || s >= SIZE - 5 || (!L.gate && solid[i] && rim[Math.floor(Math.floor(i / SIZE) / B) * NB + Math.floor((i % SIZE) / B)])) continue;
        // (the flight in it is longer than a thin wall is thick: what sticks out of that, in its own breadth, is part of the way too)
        if (solid[i]) solid[i] = 0; else if (off > 1 || (off && (s < s0 || s >= s0 + w))) continue;
        way[i] = 1;
        if (L.narrow && off < 1) cap[i] = Math.round(L.low * 10) / 10; else if (cap[i] !== cap[i] && off) way[i] = 2;
      }
    }
    L.at = L.axis ? [L.l * B + 2 - HALF, waist - HALF] : [waist - HALF, L.l * B + 2 - HALF]; L.w = w;
    L.from = own[L.axis ? (L.p0 - 1) * NB + L.l : L.l * NB + L.p0 - 1]; L.waist = waist; L.s0 = s0; L.ends = [from, to];
  }
  // no small jogs where the sides of a way meet the blocks. The middle of a way stays open, and by a border all stays as both areas know it
  const held = new Uint8Array(N);
  for (const L of links) for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = Math.max(0, L.s0); s < Math.min(SIZE, L.s0 + L.w); s++) held[L.axis ? p * SIZE + s : s * SIZE + p] = 1;
  // (the ways through a border whole, and what they are cut out of: the area beyond sees no more than that)
  for (const L of links) if (L.gate) for (let p = L.ends[0] - 2; p < L.ends[1] + 2; p++) { const n = flare(p, L.waist, L.gate) + 4; for (let s = L.s0 - n; s < L.s0 + L.w + n; s++) if (p >= 0 && s >= 0 && p < SIZE && s < SIZE) held[L.axis ? p * SIZE + s : s * SIZE + p] = 1; }
  const block = (i) => Math.floor(Math.floor(i / SIZE) / B) * NB + Math.floor((i % SIZE) / B), inner = (i) => { const x = i % SIZE, z = Math.floor(i / SIZE); return x > 5 && z > 5 && x < SIZE - 6 && z < SIZE - 6 && !(grid && rim[block(i)]); };
  if (!rough) combWalls(solid, SIZE, { fill: (i) => !held[i] && inner(i), cut: (i) => !held[i] && inner(i) && D4.some((d) => !solid[i + d] && own[block(i + d)] === own[block(i)]), done: (i, from) => { way[i] = way[from]; cap[i] = cap[from]; } });
  for (let i = 0; i < N; i++) if (solid[i]) { way[i] = 0; cap[i] = NaN; }
  const pins = new Map();
  for (const L of links) if (L.gate) for (const k of [L.a, L.b]) pins.set(k, sites[k].key === L.gate.a.key ? L.gate.ya : L.gate.yb);
  return { solid, cap, way, links, sites, own, pins, hall: hall?.of ?? null };
}

// A hall to look into and never to walk in: one reach, or two that touch and lose the solid between them, that no way needs.
// The places round it look in through wide openings. of: its reaches; views: { k, list, out } the ways to it, out the reach outside
function pickHall({ nth, sites, own, pair, thick, ways, gates, fixed, u, salt }) {
  const held = new Set(gates.flatMap((g) => [Math.floor(g.k / 1000), g.k % 1000])), size = new Uint16Array(sites.length), rim = new Uint8Array(sites.length), next = sites.map(() => new Set());
  for (let c = 0; c < NB * NB; c++) {
    const i = c % NB, j = Math.floor(c / NB), k = own[c];
    size[k]++;
    if (i < 3 || j < 3 || i > NB - 4 || j > NB - 4 || [1, -1, NB, -NB].some((d) => !sites[own[c + d]].mine)) rim[k] = 1;
  }
  for (const k of ways.keys()) { const a = Math.floor(k / 1000), b = k % 1000; if (sites[a].mine && sites[b].mine) { next[a].add(b); next[b].add(a); } }
  const parts = (gone) => { const seen = new Set(gone); let n = 0; sites.forEach((s, k) => { if (!s.mine || seen.has(k)) return; n++; const q = [k]; seen.add(k); for (const a of q) for (const b of next[a]) if (!seen.has(b)) { seen.add(b); q.push(b); } }); return n; };
  const whole = parts([]), free = (k) => k >= fixed && sites[k].mine && !rim[k] && !held.has(k), out = [];
  sites.forEach((_, a) => { if (!free(a)) return; for (const of of [[a], ...[...next[a]].filter((b) => b > a && free(b)).map((b) => [a, b])]) {
    const round = new Set(of.flatMap((k) => [...next[k]]).filter((k) => !of.includes(k)));
    if (round.size >= 2 && parts(of) <= whole) out.push({ of, worth: of.reduce((s, k) => s + size[k], 0) + 40 * u(of[0], of[1] ?? 99, salt + 6) });
  } });
  if (out.length <= nth) return null;
  const { of } = out.sort((p, q) => q.worth - p.worth)[nth], views = [];
  if (of.length > 1) for (let c = 0; c < NB * NB; c++) if (thick[c] && pair[c] === of[0] * 1000 + of[1]) thick[c] = 0;
  for (const [k, list] of ways) { const a = Math.floor(k / 1000), b = k % 1000; if (of.includes(a) !== of.includes(b)) { const o = of.includes(a) ? b : a; if (sites[o].mine) views.push({ k, list, out: o }); } }
  return { of, views: views.sort((p, q) => p.k - q.k) };
}

// Which open space a tile in a neck belongs to for the eye (what it is made of, js/field-looks.js): that of its own side of the waist, so that one
// passes from one to the next over a straight line. What lies out of a neck goes by own. -> Map tile -> number of the site
export function sidesOf(D) {
  const out = new Map();
  for (const L of D.links) {
    const other = L.from === L.a ? L.b : L.a;
    for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = Math.max(0, L.s0 - 30); s < Math.min(SIZE, L.s0 + L.w + 30); s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p, k = p < L.waist ? L.from : other; if (D.way[i] && (reachOf(D, i) === L.a || reachOf(D, i) === L.b)) out.set(i, k); }
  }
  return out;
}
export const reachOf = (D, i) => D.own[Math.floor(Math.floor(i / SIZE) / B) * NB + Math.floor((i % SIZE) / B)];

// One height for the whole of a reach. Where two joined reaches differ, by one terrace at most, the flight of steps lies in the
// neck between them: one goes through the narrow place and comes out on another level. want(site, k): the height wished for
export function levelReaches(whole, want) {
  const D = { ...whole, links: whole.links.filter((L) => L.view === undefined) };   // (nobody walks into the hall)
  // from the first site outwards each keeps within a terrace of the one it is reached from
  const wish = D.sites.map(want), level = wish.slice(), q = [], got = new Map(), h = new Float32Array(N);
  for (let s = 0; s < level.length; s++) {
    if (got.has(s)) continue;
    got.set(s, 0); q.push(s);
    for (let k = q.length - 1; k < q.length; k++) for (const { a, b } of D.links) { const o = a === q[k] ? b : b === q[k] ? a : -1; if (o < 0 || got.has(o)) continue; got.set(o, got.get(q[k]) + 1); level[o] = Math.max(level[q[k]] - TERRACE, Math.min(level[q[k]] + TERRACE, wish[o])); q.push(o); }
  }
  for (let pass = 0, bad = true; pass < 60 && bad; pass++) { bad = false; for (const { a, b } of D.links) if (Math.abs(level[a] - level[b]) > TERRACE + 0.01) { const [near, far] = got.get(a) < got.get(b) ? [a, b] : [b, a]; level[far] += Math.sign(level[near] - level[far]) * TERRACE; bad = true; } }
  for (let pass = 0; pass < D.sites.length; pass++) for (const { a, b } of D.links) { level[a] = Math.min(level[a], level[b] + TERRACE); level[b] = Math.min(level[b], level[a] + TERRACE); }
  if (D.pins.size) {
    // the heights at the gates are fixed; the rest keeps within a terrace a link of them, and of each other
    const n = level.length, dist = Array.from({ length: n }, (_, s) => { const d = new Float64Array(n).fill(Infinity), w = [s]; d[s] = 0; for (const k of w) for (const { a, b } of D.links) { const o = a === k ? b : b === k ? a : -1; if (o >= 0 && d[o] === Infinity) { d[o] = d[k] + 1; w.push(o); } } return d; });
    const held = wish.map((v, k) => { let y = v; for (const [q, at] of D.pins) y = Math.max(at - TERRACE * dist[q][k], Math.min(at + TERRACE * dist[q][k], y)); return y; });
    for (let k = 0; k < n; k++) { level[k] = held[k]; for (let o = 0; o < n; o++) level[k] = Math.min(level[k], held[o] + TERRACE * dist[o][k]); }
  }
  const r1 = (v) => Math.round(v * 10) / 10;
  for (let i = 0; i < N; i++) h[i] = r1(level[reachOf(D, i)]);
  // the middle of every way, in its own breadth: nothing ever closes that
  const core = new Uint8Array(N);
  for (const L of whole.links) for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = Math.max(4, L.s0); s < Math.min(SIZE - 4, L.s0 + L.w); s++) core[L.axis ? p * SIZE + s : s * SIZE + p] = 1;
  const door = new Uint8Array(N);
  for (const L of D.links) {
    const y0 = level[L.from], y1 = level[L.from === L.a ? L.b : L.a], dir = Math.sign(Math.round((y1 - y0) / STEP));
    for (let p = L.ends[0]; p < L.ends[1]; p++) {
      const off = flare(p, L.waist, L.gate), y = r1(y0 + dir * STEP * Math.max(0, Math.min(Math.round(TERRACE / STEP), p - L.waist + 4)));
      for (let s = L.s0 - off - 3; s < L.s0 + L.w + off + 3; s++) {
        const i = L.axis ? p * SIZE + s : s * SIZE + p;
        if (s < 4 || s >= SIZE - 4 || (!D.way[i] && !D.solid[i])) continue;
        h[i] = y;
        if (D.cap[i] === D.cap[i]) D.cap[i] = r1(Math.max(y0, y1) + L.low - y);
        if (L.gate && s >= L.s0 - off && s < L.s0 + L.w + off) door[i] = 1;
      }
    }
  }
  // (only when every way has its height; and what is agreed on with a neighbour no other way may shut)
  for (const L of D.links) {
    const y0 = level[L.from], y1 = level[L.from === L.a ? L.b : L.a];
    // beside the steps the walls are straight: the slant of the sides ends at a shoulder before them
    if (y0 !== y1 && !L.gate) for (let p = Math.max(L.ends[0], L.waist - 4); p < Math.min(L.ends[1], L.waist + 4); p++) for (let e = 1; e <= flare(p, L.waist); e++) for (const s of [L.s0 - e, L.s0 + L.w - 1 + e]) {
      const i = L.axis ? p * SIZE + s : s * SIZE + p;
      if (s >= 4 && s < SIZE - 4 && !core[i] && !door[i]) { D.solid[i] = 1; D.way[i] = 0; D.cap[i] = NaN; }
    }
    // where a thin wall lies askew the flared sides of a flight come out beside ground of the other level: there they stay wall
    for (let more = y0 !== y1; more;) {
      more = false;
      for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = L.s0 - 30; s < L.s0 + L.w + 30; s++) {
        const i = L.axis ? p * SIZE + s : s * SIZE + p;
        if (s < 4 || s >= SIZE - 4 || core[i] || (door[i] && !L.gate) || !D.way[i] || D.solid[i] || ![1, -1, SIZE, -SIZE].some((d) => !D.solid[i + d] && Math.abs(h[i + d] - h[i]) > 2 * STEP + 0.01)) continue;
        D.solid[i] = 1; D.way[i] = 0; D.cap[i] = NaN; more = true;
      }
    }
  }
  return { level, h };
}
