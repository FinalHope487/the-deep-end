// STAGE 1, the terrain
// The upper lands of js/field.js. Each is the same kind of thing as the ground: one broad continuous floor in the outline of
// reaches, with water and solid parts of its own, never a set of rooms. Where a land is missing the air of
// the one below runs on up to its ceiling, and its edge is a balcony: that is how an atrium comes about, not by placing one.
// Lands are joined by broad stairs through that air, found by searching ways from the lower floor to the upper.
import { openUp, restart, stale } from './field-ground.js';
import { hash2, mulberry32 } from './rng.js';
import { outward } from './field-ways.js';
import { character } from './field-plan.js';
import { layDistricts, levelReaches, reachOf, sidesOf } from './field-districts.js';
import { lookOf } from './field-looks.js';
import { layPoolSteps, keepWays, trimPools } from './field-plates.js';
import { SIZE, HALF, STEP, SLAB, TERRACE, levelBy } from './field-size.js';
import { biggest } from './styles/kit.js';

const N = SIZE * SIZE, B = 4;
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
const LEAST = 2.3, VOID = 10;   // headroom kept (m); how far a land's edge looks out into open air (m)
// height of each land and how much of it is there
const LANDS = [{ y: 9.6, share: 0.66 }, { y: 19.2, share: 0.57 }, { y: 28.8, share: 0.46 }];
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
    for (let c = 0; c < w; c += 3) for (let a = 0; a < w; a += 3) { const i = F.at(x + a, z + c); all++; if (!F.mass[i] && !F.vista?.[i] && Math.abs(F.h[i] - y) < 0.01) same++; }
    if (same < all * 0.75 || holds(F, x - 1, z - 1, w + 2)) continue;
    F.shafts.push({ x, z, w, y, top: y + 16 + 4.8 * Math.floor(r() * 4) }); n++;
  }
  const shaft = new Uint8Array(N), plot = keepPlots(F);
  for (const s of F.shafts) for (let z = s.z; z < s.z + s.w; z++) for (let x = s.x; x < s.x + s.w; x++) if (F.inside(x, z)) shaft[F.at(x, z)] = 1;

  LANDS.forEach((L, n) => land(F, L, n, shaft, plot));
  for (const s of F.shafts) wind(F, s);
  for (const o of F.overs ?? []) for (const [x, z] of strip(o)) F.floor(F.at(x, z), { y: o.y, head: o.head, neck: true, k: 4, wl: NaN });
  link(F, r);
  crossings(F, r);
}

// Two stretches of open ground to an area over which nothing is laid and no stair comes down: the named places (js/field-forms.js) want
// a whole room off the main line, and where every room had a storey over half of it an area went without any
function keepPlots(F) {
  const plot = F.plot = new Uint8Array(N), T = new Uint8Array(N), by = F.reaches.map(() => []), got = [], hall = new Set(F.vast?.of), level = (i) => r1(F.pool[i] ? F.rim[i] : F.h[i]);
  for (let i = 0; i < N; i++) if (!F.mass[i] && !F.keep[i] && !F.vista?.[i] && !F.foreign[i] && F.near[i] > 2 && F.cap[i] !== F.cap[i]) by[F.own[i]].push(i);
  by.forEach((list, k) => {
    if (list.length < 300 || hall.has(k) || (k === 0 && F.hall)) return;
    const count = new Map(); for (const i of list) count.set(level(i), (count.get(level(i)) ?? 0) + 1);
    const y = [...count].sort((a, b) => b[1] - a[1])[0][0], box = [SIZE, SIZE, 0, 0], mine = list.filter((i) => level(i) === y);
    for (const i of mine) { const x = i % SIZE, z = (i - x) / SIZE; T[i] = 1; box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], z); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], z); }
    const B = biggest({ T, box }, () => true, 14, 15);
    for (const i of mine) T[i] = 0;
    if (!B) return;
    const x = B.x + B.w / 2 - HALF, z = B.z + B.d / 2 - HALF, far = F.near[Math.floor(B.z + B.d / 2) * SIZE + Math.floor(B.x + B.w / 2)];
    if (F.marks.some((m) => Math.hypot(m.x - x, m.z - z) < 30)) return;
    got.push({ ...B, cx: x, cz: z, worth: Math.min(B.w * B.d, 480) - 5 * Math.max(0, far - 18) });   // (large, and not far from where one goes)
  });
  const taken = [];
  for (const B of got.sort((a, b) => b.worth - a.worth)) {
    if (taken.length === 2 || taken.some((q) => Math.hypot(q.cx - B.cx, q.cz - B.cz) < 50)) continue;
    taken.push(B);
    for (let z = B.z; z < B.z + B.d; z++) for (let x = B.x; x < B.x + B.w; x++) plot[z * SIZE + x] = 1;
  }
  return plot;
}

