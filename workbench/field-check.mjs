// Acceptance check of the continuous multi-floor world (js/field.js), pure Node, no browser.
// Usage: node workbench/field-check.mjs [seed ...]            default 28 42 7 101 5 202; one child process per seed
//        node workbench/field-check.mjs 28:3                 the fourth area of that world, as the game lays it
//        node workbench/field-check.mjs --maps=<dir> [seed]   also writes plan and section PNGs
//        node workbench/field-check.mjs --controls [seed]     negative controls: damage a finished world, the check must turn red
import { fork } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync, crc32 } from 'node:zlib';
import { Field, SIZE, HALF } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { Walker } from '../js/field-walker.js';
import { upToLeap } from '../js/field-exit.js';
import { network } from '../js/field-ways.js';
import { Signs } from '../js/field-signs.js';
import { wayTo } from '../js/field-ways.js';

const SEEDS = [28, 42, 7, 101, 5, 202], PARALLEL = 5;
const N = SIZE * SIZE, D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const UP = 0.45, DOWN = 0.7, HEADROOM = 1.9, BODY = 1.75, RADIUS = 0.3, EPS = 1e-3;
// What the world is meant to be now (docs/field-world.md): mostly broad space that at times turns narrow, so there is a least and a
// most of narrow ways; one of the spaces truly large; more than a third of the floor under or over another. Storeys are counted in
// one area by itself, the galleries that come over from its neighbours are not. Pool beds and the hall one only looks into are not to be reached
const NEED = { space: 75, narrow: [6, 22], groundPiece: 2000, two: 35, three: 10, atria: 6, atriumAir: 14, atriumArea: 60, rise: 14, reach: 99, climb: 30, slab: 0.25 };
const WALKED_STEP = 300;          // frames allowed to get from one tile of the line to the next
const MARK_NEAR = 13;             // the line visits a mark when it comes this close to it (half a shaft, m)

const pct = (a, b) => (b ? (100 * a) / b : 0);
const f1 = (v) => v.toFixed(1);
const tx = (i) => (i % SIZE) - HALF;
const tz = (i) => Math.floor(i / SIZE) - HALF;
const inPlan = (x, z) => x >= -HALF && z >= -HALF && x < HALF && z < HALF;
const quantile = (sorted, q) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))] : NaN);

// ---------- the world as flat arrays, read through column() only, so that damage to the world is seen ----------
function snapshot(F) {
  const first = new Int32Array(N + 1), spans = [], tile = [];
  for (let i = 0; i < N; i++) {
    first[i] = spans.length;
    for (const s of F.column(tx(i), tz(i))) { spans.push(s); tile.push(i); }
  }
  first[N] = spans.length;
  return { F, first, spans, tile, M: spans.length };
}
const standable = (s) => s.k !== 2 && s.hi - s.lo >= HEADROOM - 1e-4;
const overlap = (a, b) => Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo);
// whether one of F.columns stands in the way of a body whose feet are at y at point (x, z)
function solidIndex(F) {
  const by = new Map();
  for (const c of F.columns) {
    const e = (c.r ?? Math.max(c.hx, c.hz)) + RADIUS;
    for (let z = Math.floor(c.z - e); z <= c.z + e; z++) for (let x = Math.floor(c.x - e); x <= c.x + e; x++) {
      const k = (z + HALF) * SIZE + x + HALF;
      (by.get(k) ?? by.set(k, []).get(k)).push(c);
    }
  }
  const hits = (c, x, z, grow) => (c.r === undefined ? Math.abs(x - c.x) < c.hx + grow && Math.abs(z - c.z) < c.hz + grow : Math.hypot(x - c.x, z - c.z) < c.r + grow);
  const at = (x, z) => by.get((Math.floor(z) + HALF) * SIZE + Math.floor(x) + HALF) ?? [];
  return {
    body: (x, z, y) => at(x, z).some((c) => c.y0 < y + BODY && c.y1 > y + 0.05 && hits(c, x, z, RADIUS)),
    point: (x, z, y) => at(x, z).some((c) => c.y0 < y && c.y1 > y && hits(c, x, z, 0)),
  };
}
// the player's step rule: up to 0.45, down to 0.70, with headroom over the edge and no column at the middle of the tile
function stepGraph(S, solid) {
  const free = new Uint8Array(S.M), next = Array.from({ length: S.M }, () => []), prev = Array.from({ length: S.M }, () => []);
  for (let a = 0; a < S.M; a++) free[a] = solid.body(tx(S.tile[a]) + 0.5, tz(S.tile[a]) + 0.5, S.spans[a].lo) ? 0 : 1;
  for (let a = 0; a < S.M; a++) {
    const s = S.spans[a], x = tx(S.tile[a]), z = tz(S.tile[a]);
    for (const [dx, dz] of D4) {
      if (!inPlan(x + dx, z + dz)) continue;
      const o = S.tile[a] + dx + dz * SIZE;
      for (let b = S.first[o]; b < S.first[o + 1]; b++) {
        const t = S.spans[b], d = t.lo - s.lo;
        if (!free[b] || d > UP + EPS || -d > DOWN + EPS || overlap(s, t) < HEADROOM - 1e-4) continue;
        next[a].push(b); prev[b].push(a);
      }
    }
  }
  return { free, next, prev };
}
function flood(edges, from) {
  const got = new Uint8Array(edges.length), q = [];
  for (const a of from) if (!got[a]) { got[a] = 1; q.push(a); }
  for (const a of q) for (const b of edges[a]) if (!got[b]) { got[b] = 1; q.push(b); }
  return got;
}
const startNode = (S) => { const [x, z] = S.F.start, i = (z + HALF) * SIZE + x + HALF; let b = S.first[i]; for (let a = b + 1; a < S.first[i + 1]; a++) if (S.spans[a].lo < S.spans[b].lo) b = a; return b; };
const lineNodes = (S) => S.F.line.map((p) => { const i = (p.z + HALF) * SIZE + p.x + HALF; for (let a = S.first[i]; a < S.first[i + 1]; a++) if (Math.abs(S.spans[a].lo - p.y) < 0.02) return a; return -1; });
// connected pieces of the nodes in `keep`, two of them joined when a body can step either way
function pieces(S, G, keep) {
  const seen = new Uint8Array(S.M), out = [];
  for (let s = 0; s < S.M; s++) {
    if (!keep(s) || seen[s]) continue;
    const list = [s]; seen[s] = 1;
    for (const a of list) for (const e of [G.next[a], G.prev[a]]) for (const b of e) if (!seen[b] && keep(b)) { seen[b] = 1; list.push(b); }
    out.push(list);
  }
  return out.sort((a, b) => b.length - a.length);
}
function describe(S, list) {
  let x = 0, z = 0, lo = Infinity, hi = -Infinity;
  for (const a of list) { x += tx(S.tile[a]); z += tz(S.tile[a]); lo = Math.min(lo, S.spans[a].lo); hi = Math.max(hi, S.spans[a].lo); }
  const s = list[Math.floor(list.length / 2)], k = [...new Set(list.map((a) => S.spans[a].k))].sort().join(',');
  return `${list.length} m2 centre (${Math.round(x / list.length)},${Math.round(z / list.length)}) one tile (${tx(S.tile[s])},${tz(S.tile[s])}) y ${f1(lo)}..${f1(hi)} k ${k}`;
}

