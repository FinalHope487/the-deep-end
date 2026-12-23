// A few reaches of the ground are altogether of another kind. A form is not a room put somewhere: it takes the whole of an open
// place as it lies, its outline, its ways in and its one level, and only changes what fills it
//   arcade   rows of thick piers that carry round arches from wall to wall, standing in the water
//   screens  walls up to the ceiling one behind the other, each broken by openings: in one line, or shifted from wall to wall
//   wells    a dry floor with deep shafts of dark water in even rows, truly round (Field.addPit), now and then square
//   terrace  broad steps down on all four sides, a deep square of water in the middle
//   coffers  a ceiling of deep beams that cross, square columns where they do
// This comes after everything that shapes the ground, and touches nothing outside the reach it takes. Whatever could be walked to
// before can be walked to after, or the reach is left as it was
import { SIZE, HALF } from './field-size.js';

const N = SIZE * SIZE, r1 = (v) => Math.round(v * 10) / 10;
const FORMS = ['arcade', 'screens', 'wells', 'terrace', 'coffers'];
const SHARE = 0.24, LEAST = 420, HEAD = 1.9;   // of the reaches that could take one; tiles a reach must have

// what reach k offers: its open tiles under its one ceiling. null: too small, or too broken up
function placeOf(F, k, tiles) {
  const count = new Map(), level = (i) => (F.pool[i] ? F.rim[i] : F.h[i]);
  const open = tiles.filter((i) => { const s = F.spans[i] ?? F.build(i); return s[0]?.k === 0 && s[0].hi - s[0].lo >= HEAD; });
  for (const i of open) { const key = `${r1(level(i))},${F.spans[i][0].hi}`; count.set(key, (count.get(key) ?? 0) + 1); }
  const [best, n] = [...count].sort((a, b) => b[1] - a[1])[0] ?? [null, 0];
  if (n < LEAST || n < tiles.length * 0.7) return null;
  const [y, hi] = best.split(',').map(Number), T = new Uint8Array(N);
  let x0 = SIZE, z0 = SIZE, x1 = 0, z1 = 0;
  for (const i of open) if (F.spans[i][0].hi === hi && Math.abs(level(i) - y) < 0.05) { T[i] = 1; const x = i % SIZE, z = (i - x) / SIZE; x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z); }
  const list = open.filter((i) => T[i]);
  return { k, y, hi, tall: r1(hi - y), T, list, box: [x0, z0, x1, z1], over: list.filter((i) => F.spans[i].length > 1).length / list.length };
}

// is all the block of w x d tiles from (x, z) of the place, and as pick wants it
const block = (P, x, z, w, d, pick = () => true) => { for (let c = z; c < z + d; c++) for (let a = x; a < x + w; a++) if (a < 0 || c < 0 || a >= SIZE || c >= SIZE || !P.T[c * SIZE + a] || !pick(c * SIZE + a)) return false; return true; };
const ground = (F, i, s) => { F.spans[i] = [s, ...F.spans[i].slice(1)]; F.h[i] = s.lo; F.wl[i] = s.wl; F.pool[i] = s.wl === s.wl ? 1 : 0; };
// the water goes and the floor comes up to its level
const drain = (F, P) => { for (const i of P.list) ground(F, i, { lo: P.y, hi: P.hi, wl: NaN, k: 0 }); };

