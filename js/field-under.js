// The underside of a flight is one slant from its foot to its head. Rock that comes up to the steps on a part of it, or a ceiling of
// the place below that hangs lower than the steps there, would break it off: seen from the side a block stands under half a stair.
// Wherever a flight is hollow under one tile and solid under the next, though that is open to a side, the air is let in under it
// too, down to the floor there is about it. A flight that is solid all along, or goes through the rock, stays as it is.
import { SIZE, HALF, SLAB } from './field-size.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], N = SIZE * SIZE, ROOM = 2.1, DEEP = 4, r1 = (v) => Math.round(v * 10) / 10;

export function hollowFlights(F) {
  const own = (i) => !F.foreign[i] && !F.agreed?.[i] && !F.keep[i] && !F.vista?.[i] && [1, -1, SIZE, -SIZE].every((d) => !F.foreign[i + d]);
  const inside = (x, z) => Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 6;
  // the air next under the steps at height y, and how thick what is between them is
  const below = (x, z, y) => { let b = null; for (const t of F.look(x, z)) if (t.hi <= y + 0.01 && (!b || t.hi > b.hi)) b = t; return b; };
  const thick = (x, z, y) => { const b = below(x, z, y); return b ? y - b.hi : 99; };
  const flight = (x, z, y) => F.column(x, z).find((t) => t.k === 3 && Math.abs(t.lo - y) < 0.45);
  // what is open beside it, right under the steps
  const side = (x, z, y) => { let got = null; for (const [dx, dz] of D4) for (const t of F.look(x + dx, z + dz)) if (t.k !== 3 && t.k !== 2 && t.lo < y - 0.75 && t.hi > y - 0.45 && (!got || t.lo > got.lo)) got = t; return got; };
  // Steps go up on one side of a tile and down on the other. A landing does not: it is let hollow only when most of what is round it is
  // open. One that lies against the rock stays the rock's, and the flight ends at a wall there, not in the air a metre before it
  const landings = new Map();
  const stays = (x, z, y) => {
    const next = (dx, dz, e) => F.column(x + dx, z + dz).some((t) => t.k === 3 && Math.abs(t.lo - y - e) < 0.05);
    if (D4.some(([dx, dz]) => next(dx, dz, 0.4) && next(-dx, -dz, -0.4))) return false;
    const name = (a, c) => `${a},${c},${r1(y)}`;
    if (landings.has(name(x, z))) return landings.get(name(x, z));
    const list = [[x, z]], seen = new Set([name(x, z)]);
    let open = 0, shut = 0;
    for (const [a, c] of list) for (const [dx, dz] of D4) {
      const X = a + dx, Z = c + dz;
      if (seen.has(name(X, Z))) continue;
      const t = F.column(X, Z).find((q) => q.k === 3 && Math.abs(q.lo - y) < 0.45);
      if (t) { if (Math.abs(t.lo - y) < 0.05 && list.length < 200) { seen.add(name(X, Z)); list.push([X, Z]); } continue; }
      if (F.look(X, Z).some((q) => q.lo < y - 0.75 && q.hi > y - 0.45)) open++; else shut++;
    }
    for (const k of seen) landings.set(k, open <= shut);
    return open <= shut;
  };
  // would air from lo to hi with water at wl leave water standing beside lower open air?
  const spills = (x, z, lo, hi, wl) => D4.some(([dx, dz]) => F.column(x + dx, z + dz).some((t) => {
    if (Math.min(t.hi, hi) - Math.max(t.lo, lo) <= 0) return false;
    const here = wl > lo + 0.02, there = t.wl > t.lo + 0.02;
    return here && there ? Math.abs(wl - t.wl) > 0.02 : here ? t.lo < wl - 0.02 : there && lo < t.wl - 0.02;
  }));
  const queue = [], asked = new Set();
  const ask = (x, z, y, deep) => { const k = `${x},${z},${r1(y)}`; if (asked.has(k) || !inside(x, z) || !own(F.at(x, z)) || thick(x, z, y) < 0.5 || stays(x, z, y)) return; asked.add(k); queue.push([x, z, y, deep]); };
  for (let i = 0; i < N; i++) {
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    if (!inside(x, z)) continue;
    for (const s of F.column(x, z)) if (s.k === 3 && thick(x, z, s.lo) > 0.5 && side(x, z, s.lo) && D4.some(([dx, dz]) => { const t = flight(x + dx, z + dz, s.lo); return t && thick(x + dx, z + dz, t.lo) < 0.5; })) ask(x, z, s.lo, 0);
  }
  let made = 0;
  for (let q = 0; q < queue.length; q++) {
    const [x, z, y, deep] = queue[q], i = F.at(x, z), top = r1(y - SLAB);
    // the floor under it: the highest there is about it, under the same step beside it or in the open
    let from = side(x, z, y);
    for (const [dx, dz] of D4) { const t = flight(x + dx, z + dz, y), b = t && thick(x + dx, z + dz, t.lo) < 0.5 ? below(x + dx, z + dz, t.lo) : null; if (b && b.k !== 3 && b.k !== 2 && (!from || b.lo > from.lo)) from = b; }
    if (!from) continue;
    const were = F.column(x, z), mine = below(x, z, y), steps = (F.floors.get(i) ?? []).find((f) => Math.abs(f.y - y) < 0.05);
    if (mine && mine.hi > from.lo + 0.4) {   // there is a place under it, with a lower ceiling
      if (mine.k === 3 || mine.ghost) continue;
      if (steps) delete steps.under;
      const lids = F.lids?.get(i); if (lids) F.lids.set(i, lids.filter(([h]) => Math.abs(h - mine.lo) > 0.05));
      (F.air.get(i) ?? F.air.set(i, []).get(i)).push([mine.lo, top]);
    } else if (from.lo < top - 0.3 && (!mine || from.lo - mine.hi >= SLAB - 0.01)) {   // rock
      if (spills(x, z, from.lo, top, from.wl)) continue;
      const lo = from.lo, shut = F.filled?.get(i);
      if (F.mass[i] !== 1 && F.mass[i] !== 2 && shut?.some((h) => Math.abs(h - F.h[i]) < 0.05) && Math.abs(F.h[i] - lo) < 0.05) { F.filled.set(i, shut.filter((h) => Math.abs(h - lo) > 0.05)); (F.air.get(i) ?? F.air.set(i, []).get(i)).push([lo, top]); }
      else if (top - lo >= ROOM) { if (steps) delete steps.under; if (shut) F.filled.set(i, shut.filter((h) => Math.abs(h - lo) > 0.05)); const lies = (F.floors.get(i) ?? []).find((f) => Math.abs(f.y - lo) < 0.05); if (lies) lies.head = Math.max(lies.head, r1(top - lo)); else F.floor(i, { y: lo, head: r1(top - lo), k: from.k, wl: from.wl }); }
      else if (!F.hollows?.has(i) || Math.abs(F.hollows.get(i).y - y) < 0.05 || F.look(x, z) === F.column(x, z)) (F.hollows ??= new Map()).set(i, { lo, y, wl: from.wl });   // (too low to go in: only seen)
      else continue;
    } else continue;
    F.spans[i] = undefined; made++;
    // (every other place in this column keeps the ceiling it had)
    for (const t of F.column(x, z).slice()) { const o = were.find((v) => Math.abs(v.lo - t.lo) < 0.05); if (o && o.hi < t.hi - 0.01 && !(mine && Math.abs(o.lo - mine.lo) < 0.05)) { F.lids ??= new Map(); (F.lids.get(i) ?? F.lids.set(i, []).get(i)).push([o.lo, o.hi]); F.spans[i] = undefined; } }
    // on along the flight where that is open too, and a little way across it
    for (const [dx, dz] of D4) { const t = flight(x + dx, z + dz, y); if (!t) continue; if (side(x + dx, z + dz, t.lo)) ask(x + dx, z + dz, t.lo, 0); else if (deep < DEEP && Math.abs(t.lo - y) < 0.05) ask(x + dx, z + dz, t.lo, deep + 1); }
  }
  F.hollowed = made;
}
