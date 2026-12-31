// STAGE 2, asked of the finished ground
// ---------- slanting outlines ----------
// The world is made of square tiles, so a slanting wall or pool edge comes as stairs. Here the points the tiles meet in are moved
// onto the line those stairs mean: walls, floors, ceilings and water all ask for the same points, so nothing comes apart. The
// body still meets the square tiles; no point moves further than half a tile
//
//   F.shape() -> { shift, corner, bends, ends, round, part: slanting walls as one line, and the arcs where they end (outlines);
//                  bands, band, upright, bit: square corners rounded (squares); room: the air of a tile with the round pits in it }     (x, z) are points of the squares, y a height
import { climbs, stepSides, soffit, along } from './field-flights.js';
import { mouth, rails, railsAt, holds } from './field-rails.js';
import { BODY } from './field-size.js';
const NONE = -10000;
const cm = (v) => Math.round(v * 100) / 100;
const BOW = 0.6, RUN = 3, SLANT = 3, STILL = { x: 0, z: 0, moved: false };
const TURN = [[1, 0], [0, 1], [-1, 0], [0, -1]];
// the arc of a rounded corner (outlines, round) from the side one comes to first, going round the tile whose n-th corner it is: (0, 0), (1, 0), (1, 1), (0, 1)
export const arcFrom = (w, n) => (w.at[(n + 1) % 4] === w.pts[0] ? w.pts : [...w.pts].reverse());

// where the places about the corner (X, Z) of a wall from ya to yb have another floor (1) or ceiling (2) than its own: its shadows run out there
export function uneven(F, X, Z, ya, yb, foot, head) {
  const near = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([i, j]) => F.look(X + i, Z + j)), is = (k, was, h) => h > ya && h < yb && near.some((l) => l.some((t) => t.lo < h && t.hi > h && Math.abs(cm(t[k]) - was) > 0.02));
  return (foot > NONE && [0.05, 0.35, 0.65].some((h) => is('lo', foot, foot + h)) ? 1 : 0) | (head < -NONE && [0.05, 0.35, 0.65].some((h) => is('hi', head, head - h)) ? 2 : 0);
}

// the windows about a point (up to 4 m off), as F has them now
function windowsOf(F) {
  const cells = new Map(), key = (a, c) => `${a},${c}`;
  for (const w of F.windows) { const a = Math.floor(w.x / 8), c = Math.floor(w.z / 8); for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1], [-1, 0], [0, -1], [-1, -1], [1, -1], [-1, 1]]) { const k = key(a + i, c + j); if (!cells.has(k)) cells.set(k, []); cells.get(k).push(w); } }
  return (x, z) => cells.get(key(Math.floor(x / 8), Math.floor(z / 8))) ?? [];
}