// does the square hold ground that is agreed on with a neighbouring area?
const holds = (F, x, z, w) => { for (let c = 0; c < w; c++) for (let a = 0; a < w; a++) if (F.inside(x + a, z + c) && (F.keep[F.at(x + a, z + c)] || F.vista?.[F.at(x + a, z + c)])) return true; return false; };
const surface = (F, i) => { let y = F.mass[i] === 1 ? null : F.mass[i] === 2 ? F.massTop[i] : F.h[i]; for (const f of F.floors.get(i) ?? []) if (y === null || f.y > y) y = f.y; return y; };

function land(F, { y: base, share }, n, shaft, plot) {
  const salt = 9220 + n * 10;
  const state = new Uint8Array(N), h = new Float32Array(N).fill(NaN), wl = new Float32Array(N).fill(NaN);   // state: 0 missing, 1 floor, 2 solid
  const D = layDistricts((a, b, s) => F.u(a, b, s), (s, x, z, w) => F.noise(s, x, z, w), { salt: salt + 400, spacing: 54, extra: 0.15 });
  const { level, h: flat } = levelReaches(D, ({ x, z }) => base + TERRACE * Math.round(Math.max(-1.4, Math.min(1.4, (F.noise(salt + 3, x, z, 58) - 0.5) * 3.6))));
  const own = new Uint8Array(N).map((_, i) => reachOf(D, i)), reaches = D.sites.map(({ x, z }, k) => ({ x, z, y: r1(level[k]), ...character(F, k, n + 1, F.far(x, z), lookOf(F.base, x + F.ox, z + F.oz)) }));
  // whole reaches are there or missing, the ones nearest the shafts first, so that a land hangs together through its own necks
  const near = (s) => Math.min(...F.shafts.map((q) => Math.hypot(q.x + q.w / 2 - s.x, q.z + q.w / 2 - s.z)));
  const order = reaches.map((s, k) => [near(s) / 60 + 1.1 * F.noise(salt, s.x, s.z, 70), k]).sort((a, b) => a[0] - b[0]), there = new Set(order.slice(0, Math.round(order.length * share)).map((e) => e[1]));
  const stub = new Uint8Array(N);
  for (const L of D.links) if (there.has(L.a) !== there.has(L.b)) for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = L.s0 - 30; s < L.s0 + L.w + 30; s++) if (s >= 0 && s < SIZE && D.way[L.axis ? p * SIZE + s : s * SIZE + p]) stub[L.axis ? p * SIZE + s : s * SIZE + p] = 1;
  for (let z = -HALF + 6; z < HALF - 6; z++) for (let x = -HALF + 6; x < HALF - 6; x++) {
    const i = F.at(x, z);
    if (shaft[i] || plot[i] || F.keep[i] || F.vista?.[i]) continue;
    state[i] = D.solid[i] ? 2 : there.has(own[i]) && !stub[i] ? 1 : 0;
    if (state[i] === 1) h[i] = flat[i];
  }
  // (a land is broad: what is left of it as a strip less than four metres wide, and is no way, is no part of it)
  const broad = new Uint8Array(N);
  for (let z = 6; z < SIZE - 10; z++) for (let x = 6; x < SIZE - 10; x++) { let all = true; for (let c = 0; c < 4 && all; c++) for (let a = 0; a < 4; a++) if (state[(z + c) * SIZE + x + a] !== 1) { all = false; break; } if (all) for (let c = 0; c < 4; c++) for (let a = 0; a < 4; a++) broad[(z + c) * SIZE + x + a] = 1; }
  for (let i = 0; i < N; i++) if (state[i] === 1 && !broad[i] && !D.way[i]) state[i] = 0;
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
    const R = reaches[own[i]];
    if (R.water === 'none' || D.cap[i] === D.cap[i]) continue;
    let level = true;
    for (let c = -1; c <= 1 && level; c++) for (let a = -1; a <= 1; a++) { const o = i + a + c * SIZE; if (!((state[o] === 1 || state[o] === 3) && Math.abs(h[o] - h[i]) < 0.01)) { level = false; break; } }
    if (level) sunk.set(i, R.water === 'basin' ? 1.2 : 0.4);
  }
  // one depth to a basin, no deeper than the air below leaves room for
  const rim = new Float32Array(N), basin = new Set(), done = new Set();
  for (const first of sunk.keys()) {
    if (done.has(first)) continue;
    const list = [first], y = h[first]; done.add(first);
    for (const i of list) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (sunk.has(o) && !done.has(o) && Math.abs(h[o] - y) < 0.01) { done.add(o); list.push(o); } }
    const deep = list.map((i) => { const s = [0, 1, -1, SIZE, -SIZE].reduce((m, d) => { const v = surface(F, i + d); return v === null ? m : m === null ? v : Math.max(m, v); }, null); return s === null ? sunk.get(i) : Math.min(sunk.get(i), STEP * Math.max(0, Math.floor((y - SLAB - LEAST - s) / STEP + 0.01))); });
    // where only a little of it has no room, that part stays deck
    const sorted = deep.slice().sort((a, b) => a - b), d = sorted[Math.floor(sorted.length * 0.15)];
    if (d > 0.1) list.forEach((i, k) => { if (deep[k] < d - 0.01) return; basin.add(i); rim[i] = y; });
    for (const i of list) if (basin.has(i)) { wl[i] = levelBy(y); h[i] = r1(y - d); }
  }
  // of whole pieces like those of the ground, and no puddles
  const ok = new Uint8Array(N), dry = (i) => { basin.delete(i); wl[i] = NaN; h[i] = rim[i]; };
  for (const i of basin) ok[i] = 1;
  trimPools(ok, SIZE);
  for (const i of [...basin]) if (!ok[i]) dry(i);
  const wet = new Set();
  for (const first of [...basin]) {
    if (wet.has(first)) continue;
    const list = [first]; wet.add(first);
    for (const i of list) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (basin.has(o) && !wet.has(o)) { wet.add(o); list.push(o); } }
    if (list.length < 40) for (const i of list) dry(i);
  }
  keepWays(h, basin, rim, (i) => state[i] === 1 || state[i] === 3);
  layPoolSteps(h, basin, rim, (i) => state[i] === 1 || state[i] === 3, (k) => F.u(Math.round(k * 2), n, salt + 8));

  // its ceiling: one level to a reach
  const topAt = (i) => r1(reaches[own[i]].y + Math.min(5.2, reaches[own[i]].tall));
  // how far each missing tile is from the land's edge
  const far = new Uint8Array(N).fill(255), ring = [];
  for (let i = 0; i < N; i++) if (state[i] === 1 || state[i] === 3) { far[i] = 0; ring.push(i); }
  for (const i of ring) if (far[i] < VOID) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (far[o] === 255 && state[o] === 0 && !plot[o]) { far[o] = far[i] + 1; ring.push(o); } }
  // only round the shafts does a land look out over open air; elsewhere it ends at a wall
  const about = (i) => { const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return F.shafts.some((s) => x >= s.x - VOID && z >= s.z - VOID && x < s.x + s.w + VOID && z < s.z + s.w + VOID); };
  let area = 0;
  for (let i = 0; i < N; i++) {
    if (state[i] === 1) { F.floor(i, { y: h[i], head: D.cap[i] === D.cap[i] ? D.cap[i] : r1(Math.max(2.8, topAt(i) - h[i])), neck: D.cap[i] === D.cap[i], k: 4 + n, wl: wl[i], under: r1(Math.max(0, ...D4.map(([dx, dz]) => { const o = i + dx + dz * SIZE; return basin.has(o) ? h[i] - h[o] : 0; }))) }); area++; } else if (state[i] === 3) openUp(F, i, F.h[i], Math.max(F.h[i] + 2.8, topAt(i))); else if (state[i] === 0 && far[i] <= VOID && !shaft[i] && !F.keep[i] && about(i) && F.noise(salt + 7, (i % SIZE) & ~7, Math.floor(i / SIZE) & ~7, 40) > 0.52) {
      const s = surface(F, i);
      if (s !== null && s < base && F.cap[i] !== F.cap[i]) { openUp(F, i, s, topAt(i)); (F.atrium ??= new Uint8Array(N))[i] = 1; }   // meant to be high: a land looks out here
    }
  }
  F.lands.push({ n, y: base, area, reaches, own, sides: sidesOf(D) });
  restart(F);
}