// ---------- 1. ratio ----------
function checkRatio(S, solidFloor) {
  const stair = (s) => s.k === 3;
  const floor = (a) => standable(S.spans[a]) && !(solidFloor && !solidFloor[a]);
  // the broad floor's neighbour to the east and south: the nearest floor within one step, stairs left out
  const near = (a, dx, dz) => {
    const x = tx(S.tile[a]) + dx, z = tz(S.tile[a]) + dz;
    if (!inPlan(x, z)) return -1;
    const o = S.tile[a] + dx + dz * SIZE, s = S.spans[a];
    let best = -1, bd = UP + EPS;
    for (let b = S.first[o]; b < S.first[o + 1]; b++) {
      const t = S.spans[b], d = Math.abs(t.lo - s.lo);
      if (floor(b) && !stair(t) && d <= bd && overlap(s, t) >= HEADROOM - 1e-4) { best = b; bd = d; }
    }
    return best;
  };
  const E = new Int32Array(S.M), So = new Int32Array(S.M);
  for (let a = 0; a < S.M; a++) { E[a] = near(a, 1, 0); So[a] = near(a, 0, 1); }
  const W = 7, good = new Uint8Array(S.M), cells = new Int32Array(W * W);
  for (let a = 0; a < S.M; a++) {
    if (!floor(a) || stair(S.spans[a])) continue;
    let row = a, ok = true;
    for (let c = 0; c < W && ok; c++) {
      if (c) row = So[row];
      for (let q = 0, n = row; q < W; q++, n = n < 0 ? n : E[n]) {
        // every cell also a step at most from the one north of it, not only along the first column
        if (n < 0 || (c && Math.abs(S.spans[n].lo - S.spans[cells[(c - 1) * W + q]].lo) > UP + EPS)) { ok = false; break; }
        cells[c * W + q] = n;
      }
    }
    if (ok) for (const n of cells) good[n] = 1;
  }
  let space = 0, narrow = 0, stairs = 0;
  for (let a = 0; a < S.M; a++) if (floor(a)) { if (stair(S.spans[a])) stairs++; else if (good[a]) space++; else narrow++; }
  const all = space + narrow + stairs;
  return { good, space: pct(space, all), narrow: pct(narrow, all), stair: pct(stairs, all), all };
}
function checkPieces(S, G, ratio) {
  const out = {};
  for (const k of [0, 4, 5, 6]) {
    const list = pieces(S, G, (a) => ratio.good[a] && S.spans[a].k === k);
    let all = 0;
    for (let a = 0; a < S.M; a++) if (S.spans[a].k === k && standable(S.spans[a])) all++;
    const sizes = list.map((l) => l.length);
    out[k] = { all, pieces: sizes.length, largest: sizes[0] ?? 0, median: sizes[Math.floor(sizes.length / 2)] ?? 0, big: sizes.filter((v) => v >= 400).length };
  }
  return out;
}

// ---------- 2. layers ----------
function checkLayers(S) {
  const F = S.F, high = new Uint8Array(N);
  let open = 0, two = 0, three = 0;
  for (let i = 0; i < N; i++) {
    let n = 0;
    for (let a = S.first[i]; a < S.first[i + 1]; a++) { if (standable(S.spans[a])) n++; if (S.spans[a].hi - S.spans[a].lo >= NEED.atriumAir - 1e-4) high[i] = 1; }
    if (n) open++;
    if (n >= 2) two++;
    if (n >= 3) three++;
  }
  const atria = [], seen = new Uint8Array(N);
  for (let s = 0; s < N; s++) {
    if (!high[s] || seen[s]) continue;
    const list = [s]; seen[s] = 1;
    for (const i of list) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (inPlan(tx(i) + dx, tz(i) + dz) && high[o] && !seen[o]) { seen[o] = 1; list.push(o); } }
    if (list.length >= NEED.atriumArea) atria.push(list.length);
  }
  return { two: pct(two, open), three: pct(three, open), twoAll: pct(two, N), threeAll: pct(three, N), open: pct(open, N), atria: atria.sort((a, b) => b - a), rise: Math.max(0, ...F.stairs.map((s) => s.rise)), stairs: F.stairs.length };
}

