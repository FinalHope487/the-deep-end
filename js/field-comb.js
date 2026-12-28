// STAGE 0, pure reckoning
// Walls without small jogs. A wall is straight for three metres or more, or it goes in single steps, three or more in a row,
// which the page draws as one line at 45 degrees. Whatever else the parts of a plan leave where they meet, an offset of a
// metre or two, a notch, a rib, is filled or cut off here, on the plan itself, so that nothing after it has to smooth it over
const LEAST = 3, SLANT = 3;

// Once round the rock from side `side` of tile `first`, in straight pieces: { i, k, n, before, after }: n tiles with their side k
// open, from tile i on; the turns at its ends: 1 the rock ends there, -1 it goes on outwards. out: it ran off the plan
export const SIDES = (size) => [1, size, -1, -size];
export function round(solid, size, first, side, mark) {
  const D = SIDES(size), parts = [];
  let i = first, k = side, part = { i, k, n: 0, before: 0, after: 0 }, out = false;
  do {
    const x = i % size, z = Math.floor(i / size);
    if (x < 1 || z < 1 || x > size - 2 || z > size - 2) { out = true; break; }
    mark(i, k); part.n++;
    const e = D[(k + 1) % 4];
    if (solid[i + e] === 1 && solid[i + e + D[k]] !== 1) { i += e; continue; }
    const turn = solid[i + e] === 1 ? -1 : 1;
    if (turn < 0) { i += e + D[k]; k = (k + 3) % 4; } else k = (k + 1) % 4;
    part.after = turn; parts.push(part); part = { i, k, n: 0, before: turn, after: 0 };
  } while (i !== first || k !== side);
  if (!out && part.n && parts.length) { parts[0].i = part.i; parts[0].n += part.n; parts[0].before = part.before; }
  return { parts, out };
}
// the pieces of all outlines that are jogs: shorter than three metres between two walls that run on the same way, and no part of a slant
export function jogs(solid, size) {
  const D = SIDES(size), seen = new Uint8Array(solid.length), list = [];
  for (let first = size * 5; first < solid.length - size * 5; first++) for (let side = 0; side < 4; side++) {
    if (solid[first] !== 1 || solid[first + D[side]] === 1 || seen[first] >> side & 1) continue;
    const { parts, out } = round(solid, size, first, side, (i, k) => { seen[i] |= 1 << k; }), M = parts.length, at = (n) => (out ? parts[n] : parts[(n + M) % M]);
    for (let n = 0; n < M; n++) if (jog(at, n)) list.push(at(n));
  }
  return list;
}
const step = (p) => p && p.n === 1 && p.before !== p.after;
const slants = (at, n) => { let c = 1; for (let a = n + 1; c < SLANT && step(at(a)); a++) c++; for (let a = n - 1; c < SLANT && step(at(a)); a--) c++; return c >= SLANT; };
const jog = (at, n, least = LEAST) => { const p = at(n); return p.n < least && p.before !== p.after && !(step(p) && slants(at, n)); };

const notch = (at, n, least = LEAST) => { const p = at(n); return p.n < least && p.before === p.after && [at(n - 1), at(n + 1)].some((q) => q && q.n < least); };
// the blind end of a slot, or the free end of a fin, a metre or two wide, however long it runs
const SLOT = 2, FIN = 8;
const slot = (at, n) => { const p = at(n), a = at(n - 1), b = at(n + 1); return p.n <= SLOT && p.before === p.after && a && b && (p.before === -1 || Math.min(a.n, b.n) <= FIN); };

