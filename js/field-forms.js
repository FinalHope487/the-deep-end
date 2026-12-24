// A few reaches of the ground are altogether of another kind. A form is not a room put somewhere: it takes the whole of an open
// place as it lies, its outline, its ways in and its one level, and only changes what fills it. Which kinds there are is no
// business of this file: they are the list in js/styles/index.js, and F.styles says which of them are wanted.
// This comes after everything that shapes the ground, and touches nothing outside the reach it takes. Whatever could be walked to
// before can be walked to after, or the reach is left as it was
import { SIZE, HALF } from './field-size.js';
import { STYLES, ROUNDS } from './styles/index.js';
import { slab } from './styles/kit.js';
import { clear } from './field-signs.js';

const N = SIZE * SIZE, r1 = (v) => Math.round(v * 10) / 10;
const LEAST = 420, HEAD = 1.9;   // tiles a reach must have
const SHARE = [0.24, 0.3], APART = [52, 40];   // round by round: of the reaches that could take one; metres from any other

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

// What is hollow under a flight beside the place (F.hollows: only seen, js/field-under.js) has the old ground for its floor: where that
// has gone up or down it goes with it, or a pit would be left under the stairs
function underFlights(F, was) {
  const todo = [], seen = new Set();
  for (const [i, [spans]] of was) { const a = spans[0], b = F.spans[i][0]; if (a && b && Math.abs(a.lo - b.lo) > 0.05) todo.push([i, a.lo, b]); }
  for (const [i, old, now] of todo) for (const o of [i + 1, i - 1, i + SIZE, i - SIZE]) {
    const u = F.hollows?.get(o);
    if (!u || seen.has(o) || Math.abs(u.lo - old) > 0.05) continue;
    seen.add(o); F.hollows.set(o, { lo: now.lo, y: u.y, wl: now.wl }); todo.push([o, old, now]);
  }
}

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
  const all = ROUNDS.flat(), taken = [], used = Object.fromEntries(all.map((f) => [f, 0]));
  let got = places.length ? F.reach(false) : null;
  ROUNDS.forEach((round, turn) => {
    let left = Math.round(places.length * SHARE[turn]);
    for (const P of places) {
      if (!left) break;
      const R = F.reaches[P.k];
      // not beside another of them: what is special is so because of what lies between
      if (taken.some((q) => q === R || Math.hypot(q.x - R.x, q.z - R.z) < APART[turn])) continue;
      const lot = (f) => u(P.k, round.indexOf(f) + 20 + turn * 100), order = [...round].sort((a, b) => used[a] - used[b] || lot(a) - lot(b));
      for (const form of order) {
        const was = new Map(), style = STYLES[form];
        P.touch = (i) => { if (!was.has(i)) was.set(i, [F.spans[i], F.mass[i], F.h[i], F.wl[i], F.pool[i]]); };   // (a style may cut into the rock beside its place: it has to say so)
        P.list.forEach(P.touch);
        const old = P.list.filter((i) => F.spans[i][0].lo > P.y - 0.05 && !(got[i] & 1)).length;
        const made = style.make(F, P, (n) => u(P.k, n + 40)), now = made && (style.level ? got : F.reach(false));   // level: it leaves every floor as it is
        // every place outside as before; and inside no floor at the old level that one cannot get to
        let ok = Boolean(made);
        for (let i = 0; i < N && ok; i++) if (!P.T[i]) ok = !(got[i] & ~now[i]);
        const dry = ok ? P.list.filter((i) => F.spans[i][0]?.k === 0 && F.spans[i][0].lo > P.y - 0.05 && !(now[i] & 1) && !F.sunk?.has(i)).length : 0;
        ok &&= dry <= old;
        // one that is not wanted takes its place all the same, and leaves it as it was: so the others stay where they are
        const wanted = F.styles.has(form);
        if (!ok || !wanted) { for (const [i, [s, m, h, wl, pool]] of was) { F.spans[i] = s; F.mass[i] = m; F.h[i] = h; F.wl[i] = wl; F.pool[i] = pool; } made?.undo?.(); }
        if (!ok) continue;
        taken.push(R); used[form]++; left--;
        if (wanted) {
          const { undo: _undo, reach, under, ...rest } = made;
          R.form = form; Object.assign(R, reach);
          if (under) { F.covered ??= new Set(); for (const i of under) F.covered.add(i); }   // no lamp hangs there: the style draws something under that ceiling
          F.forms.push({ form, k: P.k, x: Math.round(R.x), z: Math.round(R.z), y: P.y, hi: P.hi, n: P.list.length, line: P.line, ...rest });
          if (turn > 0 && !style.level) underFlights(F, was);   // (the first round is on the settled map, which stays as it is)
          got = now;
        }
        break;
      }
    }
  });
}