// ---------- 3. reach, 6. traps ----------
// which nodes the air of the reached ones runs into: neighbours whose air overlaps
function airFlood(S, from) {
  const got = new Uint8Array(S.M), q = [];
  for (let a = 0; a < S.M; a++) if (from[a]) { got[a] = 1; q.push(a); }
  for (const a of q) for (const [dx, dz] of D4) {
    if (!inPlan(tx(S.tile[a]) + dx, tz(S.tile[a]) + dz)) continue;
    const o = S.tile[a] + dx + dz * SIZE;
    for (let b = S.first[o]; b < S.first[o + 1]; b++) if (!got[b] && overlap(S.spans[a], S.spans[b]) > 0.05) { got[b] = 1; q.push(b); }
  }
  return got;
}
function checkReach(S, G) {
  const got = flood(G.next, [startNode(S)]);
  let all = 0, ok = 0;
  const look = new Set(S.F.vast?.tiles), meant = (a) => !(S.spans[a].wl > S.spans[a].lo + 0.05) && !look.has(S.tile[a]);   // dry floor, not the hall's
  for (let a = 0; a < S.M; a++) if (standable(S.spans[a]) && G.free[a] && meant(a)) { all++; ok += got[a]; }
  const core = S.F.reach(true);
  let coreOnly = 0, mineOnly = 0;
  for (let i = 0; i < N; i++) for (let a = S.first[i]; a < S.first[i + 1]; a++) {
    const c = (core[i] >>> (a - S.first[i])) & 1;
    if (c && !got[a]) coreOnly++;
    if (!c && got[a]) mineOnly++;
  }
  const air = airFlood(S, got);
  const lost = pieces(S, G, (a) => !got[a] && meant(a) && standable(S.spans[a]) && G.free[a]);
  const listed = lost.filter((l) => l.length > 40).map((l) => ({ text: describe(S, l), seen: l.some((a) => air[a]) }));
  return { got, share: pct(ok, all), all, lost: all - ok, lostPieces: lost.length, listed, coreOnly, mineOnly };
}
function checkTraps(S, G, got) {
  const home = flood(G.prev, lineNodes(S).filter((a) => a >= 0));
  const stuck = pieces(S, G, (a) => got[a] && !home[a]);
  const count = stuck.reduce((n, l) => n + l.length, 0);
  return { count, pieces: stuck.length, listed: stuck.slice(0, 8).map((l) => describe(S, l)) };
}

// ---------- 4. the line ----------
// walks the whole line; where it cannot go on it notes why, puts the body on the next tile and carries on
function walk(F, line) {
  const p = new Walker();
  p.teleport(F, line[0].x + 0.5, line[0].z + 0.5, 0, line[0].y);
  let frames = 0, metres = 0, climb = 0, low = p.floorH, high = p.floorH;
  const trouble = [], tile = (i) => `step ${i}/${line.length} tile (${line[i].x},${line[i].z}) y ${line[i].y.toFixed(2)}`;
  for (let i = 1; i < line.length; i++) {
    const X = line[i].x + 0.5, Z = line[i].z + 0.5;
    let n = 0;
    for (; (p.air || Math.hypot(p.x - X, p.z - Z) > 0.2) && n <= WALKED_STEP * (p.air ? 3 : 1); n++) {
      p.yaw = Math.atan2(-(X - p.x), -(Z - p.z));
      const x = p.x, z = p.z, h = p.floorH;
      p.update(F, 1 / 60, { x: 0, z: 1, run: false });
      metres += Math.hypot(p.x - x, p.z - z); frames++;
      climb += Math.max(0, p.floorH - h); low = Math.min(low, p.floorH); high = Math.max(high, p.floorH);
    }
    // stuck, or on another floor than the line says (it fell, or took a different way)
    let why = null;
    if (n > WALKED_STEP) why = `stuck at (${p.x.toFixed(2)},${p.z.toFixed(2)}) y ${p.floorH.toFixed(2)} heading for ${tile(i)}`;
    else if (Math.abs(p.floorH - line[i].y) > DOWN + EPS) why = `left the line at ${tile(i)}: body at y ${p.floorH.toFixed(2)}`;
    if (why) { trouble.push(why); p.teleport(F, X, Z, p.yaw, line[i].y); }
  }
  const end = line.at(-1);
  if (Math.abs(p.floorH - end.y) > UP + EPS) trouble.push(`ended at y ${p.floorH.toFixed(2)}, the line at ${end.y.toFixed(2)}`);
  const note = trouble.length ? `${trouble.length} places: ${trouble.slice(0, 3).join(' / ')}` : '';
  return { ok: !trouble.length, places: trouble.length, trouble, note, metres, minutes: frames / 3600, climb, low, high };
}
function checkLine(F) {
  if (!F.line.length) return { ok: false, note: 'the line is empty', marks: [] };
  // a leg that could not be routed is left out of F.line: the walk then meets a gap
  const fwd = walk(F, F.line), back = walk(F, [...upToLeap(F, F.line)].reverse());
  const marks = F.marks.map((m) => {
    const [ax, az] = m.at ? [m.at[0], m.at[2]] : [m.x, m.z];   // (the way out is some way from its mark)
    const near = F.line.filter((p) => Math.max(Math.abs(p.x - ax), Math.abs(p.z - az)) <= MARK_NEAR);
    return { n: m.n, x: m.x, z: m.z, visited: near.length > 0, y: near.length ? [Math.min(...near.map((p) => p.y)), Math.max(...near.map((p) => p.y))] : null };
  });
  const climb = F.line.reduce((a, p, i) => a + (i ? Math.max(0, p.y - F.line[i - 1].y) : 0), 0);
  const ok = fwd.ok && back.ok && marks.every((m) => m.visited) && climb >= NEED.climb;
  return { ok, fwd, back, marks, climb, low: Math.min(...F.line.map((p) => p.y)), high: Math.max(...F.line.map((p) => p.y)), note: fwd.note || back.note };
}

