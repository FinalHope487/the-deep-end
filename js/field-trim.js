// STAGE 1, second part: mending. Each of these takes the terrain as it is, whatever made it, looks for one kind of fault by its shape
// alone, and puts it right: floors nobody gets to, ceilings that jump, walls that jog, stumps, slits. In what order: js/field-grow.js
import { restart, stale } from './field-ground.js';
import { SIZE, HALF, STEP, SLAB, STEP_UP, STEP_DOWN, HEAD } from './field-size.js';
import { blindSlots, combWalls } from './field-comb.js';

const N = SIZE * SIZE, D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], NEXT = [1, -1, SIZE, -SIZE], r1 = (v) => Math.round(v * 10) / 10;

// floors nobody can get to are taken away again
export function prune(F) {
  const got = F.reach(false);
  let gone = 0;
  for (const [i, list] of F.floors) {
    const spans = F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF);
    const keep = list.filter((f) => spans.some((q, n) => Math.abs(q.lo - f.y) < 0.01 && got[i] >>> n & 1));
    gone += list.length - keep.length;
    if (keep.length) F.floors.set(i, keep); else F.floors.delete(i);
  }
  F.pruned = gone;
  restart(F);   // from here on nothing moves
}

// One ceiling to one space: the open tiles of one reach whose air runs together. It is only ever brought down, so no way
// is lost: to the lowest of theirs, at least 2.8 m over the highest floor and at most 5.2 m over the lowest water or floor.
// What rises higher is left to the shafts and to where a land looks out. Necks, sills, flights and what hangs low stay as they are
export function levelCeilings(F) {
  for (const i of F.lids?.keys() ?? []) stale(F, i);
  F.lids = new Map();   // tile -> [[floor height, ceiling]]
  const shaft = new Uint8Array(N);
  for (const q of F.shafts) for (let z = q.z; z < q.z + q.w; z++) for (let x = q.x; x < q.x + q.w; x++) if (F.inside(x, z)) shaft[F.at(x, z)] = 1;
  const own = (k) => (k === 0 ? F.own : F.lands[k - 4].own), surface = (s) => (s.wl > s.lo ? s.wl : s.lo);
  const open = (i, k) => {
    if (shaft[i] || F.vista?.[i] || F.foreign[i] || (k === 0 && (F.atrium?.[i] || F.cap[i] === F.cap[i]))) return null;
    return F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF).find((s) => s.k === k && s.hi - s.lo >= HEAD) ?? null;
  };
  for (const k of [0, ...F.lands.map((L) => 4 + L.n)]) {
    const of = own(k), seen = new Uint8Array(N);
    for (let first = 0; first < N; first++) {
      if (seen[first]) continue;
      const start = open(first, k);
      if (!start) continue;
      const list = [[first, start]]; seen[first] = 1;
      let floor = -Infinity, water = Infinity;
      for (const [i, s] of list) {
        floor = Math.max(floor, s.lo); water = Math.min(water, surface(s));
        for (const [dx, dz] of D4) {
          const x = (i % SIZE) - HALF + dx, z = Math.floor(i / SIZE) - HALF + dz;
          if (!F.inside(x, z)) continue;
          // (a floor one steps to, whosever it is, keeps its headroom too)
          for (const t of F.column(x, z)) if (t.lo - s.lo <= STEP_UP + 0.01 && s.lo - t.lo <= STEP_DOWN + 0.01 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) floor = Math.max(floor, t.lo);
          const o = F.at(x, z);
          if (seen[o] || of[o] !== of[i]) continue;
          const t = open(o, k);
          if (t && Math.min(s.hi, t.hi) - Math.max(surface(s), surface(t)) >= 1.5) { seen[o] = 1; list.push([o, t]); }
        }
      }
      const least = floor + 2.8;
      let top = water + 5.2;
      for (const [, s] of list) if (s.hi >= least) top = Math.min(top, s.hi);
      top = r1(Math.max(least, top));
      for (const [i, s] of list) if (s.hi > top + 0.05) { (F.lids.get(i) ?? F.lids.set(i, []).get(i)).push([s.lo, top]); stale(F, i); }
    }
  }
}

