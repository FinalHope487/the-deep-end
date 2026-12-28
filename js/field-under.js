// The underside of a flight is one slant from its foot to its head. Rock that comes up to the steps on a part of it, or a ceiling of
// the place below that hangs lower than the steps there, would break it off: seen from the side a block stands under half a stair.
// Wherever a flight is hollow under one tile and solid under the next, though that is open to a side, the air is let in under it
// too, down to the floor there is about it. A flight that is solid all along, or goes through the rock, stays as it is.
import { SIZE, HALF, SLAB } from './field-size.js';

const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], N = SIZE * SIZE, ROOM = 2.1, DEEP = 4, HEAD = 1.9, STEP = 0.71, LANDING = 48, r1 = (v) => Math.round(v * 10) / 10;
const inner = (x, z) => Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) < HALF - 6;

export function hollowFlights(F) {
  const own = (i) => !F.foreign[i] && !F.agreed?.[i] && !F.keep[i] && !F.vista?.[i] && [1, -1, SIZE, -SIZE].every((d) => !F.foreign[i + d]);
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
  const ask = (x, z, y, deep) => { const k = `${x},${z},${r1(y)}`; if (asked.has(k) || !inner(x, z) || !own(F.at(x, z)) || thick(x, z, y) < 0.5 || stays(x, z, y)) return; asked.add(k); queue.push([x, z, y, deep]); };
  for (let i = 0; i < N; i++) {
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
    if (!inner(x, z)) continue;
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

// Where a flight turns, the slant of the lower part begins a step below the underside of the landing: the landing is made a step
// thicker, so that it ends at one height with the lower part and the upper part ends at its side. What is seen there is what the body
// meets: the ceiling comes down for both, and the flat lamps in it with it. Left out where one could then no longer go under it.
// Its underside is level; the slants beside it run to where they would without it: that height is kept with the span (slant), as
// F.landings (tile -> [[underside, slant]]) for the packed world, and with the hollow that is only seen
export function thickenLandings(F) {
  const near = (a, b) => Math.abs(a - b) < 0.05, beneath = (x, z, hi) => F.look(x, z).find((t) => near(t.hi, hi));
  const step = (x, z, y) => F.column(x, z).some((t) => near(t.lo, y) && (t.k === 3 || (t.k !== 2 && beneath(x, z, y - SLAB)?.ghost)));
  // (one still stands there, and still comes in from every side one came in from, a step up too)
  const enters = (s, t, hi) => Math.abs(s.lo - t.lo) <= STEP && Math.min(s.hi, hi) - Math.max(s.lo, t.lo) >= HEAD - 0.01;
  const fits = (x, z, t, hi) => t.ghost || (hi - (t.wl > t.lo ? t.wl : t.lo) >= HEAD && D4.every(([dx, dz]) => F.column(x + dx, z + dz).every((s) => !enters(s, t, t.hi) || enters(s, t, hi))));
  const seen = new Set(), landings = new Map();
  for (let i = 0; i < N; i++) {
    const x0 = (i % SIZE) - HALF, z0 = Math.floor(i / SIZE) - HALF;
    if (!inner(x0, z0)) continue;
    for (const { lo: y } of F.column(x0, z0)) {
      const name = (x, z) => `${x},${z},${r1(y)}`;
      if (seen.has(name(x0, z0)) || !step(x0, z0, y) || !beneath(x0, z0, y - SLAB)) continue;
      const list = [[x0, z0]], down = new Set(), up = new Set(), heads = [];
      seen.add(name(x0, z0));
      for (const [x, z] of list) for (let d = 0; d < 4; d++) {
        const X = x + D4[d][0], Z = z + D4[d][1];
        if (step(X, Z, y - SLAB) && beneath(X, Z, y - 2 * SLAB)) down.add(d);
        if (step(X, Z, y + SLAB)) { up.add(d); if (beneath(X, Z, y) && !beneath(X + D4[d][0], Z + D4[d][1], y + SLAB)) heads.push([X, Z]); }   // (its first step, with rock behind it)
        if (!seen.has(name(X, Z)) && step(X, Z, y) && beneath(X, Z, y - SLAB)) { seen.add(name(X, Z)); list.push([X, Z]); }
      }
      // (a step of a straight flight is none, though another flight goes by beside it)
      if (list.some(([x, z]) => D4.some(([dx, dz]) => step(x + dx, z + dz, y + SLAB) && step(x - dx, z - dz, y - SLAB)))) continue;
      if (list.length > LANDING || ![...down].some((d) => [...up].some((u) => u !== (d + 2) % 4))) continue;
      const hi = r1(y - 2 * SLAB), all = [...list.map(([x, z]) => [x, z, beneath(x, z, y - SLAB)]), ...heads.map(([x, z]) => [x, z, beneath(x, z, y)]).filter(([x, z, t]) => fits(x, z, t, hi))];
      // The flight's own wall beside it has its underside at the same height: it comes down with it, or a ledge would be left. Where that is
      // the ceiling of a room, or a long wall, only what is one tile wide right beside the landing does
      const mine = new Set(all.map(([x, z]) => `${x},${z}`)), rim = [], most = all.length + 4, level = (x, z) => (mine.has(`${x},${z}`) ? null : beneath(x, z, y - SLAB));
      for (let n = 0; n < list.length + rim.length && rim.length <= most; n++) { const [x, z] = list[n] ?? rim[n - list.length]; for (const [dx, dz] of D4) { const u = level(x + dx, z + dz); if (u) { mine.add(`${x + dx},${z + dz}`); rim.push([x + dx, z + dz, u, dx, dz, n < list.length]); } } }
      // A flat lamp comes down with the ceiling it is in. Where it lies across the edge of what comes down the wall stays up, or all of it
      const walls = rim.length <= most ? rim : rim.filter(([x, z, , dx, dz, next]) => next && !beneath(x + dx, z + dz, y - SLAB));
      const lampsOf = (tiles) => F.lamps.filter((l) => l.y > hi - 0.35 && l.y < y + 0.1 && tiles.some(([x, z]) => Math.abs(l.x - x - 0.5) < 0.5 + (l.hx ?? l.r) && Math.abs(l.z - z - 0.5) < 0.5 + (l.hz ?? l.r)));
      const flush = (l, tiles) => { const hx = l.hx ?? l.r, hz = l.hz ?? l.r; if (l.kind !== 'panel') return false; for (let Z = Math.floor(l.z - hz); Z < l.z + hz; Z++) for (let X = Math.floor(l.x - hx); X < l.x + hx; X++) if (!tiles.some(([x, z, t]) => x === X && z === Z && near(t.hi, l.y))) return false; return true; };
      const whole = [[...all, ...walls], all].find((tiles) => tiles.every(([x, z, t]) => !F.foreign[F.at(x, z)] && fits(x, z, t, hi)) && lampsOf(tiles).every((l) => flush(l, tiles)));
      if (!whole) continue;
      const under = lampsOf(whole);
      for (const l of under) l.y = hi;
      // (one that lies right beside the new edge moves clear of it)
      for (const l of F.lamps) if (l.kind === 'panel' && !under.includes(l)) for (const [x, z, t] of whole) {
        const dx = l.x - x - 0.5, dz = l.z - z - 0.5, gx = Math.abs(dx) - 0.5 - (l.hx ?? l.r), gz = Math.abs(dz) - 0.5 - (l.hz ?? l.r), more = 0.31 - Math.max(gx, gz);
        if (more <= 0.01 || !near(t.hi, l.y)) continue;
        if (gx > gz) l.x += Math.sign(dx) * more; else l.z += Math.sign(dz) * more;
      }
      for (const [x, z, t] of whole) {
        const at = F.at(x, z), slant = t.hi;
        if (t.ghost) Object.assign(F.hollows.get(at), { hi, slant });
        else { Object.assign(F.column(x, z).find((s) => near(s.lo, t.lo)), { hi, slant }); (landings.get(at) ?? landings.set(at, []).get(at)).push([hi, slant]); }   // (the span itself: it knows its way to the line by now)
      }
    }
  }
  F.landings = landings;
}
