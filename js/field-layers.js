// The upper lands of js/field.js. Each is the same kind of thing as the ground: one broad continuous floor in the outline of
// v1's regions, with terraces, water and solid parts of its own, never a set of rooms. Where a land is missing the air of
// the one below runs on up to its ceiling, and its edge is a balcony: that is how an atrium comes about, not by placing one.
// Lands are joined by broad stairs through that air, found by searching ways from the lower floor to the upper.
import { hash2, mulberry32 } from './rng.js';
import { Regions } from './regions.js';
import { layDistricts } from './field-districts.js';
import { layStairs, layPoolSteps, keepWays } from './field-plates.js';
import { SIZE, HALF, STEP, SLAB, TERRACE } from './field-size.js';

const N = SIZE * SIZE, B = 4, CELL = 8, NC = SIZE / CELL;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const LEAST = 2.3, VOID = 12;   // headroom kept (m); how far a land's edge looks out into open air (m)
// height of each land and how much of it is there
const LANDS = [{ y: 9.6, share: 0.6 }, { y: 19.2, share: 0.5 }, { y: 28.8, share: 0.32 }];
const r1 = (v) => Math.round(v * 10) / 10;

export function raiseLands(F) {
  const r = mulberry32(hash2(F.seed, 3, 4, 9200));
  F.lands = []; F.shafts = []; F.stairs = [];
  // shafts kept free of every land: round the landmarks, and a few more
  for (const m of F.marks) F.shafts.push({ x: m.x - 13, z: m.z - 13, w: 26, y: m.y, top: m.y + 24 + 4.8 * Math.floor(r() * 3) });
  for (let t = 0, n = 0; t < 1500 && n < 10; t++) {
    const w = 16 + 2 * Math.floor(r() * 6), x = Math.floor((r() - 0.5) * (SIZE - 60)), z = Math.floor((r() - 0.5) * (SIZE - 60)), y = F.h[F.at(x, z)];
    if (F.shafts.some((s) => Math.hypot(x - s.x, z - s.z) < 52)) continue;
    let same = 0, all = 0;
    for (let c = 0; c < w; c += 3) for (let a = 0; a < w; a += 3) { const i = F.at(x + a, z + c); all++; if (!F.mass[i] && Math.abs(F.h[i] - y) < 0.01) same++; }
    if (same < all * 0.75) continue;
    F.shafts.push({ x, z, w, y, top: y + 16 + 4.8 * Math.floor(r() * 4) }); n++;
  }
  const shaft = new Uint8Array(N);
  for (const s of F.shafts) for (let z = s.z; z < s.z + s.w; z++) for (let x = s.x; x < s.x + s.w; x++) if (F.inside(x, z)) shaft[F.at(x, z)] = 1;

  LANDS.forEach((L, n) => land(F, L, n, shaft));
  for (const s of F.shafts) wind(F, s);
  link(F, r);
}

const surface = (F, i) => { let y = F.mass[i] === 1 ? null : F.mass[i] === 2 ? F.massTop[i] : F.h[i]; for (const f of F.floors.get(i) ?? []) if (y === null || f.y > y) y = f.y; return y; };
const openUp = (F, i, a, b) => { (F.air.get(i) ?? F.air.set(i, []).get(i)).push([a, b]); F.spans[i] = undefined; };

