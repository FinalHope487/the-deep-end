// A continuous world grown from v1's regions (js/regions.js). There are no rooms and no storeys: one height field runs
// through everything, and v1's irregular regions only say what the ground near them is like (columns, pools, edges).
//   ground   broad level plates, much of them under water; clean drops between them and a few broad stairs
//   mass     some regions are solid. Passages, chambers and windows are cut out of them
//   lands    more such floors above (js/field-layers.js), broad and broken through, so that one looks up and down
//   water    lies where the land would hold it, each basin at its own height
//   lane     the main line: a stripe on the floor from the start past four landmarks, kept clear of mass
// Worked out once for a square of SIZE metres. Every column is a stack of spans of air { lo, hi, wl }, read by mesh, light
// and player alike. Pure data.
import { hash2, mulberry32 } from './rng.js';
import { Regions } from './regions.js';
import { SIZE, HALF, STEP, TERRACE, SLAB } from './field-size.js';
import { layLine } from './field-line.js';
import { layDistricts } from './field-districts.js';
import { layStairs, layPoolSteps, keepWays } from './field-plates.js';
import { raiseLands } from './field-layers.js';

export { SIZE, HALF, STEP, TERRACE, SLAB };
export const STEP_UP = 0.45, STEP_DOWN = 0.7, BODY = 1.75, HEAD = 1.9;
const CELL = 8, B = 4, NC = SIZE / CELL, NB = SIZE / B, N = SIZE * SIZE;
const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const R = 0.3;
const r1 = (v) => Math.round(v * 10) / 10;

export class Field {
  constructor(seed) {
    this.seed = seed >>> 0;
    this.stepUp = STEP_UP; this.stepDown = STEP_DOWN;
    this.regions = new Regions(this.seed, () => 0, () => false, '', { cleanTerrain: true, noScatterPillars: true });
    this.h = new Float32Array(N); this.top = new Float32Array(N); this.wl = new Float32Array(N).fill(NaN);
    this.mass = new Uint8Array(N);              // 1 solid to the ceiling, 2 a free-standing block
    this.massTop = new Float32Array(N).fill(NaN);
    this.cap = new Float32Array(N).fill(NaN);   // a ceiling of its own: passages, chambers, lintels
    this.lane = new Uint8Array(N); this.near = new Uint8Array(N).fill(255);   // metres to the lane, 255 far
    this.columns = []; this.windows = []; this.lamps = []; this.chambers = []; this.marks = [];
    this.floors = new Map();   // tile -> [{ y, head, k, wl }] over or under its ground; k 3 a stair or gallery, 4 and up the lands
    this.air = new Map();      // tile -> [[lo, hi]] rock taken out besides
    this.by = new Map(); this.spans = null;
    this.layMarks(); this.layGround(); this.layMass(); this.layLane(); this.settle(); this.cutChambers();
    this.sinkPools(); this.join(); this.pourWater(); this.raiseCeiling(); this.layEdges(); this.spans = new Array(N); raiseLands(this); this.prune(); layLine(this); this.standColumns(); this.light();
  }

  // a finished world as plain data, to hand from a worker to the page (and to another worker), and back
  pack() { const o = { ...this }; delete o.regions; delete o.stairMask; o.lands = this.lands.map(({ n, y, area }) => ({ n, y, area })); return o; }
  static from(data) { return Object.assign(Object.create(Field.prototype), data); }