// can a floor lie here at height y, in open air? { meet } one does already, { raise } the ground comes up to carry it
function fit(F, x, z, y, head, rock) {
  if (Math.max(Math.abs(x), Math.abs(z)) > HALF - 6) return null;
  if (F.marks.some((m) => Math.hypot(x + 0.5 - m.x, z + 0.5 - m.z) < 6)) return null;   // the middle of a landmark's shaft stays open to the sky
  const i = F.at(x, z);
  if (F.plot[i]) return null;
  // (a way over a border may lie over the ground both areas have agreed on, where that is this one's own)
  if (F.keep[i] && !(rock === 2 && !F.foreign[i] && [2, -2, 2 * SIZE, -2 * SIZE].every((d) => !F.foreign[i + d]))) return null;
  const spans = F.column(x, z), out = { i, y, hi: y + head };
  for (const s of spans) {
    if (Math.abs(s.lo - y) < 0.05) return s.wl === s.wl ? null : { i, y, meet: true };
    if (y > s.lo) {
      if (y < s.hi) { if (s.hi - y >= LEAST) out.hi = Math.min(out.hi, s.hi); out.open = true; }   // (just under a ceiling it comes through a slot in that)
      if (y - s.lo < SLAB + LEAST && s.k > 3) {   // the foot of a stair stands on the floor of a land
        const f = (F.floors.get(i) ?? []).find((q) => Math.abs(q.y - s.lo) < 0.05);
        if (!f || f.neck || f.wl === f.wl) return null;
        out.on = f;
      } else if (y - s.lo < SLAB + LEAST) { if (s.k !== 0 || F.near[i] < 3 || F.cap[i] === F.cap[i] || F.keep[i] || (F.floors.get(i) ?? []).some((f) => f.y < y)) return null; out.raise = true; }   // (what both areas have agreed on stays as it is)
    } else { if (s.lo - SLAB - y < LEAST) return null; out.hi = Math.min(out.hi, s.lo - SLAB); }
  }
  if (F.near[i] < 3 && F.mass[i] !== 1 && y > F.h[i] && y < F.h[i] + 3.4) return null;
  if (!out.open && !rock) return null;
  for (const [dx, dz] of D4) for (const s of F.column(x + dx, z + dz)) if (s.wl === s.wl && s.wl > y - 0.02 && s.lo < out.hi && y < s.hi) return null;
  return out;
}
function put(F, t, k) {
  if (t.meet) return;
  if (t.raise) { (F.hollows ??= new Map()).set(t.i, { lo: F.hollows?.get(t.i)?.lo ?? F.h[t.i], y: t.y, wl: F.wl[t.i] }); F.h[t.i] = t.y; F.wl[t.i] = NaN; F.pool[t.i] = 0; openUp(F, t.i, t.y, t.hi); return; }
  // (what is under the land keeps its ceiling)
  if (t.on) F.floors.set(t.i, F.floors.get(t.i).filter((f) => f !== t.on));
  F.floor(t.i, { y: t.y, head: r1(t.hi - t.y), k, wl: NaN, ...(t.on ? { under: r1(t.y - t.on.y + (t.on.under ?? 0)) } : {}) });
}

