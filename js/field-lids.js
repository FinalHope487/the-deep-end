// STAGE 1, the terrain
// Ceilings are put together from many parts: each reach, neck, flight and land brings its own. Where two of them meet, a metre
// or two of low ceiling may be left hanging off a wall, or a slot of high ceiling between low ones. This is the last word on
// ceilings, whatever they came from: such a rest takes the height of the air beside it. A lintel (wall on both sides), a
// passage, and what is wider than a few metres stay. It works on the finished spans, so nothing may lay floors after it
import { SIZE, HALF, SLAB, STEP } from './field-size.js';
import { combWalls } from './field-comb.js';
import { slopeCeilings, bornBy } from './field-slopes.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], AXES = [[0, 2, 1, 3], [2, 0, 1, 3], [1, 3, 0, 2], [3, 1, 0, 2]];
const LEDGE = 0.05, JUMP = 0.45, DEEP = 3, SLOT = 2, ROOM = 2.8, PATCH = 150, FAR = 6, LIP = 0.35;   // a step of ceiling that counts, and one that counts on a slope; how deep a rest may be, and how wide a slot; least headroom; tiles below which a piece of ceiling is a patch, and how far it may go to join another; a step too small to be meant

const HIGH = { from: -6, to: 38, step: 2.4 };   // m: the heights at which high walls are gone over

