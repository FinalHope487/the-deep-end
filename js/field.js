// A continuous world grown from v1's regions (js/regions.js). There are no rooms and no storeys: one height field runs
// through everything, and v1's irregular regions only say what the ground near them is like (columns, pools, edges).
//   ground   broad level plates, much of them under water; clean drops between them and a few broad stairs
//   mass     some regions are solid. Passages, chambers and windows are cut out of them
//   lands    more such floors above (js/field-layers.js), broad and broken through, so that one looks up and down
//   water    lies where the land would hold it, each basin at its own height
//   lane     the main line from the start past four landmarks, kept clear of mass. Nothing on the floor shows it
// Worked out once for a square of SIZE metres. Every column is a stack of spans of air { lo, hi, wl }, read by mesh, light
// and player alike. Pure data.
import { blindSlots, combWalls, jogs, SIDES } from './field-comb.js';
import { hash2, mulberry32 } from './rng.js';
import { Regions } from './regions.js';
import { laySlides } from './field-slides.js';
import { tuckCeilings } from './field-lids.js';
import { digExit } from './field-exit.js';
import { growForms, standForms } from './field-forms.js';
import { ALL } from './styles/index.js';
import { hollowFlights, thickenLandings } from './field-under.js';
import { SIZE, HALF, STEP, TERRACE, SLAB, ringOf, funnelOf, howFar, between } from './field-size.js';
import { shapeOf } from './field-shape.js';
import { layLine } from './field-line.js';
import { wallLamps } from './field-signs.js';
import { hangLamps, lightDark } from './field-lamps.js';
import { bordersOf, sameBorders, layDistricts, levelReaches, reachOf } from './field-districts.js';
import { layStairs, layPoolSteps, keepWays, trimPools } from './field-plates.js';
import { raiseLands, evenCrossings } from './field-layers.js';
import { sitesOf, PITCH } from './field-areas.js';

export { SIZE, HALF, STEP, TERRACE, SLAB };
export const STEP_UP = 0.45, STEP_DOWN = 0.7, BODY = 1.75, HEAD = 1.9;
const CELL = 8, B = 4, NC = SIZE / CELL, NB = SIZE / B, N = SIZE * SIZE;
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]], NEXT = [1, -1, SIZE, -SIZE];   // the four tiles beside one, and how far off in the arrays
const R = 0.3;
const r1 = (v) => Math.round(v * 10) / 10;