// would the ground, raised to carry these tiles, shut a way?
function shuts(F, tiles) {
  const up = tiles.filter((t) => t.raise).map((t) => [t.i, F.h[t.i], t.y]);
  if (!up.length) return false;
  const own = new Set(up.map((u) => u[0])), before = F.flood();
  for (const [i, , b] of up) F.h[i] = b;
  const now = F.flood();
  let lost = 0;
  for (let i = 0; i < N; i++) if (before[i] && !now[i] && !own.has(i)) lost++;
  for (const [i, a] of up) F.h[i] = a;
  return lost > 8;
}

// a gallery winding up inside a shaft; it stops at the shaft's own top
function wind(F, s) {
  for (let z = s.z; z < s.z + s.w; z++) for (let x = s.x; x < s.x + s.w; x++) { const i = F.at(x, z), y = surface(F, i); if (y !== null) openUp(F, i, y, s.top); }
  const w = s.w > 22 ? 4 : 3, side = s.w;
  for (let first = 0; first < 4; first++) {
    let y = s.y, d = first, n = 0;
    for (; y < s.top - 6; n++) {
      const [dx, dz] = D4[d], cx = d === 0 || d === 3 ? 0 : side - w, cz = d === 0 || d === 1 ? 0 : side - w, rise = Math.max(0, Math.min(side - 2 * w, Math.floor((s.top - 2.8 - y) / STEP))), tiles = [];   // every side climbs, from corner to corner
      let ok = true;
      for (let k = 0; k < side - w && ok; k++) for (let q = 0; q < w; q++) {
        const up = k < w ? 0 : Math.min(rise, k - w + 1), t = fit(F, s.x + cx + (dx > 0 ? k : dx < 0 ? w - 1 - k : q), s.z + cz + (dz > 0 ? k : dz < 0 ? w - 1 - k : q), r1(y + STEP * up), 99, true);
        if (!t) { ok = false; break; }
        tiles.push(t);
      }
      const gain = STEP * rise;
      if (!ok || shuts(F, tiles)) break;
      for (const t of tiles) put(F, t, 3);
      y = r1(y + gain); d = (d + 1) % 4;
    }
    if (n) { s.turns = n; return; }
  }
}