// solid: 1 where there is rock, on a square of size x size tiles, changed in place. fill(i), cut(i): may this tile be filled, or
// cut away? near: look only about these tiles. may(list), mayCut(list): may these be, all at once? keep(list): they are filled now. done(i, from): called for each tile cut
// away, with an open tile beside it. Every change must leave fewer jogs than there were: so it comes to an end, and never eats its
// way along a slant
export function combWalls(solid, size, { fill, cut, may = () => true, mayCut = () => true, keep = () => {}, done = () => {}, near = null, least = LEAST, most = 24, dear = least > LEAST ? 2 : 1 }) {
  // least: with more than the three metres of a jog this is the coarse comb. It goes after whole blocks and bays that make a wall
  // stand out and back every few metres, and after blind slots. What stands free on all sides is a pillar and stays
  // most: tiles it may fill in one go. dear: how many tiles it would sooner cut than fill one
  const coarse = least > LEAST, pillar = (parts, out) => coarse && !out && parts.length === 4 && parts.every((q) => q.after === 1);
  const wrong = (at, n) => jog(at, n, least) || notch(at, n, least) || (coarse && slot(at, n));
  const D = SIDES(size), ok = (i) => solid[i] === 1, tally = { filled: 0, cut: 0, left: 0 }, stamp = new Uint32Array(solid.length);
  let turn = 0;
  const view = (parts, out) => { const M = parts.length; return (n) => (out ? parts[n] : parts[(n + M) % M]); };
  // the faults on all outlines that pass a tile of the list or beside one
  const faults = (list) => {
    turn++;
    let n = 0;
    const has = (i, k) => stamp[i] >>> 4 === turn && (stamp[i] >> k & 1) === 1;
    const put = (i, k) => { stamp[i] = (stamp[i] >>> 4 === turn ? stamp[i] : turn * 16) | 1 << k; };
    for (const t of list) for (const o of [t, t + 1, t - 1, t + size, t - size, t + size + 1, t + size - 1, t - size + 1, t - size - 1]) if (ok(o)) for (let k = 0; k < 4; k++) if (!ok(o + D[k]) && !has(o, k)) {
      const { parts, out } = round(solid, size, o, k, put), at = view(parts, out);
      if (pillar(parts, out)) continue;
      for (let q = 0; q < parts.length; q++) if (wrong(at, q)) n++;
    }
    // (and a gap one tile wide is worse than any jog)
    const near = new Set(list.flatMap((t) => [-2, -1, 0, 1, 2].flatMap((c) => [-2, -1, 0, 1, 2].map((a) => t + a + c * size))));
    for (const o of near) if (!ok(o)) for (const [d, e] of [[1, size], [size, 1]]) if (!ok(o + d) && (ok(o + e) || ok(o + d + e)) && (ok(o - e) || ok(o + d - e))) n += 4;
    return n;
  };
  // what is left past tile i once it is filled, on from it in direction d, away from the wall: all or nothing, no crack a metre wide
  const room = (i, d) => ok(i + d) || !ok(i + 2 * d);
  const strip = (o, u, len, v, wide) => { const s = []; for (let q = 0; q < len; q++) for (let w = 0; w < wide; w++) s.push(o + u * q + v * w); return s; };
  // after the first time only the outlines that pass a place where something was changed
  const about = (list) => { const out = new Set(); for (const o of list) for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) { const i = o + a + c * size; if (i >= size * 5 && i < solid.length - size * 5) out.add(i); } return [...out].sort((a, b) => a - b); };
  const inside = near ? [] : { * [Symbol.iterator]() { for (let i = size * 5; i < solid.length - size * 5; i++) yield i; } };
  let where = near ? about(near) : null;
  // on later passes a piece is judged again only where something was changed close to it, or to the pieces before and after it:
  // everywhere else the answer would be the same
  let hot = null;
  const heat = (list) => { hot = new Uint8Array(solid.length); for (const o of list) for (let c = -3; c <= 3; c++) for (let a = -3; a <= 3; a++) hot[o + a + c * size] = 1; };
  const warm = (p) => { for (let t = 0; t < p.n; t++) if (hot[p.i + D[(p.k + 1) % 4] * t]) return true; return false; };
  for (let pass = 0; pass < 12; pass++) {
    const seen = new Uint8Array(solid.length), touched = [];   // seen: a bit for each side
    let changed = 0;
    tally.left = 0;
    for (const first of where ?? inside) for (let side = 0; side < 4; side++) {
      if (!ok(first) || ok(first + D[side]) || seen[first] >> side & 1) continue;
      const { parts, out } = round(solid, size, first, side, (i, k) => { seen[i] |= 1 << k; }), at = view(parts, out);
      // (rock changed under way makes the rest of this round out of date: those wait for the next pass)
      const fresh = (p) => { for (let t = 0; t < p.n; t++) { const o = p.i + D[(p.k + 1) % 4] * t; if (!ok(o) || ok(o + D[p.k])) return false; } return true; };
      if (pillar(parts, out)) continue;
      for (let n = 0; n < parts.length; n++) {
        const p = at(n);
        if (!wrong(at, n)) continue;   // (a slot or a thin wall that runs on is meant)
        const b = at(n - 1), a = at(n + 1);
        if (hot && b && a && !warm(p) && !warm(a) && !warm(b)) { tally.left++; continue; }
        if (!b || !a || !fresh(p) || !fresh(a) || !fresh(b)) { tally.left++; continue; }
        const e = D[(p.k + 1) % 4], f = D[p.k], last = p.i + e * (p.n - 1), plans = [];
        if (p.before === 1 && p.after === 1) plans.push({ cut: strip(p.i, -f, Math.min(a.n, b.n), e, p.n) });   // a rib
        else if (p.before === -1 && p.after === -1) plans.push({ fill: strip(p.i + f, f, Math.min(a.n, b.n), e, p.n), on: null });   // a notch
        else if (p.after === 1) plans.push({ cut: strip(last, -f, a.n, -e, p.n) }, { fill: strip(p.i + f, f, b.n, e, p.n), on: e });   // it steps back after this piece, along a; before it b stands out
        else plans.push({ cut: strip(p.i, -f, b.n, e, p.n) }, { fill: strip(last + f, f, a.n, -e, p.n), on: -e });
        // (the coarse comb would sooner take rock away than fill up a space: twice as much of it, if need be)
        const weigh = (q) => (q.cut ? q.cut.length / dear : q.fill.length);
        plans.sort((s, t) => weigh(s) - weigh(t));
        let made = null;
        for (const q of plans) {
          const list = q.cut ?? q.fill, to = q.cut ? 0 : 1;
          if (coarse && q.fill && list.length > most) continue;   // (a space is not given up for a straight wall)
          if (!list.every((o) => (q.cut ? ok(o) && cut(o) : !ok(o) && fill(o) && (q.on === null || ok(o + q.on) || list.includes(o + q.on) || room(o, q.on))))) continue;
          if (q.cut && !mayCut(list)) continue;   // (asked first: it is the cheaper question)
          const before = faults(list);
          for (const o of list) solid[o] = to;
          if (faults(list) < before && (q.cut || may(list))) { made = list; if (q.cut) { let more = list; while (more.length) { const next = []; for (const o of more) { const from = D.find((d) => !ok(o + d) && !more.includes(o + d)); if (from === undefined) next.push(o); else done(o, o + from); } if (next.length === more.length) break; more = next; } tally.cut += list.length; } else { keep(list); tally.filled += list.length; } break; }
          for (const o of list) solid[o] = 1 - to;
        }
        if (made) { changed++; touched.push(...made); } else tally.left++;
      }
    }
    if (!changed) break;
    where = about(touched); heat(touched);
  }
  return tally;
}

