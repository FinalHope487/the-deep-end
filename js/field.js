// STAGE 5, putting together
// A continuous world grown from v1's regions (js/regions.js). There are no rooms and no storeys: one height field runs
// through everything, and v1's irregular regions only say what the ground near them is like (columns, pools, edges).
//   ground   broad level plates, much of them under water; clean drops between them and a few broad stairs
//   mass     some regions are solid. Passages, chambers and windows are cut out of them
//   lands    more such floors above (js/field-layers.js), broad and broken through, so that one looks up and down
//   water    lies where the land would hold it, each basin at its own height
//   lane     the main line from the start past four landmarks, kept clear of mass. Nothing on the floor shows it
// Worked out once for a square of SIZE metres. Every column is a stack of spans of air { lo, hi, wl }, read by mesh, light
// and player alike. Pure data.
// This file: what an area holds, how it is packed, and all that may be asked of it. What makes it: js/field-grow.js.
import { lay, stale, restart } from './field-ground.js';
import { hash2 } from './rng.js';
import { Regions } from './regions.js';
import { SIZE, HALF, STEP, TERRACE, SLAB, STEP_UP, STEP_DOWN, BODY, HEAD, howFar } from './field-size.js';
import { shapeOf } from './field-shape.js';
import { grow } from './field-grow.js';
import { lightUp } from './field-lamps.js';
import { ALL } from './styles/index.js';
import { PITCH, parseHalls } from './field-areas.js';

export { SIZE, HALF, STEP, TERRACE, SLAB, STEP_UP, STEP_DOWN, BODY, HEAD };
const N = SIZE * SIZE;
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], NEXT = [1, -1, SIZE, -SIZE];   // the four tiles beside one, and how far off in the arrays
const R = 0.3;
const r1 = (v) => Math.round(v * 10) / 10;

export class Field {
  // area: null for one closed world, else one square of many, js/field-areas.js areaPlan: which borders have another beyond
  // them, which landmarks stand here, whether the main line begins here, and the borders it comes and goes by
  constructor(seed, area = null, hall = 0, styles = ALL, halls = null) {
    if (seed === null) return;
    this.styles = new Set(styles);   // which kinds of open space there may be (js/styles/index.js)
    this.halls = parseHalls(area?.halls ?? halls);
    this.base = seed >>> 0; this.area = area; this.ox = area ? area.i * PITCH : 0; this.oz = area ? area.j * PITCH : 0;
    this.seed = area ? hash2(this.base, area.i, area.j, 9300) : this.base;
    this.foreign = new Uint8Array(N); this.keep = new Uint8Array(N); this.gates = []; this.hall = null;   // foreign: a neighbour's; keep: what both have agreed on
    this.stepUp = STEP_UP; this.stepDown = STEP_DOWN;
    this.regions = new Regions(this.seed, () => 0, () => false, '', { cleanTerrain: true, noScatterPillars: true });
    this.h = new Float32Array(N); this.top = new Float32Array(N); this.wl = new Float32Array(N).fill(NaN);
    this.mass = new Uint8Array(N);              // 1 solid to the ceiling, 2 a free-standing block
    this.massTop = new Float32Array(N).fill(NaN);
    this.cap = new Float32Array(N).fill(NaN);   // a ceiling of its own: passages, chambers, lintels
    this.lane = new Uint8Array(N); this.near = new Uint8Array(N).fill(255);   // metres to the lane, 255 far
    this.columns = []; this.windows = []; this.lamps = []; this.fittings = []; this.chambers = []; this.marks = []; this.slides = []; this.arches = [];
    this.floors = new Map();   // tile -> [{ y, head, k, wl }] over or under its ground; k 3 a stair or gallery, 4 and up the lands
    this.air = new Map();      // tile -> [[lo, hi]] rock taken out besides
    this.by = new Map(); this.spans = null;
    if (!grow(this, hall < 6 ? hall : null)) return new Field(seed, area, hall + 1, styles, this.halls);   // (the hall it has cuts the area apart: the next best place for it)
    lightUp(this);
  }