// their piers, columns and windows: once the main line is known, for none may stand in it. What a style draws itself goes to F.patches
export function standForms(F) {
  for (const f of F.forms ?? []) {
    const free = (c) => F.line.every((p) => Math.abs(p.x + 0.5 - c.x) >= Math.max(1, c.hx + 0.55) || Math.abs(p.z + 0.5 - c.z) >= Math.max(1, c.hz + 0.55) || p.y > c.y1 || p.y < c.y0 - 0.5);
    const gone = new Set((f.cols ?? []).filter((c) => !free(c)));
    const touch = (a) => (a.legs ? a.legs.some((c) => gone.has(c)) : [...gone].some((c) => Math.abs(c.x - a.x) + Math.abs(c.z - a.z) < 2.1));
    for (const c of f.cols ?? []) if (!gone.has(c)) F.add(c);
    for (const { legs: _legs, ...a } of (f.arches ?? []).filter((q) => !touch(q))) F.arches.push(a);
    for (const q of f.pits ?? []) F.addPit(q);
    for (const w of f.windows ?? []) F.windows.push(w);
    if (f.taken) (F.taken ??= []).push(...f.taken);   // pieces of wall where nothing else may hang
    const slabs = f.slabs?.filter(free);
    for (const q of slabs ?? []) F.add(slab(q));
    if (STYLES[f.form].dress) (F.patches ??= []).push({ name: f.form, x: f.x, z: f.z, X: 0, Z: 0, turn: 0, Y: 0, w: 0, d: 0, args: { draw: f.draw, slabs } });
    for (const k of ['cols', 'arches', 'windows', 'slabs', 'draw', 'taken']) delete f[k];
  }
}

// where to stand to see form f of a finished area, and which way to look: on a floor one can get to, some way off, nothing between
export function viewOf(F, f) {
  const [sx, sz] = f.see ?? [f.x, f.z];
  let best = null;
  for (let z = Math.floor(sz) - 24; z <= sz + 24; z++) for (let x = Math.floor(sx) - 24; x <= sx + 24; x++) {
    if (!F.inside(x, z)) continue;
    const s = F.column(x, z).find((q) => Math.abs(q.lo - f.y) < 0.7 && q.hi - q.lo >= 2.2 && q.far < 9999), dx = sx - x - 0.5, dz = sz - z - 0.5, d = Math.hypot(dx, dz);
    if (!s || d < 4 || F.blockedBy(x + 0.5, z + 0.5, s.lo, 0.8)) continue;
    // (along the axis of one that has one; else a dozen metres off, or as far as it says, and a little from the side)
    const worth = f.along === undefined ? -Math.abs(d - (f.off ?? 12)) - 3 * Math.min(1, Math.abs(Math.min(Math.abs(dx), Math.abs(dz)) - 5) / 5) : (f.along ? Math.abs(dz) : Math.abs(dx)) - 4 * (f.along ? Math.abs(dx) : Math.abs(dz));
    if ((best && worth <= best.worth) || !clear(F, x + 0.5, s.lo + 1.6, z + 0.5, sx, s.lo + 1.6, sz)) continue;
    best = { worth, x: x + 0.5, y: s.lo, z: z + 0.5, yaw: Math.atan2(-dx, -dz), pitch: f.tilt ?? 0 };
  }
  // (nothing in sight of its middle, which may be a pier: then from near there down the longest free view)
  if (!best) for (let z = Math.floor(sz) - 16; z <= sz + 16; z++) for (let x = Math.floor(sx) - 16; x <= sx + 16; x++) {
    const s = F.inside(x, z) && F.own[F.at(x, z)] === f.k && F.column(x, z).find((q) => Math.abs(q.lo - f.y) < 0.7 && q.hi - q.lo >= 2.2 && q.far < 9999);
    if (!s || F.blockedBy(x + 0.5, z + 0.5, s.lo, 0.8)) continue;
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) for (const d of [24, 16, 10, 5]) {
      const worth = d - Math.hypot(x - sx, z - sz) / 2;
      if ((best && worth <= best.worth) || !clear(F, x + 0.5, s.lo + 1.6, z + 0.5, x + 0.5 + dx * d, s.lo + 1.6, z + 0.5 + dz * d)) continue;
      best = { worth, x: x + 0.5, y: s.lo, z: z + 0.5, yaw: Math.atan2(-dx, -dz), pitch: f.tilt ?? 0 };
    }
  }
  if (best) delete best.worth;
  return best;
}