// Blind slots: places a metre or two wide between two walls, with one way in or none, of at most `most` tiles. A narrow way that
// leads on somewhere is none. -> lists of tiles
export function blindSlots(solid, size, most = 40) {
  const D = SIDES(size), thin = new Uint8Array(solid.length), seen = new Uint8Array(solid.length), out = [], from = size * 5, to = solid.length - size * 5;
  for (let i = from; i < to; i++) if (solid[i] !== 1) for (const e of [1, size]) if (solid[i - e] === 1) {
    if (solid[i + e] === 1) thin[i] = 1; else if (solid[i + 2 * e] === 1) thin[i] = thin[i + e] = 1;
  }
  for (let i = from; i < to; i++) {
    if (!thin[i] || seen[i]) continue;
    const list = [i], rim = new Set();
    seen[i] = 1;
    for (const p of list) for (const d of D) if (thin[p + d]) { if (!seen[p + d]) { seen[p + d] = 1; list.push(p + d); } } else if (solid[p + d] !== 1) rim.add(p + d);
    if (list.length > most) continue;
    let ways = 0;
    while (rim.size) { ways++; const way = [rim.values().next().value]; rim.delete(way[0]); for (const p of way) for (const d of [...D, size + 1, size - 1, 1 - size, -1 - size]) if (rim.delete(p + d)) way.push(p + d); }
    if (ways < 2) out.push(list);
  }
  return out;
}