function land(F, { y: base, share }, n, shaft) {
  const regs = new Regions(hash2(F.seed, n, 7, 9210), () => 0, () => false, '', { cleanTerrain: true, noScatterPillars: true }), salt = 9220 + n * 10;
  const state = new Uint8Array(N), h = new Float32Array(N).fill(NaN), wl = new Float32Array(N).fill(NaN), of = new Map();   // state: 0 missing, 1 floor, 2 solid
  const kind = (id, x, z) => { let k = of.get(id); if (k === undefined) { const P = regs.region(id), there = F.noise(salt, P.cx, P.cz, 62) * 0.75 + 0.25 * F.u(P.a, P.b, salt + 1), rim = Math.max(Math.abs(x), Math.abs(z)) > HALF - 8; k = rim ? 2 : there < 0.5 + (share - 0.5) * 0.5 ? (id % 2 && F.u(P.a, P.b, salt + 2) < 0.16 ? 2 : 1) : 0; of.set(id, k); } return k; };
  const D = layDistricts((a, b, s) => F.u(a, b, s), (s, x, z, w) => F.noise(s, x, z, w), { salt: salt + 400, spacing: 54, extra: 0.15 });
  const step = (x, z) => base + TERRACE * Math.round(Math.max(-1.4, Math.min(1.4, (F.noise(salt + 3, x, z, 58) - 0.5) * 3.6)));
  for (let z = -HALF + 6; z < HALF - 6; z++) for (let x = -HALF + 6; x < HALF - 6; x++) {
    const i = F.at(x, z);
    if (shaft[i]) continue;
    state[i] = D.solid[i] ? 2 : D.way[i] ? 1 : kind(regs.tileId(x, z), x, z);
    if (state[i] === 1) h[i] = step(Math.floor(x / CELL) * CELL + 4, Math.floor(z / CELL) * CELL + 4);
  }
  layStairs(h, (i) => state[i] === 1, (k) => F.u(k, n, salt + 9), 0.1);
  // what is under it: where the land below comes close, it comes up to meet this one; where it stands higher, it wins
  const before = F.flood(), was = new Map();
  for (let i = 0; i < N; i++) {
    if (state[i] !== 1) continue;
    const s = surface(F, i);
    if (s === null || s <= h[i] - SLAB - LEAST - 0.3) continue;
    if (s > h[i] - 0.05 || F.floors.has(i) || F.mass[i] === 2 || F.near[i] < 4 || F.pool[i]) { state[i] = 0; continue; }
    was.set(i, [F.h[i], F.wl[i], F.cap[i], F.top[i]]);
    F.h[i] = h[i]; F.wl[i] = NaN; F.cap[i] = NaN; F.top[i] = Math.max(F.top[i], h[i] + 2.8); state[i] = 3;   // 3: the ground itself
  }
  // where that cuts ground off from the rest, the ground goes back down and the land leaves a gap there
  for (let pass = 0; pass < 12; pass++) {
    const now = F.flood(), back = [];
    for (const i of was.keys()) if (state[i] === 3 && D4.some(([dx, dz]) => { const o = i + dx + dz * SIZE; return before[o] && !now[o] && state[o] !== 3; })) back.push(i);
    if (!back.length) break;
    for (const i of back) state[i] = 0;
    for (const i of back) { [F.h[i], F.wl[i], F.cap[i], F.top[i]] = was.get(i); for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (state[o] === 3) { state[o] = 0; back.push(o); } } }
  }
  // water in the outline of its regions, a terrace at a time
  const sunk = new Map();
  for (let i = 0; i < N; i++) {
    if (state[i] !== 1) continue;
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, P = regs.region(regs.tileId(x, z)), wet = P.water === 'flooded' || P.water === 'ankle' || (P.big && F.u(P.a, P.b, salt + 4) < 0.85);
    if (!wet && !(P.water === 'pools' && P.pool.rects?.some(([a, b, c, d]) => x >= a && x <= c && z >= b && z <= d))) continue;
    let flat = true;
    for (let c = -1; c <= 1 && flat; c++) for (let a = -1; a <= 1; a++) { const o = i + a + c * SIZE; if (!((state[o] === 1 || state[o] === 3) && Math.abs(h[o] - h[i]) < 0.01)) { flat = false; break; } }
    if (flat) sunk.set(i, P.water === 'ankle' ? 0.4 : [0.4, 0.4, 0.4, 1.2, 1.2][Math.floor(F.u(P.a, P.b, salt + 5) * 5)]);
  }
  // one depth to a basin, no deeper than the air below leaves room for
  const rim = new Float32Array(N), basin = new Set(), done = new Set();
  for (const first of sunk.keys()) {
    if (done.has(first)) continue;
    const list = [first], y = h[first]; done.add(first);
    for (const i of list) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (sunk.has(o) && !done.has(o) && Math.abs(h[o] - y) < 0.01) { done.add(o); list.push(o); } }
    const deep = list.map((i) => { const s = surface(F, i); return s === null ? sunk.get(i) : Math.min(sunk.get(i), STEP * Math.max(0, Math.floor((y - SLAB - LEAST - s) / STEP + 0.01))); });
    // where only a little of it has no room, that part stays deck
    const sorted = deep.slice().sort((a, b) => a - b), d = sorted[Math.floor(sorted.length * 0.15)];
    if (d > 0.1) list.forEach((i, k) => { if (deep[k] < d - 0.01) return; basin.add(i); rim[i] = y; });
    for (const i of list) if (basin.has(i)) { wl[i] = r1((y - 0.12) * 100) / 100; h[i] = r1(y - d); }
  }
  keepWays(h, basin, rim, (i) => state[i] === 1 || state[i] === 3);
  layPoolSteps(h, basin, rim, (i) => state[i] === 1 || state[i] === 3, (k) => F.u(Math.round(k * 2), n, salt + 8));

  // its ceiling: planes of 8 m, low here and high there
  const top = new Float32Array(NC * NC);
  for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) { const x = i * CELL - HALF + 4, z = j * CELL - HALF + 4, v = F.noise(salt + 6, x, z, 48); top[j * NC + i] = step(x, z) + 1.2 * Math.round((2.9 + 3 * Math.max(0, v * 1.7 - 0.6)) / 1.2) + 0.2; }
  const topAt = (i) => top[Math.floor(Math.floor(i / SIZE) / CELL) * NC + Math.floor((i % SIZE) / CELL)];
  // how far each missing tile is from the land's edge
  const far = new Uint8Array(N).fill(255), ring = [];
  for (let i = 0; i < N; i++) if (state[i] === 1 || state[i] === 3) { far[i] = 0; ring.push(i); }
  for (const i of ring) if (far[i] < VOID) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (far[o] === 255 && state[o] === 0) { far[o] = far[i] + 1; ring.push(o); } }
  let area = 0;
  for (let i = 0; i < N; i++) {
    if (state[i] === 1) { F.floor(i, { y: h[i], head: D.cap[i] === D.cap[i] ? D.cap[i] : r1(Math.max(2.8, topAt(i) - h[i])), k: 4 + n, wl: wl[i], under: r1(Math.max(0, ...D4.map(([dx, dz]) => { const o = i + dx + dz * SIZE; return basin.has(o) ? h[i] - h[o] : 0; }))) }); area++; } else if (state[i] === 3) openUp(F, i, F.h[i], Math.max(F.h[i] + 2.8, topAt(i))); else if (state[i] === 0 && far[i] <= VOID && !shaft[i] && F.noise(salt + 7, (i % SIZE) & ~7, Math.floor(i / SIZE) & ~7, 40) > 0.52) {
      const s = surface(F, i);
      if (s !== null && s < base && F.cap[i] !== F.cap[i]) openUp(F, i, s, topAt(i));
    }
  }
  F.lands.push({ n, y: base, area, regs });
  F.spans = new Array(N);
}