// -> asks of some floors [{ x, z, s }]: are they the only way between two of the places they lead to?
function needs(F) {
  const steps = (s, t) => t.lo - s.lo <= STEP_UP + 1e-3 && s.lo - t.lo <= STEP_DOWN + 1e-3 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD;
  const stamp = new Uint32Array(N);
  let asks = 0;
  return (run, far = 6000) => {
    const id = (x, z, y) => F.at(x, z) * 1024 + Math.round((y + 40) * 10) % 1024, inRun = new Set(run.map((o) => id(o.x, o.z, o.s.lo))), exits = new Map();
    for (const o of run) for (const [dx, dz] of D4) for (const t of F.column(o.x + dx, o.z + dz)) if (steps(o.s, t) && !inRun.has(id(o.x + dx, o.z + dz, t.lo))) exits.set(id(o.x + dx, o.z + dz, t.lo), [o.x + dx, o.z + dz, t]);
    if (exits.size < 2) return false;
    // (a tile's spans it has been to: 8 bits under the number of the asking)
    asks++;
    const been = (i, n) => { const v = stamp[i] >>> 8 === asks ? stamp[i] : asks * 256; if (v >>> n & 1) return true; stamp[i] = v | 1 << n; return false; };
    for (const o of run) F.column(o.x, o.z).forEach((t, n) => { if (inRun.has(id(o.x, o.z, t.lo))) been(F.at(o.x, o.z), n); });
    const [first, ...rest] = exits.keys(), left = new Set(rest), [X, Z, S] = exits.get(first), q = [F.at(X, Z)], air = [S];
    been(q[0], F.column(X, Z).indexOf(S));
    for (let n = 0; n < q.length && left.size && n < far; n++) {
      const i = q[n], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, a = air[n];
      for (let k = 0; k < 4; k++) {
        const c = F.column(x + D4[k][0], z + D4[k][1]);
        for (let m = 0; m < c.length; m++) {
          if (!steps(a, c[m]) || been(i + NEXT[k], m)) continue;
          left.delete(id(x + D4[k][0], z + D4[k][1], c[m].lo)); q.push(i + NEXT[k]); air.push(c[m]);
        }
      }
    }
    return left.size > 0;
  };
}

// is it the steps of a flight that lie over span s, a slab above it? That air is no nook and no jog in a wall, though its ceiling
// comes down step by step: shut, it would stand as a block under half a flight, and the slant of its underside would break off
function underFlight(F, x, z, s) { return F.column(x, z).some((t) => t.k === 3 && t.lo > s.lo && t.lo - s.hi < SLAB + 0.05); }