const make = {
  arcade(F, P, u) {
    if (P.tall < 3.5 || P.tall > 7) return false;
    // rows eight metres apart, piers four; along or across, and where they start: as many as can stand clear of the main way
    let best = null;
    for (let t = 0; t < 64; t++) {
      const axis = (t >> 5) ^ (u(1) < 0.5 ? 1 : 0), row = t & 7, step = (t >> 3) & 3, put = new Map();
      for (const i of P.list) {
        const x = i % SIZE, z = (i - x) / SIZE, [p, q] = axis ? [x, z] : [z, x];
        if (q % 8 !== row || p % 4 !== step || !block(P, x - 1, z - 1, 3, 3) || F.near[i] <= 1 || (F.walk[i] > 1 && !F.pool[i])) continue;
        put.set(i, [x, z]);
      }
      const spans = [...put.keys()].filter((i) => put.has(i + (axis ? 4 : 4 * SIZE))).length;
      if (!best || spans > best.spans) best = { axis, put, spans };
    }
    if (best.spans < 8) return false;
    const { axis, put } = best, on = axis ? 4 : 4 * SIZE, cols = [], arches = [];
    for (const [i, [x, z]] of put) {
      if (!put.has(i + on) && !put.has(i - on)) continue;   // no pier without an arch
      cols.push({ x: x - HALF + 0.5, z: z - HALF + 0.5, hx: 0.45, hz: 0.45, y0: F.spans[i][0].lo, y1: P.hi, kind: 'pier' });
      if (put.has(i + on)) arches.push({ x: x - HALF + (axis ? 2.5 : 0.5), z: z - HALF + (axis ? 0.5 : 2.5), axis, half: 1.55, thick: 0.45, y: P.y, top: P.hi });
    }
    return { cols, arches };
  },

  screens(F, P, u) {
    if (P.tall < 2.8 || P.tall > 7) return false;
    const [x0, z0, x1, z1] = P.box, shift = u(2) < 0.4, at = (axis, p, s) => (axis ? s * SIZE + p : p * SIZE + s), rock = (i) => F.mass[i] === 1 && !F.foreign[i] && !F.spans[i].some((s) => s.lo < P.y + 1.5 && s.hi > P.y + 1.5);
    let best = null;
    for (let t = 0; t < 16; t++) {
      // walls two metres thick, eight apart, across axis
      const axis = (t >> 3) ^ (u(1) < 0.5 ? 1 : 0), [a0, a1, b0, b1] = axis ? [x0, x1, z0, z1] : [z0, z1, x0, x1], runs = [];
      for (let p = a0 + (t & 7); p + 1 <= a1; p += 8) {
        let run = null;
        const close = (s, whole) => { if (run && whole && s - run >= 6) runs.push({ p, from: run, to: s }); run = null; };
        for (let s = b0; s <= b1 + 1; s++) {
          const pair = [at(axis, p, s), at(axis, p + 1, s)], here = pair.every((i) => P.T[i]);
          if (here && run === null && [0, 1].every((e) => rock(at(axis, p + e, s - 1)))) run = s;
          else if (!here && run !== null) close(s, pair.every(rock));
        }
      }
      // room before and behind all of a wall, or none at all
      const clear = (p, s, dir) => { let n = 0; while (n < 4 && !rock(at(axis, p + dir * (n + 1), s))) n++; return n; };
      const good = runs.filter(({ p, from, to }) => { for (let s = from; s < to; s++) for (const [q, d] of [[p, -1], [p + 1, 1]]) { const n = clear(q, s, d); if (n > 0 && n < 4) return false; } return true; });
      const long = good.reduce((n, r) => n + r.to - r.from, 0);
      if (good.length >= 2 && (!best || long > best.long)) best = { axis, runs: good, long };
    }
    if (!best) return false;
    const { axis, runs } = best, mid = Math.round(runs.reduce((n, r) => n + r.from + r.to, 0) / runs.length / 2), top = r1(P.y + 3), sheets = [];
    runs.forEach(({ p, from, to }, n) => {
      const open = new Uint8Array(to - from), cut = (c) => { const a = Math.max(from, Math.min(to - 4, c - 2)); for (let s = a; s < a + 4; s++) open[s - from] = 1; };
      // where one walks through it; then on the line they all share, and in a long one here and there besides
      let seg = null;
      for (let s = from; s <= to; s++) {
        const i = at(axis, p, s), way = s < to && (F.walk[i] > 0 || F.walk[at(axis, p + 1, s)] > 0) && !F.pool[i];
        if (way && seg === null) seg = s;
        if (!way && seg !== null) { cut(Math.floor((seg + s) / 2)); if (s - seg > 14) { cut(seg + 2); cut(s - 2); } seg = null; }
      }
      const c = mid + (shift ? [0, 5, -4][n % 3] : 0), spare = (v) => v - 3 >= from && v + 3 <= to && !open.slice(Math.max(0, v - 4 - from), v + 4 - from).some(Boolean);
      for (const v of [c, c - 12, c + 12, c - 24, c + 24]) if (spare(v)) cut(v);
      if (!open.some(Boolean)) cut(Math.floor((from + to) / 2));
      for (let s = from; s < to; s++) for (const i of [at(axis, p, s), at(axis, p + 1, s)]) {
        const was = F.spans[i][0];
        if (open[s - from]) { if (was.hi > top + 0.3) F.spans[i] = [{ ...was, hi: top }, ...F.spans[i].slice(1)]; } else { F.spans[i] = F.spans[i].slice(1); F.mass[i] = 1; F.pool[i] = 0; F.wl[i] = NaN; }
      }
      sheets.push([axis, p - HALF, from - HALF, to - HALF]);
    });
    return { sheets };
  },

  wells(F, P, u) {
    if (P.strays) return false;
    const square = u(1) < 0.3, r = [2, 2.5, 3][Math.floor(u(2) * 3)], w = square ? 4 : Math.ceil(2 * r), pitch = w + (square ? 4 : 3), lane = (i) => F.near[i] > 1;
    let best = [];
    for (let c = 0; c < pitch; c++) for (let a = 0; a < pitch; a++) {
      const list = [];
      // (round ones stand in the gaps of the row before)
      for (let z = P.box[1] + c, row = 0; z + w <= P.box[3] + 1; z += pitch, row++) for (let x = P.box[0] + a - (square || row % 2 ? 0 : pitch >> 1); x + w <= P.box[2] + 1; x += pitch) if (x > 2 && block(P, x - 2, z - 2, w + 4, w + 4, square ? lane : undefined)) list.push([x, z]);
      if (list.length > best.length) best = list;
    }
    if (best.length < 5) return false;
    drain(F, P);
    const wl = r1(P.y - 0.6), low = r1(P.y - 5.4);
    if (square) for (const [x, z] of best) for (let c = 0; c < w; c++) for (let a = 0; a < w; a++) ground(F, (z + c) * SIZE + x + a, { lo: low, hi: P.hi, wl, k: 0 });
    const pits = square ? [] : best.map(([x, z]) => ({ x: x - HALF + w / 2, z: z - HALF + w / 2, r, y: P.y, low, wl }));
    for (const q of pits) F.sink(q);
    return { pits, undo: () => { for (const [i, y] of F.sunk ?? []) if (P.T[i] && y === P.y) F.sunk.delete(i); }, square };
  },

  terrace(F, P) {
    if (P.strays) return false;
    // the largest place for it, a deck of two metres left all round
    const free = P.T.slice();
    for (const i of P.list) if (F.near[i] <= 1) free[i] = 0;
    const up = new Int32Array(SIZE + 1), [x0, z0, x1, z1] = P.box;
    let best = null;
    for (let z = z0; z <= z1; z++) {
      for (let x = x0; x <= x1; x++) up[x] = free[z * SIZE + x] ? up[x] + 1 : 0;
      for (let x = x0; x <= x1; x++) for (let e = x, h = 1e9; e <= x1; e++) { h = Math.min(h, up[e]); if (h < 18) break; const w = e - x + 1; if (w >= 18 && (!best || w * h > best.w * best.d)) best = { x, z: z - h + 1, w, d: h }; }
    }
    if (!best) return false;
    drain(F, P);
    const w = Math.min(34, best.w - 4), d = Math.min(34, best.d - 4), X = best.x + ((best.w - w) >> 1), Z = best.z + ((best.d - d) >> 1), wl = r1(P.y - 0.2);
    for (let c = 0; c < d; c++) for (let a = 0; a < w; a++) {
      const n = Math.min(a, c, w - 1 - a, d - 1 - c), step = n >> 1;   // each step two metres broad
      ground(F, (Z + c) * SIZE + X + a, { lo: r1(step < 3 ? P.y - 0.4 * (step + 1) : P.y - 4.4), hi: P.hi, wl, k: 0 });
    }
    return { basin: [X - HALF, Z - HALF, w, d] };
  },

  coffers(F, P, u) {
    // the beams hang down from the ceiling there is, so nothing above is touched
    if (P.tall < 4) return false;
    if (P.tall > 7) return false;
    const low = r1(Math.max(P.y + 2.9, P.hi - 1.2)), G = 8, a = Math.floor(u(1) * G), c = Math.floor(u(2) * G), rock = (i) => !F.spans[i].some((s) => s.lo < P.hi - 0.2 && s.hi > low + 0.2);
    // a beam goes from wall to wall or from beam to beam, never to an end in the air, and never close beside a wall
    const parts = [], ends = new Map();
    for (const [d, side] of [[1, SIZE], [SIZE, 1]]) for (const i of P.list) {
      const x = i % SIZE, z = (i - x) / SIZE, [line, along] = d === 1 ? [z % G === c, x % G === a] : [x % G === a, z % G === c];
      if (!line || !(along || rock(i - d))) continue;
      const run = [i];
      let o = i + d, cross = false;
      while (P.T[o] && !cross) { run.push(o); const X = o % SIZE, Z = (o - X) / SIZE; cross = d === 1 ? X % G === a : Z % G === c; o += d; }
      if ((!cross && !rock(o)) || run.length < 2 || run.some((v) => [1, 2].some((n) => rock(v + side * n) || rock(v - side * n)))) continue;
      const part = { run, from: along ? i : -1, to: cross ? run.at(-1) : -1 };
      parts.push(part);
      for (const e of [part.from, part.to]) if (e >= 0) (ends.get(e) ?? ends.set(e, new Set()).get(e)).add(part);
    }
    for (let again = true; again;) { again = false; for (const [e, set] of ends) if (set.size === 1) { const [part] = set; for (const q of [part.from, part.to]) ends.get(q)?.delete(part); part.gone = true; again = true; ends.delete(e); } }
    const kept = parts.filter((q) => !q.gone), cols = [];
    if (kept.length < 12) return false;
    for (const i of new Set(kept.flatMap((q) => q.run))) F.spans[i] = [{ ...F.spans[i][0], hi: low }, ...F.spans[i].slice(1)];
    for (const [e, set] of ends) {
      const x = e % SIZE, z = (e - x) / SIZE;
      if (set.size < 4 || F.near[e] <= 2 || !block(P, x - 1, z - 1, 3, 3) || (F.walk[e] > 1 && !F.pool[e])) continue;
      cols.push({ x: x - HALF + 0.5, z: z - HALF + 0.5, hx: 0.42, hz: 0.42, y0: F.spans[e][0].lo, y1: low, kind: 'square' });
    }
    return { cols, beams: kept.length, low };
  },
};