// ---------- 5. solid sense ----------
function checkSolid(S, solid) {
  const F = S.F, bad = { overlap: [], slab: [], water: [], headroom: [], column: [], window: [], lamp: [] };
  const at = (i) => `(${tx(i)},${tz(i)})`;
  const col = (x, z) => F.column(x, z);
  const kinds = {};
  // what stands beside the water, for the report; returns nothing to push
  const sortWater = (s, t) => {
    const drop = s.wl - (t.wl === t.wl ? t.wl : t.lo);
    const what = `${s.k >= 4 ? 'land water' : s.k === 3 ? 'gallery water' : 'ground water'} beside ${t.wl === t.wl ? 'lower water' : 'dry air'}, ${drop <= 0.15 ? 'face <=0.15 m' : drop <= 0.5 ? 'face 0.15-0.5 m' : 'face over 0.5 m'}`;
    kinds[what] = (kinds[what] ?? 0) + 1;
  };
  for (let i = 0; i < N; i++) {
    const x = tx(i), z = tz(i), c = col(x, z);
    for (let n = 0; n + 1 < c.length; n++) {
      const gap = c[n + 1].lo - c[n].hi;
      if (gap < -EPS) bad.overlap.push(`${at(i)} air ${f1(c[n].lo)}..${f1(c[n].hi)} and ${f1(c[n + 1].lo)}..${f1(c[n + 1].hi)}`);
      else if (gap < NEED.slab - EPS) bad.slab.push(`${at(i)} slab ${gap.toFixed(2)} m under floor y ${f1(c[n + 1].lo)}`);
    }
    for (const s of c) {
      if (!(s.wl > s.lo + 0.03)) continue;
      for (const [dx, dz] of D4) for (const t of col(x + dx, z + dz)) {
        // water next door that is as high or higher covers this face; the face then belongs to the higher one and is counted there
        if (t.lo < Math.min(s.wl, s.hi) - 0.03 && t.hi > s.lo + 0.03 && !(t.wl >= s.wl - 0.03)) (sortWater(s, t), bad.water.push(`${at(i)} water ${s.wl.toFixed(2)} on floor ${s.lo.toFixed(2)} stands beside (${x + dx},${z + dz}) air ${t.lo.toFixed(2)}..${t.hi.toFixed(2)} water ${t.wl === t.wl ? t.wl.toFixed(2) : 'none'} (k ${s.k}/${t.k})`));
      }
    }
  }
  bad.waterKinds = kinds;
  for (const p of F.line) {
    const s = col(p.x, p.z).find((q) => Math.abs(q.lo - p.y) < 0.02);
    if (!s || s.hi - s.lo < HEADROOM - 1e-4) bad.headroom.push(`(${p.x},${p.z}) y ${f1(p.y)} headroom ${s ? (s.hi - s.lo).toFixed(2) : 'no floor'}`);
    if (solid.body(p.x + 0.5, p.z + 0.5, p.y)) {
      const c = F.columns.find((q) => q.y0 < p.y + BODY && q.y1 > p.y + 0.05 && Math.abs(q.x - p.x - 0.5) < (q.r ?? q.hx) + RADIUS && Math.abs(q.z - p.z - 0.5) < (q.r ?? q.hz) + RADIUS);
      const edge = ['', ' edge=pier', ' edge=beam', ' edge=wall'][F.edge?.[(p.z + HALF) * SIZE + p.x + HALF] ?? 0];
      bad.column.push(`(${p.x},${p.z}) y ${f1(p.y)}: ${c.kind} at (${c.x},${c.z}) y ${f1(c.y0)}..${f1(c.y1)}${edge}`);
    }
  }
  for (const w of F.windows) {
    for (let k = 0; k < w.w; k++) {
      const x = w.x + (w.dz ? k : 0), z = w.z + (w.dx ? k : 0);
      const open = col(x, z).some((s) => s.lo <= w.y0 + EPS && s.hi >= w.y1 - EPS);
      const hole = col(x - w.dx, z - w.dz).find((s) => s.lo < w.y1 - EPS && s.hi > w.y0 + EPS);
      if (!open || hole || !(w.y1 > w.y0)) { bad.window.push(`(${x},${z}) facing (${w.dx},${w.dz}) pane ${f1(w.y0)}..${f1(w.y1)}: ${!open ? 'not open in front' : hole ? `air ${f1(hole.lo)}..${f1(hole.hi)} behind` : 'no height'}`); break; }
    }
  }
  // what hangs on a wall: air in front, solid behind. A sign on the floor or the ceiling: air about it
  for (const l of [...F.lamps.filter((q) => q.kind === 'wall'), ...allSigns(F)]) {
    const air = (d) => col(Math.floor(l.x + l.nx * d), Math.floor(l.z + l.nz * d)).some((s) => s.lo < l.y && s.hi > l.y), wall = l.kind === 'wall' || l.how === 'wall';
    if (!air(0.4) || (wall && air(-0.4))) bad.lamp.push(`${l.kind ?? `sign ${l.how}`} (${l.x},${l.z}) y ${f1(l.y)}: ${!air(0.4) ? 'no air before it' : 'no wall behind it'}`);
  }
  // a lamp in a ceiling: all of it under that ceiling and a hand's breadth clear of its edge, and clear of the other lamps
  // (what only gives light and has no body needs air about it, no more)
  const hung = F.lamps.filter((l) => l.kind === 'panel' && !l.noMesh);
  for (const l of hung) {
    const hx = (l.hx ?? l.r) + 0.3, hz = (l.hz ?? l.r) + 0.3;
    for (let z = Math.floor(l.z - hz); z < l.z + hz; z++) for (let x = Math.floor(l.x - hx); x < l.x + hx; x++) if (!F.column(x, z).some((s) => Math.abs(s.hi - l.y) < 0.05)) { bad.lamp.push(`${l.shape} (${l.x},${l.z}) y ${f1(l.y)}: over the edge of its ceiling at (${x},${z})`); z = Infinity; break; }
    if (hung.some((o) => o !== l && Math.abs(o.y - l.y) < 0.05 && Math.hypot(o.x - l.x, o.z - l.z) < 2.5)) bad.lamp.push(`${l.shape} (${l.x},${l.z}) y ${f1(l.y)}: right beside another`);
  }
  for (const l of F.lamps) {
    if (l.kind === 'wall') continue;
    const c = col(Math.floor(l.x), Math.floor(l.z));
    const under = c.some((s) => s.lo < l.y - 0.3 && s.hi >= l.y - 0.3);
    const above = c.some((s) => s.lo < l.y + 0.05 && s.hi > l.y + 0.05);
    if (!under || (l.kind !== 'sky' && !l.noMesh && above)) bad.lamp.push(`${l.kind} (${l.x},${l.z}) y ${f1(l.y)}: ${!under ? 'no air under it' : 'no solid above it'}; column ${c.map((s) => `${f1(s.lo)}..${f1(s.hi)}`).join(' ')}`);
  }
  return bad;
}