// The last word on walls: at the height of the eye over every floor the outline of what is solid has no small jogs
// (js/field-comb.js), whichever part of the making left them. It never fills what is the only way somewhere
// -> the tiles that were changed
export function evenWalls(F, least = 3, slots = least > 3) {
  const all = [];
  const needed = needs(F), heights = new Map(), hall = F.byHall(), { vista, agreed, foreign } = F;
  F.filled ??= new Map(); F.evened = 0;
  for (let i = 0; i < N; i++) for (const s of F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) if (s.k !== 3 && s.hi - s.lo >= HEAD) heights.set(s.lo, (heights.get(s.lo) ?? 0) + 1);
  const own = (i) => { const x = i % SIZE, z = Math.floor(i / SIZE); return x > 5 && z > 5 && x < SIZE - 6 && z < SIZE - 6 && !vista?.[i] && !agreed?.[i] && [0, 1, -1, SIZE, -SIZE].every((d) => !foreign[i + d]); };
  // a plan of the rock at the height of the eye for each floor, kept up to date as tiles are filled and cut. What is changed on one
  // floor may leave a jog on another: those are looked at once more, about the places in question
  const ys = [...heights].filter((e) => e[1] >= 8).map((e) => e[0]).sort((a, b) => a - b), plans = ys.map((y) => ({ y, solid: new Uint8Array(N).fill(1), near: null }));
  const look = (i, tell) => { const c = F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF); for (const q of plans) { let v = 1; for (const s of c) if (s.lo < q.y + 1.5 && s.hi > q.y + 1.5) { v = 0; break; } if (tell && q.solid[i] !== v) q.next.push(i); q.solid[i] = v; } };
  for (let i = 0; i < N; i++) look(i, false);
  for (let round = 0; round < (least > 3 ? 1 : 3); round++) { for (const q of plans) { q.near = round ? q.next : null; q.next = []; }
   for (const plan of plans) {
    const { y, solid, near } = plan, eye = y + 1.5, at = (i) => F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF).find((s) => s.lo < eye && s.hi > eye), moved = [];
    if (near && !near.length) continue;
    const fill = (i) => {
      const s = at(i);
      if (!s || !own(i) || s.k === 3 || underFlight(F, (i % SIZE) - HALF, Math.floor(i / SIZE) - HALF, s) || Math.abs(s.lo - y) > 1.7 || F.marks.some((m) => Math.hypot((i % SIZE) - HALF - m.x, Math.floor(i / SIZE) - HALF - m.z) < 10)) return false;
      return true;
    };
    let deck = null;   // the floor the tiles that were asked for last are to carry
    // Would a wall there stand right beside the door of a chamber, so that one comes out of it in a corner?
    const beset = (list) => list.some((i) => [1, -1, SIZE, -SIZE].some((d) => !solid[i + d] && !list.includes(i + d) && (Math.abs(d) === 1 ? [SIZE, -SIZE] : [1, -1]).some((e) => solid[i + e] && !solid[i + d + e] && F.doorways.has(i + d + e) && !F.doorways.has(i + d))));
    const may = (list) => {
      if (least > 3 && beset(list)) return false;
      // What is filled is solid up to its ceiling. Where the wall beside it is only a cliff, with a floor on top, it would stand up over
      // that floor: there it is filled up to the floor's height only, and the floor above gets the straight edge
      const tiles = new Set(list), top = Math.max(...list.map((i) => at(i).hi)), over = [];
      let from = -1;
      for (const i of list) for (const d of [1, -1, SIZE, -SIZE]) if (!tiles.has(i + d) && solid[i + d]) for (const t of F.column(((i + d) % SIZE) - HALF, Math.floor((i + d) / SIZE) - HALF)) if (t.lo > eye && t.lo < top - 0.5) { over.push(t); from = i + d; }
      deck = null;
      if (over.length) {
        const t = over[0];
        if (least === 3 || over.some((q) => Math.abs(q.lo - t.lo) > 0.05 || q.k === 3 || q.wl > q.lo) || list.some((i) => at(i).hi - t.lo < 2.4)) return false;
        if (t.k < 4 && !(t.k === 0 && list.every((i) => at(i).k === 0 && F.mass[i] === 0 && !F.keep[i] && Math.abs(F.h[i] - at(i).lo) < 0.05))) return false;
        deck = { y: t.lo, k: t.k, own: t.k ? F.lands?.[t.k - 4]?.own[from] : F.own[from] };
      }
      if (needed(list.map((i) => ({ x: (i % SIZE) - HALF, z: Math.floor(i / SIZE) - HALF, s: at(i) })), least > 3 ? 1500 : 6000)) return false;   // (no way round close by: then it counts as needed)
      return true;
    };
    const keep = (list) => { for (const i of list) { const s = at(i); if (deck?.k === 0) { F.h[i] = deck.y; F.cap[i] = r1(s.hi - deck.y); F.pool[i] = 0; F.wl[i] = NaN; F.own[i] = deck.own; } else (F.filled.get(i) ?? F.filled.set(i, []).get(i)).push(s.lo); if (deck?.k) { F.floor(i, { y: deck.y, head: r1(s.hi - deck.y), k: deck.k, wl: NaN }); if (F.lands?.[deck.k - 4]) F.lands[deck.k - 4].own[i] = deck.own; } stale(F, i); F.evened++; moved.push(i); } };
    // cut out of whole rock only, for a dry floor like the one beside it, and into nothing else
    const beside = (i) => [1, -1, SIZE, -SIZE].map((d) => (solid[i + d] ? null : at(i + d))).find((s) => s && s.k !== 3 && s.wl !== s.wl && Math.abs(s.lo - y) < 0.01);
    const cut = (i) => own(i) && !hall[i] && !F.shut?.has(i) && !F.keep[i];
    const mayCut = (list) => {
      const s = list.map(beside).find(Boolean);
      if (!s) return false;
      const free = new Set(list);
      // (nor where the ground, or another floor hidden in the rock, would swallow the new one)
      const clash = (i) => (s.k >= 3 && F.mass[i] !== 1 && Math.abs(F.h[i] - s.lo) < SLAB + 2) || (F.floors.get(i) ?? []).some((f) => Math.abs(f.y - s.lo) < SLAB + 2);
      return list.every((i) => !clash(i) && !F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF).some((t) => t.lo < s.hi + 0.7 && t.hi > s.lo - 0.7) && [1, -1, SIZE, -SIZE].every((d) => free.has(i + d) || F.column(((i + d) % SIZE) - HALF, Math.floor((i + d) / SIZE) - HALF).every((t) => t.lo >= s.hi || t.hi <= s.lo || (t.k !== 3 && t.wl !== t.wl && Math.abs(t.lo - s.lo) < 0.01))));
    };
    const done = (i, from) => {
      const s = at(from);
      if (!s) return;
      if (s.k < 3 && F.mass[i] === 1 && !F.floors.has(i)) { F.mass[i] = 0; F.h[i] = s.lo; F.cap[i] = F.cap[from]; F.top[i] = F.top[from]; F.pool[i] = 0; F.wl[i] = NaN; F.own[i] = F.own[from]; } else { F.floor(i, { y: s.lo, head: r1(s.hi - s.lo), k: Math.max(4, s.k), wl: NaN }); const L = F.lands[s.k - 4]; if (L) L.own[i] = L.own[from]; }
      for (const [q, top] of F.lids?.get(from) ?? []) if (Math.abs(q - s.lo) < 0.05) (F.lids.get(i) ?? F.lids.set(i, []).get(i)).push([s.lo, top]);
      if (F.filled.has(i)) F.filled.set(i, F.filled.get(i).filter((q) => Math.abs(q - s.lo) > 0.05));
      stale(F, i); F.evened++; moved.push(i);
    };
    // (before the outlines are gone over, which then even what this leaves)
    if (slots) for (const list of blindSlots(solid, SIZE)) { const r = !list.every(fill) ? 'not allowed' : !may(list) ? 'guard' : 'filled'; if (r === 'filled') { keep(list); for (const i of list) solid[i] = 1; } }
    combWalls(solid, SIZE, { fill, cut, may, mayCut, keep, done, near, least });
    for (const i of moved) { look(i, true); all.push(i); }
   }
  }
  return all;
}

