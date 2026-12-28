// A piece of world made by hand of rules: a patch. It is written in what the world itself is made of, so it needs nothing of
// its own to be drawn, lit, walked or run into, and to put one into the world is one call.
//
// patch = { w, d,                        its size in tiles, along x and z
//   spans(x, z) -> [{ lo, hi, wl?, k? }]  the air over tile (x, z), lowest first (as Field.column); [] is solid; null: not the patch's
//   columns: [{ x, z, r | hx, hz, y0, y1, kind }]      stand in the air and stop a body   kind: round square funnel pier
//   pits: [{ x, z, r, y, low, wl?, open? }]            truly round holes in a floor (js/field.js addPit); the tiles there stay whole floor
//   windows: [{ x, z, dx, dz, y0, y1, wide, shape }]   tile (x, z) of air, in the wall behind it (away from dx, dz)   shape: capsule sash
//   lamps:   [{ kind: panel sky wall, x, z, y, r, power, nx?, nz? }]      y: the ceiling it is in
//   arches:  [{ x, z, axis, half, thick, y, top }]     axis 1: the opening runs along x
//   slides:  as in js/field-slides.js
//   gates:   [{ x, z, dx, dz, y, wide }]  where it may be left: the outermost tile, the way out, the floor there. wide: tiles, from (x, z) on
//   args: plain data for dress()
//   start?: [x, z] }
// All heights count from the floor of its first gate (y 0). All lists may be left out.
// What tiles cannot say (vaults, slanting walls) a space draws itself: dress(put, args) of its module (js/spaces/), with
// put(points, normal, uvs, kind, ao?, ex?) in the patch's own coordinates. It must stay inside the patch's air.
import { Field } from './field.js';
import { SIZE, HALF, SLAB, STEP } from './field-size.js';

const N = SIZE * SIZE, r1 = (v) => Math.round(v * 10) / 10;

// a quarter turn t times: points, directions and tiles of a patch w x d -> of the world at (X, Z)
export function turner({ w, d }, X = 0, Z = 0, t = 0) {
  const point = (x, z) => (t === 0 ? [X + x, Z + z] : t === 1 ? [X + d - z, Z + x] : t === 2 ? [X + w - x, Z + d - z] : [X + z, Z + w - x]);
  const way = (x, z) => (t === 0 ? [x, z] : t === 1 ? [-z, x] : t === 2 ? [-x, -z] : [z, -x]).map((v) => v + 0);
  return { point, way, tile: (x, z) => point(x + 0.5, z + 0.5).map(Math.floor), size: t % 2 ? [d, w] : [w, d] };
}

// puts the patch into area F with its corner at tile (X, Z) and its first gate's floor at height Y. What F had there goes.
// -> what was put there, as kept in F.patches
export function stamp(F, name, patch, X, Z, turn = 0, Y = 0) {
  const T = turner(patch, X, Z, turn), mine = new Set(), odd = turn % 2 === 1;
  for (let z = 0; z < patch.d; z++) for (let x = 0; x < patch.w; x++) {
    const air = patch.spans(x, z);
    if (!air) continue;
    const i = F.at(...T.tile(x, z));
    mine.add(i);
    F.spans[i] = air.map((s) => ({ lo: r1(s.lo + Y), hi: r1(s.hi + Y), wl: s.wl === undefined ? NaN : Math.round((s.wl + Y) * 100) / 100, k: s.k ?? 0 }));
    F.mass[i] = air.length ? 0 : 1; F.pool[i] = air[0]?.wl === undefined ? 0 : 1; F.cap[i] = NaN; F.wl[i] = F.spans[i][0]?.wl ?? NaN;
    if (air.length) { F.h[i] = F.spans[i][0].lo; F.top[i] = F.spans[i][0].hi; }
    F.hollows?.delete(i); F.landings?.delete(i); F.walk && (F.walk[i] = 2);
  }
  const outside = (c) => !mine.has(F.at(Math.floor(c.x), Math.floor(c.z)));
  for (const list of ['columns', 'windows', 'lamps', 'arches']) F[list] = F[list].filter(outside);
  for (const [k, list] of F.by) { const left = list.filter((c) => outside(c)); if (left.length) F.by.set(k, left); else F.by.delete(k); }
  const at = (c) => { const [x, z] = T.point(c.x, c.z); return { ...c, x, z }; };
  const whole = (l) => (l.kind === 'wall' ? l : { ...l, x: Math.round(l.x), z: Math.round(l.z) });   // the world's lamps hang over whole tiles
  for (const c of patch.columns ?? []) F.add({ ...at(c), ...(c.r === undefined ? { hx: odd ? c.hz ?? c.hx : c.hx, hz: odd ? c.hx : c.hz ?? c.hx } : {}), y0: r1(c.y0 + Y), y1: r1(c.y1 + Y) });
  for (const c of patch.pits ?? []) F.addPit({ ...at(c), y: r1(c.y + Y), low: r1(c.low + Y), ...(c.wl === undefined ? {} : { wl: r1(c.wl + Y) }) });
  for (const w of patch.windows ?? []) { const [x, z] = T.tile(w.x, w.z), [dx, dz] = T.way(w.dx, w.dz); F.windows.push({ w: 1, ...w, x, z, dx, dz, y0: w.y0 + Y, y1: w.y1 + Y }); }
  for (const l of patch.lamps ?? []) { const [nx, nz] = l.nx === undefined ? [] : T.way(l.nx, l.nz); F.lamps.push({ power: 1, r: 0.9, ...whole(at(l)), y: r1(l.y + Y), ...(nx === undefined ? {} : { nx, nz }) }); }
  for (const a of patch.arches ?? []) F.arches.push({ ...at(a), axis: odd ? 1 - a.axis : a.axis, y: r1(a.y + Y), top: r1(a.top + Y) });
  const end = (e) => { if (!e) return null; const [dx, dz] = T.way(e.dx ?? 0, e.dz ?? 0); return { ...at(e), ...(e.y === undefined ? {} : { y: r1(e.y + Y) }), ...(e.dx === undefined ? {} : { dx, dz }) }; };
  for (const s of patch.slides ?? []) F.slides.push({ ...at(s), pts: s.pts.map(([x, y, z]) => { const [a, c] = T.point(x, z); return [a, y + Y, c]; }), entry: end(s.entry), land: end(s.land), posts: s.posts.map(([x, z, a, b]) => [...T.point(x, z), a + Y, b + Y]) });
  const gates = (patch.gates ?? []).map((g) => {
    const [dx, dz] = T.way(g.dx, g.dz), wide = g.wide ?? 3, tiles = Array.from({ length: wide }, (_, k) => T.tile(g.x + (g.dz ? k : 0), g.z + (g.dx ? k : 0)));
    return { tiles, dx, dz, y: r1((g.y ?? 0) + Y) };
  });
  const [cx, cz] = T.point(patch.w / 2, patch.d / 2), kept = { name, x: cx, z: cz, X, Z, turn, Y, w: patch.w, d: patch.d, args: patch.args ?? null, gates };
  (F.patches ??= []).push(kept);
  return kept;
}