// (free: as if nothing but a window could hold a slant: what field-even-check.mjs compares with)
export function outlines(F, free = false) {
  const windows = windowsOf(F);
  const air = new Map(), done = new Map(), corners = new Map();
  const open = (x, z, y) => { const k = `${x},${z},${y}`; let v = air.get(k); if (v === undefined) air.set(k, v = F.look(x, z).some((s) => s.lo < y && s.hi > y)); return v; };
  // the ways an outline goes on from point (x, z) at height y: 0-3 as in TURN
  const ends = (x, z, y) => { const a = open(x, z - 1, y), b = open(x, z, y), c = open(x - 1, z, y), d = open(x - 1, z - 1, y), out = []; if (a !== b) out.push(0); if (b !== c) out.push(1); if (c !== d) out.push(2); if (d !== a) out.push(3); return out; };
  const straight = (x, z, y, d) => { for (let n = 0; n < RUN; n++) { x += TURN[d][0]; z += TURN[d][1]; const e = ends(x, z, y); if (e.length !== 2) return true; if (n < RUN - 1 && !e.includes(d)) return false; } return true; };
  // a true corner has a good piece of straight wall on both sides: it is not smoothed but rounded (below)
  const corner = (x, z, y) => { const k = `${x},${z},${y}`; let v = corners.get(k); if (v === undefined) { const e = ends(x, z, y); corners.set(k, v = e.length === 2 && (e[0] ^ e[1]) !== 2 && e.every((d) => straight(x, z, y, d))); } return v; };
  // A wall is straight, or it has corners, or it goes at 45 degrees: nothing between. The straight pieces from (x, z) on in
  // direction d, as lengths; the last one may run on
  const pieces = (x, z, y, d) => {
    const out = [];
    let l = 0;
    for (let n = 0; n < SLANT + RUN + 1; n++) {
      x += TURN[d][0]; z += TURN[d][1]; l++;
      const e = ends(x, z, y);
      if (e.length !== 2) break;
      if (!e.includes(d)) { const to = e.find((q) => q !== (d ^ 2)); out.push([l, to]); l = 0; d = to; if (out.length > SLANT) break; } else if (l >= RUN) break;
    }
    if (l) out.push([l, d]);
    return out;
  };
  // on a slant (single steps, SLANT of them or more, always to the same two sides) every point goes onto the one line through the
  // middles of the steps; its first and last point slide along the wall they end
  const fixed = (x, z, y) => { const q = pieceAt(x, z, y); return !q || pane(x, z, y) || (!free && (q.held || (q.mixed && ends(x, z, y).join() !== ends(x, z, q.mid).join()))); };
  // (an upright moves by its longest stretch: where that is of a wall that goes another way than the one at height y, it cannot follow
  // this one. A railing goes with a straightened edge)
  const pane = (x, z, y) => windows(x, z).some((w) => w.y0 < y + 4 && w.y1 > y - 4 && Math.abs(w.x + 0.5 - x) < 1.6 && Math.abs(w.z + 0.5 - z) < 1.6);
  const slant = (x, z, y) => {
    const e = ends(x, z, y);
    if (e.length !== 2 || (e[0] ^ e[1]) === 2) return null;   // (in the middle of a straight piece)
    const arms = e.map((d) => pieces(x, z, y, d)), count = (k, other) => { let n = 0, d = e[k]; while (arms[k][n]?.[0] === 1 && d === (n % 2 ? other : e[k])) d = arms[k][n++][1]; return n; };
    const steps = [0, 1].map((k) => count(k, e[1 - k] ^ 2)), tip = steps[0] + steps[1] < SLANT ? [0, 1].find((k) => arms[1 - k][0]?.[0] > 1 && count(k, e[1 - k]) >= SLANT) : undefined;   // tip: here the slant ends in a point, at a wall that goes back beside it
    if (steps[0] + steps[1] < SLANT && tip === undefined) return null;
    // (where one point must stay, beside a flight or a window, only that one does. The point before it then lies where the line
    // meets the side of the step that leads there, so there too the wall goes at 45 degrees or square)
    const stop = [false, false];
    for (const k of [0, 1]) {
      const ways = [e[k], tip === undefined ? e[1 - k] ^ 2 : e[1 - k]];
      let X = x, Z = z, d = e[k];
      for (let n = 0; n <= SLANT * 12; n++) {
        X += TURN[d][0]; Z += TURN[d][1];
        const f = ends(X, Z, y);
        if (f.length !== 2) return null;
        if (fixed(X, Z, y)) { stop[k] = n === 0; break; }
        const to = f.find((v) => v !== (d ^ 2));
        if (to === d) break;
        if (!ways.includes(to)) { if (!ends(X + TURN[to][0], Z + TURN[to][1], y).includes(to)) return null; break; }
        d = to;
      }
    }
    if (stop[0] && stop[1]) return null;
    if (tip !== undefined) { if (stop[tip]) return null; const w = TURN[e[1 - tip]]; return { x: -w[0] / 2, z: -w[1] / 2, moved: true }; }
    const [p, q] = e.map((d) => TURN[d]);
    if (steps[0] && steps[1] && (stop[0] || stop[1])) { const w = stop[0] ? p : q; return { x: w[0] / 2, z: w[1] / 2, moved: true }; }
    if (steps[0] && steps[1]) return { x: (p[0] + q[0]) / 4, z: (p[1] + q[1]) / 4, moved: true };
    if (stop[steps[0] ? 0 : 1]) return null;
    const wall = steps[0] ? q : p;
    return { x: wall[0] / 2, z: wall[1] / 2, moved: true };
  };
  const at = (x, z, y) => (pane(x, z, y) ? null : slant(x, z, y));
  // the levels at which the upright line through (x, z) may bend: every wall that ends on this line asks for the same ones
  const lines = new Map();
  const bends = (x, z) => { const k = `${x},${z}`; let v = lines.get(k); if (!v) lines.set(k, v = [...new Set([[0, 0], [-1, 0], [0, -1], [-1, -1]].flatMap(([a, c]) => F.look(x + a, z + c).flatMap((s) => [cm(s.lo), cm(s.hi)])))].sort((p, q) => p - q)); return v; };
  // a way through that is one tile wide, rock on both its sides, is just wide enough for a body: its corners stay
  const neck = (x, z, q) => [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([a, c]) => F.look(x + a, z + c).some((t) => { const y = t.lo + 1; return t.hi - t.lo >= BODY && y > q.from && y < q.to && ((!open(x + a - 1, z + c, y) && !open(x + a + 1, z + c, y)) || (!open(x + a, z + c - 1, y) && !open(x + a, z + c + 1, y))); }));
  // An upright line moves as one piece from end to end, or tall walls would lean and twist: by what its longest stretch asks for
  const uprights = new Map(), pieceAt = (x, z, y) => upright(x, z).find((q) => y > q.from - 0.015 && y < q.to + 0.015);
  const upright = (x, z) => {
    const name = `${x},${z}`, known = uprights.get(name);
    if (known) return known;
    const L = bends(x, z), out = [];
    let run = null;
    for (let i = 0; i + 1 < L.length; i++) {
      const mid = cm((L[i] + L[i + 1]) / 2), long = L[i + 1] - L[i];
      if (long < 0.015) continue;
      const ways = ends(x, z, mid).join();
      if (!ways) { run = null; continue; }
      if (!run) out.push(run = { from: L[i], to: 0, best: 0, mid, ways });
      if (run.ways !== ways) run.mixed = true;   // (the wall goes on another way further up)
      run.to = L[i + 1];
      if (long > run.best) { run.best = long; run.mid = mid; }
    }
    for (const q of out) q.held = neck(x, z, q) || [[0, 0], [-1, 0], [0, -1], [-1, -1]].some(([a, c]) => F.look(x + a, z + c).some((t) => (t.k === 3 && Math.abs(t.hi - q.from) < 0.05) || (t.lo > q.from - 0.35 && t.lo < q.to + 0.35 && (t.k === 3 || [0, 1, 2, 3].some((d) => mouth(F, x + a, z + c, t.lo, d)) || climbs(F, x + a, z + c, t).length))));
    uprights.set(name, out);
    return out;
  };
  const parts = (x, z) => upright(x, z).map((q) => ({ ...q, v: q.held && !free ? STILL : at(x, z, q.mid) ?? STILL }));
  const partAt = (x, z, y) => { const k = `${x},${z}`; let v = done.get(k); if (!v) done.set(k, v = parts(x, z)); return v.find((q) => y > q.from - 0.015 && y < q.to + 0.015); };
  const shift = (x, z, y) => partAt(x, z, y)?.v ?? STILL;
  // Where a slant ends, or meets another, the corner is rounded: the outline leaves its two sides BOW before the corner and goes over
  // in an arc. One tile lies within the angle, or two where a slant runs into a straight wall (the point lies on one line of the
  // squares then): what the arc takes off such a tile goes to the one across the wall, at every height alike.
  // -> { tile, gain: the tile across, air: is `tile` air, pts: the arc, mid, r, at: { way (as in TURN): where the arc begins on that
  // side }, parts: what each tile within takes, the same shape of thing with its own stretch of the arc; from, to } or null
  const spot = (x, z, y) => { const v = shift(x, z, y); return [x + v.x, z + v.z, v.moved]; };
  const sides = (x, z, y) => { const e = ends(x, z, y); return e.length === 2 ? e.map((d) => spot(x + TURN[d][0], z + TURN[d][1], y)) : null; };
  const angle = ([x, z], [a, b]) => { const u = [a[0] - x, a[1] - z], v = [b[0] - x, b[1] - z], l = Math.hypot(...u), m = Math.hypot(...v); return l < 0.05 || m < 0.05 ? 0 : Math.acos(Math.max(-1, Math.min(1, (u[0] * v[0] + u[1] * v[1]) / l / m))); };
  const turned = (x, z, y) => { const q = sides(x, z, y); return q && Math.PI - angle(spot(x, z, y), q) > 0.2; };
  const bow = (x, z, q) => {
    const y = q.mid, e = ends(x, z, y);
    if (q.mixed || q.held || q.to - q.from < 0.2 || e.length !== 2 || corner(x, z, y) || pane(x, z, y)) return null;
    const near = e.map((d) => [x + TURN[d][0], z + TURN[d][1]]), E = spot(x, z, y), P = near.map(([a, c]) => spot(a, c, y));
    if (![E, ...P].some((v) => v[2]) || near.some(([a, c], k) => [q.from + 0.05, q.to - 0.05].some((h) => { const v = spot(a, c, h); return v[0] !== P[k][0] || v[1] !== P[k][1]; }))) return null;
    const about = [[0, 0], [-1, 0], [0, -1], [-1, -1]].map(([a, c]) => [x + a, z + c]);
    if (about.some(([a, c]) => F.look(a, c).some((t) => (t.dive || t.ghost) && t.lo < q.to + 0.5 && t.hi > q.from - 0.5) || railsAt(F, a, c, q.to))) return null;
    const phi = angle(E, P), l = P.map((v) => Math.hypot(v[0] - E[0], v[1] - E[1])), u = P.map((v, k) => [(v[0] - E[0]) / l[k], (v[1] - E[1]) / l[k]]), across = (a, c) => a[0] * c[1] - a[1] * c[0];
    const onLine = (e[0] ^ e[1]) === 2;
    if (phi < 0.5 || Math.PI - phi < 0.2 || (!onLine && across(u[0], u[1]) * across(TURN[e[0]], TURN[e[1]]) <= 0)) return null;
    // (where a side's shadows run out towards its other end, enough of it is left for that)
    const t = Math.min(BOW, ...l.map((v, k) => v * Math.min(uneven(F, ...near[k], q.from, q.to, q.from, q.to) ? 0.6 : 0.92, turned(...near[k], y) ? 0.46 : 0.92)));
    if (t < 0.1) return null;
    const rad = t * Math.tan(phi / 2), half = [u[0][0] + u[1][0], u[0][1] + u[1][1]], h = Math.hypot(...half), far = t / Math.cos(phi / 2), mid = [E[0] + (half[0] / h) * far, E[1] + (half[1] / h) * far];
    // the squares within the angle, and across the wall from each. On a line of the squares there are two, one for each side, and
    // they meet on the edge that goes from the point into the angle
    const square = (a, c) => [x + Math.min(0, TURN[a][0] + TURN[c][0]), z + Math.min(0, TURN[a][1] + TURN[c][1])];
    const beyond = (e[0] + 1) % 4, i = !onLine ? null : half[0] * TURN[beyond][0] + half[1] * TURN[beyond][1] > 0 ? beyond : beyond ^ 2;
    const tiles = onLine ? [square(e[0], i), square(e[1], i)] : [square(e[0], e[1])], gains = onLine ? [square(e[0], i ^ 2), square(e[1], i ^ 2)] : [square(e[0] ^ 2, e[1] ^ 2)];
    // (a tile is drawn out from its middle: that has to lie well within what is left of it)
    if (tiles.some((m) => ((m[0] + 0.5 - E[0]) * half[0] + (m[1] + 0.5 - E[1]) * half[1]) / h < far - rad + 0.1)) return null;
    // (an upper bow starting mid-span must not drop a low ceiling over a floor or lift a low ceiling into standable height, which field-walk cannot see at floor height)
    const isAir = open(...tiles[0], y);
    if (tiles.some(([a, c]) => F.look(a, c).some((t) => (isAir ? t.lo < q.from - 0.02 && t.hi > q.from + 0.02 && q.from - t.lo < BODY : Math.abs(t.hi - q.from) < 0.02 && t.hi - t.lo < BODY && q.to - t.lo >= BODY)))) return null;
    const a0 = Math.atan2(E[1] + u[0][1] * t - mid[1], E[0] + u[0][0] * t - mid[0]), turn = (Math.PI - phi) * -Math.sign(across(u[0], u[1])), n = Math.max(3, Math.ceil(Math.abs(turn) / 0.2));
    const pts = Array.from({ length: n + 1 }, (_, k) => [mid[0] + Math.cos(a0 + (turn * k) / n) * rad, mid[1] + Math.sin(a0 + (turn * k) / n) * rad]);
    const w = { tile: tiles[0], gain: gains[0], air: isAir, corner: [E[0], E[1]], pts, mid, r: rad, u, at: { [e[0]]: pts[0], [e[1]]: pts[n] }, from: q.from, to: q.to };
    if (!onLine) return { ...w, parts: [w] };
    // where that edge crosses the arc (the arc as drawn, in straight bits)
    const Q = spot(x + TURN[i][0], z + TURN[i][1], y), d = [Q[0] - E[0], Q[1] - E[1]];
    for (let k = 0; k < n; k++) {
      const s = [pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]], o = [pts[k][0] - E[0], pts[k][1] - E[1]], c = across(d, s), f = across(o, d) / c;
      if (!c || f < 0 || f > 1 || across(o, s) / c <= 0) continue;
      const M = [pts[k][0] + s[0] * f, pts[k][1] + s[1] * f];
      return { ...w, parts: [{ ...w, pts: [...pts.slice(0, k + 1), M], at: { [e[0]]: pts[0], [i]: M } }, { ...w, tile: tiles[1], gain: gains[1], pts: [M, ...pts.slice(k + 1)], at: { [i]: M, [e[1]]: pts[n] } }] };
    }
    return null;
  };
  const round = (x, z, y) => { const q = partAt(x, z, y); if (!q) return null; if (q.bow === undefined) q.bow = bow(x, z, q); return q.bow; };
  // what the arc about point (X, Z) does to tile (x, z): takes off it, or gives it
  const part = (X, Z, y, x, z) => round(X, Z, y)?.parts.find((p) => (p.tile[0] === x && p.tile[1] === z) || (p.gain[0] === x && p.gain[1] === z));
  return { shift, corner, bends, ends, round, part, asked: () => air.size };
}