export function growForms(F) {
  F.forms = [];
  const tiles = F.reaches.map(() => []), u = (k, n) => F.u(k, n, 9811), hall = new Set(F.vast?.of), away = new Set(hall);
  if (F.hall) away.add(0);
  for (const m of F.marks) for (let c = -12; c <= 12; c += 4) for (let a = -12; a <= 12; a += 4) if (F.inside(m.x + a, m.z + c)) away.add(F.own[F.at(m.x + a, m.z + c)]);
  for (let i = 0; i < N; i++) { const x = i % SIZE, z = (i - x) / SIZE; if (Math.min(x, z, SIZE - 1 - x, SIZE - 1 - z) >= 6 && !F.mass[i] && !F.foreign[i] && !F.keep[i] && !F.agreed?.[i] && !F.vista?.[i] && !F.shut?.has(i) && F.cap[i] !== F.cap[i]) tiles[F.own[i]].push(i); }
  const places = tiles.map((list, k) => (away.has(k) || list.length < LEAST ? null : placeOf(F, k, list))).filter(Boolean);
  // those on the main line first, so that whoever goes along it comes through some
  for (const P of places) { P.line = P.list.some((i) => F.near[i] <= 1); P.strays = (F.strays ?? []).some((s) => F.own[F.at(s.x, s.z)] === P.k); P.rank = u(P.k, 1) + (P.line ? 0 : 0.35); }
  places.sort((a, b) => a.rank - b.rank);
  const most = Math.round(places.length * SHARE), used = Object.fromEntries(FORMS.map((f) => [f, 0]));
  let got = places.length ? F.reach(false) : null;
  for (const P of places) {
    if (F.forms.length >= most) break;
    // not beside another of them: what is special is so because of what lies between
    if (F.forms.some((q) => Math.hypot(q.x - F.reaches[P.k].x, q.z - F.reaches[P.k].z) < 52)) continue;
    const order = [...FORMS].sort((a, b) => used[a] - used[b] || u(P.k, FORMS.indexOf(a) + 20) - u(P.k, FORMS.indexOf(b) + 20));
    for (const form of order) {
      const was = P.list.map((i) => [i, F.spans[i], F.mass[i], F.h[i], F.wl[i], F.pool[i]]);
      const made = make[form](F, P, (n) => u(P.k, n + 40));
      const now = made && (form === 'arcade' || form === 'coffers' ? got : F.reach(false));   // (those two leave every floor as it is)
      // every place outside as before; and inside no floor at the old level that one cannot get to
      let ok = Boolean(made);
      for (let i = 0; i < N && ok; i++) if (!P.T[i]) ok = !(got[i] & ~now[i]);
      const dry = ok ? P.list.filter((i) => F.spans[i][0]?.k === 0 && F.spans[i][0].lo > P.y - 0.05 && !(now[i] & 1) && !F.sunk?.has(i)).length : 0;
      if (!ok || dry > was.filter(([i, s]) => s[0].lo > P.y - 0.05 && !(got[i] & 1)).length) { for (const [i, s, m, h, wl, pool] of was) { F.spans[i] = s; F.mass[i] = m; F.h[i] = h; F.wl[i] = wl; F.pool[i] = pool; } made?.undo?.(); continue; }
      const R = F.reaches[P.k];
      R.form = form;
      if (form !== 'screens') R.motif = form;
      if (form === 'wells' || form === 'terrace') R.water = 'none';
      if (made.undo) delete made.undo;
      F.forms.push({ form, k: P.k, x: Math.round(R.x), z: Math.round(R.z), y: P.y, hi: P.hi, n: P.list.length, line: P.line, ...made });
      used[form]++; got = now;
      break;
    }
  }
}

// their piers and columns: once the main line is known, for none may stand in it
export function standForms(F) {
  for (const f of F.forms ?? []) {
    const clear = (c) => F.line.every((p) => Math.abs(p.x + 0.5 - c.x) >= 1 || Math.abs(p.z + 0.5 - c.z) >= 1 || p.y > c.y1 || p.y < c.y0 - 0.5);
    const gone = new Set((f.cols ?? []).filter((c) => !clear(c)));
    const touch = (a) => [...gone].some((c) => Math.abs(c.x - a.x) + Math.abs(c.z - a.z) < 2.1);
    for (const c of f.cols ?? []) if (!gone.has(c)) F.add(c);
    for (const a of f.arches ?? []) if (!touch(a)) F.arches.push(a);
    for (const q of f.pits ?? []) F.addPit(q);
    delete f.cols; delete f.arches;
  }
}