  u(a, b, salt) { return hash2(this.seed, a, b, salt) / 4294967296; }
  at(x, z) { return (z + HALF) * SIZE + x + HALF; }
  inside(x, z) { return x >= -HALF && z >= -HALF && x < HALF && z < HALF; }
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
    const at = [spot(0, 40), spot(1, 50), spot(2, 50), spot(3, 50)];
    const level = [2.4 * lift, -4.8 * lift, 7.2 * lift, 0].map((v) => Math.max(-7.2, Math.min(7.2, v)));
    this.start = [4 + 8 * Math.round((r() - 0.5) * 3), 4 + 8 * Math.round((r() - 0.5) * 3)];
    this.marks = at.map(([x, z], n) => ({ n, x, z, y: level[n] }));
  }

  layGround() {
    const c = (this.cells = new Float32Array(NC * NC));
    for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
      const x = i * CELL - HALF + 4, z = j * CELL - HALF + 4;
      let g = (this.noise(9201, x, z, 88) * 0.78 + this.noise(9202, x, z, 40) * 0.22 - 0.5) * 24, w = 0, t = 0;
      for (const m of [...this.marks, { x: this.start[0], z: this.start[1], y: 0 }]) { const k = Math.max(0, 1 - Math.hypot(x - m.x, z - m.z) / 46) ** 0.7; w = Math.max(w, Math.min(1, k * 1.9)); t += k * m.y; if (k) this.pull = (this.pull ?? 0) + k; }
      if (w) g = g * (1 - w) + (t / this.pull) * w;
      this.pull = 0;
      c[j * NC + i] = TERRACE * Math.round(Math.max(-7.2, Math.min(7.2, g)) / TERRACE);
    }
    for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) this.h[this.at(x, z)] = c[Math.floor((z + HALF) / CELL) * NC + Math.floor((x + HALF) / CELL)];
  }

  // thick solid between the reaches of open space (js/field-districts.js); inside a reach a few of v1's smaller regions are
  // solid too, and some stop short of the ceiling
  layMass() {
    const D = layDistricts((a, b, s) => this.u(a, b, s), (s, x, z, w) => this.noise(s, x, z, w), { salt: 9310, fixed: [this.start, ...this.marks.map((m) => [m.x, m.z])] });
    this.necks = D.links.map(({ at, axis, w, narrow }) => ({ x: at[0], z: at[1], axis, w, narrow }));
    // a neck is level, and so is what lies just before and behind it; and no plate stands more than one terrace over the next
    const c = this.cells, cell = (x, z) => Math.floor((z + HALF) / CELL) * NC + Math.floor((x + HALF) / CELL);
    for (let pass = 0; pass < 24; pass++) {
      for (const n of this.necks) { const y = Math.min(...[-9, -3, 3, 9].map((k) => c[cell(n.x + (n.axis ? 0 : k), n.z + (n.axis ? k : 0))])); for (let k = -9; k <= 9; k += 3) for (const s of [-3, 3]) c[cell(n.x + (n.axis ? s : k), n.z + (n.axis ? k : s))] = y; }
      for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) for (const [a, b] of D4) if (i + a >= 0 && j + b >= 0 && i + a < NC && j + b < NC) c[j * NC + i] = Math.min(c[j * NC + i], c[(j + b) * NC + i + a] + TERRACE);
    }
    for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) this.h[this.at(x, z)] = c[cell(x, z)];
    for (const m of this.marks) m.y = r1(this.h[this.at(m.x, m.z)]);
    for (let z = -HALF; z < HALF; z++) for (let x = -HALF; x < HALF; x++) {
      const i = this.at(x, z), rim = Math.min(x + HALF, z + HALF, HALF - 1 - x, HALF - 1 - z);
      if (rim < 4) { this.mass[i] = 1; continue; }
      if (D.solid[i]) { this.mass[i] = 1; continue; }
      if (D.way[i]) { this.cap[i] = D.cap[i]; continue; }
      const id = this.regions.tileId(x, z);
      if (id % 2 === 0) continue;
      const v = hash2(this.seed, id % 65536, Math.floor(id / 65536), 9301) / 4294967296;
      if (v < 0.17) this.mass[i] = v < 0.08 ? 2 : 1;
    }
    for (const m of [...this.marks, { x: this.start[0], z: this.start[1] }]) this.clearRound(m.x, m.z, 13);
  }

  clearRound(x, z, r) { for (let c = Math.floor(z - r); c < z + r; c++) for (let a = Math.floor(x - r); a < x + r; a++) if (this.inside(a, c) && Math.min(a + HALF, c + HALF, HALF - 1 - a, HALF - 1 - c) >= 4) this.mass[this.at(a, c)] = 0; }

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
        const i = this.at(X * B - HALF + 2, Z * B - HALF + 2), w = c + 1 + (n === d ? 0 : 1.6) + (this.mass[i] ? dear : 0) + Math.abs(this.h[i] - y) * 0.5, t = (Z * NB + X) * 4 + n;
        if (w < cost[t]) { cost[t] = w; from[t] = k; push(w, t); }
      });
    }
    return [];
  }

  layLane() {
    this.way = [];
    let p = this.start;
    for (const m of this.marks) { m.step = this.way.length; const r = this.route(p, [m.x, m.z]); this.way.push(...(this.way.length ? r.slice(1) : r)); p = [m.x, m.z]; m.step = this.way.length - 1; }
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
    for (let i = 0; i < N; i++) if (this.near[i] <= 1 && this.mass[i]) { this.mass[i] = 0; this.cap[i] = 2.8; }
  }

  // the plates keep their level; broad stairs join them
  settle() {
    const { mask, stairs } = layStairs(this.h, (i) => !this.mass[i], (k) => this.u(k, 1, 9402), 0.1);
    this.stairMask = mask; this.flights = stairs;
    // where the lane itself comes to a drop there is always a stair, as wide as the lane, let into the higher side
    const q = [];
    for (let i = 0; i < N; i++) if (this.near[i] <= 1) q.push(i);
    // (where the lane turns is a level landing, so that every flight is straight)
    const turn = new Map();
    this.way.forEach(([x, z], k) => { const p = this.way[k - 1], n = this.way[k + 1]; if (p && n && (n[0] - x !== x - p[0] || n[1] - z !== z - p[1])) for (let c = -2; c < 2; c++) for (let a = -2; a < 2; a++) turn.set(this.at(x + a, z + c), [x, z]); });
    const lower = (o, y) => { if (this.mass[o] || this.near[o] > 1 || this.h[o] <= y + 0.01) return; this.h[o] = r1(y); mask[o] = 5; q.push(o); };
    for (const i of q) for (const [dx, dz] of D4) {
      const o = i + dx + dz * SIZE;
      if (this.near[o] > 1 || this.mass[o] || this.h[o] <= this.h[i] + STEP + 0.01) continue;
      const y = this.h[i] + STEP, T = turn.get(o);
      if (T) { for (let c = -2; c < 2; c++) for (let a = -2; a < 2; a++) lower(this.at(T[0] + a, T[1] + c), y); } else lower(o, y);
    }
  }

  floor(i, f) { (this.floors.get(i) ?? this.floors.set(i, []).get(i)).push(f); if (this.spans) this.spans[i] = undefined; }

  // a chamber in the thick of a mass, with one narrow way in from open ground
  cutChambers() {
    const seen = new Uint8Array(NB * NB), solid = (a, c) => a > 0 && c > 0 && a < NB - 1 && c < NB - 1 && D4.concat([[0, 0]]).every(([p, q]) => this.mass[this.at(a * B - HALF + 2 + p, c * B - HALF + 2 + q)] === 1);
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
        if (this.mass[i] || this.mass[j]) { if (this.mass[i] && this.mass[j]) continue; break; }
        if (Math.abs(this.h[i] - this.h[j]) < 0.01) fit.push({ x, z, dx, dz, k, y: this.h[i] });
        break;
      }
      if (!fit.length || this.u(a, c, 9601) > 0.6) continue;
      const D = fit[Math.floor(this.u(a, c, 9602) * fit.length)], sink = this.u(a, c, 9603) < 0.45 ? 0.8 : 0, y = D.y, tall = r1(2.8 + 2.8 * this.u(a, c, 9604));
      for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) { const i = this.at(x, z), n = Math.min(x - x0, z - z0, x1 - 1 - x, z1 - 1 - z); this.mass[i] = 0; this.h[i] = r1(y - Math.min(sink, STEP * Math.max(0, n))); this.cap[i] = tall + (y - this.h[i]); }
      for (let k = 0; k < D.k; k++) for (let s = 0; s < 2; s++) { const i = this.at(D.x + D.dx * k + (D.dz ? s : 0), D.z + D.dz * k + (D.dx ? s : 0)); this.mass[i] = 0; this.h[i] = y; this.cap[i] = 2.4; }
      this.chambers.push({ x0, z0, x1, z1, y, sink, door: D });
    }
  }

  // v1's pools: a rectangle let into a terrace
  sinkPools() {
    this.pool = new Uint8Array(N); this.rim = new Float32Array(N);
    const ids = new Set(), whole = [];
    for (let z = -HALF + 6; z < HALF - 6; z += B) for (let x = -HALF + 6; x < HALF - 6; x += B) ids.add(this.regions.tileId(x, z));
    for (const id of ids) {
      const P = this.regions.region(id);
      if (P.water === 'flooded' || P.water === 'ankle' || this.u(id % 65536, 5, 9702) < (P.big ? 0.92 : 0.62)) { whole.push(P); continue; }
      if (P.water !== 'pools' || !P.pool.rects) continue;
      for (const [x0, z0, x1, z1] of P.pool.rects) {
        if (!this.inside(x0 - 2, z0 - 2) || !this.inside(x1 + 2, z1 + 2)) continue;
        // the largest part of it that lies on one terrace
        const y = this.h[this.at((x0 + x1) >> 1, (z0 + z1) >> 1)], ok = (x, z) => { const i = this.at(x, z); return !this.mass[i] && this.h[i] === y && this.near[i] > 3 && this.cap[i] !== this.cap[i]; };
        let a = x0, b = x1, c = z0, d = z1;
        const clean = () => { for (let x = a - 1; x <= b + 1; x++) if (!ok(x, c - 1)) return 'c'; for (let x = a - 1; x <= b + 1; x++) if (!ok(x, d + 1)) return 'd'; for (let z = c - 1; z <= d + 1; z++) if (!ok(a - 1, z)) return 'a'; for (let z = c - 1; z <= d + 1; z++) if (!ok(b + 1, z)) return 'b'; return ''; };
        for (let s; (s = clean()) && b - a > 2 && d - c > 2;) { if (s === 'a') a++; if (s === 'b') b--; if (s === 'c') c++; if (s === 'd') d--; }
        if (b - a < 3 || d - c < 3) continue;
        let all = true;
        for (let z = c; z <= d && all; z++) for (let x = a; x <= b && all; x++) all = ok(x, z);
        if (!all) continue;
        const v = this.u(x0, z0, 9701), deep = v < 0.3 && b - a > 5 && d - c > 5 ? 2.8 : v < 0.7 ? 1.2 : 0.4;
        for (let z = c; z <= d; z++) for (let x = a; x <= b; x++) { const i = this.at(x, z); this.rim[i] = y; this.h[i] = r1(y - deep); this.pool[i] = 1; }
      }
    }
    for (const P of whole) this.sinkRegion(P);
    const tiles = new Set();
    for (let i = 0; i < N; i++) if (this.pool[i]) tiles.add(i);
    keepWays(this.h, tiles, this.rim, (i) => !this.mass[i]);
    layPoolSteps(this.h, tiles, this.rim, (i) => !this.mass[i], (k) => this.u(Math.round(k * 2), 2, 9704));
  }

  // v1's flooded regions: the terrace sinks in the region's own outline, and the lane crosses it as a causeway
  // (either to wade through or too deep to enter, nothing between)
  sinkRegion(P) {
    const deep = P.water === 'ankle' ? 0.4 : [0.4, 0.4, 0.4, 1.2, 1.6][Math.floor(this.u(P.id % 65536, 6, 9703) * 5)], n = new Map(), q = [];
    for (const [bx, bz] of P.blocks) for (let z = bz * B; z < bz * B + B; z++) for (let x = bx * B; x < bx * B + B; x++) {
      if (!this.inside(x - 2, z - 2) || !this.inside(x + 2, z + 2)) continue;
      const i = this.at(x, z), y = this.h[i];
      if (this.mass[i] || this.pool[i] || this.cap[i] === this.cap[i] || this.near[i] < 2 || Math.abs(y / TERRACE - Math.round(y / TERRACE)) > 0.01) continue;
      n.set(i, 0);
    }
    // a tile sinks only where every neighbour is of the same height or a wall
    const y0 = new Map([...n.keys()].map((i) => [i, this.h[i]]));
    for (const i of n.keys()) { const rim = [-1, 0, 1].some((c) => [-1, 0, 1].some((a) => { const o = i + a + c * SIZE; return !this.mass[o] && Math.abs(this.h[o] - this.h[i]) > 0.01; })); if (rim) n.delete(i); }
    for (const i of n.keys()) { this.rim[i] = y0.get(i); this.h[i] = r1(y0.get(i) - deep); this.pool[i] = 1; }
  }

  // every open piece of ground joins the rest: a passage is cut to it, or, when it is small, it is filled
  join() {
    this.cuts = [];
    for (let round = 0; round < 400; round++) {
      const got = this.flood(), done = new Uint8Array(N);
      let piece = null;
      for (let s = 0; s < N && !piece; s++) {
        if (this.mass[s] || got[s] || done[s] || this.pool[s]) continue;
        const list = [s]; done[s] = 1;
        for (const v of list) for (const [dx, dz] of D4) { const x = (v % SIZE) + dx, z = Math.floor(v / SIZE) + dz, o = z * SIZE + x; if (!this.mass[o] && !got[o] && !done[o] && Math.abs(this.h[o] - this.h[v]) < STEP + 0.01) { done[o] = 1; list.push(o); } }
        if (list.length < 50) { if (list.every((v) => D4.every(([dx, dz]) => this.mass[v + dx + dz * SIZE] || done[v + dx + dz * SIZE]))) for (const v of list) this.mass[v] = 1; continue; }
        piece = list;
      }
      if (!piece) return;
      // the nearest reached ground, as the crow flies, then a passage two metres wide, stepping as it goes
      let best = null;
      // (a large piece looks further, and may cross a basin on a causeway)
      for (const reach of piece.length > 300 ? [60, 200] : [60]) if (!best) for (let k = 0; k < piece.length; k += reach > 60 ? 3 : 5) { const v = piece[k], x = v % SIZE, z = Math.floor(v / SIZE); for (const [dx, dz] of D4) for (let n = 1; n < reach; n++) { const X = x + dx * n, Z = z + dz * n, o = Z * SIZE + X; if (X < 4 || Z < 4 || X >= SIZE - 5 || Z >= SIZE - 5 || (this.pool[o] && !this.mass[o] && reach < 100)) break; if (got[o] && !this.pool[o]) { const need = Math.ceil(Math.abs(this.h[o] - this.h[v]) / STEP - 0.01), c = n + Math.max(0, need - n) * 40; if (!best || c < best.c) best = { c, x, z, dx, dz, n, a: this.h[v], b: this.h[o], need }; break; } } }
      if (!best) { for (const v of piece) this.mass[v] = 1; continue; }
      // where the drop is longer than the way, the steps run back into the higher side
      this.cuts.push([best.x - HALF, best.z - HALF, best.dx, best.dz, best.n, best.a, best.b, piece.length]);
      const { x, z, dx, dz, n, a, b, need } = best, back = Math.max(0, need - n) + 1, hi = a > b;
      for (let k = hi ? -back : 0; k <= n + (hi ? 0 : back); k++) for (let s = 0; s < 2; s++) {
        const X = x + dx * k + (dz ? s : 0), Z = z + dz * k + (dx ? s : 0), o = Z * SIZE + X;
        if (X < 4 || Z < 4 || X >= SIZE - 4 || Z >= SIZE - 4) continue;
        const y = hi ? Math.min(a, b + STEP * Math.max(0, n - k)) : Math.min(b, a + STEP * Math.max(0, k)), was = this.mass[o];
        if (was) { this.mass[o] = 0; this.cap[o] = 2.6; this.h[o] = r1(y); } else if (hi ? k <= n : k >= 0) { this.h[o] = r1(y); this.pool[o] = 0; }
      }
    }
  }

  // the ground a body gets to from the start, floors left aside
  flood() {
    const got = new Uint8Array(N), s = this.at(...this.start), q = [s];
    got[s] = 1;
    for (const i of q) for (const [dx, dz] of D4) {
      const o = i + dx + dz * SIZE, d = this.h[o] - this.h[i];
      if (this.mass[o] || got[o] || d > STEP_UP + 1e-3 || -d > STEP_DOWN + 1e-3) continue;
      got[o] = 1; q.push(o);
    }
    return got;
  }

  // every span a body gets to from the start: Map tile -> bits, bit n the n-th span of column()
  reach(solids = true) {
    const got = new Uint32Array(N), s = this.at(...this.start), first = this.column(...this.start), q = [[s, 0, first[0]]];
    got[s] = 1;
    for (const [i, , a] of q) {
      const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF;
      for (const [dx, dz] of D4) {
        const o = i + dx + dz * SIZE;
        this.column(x + dx, z + dz).forEach((b, n) => {
          const d = b.lo - a.lo;
          if (got[o] >>> n & 1 || d > STEP_UP + 1e-3 || -d > STEP_DOWN + 1e-3 || Math.min(a.hi, b.hi) - Math.max(a.lo, b.lo) < HEAD) return;
          if (solids && this.blockedBy(x + dx + 0.5, z + dz + 0.5, b.lo)) return;
          got[o] |= 1 << n; q.push([o, n, b]);
        });
      }
    }
    return got;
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

  // the land is filled to the brim in thought (priority flood), then each basin gets its own depth, or stays dry
  pourWater() {
    const F = new Float32Array(N).fill(Infinity), buckets = new Map(), key = (y) => Math.round(y * 10), put = (y, i) => { const k = key(y); (buckets.get(k) ?? buckets.set(k, []).get(k)).push(i); };
    // the brim of the world: a point of the lane at its lowest stays the outlet, so that the line never drowns
    const seen = new Uint8Array(N);
    let low = -1;
    for (let i = 0; i < N; i++) if (this.lane[i] && (low < 0 || this.h[i] < this.h[low])) low = i;
    seen[low] = 1; F[low] = this.h[low]; put(F[low], low);
    for (let k = key(-20); k < key(30); k++) { const list = buckets.get(k); if (!list) continue; for (const i of list) for (const [dx, dz] of D4) { const o = i + dx + dz * SIZE; if (seen[o] || this.mass[o] === 1) continue; seen[o] = 1; F[o] = Math.max(F[i], this.mass[o] ? this.h[o] : this.h[o]); put(F[o], o); } }
    const done = new Uint8Array(N);
    this.basins = [];
    for (let s = 0; s < N; s++) {
      if (done[s] || !seen[s] || !(F[s] > this.h[s] + 0.05)) continue;
      const list = [s]; done[s] = 1;
      let floor = Infinity, pool = 0, lane = 0, min = Infinity;
      for (const v of list) { if (!this.pool[v]) floor = Math.min(floor, this.h[v]); else pool++; min = Math.min(min, this.h[v]); lane += this.lane[v]; for (const [dx, dz] of D4) { const o = v + dx + dz * SIZE; if (!done[o] && seen[o] && Math.abs(F[o] - F[s]) < 0.01 && F[o] > this.h[o] + 0.05) { done[o] = 1; list.push(o); } } }
      const only = pool === list.length, v = this.u(s % SIZE, Math.floor(s / SIZE), 9801);
      if (!only && v < 0.2 && pool === 0) continue;
      let y = F[s] - 0.12;
      if (!only) y = Math.min(y, floor + (lane ? [0.28, 0.55][Math.floor(v * 2)] : [0.28, 0.68, 1.08, 1.32][Math.floor(v * 4)]));
      for (const i of list) if (this.h[i] < y - 0.02) this.wl[i] = r1(y * 10) / 10;
      this.basins.push({ y, tiles: list.length, only });
    }
    // a pool in the bed of a dry basin still holds its own water: one level for the whole of it, below its lowest rim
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

  // wide places are high, narrow ones low; the ceiling keeps to big planes that need not match the ground's
  raiseCeiling() {
    const c = new Float32Array(NC * NC);
    for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
      const x = i * CELL - HALF, z = j * CELL - HALF;
      let ground = -Infinity, open = 0, near = 255;
      for (let q = -8; q < 16; q += 2) for (let p = -8; p < 16; p += 2) if (this.inside(x + p, z + q) && !this.mass[this.at(x + p, z + q)]) open++;
      for (let q = 0; q < CELL; q++) for (let p = 0; p < CELL; p++) { const k = this.at(x + p, z + q); if (this.mass[k] === 1 || this.cap[k] === this.cap[k]) continue; ground = Math.max(ground, this.high(k) ?? (this.pool[k] ? -99 : this.h[k])); near = Math.min(near, this.near[k]); }
      if (ground < -90) ground = this.cells[j * NC + i];
      const wide = open / 144, n = this.noise(9901, x, z, 52);
      let up = 2.9 + 3.6 * Math.max(0, wide - 0.45) * Math.max(0, n * 1.8 - 0.4) + (n > 0.78 ? 4 : 0);
      if (near < 6) up = Math.max(up, 3.6);
      c[j * NC + i] = ground + up;
    }
    const lift = (i, j) => { for (const m of this.marks) if (Math.hypot(i * CELL - HALF + 4 - m.x, j * CELL - HALF + 4 - m.z) < 13) return m.y + 19; return 0; };
    for (let j = 0; j < NC; j++) for (let i = 0; i < NC; i++) {
      const y = lift(i, j) || 1.2 * Math.round(c[j * NC + i] / 1.2) + 0.2;
      for (let q = 0; q < CELL; q++) for (let p = 0; p < CELL; p++) {
        const k = this.at(i * CELL - HALF + p, j * CELL - HALF + q), base = this.high(k) ?? this.h[k];
        this.top[k] = Math.max(y, base + 2.8);
        if (this.mass[k] === 2) { const t = this.h[k] + 2.4 + 2.4 * this.u(this.regions.tileId((k % SIZE) - HALF, Math.floor(k / SIZE) - HALF) % 65536, 7, 9302); this.massTop[k] = TERRACE * Math.round(t / TERRACE) + 0.2; if (this.massTop[k] > this.top[k] - 1) { this.mass[k] = 1; this.massTop[k] = NaN; } }
      }
    }
  }

  // Where two regions meet there is mostly nothing, now and then a row of piers under a beam, and elsewhere a wall one metre
  // thick with broad arched openings: a place ends there, and one looks through into the next. Never a closed room
  layEdges() {
    this.edge = new Uint8Array(N);   // 1 pier, 2 under the beam, 3 wall, 4 under a lintel
    this.arches = [];
    const at = (x, z, dx, dz) => {
      const i = this.at(x, z);
      if (this.mass[i] || this.cap[i] === this.cap[i] || this.floors.has(i) || this.stairMask[i]) return null;
      const id = this.regions.tileId(x, z), o = this.regions.tileId(x + dx, z + dz);
      if (o === id || this.mass[this.at(x + dx, z + dz)]) return null;
      return hash2(this.seed, Math.min(id, o) % 65536, Math.max(id, o) % 65521, 9951) / 4294967296;
    };
    const before = this.flood(), walls = [];
    for (const [dx, dz] of [[1, 0], [0, 1]]) for (let c = -HALF + 6; c < HALF - 6; c++) {
      let run = [];
      const close = () => {
        const v = run.length ? run[0].v : 1;
        if (v < 0.13) for (const { x, z, i } of run) { const along = dx ? z : x; if (this.pool[i]) continue; this.edge[i] = ((along % 6) + 6) % 6 === 0 && this.near[i] > 2 ? 1 : 2; if (this.marks.some((m) => Math.hypot(x - m.x, z - m.z) < 15)) this.edge[i] = 0; } else if (v < 0.36 && run.length >= 8) {
          // piers of wall two metres long at the least, openings of three to six between them
          const w = [3, 4, 4, 5, 6][Math.floor(this.u(run[0].x, run[0].z, 9953) * 5)], bay = w + 2, count = Math.max(1, Math.floor((run.length - 2) / bay)), pad = Math.floor((run.length - count * bay - 2) / 2);
          const y = Math.max(...run.map((r) => this.pool[r.i] ? r.rim : this.h[r.i])), high = Math.min(3.2, 2.2 + w * 0.25), blind = this.u(run[0].x, run[0].z, 9954);
          if (run.some((r) => this.marks.some((m) => Math.hypot(r.x - m.x, r.z - m.z) < 16) || Math.hypot(r.x - this.start[0], r.z - this.start[1]) < 9)) { run = []; return; }
          run.forEach((r, k) => {
            const q = k - pad - 2, open = q >= 0 && q < count * bay && q % bay < w && (count < 3 || Math.floor(q / bay) !== Math.floor(blind * count * 2));
            if (open || this.near[r.i] < 2) { this.edge[r.i] = 4; this.cap[r.i] = r1(y + high - this.h[r.i]); r.open = Math.floor(q / bay); } else { this.edge[r.i] = 3; this.mass[r.i] = 1; walls.push(r.i); }
          });
          for (let k = 0, a = 0; k <= run.length; k++) if (k === run.length || this.edge[run[k].i] !== 4) { if (k - a >= 3 && k - a <= 7) this.arches.push({ x: run[a].x, z: run[a].z, axis: dx ? 0 : 1, w: k - a, y0: y, y1: r1(y + high), rise: Math.min(1.1, (k - a) * 0.22) }); a = k + 1; }
        }
        run = [];
      };
      for (let s = -HALF + 6; s < HALF - 6; s++) {
        const x = dx ? c : s, z = dx ? s : c, v = at(x, z, dx, dz), i = this.at(x, z), rim = v !== null && this.pool[i] ? TERRACE * Math.ceil((this.h[i] - 0.01) / TERRACE) : this.h[i];
        if (v === null || (run.length && (Math.abs(run[0].v - v) > 1e-9 || Math.abs(run[0].rim - rim) > 0.01))) close();
        if (v !== null) run.push({ x, z, i, v, rim });
      }
      close();
    }
    // no wall may cut ground off
    for (let pass = 0; pass < 8; pass++) {
      const now = this.flood(), bad = walls.filter((i) => this.mass[i] && D4.some(([a, b]) => before[i + a + b * SIZE] && !now[i + a + b * SIZE] && !this.mass[i + a + b * SIZE]));
      if (!bad.length) break;
      for (const i of bad) { this.mass[i] = 0; this.edge[i] = 0; }
    }
    this.arches = this.arches.filter((A) => [-1, A.w].every((k) => this.mass[this.at(A.x + (A.axis ? k : 0), A.z + (A.axis ? 0 : k))] === 1));
    for (let i = 0; i < N; i++) if (this.edge[i] === 2) { const beam = TERRACE * Math.ceil((this.h[i] + 3) / TERRACE) + 0.6; if (beam < this.top[i] - 1) this.cap[i] = beam - this.h[i]; else this.edge[i] = 0; }
  }

  // columns keep to one lattice across the whole world, so a grid begun in one region runs on into the next
  standColumns() {
    // the first landmark is a thick round core: the page draws it, here it is only solid
    const core = this.marks[0], foot = this.column(core.x, core.z)[0];
    if (foot) this.add({ x: core.x, z: core.z, r: 2.6, y0: foot.lo, y1: foot.hi, kind: 'core' });
    for (let z = -HALF + 5; z < HALF - 5; z++) for (let x = -HALF + 5; x < HALF - 5; x++) {
      const i = this.at(x, z);
      if (this.mass[i]) continue;
      if (this.edge[i] === 1) { const s = this.column(x, z)[0]; if (s && s.k === 0 && s.far > 2) this.add({ x: x + 0.5, z: z + 0.5, hx: 0.5, hz: 0.5, y0: s.lo, y1: s.hi, kind: 'pier' }); continue; }
      const P = this.regions.region(this.regions.tileId(x, z));
      if (!P.pillars || this.cap[i] === this.cap[i]) continue;
      const g = P.big ? 8 : 6, C = P.pillars, on = (v, s) => ((v % s) + s) % s === 2;
      if (!on(x, g) || !(C.algo === 'rows' ? on(C.alongX ? z : x, g * (C.alongX ? 2 : 1)) && on(z, g) : on(z, g)) || this.marks.some((m) => Math.hypot(x - m.x, z - m.z) < 12)) continue;
      if (!D4.every(([p, q]) => Math.abs(this.h[this.at(x + p, z + q)] - this.h[i]) < STEP + 0.01 && !this.mass[this.at(x + p, z + q)])) continue;
      const w = this.u(P.id % 65536, 3, 9961), kind = w < 0.4 ? 'round' : w < 0.7 ? 'square' : 'funnel', r = (kind === 'square' ? 0.35 : 0.4) + 0.35 * this.u(P.id % 65536, 4, 9962);
      for (const s of this.column(x, z)) if (s.hi - s.lo > 2.2 && s.k !== 3 && s.far > 2) this.add({ x: x + 0.5, z: z + 0.5, ...(kind === 'square' ? { hx: r, hz: r } : { r }), y0: s.lo, y1: s.hi, kind });
    }
    // one that stands in the only way through goes again
    const free = this.reach(false);
    for (let pass = 0; pass < 5; pass++) {
      const got = this.reach(), gone = new Set();
      for (const c of this.columns) {
        if (c.kind === 'core') continue;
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

  add(c) {
    this.columns.push(c);
    const e = (c.r ?? c.hx) + R;
    for (let z = Math.floor(c.z - e); z <= c.z + e; z++) for (let x = Math.floor(c.x - e); x <= c.x + e; x++) { const k = this.at(x, z); (this.by.get(k) ?? this.by.set(k, []).get(k)).push(c); }
  }

  // windows in the faces of masses, lamps in ceilings, and the shafts of the landmarks
  light() {
    for (const m of this.marks) this.lamps.push({ kind: 'sky', x: m.x, z: m.z, r: 5, y: m.y + 19, power: 1 });
    this.lamps.push({ kind: 'sky', x: this.start[0], z: this.start[1], r: 3, y: this.top[this.at(...this.start)], power: 0.9 });
    for (const [dx, dz] of D4) for (let c = -HALF + 4; c < HALF - 4; c++) {
      let run = [];
      const close = () => {
        if (run.length >= 5) {
          const [x, z, y, t] = run[0], v = this.u(x * 2 + dx, z * 2 + dz, 9971), n = run.length;
          if (v < 0.42) {
            const tall = Math.min(t - y, 7), slots = v < 0.24;   // a row of tall slots, or one broad pane high up
            if (slots) for (let k = 1; k + 1 < n; k += 2) this.windows.push({ x: run[k][0], z: run[k][1], dx, dz, w: 1, y0: y + 0.8, y1: y + tall - 0.5 });
            else this.windows.push({ x: run[1][0], z: run[1][1], dx, dz, w: Math.min(n - 2, 8), y0: y + Math.max(1.6, tall * 0.45), y1: y + tall - 0.6 });
          }
        }
        run = [];
      };
      for (let s = -HALF + 4; s < HALF - 4; s++) {
        const x = dx ? c : s, z = dx ? s : c, i = this.at(x, z), o = this.at(x - dx, z - dz), S = !this.mass[i] && this.mass[o] === 1 && this.cap[i] !== this.cap[i] ? this.column(x, z)[0] : null;
        let deep = Boolean(S) && S.hi - S.lo >= 3.4;
        for (let k = 1; k <= 3 && deep; k++) deep = this.inside(x - dx * k, z - dz * k) && this.mass[this.at(x - dx * k, z - dz * k)] === 1 && this.column(x - dx * k, z - dz * k).every((q) => q.hi <= S.lo || q.lo >= S.hi);
        if (!deep || (run.length && (Math.abs(run[0][2] - S.lo) > 0.01 || Math.abs(run[0][3] - S.hi) > 0.01)) || run.length >= 18) close();
        if (deep) run.push([x, z, S.lo, S.hi]);
      }
      close();
    }
    for (let j = 1; j < NC - 1; j++) for (let i = 1; i < NC - 1; i++) {
      const x = i * CELL - HALF + 4, z = j * CELL - HALF + 4, k = this.at(x, z), v = this.u(i, j, 9981), mood = this.mood(x, z);
      if (this.mass[k] || this.marks.some((m) => Math.hypot(x - m.x, z - m.z) < 16)) continue;
      const s = this.column(x, z).at(-1);
      if (s && v < mood.level * 0.9) this.lamps.push({ kind: v < 0.1 ? 'sky' : 'panel', x, z, r: v < 0.1 ? 1.8 : 0.9, y: s.hi, power: 0.5 + 0.5 * mood.level });
      for (const q of this.column(x, z).slice(0, -1)) if (v > 0.45) this.lamps.push({ kind: 'panel', x, z, r: 0.7, y: q.hi, power: 0.4 });
    }
    for (const c of this.chambers) if (this.u(c.x0, c.z0, 9982) < 0.6 && this.column((c.x0 + c.x1) >> 1, (c.z0 + c.z1) >> 1).length) this.lamps.push({ kind: 'panel', x: (c.x0 + c.x1) >> 1, z: (c.z0 + c.z1) >> 1, r: 0.7, y: this.column((c.x0 + c.x1) >> 1, (c.z0 + c.z1) >> 1)[0].hi, power: 0.45 });
  }

  // how bright, of what tint and how hazy a place is: slow fields of the position alone, so there is no line anywhere
  mood(x, z, y = 0, near = 255) {
    const t = this.noise(9011, x + y * 2.1, z - y * 1.3, 74), b = this.noise(9012, x - y * 1.7, z + y * 2.3, 58);
    const dark = Math.max(0, Math.min(1, (b - 0.3) / 0.4)), k = Math.max(0, 1 - near / 26);
    return { level: Math.max(0.05 + 0.8 * dark, 0.34 * k), tint: t, haze: 0.15 + 0.6 * this.noise(9013, x, z, 66) };
  }

  // ---------- what everything reads ----------
  // the spans of air of the column at tile (x, z), lowest first: { lo, hi, wl, k }  k 0 ground, 2 the top of a
  // free-standing block, 3 a stair or gallery, 4 and up the lands
  column(x, z) {
    if (!this.inside(x, z)) return [];
    const i = this.at(x, z);
    if (this.spans?.[i]) return this.spans[i];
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
      if (hi - c.y > 0.4) out.push({ lo: c.y, hi: r1(hi), wl: c.wl, k: c.k });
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
    return best && { h: best.lo, wl: best.wl, up: false };
  }
  blockedAt(x, z, y) { return !this.column(Math.floor(x), Math.floor(z)).some((s) => Math.abs(s.lo - y) <= 1 && s.hi >= Math.max(y, s.lo) + BODY); }
  railHit() { return false; }
  railPush() { return null; }
  slideAt() { return null; }
  ladderAt() { return null; }
}