// No cracks a metre wide in corners and no such trenches between a floor and a wall. A crack is a floor shut in on two
// facing sides, two tiles long or more: it is filled, or, where it is the only way somewhere, made two metres wide. A trench
// is a drop seen from a floor beside it with floor or wall beyond: the floor is carried on over it. The ways through the
// gates, which a neighbour works out too, and what touches a neighbour's ground are left alone
// A small piece of ground that stands high over all about it and that no way leads up to is left over from cutting the land:
// a block with a railing round its top. It becomes a pier up to the ceiling. (An island in a pool, a hand over the water, stays)
export function fillStumps(F) {
  const got = F.reach(false), seen = new Set();
  F.stumps = 0;
  for (let z = -HALF + 4; z < HALF - 4; z++) for (let x = -HALF + 4; x < HALF - 4; x++) {
    const i = F.at(x, z), s = F.column(x, z)[0];
    if (!s || s.k !== 0 || got[i] & 1 || seen.has(i)) continue;
    const piece = [i]; let whole = true, least = 99;
    seen.add(i);
    for (const o of piece) {
      const X = (o % SIZE) - HALF, Z = Math.floor(o / SIZE) - HALF, t = F.column(X, Z)[0];
      if (Math.max(Math.abs(X), Math.abs(Z)) > HALF - 6 || F.foreign[o] || F.agreed?.[o] || F.keep[o] || F.vista?.[o] || F.sill?.has(o) || t.wl > t.lo) whole = false;
      for (const [dx, dz] of D4) {
        const e = F.at(X + dx, Z + dz), col = F.column(X + dx, Z + dz), n = col.findIndex((u) => Math.abs(u.lo - t.lo) < 0.75 && Math.min(u.hi, t.hi) - Math.max(u.lo, t.lo) > 0.9);
        if (n < 0) { const u = col.find((q) => q.lo < t.lo && q.hi > t.lo + 1); if (u) least = Math.min(least, t.lo - (u.wl > u.lo ? u.wl : u.lo)); } else if (n > 0 || got[e] & 1) whole = false; else if (!seen.has(e)) { seen.add(e); piece.push(e); }
      }
    }
    if (!whole || piece.length > 90 || least < 0.6 || least === 99) continue;
    for (const o of piece) { (F.filled.get(o) ?? F.filled.set(o, []).get(o)).push(F.column((o % SIZE) - HALF, Math.floor(o / SIZE) - HALF)[0].lo); stale(F, o); }
    F.stumps++;
  }
}