  // a finished world as plain data, to hand from a worker to the page (and to another worker), and back. The spans go as one
  // block of numbers (as objects they would hold up the page while it reads them) and are unpacked column by column
  pack() {
    const o = { ...this }; delete o.regions; delete o.keep; delete o.stairMask; delete o.shut; delete o.doorways; o.lands = this.lands.map(({ n, y, area, reaches, own, sides }) => ({ n, y, area, reaches, own, sides }));
    const first = new Uint32Array(N + 1), all = [];
    for (let i = 0; i < N; i++) { first[i] = all.length / 7; for (const s of this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) all.push(s.lo, s.hi, s.wl, s.k, s.far ?? -1, s.home ?? -1, (s.line ? 1 : 0) + (s.dive ? 2 : 0) + (s.well ? 4 : 0) + (s.leg ?? 0) * 8); }
    first[N] = all.length / 7;
    delete o.fittings; delete o.plot; delete o.spans; delete o.floors; delete o.air; delete o.filled; delete o.lids; delete o.agreed; delete o.sill; delete o.vista;
    o.flat = { first, all: Float64Array.from(all) };
    return o;
  }
  static from(data) { const F = Object.assign(Object.create(Field.prototype), data); if (F.flat) restart(F); return F; }
  unpack(i) {
    const { first, all } = this.flat, out = [];
    for (let a = first[i]; a < first[i + 1]; a++) { const [lo, hi, wl, k, far, home, line] = all.subarray(a * 7, a * 7 + 7); out.push({ lo, hi, wl, k, ...(far < 0 ? {} : { far, home, line: (line & 1) === 1 }), ...(line & 2 ? { dive: true } : {}), ...(line & 4 ? { well: true } : {}), ...(line >> 3 ? { leg: line >> 3 } : {}) }); }
    for (const [hi, slant] of this.landings?.get(i) ?? []) for (const s of out) if (Math.abs(s.hi - hi) < 0.05) s.slant = slant;
    return lay(this, i, out);
  }

  u(a, b, salt) { return hash2(this.seed, a, b, salt) / 4294967296; }
  at(x, z) { return (z + HALF) * SIZE + x + HALF; }
  inside(x, z) { return x >= -HALF && z >= -HALF && x < HALF && z < HALF; }
  // noise of the place in the whole world, the same for all areas
  wide(salt, x, z, wave) { const s = this.seed; this.seed = this.base; const v = this.noise(salt, x + this.ox, z + this.oz, wave); this.seed = s; return v; }
  noise(salt, x, z, wave) {
    const p = x / wave, q = z / wave, i = Math.floor(p), j = Math.floor(q), s = (t) => t * t * (3 - 2 * t), a = s(p - i), b = s(q - j);
    const v = (m, n) => this.u(m, n, salt);
    return (v(i, j) * (1 - a) + v(i + 1, j) * a) * (1 - b) + (v(i, j + 1) * (1 - a) + v(i + 1, j + 1) * a) * b;
  }

  far(x, z) { return this.area ? howFar(x + this.area.i * PITCH, z + this.area.j * PITCH) : 0; }

  // the hall one only looks into, and four metres about it: nothing is cut or filled there, or a way would come out in it
  byHall() {
    const out = new Uint8Array(N);
    if (this.vista) for (let i = SIZE * 5; i < N - SIZE * 5; i++) if (this.vista[i]) for (let c = -4; c <= 4; c++) for (let a = -4; a <= 4; a++) out[i + a + c * SIZE] = 1;
    return out;
  }

  floor(i, f) { (this.floors.get(i) ?? this.floors.set(i, []).get(i)).push(f); stale(this, i); }

  // the ground a body gets to from the start, floors left aside
  flood() {
    const got = new Uint8Array(N), s = this.at(...this.start), q = new Uint32Array(N), { h, mass } = this;
    got[s] = 1; q[0] = s;
    for (let n = 0, end = 1; n < end; n++) for (let k = 0, i = q[n]; k < 4; k++) {
      const o = i + NEXT[k], d = h[o] - h[i];
      if (mass[o] || got[o] || d > STEP_UP + 1e-3 || -d > STEP_DOWN + 1e-3) continue;
      got[o] = 1; q[end++] = o;
    }
    return got;
  }