// ---------- rounded corners ----------
// Where two walls meet square, the upright edge is rounded; what the body bumps into stays the square corner, a hand's breadth off.
// One rule for all: a corner is judged by its outline alone, one stretch of height (a band) after another, as far as the four tiles
// about it are air and rock alike. What made it, and how the floors and ceilings lie about it, has no say: that decided it once, and
// corners that looked the same came out round here and sharp there. What the arc cuts off is a little upright of its own in the tile that
// stands alone (the only rock of the four, or the only air): in each band it is air or rock, and gets a floor and a ceiling where that changes
export const OUT = 0.5, ARC = 7;   // ARC: the straight bits a rounded corner is made of
const WIDE = 0.95, SHORT = 1 / 3, SLIM = 0.2;
export const JUTS = [0, OUT, SHORT, SLIM];   // the radii: of a hollow with room, beside a wall a metre long, beside a rail
// the angle a quarter begins at that lies towards (sx, sz) of its middle
export const quadrant = (sx, sz) => (sx > 0 ? (sz > 0 ? 0 : 1.5) : sz > 0 ? 0.5 : 1) * Math.PI;
export const CORNERS = [[0, 0], [1, 0], [1, 1], [0, 1]];   // the points of a tile; about a point, tile k has it for its point k
export function squares(F, O) {
  const windows = windowsOf(F), mouths = (F.slides ?? []).filter((q) => q.entry).map(({ entry: e }) => ({ x: e.x, z: e.z, half: 1, y0: e.y - 0.1, y1: e.y + 0.1 }));
  // what is let into a wall or an edge near point (x, z), by the middle of its foot: a window, or the mouth of a slide
  const openings = (x, z) => [...windows(x, z).map((w) => ({ x: w.x + 0.5 - w.dx / 2, z: w.z + 0.5 - w.dz / 2, half: w.wide / 2, y0: w.y0, y1: w.y1 })), ...mouths];
  const raws = new Map(), known = new Map();
  // the bands about point (X, Z): { from, to, spans: the air of each of the four tiles, alone: the tile that stands alone or -1, hollow: is that the only air }
  const raw = (X, Z) => {
    const key = `${X},${Z}`;
    let out = raws.get(key);
    if (out) return out;
    raws.set(key, out = []);
    const L = O.bends(X, Z);
    for (let i = 0; i + 1 < L.length; i++) {
      if (L[i + 1] - L[i] < 0.015) continue;
      const y = (L[i] + L[i + 1]) / 2, spans = CORNERS.map(([a, c]) => F.look(X - a, Z - c).find((t) => t.lo < y && t.hi > y)), name = spans.map((t) => (t ? 1 : 0)).join(''), last = out.at(-1);
      if (last?.name === name && spans.every((t, k) => t === last.spans[k])) { last.to = L[i + 1]; continue; }
      const n = spans.filter(Boolean).length;
      out.push({ name, from: last ? last.to : L[i], to: L[i + 1], spans, hollow: n === 1, alone: n === 1 ? spans.findIndex(Boolean) : n === 3 ? spans.findIndex((t) => !t) : -1 });
    }
    return out;
  };
  // how far the wall goes straight on from the point towards d, whole and all the band's height: up to 3 m
  const reach = (X, Z, d, b) => {
    const [dx, dz] = TURN[d], whole = openings(X, Z).reduce((l, o) => { const far = (o.x - X) * dx + (o.z - Z) * dz; return o.y0 < b.to && o.y1 > b.from && far > 0 && Math.abs((o.x - X) * dz) + Math.abs((o.z - Z) * dx) < 0.1 ? Math.min(l, far - o.half) : l; }, 3);
    return Math.min(whole, line(X, Z, d, b));
  };
  const line = (X, Z, d, b) => {
    for (let n = 1; n < 3; n++) for (const h of [b.from + 0.1, (b.from + b.to) / 2, b.to - 0.1]) {
      const x = X + TURN[d][0] * n, z = Z + TURN[d][1] * n, v = O.shift(x, z, h), e = O.ends(x, z, h);
      if (v.moved) {
        // (up to where the arc of that slant begins, which takes a part of this wall)
        const at = O.round(x, z, h)?.at[d ^ 2] ?? [x + v.x, z + v.z], on = [at[0] - X, at[1] - Z];
        return Math.abs(on[0] * TURN[d][1]) + Math.abs(on[1] * TURN[d][0]) > 0.01 ? 0 : on[0] * TURN[d][0] + on[1] * TURN[d][1];
      }
      if (e.length !== 2 || !e.includes(d) || !e.includes(d ^ 2)) return n;
    }
    return 3;
  };
  // the radius a corner takes in this band, or 0
  const radius = (X, Z, b) => {
    const k = b.alone, [a, c] = CORNERS[k], x = X - a, z = Z - c, mid = (b.from + b.to) / 2, air = b.spans.filter(Boolean);
    // (a low edge is a step to climb, unless water stands at it: then it is the rim of a shallow pool)
    if (b.to - b.from < (air.some((t) => t.wl > t.lo + 0.02) ? 0.3 : 0.46) || air.some((t) => t.ghost) || O.shift(X, Z, mid).moved || O.round(X, Z, mid)) return 0;
    // (a stretch that lies whole beside the slanting underside of a flight is the end of that slant, not a corner)
    if (b.spans.some((t, n) => t && b.from > t.hi - 0.42 && soffit(F, X - CORNERS[n][0], Z - CORNERS[n][1], t) >= 0)) return 0;
    if (!b.hollow) {
      // (nor a step of a flight or its slanting underside: those have their own shape)
      const over = F.look(x, z).find((t) => Math.abs(t.lo - b.to) < 0.02), below = F.look(x, z).find((t) => Math.abs(t.hi - b.from) < 0.02);
      if ((over && (over.k === 3 || stepSides(F, x, z, over))) || (below && soffit(F, x, z, below) >= 0)) return 0;
    }
    const ways = [a ? 2 : 0, c ? 3 : 1], long = Math.min(...ways.map((d) => reach(X, Z, d, b)));
    if (long < SLIM + 0.05) return 0;
    const railed = CORNERS.some(([i, j]) => F.look(X - i, Z - j).some((t) => { if (t.ghost || t.lo < b.from - 0.3 || t.lo > b.to + 0.05) return false; const up = t.k === 2 ? [] : climbs(F, X - i, Z - j, t); return rails(F, X - i, Z - j, t) || [0, 1, 2, 3].some((d) => along(t.lo, d, up) && holds(F, X - i, Z - j, t, d)); }));
    if (long < 1 || railed) return SLIM;
    if (long < 2) return SHORT;
    return b.hollow && long === 3 && ways.every((d) => raw(X + TURN[d][0], Z + TURN[d][1]).every((q) => q.alone < 0)) ? WIDE : OUT;
  };
  // the rounded bands about (X, Z), each with the tile it lies in and the radius it has there at every height alike
  const bands = (X, Z) => {
    const key = `${X},${Z}`;
    let out = known.get(key);
    if (!out) {
      known.set(key, out = []);
      for (const b of raw(X, Z)) if (b.alone >= 0) { const r = radius(X, Z, b); if (r) out.push({ ...b, X, Z, r, x: X - CORNERS[b.alone][0], z: Z - CORNERS[b.alone][1] }); }
      for (const b of out) b.r = Math.min(...out.filter((q) => q.alone === b.alone).map((q) => q.r));
    }
    return out;
  };
  // the little upright cut off at point k of tile (x, z), from the lowest band to the highest: [{ from, to, air }], or null where none is
  const upright = (x, z, k) => {
    const X = x + CORNERS[k][0], Z = z + CORNERS[k][1], mine = bands(X, Z).filter((b) => b.alone === k);
    return mine.length ? { r: mine[0].r, X, Z, mine, runs: raw(X, Z).map((b) => ({ from: b.from, to: b.to, air: Boolean(b.spans[k]) !== mine.some((q) => q.from === b.from) })) } : null;
  };
  // what tile (x, z) loses at its point k, or gains there: [x, z] of the arc from one side to the other, and the point itself
  const bit = (u, k) => { const sx = CORNERS[k][0] ? -1 : 1, sz = CORNERS[k][1] ? -1 : 1, a = quadrant(-sx, -sz); return { corner: [u.X, u.Z], arc: Array.from({ length: ARC + 1 }, (_, n) => { const t = a + (n / ARC) * (Math.PI / 2); return [u.X + sx * u.r + Math.cos(t) * u.r, u.Z + sz * u.r + Math.sin(t) * u.r]; }) }; };
  const band = (X, Z, y) => bands(X, Z).find((b) => b.from < y && b.to > y);
  return { bands, band, upright, bit };
}

