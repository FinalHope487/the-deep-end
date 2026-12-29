// STAGE 1, the terrain
// Flights of steps that lie side by side and go up the same way are one flight to the eye. They were laid one by one, so one of them
// may begin a step or a few later than the one beside it: a part of the width goes on level and only then down. Here all lanes (one
// tile wide each) of such a flight are put on one line, the one that moves the fewest tiles. A lane that cannot follow stays as it
// was, if fewer tiles are out of step then than before; and where a way would be lost by it, the whole flight does. Heights only: both
// passes run before the ceilings are gone over
import { openUp, stale } from './field-ground.js';
import { SIZE, HALF, STEP, SLAB, HEAD } from './field-size.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], near = (a, b) => Math.abs(a - b) < 0.05, r1 = (v) => Math.round(v * 10) / 10;
const APART = 1.7, FLAT = 14, JUMP = 0.85, ROOM = 2.3;   // m: lanes farther apart in height are two flights; how far a lane is followed on the level; what still counts as a step in a broken lane; the air a floor needs over the ground to be one of its own

// ways of asking for and changing the floor, for both passes below
function floorsOf(F) {
  const log = [], base = new Map();   // the changes that stand, { i, a, b, gone }: gone the height of the ground that came up to b; and for each tile that was changed where one could stand on it before
  let got = null;
  const at = (x, z, y) => F.column(x, z).find((s) => near(s.lo, y)), dry = (s) => s && s.k !== 2 && !(s.wl > s.lo);
  const own = (x, z) => { const i = F.at(x, z); return Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 6 && !F.foreign[i] && !F.agreed?.[i] && !F.keep[i] && !F.vista?.[i] && !F.sill?.has(i) && [1, -1, SIZE, -SIZE].every((d) => !F.foreign[i + d]); };
  // ---- can everybody still get where he could? mark() remembers how it is; lost(): the tiles [x, z] that are cut off since. Of a tile
  // that was changed each floor counts by itself: an upper one that is still there does not stand for a lower one
  const spot = (i) => [(i % SIZE) - HALF, Math.floor(i / SIZE) - HALF];
  const heights = (i, g) => F.column(...spot(i)).filter((_, n) => g[i] >>> n & 1).map((s) => s.lo);
  const mark = () => { got = F.reach(false).slice(); log.length = 0; base.clear(); };
  const lost = () => {
    const now = F.reach(false), out = [], changed = new Map();
    for (const e of log) (changed.get(e.i) ?? changed.set(e.i, []).get(e.i)).push(e);
    for (let i = 0; i < got.length; i++) if (!changed.has(i) && got[i] & ~now[i]) out.push(spot(i));
    for (const [i, list] of changed) {
      const have = heights(i, now), to = (y) => list.reduce((v, e) => (near(v, e.a) || (e.gone !== undefined && near(v, e.gone)) ? e.b : v), y);
      if (!base.get(i).every((y) => have.some((v) => near(v, to(y))))) out.push(spot(i));
    }
    return out;
  };
  // ---- one tile's floor from height a to height b; back(): as it was
  const change = (x, z, a, b) => {
    const i = F.at(x, z), entry = { i, a, b, gone: undefined }, others = F.column(x, z).filter((s) => !near(s.lo, a) && s.hi - s.lo >= HEAD).map((s) => s.lo), list = F.floors.get(i), f = list?.find((q) => near(q.y, a)), lids = F.lids?.get(i), hollow = F.hollows?.get(i), hi = at(x, z, a)?.hi;
    const was = [F.h[i], F.cap[i], F.top[i], F.wl[i], F.pool[i], list && list.map((q) => ({ ...q })), lids && lids.map((q) => [...q]), hollow && { ...hollow }, F.air.get(i)?.slice()];
    const back = () => { [F.h[i], F.cap[i], F.top[i], F.wl[i], F.pool[i]] = was; for (const [M, v] of [[F.floors, was[5]], [F.lids, was[6]], [F.hollows, was[7]], [F.air, was[8]]]) if (v) M.set(i, v); else M?.delete(i); if (log.includes(entry)) log.splice(log.indexOf(entry), 1); stale(F, i); };
    const ground = F.mass[i] === 0 && near(F.h[i], a);
    if (hi === undefined || (!f && !ground) || F.filled?.get(i)?.some((q) => near(q, b))) return null;
    if (!base.has(i)) base.set(i, heights(i, got));
    if (lids) for (const q of lids) if (near(q[0], a)) q[0] = b;
    if (hollow && near(hollow.y, a)) hollow.y = b;
    if (f && F.mass[i] === 0 && b - F.h[i] < SLAB + ROOM && b > F.h[i] - 0.05) {   // so near the ground it is the ground that comes up
      if (F.wl[i] === F.wl[i]) { back(); return null; }
      entry.gone = F.h[i];
      if (b > F.h[i] + 0.05) (F.hollows ??= new Map()).set(i, { lo: hollow?.lo ?? F.h[i], y: b, wl: NaN });
      F.floors.set(i, list.filter((q) => q !== f)); F.h[i] = b; F.cap[i] = NaN; openUp(F, i, b, hi);
      (F.lids ??= new Map()).set(i, [...(F.lids.get(i) ?? []).filter((q) => !near(q[0], b)), [b, hi]]);
    } else if (f) { f.head = r1(hi - b); f.y = b; } else { if (F.cap[i] === F.cap[i]) F.cap[i] = r1(F.cap[i] + a - b); F.h[i] = b; }
    stale(F, i);
    const s = at(x, z, b);
    // (nor may it take the air from the storey above or below)
    if (!s || s.hi - s.lo < HEAD + 0.1 || !others.every((y) => (entry.gone !== undefined && near(y, entry.gone)) || F.column(x, z).some((q) => near(q.lo, y) && q.hi - q.lo >= HEAD))) { back(); return null; }
    log.push(entry);
    return back;
  };
  return { at, dry, own, change, mark, lost };
}