const BLOCK = 5;   // m: what stands out from a wall, or back into it, by less than this and is not wider either, is evened out
export class Field {
  // area: null for one closed world, else one square of many, js/field-areas.js areaPlan: which borders have another beyond
  // them, which landmarks stand here, whether the main line begins here, and the borders it comes and goes by
  constructor(seed, area = null, hall = 0, styles = ALL) {
    if (seed === null) return;
    this.styles = new Set(styles);   // which kinds of open space there may be (js/styles/index.js)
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
    this.columns = []; this.windows = []; this.lamps = []; this.chambers = []; this.marks = []; this.slides = []; this.arches = [];
    this.floors = new Map();   // tile -> [{ y, head, k, wl }] over or under its ground; k 3 a stair or gallery, 4 and up the lands
    this.air = new Map();      // tile -> [[lo, hi]] rock taken out besides
    this.by = new Map(); this.spans = null;
    this.layMarks(); this.layMass(hall < 6 ? hall : null); this.layLane(); this.comb(); this.settle(); this.cutChambers();
    this.sinkPools();
    const open = this.vast ? this.mass.reduce((n, m, i) => n + (m || this.vista[i] ? 0 : 1), 0) : 0;
    this.join();
    // a hall that cuts the area apart is no good: the next best place for it, and after a few none at all
    if (this.vast) { const got = this.flood(); if (got.reduce((n, v) => n + v, 0) < open * 0.6 || this.gates.some((g) => !got[this.at(g.x, g.z)])) return new Field(seed, area, hall + 1, styles); }
    this.pourWater(); this.raiseCeiling(); this.spans = new Array(N); raiseLands(this); this.prune(); this.evenTops(); this.levelCeilings(); this.fillSlits(); this.levelCeilings();   // (again: each moves what the other looks at)
    for (let near = this.fillSlits(), n = 0; near.size && n < 5; n++) near = this.fillSlits(near);   // (what is filled may leave another slit beside it)
    this.fillStumps();
    // jogs first, then whole blocks; then, only about the places that moved, the slits those have left; then the jogs of it all
    const about = (list) => { const out = new Set(); for (const i of list) for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) out.add(i + a + c * SIZE); return out; };
    this.evenWalls();
    const moved = this.evenWalls(BLOCK);
    for (let near = this.fillSlits(about(moved)), n = 0; near.size && n < 5; n++) near = this.fillSlits(near);
    this.evenWalls(3, true);
    tuckCeilings(this); evenCrossings(this); hollowFlights(this); growForms(this);
    layLine(this); this.standColumns(); standForms(this); laySlides(this); this.light(); hangLamps(this); wallLamps(this); lightDark(this); digExit(this); thickenLandings(this);
  }

  // a finished world as plain data, to hand from a worker to the page (and to another worker), and back. The spans go as one
  // block of numbers (as objects they would hold up the page while it reads them) and are unpacked column by column
  pack() {
    const o = { ...this }; delete o.regions; delete o.keep; delete o.stairMask; delete o.shut; delete o.doorways; o.lands = this.lands.map(({ n, y, area, reaches, own }) => ({ n, y, area, reaches, own }));
    const first = new Uint32Array(N + 1), all = [];
    for (let i = 0; i < N; i++) { first[i] = all.length / 7; for (const s of this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) all.push(s.lo, s.hi, s.wl, s.k, s.far ?? -1, s.home ?? -1, (s.line ? 1 : 0) + (s.dive ? 2 : 0) + (s.well ? 4 : 0) + (s.leg ?? 0) * 8); }
    first[N] = all.length / 7;
    delete o.spans; delete o.floors; delete o.air; delete o.filled; delete o.lids; delete o.agreed; delete o.sill; delete o.vista;
    o.flat = { first, all: Float64Array.from(all) };
    return o;
  }
  static from(data) { const F = Object.assign(Object.create(Field.prototype), data); if (F.flat) F.spans = new Array(N); return F; }
  unpack(i) {
    const { first, all } = this.flat, out = [];
    for (let a = first[i]; a < first[i + 1]; a++) { const [lo, hi, wl, k, far, home, line] = all.subarray(a * 7, a * 7 + 7); out.push({ lo, hi, wl, k, ...(far < 0 ? {} : { far, home, line: (line & 1) === 1 }), ...(line & 2 ? { dive: true } : {}), ...(line & 4 ? { well: true } : {}), ...(line >> 3 ? { leg: line >> 3 } : {}) }); }
    return (this.spans[i] = out);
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

  // the start and four landmarks, one in each quarter, so that the line runs round the whole square
  layMarks() {
    const r = mulberry32(hash2(this.seed, 1, 2, 9100)), q = HALF * 0.52, turn = Math.floor(r() * 4), way = r() < 0.5 ? 1 : -1;
    const spot = (k, j) => { const a = ((turn + way * k) * Math.PI) / 2 + Math.PI / 4, s = CELL; return [s * Math.round((Math.cos(a) * q * Math.SQRT2 + (r() - 0.5) * j) / s) + 4, s * Math.round((Math.sin(a) * q * Math.SQRT2 + (r() - 0.5) * j) / s) + 4]; };
    const lift = r() < 0.5 ? 1 : -1;
    if (this.area) {
      // one on the side one comes from, one on the side one goes to; well away from the borders
      const f = this.area.i + this.area.j ? 1 : -1, up = r() < 0.5 ? 1 : -1, near = (v) => 4 + 8 * Math.round((v * 72 + (r() - 0.5) * 20) / 8), high = [2.4, -4.8, 7.2, 0];
      this.start = !this.area.begins ? null : [4 + 8 * Math.round((r() - 0.5) * 2), 4 + 8 * Math.round((r() - 0.5) * 2)];
      // (where the areas round this one would then see another border than it does, they stand somewhere else)
      const grid = { seed: this.base, sites: sitesOf(this.base, this.area.i, this.area.j), here: [this.area.i, this.area.j], open: this.area.open };
      const seen = (fixed) => bordersOf((a, b, s) => this.u(a, b, s), (s, x, z, w) => this.wide(s, x, z, w), { salt: 9310, fixed, grid }), theirs = this.area.marks.length && seen([]);
      for (let t = 0; t < 40; t++) {
        this.marks = this.area.marks.map((n, k) => ({ n, x: near(k ? 1 : -1), z: near(k ? -up * f : up * f), y: high[n] * lift }));
        if (!this.marks.length || sameBorders(theirs, seen([...(this.start ? [this.start] : []), ...this.marks.map((m) => [m.x, m.z])]))) break;
        this.moves = t + 1;
      }
      return;
    }
    const at = [spot(0, 40), spot(1, 50), spot(2, 50), spot(3, 50)];
    const level = [2.4 * lift, -4.8 * lift, 7.2 * lift, 0].map((v) => Math.max(-7.2, Math.min(7.2, v)));
    this.start = [4 + 8 * Math.round((r() - 0.5) * 3), 4 + 8 * Math.round((r() - 0.5) * 3)];
    this.marks = at.map(([x, z], n) => ({ n, x, z, y: level[n] }));
  }

  // thick solid between the reaches of open space (js/field-districts.js); inside a reach a few of v1's smaller regions are
  // solid too, and some stop short of the ceiling
  layMass(view) {
    const { area } = this, fixed = [...(this.start ? [this.start] : []), ...this.marks.map((m) => [m.x, m.z])], f0 = this.start ? 1 : 0;
    const D = layDistricts((a, b, s) => this.u(a, b, s), (s, x, z, w) => (area ? this.wide(s, x, z, w) : this.noise(s, x, z, w)), { salt: 9310, fixed, view, grid: area && { seed: this.base, sites: sitesOf(this.base, area.i, area.j), here: [area.i, area.j], open: area.open } });
    this.necks = D.links.map(({ at, axis, w, narrow }) => ({ x: at[0], z: at[1], axis, w, narrow }));
    const { level, h } = levelReaches(D, ({ x, z }, k) => (k < f0 ? 0 : k < fixed.length ? this.marks[k - f0].y : TERRACE * Math.round((this.noise(9201, x, z, 88) - 0.5) * between(22, 33, this.far(x, z)) / TERRACE - 2 * this.far(x, z))));
    this.h = h; this.reaches = D.sites.map(({ x, z }, k) => ({ x, z, y: r1(level[k]), ...this.character(k, 0, this.far(x, z)) })); this.own = new Uint8Array(N);
    if (area) {
      this.gates = D.links.filter((L) => L.gate).map((L) => ({ x: L.at[0], z: L.at[1], axis: L.axis, w: L.w, dir: L.gate.dir }));
      const gateOf = (dir) => this.gates.find((g) => g.dir[0] === dir[0] && g.dir[1] === dir[1]);
      for (let i = 0; i < N; i++) if (!D.sites[reachOf(D, i)].mine) this.foreign[i] = 1;
      const about = (i, n) => { const x = i % SIZE, z = Math.floor(i / SIZE); for (let c = Math.max(0, z - n); c <= Math.min(SIZE - 1, z + n); c++) for (let a = Math.max(0, x - n); a <= Math.min(SIZE - 1, x + n); a++) this.keep[c * SIZE + a] = 1; };
      for (let i = 0; i < N; i++) if (this.foreign[i] && !this.foreign[i - 1] !== !this.foreign[i + 1]) about(i, 2); else if (this.foreign[i]) this.keep[i] = 1; else if (this.foreign[i - SIZE] || this.foreign[i + SIZE]) about(i, 2);
      // agreed: the ways through the gates, which both areas work out. sill: of those, the tiles about the line between them,
      // with the one ceiling both give them, from nothing but what has been agreed on
      this.agreed = new Uint8Array(N); this.sill = new Map();
      const atLine = (i) => { for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) if (this.foreign[i + a + c * SIZE] !== this.foreign[i]) return true; return false; };
      for (const L of D.links) if (L.gate) {
        if (L.gate.over) {
          const { up, wide, head } = L.gate.over, w = Math.min(wide, L.w);
          (this.overs ??= []).push({ axis: L.axis, from: L.ends[0] - HALF, to: L.ends[1] - HALF, side: L.s0 + ((L.w - w) >> 1) - HALF, w, y: r1(Math.max(L.gate.ya, L.gate.yb) + up), head, dir: L.gate.dir });
        }
        const { ya, yb } = L.gate, high = Math.max(ya, yb), lintel = r1(L.narrow ? high + L.low : Math.max(high + 2.8, Math.min(high + 3.6, Math.min(ya, yb) + 5.2)));
        for (let p = L.ends[0]; p < L.ends[1]; p++) for (let s = L.s0 - 30; s < L.s0 + L.w + 30; s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p; if (s >= 0 && s < SIZE && D.way[i]) {
          this.keep[i] = 1; this.agreed[i] = 1;
          // (and what lies open just over the line from it, which only the other area knows to be open)
          if (atLine(i)) for (const o of [i, i + 1, i + 2, i - 1, i - 2, i + SIZE, i + 2 * SIZE, i - SIZE, i - 2 * SIZE]) if (o === i || this.foreign[o] !== this.foreign[i]) this.sill.set(o, Math.max(lintel, this.sill.get(o) ?? lintel));
        } }
      }
      // without a landmark the line goes from gate to gate, to all of them
      const from = area.begins ? null : (area.from && gateOf(area.from)) || this.gates[0];
      if (from) { this.from = from; this.start = [from.x, from.z]; }
      this.stops = area.marks.length ? [area.to && gateOf(area.to)].filter(Boolean) : this.gates.filter((g) => g !== from);
      if (!this.start) this.start = [this.reaches[0].x, this.reaches[0].z].map(Math.round);   // (no gate at all: closed)
    }
    // (none of those stands in the way of a gate)
    const before = new Set();
    for (const g of this.gates ?? []) for (let c = -26; c <= 26; c++) for (let a = -8; a <= 8; a++) { const x = g.x + (g.axis ? a : c), z = g.z + (g.axis ? c : a); if (this.inside(x, z)) before.add(this.regions.tileId(x, z)); }
    for (const m of this.marks) m.y = r1(this.h[this.at(m.x, m.z)]);
    for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) {
      const i = this.at(x, z), rim = Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z);
      this.own[i] = reachOf(D, i);
      if (rim < 4 || D.solid[i] || (this.foreign[i] && !D.way[i])) { this.mass[i] = 1; continue; }
      if (D.way[i]) { this.cap[i] = D.cap[i]; continue; }
      const id = this.regions.tileId(x, z);
      if (id % 2 && !before.has(id) && hash2(this.seed, id % 65536, Math.floor(id / 65536), 9301) / 4294967296 < 0.07) this.mass[i] = 1;
    }
    // the steps in which the sides of a gate fall back leave cracks a metre wide against the rock. Both areas know the rock
    // and the way, so both fill them: blind ones only, two tiles or more
    if (area) {
      const shared = new Set(), rock = (i) => (D.solid[i] && !D.way[i]) || shared.has(i);
      for (let pass = 0; pass < 4; pass++) {
        const fill = [];
        for (const i of this.agreed.keys()) {
          if (!this.agreed[i] || rock(i)) continue;
          for (const [e, f] of [[1, SIZE], [SIZE, 1]]) {
            const crack = (j) => this.agreed[j] && !rock(j) && rock(j + e) && rock(j - e);
            if (!crack(i) || crack(i - f)) continue;   // (from its first tile)
            const run = [i];
            while (crack(run.at(-1) + f)) run.push(run.at(-1) + f);
            if (run.length >= 2 && (rock(i - f) || rock(run.at(-1) + f))) fill.push(...run);
          }
        }
        if (!fill.length) break;
        for (const i of fill) { shared.add(i); this.mass[i] = 1; this.cap[i] = NaN; this.sill.delete(i); }
      }
    }
    for (const m of this.marks) this.clearRound(m.x, m.z, 13);
    if (!area || area.begins) this.layStart();
    if (D.hall) this.layHall(D, level);
    if (area) { this.shut ??= new Set(); for (let i = 0; i < N; i++) if (this.foreign[i] && this.mass[i]) this.shut.add(i); }
  }

  // What a reach is like: one kind of water, one thing that repeats, one height of ceiling. Nothing changes within it
  //   water  sheet wall to wall, crossed on causeways; basin with a deck all round; wade everywhere, the way too; or none
  //   sun    the windows in its walls, small and far apart: capsules, sashes in storeys, portholes, a single one; or none
  //   motif  round, square or funnel columns, or bare
  far(x, z) { return this.area ? howFar(x + this.area.i * PITCH, z + this.area.j * PITCH) : 0; }
  character(k, land, far) {
    const u = (n) => this.u(k, n, 9320 + land * 7), pick = (v, list) => { for (const [name, share] of list) if ((v -= share) < 0) return name; return list.at(-1)[0]; };
    return {
      water: pick(u(1), [['sheet', between(0.48, 0.36, far)], ['basin', between(0.18, 0.04, far)], ['wade', between(0.24, 0.56, far)], ['none', between(0.1, 0.04, far)]]), deep: [0.8, 1.2, 1.6, 2.8][Math.min(3, Math.floor(u(2) * 4 + 1.6 * far))],
      motif: pick(u(3), [['round', between(0.16, 0.22, far)], ['square', between(0.18, 0.26, far)], ['funnel', between(0.1, 0.14, far)], ['bare', 1]]), thick: 0.35 + 0.3 * u(4), gap: u(5) < 0.5 ? 6 : 8,
      tall: r1(between([3.4, 3.8, 4.4, 5.2, 6.8][Math.floor(u(6) * 5)], [2.8, 2.8, 3.2, 7.2, 9.2][Math.floor(u(6) * 5)], far)), lamps: pick(u(8), [['all', 0.46], ['one', 0.4], ['none', 0.14]]), sun: u(9) < 0.75 ? pick(u(10), [['capsule', 0.4], ['sash', 0.32], ['round', 0.12], ['lone', 0.16]]) : null, narrow: u(7) < between(0.5, 0.95, far),   // narrow: its causeways are two metres wide, not four
    };
  }

  // The hall one only looks into (js/field-districts.js pickHall): black water a good way under the sills, a high ceiling, and
  // wide openings from the places round it. A sill is a drop nobody steps down, so it needs no wall
  layHall(D, level) {
    const views = D.links.filter((L) => L.view !== undefined), low = Math.min(...views.map((L) => level[L.view])), high = Math.max(...views.map((L) => level[L.view]));
    const wl = r1(low - 1.6), V = (this.vast = { of: D.hall, wl, top: r1(Math.max(high + 5.6, low + 8.4 + 2.4 * this.u(D.hall[0], 1, 9351))), tiles: [], sills: [] });
    this.vista = new Uint8Array(N); this.shut ??= new Set();
    const sill = new Map();
    for (const L of views) for (let p = L.ends[0]; p < L.ends[1]; p++) {
      // (its own opening only, and nothing that has been agreed on with a neighbour)
      const off = Math.max(0, Math.ceil((Math.abs(p + 0.5 - L.waist) - 2) / 3)) * 3 + 3;
      for (let s = L.s0 - off; s < L.s0 + L.w + off; s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p; if (s >= 0 && s < SIZE && D.way[i] && !this.mass[i] && !this.agreed?.[i]) sill.set(i, r1(level[L.view])); }
    }
    for (const [i, y] of sill) { this.h[i] = y; this.cap[i] = 4; this.shut.add(i); }
    for (let i = 0; i < N; i++) if (D.hall.includes(this.own[i])) {
      const z = Math.floor(i / SIZE), x = i % SIZE;
      if (sill.has(i) || Math.min(x, z, SIZE - 1 - x, SIZE - 1 - z) < 5 || D.solid[i]) continue;
      this.mass[i] = 0; this.cap[i] = NaN; this.vista[i] = 1; this.h[i] = r1(wl - 3.2); this.wl[i] = wl; this.shut.add(i); V.tiles.push(i);
    }
    for (const k of D.hall) Object.assign(this.reaches[k], { y: low, water: 'none', motif: 'hall', sun: 'sash', lamps: 'all', tall: r1(V.top - low) });
    // the row of tiles over the drop, opening by opening: there the piers of an arcade stand
    for (const L of views) {
      const inner = D.hall.includes(D.own[L.axis ? (L.p1 + 1) * NB + L.l : L.l * NB + L.p1 + 1]), p = inner ? L.ends[1] - 1 : L.ends[0], dir = inner ? 1 : -1;
      let run = [];
      const close = () => { if (run.length >= 5) V.sills.push({ axis: L.axis, p: p - HALF, dir, from: run[0], to: run.at(-1) + 1, y: r1(level[L.view]), top: r1(level[L.view] + 4) }); run = []; };
      for (let s = L.s0 - 30; s < L.s0 + L.w + 30; s++) { const i = L.axis ? p * SIZE + s : s * SIZE + p; if (sill.get(i) === r1(level[L.view]) && this.vista[i + (L.axis ? dir * SIZE : dir)] && !V.sills.some((q) => q.axis === L.axis && q.p === p - HALF && s - HALF >= q.from && s - HALF < q.to)) run.push(s - HALF); else close(); }
      close();
    }
  }

  // where one begins there is a single picture: one way along a wall, a wide sheet of dark
  // water beside it, one bright opening at its end
  layStart() {
    const [sx, sz] = this.start, m = this.marks[0], axis = Math.abs(m.x - sx) > Math.abs(m.z - sz) ? 0 : 1, dir = Math.sign(axis ? m.z - sz : m.x - sx) || 1;
    const c = [sx + 2, sz + 2], len = 30, side = this.u(1, 2, 9331) < 0.5 ? 1 : -1, a = side > 0 ? -4 : -20, b = a + 24, H = (this.hall = { axis, dir, x: c[0], z: c[1], len, side });   // the lane runs in the middle of a 4 m block
    const tile = (p, s) => { const q = dir > 0 ? p : -1 - p; return axis ? [c[0] + s, c[1] + q] : [c[0] + q, c[1] + s]; };
    H.tiles = []; this.shut = new Set();   // no way is cut through the walls of it
    for (let p = -8; p < len + 3; p++) for (let s = a - 4; s < b + 4; s++) {
      const [x, z] = tile(p, s);
      if (Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z) < 5) continue;
      const i = this.at(x, z), door = p >= len - 5 && p < len - 1;   // the way out lies round the corner: only its light is seen
      this.own[i] = 0; this.h[i] = this.reaches[0].y;
      if (p >= -6 && p < len && s >= a && s < b) { this.mass[i] = 0; this.cap[i] = NaN; H.tiles.push(i); } else if (door && (side > 0 ? s < a : s >= b)) { this.mass[i] = 0; this.cap[i] = 3; } else { this.mass[i] = 1; this.shut.add(i); }
    }
    const out = side > 0 ? a - 4 : b + 3;   // the last row of the doorway
    for (let q = 1; q <= 9; q++) for (let p = len - 8; p < len + 2; p++) { const [x, z] = tile(p, out - side * q); if (Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z) >= 5) { const i = this.at(x, z); this.mass[i] = 0; this.cap[i] = NaN; this.own[i] = 0; this.h[i] = this.reaches[0].y; } }
    // and across the water a channel runs off into the dark, nobody knows where to
    for (let q = 0; q < 26; q++) for (let p = 9; p < 13; p++) { const [x, z] = tile(p, side > 0 ? b + q : a - 1 - q); if (Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z) < 5) break; const i = this.at(x, z); this.mass[i] = 0; this.cap[i] = NaN; this.own[i] = 0; this.h[i] = this.reaches[0].y; H.tiles.push(i); for (const e of [-1, 1]) { const [X, Z] = tile(p + (p === 9 ? -1 : 1), side > 0 ? b + q + (e > 0 && q === 25 ? 1 : 0) : a - 1 - q - (e > 0 && q === 25 ? 1 : 0)); if ((p === 9 || p === 12) && this.inside(X, Z)) this.mass[this.at(X, Z)] = 1; } }
    for (let p = 8; p < 14; p++) { const [x, z] = tile(p, side > 0 ? b + 26 : a - 27); if (this.inside(x, z)) this.mass[this.at(x, z)] = 1; }
    [H.lx, H.lz] = tile(len - 3, out - side * 4);
    H.path = []; for (let p = -4; p < len; p++) for (let s = -2; s < 2; s++) H.path.push(this.at(...tile(p, s)));
    this.start = c;
    const f = side > 0 ? -1 : 1;   // here they stand beyond the water
    Object.assign(this.reaches[0], { facing: [0, 2, 1, 3].indexOf(D4.findIndex(([a, b]) => (axis ? a === f && !b : b === f && !a))), water: 'sheet', deep: 1.6, motif: 'square', sun: 'capsule', thick: 0.4, gap: 6, tall: 5.2 });
  }

  clearRound(x, z, r) { for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) if (this.inside(a, c) && Math.min(a + HALF, c + HALF, HALF - 1 - a, HALF - 1 - c) >= 4) this.mass[this.at(a, c)] = 0; }

  // the hall one only looks into, and four metres about it: nothing is cut or filled there, or a way would come out in it
  byHall() {
    const out = new Uint8Array(N);
    if (this.vista) for (let i = SIZE * 5; i < N - SIZE * 5; i++) if (this.vista[i]) for (let c = -4; c <= 4; c++) for (let a = -4; a <= 4; a++) out[i + a + c * SIZE] = 1;
    return out;
  }

  // the walls of the ground once all that is cut out of them is cut: no small jogs (js/field-comb.js)
  comb() {
    const solid = this.mass.map((m) => (m === 1 ? 1 : 0)), hall = this.byHall(), near = (i) => { for (const d of [0, 1, -1, SIZE, -SIZE, 2, -2, 2 * SIZE, -2 * SIZE]) if (this.keep[i + d]) return true; return hall[i] === 1; };
    const free = (i) => { const x = i % SIZE, z = Math.floor(i / SIZE); return x > 5 && z > 5 && x < SIZE - 6 && z < SIZE - 6 && !near(i) && !this.vista?.[i] && !this.shut?.has(i); };
    const round = (i) => { const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return this.marks.some((m) => Math.abs(x - m.x) < 13 && Math.abs(z - m.z) < 13) || Math.hypot(x - this.start[0], z - this.start[1]) < 4; };
    this.combed = combWalls(solid, SIZE, { fill: (i) => free(i) && this.near[i] > 1 && !round(i) && this.cap[i] !== this.cap[i], cut: free, done: (i, from) => { this.h[i] = this.h[from]; this.cap[i] = this.cap[from]; this.own[i] = this.own[from]; } });
    for (let i = 0; i < N; i++) if (solid[i]) { this.mass[i] = 1; } else if (this.mass[i] === 1) this.mass[i] = 0;
  }

  // cheapest way over the 4 m blocks: straight on if it can, round a mass sooner than through it
  route([ax, az], [bx, bz], dear = 60) {
    const cell = (v) => Math.floor((v + HALF) / B), s = cell(az) * NB + cell(ax), e = cell(bz) * NB + cell(bx), cost = new Float64Array(NB * NB * 4).fill(Infinity), from = new Int32Array(NB * NB * 4).fill(-1), q = [];
    const push = (c, k) => { q.push([c, k]); let i = q.length - 1; while (i) { const p = (i - 1) >> 1; if (q[p][0] <= q[i][0]) break; [q[p], q[i]] = [q[i], q[p]]; i = p; } };
    const pop = () => { const o = q[0], l = q.pop(); if (q.length) { q[0] = l; let i = 0; for (;;) { let c = 2 * i + 1; if (c >= q.length) break; if (c + 1 < q.length && q[c + 1][0] < q[c][0]) c++; if (q[i][0] <= q[c][0]) break; [q[i], q[c]] = [q[c], q[i]]; i = c; } } return o; };
    for (let d = 0; d < 4; d++) { cost[s * 4 + d] = 0; push(0, s * 4 + d); }
    while (q.length) {
      const [c, k] = pop(), b = k >> 2, d = k & 3;
      if (c > cost[k]) continue;
      if (b === e) { const out = []; for (let p = k; p >= 0; p = from[p]) { const v = p >> 2; if (out.at(-1) !== v) out.push(v); } return out.reverse().map((v) => [(v % NB) * B - HALF + 2, Math.floor(v / NB) * B - HALF + 2]); }
      const x = b % NB, z = Math.floor(b / NB), y = this.h[this.at(x * B - HALF + 2, z * B - HALF + 2)];
      D4.forEach(([dx, dz], n) => {
        const X = x + dx, Z = z + dz;
        if (X < 1 || Z < 1 || X >= NB - 1 || Z >= NB - 1) return;
        const i = this.at(X * B - HALF + 2, Z * B - HALF + 2), w = c + 1 + (n === d ? 0 : 1.6) + (this.mass[i] ? dear : 0) + (this.shut?.has(i) ? 4000 : 0) + Math.abs(this.h[i] - y) * 0.5, t = (Z * NB + X) * 4 + n;
        if (w < cost[t]) { cost[t] = w; from[t] = k; push(w, t); }
      });
    }
    return [];
  }

  layLane() {
    this.way = [];
    let p = this.start;
    for (const m of this.marks) { m.step = this.way.length; const r = this.route(p, [m.x, m.z]); this.way.push(...(this.way.length ? r.slice(1) : r)); p = [m.x, m.z]; m.step = this.way.length - 1; }
    for (const g of this.stops ?? []) { const r = this.route(p, [g.x, g.z]); this.way.push(...(this.way.length ? r.slice(1) : r)); p = [g.x, g.z]; }
    const q = [];
    for (let k = 0; k + 1 < this.way.length; k++) {
      const [ax, az] = this.way[k], [bx, bz] = this.way[k + 1];
      for (let t = 0; t <= B; t++) for (const [ox, oz] of [[0, 0], [-1, 0], [0, -1], [-1, -1]]) {
        const x = ax + (Math.sign(bx - ax) * t) + ox, z = az + (Math.sign(bz - az) * t) + oz, i = this.at(x, z);
        if (!this.lane[i]) { this.lane[i] = 1; this.near[i] = 0; q.push([x, z]); }
      }
    }
    for (const [x, z] of q) { const n = this.near[this.at(x, z)]; if (n < 40) for (const [dx, dz] of D4) if (this.inside(x + dx, z + dz) && this.near[this.at(x + dx, z + dz)] === 255) { this.near[this.at(x + dx, z + dz)] = n + 1; q.push([x + dx, z + dz]); } }
    // where no way leads through a mass it makes one: a squeeze
    for (let i = 0; i < N; i++) if (this.near[i] <= 1 && this.mass[i] && !this.keep[i]) { this.mass[i] = 0; this.cap[i] = 2.8; }
  }

  // the plates keep their level; broad stairs join them
  settle() {
    const { mask, stairs } = layStairs(this.h, (i) => !this.mass[i] && !this.keep[i] && !this.vista?.[i], (k) => this.u(k, 1, 9402), 0.1);
    this.stairMask = mask; this.flights = stairs;
    // where the lane itself comes to a drop there is always a stair, as wide as the lane, let into the higher side
    const q = [];
    for (let i = 0; i < N; i++) if (this.near[i] <= 1) q.push(i);
    // (where the lane turns is a level landing, so that every flight is straight)
    const turn = new Map();
    this.way.forEach(([x, z], k) => { const p = this.way[k - 1], n = this.way[k + 1]; if (p && n && (n[0] - x !== x - p[0] || n[1] - z !== z - p[1])) for (let c = -2; c < 2; c++) for (let a = -2; a < 2; a++) turn.set(this.at(x + a, z + c), [x, z]); });
    const lower = (o, y) => { if (this.mass[o] || this.keep[o] || this.near[o] > 1 || this.h[o] <= y + 0.01) return; this.h[o] = r1(y); mask[o] = 5; q.push(o); };
    // (never onto the lane one begins on: where waiting for a corner would carry a flight there, the flights within
    // so many metres of it are laid as they come)
    const hall = this.hall?.path ?? [], was = [this.h.slice(), mask.slice(), q.length], level = hall.map((i) => this.h[i]);
    for (const far of [0, 24, 40, Infinity]) {
    for (const i of q) for (const [dx, dz] of D4) {
      const o = i + dx + dz * SIZE;
      if (this.near[o] > 1 || this.mass[o] || this.h[o] <= this.h[i] + STEP + 0.01) continue;
      // (where it turns before the top of a flight it stays level, round the corner, and climbs in one piece beyond)
      const near = far && Math.hypot((o % SIZE) - HALF - this.hall.x, Math.floor(o / SIZE) - HALF - this.hall.z) < far;
      const rows = near ? 0 : Math.round((this.h[o] - this.h[i]) / STEP); let soon = false;
      for (let k = 0; k < rows && !soon; k++) { const b = o + (dx + dz * SIZE) * k; soon = turn.has(b) && this.h[b] > this.h[i] + STEP + 0.01; }
      const y = this.h[i] + (soon ? 0 : STEP), T = turn.get(o);
      if (T) { for (let c = -2; c < 2; c++) for (let a = -2; a < 2; a++) lower(this.at(T[0] + a, T[1] + c), y); } else lower(o, y);
    }
    if (hall.every((i, k) => this.h[i] === level[k]) || far === Infinity) return;
    this.h.set(was[0]); mask.set(was[1]); q.length = was[2];
    }
  }

  floor(i, f) { (this.floors.get(i) ?? this.floors.set(i, []).get(i)).push(f); if (this.spans) this.spans[i] = undefined; }

  // Would a way two metres wide that comes out on tile (x, z), going (dx, dz), have straight wall on both sides of it for `side` metres?
  inWall(x, z, dx, dz, side) {
    return Array.from({ length: 2 * side }, (_, n) => (n < side ? n - side : n - side + 2)).every((n) => { const a = x + (dz ? n : 0), c = z + (dx ? n : 0); return this.inside(a, c) && !this.mass[this.at(a, c)] && this.mass[this.at(a - dx, c - dz)]; });
  }

  // a chamber in the thick of a mass, with one narrow way in from open ground
  cutChambers() {
    this.doorways = new Set();   // the tiles of the ways into them
    const kept = (a, c) => { for (let q = 0; q < B; q++) for (let p = 0; p < B; p++) if (this.keep[this.at(a * B - HALF + p, c * B - HALF + q)]) return true; return false; };
    const seen = new Uint8Array(NB * NB), solid = (a, c) => a > 0 && c > 0 && a < NB - 1 && c < NB - 1 && D4.concat([[0, 0]]).every(([p, q]) => this.mass[this.at(a * B - HALF + 2 + p, c * B - HALF + 2 + q)] === 1) && !kept(a, c);
    for (let c = 1; c < NB - 1; c++) for (let a = 1; a < NB - 1; a++) {
      if (seen[c * NB + a] || !solid(a, c)) continue;
      let best = null;
      for (let d = 2; d <= 6; d++) for (let w = 2; w <= 6; w++) { let ok = true; for (let q = 0; q < d && ok; q++) for (let p = 0; p < w && ok; p++) ok = solid(a + p, c + q) && !seen[(c + q) * NB + a + p]; if (ok && w * d >= 6 && (!best || w * d > best.w * best.d)) best = { w, d }; }
      if (!best) continue;
      for (let q = 0; q < best.d; q++) for (let p = 0; p < best.w; p++) seen[(c + q) * NB + a + p] = 1;
      const x0 = a * B - HALF + 1, z0 = c * B - HALF + 1, x1 = x0 + best.w * B - 2, z1 = z0 + best.d * B - 2;   // two metres of mass left between any two, one at the face
      const doors = [];
      for (let t = 2; t < x1 - x0 - 3; t++) doors.push([x0 + t, z0 - 1, 0, -1], [x0 + t, z1, 0, 1]);
      for (let t = 2; t < z1 - z0 - 3; t++) doors.push([x0 - 1, z0 + t, -1, 0], [x1, z0 + t, 1, 0]);
      const fit = [];
      for (const [x, z, dx, dz] of doors) for (let k = 1; k < 7; k++) {
        const X = x + dx * k, Z = z + dz * k;
        if (!this.inside(X, Z) || !this.inside(X + (dz ? 1 : 0), Z + (dx ? 1 : 0))) break;
        const i = this.at(X, Z), j = this.at(X + (dz ? 1 : 0), Z + (dx ? 1 : 0));
        if (this.keep[i] || this.keep[j] || this.vista?.[i] || this.vista?.[j]) break;
        if (this.mass[i] || this.mass[j]) { if (this.mass[i] && this.mass[j]) continue; break; }
        if (Math.abs(this.h[i] - this.h[j]) < 0.01) fit.push({ x, z, dx, dz, k, y: this.h[i] });
        break;
      }
      if (!fit.length || this.u(a, c, 9601) > 0.2) continue;
      // (not in a corner, within or without: wall on either side of it, if there is such a place, and as long as will not be evened out)
      const n0 = Math.floor(this.u(a, c, 9602) * fit.length), from = [...fit.slice(n0), ...fit.slice(0, n0)], within = (q) => (q.dz ? Math.min(q.x - x0, x1 - 2 - q.x) : Math.min(q.z - z0, z1 - 2 - q.z)), set = (side) => from.find((q) => within(q) >= side && this.inWall(q.x + q.dx * q.k, q.z + q.dz * q.k, q.dx, q.dz, side)), D = set(BLOCK) ?? set(3) ?? set(2) ?? fit[n0], sink = this.u(a, c, 9603) < 0.45 ? 0.8 : 0, y = D.y, tall = r1(2.8 + 2.8 * this.u(a, c, 9604));
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const i = this.at(x, z), n = Math.min(x - x0, z - z0, x1 - 1 - x, z1 - 1 - z); this.mass[i] = 0; this.h[i] = r1(y - Math.min(sink, STEP * Math.max(0, n))); this.cap[i] = tall + (y - this.h[i]); }
      for (let k = 0; k < D.k; k++) for (let s = 0; s < 2; s++) { const i = this.at(D.x + D.dx * k + (D.dz ? s : 0), D.z + D.dz * k + (D.dx ? s : 0)); this.mass[i] = 0; this.h[i] = y; this.cap[i] = 2.4; this.doorways.add(i); }
      this.chambers.push({ x0, z0, x1, z1, y, sink, door: D });
    }
  }

  // One great sheet of water to a reach instead of many small pools. Causeways lead over it from every neck to the middle, and
  // they run together with the lane where they can
  sinkPools() {
    this.pool = new Uint8Array(N); this.rim = new Float32Array(N); this.walk = new Uint8Array(N);
    for (const i of this.vast?.tiles ?? []) { this.pool[i] = 1; this.rim[i] = this.vast.wl; }
    for (let i = 0; i < N; i++) if (this.near[i] <= 1) this.walk[i] = this.near[i] ? 1 : 2;
    for (const i of this.hall?.path ?? []) this.walk[i] = 2;
    // dry ground at the foot of each landmark, and a way round the first, which is a thick column
    for (const m of this.marks) { const w = m.n === 0 ? 5 : 3; for (let c = -w; c <= w; c++) for (let a = -w; a <= w; a++) this.walk[this.at(m.x + a, m.z + c)] = 2; }
    for (const n of this.necks) {
      const near = this.reaches.map((R, k) => [Math.hypot(R.x - n.x, R.z - n.z), k]).sort((a, b) => a[0] - b[0]).slice(0, 2);
      for (const [, k] of near) {
        const w = (k === 0 && this.hall) || this.foreign[this.at(Math.max(-HALF, Math.min(HALF - 1, Math.floor(this.reaches[k].x))), Math.max(-HALF, Math.min(HALF - 1, Math.floor(this.reaches[k].z))))] ? [] : this.route([n.x, n.z], [this.reaches[k].x, this.reaches[k].z]);
        for (let q = 0; q + 1 < w.length; q++) { const [ax, az] = w[q], [bx, bz] = w[q + 1]; for (let t = 0; t <= B; t++) for (let a = -2; a < 2; a++) for (let c = -2; c < 2; c++) { const i = this.at(ax + Math.sign(bx - ax) * t + a, az + Math.sign(bz - az) * t + c); this.walk[i] = Math.max(this.walk[i], a > -2 && a < 1 && c > -2 && c < 1 ? 2 : 1); } }
      }
    }
    const wall = this.fromWall(), ok = new Uint8Array(N);
    for (let i = 0; i < N; i++) {
      const R = this.reaches[this.own[i]];
      if (this.mass[i] || this.keep[i] || this.vista?.[i] || this.cap[i] === this.cap[i] || R.water === 'none' || (R.water !== 'wade' && this.walk[i] > (R.narrow ? 1 : 0)) || (R.water === 'basin' && wall[i] < 5)) continue;
      let flat = true;
      for (let c = -1; c <= 1 && flat; c++) for (let a = -1; a <= 1; a++) { const o = i + a + c * SIZE; if (!this.mass[o] && (Math.abs(this.h[o] - this.h[i]) > 0.01 || this.own[o] !== this.own[i])) { flat = false; break; } }
      if (flat) ok[i] = 1;
    }
    trimPools(ok, SIZE);
    // their edges as straight as the walls: what is no pool counts as the rock here, and a jog becomes deck
    const deck = ok.map((v) => 1 - v);
    for (let n = 0; n < 6; n++) {
      // between two pools one can walk: three metres of deck, or more
      for (const d of [1, SIZE]) for (let i = SIZE * 4; i < N - SIZE * 4; i++) if (deck[i] && !deck[i - d]) { let l = 1; while (l < 3 && deck[i + d * l]) l++; if (l < 3 && ![0, 1].some((q) => q < l && this.mass[i + d * q])) for (; l < 3; l++) deck[i + d * l] = 1; }
      combWalls(deck, SIZE, { fill: () => true, cut: () => false });
      // what cannot be evened out, as a slant with one step too long, goes with the block of 4 x 4 it is in: a pool may always be smaller
      const left = jogs(deck, SIZE).map((q) => q.i + SIDES(SIZE)[q.k]);
      if (!left.length) break;
      for (const o of left) { const x = (o % SIZE) & ~3, z = Math.floor(o / SIZE) & ~3; for (let c = 0; c < 4; c++) for (let a = 0; a < 4; a++) deck[(z + c) * SIZE + x + a] = 1; }
    }
    for (let i = 0; i < N; i++) if (deck[i]) ok[i] = 0;
    trimPools(ok, SIZE);
    const tiles = new Set(), seen = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      if (!ok[s] || seen[s]) continue;
      const list = [s]; seen[s] = 1;
      for (const v of list) for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (ok[o] && !seen[o] && this.own[o] === this.own[s]) { seen[o] = 1; list.push(o); } }
      if (list.length < 40) continue;   // no puddles
      const R = this.reaches[this.own[s]], deep = R.water === 'wade' ? STEP : R.deep;
      for (const i of list) { this.rim[i] = this.h[i]; this.pool[i] = 1; tiles.add(i); }
      for (const i of list) this.h[i] = r1(this.rim[i] - deep);
    }
    keepWays(this.h, tiles, this.rim, (i) => !this.mass[i]);
    layPoolSteps(this.h, tiles, this.rim, (i) => !this.mass[i], (k) => this.u(Math.round(k * 2), 2, 9704));
    this.strand();
  }

  // things out in the deep water that lead nowhere: a bare platform, or a flight that climbs out of it and ends at the ceiling
  strand() {
    this.reaches.forEach((R, k) => {
      if (!['sheet', 'basin'].includes(R.water) || R.deep < 1 || this.u(k, 1, 9341) > 0.6) return;
      const stair = this.u(k, 2, 9341) < 0.55, axis = this.u(k, 3, 9341) < 0.5 ? 0 : 1, rows = Math.round((R.tall + R.deep - 0.6) / STEP), long = stair ? rows : 4, wide = stair ? 3 : 4;
      let best = null;
      for (let t = 0; t < 160; t++) {
        const x = Math.round(R.x + (this.u(k, t, 9342) - 0.5) * 44), z = Math.round(R.z + (this.u(k, t, 9343) - 0.5) * 44), list = [];
        let ok = true;
        for (let p = -3; p < long + 3 && ok; p++) for (let s = -3; s < wide + 3 && ok; s++) { const X = x + (axis ? s : p), Z = z + (axis ? p : s), i = this.inside(X, Z) ? this.at(X, Z) : -1; ok = i >= 0 && this.pool[i] === 1 && this.own[i] === k && Math.abs(this.h[i] - R.y + R.deep) < 0.01; if (p >= 0 && p < long && s >= 0 && s < wide) list.push([i, p]); }
        if (ok) { best = list; break; }
      }
      if (!best) return;
      for (const [i, p] of best) { this.h[i] = stair ? r1(R.y - R.deep + STEP * (p + 1)) : R.y; if (stair) this.cap[i] = Math.max(0.5, r1(R.y + R.tall - this.h[i])); this.pool[i] = this.h[i] < R.y - 0.2 ? 1 : 0; }
      (this.strays ??= []).push({ x: (best[0][0] % SIZE) - HALF, z: Math.floor(best[0][0] / SIZE) - HALF, stair, axis });
    });
  }

  fromWall() {
    const d = new Uint8Array(N).fill(255), q = [];
    for (let i = 0; i < N; i++) if (this.mass[i]) { d[i] = 0; q.push(i); }
    for (const i of q) if (d[i] < 40) for (const [dx, dz] of D4) { const x = (i % SIZE) + dx, z = Math.floor(i / SIZE) + dz, o = z * SIZE + x; if (x >= 0 && z >= 0 && x < SIZE && z < SIZE && d[o] === 255) { d[o] = d[i] + 1; q.push(o); } }
    return d;
  }

  // every open piece of ground joins the rest: a passage is cut to it, or, when it is small, it is filled
  join() {
    this.cuts = [];
    // what both areas work out stays as it is; but rock further than three metres from the line is nobody's but ours, and may be
    // opened when there is no other way to a large piece
    const inland = (o) => { if (this.foreign[o]) return false; for (let c = -3; c <= 3; c++) for (let a = -3; a <= 3; a++) if (this.foreign[o + a + c * SIZE]) return false; return true; }, loosened = new Set(), tried = new Set();   // (tried: a cut that would have to be made again met what is held, and leads nowhere)
    const held = (o, loose) => this.keep[o] && !(loose && inland(o));
    const gated = (list) => this.gates.some((g) => list.includes(this.at(g.x, g.z)));   // (a way over the border is never walled up for being small)
    for (let round = 0; round < 400; round++) {
      const got = this.flood(), done = new Uint8Array(N);
      let piece = null;
      for (let s = 0; s < N && !piece; s++) {
        if (this.mass[s] || got[s] || done[s] || this.pool[s]) continue;
        const list = [s]; done[s] = 1;
        for (const v of list) for (const [dx, dz] of D4) { const x = (v % SIZE) + dx, z = Math.floor(v / SIZE) + dz, o = z * SIZE + x; if (!this.mass[o] && !got[o] && !done[o] && Math.abs(this.h[o] - this.h[v]) < STEP + 0.01) { done[o] = 1; list.push(o); } }
        if (list.length < 50 && !gated(list)) { if (list.every((v) => D4.every(([dx, dz]) => this.mass[v + dx + dz * SIZE] || done[v + dx + dz * SIZE]))) for (const v of list) this.mass[v] = 1; continue; }
        piece = list;
      }
      if (!piece) return;
      // the nearest reached ground, as the crow flies, then a passage two metres wide, stepping as it goes
      let best = null;
      // (a large piece looks further, and may cross a basin on a causeway)
      for (const [reach, loose] of piece.length > 300 || gated(piece) ? [[60], [200], [60, true]] : [[60]]) if (!best && !(loose && loosened.has(piece[0]))) for (let k = 0; k < piece.length; k += reach > 60 ? 3 : 5) { const v = piece[k], x = v % SIZE, z = Math.floor(v / SIZE); for (const [dx, dz] of D4) for (let n = 1; n < reach; n++) { const X = x + dx * n, Z = z + dz * n, o = Z * SIZE + X; if (X < 4 || Z < 4 || X >= SIZE - 5 || Z >= SIZE - 5 || held(o, loose) || this.vista?.[o] || (this.pool[o] && !this.mass[o] && reach < 100)) break; if (got[o] && !this.pool[o]) { const need = Math.ceil(Math.abs(this.h[o] - this.h[v]) / STEP - 0.01), c = n + Math.max(0, need - n) * 40; if ((!best || c < best.c) && !tried.has(`${[v, dx, dz, n]}`)) best = { c, x, z, dx, dz, n, a: this.h[v], b: this.h[o], need, loose }; break; } } }
      if (!best) {
        // (never the larger part for the sake of the smaller: then one comes in by another gate)
        const gate = piece.length > got.reduce((n, v) => n + v, 0) && this.gates.find((g) => { const o = this.at(g.x, g.z); return done[o] && piece.includes(o); });
        if (gate) { for (let v = 0; v < N; v++) if (got[v]) this.mass[v] = 1; this.from = gate; this.start = [gate.x, gate.z]; } else for (const v of piece) this.mass[v] = 1;
        continue;
      }
      tried.add(`${[best.z * SIZE + best.x, best.dx, best.dz, best.n]}`);
      if (best.loose) loosened.add(piece[0]);
      // where the drop is longer than the way, the steps run back into the higher side
      this.cuts.push([best.x - HALF, best.z - HALF, best.dx, best.dz, best.n, best.a, best.b, piece.length]);
      const { x, z, dx, dz, n, a, b, need } = best, back = Math.max(0, need - n) + 1, hi = a > b;
      for (let k = hi ? -back : 0; k <= n + (hi ? 0 : back); k++) for (let s = 0; s < 2; s++) {
        const X = x + dx * k + (dz ? s : 0), Z = z + dz * k + (dx ? s : 0), o = Z * SIZE + X;
        if (X < 4 || Z < 4 || X >= SIZE - 4 || Z >= SIZE - 4) continue;
        if (held(o, best.loose)) continue;
        const y = hi ? Math.min(a, b + STEP * Math.max(0, n - k)) : Math.min(b, a + STEP * Math.max(0, k)), was = this.mass[o];
        if (was) { this.mass[o] = 0; this.cap[o] = 2.6; this.h[o] = r1(y); } else if (hi ? k <= n : k >= 0) { this.h[o] = r1(y); this.pool[o] = 0; }
      }
    }
  }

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

  // floors nobody can get to are taken away again
  prune() {
    const got = this.reach(false);
    let gone = 0;
    for (const [i, list] of this.floors) {
      const spans = this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF);
      const keep = list.filter((f) => spans.some((q, n) => Math.abs(q.lo - f.y) < 0.01 && got[i] >>> n & 1));
      gone += list.length - keep.length;
      if (keep.length) this.floors.set(i, keep); else this.floors.delete(i);
    }
    this.pruned = gone;
    this.spans = new Array(N);   // from here on nothing moves
  }

  // One ceiling to one space: the open tiles of one reach whose air runs together. It is only ever brought down, so no way
  // is lost: to the lowest of theirs, at least 2.8 m over the highest floor and at most 5.2 m over the lowest water or floor.
  // What rises higher is left to the shafts and to where a land looks out. Necks, sills, flights and what hangs low stay as they are
  levelCeilings() {
    for (const i of this.lids?.keys() ?? []) this.spans[i] = undefined;
    this.lids = new Map();   // tile -> [[floor height, ceiling]]
    const shaft = new Uint8Array(N);
    for (const q of this.shafts) for (let z = q.z; z < q.z + q.w; z++) for (let x = q.x; x < q.x + q.w; x++) if (this.inside(x, z)) shaft[this.at(x, z)] = 1;
    const own = (k) => (k === 0 ? this.own : this.lands[k - 4].own), surface = (s) => (s.wl > s.lo ? s.wl : s.lo);
    const open = (i, k) => {
      if (shaft[i] || this.vista?.[i] || this.foreign[i] || (k === 0 && (this.atrium?.[i] || this.cap[i] === this.cap[i]))) return null;
      return this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF).find((s) => s.k === k && s.hi - s.lo >= HEAD) ?? null;
    };
    for (const k of [0, ...this.lands.map((L) => 4 + L.n)]) {
      const of = own(k), seen = new Uint8Array(N);
      for (let first = 0; first < N; first++) {
        if (seen[first]) continue;
        const start = open(first, k);
        if (!start) continue;
        const list = [[first, start]]; seen[first] = 1;
        let floor = -Infinity, water = Infinity;
        for (const [i, s] of list) {
          floor = Math.max(floor, s.lo); water = Math.min(water, surface(s));
          for (const [dx, dz] of D4) {
            const x = (i % SIZE) - HALF + dx, z = Math.floor(i / SIZE) - HALF + dz;
            if (!this.inside(x, z)) continue;
            // (a floor one steps to, whosever it is, keeps its headroom too)
            for (const t of this.column(x, z)) if (t.lo - s.lo <= STEP_UP + 0.01 && s.lo - t.lo <= STEP_DOWN + 0.01 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD) floor = Math.max(floor, t.lo);
            const o = this.at(x, z);
            if (seen[o] || of[o] !== of[i]) continue;
            const t = open(o, k);
            if (t && Math.min(s.hi, t.hi) - Math.max(surface(s), surface(t)) >= 1.5) { seen[o] = 1; list.push([o, t]); }
          }
        }
        const least = floor + 2.8;
        let top = water + 5.2;
        for (const [, s] of list) if (s.hi >= least) top = Math.min(top, s.hi);
        top = r1(Math.max(least, top));
        for (const [i, s] of list) if (s.hi > top + 0.05) { (this.lids.get(i) ?? this.lids.set(i, []).get(i)).push([s.lo, top]); this.spans[i] = undefined; }
      }
    }
  }

  // -> asks of some floors [{ x, z, s }]: are they the only way between two of the places they lead to?
  needs() {
    const steps = (s, t) => t.lo - s.lo <= STEP_UP + 1e-3 && s.lo - t.lo <= STEP_DOWN + 1e-3 && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD;
    const stamp = new Uint32Array(N);
    let asks = 0;
    return (run, far = 6000) => {
      const id = (x, z, y) => this.at(x, z) * 1024 + Math.round((y + 40) * 10) % 1024, inRun = new Set(run.map((o) => id(o.x, o.z, o.s.lo))), exits = new Map();
      for (const o of run) for (const [dx, dz] of D4) for (const t of this.column(o.x + dx, o.z + dz)) if (steps(o.s, t) && !inRun.has(id(o.x + dx, o.z + dz, t.lo))) exits.set(id(o.x + dx, o.z + dz, t.lo), [o.x + dx, o.z + dz, t]);
      if (exits.size < 2) return false;
      // (a tile's spans it has been to: 8 bits under the number of the asking)
      asks++;
      const been = (i, n) => { const v = stamp[i] >>> 8 === asks ? stamp[i] : asks * 256; if (v >>> n & 1) return true; stamp[i] = v | 1 << n; return false; };
      for (const o of run) this.column(o.x, o.z).forEach((t, n) => { if (inRun.has(id(o.x, o.z, t.lo))) been(this.at(o.x, o.z), n); });
      const [first, ...rest] = exits.keys(), left = new Set(rest), [X, Z, S] = exits.get(first), q = [this.at(X, Z)], air = [S];
      been(q[0], this.column(X, Z).indexOf(S));
      for (let n = 0; n < q.length && left.size && n < far; n++) {
        const i = q[n], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, a = air[n];
        for (let k = 0; k < 4; k++) {
          const c = this.column(x + D4[k][0], z + D4[k][1]);
          for (let m = 0; m < c.length; m++) {
            if (!steps(a, c[m]) || been(i + NEXT[k], m)) continue;
            left.delete(id(x + D4[k][0], z + D4[k][1], c[m].lo)); q.push(i + NEXT[k]); air.push(c[m]);
          }
        }
      }
      return left.size > 0;
    };
  }

  // is it the steps of a flight that lie over span s, a slab above it? That air is no nook and no jog in a wall, though its ceiling
  // comes down step by step: shut, it would stand as a block under half a flight, and the slant of its underside would break off
  underFlight(x, z, s) { return this.column(x, z).some((t) => t.k === 3 && t.lo > s.lo && t.lo - s.hi < SLAB + 0.05); }

  // The last word on walls: at the height of the eye over every floor the outline of what is solid has no small jogs
  // (js/field-comb.js), whichever part of the making left them. It never fills what is the only way somewhere
  // -> the tiles that were changed
  evenWalls(least = 3, slots = least > 3) {
    const all = [];
    const needed = this.needs(), heights = new Map(), hall = this.byHall(), { vista, agreed, foreign } = this;
    this.filled ??= new Map(); this.evened = 0;
    for (let i = 0; i < N; i++) for (const s of this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) if (s.k !== 3 && s.hi - s.lo >= HEAD) heights.set(s.lo, (heights.get(s.lo) ?? 0) + 1);
    const own = (i) => { const x = i % SIZE, z = Math.floor(i / SIZE); return x > 5 && z > 5 && x < SIZE - 6 && z < SIZE - 6 && !vista?.[i] && !agreed?.[i] && [0, 1, -1, SIZE, -SIZE].every((d) => !foreign[i + d]); };
    // a plan of the rock at the height of the eye for each floor, kept up to date as tiles are filled and cut. What is changed on one
    // floor may leave a jog on another: those are looked at once more, about the places in question
    const ys = [...heights].filter((e) => e[1] >= 8).map((e) => e[0]).sort((a, b) => a - b), plans = ys.map((y) => ({ y, solid: new Uint8Array(N).fill(1), near: null }));
    const look = (i, tell) => { const c = this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF); for (const q of plans) { let v = 1; for (const s of c) if (s.lo < q.y + 1.5 && s.hi > q.y + 1.5) { v = 0; break; } if (tell && q.solid[i] !== v) q.next.push(i); q.solid[i] = v; } };
    for (let i = 0; i < N; i++) look(i, false);
    for (let round = 0; round < (least > 3 ? 1 : 3); round++) { for (const q of plans) { q.near = round ? q.next : null; q.next = []; }
     for (const plan of plans) {
      const { y, solid, near } = plan, eye = y + 1.5, at = (i) => this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF).find((s) => s.lo < eye && s.hi > eye), moved = [];
      if (near && !near.length) continue;
      const fill = (i) => {
        const s = at(i);
        if (!s || !own(i) || s.k === 3 || this.underFlight((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF, s) || Math.abs(s.lo - y) > 1.7 || this.marks.some((m) => Math.hypot((i % SIZE) - HALF - m.x, Math.floor(i / SIZE) - HALF - m.z) < 10)) return false;
        return true;
      };
      let deck = null;   // the floor the tiles that were asked for last are to carry
      // Would a wall there stand right beside the door of a chamber, so that one comes out of it in a corner?
      const beset = (list) => list.some((i) => [1, -1, SIZE, -SIZE].some((d) => !solid[i + d] && !list.includes(i + d) && (Math.abs(d) === 1 ? [SIZE, -SIZE] : [1, -1]).some((e) => solid[i + e] && !solid[i + d + e] && this.doorways.has(i + d + e) && !this.doorways.has(i + d))));
      const may = (list) => {
        if (least > 3 && beset(list)) return false;
        // What is filled is solid up to its ceiling. Where the wall beside it is only a cliff, with a floor on top, it would stand up over
        // that floor: there it is filled up to the floor's height only, and the floor above gets the straight edge
        const tiles = new Set(list), top = Math.max(...list.map((i) => at(i).hi)), over = [];
        let from = -1;
        for (const i of list) for (const d of [1, -1, SIZE, -SIZE]) if (!tiles.has(i + d) && solid[i + d]) for (const t of this.column(((i + d) % SIZE) - HALF, Math.floor((i + d) / SIZE) - HALF)) if (t.lo > eye && t.lo < top - 0.5) { over.push(t); from = i + d; }
        deck = null;
        if (over.length) {
          const t = over[0];
          if (least === 3 || over.some((q) => Math.abs(q.lo - t.lo) > 0.05 || q.k === 3 || q.wl > q.lo) || list.some((i) => at(i).hi - t.lo < 2.4)) return false;
          if (t.k < 4 && !(t.k === 0 && list.every((i) => at(i).k === 0 && this.mass[i] === 0 && !this.keep[i] && Math.abs(this.h[i] - at(i).lo) < 0.05))) return false;
          deck = { y: t.lo, k: t.k, own: t.k ? this.lands?.[t.k - 4]?.own[from] : this.own[from] };
        }
        if (needed(list.map((i) => ({ x: (i % SIZE) - HALF, z: Math.floor(i / SIZE) - HALF, s: at(i) })), least > 3 ? 1500 : 6000)) return false;   // (no way round close by: then it counts as needed)
        return true;
      };
      const keep = (list) => { for (const i of list) { const s = at(i); if (deck?.k === 0) { this.h[i] = deck.y; this.cap[i] = r1(s.hi - deck.y); this.pool[i] = 0; this.wl[i] = NaN; this.own[i] = deck.own; } else (this.filled.get(i) ?? this.filled.set(i, []).get(i)).push(s.lo); if (deck?.k) { this.floor(i, { y: deck.y, head: r1(s.hi - deck.y), k: deck.k, wl: NaN }); if (this.lands?.[deck.k - 4]) this.lands[deck.k - 4].own[i] = deck.own; } this.spans[i] = undefined; this.evened++; moved.push(i); } };
      // cut out of whole rock only, for a dry floor like the one beside it, and into nothing else
      const beside = (i) => [1, -1, SIZE, -SIZE].map((d) => (solid[i + d] ? null : at(i + d))).find((s) => s && s.k !== 3 && s.wl !== s.wl && Math.abs(s.lo - y) < 0.01);
      const cut = (i) => own(i) && !hall[i] && !this.shut?.has(i) && !this.keep[i];
      const mayCut = (list) => {
        const s = list.map(beside).find(Boolean);
        if (!s) return false;
        const free = new Set(list);
        // (nor where the ground, or another floor hidden in the rock, would swallow the new one)
        const clash = (i) => (s.k >= 3 && this.mass[i] !== 1 && Math.abs(this.h[i] - s.lo) < SLAB + 2) || (this.floors.get(i) ?? []).some((f) => Math.abs(f.y - s.lo) < SLAB + 2);
        return list.every((i) => !clash(i) && !this.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF).some((t) => t.lo < s.hi + 0.7 && t.hi > s.lo - 0.7) && [1, -1, SIZE, -SIZE].every((d) => free.has(i + d) || this.column(((i + d) % SIZE) - HALF, Math.floor((i + d) / SIZE) - HALF).every((t) => t.lo >= s.hi || t.hi <= s.lo || (t.k !== 3 && t.wl !== t.wl && Math.abs(t.lo - s.lo) < 0.01))));
      };
      const done = (i, from) => {
        const s = at(from);
        if (!s) return;
        if (s.k < 3 && this.mass[i] === 1 && !this.floors.has(i)) { this.mass[i] = 0; this.h[i] = s.lo; this.cap[i] = this.cap[from]; this.top[i] = this.top[from]; this.pool[i] = 0; this.wl[i] = NaN; this.own[i] = this.own[from]; } else { this.floor(i, { y: s.lo, head: r1(s.hi - s.lo), k: Math.max(4, s.k), wl: NaN }); const L = this.lands[s.k - 4]; if (L) L.own[i] = L.own[from]; }
        for (const [q, top] of this.lids?.get(from) ?? []) if (Math.abs(q - s.lo) < 0.05) (this.lids.get(i) ?? this.lids.set(i, []).get(i)).push([s.lo, top]);
        if (this.filled.has(i)) this.filled.set(i, this.filled.get(i).filter((q) => Math.abs(q - s.lo) > 0.05));
        this.spans[i] = undefined; this.evened++; moved.push(i);
      };
      // (before the outlines are gone over, which then even what this leaves)
      if (slots) for (const list of blindSlots(solid, SIZE)) { const r = !list.every(fill) ? 'not allowed' : !may(list) ? 'guard' : 'filled'; if (r === 'filled') { keep(list); for (const i of list) solid[i] = 1; } }
      const by = combWalls(solid, SIZE, { fill, cut, may, mayCut, keep, done, near, least });
      (this.evenings ??= []).push([least, y, by]);
      for (const i of moved) { look(i, true); all.push(i); }
     }
    }
    return all;
  }

  // No cracks a metre wide in corners and no such trenches between a floor and a wall. A crack is a floor shut in on two
  // facing sides, two tiles long or more: it is filled, or, where it is the only way somewhere, made two metres wide. A trench
  // is a drop seen from a floor beside it with floor or wall beyond: the floor is carried on over it. The ways through the
  // gates, which a neighbour works out too, and what touches a neighbour's ground are left alone
  // A small piece of ground that stands high over all about it and that no way leads up to is left over from cutting the land:
  // a block with a railing round its top. It becomes a pier up to the ceiling. (An island in a pool, a hand over the water, stays)
  fillStumps() {
    const got = this.reach(false), seen = new Set();
    this.stumps = 0;
    for (let z = -HALF + 4; z < HALF - 4; z++) for (let x = -HALF + 4; x < HALF - 4; x++) {
      const i = this.at(x, z), s = this.column(x, z)[0];
      if (!s || s.k !== 0 || got[i] & 1 || seen.has(i)) continue;
      const piece = [i]; let whole = true, least = 99;
      seen.add(i);
      for (const o of piece) {
        const X = (o % SIZE) - HALF, Z = Math.floor(o / SIZE) - HALF, t = this.column(X, Z)[0];
        if (Math.max(Math.abs(X), Math.abs(Z)) > HALF - 6 || this.foreign[o] || this.agreed?.[o] || this.keep[o] || this.vista?.[o] || this.sill?.has(o) || t.wl > t.lo) whole = false;
        for (const [dx, dz] of D4) {
          const e = this.at(X + dx, Z + dz), col = this.column(X + dx, Z + dz), n = col.findIndex((u) => Math.abs(u.lo - t.lo) < 0.75 && Math.min(u.hi, t.hi) - Math.max(u.lo, t.lo) > 0.9);
          if (n < 0) { const u = col.find((q) => q.lo < t.lo && q.hi > t.lo + 1); if (u) least = Math.min(least, t.lo - (u.wl > u.lo ? u.wl : u.lo)); } else if (n > 0 || got[e] & 1) whole = false; else if (!seen.has(e)) { seen.add(e); piece.push(e); }
        }
      }
      if (!whole || piece.length > 90 || least < 0.6 || least === 99) continue;
      for (const o of piece) { (this.filled.get(o) ?? this.filled.set(o, []).get(o)).push(this.column((o % SIZE) - HALF, Math.floor(o / SIZE) - HALF)[0].lo); this.spans[o] = undefined; }
      this.stumps++;
    }
  }

  // near: only about these tiles. -> the tiles it changed, with those round them
  fillSlits(near) {
    const lately = new Set();
    this.filled ??= new Map();   // tile -> floor heights whose air is solid after all
    const down = STEP_DOWN + 1e-3, up = STEP_UP + 1e-3;
    const steps = (s, t) => t.lo - s.lo <= up && s.lo - t.lo <= down && Math.min(s.hi, t.hi) - Math.max(s.lo, t.lo) >= HEAD;
    const beside = (x, z, y) => {
      let is = 'wall';
      for (const t of this.column(x, z)) if (t.hi >= y + 1) { if (t.lo - y <= up && y - t.lo <= down) return 'floor'; if (t.lo < y - down) is = 'drop'; }
      return is;
    };
    // (not a neighbour's, not what both work out, and nothing that touches a neighbour's)
    const open = new Uint8Array(N), { vista, agreed, foreign } = this;
    for (let z = 4 - HALF; z < HALF - 4; z++) for (let x = 4 - HALF; x < HALF - 4; x++) { const i = this.at(x, z); open[i] = vista?.[i] || agreed?.[i] || foreign[i] || foreign[i + 1] || foreign[i - 1] || foreign[i + SIZE] || foreign[i - SIZE] ? 0 : 1; }
    const mine = (x, z) => open[this.at(x, z)] === 1;
    // what is one tile of a slit at (x, z): { kind, x, z, y, axis, s } (s: the floor in the crack, or the floor beside the trench)
    const items = (x, z) => {
      const out = [];
      for (const s of this.column(x, z)) {
        if (s.hi - s.lo < HEAD || s.k === 3) continue;
        for (let k = 0; k < 4; k += 2) { const dx = D4[k][0], dz = D4[k][1]; if (beside(x + dx, z + dz, s.lo) === 'wall' && beside(x - dx, z - dz, s.lo) === 'wall') out.push({ kind: 'crack', x, z, y: s.lo, axis: dx ? 0 : 1, s }); }
      }
      // (no trench without a way down)
      if (this.column(x, z).length) for (const [dx, dz] of D4) for (const t of this.column(x + dx, z + dz)) if (t.hi - t.lo >= HEAD && t.k !== 3 && beside(x, z, t.lo) === 'drop' && beside(x - dx, z - dz, t.lo) !== 'drop') out.push({ kind: 'trench', x, z, y: t.lo, axis: dx ? 0 : 1, s: t });
      return out;
    };
    const runOf = (first) => {
      const run = [first], seen = new Set([this.at(first.x, first.z)]);
      for (const a of run) for (const e of [-1, 1]) {
        const x = a.x + (a.axis ? e : 0), z = a.z + (a.axis ? 0 : e);
        if (!this.inside(x, z) || seen.has(this.at(x, z))) continue;
        const b = items(x, z).find((o) => o.kind === a.kind && o.axis === a.axis && Math.abs(o.y - a.y) <= STEP + 0.01);
        if (b) { seen.add(this.at(x, z)); run.push(b); }
      }
      return run;
    };
    const needed = this.needs();
    let changed = new Set();
    const touch = (x, z) => { const i = this.at(x, z); this.spans[i] = undefined; changed.add(i); lately.add(i); };
    // would a floor at y with water at wl (NaN: dry) at (x, z) leave water standing beside lower open air?
    const spills = (x, z, y, hi, wl) => D4.some(([dx, dz]) => this.column(x + dx, z + dz).some((t) => {
      if (Math.min(t.hi, hi) - Math.max(t.lo, y) <= 0) return false;
      const here = wl > y + 0.02, there = t.wl > t.lo + 0.02;
      return here && there ? Math.abs(wl - t.wl) > 0.02 : here ? t.lo < wl - 0.02 : there && y < t.wl - 0.02;
    }));
    // a second metre beside one tile of a passage, out of rock or out of a higher floor: true if it is there now
    const widen = (o, e) => {
      const x = o.x + (o.axis ? 0 : e), z = o.z + (o.axis ? e : 0), s = o.s;
      if (!mine(x, z)) return false;
      const i = this.at(x, z), from = this.at(o.x, o.z), there = () => this.column(x, z).some((t) => steps(s, t));
      if (there()) return true;
      if (spills(x, z, s.lo, s.hi, s.wl)) return false;
      const above = this.floors.get(i) ?? [];
      // a floor that is dug away is gone: never the foot or the head of a flight, nor the only way somewhere
      const kept = (y) => { const t = this.column(x, z).find((q) => Math.abs(q.lo - y) < 0.05 && q.hi - q.lo >= HEAD); return t !== undefined && (D4.some(([dx, dz]) => this.column(x + dx, z + dz).some((q) => q.k === 3 && steps(t, q))) || needed([{ x, z, s: t }])); };
      if (s.k < 3 && this.mass[i] !== 1 && this.h[i] > s.lo + up && kept(this.h[i])) return false;
      if (s.k < 3 && (this.mass[i] === 1 || this.h[i] > s.lo + up) && above.every((f) => f.y - SLAB - s.lo >= HEAD)) {
        this.mass[i] = 0; this.h[i] = s.lo; this.cap[i] = this.cap[from]; this.top[i] = this.top[from]; this.pool[i] = this.pool[from]; this.wl[i] = s.wl;
      } else {
        // out of rock or air, or an upper floor that stands higher comes down; air under it keeps its headroom
        const deck = above.find((f) => f.y > s.lo + up && f.y <= s.lo + 2.05), col = this.column(x, z);
        if (!col.every((t) => t.lo >= s.hi || (deck && Math.abs(t.lo - deck.y) < 0.05) || (t.lo < s.lo && s.lo - SLAB - t.lo >= HEAD))) return false;
        if (deck && kept(deck.y)) return false;
        if (deck) { deck.head = r1(deck.head + deck.y - s.lo); deck.y = s.lo; deck.wl = s.wl; this.spans[i] = undefined; }
        else this.floor(i, { y: s.lo, head: r1(s.hi - s.lo), k: s.k, wl: s.wl });
      }
      touch(x, z);
      return there();
    };
    // the floor at o.y carried on over a trench
    const cover = (o) => {
      const { x, z, y } = o, i = this.at(x, z), under = this.column(x, z).filter((t) => t.lo < y - down && t.hi >= y + 1)[0];
      if (!under || under.k === 3 || spills(x, z, y, under.hi, NaN)) return;   // a flight stays as it is
      if (under.lo > y - SLAB - 2.3) {   // no room left under a floor: what is under comes up
        if (under.hi - under.lo >= HEAD && needed([{ x, z, s: under }])) return;
        const ground = this.mass[i] !== 1 && this.mass[i] !== 2 && Math.abs(under.lo - this.h[i]) < 0.05, f = this.floors.get(i)?.find((q) => Math.abs(q.y - under.lo) < 0.05);
        if (ground) { if (this.cap[i] === this.cap[i]) this.cap[i] = Math.max(2.4, this.cap[i] - (y - this.h[i])); this.h[i] = y; this.wl[i] = NaN; this.pool[i] = 0; this.top[i] = Math.max(this.top[i], y + 2.8); }
        else if (f) { f.head = r1(Math.max(2.4, f.y + f.head - y)); f.y = y; f.wl = NaN; }
        else return;
      } else this.floor(i, { y, head: r1(Math.max(2.4, under.hi - y)), k: o.s.k >= 4 ? o.s.k : 3, wl: NaN });
      touch(x, z);
    };

    const round = (set) => { const out = new Set(); for (const i of set) for (let c = -2; c <= 2; c++) for (let a = -2; a <= 2; a++) out.add(i + a + c * SIZE); return out; };
    const all = near ? [...near].sort((a, b) => a - b) : Array.from({ length: N }, (_, i) => i);
    let todo = new Set(all);
    for (let pass = 0; pass < 6 && todo.size; pass++) {
      changed = new Set();
      const seen = new Set();
      for (const i of todo) {
        const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
        if (!mine(x, z)) continue;
        for (const first of items(x, z)) {
          const name = `${first.kind},${first.axis},${i},${Math.round(first.y * 10)}`;
          // (asked again: an earlier one of this tile may have changed it)
          if (seen.has(name) || !items(x, z).some((o) => o.kind === first.kind && o.axis === first.axis && Math.abs(o.y - first.y) < 0.05)) continue;
          const run = runOf(first);
          for (const o of run) seen.add(`${o.kind},${o.axis},${this.at(o.x, o.z)},${Math.round(o.y * 10)}`);
          const free = run.filter((o) => mine(o.x, o.z));
          if (run.length < 2 || !free.length) continue;
          if (first.kind === 'trench') { for (const o of free) cover(o); continue; }
          if (!needed(free)) { for (const o of free) { const k = this.at(o.x, o.z); (this.filled.get(k) ?? this.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); } continue; }
          // the side on which more of it can be widened
          const room = (e) => free.filter((o) => { const X = o.x + (o.axis ? 0 : e), Z = o.z + (o.axis ? e : 0); return mine(X, Z) && this.mass[this.at(X, Z)] === 1; }).length, e = room(1) >= room(-1) ? 1 : -1;
          for (const o of free) if (!widen(o, e)) widen(o, -e);
        }
      }
      todo = round(changed);
    }
    // A way does not go on through a gap of a metre in its corner: beside the one tile one gets across by, a second is opened. At a
    // border, where the way through is somewhere else and broad, the gap is shut
    const meets = (a, b) => Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) > 0.3;
    for (const i of all) {
      const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
      if ((this.mass[i] === 1 && !this.floors.has(i)) || Math.max(Math.abs(x + 0.5), Math.abs(z + 0.5)) > HALF - 5) continue;
      for (const [dx, dz] of D4) for (const s of this.column(x, z).slice()) {
        if (s.hi - s.lo < HEAD || s.k === 3 || s.k === 2) continue;
        const X = x + dx, Z = z + dz, t = this.column(X, Z).find((q) => q.k !== 3 && q.k !== 2 && steps(s, q));
        if (!t) continue;
        const across = (e) => this.column(x + dz * e, z + dx * e).some((a) => Math.abs(a.lo - s.lo) <= 0.85 && this.column(X + dz * e, Z + dx * e).some((b) => steps(a, b)));
        if (across(1) || across(-1)) continue;
        if (this.foreign[i] !== this.foreign[this.at(X, Z)]) {
          // (on both sides of the line: where the neighbour sees the gap too, it does the same)
          const both = [{ x, z, s }, { x: X, z: Z, s: t }];
          if (!needed(both, 90000)) { for (const o of both) { const k = this.at(o.x, o.z); (this.filled.get(k) ?? this.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); } this.gaps = (this.gaps ?? 0) + 1; }
          continue;
        }
        for (const e of [1, -1]) {
          const a = X + dz * e, c = Z + dx * e;
          // (nothing is there at this height, beside it one stands on this side already, and it breaks into nothing else)
          if (!mine(a, c) || this.column(a, c).some((q) => meets(q, t)) || !this.column(x + dz * e, z + dx * e).some((q) => steps(s, q)) || !D4.every(([m, n]) => this.column(a + m, c + n).every((q) => !meets(q, t) || steps(t, q)))) continue;
          if (widen({ x: X, z: Z, axis: dx ? 1 : 0, s: t }, e)) { this.eased = (this.eased ?? 0) + 1; break; }
        }
      }
    }
    // A pit or a puddle of a few metres that one cannot step out of is no pool: the floor beside it runs on over it, and where
    // there is none it is solid
    const id = (x, z, s) => this.at(x, z) * 1024 + Math.round((s.lo + 40) * 10) % 1024, asked = new Set();
    for (const i of all) {
      const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
      if ((this.mass[i] === 1 && !this.floors.has(i)) || !mine(x, z)) continue;
      for (const s of this.column(x, z).slice()) {
        if (s.k === 2 || asked.has(id(x, z, s))) continue;
        const run = [{ x, z, s }], own = new Set([id(x, z, s)]), rims = [];
        let ok = true;
        for (const o of run) {
          if (run.length > 8 || !mine(o.x, o.z) || o.s.k === 3) { ok = false; break; }
          for (const [dx, dz] of D4) for (const t of this.column(o.x + dx, o.z + dz)) {
            if (own.has(id(o.x + dx, o.z + dz, t)) || Math.min(t.hi, o.s.hi) - Math.max(t.lo, o.s.lo) < 0.3) continue;
            if (Math.abs(t.lo - o.s.lo) <= up) { own.add(id(o.x + dx, o.z + dz, t)); run.push({ x: o.x + dx, z: o.z + dz, s: t }); } else if (t.lo > o.s.lo) rims.push(t); else ok = false;   // (a ledge over something lower)
          }
        }
        for (const k of own) asked.add(k);
        if (!ok || run.length > 8 || run.some((o) => this.at(o.x, o.z) === this.at(...this.start))) continue;
        const rim = rims.filter((t) => t.hi - t.lo >= HEAD && t.k !== 3).sort((a, b) => a.lo - b.lo)[0];
        this.pits = (this.pits ?? 0) + run.length;
        for (const o of run) if (rim && o.s.hi - rim.lo >= HEAD) cover({ x: o.x, z: o.z, y: rim.lo, s: rim }); else if (!rims.length) { const k = this.at(o.x, o.z); (this.filled.get(k) ?? this.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); }
      }
    }
    // A recess of a few metres with a ceiling of its own, lower than what it opens to, leads nowhere: what is left of a way that was
    // cut off. It is solid
    const tried = new Set(), key = (x, z, s) => this.at(x, z) * 1024 + Math.round((s.lo + 40) * 10) % 1024;
    for (const i of all) {
      const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
      if (this.mass[i] === 1 && !this.floors.has(i)) continue;
      if (!mine(x, z)) continue;
      for (const s of this.column(x, z)) {
        if (s.hi - s.lo < HEAD || s.k === 3 || s.k === 2 || tried.has(key(x, z, s))) continue;
        const run = [{ x, z, s }], own = new Set([key(x, z, s)]);
        let ok = true, opens = 0;
        for (const o of run) {
          if (run.length > 10 || this.underFlight(o.x, o.z, o.s)) { ok = false; break; }
          for (const [dx, dz] of D4) {
            const X = o.x + dx, Z = o.z + dz;
            for (const t of this.column(X, Z)) {
              if (own.has(key(X, Z, t)) || t.hi <= o.s.lo + 0.05 || t.lo >= o.s.hi - 0.05) continue;
              if (steps(o.s, t) && Math.abs(t.hi - s.hi) < 0.02) { own.add(key(X, Z, t)); if (!mine(X, Z)) ok = false; run.push({ x: X, z: Z, s: t }); } else if (steps(o.s, t) && t.hi > s.hi + 0.3) opens++; else ok = false;   // (over an edge, or to something lower still: not a mere recess)
            }
          }
        }
        for (const k of own) tried.add(k);
        if (!ok || run.length > 10 || !opens || needed(run) || run.some((o) => this.at(o.x, o.z) === this.at(...this.start))) continue;
        for (const o of run) { const k = this.at(o.x, o.z); (this.filled.get(k) ?? this.filled.set(k, []).get(k)).push(o.s.lo); touch(o.x, o.z); this.nooks = (this.nooks ?? 0) + 1; }
      }
    }
    return round(lately);
  }

  // each body of water has one level for the whole of it
  pourWater() {
    // below its lowest rim
    const seenPool = new Uint8Array(N);
    for (let s = 0; s < N; s++) {
      if (!this.pool[s] || seenPool[s]) continue;
      const list = [s]; seenPool[s] = 1;
      let rim = Infinity, wet = false;
      for (const v of list) { if (this.wl[v] === this.wl[v]) wet = true; for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (this.mass[o]) continue; if (!this.pool[o]) rim = Math.min(rim, this.h[o]); else if (!seenPool[o]) { seenPool[o] = 1; list.push(o); } } }
      if (wet || rim === Infinity) continue;
      const y = Math.round((rim - 0.12) * 100) / 100;
      for (const v of list) if (y > this.h[v] + 0.08) this.wl[v] = y;
    }
  }

  high(i) { const l = this.floors.get(i); return l ? Math.max(this.h[i], ...l.map((f) => f.y)) : undefined; }

  // one level ceiling to a reach, and high ones only over the landmarks
  raiseCeiling() {
    for (let i = 0; i < N; i++) {
      const R = this.reaches[this.own[i]], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, m = this.marks.find((q) => Math.abs(x - q.x) < 13 && Math.abs(z - q.z) < 13);
      this.top[i] = Math.max(m ? m.y + 19 : r1(R.y + R.tall), (this.pool[i] ? this.rim[i] : this.high(i) ?? this.h[i]) + 2.8);
    }
  }

  // The whole of a reach takes what its highest floor needs, on the ground and on the lands. After the lands and their
  // flights are laid: those are found by the heights as they were, and stay where they were. Necks and the landmarks are
  // left alone. Where one area meets another the gate gets a lintel of one height, the same in both
  evenTops() {
    const mark = (i) => { const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return this.marks.some((q) => Math.abs(x - q.x) < 13 && Math.abs(z - q.z) < 13); };
    const high = (R) => R.y + Math.min(5.2, R.tall), floor = (i) => (this.pool[i] ? this.rim[i] : this.h[i]);
    const need = this.reaches.map(high), alone = (i) => this.cap[i] === this.cap[i];
    for (let i = 0; i < N; i++) if (this.mass[i] !== 1 && !alone(i) && !mark(i)) need[this.own[i]] = Math.max(need[this.own[i]], floor(i) + 2.8);
    for (let i = 0; i < N; i++) if (!mark(i)) this.top[i] = Math.max(r1(alone(i) ? high(this.reaches[this.own[i]]) : need[this.own[i]]), floor(i) + 2.8);
    for (const i of this.vast?.tiles ?? []) this.top[i] = this.vast.top;
    for (const [i, y] of this.sill ?? []) if (this.mass[i] !== 1) { this.top[i] = y; this.cap[i] = r1(y - this.h[i]); }
    for (const L of this.lands) {
      const want = L.reaches.map(high), of = [];
      for (const [i, list] of this.floors) for (const f of list) if (f.k === 4 + L.n && !f.neck) { of.push([i, f]); want[L.own[i]] = Math.max(want[L.own[i]], f.y + 2.8); }
      for (const [i, f] of of) f.head = r1(Math.max(2.8, want[L.own[i]] - f.y));
    }
    this.spans = new Array(N);
  }

  // columns keep to one lattice across the whole world, so a grid begun in one region runs on into the next
  standColumns() {
    // the first landmark is a thick round core: the page draws it, here it is only solid
    const core = this.marks.find((m) => m.n === 0), foot = core && this.column(core.x, core.z)[0];
    if (foot) this.add({ x: core.x, z: core.z, r: 2.6, y0: foot.lo, y1: foot.hi, kind: 'core' });
    // so with the ring of columns of the third (none stands where one comes straight at it), and the posts of the door out
    for (const m of this.marks) {
      const s = this.column(m.x, m.z)[0];
      if (!s) continue;
      if (m.n === 1) { const { r, y } = funnelOf(s); this.add({ x: m.x, z: m.z, r, y0: y, y1: s.hi, kind: 'hung' }); }
      if (m.n === 2) {
        // the ring is turned until the main line goes between its columns; one that would still stand in the way is left out
        const near = this.line.filter((p) => Math.hypot(p.x + 0.5 - m.x, p.z + 0.5 - m.z) < 5.5);
        const clear = ([a, c]) => near.every((p) => Math.hypot(p.x + 0.5 - m.x - a, p.z + 0.5 - m.z - c) >= 0.26 + R);
        const rings = [0, 0.25, -0.25, 0.5].map((turn) => ringOf(turn).filter(clear));
        m.ring = rings.reduce((a, b) => (b.length > a.length ? b : a));
      }
      if (m.n === 2) for (const [a, c] of m.ring) this.add({ x: m.x + a, z: m.z + c, r: 0.26, y0: s.lo, y1: Math.min(s.hi, s.lo + 17), kind: 'mark' });
      if (m.n === 3) {
        const from = this.line[Math.max(0, this.line.length - 5)];
        m.across = Math.abs(from.x - m.x) >= Math.abs(from.z - m.z) ? 0 : 1;   // the door is gone through along x, or along z
        const posts = (across) => [-1.75, 1.75].map((q) => ({ x: m.x + 0.5 + (across ? q : 0), z: m.z + 0.5 + (across ? 0 : q), hx: 0.3, hz: 0.3, y0: s.lo, y1: s.lo + 4.2, kind: 'mark', gate: true }));
        const free = (list) => this.line.slice(-9).every((p) => list.every((c) => Math.abs(p.x + 0.5 - c.x) >= c.hx + R + 0.1 || Math.abs(p.z + 0.5 - c.z) >= c.hz + R + 0.1));   // (with room to spare, or one brushes against them)
        if (!free(posts(m.across)) && free(posts(1 - m.across))) m.across = 1 - m.across;
        if (free(posts(m.across))) for (const c of posts(m.across)) this.add(c);
      }
    }
    for (let z = -HALF + 5; z < HALF - 5; z++) for (let x = -HALF + 5; x < HALF - 5; x++) {
      const i = this.at(x, z);
      if (this.mass[i] || this.foreign[i] || this.keep[i]) continue;
      if (this.cap[i] === this.cap[i] || this.marks.some((m) => Math.hypot(x - m.x, z - m.z) < 12)) continue;
      for (const s of this.column(x, z)) {
        const R = s.k === 0 ? this.reaches[this.own[i]] : s.k >= 4 ? this.lands[s.k - 4].reaches[this.lands[s.k - 4].own[i]] : null;
        if (!R || !['round', 'square', 'funnel'].includes(R.motif) || s.hi - s.lo < 2.2 || s.far <= 2) continue;
        if (s.k === 0 && this.walk[i] && this.pool[i] === 0 && R.water !== 'none') continue;   // a causeway stays clear
        if (((x % R.gap) + R.gap) % R.gap !== 2 || ((z % R.gap) + R.gap) % R.gap !== 2) continue;
        // one floor under all of its foot, and one ceiling over all of its head
        if (![-1, 0, 1].every((q) => [-1, 0, 1].every((p) => this.column(x + p, z + q).some((t) => Math.abs(t.lo - s.lo) < 0.01 && Math.abs(t.hi - s.hi) < 0.01)))) continue;
        if (this.hall && Math.hypot(x - this.hall.lx, z - this.hall.lz) < 4) continue;   // (under the skylight there)
        this.add({ x: x + 0.5, z: z + 0.5, ...(R.motif === 'square' ? { hx: R.thick, hz: R.thick } : { r: R.thick + 0.05 }), y0: s.lo, y1: s.hi, kind: R.motif });
      }
    }
    // the arcades round the hall: piers four metres apart, a round arch from each to the next
    for (const S of this.vast?.sills ?? []) for (let s = S.from + ((S.to - S.from) % 4 >> 1); s < S.to; s += 4) {
      // (as high as the ceiling there really is)
      const top = Math.min(S.top, ...[0, 1, 2, 3, 4].map((k) => (s + k < S.to ? this.column(S.axis ? s + k : S.p, S.axis ? S.p : s + k).find((q) => Math.abs(q.lo - S.y) < 0.05)?.hi ?? S.top : S.top)));
      this.add({ x: S.axis ? s + 0.5 : S.p + 0.5, z: S.axis ? S.p + 0.5 : s + 0.5, hx: 0.45, hz: 0.45, y0: S.y, y1: top, kind: 'pier' });
      if (s + 4 < S.to) this.arches.push({ x: S.axis ? s + 2.5 : S.p + 0.5, z: S.axis ? S.p + 0.5 : s + 2.5, axis: S.axis, half: 1.55, thick: 0.45, y: S.y, top });
    }
    // one that stands in the only way through goes again
    const free = this.reach(false);
    for (let pass = 0; pass < 5; pass++) {
      const got = this.reach(), gone = new Set();
      for (const c of this.columns) {
        if (['core', 'pier', 'mark', 'hung'].includes(c.kind)) continue;
        const x = Math.floor(c.x), z = Math.floor(c.z);
        let on = false, off = false;
        for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const i = this.at(x + a, z + b), n = this.column(x + a, z + b).findIndex((q) => Math.abs(q.lo - c.y0) < 0.9); if (n < 0 || !(free[i] >>> n & 1) || this.blockedBy(x + a + 0.5, z + b + 0.5, c.y0)) continue; if (got[i] >>> n & 1) on = true; else off = true; }
        if (on && off) gone.add(c);
      }
      if (!gone.size) break;
      this.columns = this.columns.filter((c) => !gone.has(c));
      for (const [k, list] of this.by) if (list.some((c) => gone.has(c))) this.by.set(k, list.filter((c) => !gone.has(c)));
    }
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

  // windows in the faces of masses, lamps in ceilings, and the shafts of the landmarks
  light() {
    // no place that the main line crosses is a dim one
    for (const p of this.line) { const i = this.at(p.x, p.z), q = this.column(p.x, p.z).find((t) => Math.abs(t.lo - p.y) < 0.05), R = q?.k === 0 ? this.reaches[this.own[i]] : q?.k >= 4 ? this.lands[q.k - 4].reaches[this.lands[q.k - 4].own[i]] : null; if (R?.lamps === 'none') R.lamps = 'one'; }
    for (const m of this.marks) this.lamps.push({ kind: 'sky', x: m.x, z: m.z, r: 5, y: this.column(m.x, m.z).at(-1).hi, power: 1 });
    if (this.hall) { const { lx, lz } = this.hall, c = this.column(lx, lz)[0]; if (c) this.lamps.push({ kind: 'sky', x: lx, z: lz, r: 2.5, y: c.hi, power: 1 }); }   // what shines round the corner one sees first
    for (const p of this.hall ? [0, 11, 22] : []) { const H = this.hall, x = this.start[0] + (H.axis ? 0 : H.dir * p), z = this.start[1] + (H.axis ? H.dir * p : 0), c = this.column(x, z)[0]; if (c) this.lamps.push({ kind: 'panel', shape: 'round', x, z, r: 0.5, y: c.hi, power: 0.8 }); }   // and a row of lamps over the path
    const single = new Set();
    for (const [dx, dz] of D4) for (let c = -HALF + 4; c < HALF - 4; c++) {
      let run = [];
      const close = () => {
        if (run.length >= 5) {
          const [x, z, lo, t] = run[0], own = this.own[this.at(x, z)], Q = this.reaches[own], kind = Q.sun;
          // the sun stands in one quarter of the sky: a place has windows on one side only, one of the two that face it
          // (storeys of sashes look at each other across the place)
          const quarter = Math.floor(this.u(3, 3, 9972) * 4), side = Q.facing ?? (quarter + (this.u(own, 11, 9972) < 0.5 ? 0 : 1)) % 4, look = D4.findIndex(([a, b]) => a === dx && b === dz), to = [0, 2, 1, 3][side];
          if (kind && (look === to || (kind === 'sash' && look === (to ^ 1)))) {
            const w = this.wl[this.at(x, z)], y = r1(w === w ? Math.max(lo, w) : lo);
            const put = (at, y0, h, shape, wide = 0.9) => { if (y0 + h < t - 0.35) this.windows.push({ x: at[0], z: at[1], dx, dz, w: 1, y0, y1: y0 + h, shape, wide }); };
            const cells = run.slice(1, -1).filter(([a, c]) => (((dx ? c : a) % 4) + 4) % 4 === 1);
            if (kind === 'lone') { if (cells.length && !single.has(own)) { single.add(own); put(cells[cells.length >> 1], y + 0.6, 1.9, 'sash', 0.96); } } else for (const at of cells) {
              if (kind === 'capsule') { const h = Math.min(2.6, t - y - 1.1); if (h >= 1.5) put(at, y + 0.6, h, 'capsule', 0.84); if (t - y > 5.6) put(at, y + 4, 0.96, 'capsule', 0.96); }
              if (kind === 'round') put(at, y + 1.9, 0.96, 'capsule', 0.96);
              if (kind === 'sash') for (let up = y + 1.2; up < t - 1.7; up += 2.6) put(at, up, 1.35, 'sash');
            }
          }
        }
        run = [];
      };
      for (let s = -HALF + 4; s < HALF - 4; s++) {
        const x = dx ? c : s, z = dx ? s : c, i = this.at(x, z), o = this.at(x - dx, z - dz), S = !this.mass[i] && this.mass[o] === 1 && this.cap[i] !== this.cap[i] ? this.column(x, z)[0] : null;
        let deep = Boolean(S) && S.hi - S.lo >= 3.4;
        for (let k = 1; k <= 3 && deep; k++) deep = this.inside(x - dx * k, z - dz * k) && !this.keep[this.at(x - dx * k, z - dz * k)] && this.mass[this.at(x - dx * k, z - dz * k)] === 1 && this.column(x - dx * k, z - dz * k).every((q) => q.hi <= S.lo || q.lo >= S.hi);
        if (!deep || (run.length && (Math.abs(run[0][2] - S.lo) > 0.01 || Math.abs(run[0][3] - S.hi) > 0.01))) close();
        if (deep) run.push([x, z, S.lo, S.hi]);
      }
      close();
    }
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
    const all = this.wedged(x, z), thick = this.thick?.size && all.length && this.inside(x, z) ? this.thick.get(this.at(x, z)) : null;
    if (!thick) return all;
    if (all.thick) return all.thick;
    // (was: the ceiling before the landing where a flight turns was made thicker; the hollow that is only seen comes down here)
    const out = all.map((s) => { const t = thick.find((h) => Math.abs(h[s.ghost ? 0 : 1] - s.hi) < 0.05); return t ? { ...s, hi: t[1], was: t[0] } : s; }).filter((s) => s.hi - s.lo > 0.05);
    if (this.flat) all.thick = out;
    return out;
  }
  // column(), with the ceilings there were before those landings: by them the pictures and the furniture of an area are dealt, or one lower
  // ceiling would deal all of them anew
  // OLD GROUND, to be removed: nothing new reads it, and a file one works on is changed to column().
  before(x, z) { return this.thick?.has(this.at(x, z)) ? this.look(x, z).filter((s) => !s.ghost).map((s) => (s.was === undefined ? s : { ...s, hi: s.was })) : this.column(x, z); }
  wedged(x, z) {
    const c = this.column(x, z), u = c.length && this.inside(x, z) ? this.hollows?.get(this.at(x, z)) : null;
    if (!u || u.y - SLAB - u.lo < 0.3) return c;
    if (u.look) return u.look;
    const n = c.findIndex((t) => Math.abs(t.lo - u.y) < 0.05);
    if (n < 0 || (n && c[n - 1].hi > u.lo)) return c;
    const all = [...c.slice(0, n), { lo: u.lo, hi: r1(u.y - SLAB), wl: u.wl, k: 0, ghost: true }, ...c.slice(n)];
    if (this.flat) u.look = all;   // (while the world is made the column may still change)
    return all;
  }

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
      if (hi - c.y > 0.4 && !this.filled?.get(i)?.some((y) => Math.abs(y - c.y) < 0.05)) out.push({ lo: c.y, hi: r1(hi), wl: c.wl, k: c.k });
    });
    if (this.spans) this.spans[i] = out;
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
      if (s.hi - s.lo < HEAD || (limit && (d > this.stepUp + 1e-3 || -d > this.stepDown + 1e-3 || this.blockedBy(x, z, s.lo)))) continue;
      if (Math.abs(d) < bd) { bd = Math.abs(d); best = s; }
    }
    return best && { h: best.lo, wl: best.wl, up: false, dive: best.dive };
  }
  blockedAt(x, z, y) { return !this.column(Math.floor(x), Math.floor(z)).some((s) => Math.abs(s.lo - y) <= 1 && s.hi >= Math.max(y, s.lo) + BODY); }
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