// can a floor lie here at height y, in open air? { meet } one does already, { raise } the ground comes up to carry it
function fit(F, x, z, y, head, rock) {
  if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 6) return null;
  const i = F.at(x, z), spans = F.column(x, z), out = { i, y, hi: y + head };
  for (const s of spans) {
    if (Math.abs(s.lo - y) < 0.05) return s.wl === s.wl ? null : { i, y, meet: true };
    if (y > s.lo) {
      if (y < s.hi) { if (s.hi - y < LEAST) return null; out.hi = Math.min(out.hi, s.hi); out.open = true; }
      if (y - s.lo < SLAB + LEAST) { if (s.k !== 0 || F.near[i] < 3 || F.cap[i] === F.cap[i] || (F.floors.get(i) ?? []).some((f) => f.y < y)) return null; out.raise = true; }
    } else { if (s.lo - SLAB - y < LEAST) return null; out.hi = Math.min(out.hi, s.lo - SLAB); }
  }
  if (F.near[i] < 3 && F.mass[i] !== 1 && y > F.h[i] && y < F.h[i] + 3.4) return null;
  if (!out.open && !rock) return null;
  for (const [dx, dz] of D4) for (const s of F.column(x + dx, z + dz)) if (s.wl === s.wl && s.wl > y - 0.02 && s.lo < out.hi && y < s.hi) return null;
  return out;
}
function put(F, t, k) {
  if (t.meet) return;
  if (t.raise) { F.h[t.i] = t.y; F.wl[t.i] = NaN; F.pool[t.i] = 0; openUp(F, t.i, t.y, t.hi); } else F.floor(t.i, { y: t.y, head: r1(t.hi - t.y), k, wl: NaN });
}