export function evenFlights(F) {
  const { at, dry, own, change, mark, lost } = floorsOf(F);
  // the floor a body walks on to from height y, one tile on
  const on = (x, z, y, most = STEP + 0.05) => { let b = null; for (const s of F.column(x, z)) if (dry(s) && s.hi - s.lo >= HEAD && Math.abs(s.lo - y) <= most && (!b || Math.abs(s.lo - y) < Math.abs(b.lo - y))) b = s; return b; };
  const climbs = (x, z, y, d) => { const [dx, dz] = D4[d]; return dry(at(x + dx, z + dz, y + STEP)) && (dry(at(x + 2 * dx, z + 2 * dz, y + 2 * STEP)) || dry(at(x - dx, z - dz, y - STEP))); };
  // is there air where a body at height y goes on to? (a pool or a drop: the steps lead there and keep their height)
  const open = (x, z, y) => F.column(x, z).some((s) => s.lo <= y + JUMP && s.hi > y + 1);
  // is it a step of another flight, one that goes up across this one? Then the lane ends at that tile and leaves it as it is
  const across = (x, z, y, d) => climbs(x, z, y, (d + 1) % 4) || climbs(x, z, y, (d + 3) % 4);
  const name = (x, z, y) => `${x},${z},${r1(y)}`;

  // ---- one flight: its lanes, each { s, first, ys }: ys the heights from row `first` on, going up
  const lanesOf = (tiles, d) => {
    const [dx, dz] = D4[d], row = (x, z) => x * dx + z * dz, side = (x, z) => (dx ? z : x), spot = (r, s) => (dx ? [r * dx, s] : [s, r * dz]), by = new Map();
    for (const [x, z, y] of tiles) { const s = side(x, z), t = [row(x, z), y]; (by.get(s) ?? by.set(s, []).get(s)).push(t); }
    const lanes = [];
    for (const [s, list] of by) {
      list.sort((a, b) => a[0] - b[0]);
      const follow = (r, y, way) => {   // on past its last step: over steps that go on, then over the level
        const out = [];
        for (let k = 1, level = 0; k < 60 && level < FLAT; k++) { const t = on(...spot(r + way * k, s), y, JUMP); if (!t || (t.lo - y) * way < -0.05) return { out, shut: !t && !open(...spot(r + way * k, s), y) }; if (across(...spot(r + way * k, s), t.lo, d)) { out.push(t.lo); return { out, shut: false }; } if (near(t.lo, y)) level++; else if (level > 2) return { out, shut: false }; else level = 0; y = t.lo; out.push(y); }
        return { out, shut: false };
      };
      const [r, y] = list[0], down = follow(r, y, -1), up = follow(r, y, 1);
      lanes.push({ s, first: r - down.out.length, ys: [...down.out.reverse(), y, ...up.out] });
      const L = lanes.at(-1), n = L.ys.length;
      // (it ends at a wall on a step: there it has no floor of its own to keep to)
      L.low = down.shut && !near(L.ys[0], L.ys[Math.min(1, n - 1)]); L.high = up.shut && !near(L.ys[n - 1], L.ys[Math.max(0, n - 2)]);
      L.from = L.ys[0]; L.to = L.ys[n - 1];
    }
    return { lanes: lanes.sort((a, b) => a.s - b.s), spot };
  };

  // ---- the lines: a lane on line c is at height c + STEP * row, between the floors it joins
  const heightOn = (L, c, r, low, high) => r1(Math.min(L.high ? high : L.to, Math.max(L.low ? low : L.from, c + STEP * r)));
  const lineOf = (L) => { const n = new Map(); L.ys.forEach((y, k) => { if ((k && y > L.ys[k - 1] + 0.05) || (k + 1 < L.ys.length && L.ys[k + 1] > y + 0.05)) { const c = r1(y - STEP * (L.first + k)); n.set(c, (n.get(c) ?? 0) + 1); } }); return [...n].sort((a, b) => b[1] - a[1])[0]?.[0]; };
  const put = (L, c, spot, low, high) => {   // -> back(), or null: it cannot
    const undo = [], back = () => { for (const u of undo.reverse()) u(); };
    for (let k = 0; k < L.ys.length; k++) {
      const y = heightOn(L, c, L.first + k, low, high), [x, z] = spot(L.first + k, L.s);
      if (near(y, L.ys[k])) continue;
      const u = own(x, z) && !F.marks.some((m) => Math.hypot(x + 0.5 - m.x, z + 0.5 - m.z) < 6) ? change(x, z, L.ys[k], y) : null;
      if (!u) { back(); return null; }
      undo.push(u);
    }
    return back;
  };
  const cost = (L, c, low, high) => L.ys.reduce((n, y, k) => n + (near(heightOn(L, c, L.first + k, low, high), y) ? 0 : 1), 0);
  // does it still go evenly from end to end on that line?
  const runs = (L, c, low, high) => L.ys.every((_, k) => !k || Math.abs(heightOn(L, c, L.first + k, low, high) - heightOn(L, c, L.first + k - 1, low, high)) < STEP + 0.05) && (L.low || near(heightOn(L, c, L.first, low, high), L.from)) && (L.high || near(heightOn(L, c, L.first + L.ys.length - 1, low, high), L.to));

  // the tiles where one lane is higher than the lane beside it; ys(L): its heights
  const breaks = (lanes, ys) => lanes.reduce((n, L, k) => { const M = lanes[k + 1]; return !M || M.s !== L.s + 1 ? n : n + ys(L).filter((y, q) => { const by = Math.abs(y - ys(M)[L.first + q - M.first]); return by > 0.05 && by < APART; }).length; }, 0);

  const done = new Set();
  let evened = 0, kept = 0, moved = 0;
  for (let z0 = -HALF + 6; z0 < HALF - 6; z0++) for (let x0 = -HALF + 6; x0 < HALF - 6; x0++) for (const first of F.column(x0, z0).slice()) for (let d = 0; d < 4; d++) {
    if (!dry(first) || done.has(`${d}:${name(x0, z0, first.lo)}`) || !climbs(x0, z0, first.lo, d)) continue;
    const [dx, dz] = D4[d], tiles = [[x0, z0, first.lo]];
    let uneven = false;
    done.add(`${d}:${name(x0, z0, first.lo)}`);
    for (const [x, z, y] of tiles) for (let k = 0; k < 4; k++) {
      const X = x + D4[k][0], Z = z + D4[k][1], beside = (k & 1) !== (d & 1);
      for (const s of F.column(X, Z)) {
        const by = Math.abs(s.lo - y);
        if (!dry(s) || by > (beside ? APART : STEP + 0.05) || Math.min(s.hi, F.column(x, z).find((q) => near(q.lo, y))?.hi ?? y) - Math.max(s.lo, y) < 1 || !climbs(X, Z, s.lo, d)) continue;
        if (beside && by > 0.05) uneven = true;
        if (!done.has(`${d}:${name(X, Z, s.lo)}`)) { done.add(`${d}:${name(X, Z, s.lo)}`); tiles.push([X, Z, s.lo]); }
      }
    }
    if (!uneven) continue;
    const { lanes, spot } = lanesOf(tiles, d), low = Math.min(...lanes.map((L) => L.from)), high = Math.max(...lanes.map((L) => L.to));
    const lines = new Map();
    for (const L of lanes) { const c = lineOf(L); if (c !== undefined) lines.set(c, 0); }
    for (const c of lines.keys()) lines.set(c, lanes.reduce((n, L) => n + (runs(L, c, low, high) ? cost(L, c, low, high) : 3 * L.ys.length), 0));
    mark();
    let ok = false;
    for (const [c] of [...lines].sort((a, b) => a[1] - b[1])) {
      const undo = [], now = new Map(lanes.map((L) => [L, L.ys]));
      let left = 0;
      for (const L of lanes) { const u = runs(L, c, low, high) ? put(L, c, spot, low, high) : null; if (u) { undo.push(u); now.set(L, L.ys.map((_, k) => heightOn(L, c, L.first + k, low, high))); } else left++; }
      if (left <= lanes.length / 2 && breaks(lanes, (L) => now.get(L)) < breaks(lanes, (L) => L.ys) && !lost().length) { ok = true; evened++; moved += lines.get(c); break; }
      for (const u of undo.reverse()) u();
    }
    if (!ok) kept++;
  }
  F.flushed = { evened, kept, moved };
}