// ways up: breadth first from the edge of every piece of floor not yet reached, out through open air and down, a landing
// every so often, till they stand on something that is reached. Straight ones win; some pieces get several
function link(F, r) {
  for (let round = 0; round < 6; round++) {
    const got = F.reach(false), seen = new Uint32Array(N), pieces = [], key = (i, y) => i * 64 + Math.round((y + 24) * 10) * N * 64;   // seen: a bit for each floor of the tile
    const see = (i, list, y) => { for (let m = 0; m < list.length; m++) if (Math.round((list[m].y + 24) * 10) === Math.round((y + 24) * 10)) seen[i] |= 1 << m; };   // (two may lie at one height)
    for (const [i, list] of F.floors) for (let m = 0; m < list.length; m++) {
      if (seen[i] >>> m & 1 || list[m].k < 3) continue;
      const mine = [[i, list[m].y]]; see(i, list, list[m].y);
      let done = false;
      for (const [a, y] of mine) {
        const col = F.column((a % SIZE) - HALF, Math.floor(a / SIZE) - HALF);
        let n = 0;
        while (n < col.length && Math.abs(col[n].lo - y) >= 0.05) n++;
        if (n === col.length) continue;
        if (got[a] >>> n & 1) done = true;
        for (let k = 0; k < 4; k++) {
          const j = a + D4[k][0] + D4[k][1] * SIZE, there = F.floors.get(j);
          if (there) for (let q = 0; q < there.length; q++) if (!(seen[j] >>> q & 1) && Math.abs(there[q].y - y) <= STEP + 0.01) { see(j, there, there[q].y); mine.push([j, there[q].y]); }
        }
      }
      if (mine.reduce((c, [a]) => c + (F.foreign[a] ? 0 : 1), 0) > 250) pieces.push({ mine, done, keys: round > 1 ? new Set(mine.map(([a, y]) => key(a, y))) : null });
    }
    // every land gets more than one way down: the first round for all, later ones for those still cut off
    const todo = pieces.filter((p) => (round === 0 ? true : !p.done));
    if (!todo.length) break;
    for (const p of todo) {
      const want = round === 0 ? 1 + Math.round(p.mine.length / 2600) : 1;
      let made = 0;
      // what it may come down to: ground one gets to; later any other piece, which may have a way down of its own
      const lands = (o, m, y) => got[o] >>> m & 1 || (round > 1 && !p.keys.has(key(o, y)));
      for (let t = 0; t < (round ? 1100 : 400) * want && made < want; t++) {
        const [i, y] = p.mine[Math.floor(r() * p.mine.length)], d = Math.floor(r() * 4), w = 3 + Math.floor(r() * (round ? 2 : 4));
        if (stair(F, r, i, y, d, w, round, lands)) made++;
      }
      // no way down from any edge of it: then through the middle of the floor
      for (let t = 0, dug = 0; t < 9000 && dug < 60 && round && made < want; t++) {
        const [i, y] = p.mine[Math.floor(r() * p.mine.length)], done = well(F, r, i, y, Math.floor(r() * 4), 3 + Math.floor(r() * 3), round, lands);
        if (done !== null) dug++;
        if (done) made++;
      }
    }
  }
}