// the signs one meets who walks the ways to all goals
function allSigns(F) {
  const net = network(F), out = [], S = new Signs(F, net), at = (a) => ({ x: (net.tile[a] % SIZE) - HALF + 0.5, z: Math.floor(net.tile[a] / SIZE) - HALF + 0.5, y: net.spans[a].lo });
  let a = net.spans.findIndex((s, k) => s.line && net.tile[k] === F.at(F.line[0].x, F.line[0].z));
  F.marks.forEach((m, k) => { const to = wayTo(F, net, k); for (let n = 0; n < 4000; n++) { const { made } = S.update(at(a), m.n, to); if (made) out.push(made); if (to.to[a] < 0) break; a = net.next[a * 4 + to.to[a]]; } });
  return out;
}

// ---------- 7. same again ----------
const same = (s) => `${s.lo},${s.hi},${s.wl},${s.k}`;
function digest(F) {
  const h = createHash('sha1');
  for (let i = 0; i < N; i++) h.update(`${F.column(tx(i), tz(i)).map(same).join(';')}|`);
  h.update(JSON.stringify([F.line, F.columns, F.windows, F.lamps, F.start, F.marks]));
  return h.digest('hex').slice(0, 12);
}
function checkCopy(F) {
  const sig = (G, i) => G.column(tx(i), tz(i)).map(same).join(';');
  const sent = Field.from(structuredClone(F.pack())), rebuilt = Field.from(structuredClone(F.pack()));
  rebuilt.spans = new Array(N);          // without the cache: worked out again from the packed data
  let a = 0, b = 0;
  for (let i = 0; i < N; i++) { const want = sig(F, i); if (sig(sent, i) !== want) a++; if (sig(rebuilt, i) !== want) b++; }
  return { sent: a, rebuilt: b };
}