// digs a way from a gate straight on till it meets a floor of F, up or down by stairs. -> did it get there?
export function joinGate(F, gate, most = 40, head = 2.8) {
  const { tiles, dx, dz, y } = gate, floors = tiles.map(() => y), rows = [];
  for (let n = 1; n <= most; n++) {
    const row = tiles.map(([x, z]) => [x + dx * n, z + dz * n]);
    if (row.some(([x, z]) => !F.inside(x, z) || F.foreign[F.at(x, z)] || Math.max(Math.abs(x), Math.abs(z)) > HALF - 4)) return false;
    // is there a floor here that so many steps lead to?
    const there = row.map(([x, z]) => F.column(x, z).find((s) => s.hi - s.lo >= 2.2 && s.k !== 3 && Math.abs(s.lo - y) <= STEP * (n - 1) + 0.45));
    if (there.every(Boolean) && there.every((s) => Math.abs(s.lo - there[0].lo) < 0.05)) {
      const to = there[0].lo;
      let at = y;
      for (const r of rows) {
        at = r1(Math.abs(to - at) <= STEP + 0.01 ? to : at + Math.sign(to - at) * STEP);
        for (const [x, z] of r) {
          const i = F.at(x, z), rest = F.column(x, z).filter((s) => s.lo >= at + head + SLAB || s.hi <= at - SLAB);
          F.spans[i] = [...rest, { lo: at, hi: r1(at + head), wl: NaN, k: 3 }].sort((a, b) => a.lo - b.lo);
          if (F.mass[i]) { F.mass[i] = 0; F.h[i] = at; F.top[i] = at + head; F.cap[i] = head; }
        }
      }
      return true;
    }
    // (not through somebody else's air)
    if (row.some(([x, z]) => F.column(x, z).some((s) => s.lo < y + STEP * n + head + SLAB && s.hi > y - STEP * n - SLAB && s.k >= 3))) return false;
    rows.push(row); floors.push(y);
  }
  return false;
}

// a small closed world that holds the patch and nothing else: what /field.html?space= shows
export function roomOf(name, patch, seed = 28) {
  const F = new Field(null), X = -(patch.w >> 1), Z = -(patch.d >> 1), none = [];
  Object.assign(F, { base: seed >>> 0, seed: seed >>> 0, area: null, ox: 0, oz: 0, stepUp: 0.45, stepDown: 0.7, gates: [], hall: null, shafts: [], lands: [], reaches: [], marks: [], columns: [], windows: [], lamps: [], chambers: [], slides: [], arches: [], patches: [], ladders: [], by: new Map(), floors: new Map(), line: [] });
  F.foreign = new Uint8Array(N); F.keep = new Uint8Array(N); F.mass = new Uint8Array(N).fill(1); F.pool = new Uint8Array(N); F.walk = new Uint8Array(N); F.near = new Uint8Array(N).fill(255); F.own = new Uint16Array(N);
  F.h = new Float32Array(N); F.top = new Float32Array(N); F.cap = new Float32Array(N).fill(NaN); F.wl = new Float32Array(N).fill(NaN);
  F.spans = new Array(N).fill(none);
  const g = patch.gates?.[0];
  stamp(F, name, patch, X, Z);
  const s = patch.start ?? (g ? [g.x + (g.dz ? 1 : 0), g.z + (g.dx ? 1 : 0)] : [patch.w >> 1, patch.d >> 1]);
  F.start = [s[0] + X, s[1] + Z];
  F.line = [{ x: F.start[0], z: F.start[1], y: F.column(...F.start)[0].lo }];
  if (g) F.face = [-g.dx, -g.dz];
  return F;
}