// the ways over the borders, storeys up: both areas lay the same strip, and each looks for a way down from its own end. Where one
// finds none it leaves the strip out: then the other's ends at a wall
const strip = (o) => { const out = []; for (let p = o.from; p < o.to; p++) for (let s = 0; s < o.w; s++) out.push(o.axis ? [o.side + s, p] : [p, o.side + s]); return out; };
// about the line between the two, the ceiling is the one both know of, whatever was done to it since
export function evenCrossings(F) {
  for (const o of F.overs ?? []) for (const [x, z] of strip(o)) {
    const i = F.at(x, z), s = [1, 2, 3, 4].some((d) => [d, -d, d * SIZE, -d * SIZE].some((e) => F.foreign[i + e] !== F.foreign[i])) && F.column(x, z).find((t) => Math.abs(t.lo - o.y) < 0.05);
    if (s) s.hi = r1(o.y + o.head);
  }
}
function crossings(F, r) {
  F.crossed = 0;
  for (const o of F.overs ?? []) {
    const first = outward(F, o), got = F.reach(false);
    const lands = (t, m) => got[t] >>> m & 1;
    for (let t = 0; t < 12000; t++) {
      // straight on over the whole of it or a part; then out of its side, or from the other end; and any of these level for longer
      const turn = t > 1500 && t % 3 > 0, out = t > 1500 && t % 5 === 0 ? !first : first, w = turn || r() < 0.6 ? 2 + Math.floor(r() * (Math.min(o.w, turn ? o.to - o.from : 99) - 1)) : o.w;
      const p = turn ? o.from + Math.floor(r() * (o.to - o.from - w + 1)) : out ? o.from : o.to - 1, s = turn ? o.side + (o.w >> 1) : o.side + Math.floor(r() * (o.w - w + 1)), e = turn ? (o.axis ? 0 : 1) + (r() < 0.5 ? 2 : 0) : o.axis ? (out ? 3 : 1) : out ? 2 : 0;
      if (stair(F, r, F.at(...(o.axis ? [s, p] : [p, s])), o.y, e, w, 2, lands, r() < 0.4 ? 0 : Math.floor(r() * (t > 1500 ? 44 : 24)), 60)) { F.crossed++; break; }
    }
  }
}

// A stairwell: a long hole in the middle of a dry floor, and a stair that goes down in it. -> was it laid? null: no room for one
const HOLE = 7;
function well(F, r, i, y, d, w, round, lands) {
  const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, [dx, dz] = D4[d], at = (k, s) => [x + dx * k + (dz ? s : 0), z + dz * k + (dx ? s : 0)];
  const lies = (a, c) => { if (!F.inside(a, c)) return null; const o = F.at(a, c), f = F.keep[o] || F.foreign[o] ? null : (F.floors.get(o) ?? []).find((q) => Math.abs(q.y - y) < 0.05); return f && f.k > 3 && f.wl !== f.wl && !f.neck ? f : null; };
  // (a look at the corners first: most places are not broad enough)
  if (![[-2, -1], [HOLE, w], [-2, w], [HOLE, -1]].every(([k, s]) => lies(...at(k, s)))) return null;
  for (let k = -2; k <= HOLE; k++) for (let s = -1; s <= w; s++) if (!lies(...at(k, s))) return null;
  const was = [];
  for (let k = 0; k < HOLE; k++) for (let s = 0; s < w; s++) {
    const [a, c] = at(k, s), o = F.at(a, c), f = lies(a, c);
    was.push([o, F.floors.get(o), F.air.get(o)]);
    F.floors.set(o, F.floors.get(o).filter((q) => q !== f)); F.air.set(o, [...(F.air.get(o) ?? []), [r1(y - STEP * (k + 1)), y + f.head]]); stale(F, o);
  }
  const [a, c] = at(-1, 0);
  if (stair(F, r, F.at(a, c), y, d, w, round, lands, 0, 44)) { F.wells = (F.wells ?? 0) + 1; return true; }
  for (const [o, floors, air] of was) { F.floors.set(o, floors); if (air) F.air.set(o, air); else F.air.delete(o); stale(F, o); }
  return false;
}