// ---------- round pits ----------
// A round pit (js/field.js, addPit) goes through the floor of whole tiles. room(x, z): the air over a tile, that of the pit with it
function pitsOf(F) {
  const at = new Map();
  for (const c of F.columns) if (c.kind === 'pit') for (let b = Math.floor(c.z - c.wide); b <= c.z + c.wide; b++) for (let a = Math.floor(c.x - c.wide); a <= c.x + c.wide; a++) if (Math.hypot(a + 0.5 - c.x, b + 0.5 - c.z) < c.wide + 0.3) at.set(`${a},${b}`, c);
  return { room(x, z) {
    const all = F.look(x, z), c = at.size && at.get(`${x},${z}`);
    if (!c) return all;
    const up = all.find((s) => Math.abs(s.lo - c.top) < 0.05), down = c.open && all.find((s) => Math.abs(s.hi - c.y0) < 0.05);
    return up ? all.filter((s) => s !== down).map((s) => (s !== up ? s : down ? { ...down, hi: up.hi } : { ...up, lo: c.y0, wl: c.wl ?? NaN })) : all;
  } };
}

// ---------- the one shape of a world ----------
const shapes = new WeakMap(), MANY = 300000;
// All of it is worked out where it is first asked for and kept, up to so many heights asked about; the answers are always the same
export function shapeOf(F) {
  let S = shapes.get(F);
  if (S && S.O.asked() < MANY) return S.shape;
  const O = outlines(F), { asked, ...lines } = O;
  S = { O: { asked }, shape: { ...lines, ...squares(F, O), ...pitsOf(F) } };
  shapes.set(F, S);
  return S.shape;
}
// the ground of F has changed (an area was taken in or let go)
export const forgetShape = (F) => shapes.delete(F);