// Beside a flight a few tiles may be left at a height of their own: a rest of a landing, a step that leads nowhere. They take the
// height of what is beside them, if fewer edges are left then and everything about them can still be walked to without them. The
// corner of a flight that turns is no such rest, it is the only way there; nor is what lies in one long row with a step of its height
export function flushBits(F) {
  const { dry, own, change, mark, lost } = floorsOf(F), REST = 3, NEAR = 3, ABOUT = 7, STAND = 1.9, LEAST = 1;
  const stands = (s) => dry(s) && s.hi - s.lo >= STAND, by = (x, z, y, most) => F.column(x, z).filter((s) => stands(s) && Math.abs(s.lo - y) <= most);
  const step = (x, z, y, d) => { const [dx, dz] = D4[d]; return by(x + dx, z + dz, y + STEP, 0.05).length && by(x - dx, z - dz, y - STEP, 0.05).length; };
  // (the top step of a flight that ends at a wall: it belongs to the row, and lowered it would leave a part of the width level)
  const topStep = (x, z, y) => D4.some(([dx, dz]) => by(x - dx, z - dz, y - STEP, 0.05).length && by(x - 2 * dx, z - 2 * dz, y - 2 * STEP, 0.05).length);
  const flight = (x, z, y) => [0, 1, 2, 3].some((d) => step(x, z, y, d));
  // the floor one sees beside a tile at height y: the highest under one's eyes
  const beside = (x, z, y) => { let b = null; for (const s of F.column(x, z)) if (s.lo < y + 1.5 && s.hi > y + 0.1 && (!b || s.lo > b.lo)) b = s; return b; };
  const edges = (tiles, y) => { const mine = new Set(tiles.map(([x, z]) => `${x},${z}`)); let n = 0; for (const [x, z] of tiles) for (const [dx, dz] of D4) { if (mine.has(`${x + dx},${z + dz}`)) continue; const s = beside(x + dx, z + dz, y); if (!s || Math.abs(s.lo - y) > 0.05) n++; } return n; };
  // do all places one steps to from these tiles still hang together without them?
  const joined = (tiles, y) => {
    const [cx, cz] = tiles[0], mine = new Set(tiles.map(([x, z]) => `${x},${z}`)), ways = [];
    for (const [x, z] of tiles) for (const [dx, dz] of D4) if (!mine.has(`${x + dx},${z + dz}`)) for (const s of by(x + dx, z + dz, y, STEP + 0.05)) ways.push([x + dx, z + dz, s]);
    if (ways.length < 2) return true;
    const seen = new Set([ways[0][2]]), queue = [ways[0]];
    for (const [x, z, s] of queue) for (const [dx, dz] of D4) {
      const X = x + dx, Z = z + dz;
      if (Math.max(Math.abs(X - cx), Math.abs(Z - cz)) > ABOUT) continue;
      for (const t of by(X, Z, s.lo, STEP + 0.05)) if (!seen.has(t) && !(mine.has(`${X},${Z}`) && Math.abs(t.lo - y) < 0.05)) { seen.add(t); queue.push([X, Z, t]); }
    }
    return ways.every((w) => seen.has(w[2]));
  };
  const byFlight = (x, z, y) => { for (let c = -NEAR; c <= NEAR; c++) for (let a = -NEAR; a <= NEAR; a++) for (const s of by(x + a, z + c, y, 1.3)) if (flight(x + a, z + c, s.lo)) return true; return false; };
  const undo = [], touched = new Set();
  mark();
  for (let pass = 0; pass < 3; pass++) {
    let changed = 0;
    const seen = new Set();
    for (let z0 = -HALF + 6; z0 < HALF - 6; z0++) for (let x0 = -HALF + 6; x0 < HALF - 6; x0++) for (const s0 of F.column(x0, z0).slice()) {
      const y = s0.lo;
      if (seen.has(s0) || !stands(s0) || flight(x0, z0, y)) continue;
      const all = [[x0, z0]], level = new Set([s0]);   // (with the steps at that height)
      seen.add(s0);
      for (const [x, z] of all) { for (const [dx, dz] of D4) for (const t of by(x + dx, z + dz, y, 0.05)) if (!level.has(t)) { level.add(t); if (!flight(x + dx, z + dz, y)) seen.add(t); all.push([x + dx, z + dz]); } if (all.length > 400) break; }
      const tiles = all.filter(([x, z]) => !flight(x, z, y));
      if (all.length > REST || tiles.some(([x, z]) => topStep(x, z, y)) || !tiles.every(([x, z]) => own(x, z) && !F.marks.some((m) => Math.hypot(x + 0.5 - m.x, z + 0.5 - m.z) < 6)) || !tiles.some(([x, z]) => touched.has(F.at(x, z)) || byFlight(x, z, y)) || !joined(tiles, y)) continue;
      const was = edges(tiles, y), goals = new Set(), around = tiles.flatMap(([x, z]) => D4.map(([dx, dz]) => [x + dx, z + dz]));
      for (const [x, z] of around) { const s = beside(x, z, y); if (stands(s) && Math.abs(s.lo - y) > 0.05 && y - s.lo < 6) goals.add(r1(s.lo)); }
      const wet = (b) => around.some(([x, z]) => F.column(x, z).some((s) => s.wl > s.lo + 0.02 && s.wl > b - 0.02 && s.lo < s0.hi && s.wl < s0.hi));
      const list = [...goals].map((b) => [b, edges(tiles, b)]).filter(([b, n]) => n <= was - LEAST && !wet(b)).sort((p, q) => p[1] - q[1] || Math.abs(p[0] - y) - Math.abs(q[0] - y));
      for (const [b] of list) {
        const back = [];
        for (const [x, z] of tiles) { const u = change(x, z, y, b); if (!u) break; back.push(u); }
        if (back.length < tiles.length) { for (const u of back.reverse()) u(); continue; }
        undo.push({ back, at: tiles[0], on: tiles.map(([x, z]) => F.at(x, z)) }); for (const [x, z] of tiles) touched.add(F.at(x, z));
        changed++;
        break;
      }
    }
    if (!changed) break;
  }
  // (and nobody may have lost his way by it)
  // (what lies nearest to the places that are cut off goes back, and with it what was built on it since: last in, first out)
  let left = 0;
  for (let cut = lost(); undo.length && cut.length; cut = lost()) {
    const far = (o) => cut.reduce((n, [x, z]) => Math.min(n, Math.hypot(x - o.at[0], z - o.at[1])), Infinity), n = undo.map(far).reduce((b, v, k, all) => (v < all[b] ? k : b), 0);
    const on = new Set(undo[n].on), out = [undo[n]];
    for (const o of undo.slice(n + 1)) if (o.on.some((i) => on.has(i))) { out.push(o); for (const i of o.on) on.add(i); }
    for (const o of out.reverse()) { for (const u of o.back.reverse()) u(); undo.splice(undo.indexOf(o), 1); left++; }
  }
  F.flushed.bits = undo.length; F.flushed.undone = left;
}