// one way down from floor (i, y): to the edge in direction d, then steps out over the air. It is laid only when it arrives
function stair(F, r, i, y, d, w, round, lands, level = null, dig = 0) {
  let x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, [dx, dz] = D4[d];
  const has = (a, c) => F.column(a, c).some((s) => Math.abs(s.lo - y) < 0.05 && s.wl !== s.wl);
  let k = 0;
  while (has(x + dx, z + dz) && k++ < 40) { x += dx; z += dz; }
  if (k >= 40) return false;
  for (let s = 0; s < w; s++) if (!has(x + (dz ? s : 0), z + (dx ? s : 0)) || has(x + dx + (dz ? s : 0), z + dz + (dx ? s : 0))) return false;
  const tiles = [], used = new Map(), rock = dig || (round > 1 ? 26 : round > 0 ? 12 : 3), y0 = y;
  let blind = 0, flight = 0, land = 0, arrived = 0, most = 9 + Math.floor(r() * 9), turns = round ? 2 : r() < 0.35 ? 2 : 0, bridge = level ?? (r() < 0.4 ? 0 : 1 + Math.floor(r() * (round ? 14 : 8)));   // level at first, out over the air, then one slope
  const goal = r() < 0.35 && !round ? 14 : 0;   // some go on past the first floor they could reach, two lands down
  for (let n = 0; n < 150; n++) {
    x += dx; z += dz;
    const down = land > 0 || bridge > 0 ? 0 : STEP;
    y = r1(y - down);
    const row = [];
    let meet = 0, dark = 0;
    for (let s = 0; s < w; s++) {
      const X = x + (dz ? s : 0), Z = z + (dx ? s : 0), t = fit(F, X, Z, y, 3, dig === 60 ? 2 : true), key = X * 1000 + Z;
      if (!t || (used.has(key) && Math.abs(used.get(key) - y) < SLAB + LEAST)) return false;
      if (t.meet) { meet++; const c = F.column(X, Z), m = c.findIndex((q) => Math.abs(q.lo - y) < 0.05); if (lands(t.i, m, y)) arrived++; } else if (!t.open) dark++;
      row.push([t, key]);
    }
    if (dark === w && ++blind > rock) return false;
    for (const [t, key] of row) { tiles.push(t); used.set(key, y); }
    if (meet === w) {
      if (arrived < w || y0 - y < goal) { if ((y0 - y < 2 && dig < 60) || arrived < w) return false; }
      // where it lands the ground comes up to it: not if that shuts a way
      if (shuts(F, tiles)) return false;
      for (const t of tiles) put(F, t, 3);
      F.stairs.push({ rise: r1(y0 - y), w, turns: 0, n: n + 1 });
      return true;
    }
    arrived = 0;
    if (bridge > 0) bridge--; else if (land > 0) {
      land--;
      if (!land && turns > 0) {   // round the corner: the landing is as deep as the way is wide
        const side = r() < 0.5 ? 1 : 3, x0 = x + (dx > 0 ? 1 - w : 0), z0 = z + (dz > 0 ? 1 - w : 0);
        d = (d + side) % 4; [dx, dz] = D4[d]; turns--;
        x = dx > 0 ? x0 + w - 1 : x0; z = dz > 0 ? z0 + w - 1 : z0;
      }
    } else if (++flight >= most && turns > 0) { flight = 0; land = w; }   // a landing only where it turns: else one slope all the way
  }
  return false;
}