// near: only about these tiles. -> the tiles it changed, with those round them
export function fillSlits(F, near) {
  const lately = new Set();
  F.filled ??= new Map();   // tile -> floor heights whose air is solid after all
  const down = STEP_DOWN + 1e-3, up = STEP_UP + 1e-3;
  const steps = (s, t) => t.lo - s.lo <= up && s.lo - t.lo <= down && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD;
  const beside = (x, z, y) => {
    let is = 'wall';
    for (const t of F.column(x, z)) if (t.hi >= y + 1) { if (t.lo - y <= up && y - t.lo <= down) return 'floor'; if (t.lo < y - down) is = 'drop'; }
    return is;
  };
  // (not a neighbour's, not what both work out, and nothing that touches a neighbour's)
  const open = new Uint8Array(N), { vista, agreed, foreign } = F;
  for (let z = 4 - HALF; z < HALF - 4; z++) for (let x = 4 - HALF; x < HALF - 4; x++) { const i = F.at(x, z); open[i] = vista?.[i] || agreed?.[i] || foreign[i] || foreign[i + 1] || foreign[i - 1] || foreign[i + SIZE] || foreign[i - SIZE] ? 0 : 1; }
  const mine = (x, z) => open[F.at(x, z)] === 1;
  // what is one tile of a slit at (x, z): { kind, x, z, y, axis, s } (s: the floor in the crack, or the floor beside the trench)
  const items = (x, z) => {
    const out = [];
    for (const s of F.column(x, z)) {
      if (s.hi - s.lo < HEAD || s.k === 3) continue;
      for (let k = 0; k < 4; k += 2) { const dx = D4[k][0], dz = D4[k][1]; if (beside(x + dx, z + dz, s.lo) === 'wall' && beside(x - dx, z - dz, s.lo) === 'wall') out.push({ kind: 'crack', x, z, y: s.lo, axis: dx ? 0 : 1, s }); }
    }
    // (no trench without a way down)
    if (F.column(x, z).length) for (const [dx, dz] of D4) for (const t of F.column(x + dx, z + dz)) if (t.hi - t.lo >= HEAD && t.k !== 3 && beside(x, z, t.lo) === 'drop' && beside(x - dx, z - dz, t.lo) !== 'drop') out.push({ kind: 'trench', x, z, y: t.lo, axis: dx ? 0 : 1, s: t });
    return out;
  };
  const runOf = (first) => {
    const run = [first], seen = new Set([F.at(first.x, first.z)]);
    for (const a of run) for (const e of [-1, 1]) {
      const x = a.x + (a.axis ? e : 0), z = a.z + (a.axis ? 0 : e);
      if (!F.inside(x, z) || seen.has(F.at(x, z))) continue;
      const b = items(x, z).find((o) => o.kind === a.kind && o.axis === a.axis && Math.abs(o.y - a.y) <= STEP + 0.01);
      if (b) { seen.add(F.at(x, z)); run.push(b); }
    }
    return run;
  };
  const needed = needs(F);
  let changed = new Set();
  const touch = (x, z) => { const i = F.at(x, z); stale(F, i); changed.add(i); lately.add(i); };
  // would a floor at y with water at wl (NaN: dry) at (x, z) leave water standing beside lower open air?
  const spills = (x, z, y, hi, wl) => D4.some(([dx, dz]) => F.column(x + dx, z + dz).some((t) => {
    if (Math.min(t.hi, hi) - Math.max(t.lo, y) <= 0) return false;
    const here = wl > y + 0.02, there = t.wl > t.lo + 0.02;
    return here && there ? Math.abs(wl - t.wl) > 0.02 : here ? t.lo < wl - 0.02 : there && y < t.wl - 0.02;
  }));
  // a second metre beside one tile of a passage, out of rock or out of a higher floor: true if it is there now
  const widen = (o, e) => {
    const x = o.x + (o.axis ? 0 : e), z = o.z + (o.axis ? e : 0), s = o.s;
    if (!mine(x, z)) return false;
    const i = F.at(x, z), from = F.at(o.x, o.z), there = () => F.column(x, z).some((t) => steps(s, t));
    if (there()) return true;
    if (spills(x, z, s.lo, s.hi, s.wl)) return false;
    const above = F.floors.get(i) ?? [];
    // a floor that is dug away is gone: never the foot or the head of a flight, nor the only way somewhere
    const kept = (y) => { const t = F.column(x, z).find((q) => Math.abs(q.lo - y) < 0.05 && q.hi - q.lo >= HEAD); return t !== undefined && (D4.some(([dx, dz]) => F.column(x + dx, z + dz).some((q) => q.k === 3 && steps(t, q))) || needed([{ x, z, s: t }])); };
    if (s.k < 3 && F.mass[i] !== 1 && F.h[i] > s.lo + up && kept(F.h[i])) return false;
    if (s.k < 3 && (F.mass[i] === 1 || F.h[i] > s.lo + up) && above.every((f) => f.y - SLAB - s.lo >= HEAD)) {
      F.mass[i] = 0; F.h[i] = s.lo; F.cap[i] = F.cap[from]; F.top[i] = F.top[from]; F.pool[i] = F.pool[from]; F.wl[i] = s.wl;
    } else {
      // out of rock or air, or an upper floor that stands higher comes down; air under it keeps its headroom
      const deck = above.find((f) => f.y > s.lo + up && f.y <= s.lo + 2.05), col = F.column(x, z);
      if (!col.every((t) => t.lo >= s.hi || (deck && Math.abs(t.lo - deck.y) < 0.05) || (t.lo < s.lo && s.lo - SLAB - t.lo >= HEAD))) return false;
      if (deck && kept(deck.y)) return false;
      if (deck) { deck.head = r1(deck.head + deck.y - s.lo); deck.y = s.lo; deck.wl = s.wl; stale(F, i); }
      else F.floor(i, { y: s.lo, head: r1(s.hi - s.lo), k: s.k, wl: s.wl });
    }
    touch(x, z);
    return there();
  };
  // the floor at o.y carried on over a trench
  const cover = (o) => {
    const { x, z, y } = o, i = F.at(x, z), under = F.column(x, z).filter((t) => t.lo < y - down && t.hi >= y + 1)[0];
    if (!under || under.k === 3 || spills(x, z, y, under.hi, NaN)) return;   // a flight stays as it is
    if (under.lo > y - SLAB - 2.3) {   // no room left under a floor: what is under comes up
      if (under.hi - under.lo >= HEAD && needed([{ x, z, s: under }])) return;
      const ground = F.mass[i] !== 1 && F.mass[i] !== 2 && Math.abs(under.lo - F.h[i]) < 0.05, f = F.floors.get(i)?.find((q) => Math.abs(q.y - under.lo) < 0.05);
      if (ground) { if (F.cap[i] === F.cap[i]) F.cap[i] = Math.max(2.4, F.cap[i] - (y - F.h[i])); F.h[i] = y; F.wl[i] = NaN; F.pool[i] = 0; F.top[i] = Math.max(F.top[i], y + 2.8); }
      else if (f) { f.head = r1(Math.max(2.4, f.y + f.head - y)); f.y = y; f.wl = NaN; }
      else return;
    } else F.floor(i, { y, head: r1(Math.max(2.4, under.hi - y)), k: o.s.k >= 4 ? o.s.k : 3, wl: NaN });
    touch(x, z);
  };

  const round = (set) => { const out = new Set(); for (const i of set) for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) out.add(i + a + c * SIZE); return out; };
  const all = near ? [...near].sort((a, b) => a - b) : Array.from({ length: N }, (_, i) => i);
  let todo = new Set(all);
  for (let pass = 0; pass < 6 && todo.size; pass++) {
    changed = new Set();
    const seen = new Set();
    for (const i of todo) {
      const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
      if (!mine(x, z)) continue;
      for (const first of items(x, z)) {
        const name = `${first.kind},${first.axis},${i},${Math.round(first.y * 10)}`;
        // (asked again: an earlier one of this tile may have changed it)
        if (seen.has(name) || !items(x, z).some((o) => o.kind === first.kind && o.axis === first.axis && Math.abs(o.y - first.y) < 0.05)) continue;
        const run = runOf(first);
        for (const o of run) seen.add(`${o.kind},${o.axis},${F.at(o.x, o.z)},${Math.round(o.y * 10)}`);
        const free = run.filter((o) => mine(o.x, o.z));
        if (run.length < 2 || !free.length) continue;
        if (first.kind === 'trench') { for (const o of free) cover(o); continue; }
        if (!needed(free)) { for (const o of free) { const k = F.at(o.x, o.z); (F.filled.get(k) ?? F.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); } continue; }
        // the side on which more of it can be widened
        const room = (e) => free.filter((o) => { const X = o.x + (o.axis ? 0 : e), Z = o.z + (o.axis ? e : 0); return mine(X, Z) && F.mass[F.at(X, Z)] === 1; }).length, e = room(1) >= room(-1) ? 1 : -1;
        for (const o of free) if (!widen(o, e)) widen(o, -e);
      }
    }
    todo = round(changed);
  }
  // A way does not go on through a gap of a metre in its corner: beside the one tile one gets across by, a second is opened. At a
  // border, where the way through is somewhere else and broad, the gap is shut
  const meets = (a, b) => Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0.3;
  for (const i of all) {
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    if ((F.mass[i] === 1 && !F.floors.has(i)) || Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) > HALF - 5) continue;
    for (const [dx, dz] of D4) for (const s of F.column(x, z).slice()) {
      if (s.hi - s.lo < HEAD || s.k === 3 || s.k === 2) continue;
      const X = x + dx, Z = z + dz, t = F.column(X, Z).find((q) => q.k !== 3 && q.k !== 2 && steps(s, q));
      if (!t) continue;
      const across = (e) => F.column(x + dz * e, z + dx * e).some((a) => Math.abs(a.lo - s.lo) <= 0.85 && F.column(X + dz * e, Z + dx * e).some((b) => steps(a, b)));
      if (across(1) || across(-1)) continue;
      if (F.foreign[i] !== F.foreign[F.at(X, Z)]) {
        // (on both sides of the line: where the neighbour sees the gap too, it does the same)
        const both = [{ x, z, s }, { x: X, z: Z, s: t }];
        if (!needed(both, 90000)) { for (const o of both) { const k = F.at(o.x, o.z); (F.filled.get(k) ?? F.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); } F.gaps = (F.gaps ?? 0) + 1; }
        continue;
      }
      for (const e of [1, -1]) {
        const a = X + dz * e, c = Z + dx * e;
        // (nothing is there at this height, beside it one stands on this side already, and it breaks into nothing else)
        if (!mine(a, c) || F.column(a, c).some((q) => meets(q, t)) || !F.column(x + dz * e, z + dx * e).some((q) => steps(s, q)) || !D4.every(([m, n]) => F.column(a + m, c + n).every((q) => !meets(q, t) || steps(t, q)))) continue;
        if (widen({ x: X, z: Z, axis: dx ? 1 : 0, s: t }, e)) { F.eased = (F.eased ?? 0) + 1; break; }
      }
    }
  }
  // A pit or a puddle of a few metres that one cannot step out of is no pool: the floor beside it runs on over it, and where
  // there is none it is solid
  const id = (x, z, s) => F.at(x, z) * 1024 + Math.round((s.lo + 40) * 10) % 1024, asked = new Set();
  for (const i of all) {
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    if ((F.mass[i] === 1 && !F.floors.has(i)) || !mine(x, z)) continue;
    for (const s of F.column(x, z).slice()) {
      if (s.k === 2 || asked.has(id(x, z, s))) continue;
      const run = [{ x, z, s }], own = new Set([id(x, z, s)]), rims = [];
      let ok = true;
      for (const o of run) {
        if (run.length > 8 || !mine(o.x, o.z) || o.s.k === 3) { ok = false; break; }
        for (const [dx, dz] of D4) for (const t of F.column(o.x + dx, o.z + dz)) {
          if (own.has(id(o.x + dx, o.z + dz, t)) || Math.min(t.hi, o.s.hi) - Math.max(t.lo, o.s.lo) < 0.3) continue;
          if (Math.abs(t.lo - o.s.lo) <= up) { own.add(id(o.x + dx, o.z + dz, t)); run.push({ x: o.x + dx, z: o.z + dz, s: t }); } else if (t.lo > o.s.lo) rims.push(t); else ok = false;   // (a ledge over something lower)
        }
      }
      for (const k of own) asked.add(k);
      if (!ok || run.length > 8 || run.some((o) => F.at(o.x, o.z) === F.at(...F.start))) continue;
      const rim = rims.filter((t) => t.hi - t.lo >= HEAD && t.k !== 3).sort((a, b) => a.lo - b.lo)[0];
      F.pits = (F.pits ?? 0) + run.length;
      for (const o of run) if (rim && o.s.hi - rim.lo >= HEAD) cover({ x: o.x, z: o.z, y: rim.lo, s: rim }); else if (!rims.length) { const k = F.at(o.x, o.z); (F.filled.get(k) ?? F.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); }
    }
  }
  // A recess of a few metres with a ceiling of its own, lower than what it opens to, leads nowhere: what is left of a way that was
  // cut off. It is solid
  const tried = new Set(), key = (x, z, s) => F.at(x, z) * 1024 + Math.round((s.lo + 40) * 10) % 1024;
  for (const i of all) {
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    if (F.mass[i] === 1 && !F.floors.has(i)) continue;
    if (!mine(x, z)) continue;
    for (const s of F.column(x, z)) {
      if (s.hi - s.lo < HEAD || s.k === 3 || s.k === 2 || tried.has(key(x, z, s))) continue;
      const run = [{ x, z, s }], own = new Set([key(x, z, s)]);
      let ok = true, opens = 0;
      for (const o of run) {
        if (run.length > 10 || underFlight(F, o.x, o.z, o.s)) { ok = false; break; }
        for (const [dx, dz] of D4) {
          const X = o.x + dx, Z = o.z + dz;
          for (const t of F.column(X, Z)) {
            if (own.has(key(X, Z, t)) || t.hi <= o.s.lo + 0.05 || t.lo >= o.s.hi - 0.05) continue;
            if (steps(o.s, t) && Math.abs(t.hi - s.hi) < 0.02) { own.add(key(X, Z, t)); if (!mine(X, Z)) ok = false; run.push({ x: X, z: Z, s: t }); } else if (steps(o.s, t) && t.hi > s.hi + 0.3) opens++; else ok = false;   // (over an edge, or to something lower still: not a mere recess)
          }
        }
      }
      for (const k of own) tried.add(k);
      if (!ok || run.length > 10 || !opens || needed(run) || run.some((o) => F.at(o.x, o.z) === F.at(...F.start))) continue;
      for (const o of run) { const k = F.at(o.x, o.z); (F.filled.get(k) ?? F.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); F.nooks = (F.nooks ?? 0) + 1; }
    }
  }
  return round(lately);
}