export function tuckCeilings(F) {
  const r1 = (v) => Math.round(v * 10) / 10;
  // (on the ways through a border, which both areas know, a ceiling may still be tucked up: that shuts nobody out)
  const mine = (x, z) => { const i = F.at(x, z); return Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 4 && !F.vista?.[i] && !F.foreign[i] && !F.sill?.has(i); };
  const own = (x, z) => mine(x, z) && !F.agreed?.[F.at(x, z)];
  // the same air one tile on
  const next = (s, x, z) => {
    const c = F.column(x, z);
    for (let n = 0; n < c.length; n++) { const t = c[n]; if (Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= 1.5 && Math.abs(t.lo - s.lo) < 2.5) return t; }
  };
  // is this one tile of the smooth underside of a flight: a step up on one side, a step down on the other?
  const slopes = (s, x, z) => {
    for (let d = 0; d < 2; d++) {
      const a = next(s, x + D4[d][0], z + D4[d][1]);
      if (!a || Math.abs(Math.abs(a.hi - s.hi) - 0.4) >= 0.06) continue;
      const b = next(s, x - D4[d][0], z - D4[d][1]);
      if (b && Math.abs(a.hi + b.hi - 2 * s.hi) < 0.06) return true;
    }
    return false;
  };
  // what ends the run of this ceiling in direction d, and after how many tiles (a slope is one run)
  const end = (x, z, s, d) => {
    for (let n = 1, at = s; n <= DEEP + 1; n++) {
      const t = next(at, x + D4[d][0] * n, z + D4[d][1] * n);
      if (!t) return { what: 'wall', n };
      const by = Math.abs(t.hi - at.hi);
      if (by > JUMP || (by > LEDGE && !slopes(t, x + D4[d][0] * n, z + D4[d][1] * n) && !slopes(at, x + D4[d][0] * (n - 1), z + D4[d][1] * (n - 1)))) return { what: t.hi > at.hi ? 'high' : 'low', n, t };
      at = t;
    }
    return { what: 'far', n: DEEP + 2 };
  };
  const all = [];
  for (let z = -HALF + 4; z < HALF - 4; z++) for (let x = -HALF + 4; x < HALF - 4; x++) if (mine(x, z)) all.push([x, z]);

  // slots first: they come down
  const down = [];
  for (const [x, z] of all) if (own(x, z)) for (const s of F.column(x, z)) {
    if (s.hi - s.lo < ROOM + LEDGE) continue;
    for (const [p, q] of AXES.filter((_, k) => k % 2 === 0)) {
      const a = end(x, z, s, p), b = end(x, z, s, q), low = [a, b].filter((e) => e.what === 'low');
      if (a.n + b.n - 1 > SLOT || !low.length || [a, b].some((e) => e.what === 'high')) continue;
      const y = Math.max(...low.map((e) => e.t.hi)), floor = Math.max(s.lo, s.wl > s.lo ? s.wl : s.lo, ...low.map((e) => e.t.lo));
      if (y - floor >= ROOM - 0.01) { down.push([s, y]); break; }
    }
  }
  for (const [s, y] of down) s.hi = Math.min(s.hi, y);

  // how high the air s of tile (x, z), the n-th from below, may go when y is wanted: not into the floor above it, nor past the
  // floor of air beside it that it does not touch yet (that would break a hole in the side of an upper storey, or of its pool). A
  // flight is open at its sides anyway: beside one a low piece of ceiling would hang as a box, so there it may go right up
  const got = F.reach(false);
  const lift = (x, z, s, y) => {
    const i = F.at(x, z), col = F.column(x, z), n = col.indexOf(s), over = col[n + 1];
    let top = y;
    // (a floor above that nobody can get to goes)
    const bare = over && over.lo - SLAB < y && !(got[i] >>> (n + 1) & 1) && over.hi >= y - 0.05 && over.k >= 3 && !(over.wl > over.lo);
    if (over && !bare) top = Math.min(top, over.lo - SLAB);
    for (const [dx, dz] of D4) for (const t of F.column(x + dx, z + dz)) if (t.lo >= s.hi - 0.01 && !(t.k === 3 && y >= t.lo + 2.2)) top = Math.min(top, t.lo - SLAB);
    return { top: r1(top), bare: bare && top > over.lo - SLAB };
  };
  const raise = (x, z, s, y) => {
    const { top, bare } = lift(x, z, s, y);
    if (top < s.hi + LEDGE) return false;
    if (bare) { const i = F.at(x, z), col = F.column(x, z), n = col.indexOf(s); col.splice(n + 1, 1); got[i] = (got[i] & ((2 << n) - 1)) | ((got[i] >>> (n + 2)) << (n + 1)); }
    s.hi = top;
    return true;
  };
  // may the ceiling over s come down to y? Whoever comes over from the tiles beside it needs the room too
  const lowers = (x, z, s, y) => y - (s.wl > s.lo ? s.wl : s.lo) >= ROOM - 0.01 && D4.every(([dx, dz]) => { const t = next(s, x + dx, z + dz); return !t || y - t.lo >= 2.4; });

  let count = 0;
  const hanging = () => {
    let todo = all;
    for (let pass = 0; pass < 8 && todo.length; pass++) {
      const up = [], again = new Map();
      for (const [x, z] of todo) for (const s of F.column(x, z)) {
        if (s.hi - s.lo < 1.2) continue;
        const e = [0, 1, 2, 3].map((d) => end(x, z, s, d));
        const loose = AXES.find(([p, q, a, b]) => e[p].what === 'wall' && e[q].what === 'high' && e[p].n + e[q].n - 1 <= DEEP && !(e[a].what === 'wall' && e[b].what === 'wall'));
        const free = !loose && e.every((o) => o.what === 'high') && Math.min(e[0].n + e[2].n, e[1].n + e[3].n) - 1 <= DEEP;   // hangs in the middle of the air
        if (loose || free) up.push([x, z, s, loose ? e[loose[1]].t.hi : Math.min(...e.map((o) => o.t.hi))]);
      }
      for (const [x, z, s, y] of up) {
        if (!raise(x, z, s, y)) continue;
        count++;
        for (let c = -DEEP - 1; c <= DEEP + 1; c++) for (let a = -DEEP - 1; a <= DEEP + 1; a++) if (Math.max(Math.abs(x + a), Math.abs(z + c)) < HALF - 4 && mine(x + a, z + c)) again.set((z + c + HALF) * SIZE + x + a, [x + a, z + c]);
      }
      todo = [...again.values()];
    }
  };
  hanging();

  // then the patches: a small piece of level ceiling is given the height of the piece it has most of its edge with, up or down,
  // if the whole of it can take that. What spans a way from wall to wall stays: that is where a space is meant to draw in
  // (the pieces of level ceiling: { hi, tiles }, and whose each span is)
  const pieces = () => {
    const of = new Map(), plates = [];
    for (const [x, z] of all) for (const s of F.column(x, z)) {
      if (of.has(s) || s.hi - s.lo < 1.9 || slopes(s, x, z)) continue;
      const P = { hi: s.hi, tiles: [[x, z, s]] };
      of.set(s, P);
      for (const [a, c, q] of P.tiles) for (const [dx, dz] of D4) {
        const X = a + dx, Z = c + dz, t = next(q, X, Z);
        if (t && !of.has(t) && Math.abs(t.hi - s.hi) < LEDGE && !slopes(t, X, Z)) { of.set(t, P); P.tiles.push([X, Z, t]); }
      }
      plates.push(P);
    }
    return { of, plates };
  };
  // how many separate openings has this piece, where the air goes on past its edge? With one it is no way through, only a low alcove
  const openings = (P, of) => {
    const rim = new Map();
    for (const [x, z, s] of P.tiles) if (D4.some(([dx, dz]) => { const t = next(s, x + dx, z + dz); return t && of.get(t) !== P; })) rim.set(F.at(x, z), [x, z]);
    let n = 0;
    while (rim.size) { n++; const list = [rim.values().next().value]; rim.delete(F.at(...list[0])); for (const [x, z] of list) for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) { const i = F.at(x + a, z + c), o = rim.get(i); if (o) { rim.delete(i); list.push(o); } } }
    return n;
  };
  let merged = 0;
  for (let pass = 0; pass < 10; pass++) {
    const { of, plates } = pieces();
    let changed = 0;
    for (const P of plates.filter((q) => q.tiles.length < PATCH).sort((a, b) => a.tiles.length - b.tiles.length)) {
      if (P.gone || !P.tiles.every(([x, z]) => own(x, z))) continue;
      const edge = new Map();
      let across = 0;
      for (const [x, z, s] of P.tiles) {
        if ([0, 1].some((d) => [d, d + 2].every((k) => { for (let n = 1, at = s; n <= 7; n++) { const t = next(at, x + D4[k][0] * n, z + D4[k][1] * n); if (!t) return true; if (Math.abs(t.hi - at.hi) > LEDGE) return false; at = t; } return false; }))) across++;
        for (const [dx, dz] of D4) { const t = next(s, x + dx, z + dz), Q = t && of.get(t); if (Q && Q !== P && !Q.gone && Q.tiles.length > P.tiles.length) edge.set(Q, (edge.get(Q) ?? 0) + 1); }
      }
      if (across > P.tiles.length * 0.6 && openings(P, of) > 1) continue;
      for (const [Q] of [...edge].sort((a, b) => b[1] - a[1])) {
        const y = Q.hi;
        if (Math.abs(y - P.hi) > FAR || !P.tiles.every(([x, z, s]) => (y > s.hi ? lift(x, z, s, y).top >= y - 0.01 : lowers(x, z, s, y)))) continue;
        for (const [x, z, s] of P.tiles) if (y > s.hi) raise(x, z, s, y); else s.hi = y;
        P.gone = Q.gone = true; changed++;   // (each piece once a pass: the next pass sees the new ones)
        break;
      }
    }
    merged += changed;
    if (!changed) break;
  }
  hanging();

  // High up a wall is mostly the side of a lower ceiling. Where that edge goes in and out every few metres piers stand out from the
  // wall that nothing on the floor asks for: it is evened as the walls are at the height of the eye (field.js, evenWalls), but here
  // only ceilings move, never a floor. Coming down is preferred: nothing gets taller than it need be
  const evened = { down: 0, up: 0 };
  for (let y = HIGH.from; y < HIGH.to; y += HIGH.step) {
    const solid = new Uint8Array(SIZE * SIZE).fill(1), near = new Set(), at = (i) => F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF), spot = (i) => [(i % SIZE) - HALF, Math.floor(i / SIZE) - HALF];
    const here = (i) => at(i).find((s) => s.lo < y && s.hi > y), under = (i) => at(i).findLast((s) => s.hi <= y);
    for (let i = 0; i < solid.length; i++) if (here(i)) solid[i] = 0;
    for (const [x, z] of all) { const i = F.at(x, z), s = solid[i] ? null : here(i); if (s && y - s.lo > 3 && D4.some(([dx, dz]) => { const t = next(s, x + dx, z + dz); return t && t.hi < y; })) near.add(i); }
    if (!near.size) continue;
    let goal = 0;
    // the ceiling most of the list lies beside, on the other side of the edge
    const beside = (list, way) => {
      const seen = new Map(), inside = new Set(list);
      for (const i of list) { const [x, z] = spot(i), s = way < 0 ? here(i) : under(i); for (const [dx, dz] of D4) { const j = F.at(x + dx, z + dz), t = !inside.has(j) && s && next(s, x + dx, z + dz); if (t && (way < 0 ? t.hi < y : t.hi > y) && t.k !== 3) seen.set(t.hi, (seen.get(t.hi) ?? 0) + 1); } }
      return [...seen].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0];
    };
    const fits = (list, way) => {
      goal = beside(list, way);
      // (nor may it wall up the edge of an upper storey that looks out into this air)
      const looks = (i) => { const [x, z] = spot(i), s = here(i); return D4.some(([dx, dz]) => F.column(x + dx, z + dz).some((t) => t.lo > goal - 1.9 && t.lo < s.hi - 0.3 && t.lo > s.lo + 1.7)); };
      return goal !== undefined && !(way < 0 && list.some(looks)) && list.every((i) => { const [x, z] = spot(i), s = way < 0 ? here(i) : under(i); return way < 0 ? lowers(x, z, s, goal) : lift(x, z, s, goal).top >= goal - 0.01; });
    };
    const free = (i) => { const [x, z] = spot(i); return own(x, z); };
    combWalls(solid, SIZE, {
      least: 6, most: 20, dear: 1, near,
      fill: (i) => { const s = free(i) && here(i); return Boolean(s) && s.k !== 3 && y - s.lo > 3; },
      cut: (i) => { const s = free(i) && under(i); return Boolean(s) && s.k !== 3 && y - s.hi < 14; },
      may: (list) => fits(list, -1), mayCut: (list) => fits(list, 1),
      keep: (list) => { for (const i of list) { here(i).hi = goal; evened.down++; } },
      done: (i) => { const [x, z] = spot(i); if (raise(x, z, under(i), goal)) evened.up++; },
    });
  }

  // over the flights the ceiling goes up with the steps
  const held = slopeCeilings(F, { own, next, lift, raise });

  // What is left: bits of ceiling a metre or two deep, over a flight above all, where the ceilings of its parts did not come out alike: steps of a
  // hand's breadth to half a metre between a high ceiling and a low one, or a single tile that hangs. They go up to the higher one,
  // so that there is one clean edge; a notch of a few tiles comes down. What spans a way with higher ceilings on both sides is a
  // lintel, and a slant of three rows or more is one: those stay
  let strays = 0;
  const runs = (x, z, s, d, e) => { let n = 0; for (let at = s; n < 4; n++) { const t = next(at, x + D4[d][0] * (n + 1), z + D4[d][1] * (n + 1)); if (!t || Math.abs(t.hi - at.hi - e) >= 0.06) break; at = t; } return n; };
  const slant = (x, z, s) => [0, 1, 2, 3].some((d) => runs(x, z, s, d, STEP) + runs(x, z, s, (d + 2) % 4, -STEP) >= 3);
  for (let pass = 0; pass < 8; pass++) {
    const seen = new Set();
    let changed = 0;
    for (const [x0, z0] of all) for (const s0 of F.column(x0, z0)) {
      if (seen.has(s0) || s0.hi - s0.lo < 1.9) continue;
      const P = [[x0, z0, s0]], out = [];
      seen.add(s0);
      for (const [x, z, s] of P) for (let d = 0; d < 4; d++) {
        const X = x + D4[d][0], Z = z + D4[d][1], t = next(s, X, Z);
        if (!t) out.push([d, null]); else if (Math.abs(t.hi - s.hi) >= LEDGE) out.push([d, t.hi]); else if (!seen.has(t)) { seen.add(t); if (P.length < 40) P.push([X, Z, t]); }
      }
      if (P.length > 16) continue;
      const xs = P.map((o) => o[0]), zs = P.map((o) => o[1]), deep = Math.min(Math.max(...xs) - Math.min(...xs), Math.max(...zs) - Math.min(...zs)) + 1;
      if (deep > 2 || !P.every(([x, z]) => own(x, z)) || P.some(([x, z, s]) => held.has(s) || slant(x, z, s))) continue;
      const over = new Map();
      for (const [, y] of out) if (y !== null && y > s0.hi) over.set(y, (over.get(y) ?? 0) + 1);
      if (!over.size) {   // (a notch of a few tiles that goes up into nothing comes down)
        const down = Math.max(...out.map((o) => o[1] ?? -99));
        if (down > -99 && P.length <= 4 && s0.hi - down < FAR && P.every(([x, z, s]) => lowers(x, z, s, down) && !bornBy(F, x, z, s))) { for (const o of P) o[2].hi = down; changed++; }
        continue;
      }
      const side = (d) => { const list = out.filter((o) => o[0] === d); return list.length && list.every((o) => o[1] === null) ? 'wall' : list.some((o) => o[1] !== null && o[1] > s0.hi) ? 'high' : 'low'; }, at = [0, 1, 2, 3].map(side);
      if ([0, 1].some((d) => at[d] === 'wall' && at[d + 2] === 'wall' && at[1 - d] === 'high' && at[3 - d] === 'high')) continue;
      const y = [...over].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0];
      if (y - s0.hi > FAR || !P.every(([x, z, s]) => lift(x, z, s, y).top >= y - 0.01)) continue;
      for (const [x, z, s] of P) raise(x, z, s, y);
      changed++;
    }
    strays += changed;
    if (!changed) break;
  }

  // A hole at the foot of a wall, too low to stand in, down into the storey below: nobody meant it. The ceiling below comes down
  // behind it, a lintel's breadth. (Beside a flight that goes up through a ceiling there is always such a gap, and it is right: shut
  // tile by tile it would leave a block hanging at every step)
  let holes = 0;
  const floorAt = (x, z, y) => F.column(x, z).some((q) => Math.abs(q.lo - y) < 0.05), stepOf = (x, z, t) => D4.some(([dx, dz]) => [STEP, -STEP].some((e) => floorAt(x + dx, z + dz, t.lo + e) && (floorAt(x + 2 * dx, z + 2 * dz, t.lo + 2 * e) || floorAt(x - dx, z - dz, t.lo - e))));   // (one step up or down makes no flight)
  for (const [x, z] of all) if (own(x, z)) for (const s of F.column(x, z)) {
    if (s.k === 3 || held.has(s)) continue;
    let y = s.hi;
    for (const [dx, dz] of D4) for (const t of F.column(x + dx, z + dz)) if (t.lo - s.lo > 1.7 && s.hi - t.lo > 0.05 && s.hi - t.lo < 1.9 && t.hi - t.lo >= 1.9 && !stepOf(x + dx, z + dz, t)) y = Math.min(y, r1(t.lo - SLAB));
    if (y < s.hi && y - (s.wl > s.lo ? s.wl : s.lo) >= 2.3 && D4.every(([dx, dz]) => { const t = next(s, x + dx, z + dz); return !t || y - t.lo >= 2.3; })) { s.hi = y; holes++; }
  }

  // last, the lips: two pieces that differ by a hand's breadth or two are meant as one ceiling. The higher one comes down to the
  // lower, or, where it may not, the lower one goes up
  let lips = 0;
  const { of, plates } = pieces(), join = (P, Q) => { for (const o of Q.tiles) { of.set(o[2], P); P.tiles.push(o); } Q.gone = true; lips++; };
  for (const P of plates.sort((a, b) => b.hi - a.hi)) {
    for (let again = !P.gone; again;) {
      again = false;
      const low = new Set();
      for (const [x, z, s] of P.tiles) for (const [dx, dz] of D4) { const t = next(s, x + dx, z + dz), Q = t && of.get(t), by = Q ? P.hi - Q.hi : 0; if (by > LEDGE && by <= LIP) low.add(Q); }
      for (const Q of [...low].sort((a, b) => b.tiles.length - a.tiles.length)) {
        if (P.tiles.every(([x, z, s]) => own(x, z) && !held.has(s) && lowers(x, z, s, Q.hi))) { for (const [, , s] of P.tiles) s.hi = Q.hi; join(Q, P); break; }   // (its turn comes later: it is lower)
        if (Q.tiles.every(([x, z, s]) => own(x, z) && !held.has(s) && lift(x, z, s, P.hi).top >= P.hi - 0.01)) { for (const [x, z, s] of Q.tiles) raise(x, z, s, P.hi); join(P, Q); again = true; break; }
      }
    }
  }
  F.tucked = { down: down.length, up: count, merged, lips, evened, holes, strays };
}