  // every span a body gets to from the start: Map tile -> bits, bit n the n-th span of column()
  reach(solids = true) {
    const got = new Uint32Array(N), s = this.at(...this.start), q = [s * 32];   // q: tile * 32 + number of the span
    got[s] = 1;
    for (let e = 0; e < q.length; e++) {
      const i = q[e] >>> 5, x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, a = this.column(x, z)[q[e] & 31];
      if (solids && this.ladders?.length) for (const [X, Z, n] of this.climbs(x, z, a)) { const o = this.at(X, Z); if (!(got[o] >>> n & 1)) { got[o] |= 1 << n; q.push(o * 32 + n); } }
      for (let k = 0; k < 4; k++) {
        const o = i + NEXT[k], X = x + D4[k][0], Z = z + D4[k][1], c = this.column(X, Z);
        for (let n = 0; n < c.length; n++) {
          const b = c[n], d = b.lo - a.lo;
          if (got[o] >>> n & 1 || this.sunk?.get(o) === b.lo || d > STEP_UP + 1e-3 || -d > STEP_DOWN + 1e-3 || Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) < HEAD) continue;
          if (solids && this.blockedBy(X + 0.5, Z + 0.5, b.lo)) continue;
          got[o] |= 1 << n; q.push(o * 32 + n);
        }
      }
    }
    return got;
  }

  // where the ladders lead from span a of tile (x, z), up or down: [x, z, number of the span, span]
  climbs(x, z, a) {
    const out = [];
    for (const l of this.ladders ?? []) for (const [k, from, to] of [[1, l.bed, l.h1], [-1, l.h1, l.bed]]) {
      if (Math.abs(a.lo - from) > 0.05 || x !== Math.floor(l.x + l.nx * 0.5 * k) || z !== Math.floor(l.z + l.nz * 0.5 * k)) continue;
      const X = Math.floor(l.x - l.nx * 0.5 * k), Z = Math.floor(l.z - l.nz * 0.5 * k), n = this.column(X, Z).findIndex((s) => Math.abs(s.lo - to) < 0.05);
      if (n >= 0) out.push([X, Z, n, this.column(X, Z)[n]]);
    }
    return out;
  }

  // A round pit in the floor at height y: truly round, for it is no tiles left out but a circle cut out of whole ones. To the body it is a
  // round thing in the way that ends at its rim; to whoever looks for a way (sunk) the tiles under it are none
  //   r its radius, low its bed; wl the water in it; open: it goes through to the storey below, whose ceiling is at low, and has a railing
  addPit({ x, z, r, y, low, wl, open = false }) {
    this.add({ x, z, r: open ? r + 0.12 : r - 0.25, wide: r, y0: low, y1: r1(y + 1), top: y, wl, open, kind: 'pit' });
    this.sink({ x, z, r, y });
  }
  sink({ x, z, r, y }) { const e = r + 0.45; this.sunk ??= new Map(); for (let c = Math.floor(z - e); c <= z + e; c++) for (let a = Math.floor(x - e); a <= x + e; a++) if (Math.hypot(a + 0.5 - x, c + 0.5 - z) < e) this.sunk.set(this.at(a, c), y); }

  add(c) {
    this.columns.push(c);
    const e = (c.r ?? c.hx) + R;
    for (let z = Math.floor(c.z - e); z <= c.z + e; z++) for (let x = Math.floor(c.x - e); x <= c.x + e; x++) { const k = this.at(x, z); (this.by.get(k) ?? this.by.set(k, []).get(k)).push(c); }
  }

  // how bright, of what tint and how hazy a place is: slow fields of the position alone, so there is no line anywhere
  mood(x, z, y = 0, near = 255) {
    const t = this.wide(9011, x + y * 2.1, z - y * 1.3, 74), b = this.wide(9012, x - y * 1.7, z + y * 2.3, 58);
    // away from the main line it grows dim: whoever turns back towards the light is on the way home
    const dark = Math.max(0, Math.min(1, (b - 0.3) / 0.4)), k = Math.max(0, 1 - near / 26), off = near > 9000 || near === 255 ? 0.5 : Math.max(0, Math.min(1, (near - 24) / 90));
    return { level: Math.max(0.05 + 0.75 * dark * (1 - 0.65 * off), 0.32 * k), tint: t, haze: 0.15 + 0.6 * this.wide(9013, x, z, 66) };
  }

  // ---------- what everything reads ----------
  // the spans of air of the column at tile (x, z), lowest first: { lo, hi, wl, k }  k 0 ground, 2 the top of a
  // free-standing block, 3 a stair or gallery, 4 and up the lands
  // what there is to see: column(), and the wedge of air under the foot of a flight, down to the floor. Nobody fits in there, so to
  // the body (column) it is solid
  look(x, z) {
    const c = this.column(x, z), u = c.length && this.inside(x, z) ? this.hollows?.get(this.at(x, z)) : null;
    if (!u || (u.hi ?? u.y - SLAB) - u.lo < 0.3) return c;
    if (u.look) return u.look;
    const n = c.findIndex((t) => Math.abs(t.lo - u.y) < 0.05);
    if (n < 0 || (n && c[n - 1].hi > u.lo)) return c;
    const all = [...c.slice(0, n), { lo: u.lo, hi: u.hi ?? r1(u.y - SLAB), wl: u.wl, k: 0, ghost: true, ...(u.slant === undefined ? {} : { slant: u.slant }) }, ...c.slice(n)];
    if (this.flat) u.look = all;   // (while the world is made the column may still change)
    return all;
  }

  // what the place of span s of tile (x, z) is made of: [number of its look (js/field-looks.js), the height its walls are divided from, 3 where it
  // is plain white whatever lies about it (F.white: tile -> height of that floor)]
  skin(x, z, s) { const i = this.at(x, z), L = (s.k >= 4 && this.lands?.[s.k - 4]) || this, r = L.reaches?.[L.sides?.get(i) ?? L.own?.[i]]; return [r?.look ?? 0, r ? r.y : s.lo, Math.abs((this.white?.get(i) ?? 1e9) - s.lo) < 0.05 ? 3 : 0]; }

  // how the walls and edges of the finished ground run: straightened and rounded (js/field-shape.js). Picture, light and body all ask here
  shape() { return shapeOf(this); }

  column(x, z) {
    if (x < -HALF || z < -HALF || x >= HALF || z >= HALF) return [];
    const i = (z + HALF) * SIZE + x + HALF;
    return (this.spans && this.spans[i]) || this.build(i);
  }

  // (on its own, so that column() stays small: it is asked tens of millions of times while a world is made)
  build(i) {
    if (this.flat) return this.unpack(i);
    const air = [], ground = this.mass[i] === 1 ? null : this.mass[i] === 2 ? this.massTop[i] : this.h[i];
    let cuts = [];
    if (ground !== null) {
      air.push([ground, Math.max(ground + 0.5, this.cap[i] === this.cap[i] && this.mass[i] !== 2 ? Math.min(ground + this.cap[i], this.top[i] || 99) : this.top[i] || 99)]);
      cuts.push({ y: ground, k: this.mass[i], wl: this.mass[i] ? NaN : this.wl[i] });
    }
    for (const f of this.floors.get(i) ?? []) {
      if (cuts.some((c) => Math.abs(c.y - f.y) < SLAB + 1.8)) continue;   // the land has come up to it
      air.push([f.y, f.y + f.head]); cuts.push(f);
    }
    for (const a of this.air.get(i) ?? []) air.push(a);
    cuts.sort((a, b) => a.y - b.y); air.sort((a, b) => a[0] - b[0]);
    const out = [];
    cuts.forEach((c, n) => {
      let hi = c.y;
      for (const [a, b] of air) if (a <= hi + 0.01 && b > hi) hi = b;
      const next = cuts[n + 1];
      if (next) hi = Math.min(hi, next.y - SLAB - (next.under ?? 0));
      for (const [y, top] of this.lids?.get(i) ?? []) if (Math.abs(y - c.y) < 0.05) hi = Math.min(hi, top);
      if (hi - c.y > 0.4 && !this.filled?.get(i)?.some((y) => Math.abs(y - c.y) < 0.05)) out.push({ lo: Math.round(c.y * 100) / 100, hi: r1(hi), wl: c.wl, k: c.k });
    });
    if (this.spans) lay(this, i, out);
    return out;
  }

  blockedBy(x, z, y, grow = R) { return Boolean(this.by.get(this.at(Math.floor(x), Math.floor(z)))?.some((c) => c.y0 < y + BODY && c.y1 > y + 0.05 && (c.r === undefined ? Math.abs(x - c.x) < c.hx + grow && Math.abs(z - c.z) < c.hz + grow : Math.hypot(x - c.x, z - c.z) < c.r + grow))); }

  // ---------- what js/player.js asks ----------
  surfaceAt(x, z, y) { return this.land(x, z, y, true); }
  surfaceNear(x, z, y) { return this.land(x, z, y, false); }
  land(x, z, y, limit) {
    let best = null, bd = Infinity;
    for (const s of this.column(Math.floor(x), Math.floor(z))) {
      const d = s.lo - y;
      if (s.hi - s.lo < HEAD || s.lo > y + HEAD || s.hi <= y || (limit && (d > this.stepUp + 1e-3 || -d > this.stepDown + 1e-3 || this.blockedBy(x, z, s.lo)))) continue;
      if (Math.abs(d) < bd) { bd = Math.abs(d); best = s; }
    }
    return best && { h: best.lo, wl: best.wl, up: false, dive: best.dive };
  }
  blockedAt(x, z, y) { return !this.column(Math.floor(x), Math.floor(z)).some((s) => y - s.lo <= this.stepDown + 1e-3 && s.lo - y <= 1 && s.hi >= Math.max(y, s.lo) + BODY); }
  railHit() { return false; }
  railPush() { return null; }
  slideAt() { return null; }
  // the ladder a body at (x, z), standing at height y and moving along (fx, fz), walks into: { ladder, up }
  ladderAt(x, z, y, fx, fz) {
    for (const l of this.ladders ?? []) {
      const off = (x - l.x) * l.nx + (z - l.z) * l.nz, out = fx * l.nx + fz * l.nz;
      if (Math.abs((x - l.x) * l.nz - (z - l.z) * l.nx) > 0.45) continue;
      if (Math.abs(y - l.bed) < 0.3 && off > 0 && off < 0.75 && out < -0.5) return { ladder: l, up: true };
      if (Math.abs(y - l.h1) < 0.3 && off < 0 && off > -0.6 && out > 0.7) return { ladder: l, up: false };
    }
    return null;
  }
}