// a gallery winding up inside a shaft; it stops at the shaft's own top
function wind(F, s) {
  for (let z = s.z; z < s.z + s.w; z++) for (let x = s.x; x < s.x + s.w; x++) { const i = F.at(x, z), y = surface(F, i); if (y !== null) openUp(F, i, y, s.top); }
  const w = s.w > 22 ? 4 : 3, side = s.w;
  for (let first = 0; first < 4; first++) {
    let y = s.y, d = first, n = 0;
    for (; y < s.top - 6; n++) {
      const [dx, dz] = D4[d], cx = d === 0 || d === 3 ? 0 : side - w, cz = d === 0 || d === 1 ? 0 : side - w, rise = n % 2 ? 0 : 1, tiles = [];
      let ok = true;
      for (let k = 0; k < side - w && ok; k++) for (let q = 0; q < w; q++) {
        const up = k < w ? 0 : Math.min(12, k - w + 1) * rise, t = fit(F, s.x + cx + (dx > 0 ? k : dx < 0 ? w - 1 - k : q), s.z + cz + (dz > 0 ? k : dz < 0 ? w - 1 - k : q), r1(y + STEP * up), 99, true);
        if (!t) { ok = false; break; }
        tiles.push(t);
      }
      const gain = STEP * Math.min(12, side - 2 * w) * rise;
      if (!ok) break;
      for (const t of tiles) put(F, t, 3);
      y = r1(y + gain); d = (d + 1) % 4;
    }
    if (n) { s.turns = n; return; }
  }
}

// ways up: breadth first from the edge of every piece of floor not yet reached, out through open air and down, a landing
// every so often, till they stand on something that is reached. Straight ones win; some pieces get several
function link(F, r) {
  for (let round = 0; round < 7; round++) {
    const got = F.reach(false), seen = new Set(), pieces = [];
    const spanAt = (i, y) => { const c = F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF), n = c.findIndex((s) => Math.abs(s.lo - y) < 0.05); return n < 0 ? null : { n, s: c[n] }; };
    for (const [i, list] of F.floors) for (const f of list) {
      const key = i * 64 + Math.round((f.y + 24) * 10) * N * 64;
      if (seen.has(key) || f.k < 3) continue;
      const mine = [[i, f.y]]; seen.add(key);
      let done = false;
      for (const [a, y] of mine) {
        const me = spanAt(a, y);
        if (!me) continue;
        if (got[a] >>> me.n & 1) done = true;
        for (const [dx, dz] of D4) for (const o of F.floors.get(a + dx + dz * SIZE) ?? []) if (Math.abs(o.y - y) <= STEP + 0.01) { const k = (a + dx + dz * SIZE) * 64 + Math.round((o.y + 24) * 10) * N * 64; if (!seen.has(k)) { seen.add(k); mine.push([a + dx + dz * SIZE, o.y]); } }
      }
      if (mine.length > 40) pieces.push({ mine, done });
    }
    // every land gets more than one way down: the first round for all, later ones for those still cut off
    const todo = pieces.filter((p) => (round === 0 ? true : !p.done));
    if (!todo.length) break;
    for (const p of todo) {
      const want = round === 0 ? 1 + Math.round(p.mine.length / 2600) : 1;
      let made = 0;
      for (let t = 0; t < 260 * want && made < want; t++) {
        const [i, y] = p.mine[Math.floor(r() * p.mine.length)], d = Math.floor(r() * 4), w = 2 + Math.floor(r() * (round ? 2 : 5));
        if (stair(F, r, i, y, d, w, round, got)) made++;
      }
    }
  }
}