// ---------- 8. guidance ----------
function checkGuidance(S, solid, got) {
  const F = S.F, CELL = 8, grid = new Map(), seen = new Set();
  for (const p of F.line) {
    const key = `${p.x},${p.z},${p.y}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const k = `${Math.floor(p.x / CELL)},${Math.floor(p.z / CELL)}`;
    (grid.get(k) ?? grid.set(k, []).get(k)).push(p);
  }
  const air = (x, y, z) => {
    const X = Math.floor(x), Z = Math.floor(z);
    if (!inPlan(X, Z)) return false;
    const i = (Z + HALF) * SIZE + X + HALF;
    for (let a = S.first[i]; a < S.first[i + 1]; a++) if (y >= S.spans[a].lo - 0.02 && y <= S.spans[a].hi + 0.02) return !solid.point(x, z, y);
    return false;
  };
  const sees = (ax, ay, az, bx, by, bz) => {
    const n = Math.ceil(Math.hypot(bx - ax, by - ay, bz - az) / 0.3);
    for (let i = 1; i < n; i++) if (!air(ax + ((bx - ax) * i) / n, ay + ((by - ay) * i) / n, az + ((bz - az) * i) / n)) return false;
    return true;
  };
  let eyes = 0, hit = 0;
  for (let z = -HALF + 3; z < HALF; z += 6) for (let x = -HALF + 3; x < HALF; x += 6) {
    const i = (z + HALF) * SIZE + x + HALF;
    for (let a = S.first[i]; a < S.first[i + 1]; a++) {
      const s = S.spans[a];
      if (!got[a] || !standable(s) || s.line) continue;
      eyes++;
      const ex = x + 0.5, ez = z + 0.5, ey = Math.min(s.lo + 1.6, s.hi - 0.05), list = [];
      for (let q = Math.floor((z - 60) / CELL); q <= Math.floor((z + 60) / CELL); q++) for (let p = Math.floor((x - 60) / CELL); p <= Math.floor((x + 60) / CELL); p++) {
        for (const t of grid.get(`${p},${q}`) ?? []) { const d = Math.hypot(t.x + 0.5 - ex, t.y - ey, t.z + 0.5 - ez); if (d <= 60) list.push([d, t]); }
      }
      list.sort((m, n) => m[0] - n[0]);
      if (list.some(([, t]) => sees(ex, ey, ez, t.x + 0.5, t.y + 0.05, t.z + 0.5))) hit++;
    }
  }
  const far = [];
  let lost = 0;
  for (let a = 0; a < S.M; a++) if (got[a] && standable(S.spans[a]) && !S.spans[a].line) { if (S.spans[a].far === 255 || S.spans[a].far === undefined) lost++; else far.push(S.spans[a].far); }
  far.sort((a, b) => a - b);
  return { eyes, share: pct(hit, eyes), median: quantile(far, 0.5), p90: quantile(far, 0.9), noHome: pct(lost, lost + far.length), capped: pct(far.filter((v) => v >= 250).length, far.length) };
}

// ---------- maps ----------
function png(file, w, h, rgb) {
  const chunk = (type, data) => { const body = Buffer.concat([Buffer.from(type), data]), out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE(crc32(body), body.length + 4); return out; };
  const head = Buffer.alloc(13); head.writeUInt32BE(w, 0); head.writeUInt32BE(h, 4); head[8] = 8; head[9] = 2;
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) rgb.copy(raw, y * (w * 3 + 1) + 1, y * w * 3, (y + 1) * w * 3);
  writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', head), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}
const hsl = (h, s, l) => [0, 8, 4].map((n) => { const k = (n + h / 30) % 12; return Math.round(255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)))); });
const wetter = (c) => c.map((v, q) => Math.round(v * 0.4 + [60, 150, 235][q] * 0.6));
function maps(S, G, got, ratio, dir, seed) {
  const F = S.F, W = SIZE * 2, buf = Buffer.alloc(W * W * 3);
  const put = (b, w, x, y, c) => { if (x < 0 || y < 0 || x >= w) return; b.set(c, (y * w + x) * 3); };
  const layers = [[0, 0, 0], [47, 72, 88], [51, 101, 138], [85, 166, 48], [246, 174, 45], [242, 100, 25], [230, 57, 70], [255, 255, 255]];
  for (let i = 0; i < N; i++) {
    const x = i % SIZE, z = Math.floor(i / SIZE), c = F.column(x - HALF, z - HALF), ground = c.find((s) => s.k === 0 || s.k === 2);
    let low = ground ? hsl(230 - ((ground.lo + 8) / 18) * 200, 0.55, Math.max(0.2, Math.min(0.75, 0.34 + (ground.lo + 8) / 60))) : [22, 24, 28];
    if (ground?.wl === ground?.wl && ground) low = wetter(low);
    put(buf, W, x, z, low);
    const top = c.filter((s) => s.k >= 3).at(-1);
    let up = [52, 56, 62];
    if (top) up = top.k === 3 ? [250, 250, 250] : hsl([140, 45, 300][top.k - 4], 0.5, Math.max(0.25, Math.min(0.75, 0.45 + (top.lo - 9.6 * (top.k - 3)) / 30)));
    if (top && top.wl === top.wl) up = wetter(up);
    put(buf, W, x + SIZE, z, up);
    let n = 0, lost = false, narrow = 0, broad = 0;
    for (let a = S.first[i]; a < S.first[i + 1]; a++) if (standable(S.spans[a])) { n++; if (!got[a] && G.free[a]) lost = true; if (S.spans[a].k !== 3) { if (ratio.good[a]) broad++; else narrow++; } }
    put(buf, W, x, z + SIZE, lost ? [255, 0, 255] : layers[Math.min(7, n)]);
    put(buf, W, x + SIZE, z + SIZE, narrow ? [220, 60, 50] : broad ? [200, 215, 190] : n ? [255, 200, 90] : [30, 32, 36]);
  }
  for (const p of F.line) put(buf, W, p.x + HALF, p.z + HALF, [255, 120, 30]);
  for (const p of F.line) put(buf, W, p.x + HALF + SIZE, p.z + HALF, [255, 90, 60]);
  // plan: top left ground height and water, top right highest upper floor, bottom left floors over each other (pink: unreached), bottom right broad / narrow (red) / stair
  png(join(dir, `plan-${seed}.png`), W, W, buf);
  const cuts = [['z', F.start[1]], ['x', F.start[0]], ...F.marks.flatMap((m) => [['z', m.z], ['x', m.x]])];
  const Y0 = -12, Y1 = 48, K = 3, H = (Y1 - Y0) * K, sec = Buffer.alloc(SIZE * 2 * (H + 4) * Math.ceil(cuts.length / 2) * 3, 255);
  const onLine = new Set(F.line.map((p) => `${p.x},${p.z},${Math.round(p.y * 10)}`));
  cuts.forEach(([axis, v], n) => {
    const ox = (n % 2) * SIZE, oy = Math.floor(n / 2) * (H + 4);
    for (let u = 0; u < SIZE; u++) {
      const x = axis === 'z' ? u - HALF : v, z = axis === 'z' ? v : u - HALF, c = F.column(x, z);
      for (let j = 0; j < H; j++) {
        const y = Y1 - (j + 0.5) / K, s = c.find((q) => q.lo <= y && q.hi > y);
        let color = [50, 53, 60];
        if (s) color = s.wl === s.wl && y < s.wl ? [70, 150, 235] : s.k === 3 ? [255, 215, 140] : s.k >= 4 ? [[190, 235, 190], [240, 220, 160], [235, 195, 240]][s.k - 4] : s.k === 2 ? [190, 190, 200] : [205, 225, 215];
        if (s && y - s.lo < 0.7 && onLine.has(`${x},${z},${Math.round(s.lo * 10)}`)) color = [255, 90, 30];
        put(sec, SIZE * 2, ox + u, oy + j, color);
      }
    }
  });
  // sections: in order of cuts, two a row; y from 48 (top) to -12, 3 px a metre
  png(join(dir, `sections-${seed}.png`), SIZE * 2, sec.length / 3 / (SIZE * 2), sec);
  return cuts.map(([a, v]) => `${a}=${v}`).join(' ');
}

// ---------- one seed ----------
const worldOf = (job) => { const [seed, i] = String(job).split(':').map(Number); return i >= 0 ? new Field(seed, areaPlan(i, 0)) : new Field(seed); };
function runSeed(seed, mapDir) {
  // (how much there is of what is asked of the world by itself; a single area of the long way has to be sound, no more)
  const amounts = String(seed).includes(':') ? ['largest space', 'layers', 'atria', 'broad and narrow', 'reach'] : [];
  const lines = [], say = (ok, name, text) => lines.push(`${ok === null || (!ok && amounts.includes(name)) ? 'INFO' : ok ? 'PASS' : 'FAIL'} [${seed}] ${name}: ${text}`);
  const t0 = Date.now(), F = worldOf(seed), built = Date.now() - t0, hash = digest(F);
  const S = snapshot(F), solid = solidIndex(F), G = stepGraph(S, solid);
  say(null, 'world', `built in ${(built / 1000).toFixed(1)} s, ${S.M} spans, ${F.columns.length} columns, ${F.windows.length} windows, ${F.lamps.length} lamps, ${F.stairs.length} stairs, hash ${hash}`);

  const R = checkRatio(S);
  say(R.space >= NEED.space && R.narrow >= NEED.narrow[0] && R.narrow <= NEED.narrow[1], 'ratio', `continuous ${f1(R.space)}% (>=${NEED.space}), narrow ${f1(R.narrow)}% (${NEED.narrow.join(' to ')}), stairs and galleries ${f1(R.stair)}% of ${R.all} m2`);
  const hard = checkRatio(S, G.free);
  say(null, 'ratio, column tiles not counted as floor', `continuous ${f1(hard.space)}%, narrow ${f1(hard.narrow)}%`);
  const P = checkPieces(S, G, R), ground = pct(P[0].largest, P[0].all);
  say(P[0].largest >= NEED.groundPiece, 'largest space', `largest continuous piece on the ground ${P[0].largest} m2 = ${f1(ground)}% of ${P[0].all} m2 ground floor (>=${NEED.groundPiece} m2)`);
  say(null, 'spaces per level', [0, 4, 5, 6].map((k) => `${k ? `land ${k - 3}` : 'ground'}: ${P[k].pieces} pieces, largest ${P[k].largest} m2, median ${P[k].median}, >=400 m2 ${P[k].big}`).join(' | '));

  const L = checkLayers(S);
  say(L.two >= NEED.two && L.three >= NEED.three, 'layers', `>=2 floors ${f1(L.two)}% (>=${NEED.two}), >=3 floors ${f1(L.three)}% (>=${NEED.three}) of the ${f1(L.open)}% of the square that has floor; of the whole square ${f1(L.twoAll)}% / ${f1(L.threeAll)}%`);
  say(L.atria.length >= NEED.atria, 'atria', `${L.atria.length} (>=${NEED.atria}) places of >=${NEED.atriumArea} m2 with air >=${NEED.atriumAir} m; areas ${L.atria.slice(0, 8).join(' ')}`);
  say(L.rise >= NEED.rise, 'longest stair', `rise ${f1(L.rise)} m (>=${NEED.rise}) among ${L.stairs} stairs`);

  const E = checkReach(S, G);
  say(E.share >= NEED.reach, 'reach', `${E.share.toFixed(2)}% (>=${NEED.reach}) of ${E.all} m2 dry floor; ${E.lost} m2 unreached in ${E.lostPieces} pieces, ${E.listed.length} over 40 m2; against F.reach(true): core only ${E.coreOnly}, mine only ${E.mineOnly}`);
  for (const l of E.listed) say(null, 'unreached piece', `${l.text}; ${l.seen ? 'its air is open to reached air (seen, not reachable)' : 'shut in (never seen)'}`);

  const W = checkLine(F);
  const leg = (name, w) => `${name} ${w.ok ? 'arrives' : 'FAILS'} ${w.metres.toFixed(0)} m ${f1(w.minutes)} min climb ${w.climb.toFixed(0)} m${w.ok ? '' : ` (${w.note})`}`;
  const way = W.fwd ? `${leg('there', W.fwd)}, ${leg('back', W.back)}` : W.note;
  if (amounts.length && !W.ok && W.fwd?.ok && W.back?.ok && W.marks.every((m) => m.visited)) W.ok = true;   // (an area may be on one level)
  say(W.ok, 'line', `${way}; path climb ${W.climb?.toFixed(0)} m (>=${NEED.climb}), lowest ${W.low?.toFixed(1)}, highest ${W.high?.toFixed(1)}; marks ${W.marks.map((m) => `${m.n}(${m.x},${m.z}) ${m.visited ? `y ${f1(m.y[0])}..${f1(m.y[1])}` : 'MISSED'}`).join(', ')}`);

  const B = checkSolid(S, solid);
  const names = { overlap: 'spans overlapping', slab: `slabs under ${NEED.slab} m`, water: 'water faces beside lower open air', headroom: 'line tiles under 1.9 m', column: 'columns on the line', window: 'windows off a real face', lamp: 'lamps misplaced' };
  for (const key of Object.keys(names)) {
    const extra = { window: ` of ${F.windows.length}`, lamp: ` of ${F.lamps.length}` }[key] ?? '';
    say(!B[key].length, names[key], `${B[key].length}${extra}${B[key].length ? `; e.g. ${B[key].slice(0, 4).join(' / ')}` : ''}`);
  }

  if (B.water.length) say(null, 'water faces by kind', Object.entries(B.waterKinds).map(([k, v]) => `${k}: ${v}`).join(' | '));

  const T = checkTraps(S, G, E.got);
  say(!T.count, 'traps', `${T.count} m2 reachable from the start cannot get back to the line (${T.pieces} pieces)${T.count ? `; ${T.listed.join(' / ')}` : ''}`);

  const Q = checkGuidance(S, solid, E.got);
  say(null, 'guidance', `line seen from ${f1(Q.share)}% of ${Q.eyes} lattice places off it; span.far median ${Q.median}, p90 ${Q.p90} (${f1(Q.capped)}% at the cap 250), no way home recorded for ${f1(Q.noHome)}%`);

  const copy = checkCopy(F);
  say(!copy.sent && !copy.rebuilt, 'packed copy', `columns differing after Field.from(structuredClone(pack())): ${copy.sent}; with the span cache dropped: ${copy.rebuilt}`);
  if (mapDir) say(null, 'maps', `plan-${seed}.png, sections-${seed}.png in ${mapDir}; sections ${maps(S, G, E.got, R, mapDir, seed)}`);
  const again = digest(worldOf(seed));
  say(again === hash, 'same again', `two builds ${hash} / ${again}`);
  lines.push(`INFO [${seed}] time: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { lines, hash };
}

// ---------- negative controls ----------
function runControls(seed) {
  const lines = [], F = new Field(seed);
  const say = (ok, name, text) => lines.push(`${ok ? 'PASS' : 'FAIL'} [${seed}] control ${name}: ${text}`);
  const fresh = () => { const S = snapshot(F), solid = solidIndex(F); return { S, solid, G: stepGraph(S, solid) }; };
  // damage goes into the span cache and the column list, and is taken back afterwards
  const touched = new Map();
  const index = (x, z) => (z + HALF) * SIZE + x + HALF;
  const edit = (x, z, fn) => { const i = index(x, z); if (!touched.has(i)) touched.set(i, F.spans[i]); F.spans[i] = fn(F.column(x, z).map((s) => ({ ...s }))); };
  const restore = () => { for (const [i, v] of touched) F.spans[i] = v; touched.clear(); };
  const base = fresh(), baseSolid = checkSolid(base.S, base.solid), baseReach = checkReach(base.S, base.G), baseTraps = checkTraps(base.S, base.G, baseReach.got), baseRatio = checkRatio(base.S);

  {  // a wall across the line
    const before = checkLine(F).fwd.places, n = F.columns.length, at = Math.floor(F.line.length / 3), p = F.line[at], q = F.line[at + 1], by = F.by;
    F.by = new Map([...by].map(([k, v]) => [k, [...v]]));
    for (let k = -12; k <= 12; k++) F.add({ x: q.x + 0.5 + (q.x === p.x ? k : 0), z: q.z + 0.5 + (q.x === p.x ? 0 : k), hx: 0.5, hz: 0.5, y0: q.y - 1, y1: q.y + 4, kind: 'wall' });
    const W = checkLine(F), B = checkSolid(base.S, solidIndex(F));
    // the finished line may be blocked already: the wall has to add places where it stops
    say(!W.ok && W.fwd.places > before && B.column.length > baseSolid.column.length, 'wall across the line', `at (${q.x},${q.z}) y ${f1(q.y)}: blocked places going there ${before} -> ${W.fwd.places} (${W.fwd.trouble.find((t) => t.includes(`(${q.x},`)) ?? W.fwd.trouble[0]}); columns on the line ${baseSolid.column.length} -> ${B.column.length}`);
    F.columns.length = n; F.by = by;
  }
  {  // a floor lowered beside water
    let spot = null;
    for (let i = 0; i < N && !spot; i += 7) for (const s of F.column(tx(i), tz(i))) if (s.wl > s.lo + 0.2) for (const [dx, dz] of D4) if (!spot) {
      const t = F.column(tx(i) + dx, tz(i) + dz).find((q) => !(q.wl === q.wl) && q.lo >= s.wl && q.lo < s.wl + 0.5);
      if (t) spot = { x: tx(i) + dx, z: tz(i) + dz, lo: t.lo, to: s.lo };
    }
    edit(spot.x, spot.z, (c) => c.map((s) => (s.lo === spot.lo ? { ...s, lo: spot.to } : s)));
    const B = checkSolid(snapshot(F), base.solid);
    say(B.water.length > baseSolid.water.length, 'floor lowered beside water', `(${spot.x},${spot.z}) ${f1(spot.lo)} -> ${f1(spot.to)}: water faces ${baseSolid.water.length} -> ${B.water.length}`);
    restore();
  }
  {  // a pit nobody can leave
    const { S, G } = base, home = flood(G.prev, lineNodes(S).filter((a) => a >= 0));
    let a = 0;
    for (; a < S.M; a++) {
      const s = S.spans[a];
      if (!baseReach.got[a] || !home[a] || s.line || s.k !== 0 || s.wl === s.wl || G.next[a].length !== 4) continue;
      if (G.next[a].every((b) => Math.abs(S.spans[b].lo - s.lo) < 0.01 && baseReach.got[b] && home[b]) && S.first[S.tile[a] + 1] - S.first[S.tile[a]] === 1) break;
    }
    const x = tx(S.tile[a]), z = tz(S.tile[a]);
    edit(x, z, (c) => c.map((s) => ({ ...s, lo: s.lo - 0.6 })));
    const now = fresh(), E = checkReach(now.S, now.G), T = checkTraps(now.S, now.G, E.got);
    say(T.count > baseTraps.count, 'pit nobody can leave', `(${x},${z}) lowered 0.6 m: trapped ${baseTraps.count} -> ${T.count} m2`);
    restore();
  }
  {  // a slab made thin
    let i = 0;
    while (F.column(tx(i), tz(i)).length < 2) i++;
    edit(tx(i), tz(i), (c) => { c[0].hi = c[1].lo - 0.1; return c; });
    const B = checkSolid(snapshot(F), base.solid);
    say(B.slab.length > baseSolid.slab.length, 'thin slab', `(${tx(i)},${tz(i)}) slab 0.1 m: thin slabs ${baseSolid.slab.length} -> ${B.slab.length}`);
    restore();
  }
  {  // strips of solid through the broad floor, leaving corridors 4 m wide
    for (let x = -HALF; x < HALF; x += 5) for (let z = -HALF; z < HALF; z++) edit(x, z, () => []);
    const R = checkRatio(snapshot(F));
    say(R.space < NEED.space && R.narrow > NEED.narrow[1] && R.space < baseRatio.space, 'broad floor cut into corridors', `a solid strip every 5 m: continuous ${f1(baseRatio.space)}% -> ${f1(R.space)}%, narrow ${f1(baseRatio.narrow)}% -> ${f1(R.narrow)}%`);
    restore();
  }
  const after = checkRatio(snapshot(F));
  say(after.space === baseRatio.space && checkSolid(snapshot(F), solidIndex(F)).water.length === baseSolid.water.length, 'undo', 'the world is as before once the damage is taken back');
  return { lines };
}

// ---------- the run ----------
const argv = process.argv.slice(2);
if (argv[0] === '--child') {
  const [, seed, mode, dir] = argv;
  const out = mode === 'controls' ? runControls(+seed) : runSeed(seed, dir);
  process.send(out, () => process.disconnect());
} else {
  const t0 = Date.now(), controls = argv.includes('--controls'), dir = argv.find((a) => a.startsWith('--maps='))?.slice(7);
  const given = argv.filter((a) => !a.startsWith('--')), seeds = controls ? [given[0] ?? SEEDS[0]] : given.length ? given : SEEDS;
  const mapDir = dir ? resolve(dir) : '';
  if (mapDir) mkdirSync(mapDir, { recursive: true });
  const self = fileURLToPath(import.meta.url), results = [];
  const run = (seed) => new Promise((done) => {
    const child = fork(self, ['--child', String(seed), controls ? 'controls' : 'check', mapDir], { execArgv: ['--max-old-space-size=4096'] });
    let got = null;
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => done(got ?? { lines: [`FAIL [${seed}] check process: ended with code ${code} and no result`] }));
  });
  let next = 0, shown = 0;
  const worker = async () => {
    while (next < seeds.length) {
      const n = next++;
      results[n] = await run(seeds[n]);
      for (; results[shown]; shown++) console.log(results[shown].lines.join('\n'));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, seeds.length) }, worker));
  const all = results.flatMap((r) => r.lines);
  const hashes = results.filter((r) => r.hash).map((r) => r.hash);
  if (hashes.length > 1) all.push(`${new Set(hashes).size === hashes.length ? 'PASS' : 'FAIL'} [all] seeds differ: ${new Set(hashes).size} different worlds from ${hashes.length} seeds`);
  if (all.at(-1)?.includes('[all]')) console.log(all.at(-1));
  const failed = all.filter((l) => l.startsWith('FAIL')).length;
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${failed} failed lines, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exitCode = failed ? 1 : 0;
}