// The whole of a reach takes what its highest floor needs, on the ground and on the lands. After the lands and their
// flights are laid: those are found by the heights as they were, and stay where they were. Necks and the landmarks are
// left alone. Where one area meets another the gate gets a lintel of one height, the same in both
export function evenTops(F) {
  const mark = (i) => { const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return F.marks.some((q) => Math.abs(x - q.x) < 13 && Math.abs(z - q.z) < 13); };
  const high = (R) => R.y + Math.min(5.2, R.tall), floor = (i) => (F.pool[i] ? F.rim[i] : F.h[i]);
  const need = F.reaches.map(high), alone = (i) => F.cap[i] === F.cap[i];
  for (let i = 0; i < N; i++) if (F.mass[i] !== 1 && !alone(i) && !mark(i)) need[F.own[i]] = Math.max(need[F.own[i]], floor(i) + 2.8);
  for (let i = 0; i < N; i++) if (!mark(i)) F.top[i] = Math.max(r1(alone(i) ? high(F.reaches[F.own[i]]) : need[F.own[i]]), floor(i) + 2.8);
  for (const i of F.vast?.tiles ?? []) F.top[i] = F.vast.top;
  for (const [i, y] of F.sill ?? []) if (F.mass[i] !== 1) { F.top[i] = y; F.cap[i] = r1(y - F.h[i]); }
  for (const L of F.lands) {
    const want = L.reaches.map(high), of = [];
    for (const [i, list] of F.floors) for (const f of list) if (f.k === 4 + L.n && !f.neck) { of.push([i, f]); want[L.own[i]] = Math.max(want[L.own[i]], f.y + 2.8); }
    for (const [i, f] of of) f.head = r1(Math.max(2.8, want[L.own[i]] - f.y));
  }
  restart(F);
}