// one way down from floor (i, y): to the edge in direction d, then steps out over the air. It is laid only when it arrives
function stair(F, r, i, y, d, w, round, got) {
  let x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, [dx, dz] = D4[d];
  const has = (a, c) => F.column(a, c).some((s) => Math.abs(s.lo - y) < 0.05 && s.wl !== s.wl);
  let k = 0;
  while (has(x + dx, z + dz) && k++ < 40) { x += dx; z += dz; }
  if (k >= 40) return false;
  for (let s = 0; s < w; s++) if (!has(x + (dz ? s : 0), z + (dx ? s : 0)) || has(x + dx + (dz ? s : 0), z + dz + (dx ? s : 0))) return false;
  const tiles = [], used = new Map(), rock = round > 2 ? 60 : round > 0 ? 12 : 3, y0 = y;
  let blind = 0, flight = 0, land = 0, arrived = 0, most = 9 + Math.floor(r() * 9), turns = round ? 5 : r() < 0.35 ? 2 : 0;
  const goal = r() < 0.35 && !round ? 14 : 0;   // some go on past the first floor they could reach, two lands down
  for (let n = 0; n < 150; n++) {
    x += dx; z += dz;
    const down = land > 0 ? 0 : STEP;
    y = r1(y - down);
    const row = [];
    let meet = 0, dark = 0;
    for (let s = 0; s < w; s++) {
      const X = x + (dz ? s : 0), Z = z + (dx ? s : 0), t = fit(F, X, Z, y, 3, true), key = X * 1000 + Z;
      if (!t || (used.has(key) && Math.abs(used.get(key) - y) < SLAB + LEAST)) return false;
      if (t.meet) { meet++; const c = F.column(X, Z), m = c.findIndex((q) => Math.abs(q.lo - y) < 0.05); if (got[t.i] >>> m & 1) arrived++; } else if (!t.open) dark++;
      row.push([t, key]);
    }
    if (dark === w && ++blind > rock) return false;
    for (const [t, key] of row) { tiles.push(t); used.set(key, y); }
    if (meet === w) {
      if (arrived < w || y0 - y < goal) { if (y0 - y < 2 || arrived < w) return false; }
      // where it lands the ground comes up to it: not if that shuts a way
      const up = tiles.filter((t) => t.raise).map((t) => [t.i, F.h[t.i], t.y]);
      if (up.length) {
        const own = new Set(up.map((u) => u[0])), before = F.flood();
        for (const [i, , b] of up) F.h[i] = b;
        const now = F.flood();
        let lost = 0;
        for (let i = 0; i < N; i++) if (before[i] && !now[i] && !own.has(i)) lost++;
        for (const [i, a] of up) F.h[i] = a;
        if (lost > 8) return false;
      }
      for (const t of tiles) put(F, t, 3);
      F.stairs.push({ rise: r1(y0 - y), w, turns: 0, n: n + 1 });
      return true;
    }
    arrived = 0;
    if (land > 0) {
      land--;
      if (!land && turns > 0 && r() < 0.6) {   // round the corner: the landing is as deep as the way is wide
        const side = r() < 0.5 ? 1 : 3, x0 = x + (dx > 0 ? 1 - w : 0), z0 = z + (dz > 0 ? 1 - w : 0);
        d = (d + side) % 4; [dx, dz] = D4[d]; turns--;
        x = dx > 0 ? x0 + w - 1 : x0; z = dz > 0 ? z0 + w - 1 : z0;
      }
    } else if (++flight >= most) { flight = 0; land = Math.max(2, turns ? w : 2); }
  }
  return false;
}
