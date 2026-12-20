// Continuous regions (batch 6): the ground floor is no longer one room per chunk. World tiles are grouped into regions of
// 4 m blocks (a two-level Voronoi of jittered sites: 40% of the coarse 36 m cells stay whole, the rest split into ~14 m
// cells), and every region draws its terrain from a stack of layers, each with several algorithms and continuous
// parameters: water (dry, ankle-deep, pools of six shapes, flooded, deep with a winding sunken walkway), a raised floor,
// columns, partitions, lamps, and what stands on its boundary (nothing, a broken wall, a wall with openings, a column row).
// Everything is a function of world tile coordinates, so chunks cut from it join without seams. The local steps (pools
// stepping down from their rim, cellular automata, lamps keeping clear of walls) run on a window MARGIN tiles wider than
// the chunk, enough that every tile inside comes out the same whichever chunk computes it.
// B1 (batch 6 step 2) runs a second generator of its own flavour: low ceilings, maze partitions, water that follows one
// field of land height shared by all its regions (winding channels along a contour, basins in the low ground, ditches).
// Pure data, no three.js.
import { hash2, mulberry32 } from './rng.js';
import { CHUNK, FLOOR, WALL, SHALLOW, DEEP, RAMP, BARS, COLS, SPIRAL, VOID, STEP_UP, STEP_DOWN, SHALLOW_FLOOR, SHALLOW_DEPTH, DEEP_FLOOR, FORM_CYL, FORM_DEEPER, TAU, newGrid, walkable, rampFrac } from './tiles.js';
import { POOL_STEP, edgeOf } from './levels.js';
import { planDoors, planPoolRoom, poolRoomTile } from './region-layout.js';
import { planRegionPool, compositionTile, COMPOSITIONS } from './pool-plan.js';

export const BLOCK = 4;            // region outlines follow a 4 m lattice
export const COARSE = 36, FINE = 14;
export const BIG_SHARE = 0.4;      // coarse cells that stay one big region
export const MARGIN = 14;
export const LEDGE_H = 0.55, LEDGE_EVERY = 3;   // a ledge platform and how often its edge has a half step up
export const RAISE_STEP = 0.44;    // a raised floor climbs this much a tile inward from its edge (under the 0.45 a body climbs)
export const PILLAR_POOL_SHARE = 0.3;   // of big regions: a flooded hall of sparse round columns
export const SUNK_REGION_SHARE = 0.05;    // of regions: deep water crossed by winding walkways just under the surface
export const SMALL_POOL = 40, RAIL_SHARE = 0.7;   // pools of up to SMALL_POOL tiles are railed this often
export const CEIL_MIN = 3, CEIL_MAX = 8, B1_CEIL = [2.2, 3];   // a region's ceiling over its floor at 0 (m)
export const SEALED_SHARE = 0.4;   // of other regions of 10 blocks or more: a sealed room, seen through barred openings, never entered
const W = CHUNK + 2 * MARGIN;
const HALL_ANKLE = 0.3;   // plan=1: the flooded hall's water stands this far above its floor line
const WATER = 1, DEEPW = 2, ANKLE = 3;   // water kinds per tile

const canStepH = (from, to) => to - from <= STEP_UP + 1e-6 && from - to <= STEP_DOWN + 1e-6;
const rh01 = (seed, a, b, salt) => hash2(seed, a, b, salt) / 4294967296;
const pick = (r, list) => list[(r() * list.length) | 0];
const weighted = (r, pairs) => { let v = r() * pairs.reduce((s, p) => s + p[1], 0); for (const [k, w] of pairs) { if ((v -= w) < 0) return k; } return pairs[0][0]; };
const smooth = (t) => t * t * (3 - 2 * t);

// value noise in [0, 1) with features about `scale` tiles across
function vnoise(seed, salt, x, z, scale) {
  const fx = x / scale, fz = z / scale, ix = Math.floor(fx), iz = Math.floor(fz), tx = smooth(fx - ix), tz = smooth(fz - iz);
  const v = (a, b) => rh01(seed, a, b, salt);
  return (v(ix, iz) * (1 - tx) + v(ix + 1, iz) * tx) * (1 - tz) + (v(ix, iz + 1) * (1 - tx) + v(ix + 1, iz + 1) * tx) * tz;
}

export const coarseId = (ci, cj) => ((ci + 4096) * 8192 + (cj + 4096)) * 2;
export const fineId = (fi, fj) => ((fi + 16384) * 32768 + (fj + 16384)) * 2 + 1;

// a chunk's window work buffers, kept between chunks so walking makes no garbage (one set per caller that may be mid-chunk)
const windowBuffers = (N = W * W) => ({
  ids: new Float64Array(N), tiles: new Uint8Array(N), water: new Uint8Array(N), up: new Uint8Array(N), form: new Uint8Array(N),
  keep: new Uint8Array(N), fixedH: new Float32Array(N), shut: new Uint8Array(N), dW: new Int16Array(N), dU: new Int16Array(N),
  upSize: new Int32Array(N), tt: new Uint8Array(N), hh: new Float32Array(N), ff: new Uint8Array(N), wetA: new Uint8Array(N),
  pocket: new Uint8Array(N), stamp: new Int32Array(N), q: new Int32Array(N), seen: new Int32Array(N),
  baseWall: new Uint8Array(N), pillarMask: new Uint8Array(N), boundCol: new Uint8Array(N), freed: new Uint8Array(N), route: new Uint8Array(N),
  rrdir: new Int8Array(N).fill(-1), rrise: new Float32Array(N),
});

export class Regions {
  // clear(x, z): world tiles that must stay plain dry floor (see World.keepClear); a sealed room keeps 2 tiles off them
  // flavour 'b1': the basement's generator
  // opts: optional { cleanTerrain, noScatterPillars, noShortWalls, noWallStubs, reuseWallSpace, poolFreq, poolShare } (all default off so default v1 stays bit-identical)
  constructor(seed, tension = () => 0, clear = () => false, flavour = '', opts = null) {
    this.seed = seed >>> 0;
    this.b1 = flavour === 'b1';
    this.tension = tension;
    this.clear = clear;
    this.cleanTerrain = Boolean(opts?.cleanTerrain);
    this.noScatterPillars = Boolean(opts?.noScatterPillars);
    this.noShortWalls = Boolean(opts?.noShortWalls);
    this.noWallStubs = Boolean(opts?.noWallStubs);
    this.plan = Boolean(opts?.plan);          // whole-room water, compositions and author rooms (pool-plan.js)
    this.halls = opts?.halls ?? (() => []);   // the halls overlapping a rectangle of world tiles
    this.reuseWallSpace = Boolean(opts?.reuseWallSpace) && !this.plan;
    this.doors = new Map();    // shared edge -> the metres planDoors opens along it
    this.reused = new Set();   // "x,z" of the tiles a moved bank turned into water (diagnostics)
    this.poolFreq = typeof opts?.poolFreq === 'number' && Number.isFinite(opts.poolFreq)
      ? Math.max(0, Math.min(1, opts.poolFreq))
      : undefined;
    this.poolShare = typeof opts?.poolShare === 'number' && Number.isFinite(opts.poolShare)
      ? Math.max(0, Math.min(1, opts.poolShare))
      : undefined;
    this.ceilSpec = opts?.ceilSpec && typeof opts.ceilSpec === 'object' ? {
      min: Number(opts.ceilSpec.min),
      max: Number(opts.ceilSpec.max),
      stepFreq: Math.max(0, Math.min(100, Number(opts.ceilSpec.stepFreq ?? 100))),
    } : null;
    this.blocks = new Map();
    this.owners = new Map();
    this.merged = new Map();
    this.params = new Map();
    this.depths = new Map();   // region → pool depth: fixed the first time, so chunks generated later still match
    this.ceils = new Map();    // region → ceiling height, fixed the same way
    this.fallbacks = new Map(); // fallback reason -> count (cleanTerrain diagnostics)
    this.ready = new Map();    // chunks worked out ahead by step(), waiting for chunk()
    this.job = null;
  }

  recordFallback(reason) {
    this.fallbacks.set(reason, (this.fallbacks.get(reason) || 0) + 1);
  }

  coarseSite(ci, cj) {
    return [(ci + 0.15 + 0.7 * rh01(this.seed, ci, cj, 8001)) * COARSE, (cj + 0.15 + 0.7 * rh01(this.seed, ci, cj, 8002)) * COARSE];
  }

  fineSite(fi, fj) {
    return [(fi + 0.1 + 0.8 * rh01(this.seed, fi, fj, 8011)) * FINE, (fj + 0.1 + 0.8 * rh01(this.seed, fi, fj, 8012)) * FINE];
  }

  isBig(ci, cj) { return rh01(this.seed, ci, cj, 8003) < (this.cleanTerrain && !this.b1 ? 0.12 : BIG_SHARE); }

  nearestCoarse(px, pz) {
    const i0 = Math.floor(px / COARSE), j0 = Math.floor(pz / COARSE);
    let best = Infinity, bi = 0, bj = 0;
    for (let j = j0 - 1; j <= j0 + 1; j++) for (let i = i0 - 1; i <= i0 + 1; i++) {
      const [sx, sz] = this.coarseSite(i, j), d = (sx - px) ** 2 + (sz - pz) ** 2;
      if (d < best) { best = d; bi = i; bj = j; }
    }
    return [bi, bj];
  }

  fineOwner(fi, fj) {
    const k = fineId(fi, fj);
    let o = this.owners.get(k);
    if (o === undefined) {
      const [sx, sz] = this.fineSite(fi, fj), [ci, cj] = this.nearestCoarse(sx, sz);
      o = coarseId(ci, cj);
      if (this.owners.size > 200000) this.owners.clear();
      this.owners.set(k, o);
    }
    return o;
  }

  // the region a 4 m block belongs to: its Voronoi cell, unless that cell is a sliver of under 4 blocks (a fine cell
  // clipped by its coarse cell's edge), which joins the neighbour it touches most
  blockId(bx, bz) {
    const k = (bx + 65536) * 131072 + (bz + 65536);
    let id = this.merged.get(k);
    if (id !== undefined) return id;
    id = this.rawId(bx, bz);
    const m = this.sliver(id, bx, bz);
    if (m !== undefined) id = m;
    if (this.merged.size > 400000) this.merged.clear();
    this.merged.set(k, id);
    return id;
  }

  // a sliver's blocks are found by a flood fill over raw ids (a sliver is small, so it stops quickly). A cell may fall in
  // several pieces, so this is decided per piece, never per id
  sliver(id, bx, bz) {
    if (id % 2 === 0) return undefined;
    const seen = new Set([bx + ',' + bz]), q = [[bx, bz]];
    for (let h = 0; h < q.length && q.length < 4; h++) {
      const [x, z] = q[h];
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const a = x + dx, b = z + dz, key = a + ',' + b;
        if (seen.has(key) || this.rawId(a, b) !== id) continue;
        seen.add(key); q.push([a, b]);
      }
    }
    let m;
    if (q.length < 4) {
      const touch = new Map();
      for (const [x, z] of q) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const o = this.rawId(x + dx, z + dz);
        if (o !== id) touch.set(o, (touch.get(o) || 0) + 1);
      }
      let best = -1;
      for (const [o, c] of touch) if (c > best || (c === best && o < m)) { best = c; m = o; }
    }
    return m;
  }

  rawId(bx, bz) {
    const k = (bx + 65536) * 131072 + (bz + 65536);
    let id = this.blocks.get(k);
    if (id !== undefined) return id;
    const px = bx * BLOCK + BLOCK / 2, pz = bz * BLOCK + BLOCK / 2;
    const [ci, cj] = this.nearestCoarse(px, pz), c = coarseId(ci, cj);
    id = c;
    if (!this.isBig(ci, cj)) {
      const i0 = Math.floor(px / FINE), j0 = Math.floor(pz / FINE);
      let best = Infinity;
      for (let j = j0 - 2; j <= j0 + 2; j++) for (let i = i0 - 2; i <= i0 + 2; i++) {
        if (this.fineOwner(i, j) !== c) continue;
        const [sx, sz] = this.fineSite(i, j), d = (sx - px) ** 2 + (sz - pz) ** 2;
        if (d < best) { best = d; id = fineId(i, j); }
      }
    }
    if (this.blocks.size > 400000) this.blocks.clear();
    this.blocks.set(k, id);
    return id;
  }

  tileId(x, z) { return this.blockId(Math.floor(x / BLOCK), Math.floor(z / BLOCK)); }

  // a region's blocks: a flood fill (8-connected) from the block holding its site, or, when a merged sliver or a clipped
  // cell leaves the site outside, from the nearest block of it within 18 blocks
  blocksOf(id, sbx, sbz) {
    let start = this.blockId(sbx, sbz) === id ? [sbx, sbz] : null;
    for (let r = 1; r <= 18 && !start; r++) for (let bz = sbz - r; bz <= sbz + r && !start; bz++) for (let bx = sbx - r; bx <= sbx + r; bx++) {
      if (Math.max(Math.abs(bx - sbx), Math.abs(bz - sbz)) === r && this.blockId(bx, bz) === id) { start = [bx, bz]; break; }
    }
    if (!start) return [];
    const seen = new Set([start[0] + ',' + start[1]]), out = [start];
    for (let k = 0; k < out.length; k++) {
      const [x, z] = out[k];
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const a = x + dx, b = z + dz, key = a + ',' + b;
        if (seen.has(key)) continue;
        seen.add(key);
        if (this.blockId(a, b) === id) out.push([a, b]);
      }
    }
    return out;
  }

  // everything a region draws, decided once from its id
  region(id) {
    let P = this.params.get(id);
    if (P) return P;
    const big = id % 2 === 0;
    const rest = (id - (id % 2)) / 2;
    const [a, b] = big ? [Math.floor(rest / 8192) - 4096, (rest % 8192) - 4096] : [Math.floor(rest / 32768) - 16384, (rest % 32768) - 16384];
    const [sx, sz] = big ? this.coarseSite(a, b) : this.fineSite(a, b);
    // its blocks: a scan round the site (a region never reaches further than about two of its cells)
    const blocks = this.blocksOf(id, Math.floor(sx / BLOCK), Math.floor(sz / BLOCK));
    let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity, mx = 0, mz = 0;
    for (const [bx, bz] of blocks) {
      x0 = Math.min(x0, bx * BLOCK); z0 = Math.min(z0, bz * BLOCK); x1 = Math.max(x1, bx * BLOCK + BLOCK - 1); z1 = Math.max(z1, bz * BLOCK + BLOCK - 1);
      mx += bx * BLOCK + 2; mz += bz * BLOCK + 2;
    }
    const n = Math.max(1, blocks.length);
    P = { id, big, a, b, blocks, x0, z0, x1, z1, cx: mx / n, cz: mz / n, area: blocks.length * BLOCK * BLOCK };
    const r = mulberry32(hash2(this.seed, a, b, big ? 8100 : 8101));
    P.salt = (hash2(this.seed, a, b, big ? 8102 : 8103) & 0xffff) + 9000;
    // the boundary segment kept open towards each neighbour region (the cheapest by hash), so no region is shut in
    P.forced = new Map();
    const best = new Map();
    for (const [bx, bz] of blocks) {
      for (let d = 0; d < 4; d++) {
        const nb = this.blockId(bx + DX4[d], bz + DZ4[d]);
        if (nb === id) continue;
        const v = hash2(this.seed, bx * 4 + d, bz, 8300), cur = best.get(nb);
        if (cur === undefined || v < cur) { best.set(nb, v); P.forced.set(nb, segKey(bx, bz, d)); }
      }
    }
    // archetype
    P.arche = this.b1 ? '' : big && r() < PILLAR_POOL_SHARE ? 'pillarpool' : r() < SUNK_REGION_SHARE && blocks.length >= 20 ? 'sunk' : '';
    if (this.b1) {   // narrow corridors, water from the land, sparse small lamps
      if (this.cleanTerrain) {
        P.water = weighted(r, [['dry', 35], ['ankle', 25], ['pools', 40]]);
        P.basin = 0.22 + r() * 0.1;
        P.ankle = 0.25 + r() * 0.1;
      } else {
        P.water = weighted(r, [['channel', 25], ['terrain', 50], ['ditch', 25]]);
        P.basin = 0.22 + r() * 0.1;
        P.ankle = 0.25 + r() * 0.1;
      }
      P.pillars = this.noScatterPillars ? null : (r() < 0.2 ? { algo: 'scatter', cell: 4 + ((r() * 3) | 0), p: 0.4, round: r() < 0.5 } : null);
      P.up = null;
      P.part = weighted(r, [['maze', 85], ['stubs', 10], [null, 5]]);
      if (P.part === 'maze') P.part = { algo: 'maze', cell: r() < 0.75 ? 3 : 4, braid: r() * 0.08 };
      else if (P.part === 'stubs') P.part = { algo: 'stubs', cell: 5 + ((r() * 3) | 0), p: 0.7 };
      P.lamps = { algo: weighted(r, [['scatter', 3], ['dark', 2], ['grid', 2]]) };
    } else if (P.arche === 'pillarpool') {
      P.water = 'flooded';
      P.pillars = { algo: 'grid', sx: 6 + ((r() * 4) | 0), sz: 6 + ((r() * 4) | 0), ox: (r() * 9) | 0, oz: (r() * 9) | 0, miss: 0.08 + r() * 0.2, round: true };
      P.up = null; P.part = null;
      P.lamps = { algo: weighted(r, [['grid', 3], ['dark', 2], ['scatter', 2], ['cluster', 1]]) };
    } else if (P.arche === 'sunk') {
      P.water = 'sunk';
      P.pillars = this.noScatterPillars ? null : (r() < 0.4 ? { algo: 'scatter', cell: 5 + ((r() * 3) | 0), p: 0.4, round: true } : null);
      P.up = null; P.part = null;
      P.lamps = { algo: weighted(r, [['scatter', 2], ['dark', 2], ['grid', 1]]) };
    } else {
      if (this.poolFreq !== undefined) {
        // Single rng draw so raising poolFreq monotonically converts non-pool regions to 'pools' without shifting later draws.
        const u = r();
        const pf = this.poolFreq;
        if (u < pf) P.water = 'pools';
        else {
          const rest = (u - pf) / Math.max(1e-9, 1 - pf);
          if (this.cleanTerrain && !this.b1) P.water = rest < 38 / 55 ? 'dry' : rest < 45 / 55 ? 'ankle' : 'flooded';
          else P.water = rest < 30 / 55 ? 'dry' : rest < 45 / 55 ? 'ankle' : 'flooded';
        }
      } else {
        P.water = weighted(r, [['dry', 30], ['ankle', 15], ['pools', 45], ['flooded', 10]]);
      }
      P.pillars = this.noScatterPillars
        ? weighted(r, [[null, 60], ['grid', 25], ['rows', 15]])
        : weighted(r, [[null, 45], ['grid', 25], ['rows', 15], ['scatter', 15]]);
      if (P.pillars === 'grid') {
        const sMin = this.noScatterPillars ? 4 : 3;
        P.pillars = { algo: 'grid', sx: sMin + ((r() * 3) | 0), sz: sMin + ((r() * 3) | 0), ox: (r() * 6) | 0, oz: (r() * 6) | 0, miss: r() * 0.25, round: r() < 0.7 };
      } else if (P.pillars === 'rows') {
        const gMin = this.noScatterPillars ? 3 : 2, eMin = this.noScatterPillars ? 6 : 5;
        P.pillars = { algo: 'rows', alongX: r() < 0.5, gap: gMin + ((r() * 2) | 0), every: eMin + ((r() * 4) | 0), o: (r() * 9) | 0, round: r() < 0.7 };
      } else if (P.pillars === 'scatter') {
        P.pillars = { algo: 'scatter', cell: 4 + ((r() * 3) | 0), p: 0.35 + r() * 0.3, round: r() < 0.7 };
      }
      P.up = this.cleanTerrain ? null : (r() < 0.3 ? { algo: pick(r, ['rects', 'disc', 'blob']), H: RAISE_STEP * (1 + ((r() * 3) | 0)), ledge: r() < 0.4 } : null);
      if (P.up && P.up.ledge) P.up.H = LEDGE_H;
      P.part = weighted(r, [[null, 60], ['dashed', 25], ['stubs', 15]]);
      if (P.part === 'dashed') P.part = { algo: 'dashed', alongX: r() < 0.5, every: 6 + ((r() * 4) | 0), run: 2 + ((r() * 3) | 0), gap: 2, o: (r() * 10) | 0, both: r() < 0.35 };
      else if (P.part === 'stubs') P.part = { algo: 'stubs', cell: 7 + ((r() * 3) | 0), p: 0.5 + r() * 0.3 };
      P.lamps = { algo: weighted(r, [['grid', 30], ['strip', 12], ['scatter', 22], ['cluster', 12], ['along', 12], ['dark', 12], ['sky', 10]]) };
    }
    if (P.water === 'pools') {
      P.pool = { algo: this.cleanTerrain ? 'rects' : pick(r, ['rects', 'disc', 'blob', 'channel', 'ca', 'ring']) };
      Object.assign(P.pool, shapeParams(r, P, this.cleanTerrain));
      if (this.cleanTerrain && !this.b1) {
        const kv = rh01(this.seed, P.a, P.b, 8701);
        // Weighted pool sub-types: shore 30, channel 15, cross 10, shallow 5 (sum = 60).
        P.pool.kind = kv < 30 / 60 ? 'shore' : kv < 45 / 60 ? 'channel' : kv < 55 / 60 ? 'cross' : 'shallow';
        const share = this.poolShare !== undefined ? this.poolShare : 0.65;
        P.pool.rects = buildCleanPoolRects(this, P, share, P.pool.kind);
        if (!P.pool.rects.length) {
          this.recordFallback(P.pool.kind === 'channel' ? 'channel-too-small' : 'pool-under-36m2');
        }
      }
    }
    if (P.up) Object.assign(P.up, shapeParams(r, P, this.cleanTerrain));
    if (P.water === 'ankle') P.ankle = 0.2 + r() * 0.2;
    // lamp parameters
    const L = P.lamps;
    L.size = pick(r, [[1, 1], [1, 1], [2, 1], [1, 2], [2, 2]]);
    if (this.b1) L.size = [1, 1];
    if (L.algo === 'grid') { L.sx = L.size[0] + 2 + ((r() * 4) | 0); L.sz = L.size[1] + 2 + ((r() * 4) | 0); L.ox = (r() * 8) | 0; L.oz = (r() * 8) | 0; }
    if (P.arche === 'pillarpool' && L.algo === 'grid') { L.sx = P.pillars.sx; L.sz = P.pillars.sz; L.ox = P.pillars.ox + (P.pillars.sx >> 1); L.oz = P.pillars.oz + (P.pillars.sz >> 1); }
    if (L.algo === 'strip') { L.alongX = r() < 0.5; L.every = 4 + ((r() * 3) | 0); L.len = 3 + ((r() * 2) | 0); L.o = (r() * 6) | 0; }
    L.round = r() < 0.8;
    if (P.water === 'sunk') P.paths = sunkPaths(this, P, r);
    P.sealed = !P.arche && blocks.length >= 10 && r() < SEALED_SHARE ? placeSealed(this, P, r) : null;
    P.room = null;
    if (this.reuseWallSpace && this.noWallStubs && this.cleanTerrain && !this.b1 && !P.arche && !P.sealed && (P.water === 'dry' || P.water === 'pools')) {
      P.room = planPoolRoom(blocks, BLOCK, this.clear, rh01(this.seed, P.a, P.b, 8720));
      if (P.room) { P.water = 'dry'; P.pool = null; P.pillars = null; }   // the room is this region's one pool
    }
    if (this.plan && !this.b1 && this.cleanTerrain) {
      // one rectangle of water or none: every other kind of region water is left dry
      const freq = this.poolFreq ?? 0.6, share = this.poolShare ?? 0.65;
      // only the blocks no hall or reserved ground reaches into: a hall in one corner must not cost the room its pool
      const open = P.sealed ? [] : blocks.filter(([bx, bz]) => {
        for (let z = 0; z < BLOCK; z++) for (let x = 0; x < BLOCK; x++) if (this.clear(bx * BLOCK + x, bz * BLOCK + z)) return false;
        return true;
      });
      P.planned = P.sealed ? { rect: null, why: 'sealed room' } : planRegionPool(open, BLOCK, this.clear, { freq, share, roll: rh01(this.seed, P.a, P.b, 8730), shift: rh01(this.seed, P.a, P.b, 8731) });
      P.water = 'dry'; P.pool = null; P.arche = '';
    }
    // a small pool (4-40 tiles) is railed all round but for a gap, 7 times in 10. The gap is the rim tile (dry floor that
    // nothing will stand on) with the lowest hash, and the rim tiles round it; only the piece of the pool the gap opens
    // onto is railed (columns or walls may cut a pool in pieces)
    if (P.water === 'pools' && P.pool.algo !== 'ca') {
      const inSealed = (x, z) => P.sealed && x >= P.sealed.x - 1 && z >= P.sealed.z - 1 && x <= P.sealed.x + P.sealed.w && z <= P.sealed.z + P.sealed.d;
      const inner = (x, z) => [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].every(([dx, dz]) => this.tileId(x + dx, z + dz) === id);   // off the region's edge
      const standing = (x, z) => inner(x, z) && !this.clear(x, z) && !inSealed(x, z) && !(P.pillars && pillarAt(this.seed, P, x, z)) && !(P.part && partAt(this.seed, P, x, z));
      const water = (x, z) => inShape(this.seed, P, P.pool, x, z) && standing(x, z);   // pool tiles that stay water
      const free = (x, z) => !inShape(this.seed, P, P.pool, x, z) && standing(x, z);
      const pool = [], rim = [];
      for (const [bx, bz] of blocks) for (let z = bz * BLOCK; z < bz * BLOCK + BLOCK; z++) for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++) {
        if (!water(x, z)) continue;
        pool.push([x, z]);
        for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (free(x + dx, z + dz)) rim.push([x + dx, z + dz]);
      }
      P.poolTiles = pool.length;
      if (pool.length >= 4 && pool.length <= SMALL_POOL && rim.length && r() < RAIL_SHARE) {
        let best = rim[0], bv = Infinity;
        for (const [x, z] of rim) { const v = hash2(this.seed, x, z, 8600); if (v < bv) { bv = v; best = [x, z]; } }
        P.rail = { gap: new Set(), pool: new Set() };
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) P.rail.gap.add(tkey(best[0] + dx, best[1] + dz));
        // the piece of the pool beside the gap
        const q = pool.filter(([x, z]) => Math.abs(x - best[0]) + Math.abs(z - best[1]) === 1);
        for (const [x, z] of q) P.rail.pool.add(tkey(x, z));
        for (let k = 0; k < q.length; k++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const x = q[k][0] + dx, z = q[k][1] + dz;
          if (!P.rail.pool.has(tkey(x, z)) && water(x, z)) { P.rail.pool.add(tkey(x, z)); q.push([x, z]); }
        }
        // rails stand only on the pool's outer rim: dry floor from which the region's edge is in reach (not an island)
        P.rail.out = new Set();
        for (const [x0, z0] of rim) {
          const k0 = tkey(x0, z0);
          if (P.rail.out.has(k0)) continue;
          const seen = new Set([k0]), list = [[x0, z0]];
          let out = false;
          for (let k = 0; k < list.length && !out; k++) for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const x = list[k][0] + dx, z = list[k][1] + dz, key = tkey(x, z);
            if (seen.has(key) || inShape(this.seed, P, P.pool, x, z)) continue;
            if (this.tileId(x, z) !== id || list.length > 80) { out = true; break; }
            seen.add(key); list.push([x, z]);
          }
          if (out) P.rail.out.add(k0);
        }
      }
    }
    if (this.params.size > 4000) this.params.clear();
    this.params.set(id, P);
    return P;
  }

  // reuseWallSpace: whether the metre of wall at (wx, wz), side d of region a towards region b, is opened by the plan
  // for the whole shared edge. The plan is made from the edge's own walls in world coordinates and only removes them
  opensDoor(a, b, d, wx, wz) {
    const alongX = d >= 2, st = boundaryStyle(this.seed, a, b, true);
    if (st !== 1 && st !== 2) return false;
    const across = alongX ? wz : wx;
    const cell = (t) => (alongX ? [t, across] : [across, t]);
    const shared = (t) => { const [x, z] = cell(t); return this.tileId(x, z) === a && this.tileId(x + DX4[d], z + DZ4[d]) === b; };
    let t0 = alongX ? wx : wz, t1 = t0;
    const here = t0;
    while (here - t0 < 96 && shared(t0 - 1)) t0--;
    const key = `${a},${b},${d},${across},${t0}`;
    let open = this.doors.get(key);
    if (!open) {
      while (t1 - t0 < 192 && shared(t1 + 1)) t1++;
      const wall = [];
      for (let t = t0; t <= t1; t++) {
        const [x, z] = cell(t), bx = Math.floor(x / BLOCK), bz = Math.floor(z / BLOCK);
        wall.push(this.region(a).forced.get(b) !== segKey(bx, bz, d) && this.edgeStands(st, d, x, z, true));
      }
      open = planDoors(wall, rh01(this.seed, t0, across, 8721));
      if (this.doors.size > 20000) this.doors.clear();
      this.doors.set(key, open);
    }
    return open[here - t0];
  }

  // whether an edge of style st has its metre at (x, z), side d, before doorways: shut segments, holes in a broken wall
  edgeStands(st, d, x, z, clean) {
    if (!(rh01(this.seed, Math.floor(x / BLOCK) * 4 + d, Math.floor(z / BLOCK), 8310) < (clean ? [0, 0.72, 0.94, 0.78] : [0, 0.55, 0.85, 0.7])[st])) return false;
    return !(st === 1 && rh01(this.seed, x, z, 8311) < (clean ? 0.10 : 0.18));
  }

  // the deepest a region's pools go: 0.4, 0.9 or 1.4 m; deeper ones get commoner with tension (as L10 had per room)
  depthOf(P) {
    let d = this.depths.get(P.id);
    if (d === undefined) {
      const u = rh01(this.seed, P.a, P.b, P.big ? 8110 : 8111), v = rh01(this.seed, P.a, P.b, P.big ? 8112 : 8113);
      if (this.cleanTerrain && !this.b1) {
        if (P.pool?.kind === 'shallow') d = 0.36;
        else if (P.arche === 'pillarpool') d = v < 0.15 ? 0.36 : v < 0.60 ? 0.96 : 1.24;
        else d = u < 0.65 ? Math.round((0.96 + v * 0.22) * 50) / 50 : Math.round((1.20 + v * 0.18) * 50) / 50;
      } else {
        d = this.b1 ? (u < 0.3 ? 0.9 : 0.4) : P.arche === 'pillarpool' ? (v < 1 / 3 ? 0.4 : v < 2 / 3 ? 0.9 : 1.4) : u < 0.2 + 0.4 * this.tension() ? (v < 1 / 3 ? 1.4 : 0.9) : 0.4;
      }
      this.depths.set(P.id, d);
    }
    return d;
  }

  // a region's ceiling over its floor at 0: 3-8 m above ground, higher the bigger the region, pushed down by up to half as
  // the tension rises; 2.2-3 m in B1. Never under 2.4 m over a raised floor
  ceilOf(P) {
    let c = this.ceils.get(P.id);
    if (c === undefined) {
      const span = Math.max(P.x1 - P.x0, P.z1 - P.z0) + 1, s = Math.min(1, Math.max(0, (span - 12) / 40));
      const v = 0.75 * s + 0.25 * rh01(this.seed, P.a, P.b, P.big ? 8120 : 8121), squeeze = 1 - 0.5 * this.tension();
      const [lo, hi] = this.b1 ? B1_CEIL : [CEIL_MIN, CEIL_MAX];
      c = lo + (hi - lo) * v * squeeze;
      if (P.up) c = Math.min(hi, Math.max(c, P.up.H + 2.4));
      c = Math.round(c * 20) / 20;
      this.ceils.set(P.id, c);
    }
    return c;
  }

  // World-aligned straight-edged ceiling bands (stride >= 16 m) used when cleanTerrain + ceilSpec are active.
  // Eliminates 4 m Voronoi stair-stepping; stepFreq=0 gives a single flat height, higher values turn straight edges into steps.
  ceilAtTile(wx, wz, P) {
    if (!this.ceilSpec) return this.ceilOf(P);
    const lo = Math.max(this.b1 ? 2.2 : 2.4, Math.min(this.ceilSpec.min, this.ceilSpec.max));
    const hi = Math.max(lo, this.ceilSpec.max);
    const safeLo = P && P.up ? Math.min(hi, Math.max(lo, P.up.H + 2.4)) : lo;
    const base = Math.round(((safeLo + hi) * 0.5) * 20) / 20;
    const freq = this.ceilSpec.stepFreq / 100;
    if (freq <= 0 || hi - safeLo < 0.05) return base;
    // Pick one world-aligned dominant grid axis per large 48 m sector so steps stay long & straight (>= 16 m runs).
    const BAND = 16;
    const bi = Math.floor(wx / BAND), bj = Math.floor(wz / BAND);
    const si = Math.floor(bi / 3), sj = Math.floor(bj / 3);
    const alongX = (hash2(this.seed, si, sj, 8911) & 1) === 0;
    const idx = alongX ? bj : bi;
    // Base tier (0) vs raised/stepped tier (1): each band rolls independently against stepFreq.
    // A single roll per band means adjacent bands transition monotonically with freq from 0% (flat) to 100%.
    const u = rh01(this.seed, idx, alongX ? sj : si, 8912);
    if (u >= freq) return Math.round(safeLo * 20) / 20;
    const highPick = rh01(this.seed, idx, alongX ? sj : si, 8913);
    const h = safeLo + (hi - safeLo) * (0.45 + 0.55 * highPick);
    return Math.round(h * 20) / 20;
  }

  // work out one region of chunk (cx, cz)'s window that is not cached yet; false when there is none
  prepare(cx, cz) {
    const ox = cx * CHUNK - MARGIN, oz = cz * CHUNK - MARGIN;
    const bx0 = Math.floor(ox / BLOCK), bz0 = Math.floor(oz / BLOCK), nb = Math.ceil((ox + W) / BLOCK) - bx0;
    for (let b = 0; b < nb; b++) for (let a = 0; a < nb; a++) {
      const id = this.blockId(bx0 + a, bz0 + b);
      if (!this.params.has(id)) { this.region(id); return true; }
    }
    return false;
  }

  // chunk (cx, cz) of the region floor as a 16×16 grid. clear(x, z) says which world tiles must stay plain dry floor
  // (beside doorways into chunks that are not region floor, the start area's spine)
  chunk(cx, cz) {
    const key = tkey(cx, cz), done = this.ready.get(key);
    if (done) { this.ready.delete(key); return done; }
    const steps = this.chunkSteps(cx, cz, (this.buf ||= windowBuffers()));
    let r;
    do r = steps.next(); while (!r.done);
    return r.value;
  }

  // one stage of chunk (cx, cz) worked out ahead, so no single frame builds a whole chunk; false once it is ready for chunk()
  step(cx, cz) {
    const key = tkey(cx, cz);
    if (this.ready.has(key)) return false;
    if (this.job?.key !== key) this.job = { key, steps: this.chunkSteps(cx, cz, (this.jobBuf ||= windowBuffers())) };
    const r = this.job.steps.next();
    if (!r.done) return true;
    this.job = null;
    if (this.ready.size > 64) this.ready.clear();
    this.ready.set(key, r.value);
    return false;
  }

  *chunkSteps(cx, cz, B) {
    const clear = this.clear;
    const ox = cx * CHUNK - MARGIN, oz = cz * CHUNK - MARGIN, N = W * W;
    for (const k of ['tiles', 'water', 'up', 'form', 'keep', 'shut', 'tt', 'ff', 'wetA', 'pocket', 'stamp', 'baseWall', 'pillarMask', 'boundCol', 'freed', 'route']) B[k].fill(0);
    B.hh.fill(0); B.fixedH.fill(NaN); B.upSize.fill(-1);
    B.rrdir.fill(-1); B.rrise.fill(0);
    const { ids, tiles, water, up, form, keep, fixedH, shut, upSize, tt, hh, ff, wetA, pocket, stamp, baseWall, pillarMask, boundCol, freed, route, rrdir, rrise } = B;
    const regs = new Map();
    {   // region ids block by block
      const bx0 = Math.floor(ox / BLOCK), bz0 = Math.floor(oz / BLOCK), nb = Math.ceil((ox + W) / BLOCK) - bx0;
      const bid = new Float64Array(nb * nb);
      for (let b = 0; b < nb; b++) for (let a = 0; a < nb; a++) {
        const id = this.blockId(bx0 + a, bz0 + b);
        bid[b * nb + a] = id;
        if (!regs.has(id)) regs.set(id, this.region(id));
      }
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) ids[z * W + x] = bid[(Math.floor((oz + z) / BLOCK) - bz0) * nb + Math.floor((ox + x) / BLOCK) - bx0];
    }
    const at = (x, z) => z * W + x;
    const inW = (x, z) => x >= 0 && z >= 0 && x < W && z < W;
    const shapeAt = (P, S, x, z) => (S.algo === 'ca' ? caAt(this.seed, P, ox + x, oz + z) : inShape(this.seed, P, S, ox + x, oz + z));

    // 1. the layers of each tile's own region
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const i = at(x, z), P = regs.get(ids[i]), wx = ox + x, wz = oz + z;
      if (clear(wx, wz)) { keep[i] = 1; continue; }
      if (P.water === 'flooded') water[i] = WATER;
      else if (P.water === 'ankle') water[i] = ANKLE;
      else if (P.water === 'pools' && shapeAt(P, P.pool, x, z)) water[i] = WATER;
      else if (P.water === 'sunk') water[i] = P.paths.has(tkey(wx, wz)) ? WATER : DEEPW;
      else if (this.b1 && !this.cleanTerrain) water[i] = landWater(this.seed, P, wx, wz);
      if (P.up && !water[i] && shapeAt(P, P.up, x, z)) up[i] = 1;
      if (this.b1 && water[i] === WATER) continue;   // B1's channels run on through its walls
      if (!this.cleanTerrain) {
        if (P.pillars && !(this.noScatterPillars && P.pillars.algo === 'scatter') && pillarAt(this.seed, P, wx, wz)) { tiles[i] = WALL; form[i] = P.pillars.round ? FORM_CYL : 0; }
        if (P.part && partAt(this.seed, P, wx, wz)) { tiles[i] = WALL; form[i] = 0; }
      } else if (this.b1 && P.part && partAt(this.seed, P, wx, wz)) {
        // B1 keeps its maze lattice intact (no independent stubs/dashed walls in B1).
        tiles[i] = WALL; form[i] = 0;
      }
    }
    yield;
    // 2. boundaries: drawn on the lower id's side, one tile thick
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const i = at(x, z), id = ids[i];
      if (keep[i]) continue;
      for (let d = 0; d < 4; d++) {
        const nx = x + DX4[d], nz = z + DZ4[d];
        if (!inW(nx, nz)) continue;
        const nb = ids[at(nx, nz)];
        if (nb <= id || (this.b1 && water[i] === WATER && water[at(nx, nz)] === WATER)) continue;
        const wx = ox + x, wz = oz + z, bx = Math.floor(wx / BLOCK), bz = Math.floor(wz / BLOCK), seg = segKey(bx, bz, d);
        const P = regs.get(id);
        if (P.forced.get(nb) === seg) continue;
        const st = boundaryStyle(this.seed, id, nb, this.cleanTerrain && !this.b1);
        if (!this.edgeStands(st, d, wx, wz, this.cleanTerrain && !this.b1)) continue;
        const along = d < 2 ? wz : wx;
        if ((this.reuseWallSpace || this.plan) && this.noWallStubs && this.cleanTerrain && !this.b1 && this.opensDoor(id, nb, d, wx, wz)) continue;
        if (st === 3) {
          if (((along % 2) + 2) % 2 === 0) {
            if (this.cleanTerrain && !this.b1) boundCol[i] = 1;
            else { tiles[i] = WALL; form[i] = FORM_CYL; }
          }
          continue;
        }   // a row of columns
        if (this.plan && this.cleanTerrain && !this.b1) continue;   // plan=1: no free-standing wall runs
        tiles[i] = WALL; form[i] = 0;
      }
    }
    // the deep water of a sunken-walkway region keeps a 2-tile shallow rim along the region's edge
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const i = at(x, z);
      if (water[i] !== DEEPW) continue;
      let rim = false;
      for (let dz = -2; dz <= 2 && !rim; dz++) for (let dx = -2; dx <= 2; dx++) {
        const a = x + dx, b = z + dz;
        if (inW(a, b) && ids[at(a, b)] !== ids[i]) { rim = true; break; }
      }
      if (rim) water[i] = WATER;
    }
    for (let i = 0; i < N; i++) if (keep[i]) { tiles[i] = FLOOR; water[i] = 0; up[i] = 0; form[i] = 0; }
    if (this.reuseWallSpace && this.noWallStubs && this.cleanTerrain && !this.b1) {
      // pool rooms, then the dry way: the floor 2 m round a doorway (a gap in a walled boundary) takes no pool water,
      // so no door opens straight into a pool. A flooded hall gives way only where the other side is walked dry
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
        const i = at(x, z), P = regs.get(ids[i]);
        const part = P.room && poolRoomTile(P.room, ox + x, oz + z);
        if (part) {
          tiles[i] = part === 'wall' ? WALL : FLOOR; form[i] = 0;
          water[i] = part === 'pool' && this.poolFreq !== 0 && this.poolShare !== 0 ? WATER : 0;
        }
      }
      for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
        const i = at(x, z), P = regs.get(ids[i]);
        if (tiles[i] === WALL) continue;
        for (let d = 0; d < 4; d++) {
          const nb = ids[at(x + DX4[d], z + DZ4[d])];
          if (nb <= ids[i]) continue;
          // a doorway: a gap in a walled edge, or the segment this edge always keeps open, whatever stands on it
          const st = boundaryStyle(this.seed, ids[i], nb, true), wx = ox + x, wz = oz + z;
          if (st !== 1 && st !== 2 && P.forced.get(nb) !== segKey(Math.floor(wx / BLOCK), Math.floor(wz / BLOCK), d)) continue;
          const Q = regs.get(nb), dryside = P.water === 'dry' || P.water === 'pools' || Q.water === 'dry' || Q.water === 'pools';
          if (!dryside) continue;
          for (let dz = -REUSE_DOOR_DRY; dz <= REUSE_DOOR_DRY; dz++) for (let dx = -REUSE_DOOR_DRY; dx <= REUSE_DOOR_DRY; dx++) {
            const a = x + dx, b = z + dz;
            if (!inW(a, b)) continue;
            const j = at(a, b), w = regs.get(ids[j]).water;
            if ((w === 'pools' || w === 'flooded') && !(regs.get(ids[j]).room)) route[j] = 1;
          }
        }
      }
      for (let i = 0; i < N; i++) if (route[i]) water[i] = 0;
    }
    if (this.plan && this.cleanTerrain && !this.b1) {
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
        const i = at(x, z), r = regs.get(ids[i]).planned?.rect, wx = ox + x, wz = oz + z;
        if (r && !keep[i] && wx >= r[0] && wz >= r[1] && wx < r[2] && wz < r[3]) water[i] = WATER;
      }
    }
    // sealed rooms: a closed ring of wall and bars, nothing standing in the tile round it, their own floor inside
    const cleanF1 = this.cleanTerrain && !this.b1;
    const sealedHere = [];
    for (const P of regs.values()) {
      const S = P.sealed;
      if (!S) continue;
      sealedHere.push(S);
      for (let z = S.z - 1; z <= S.z + S.d; z++) for (let x = S.x - 1; x <= S.x + S.w; x++) {
        const lx = x - ox, lz = z - oz;
        if (!inW(lx, lz)) continue;
        const i = at(lx, lz), ring = x === S.x || z === S.z || x === S.x + S.w - 1 || z === S.z + S.d - 1;
        shut[i] = 1;
        if (x < S.x || z < S.z || x >= S.x + S.w || z >= S.z + S.d) {
          // The reserved outer walkway cannot receive stairs. Keep it dry instead of trapping narrow deep strips.
          if (cleanF1) water[i] = 0;
          if (tiles[i] === WALL) tiles[i] = FLOOR;
          form[i] = 0; continue;
        }
        up[i] = 0; form[i] = 0;
        if (ring) { tiles[i] = sealedRing(S, x, z); water[i] = 0; continue; }
        tiles[i] = FLOOR;
        water[i] = S.inner === 'deep' ? DEEPW : S.inner === 'shallow' ? WATER : 0;
        if (S.inner === 'empty') fixedH[i] = -1.2;
      }
    }
    // a raised floor stays a tile away from any water, so the step between them is never more than one
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const i = at(x, z);
      if (!up[i]) continue;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        const a = x + dx, b = z + dz;
        if (inW(a, b) && water[at(a, b)]) up[i] = 0;
      }
    }
    const smallPool = cleanF1 ? new Uint8Array(tt.length) : null;
    // cleanTerrain: remove tiny isolated water flecks (< 4 tiles) clipped off by walls or boundaries so pools stay whole
    if (this.cleanTerrain) {
      const vis = B.stamp, q = B.q;
      vis.fill(0);
      let markId = 0;
      for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
        const i0 = at(x, z);
        if (water[i0] !== WATER || tiles[i0] === WALL || shut[i0] || vis[i0]) continue;
        const P = regs.get(ids[i0]);
        if (P.water === 'sunk') continue;
        markId++;
        let qn = 1, edge = false;
        q[0] = i0; vis[i0] = markId;
        for (let k = 0; k < qn; k++) {
          const ci = q[k], cx2 = ci % W, cz2 = (ci / W) | 0;
          for (let d = 0; d < 4; d++) {
            const nx = cx2 + DX4[d], nz = cz2 + DZ4[d];
            if (!inW(nx, nz)) { edge = true; continue; }
            const j = at(nx, nz);
            if (vis[j] || tiles[j] === WALL || shut[j] || ids[j] !== ids[i0]) continue;
            if (water[j] === WATER || water[j] === DEEPW) { vis[j] = markId; q[qn++] = j; }
          }
        }
        const minComp = (this.cleanTerrain && !this.b1) ? (P.pool?.kind === 'channel' ? 16 : 36) : 4;
        if (!edge && qn < minComp) {
          for (let k = 0; k < qn; k++) water[q[k]] = 0;
          if (this.cleanTerrain && !this.b1) this.recordFallback('clipped-pool-removed');
        }
      }
      vis.fill(0);
      if (!this.b1) {
        // Straighten clipped rectangular shorelines: remove single-tile tongues, 1-tile slits, and 2x2 diagonal pinches.
        cleanShoreline(regs, ids, tiles, water, keep, shut, route, at, inW);
      }
      // Plan B (cleanTerrain): reserve main walls, region boundaries, doorways, keep-clear paths, sealed rooms,
      // and shoreline first; then place whole pillars and (unless noShortWalls) whole straight/L short walls with >= 2 m clearance.
      placeCleanStructures(this.seed, this.b1, this.noScatterPillars, this.noShortWalls, regs, ox, oz, ids, tiles, water, form, keep, shut, baseWall, pillarMask, boundCol, at, inW);
      // after the columns, so that clearing a stub does not free room for a new one
      if ((this.reuseWallSpace || this.plan) && this.noWallStubs && !this.b1) {
        const framed = (i) => { const r = regs.get(ids[i]).room; return r && poolRoomTile(r, ox + (i % W), oz + ((i / W) | 0)) === 'wall'; };
        openDiagonals(tiles, baseWall, shut, framed, at);
      }
      if (this.noWallStubs && !this.b1) removeWallStubs(tiles, baseWall, shut, stamp, B.q, at, inW, freed);
      if (this.reuseWallSpace && this.noWallStubs && !this.b1 && this.poolFreq !== 0 && this.poolShare !== 0) {
        extendPools(regs, ids, tiles, water, up, keep, shut, route, freed, ox, oz, at, inW, this.reused);
      }
      if (!this.b1) {
        // Post-structure cleanup: remove any isolated non-sealed puddles < 36 m² (< 16 m² for channels) clipped by walls/columns.
        vis.fill(0);
        let mk2 = 0;
        for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
          const i0 = at(x, z);
          if (!water[i0] || tiles[i0] === WALL || shut[i0] || vis[i0]) continue;
          const P = regs.get(ids[i0]);
          if (P.water === 'sunk') continue;
          mk2++;
          let qn = 1, edge = false;
          q[0] = i0; vis[i0] = mk2;
          for (let k = 0; k < qn; k++) {
            const ci = q[k], cx2 = ci % W, cz2 = (ci / W) | 0;
            for (let d = 0; d < 4; d++) {
              const nx = cx2 + DX4[d], nz = cz2 + DZ4[d];
              if (!inW(nx, nz)) { edge = true; continue; }
              const j = at(nx, nz);
              if (vis[j] || tiles[j] === WALL || shut[j]) continue;
              if (water[j]) { vis[j] = mk2; q[qn++] = j; }
            }
          }
          const minA = P.pool?.kind === 'channel' ? 16 : 36;
          if (!edge && qn < minA) {
            for (let k = 0; k < qn; k++) water[q[k]] = 0;
            this.recordFallback('post-structure-puddle-removed');
          } else if (!edge && qn < 96) {
            for (let k = 0; k < qn; k++) smallPool[q[k]] = 1;
          }
        }
        vis.fill(0);
      }
    }
    yield;
    // halls go down last, over whatever the regions drew: a dry moat, a wall ring with its doors, and inside either a
    // composition or (for an author room, which brings its own surfaces and collision) bare level floor
    if (this.plan && !this.b1) {
      // a planned pool is written back whole, whatever the columns and cleanups did: nothing stands in it or 1 m round it
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
        const i = at(x, z), r = regs.get(ids[i]).planned?.rect, wx = ox + x, wz = oz + z;
        if (!r || wx < r[0] - 1 || wz < r[1] - 1 || wx >= r[2] + 1 || wz >= r[3] + 1) continue;
        tiles[i] = FLOOR; form[i] = 0; up[i] = 0; fixedH[i] = NaN;
        water[i] = wx >= r[0] && wz >= r[1] && wx < r[2] && wz < r[3] ? WATER : 0;
      }
      for (const h of this.halls(ox, oz, ox + W, oz + W)) {
        const C = h.kind === 'comp' ? COMPOSITIONS[h.id] : null;
        for (let wz = Math.max(oz, h.z); wz < Math.min(oz + W, h.z + h.D); wz++) for (let wx = Math.max(ox, h.x); wx < Math.min(ox + W, h.x + h.W); wx++) {
          const i = at(wx - ox, wz - oz), u = wx - h.ix, v = wz - h.iz;
          const ring = u >= -1 && v >= -1 && u <= Math.ceil(h.w) && v <= Math.ceil(h.d);
          let part = 'floor';
          if (ring && C) part = compositionTile(C, u, v);
          else if (ring) part = (u < 0 || v < 0 || u >= Math.ceil(h.w) || v >= Math.ceil(h.d)) && !h.door?.has(`${u},${v}`) ? 'wall' : 'floor';
          tiles[i] = part === 'wall' ? WALL : FLOOR; form[i] = 0; up[i] = 0; shut[i] = 0; fixedH[i] = part === 'ankle' ? -HALL_ANKLE : NaN;
          water[i] = part === 'water' ? WATER : part === 'ankle' ? ANKLE : 0;
        }
      }
    }
    // 3. heights: pools step down from their rim, raised floors climb from their edge; both count a region boundary as an
    // edge, so two regions' pools (or raised floors) of different depths meet at the rim height
    let dists = 0;
    const distTo = (inside) => {
      const dist = (dists ^= 1) ? B.dW : B.dU, q = B.q;
      let qn = 0;
      dist.fill(-1);
      for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
        const i = at(x, z);
        if (!inside(i)) continue;
        for (let d = 0; d < 4; d++) {
          const a = x + DX4[d], b = z + DZ4[d];
          if (inW(a, b) && (!inside(at(a, b)) || ids[at(a, b)] !== ids[i])) { dist[i] = 1; q[qn++] = i; break; }
        }
      }
      for (let k = 0; k < qn; k++) {
        const i = q[k], x = i % W, z = (i / W) | 0;
        if (dist[i] >= 6) continue;
        for (let d = 0; d < 4; d++) {
          const a = x + DX4[d], b = z + DZ4[d];
          if (!inW(a, b)) continue;
          const j = at(a, b);
          if (inside(j) && dist[j] < 0 && ids[j] === ids[i]) { dist[j] = dist[i] + 1; q[qn++] = j; }
        }
      }
      return dist;
    };
    const wet = (i) => water[i] === WATER && tiles[i] !== WALL;
    const dW = distTo((i) => water[i] === WATER || water[i] === DEEPW), dU = distTo((i) => up[i] === 1);

    // a ledge platform of under 12 tiles might get no half step: it steps up like any raised floor instead. Platforms are
    // labelled once; one that runs to the window's edge counts as big
    const smallUp = (i0) => {
      if (upSize[i0] < 0) {
        const q = B.q;
        let qn = 1;
        q[0] = i0;
        upSize[i0] = 0;
        let edge = false;
        for (let k = 0; k < qn; k++) {
          const x = q[k] % W, z = (q[k] / W) | 0;
          for (let d = 0; d < 4; d++) {
            const a2 = x + DX4[d], b2 = z + DZ4[d];
            if (!inW(a2, b2)) { edge = true; continue; }
            const j = at(a2, b2);
            if (up[j] && ids[j] === ids[i0] && upSize[j] < 0) { upSize[j] = 0; q[qn++] = j; }
          }
        }
        const size = edge ? 1 << 20 : qn;
        for (let k = 0; k < qn; k++) upSize[q[k]] = size;
      }
      return upSize[i0] < 12;
    };
    yield;
    // 4. every window tile's final type and height
    ff.set(form);
    for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
      const i = at(x, z), P = regs.get(ids[i]);
      if (tiles[i] === WALL || tiles[i] === BARS) {
        tt[i] = tiles[i];
        // Record pre-column shoreline water state and floor height on round columns so chunkmesh and v1-water
        // share one source of truth (dry shoreline columns stay dry; submerged columns stay wet with no hole).
        if (this.cleanTerrain && tiles[i] === WALL && (form[i] & FORM_CYL)) {
          if (water[i] === WATER) {
            wetA[i] = 1;
            const depth = P.water === 'sunk' ? 0.4 : this.depthOf(P);
            if (this.b1) {
              const dd = dW[i] < 0 ? 6 : dW[i];
              const h = -Math.min(0.4 + POOL_STEP * (dd - 1), depth > 0.41 ? depth + 0.02 : 0.4);
              hh[i] = Math.abs(h - SHALLOW_FLOOR) < 0.01 ? SHALLOW_FLOOR : h;
            } else {
              // Flat pool bottom with vertical walls (no concentric stepped rings).
              hh[i] = depth > 0.41 ? -(depth + 0.02) : SHALLOW_FLOOR;
            }
            if (hh[i] < SHALLOW_FLOOR - 0.01) ff[i] |= FORM_DEEPER;
          } else if (water[i] === DEEPW) {
            wetA[i] = 1;
            hh[i] = DEEP_FLOOR;
          } else if (water[i] === ANKLE) {
            wetA[i] = 1;
            hh[i] = -P.ankle;
          } else {
            wetA[i] = 0;
            hh[i] = 0;
          }
        }
        continue;
      }
      if (water[i] === DEEPW) { tt[i] = DEEP; hh[i] = DEEP_FLOOR; continue; }
      if (wet(i)) {
        const depth = P.water === 'sunk' ? 0.4 : this.depthOf(P);
        if (this.cleanTerrain && !this.b1) {
          // Two-flat-bottom pool layout (single-side shallow shelf + smooth continuous ramp + flat deep bottom),
          // computed deterministically from region pool rect P.pool.rects[0] so chunk load order never differs.
          const deepH = depth > 0.41 ? -(depth + 0.02) : SHALLOW_FLOOR;
          const R0 = P.water === 'pools' && P.pool?.rects?.length ? P.pool.rects[0] : null;
          const rw = R0 ? R0[2] - R0[0] + 1 : 0, rd = R0 ? R0[3] - R0[1] + 1 : 0;
          if (R0 && depth >= 0.88 && Math.max(rw, rd) >= 7) {
            const alongX = rw >= rd;
            const span = alongX ? rw : rd;
            // Use SHALLOW_FLOOR (-0.40 m) so shelf water level (-0.40 + 0.38 = -0.02) matches DEEP_WATER exactly (no seam!).
            const shelfH = SHALLOW_FLOOR;
            const drop = shelfH - deepH;
            const rampLen = drop > 0.80 ? 3 : 2;
            const shelfLen = Math.max(2, Math.min(span - rampLen - 3, Math.round(span * 0.24)));
            const flip = (hash2(this.seed, P.a, P.b, 8711) & 1) === 1;
            const wx = ox + x, wz = oz + z;
            const u = alongX ? (flip ? R0[2] - wx : wx - R0[0]) : (flip ? R0[3] - wz : wz - R0[1]);
            if (u < shelfLen) {
              tt[i] = SHALLOW;
              hh[i] = shelfH;
            } else if (u < shelfLen + rampLen) {
              const rise = drop / rampLen;
              const k = u - shelfLen;
              tt[i] = RAMP;
              hh[i] = deepH + (rampLen - 1 - k) * rise;
              rrise[i] = rise;
              rrdir[i] = alongX ? (flip ? 0 : 1) : (flip ? 2 : 3);
              wetA[i] = 1;
            } else {
              tt[i] = SHALLOW;
              hh[i] = deepH;
              ff[i] |= FORM_DEEPER;
            }
            continue;
          }
          tt[i] = SHALLOW;
          hh[i] = deepH;
        } else {
          tt[i] = SHALLOW;
          const dd = dW[i] < 0 ? 6 : dW[i];
          const h = -Math.min(0.4 + POOL_STEP * (dd - 1), depth > 0.41 ? depth + 0.02 : 0.4);   // depth counted from the surface (-0.02)
          hh[i] = Math.abs(h - SHALLOW_FLOOR) < 0.01 ? SHALLOW_FLOOR : h;
        }
        if (hh[i] < SHALLOW_FLOOR - 0.01) ff[i] |= FORM_DEEPER;
        continue;
      }
      tt[i] = FLOOR;
      if (fixedH[i] === fixedH[i]) { hh[i] = fixedH[i]; if (this.plan && water[i] === ANKLE) wetA[i] = 1; continue; }
      if (water[i] === ANKLE) { hh[i] = -P.ankle; wetA[i] = 1; continue; }
      if (!up[i]) continue;
      // a ledge: 0.55 m all over, too high to climb but a step down, with a half step every few tiles along its edge
      if (P.up.ledge && !smallUp(i)) hh[i] = dU[i] === 1 && mod(ox + x + oz + z, LEDGE_EVERY) === 0 ? LEDGE_H / 2 : LEDGE_H;
      else hh[i] = Math.min(P.up.H, RAISE_STEP * (dU[i] < 0 ? 6 : dU[i]));
    }
    yield;
    // 4b. For cleanTerrain 1F, carve 2 m wide pool stairs BEFORE pocket-filling so deep pools with stairs are never mistaken for shut-in pockets.
    if (cleanF1) {
      addFlatPoolStairs(this.seed, ox, oz, tt, hh, ff, wetA, rrdir, rrise, shut, keep, stamp, B.q, at, inW, (rs) => this.recordFallback(rs));
    }
    // pockets: a few tiles that walls, columns and ledges happen to shut in, no way into them from 10 tiles off (walked
    // backwards from the tile: who can step onto it). They are filled in as wall. Sealed rooms are shut in on purpose
    // pocket: 0 unknown, 1 reachable, 2 shut in
    const standable = (i) => (tt[i] === FLOOR || tt[i] === SHALLOW || (cleanF1 && tt[i] === RAMP)) && !shut[i];
    const POCKET_R = this.b1 ? MARGIN - 1 : 10;   // B1's mazes shut bigger pockets in
    let round = 0;
    const resolve = (i0) => {
      const x0 = i0 % W, z0 = (i0 / W) | 0, seen = B.seen;
      let sn = 1;
      seen[0] = i0;
      stamp[i0] = ++round;
      let open = false;
      for (let k = 0; k < sn && !open; k++) {
        const i = seen[k], x = i % W, z = (i / W) | 0;
        if (pocket[i] === 1 || Math.max(Math.abs(x - x0), Math.abs(z - z0)) >= POCKET_R || keep[i]) { open = true; break; }
        for (let d = 0; d < 4; d++) {
          const a = x + DX4[d], b = z + DZ4[d];
          if (!inW(a, b)) { open = true; break; }
          const j = at(a, b);
          if (stamp[j] === round || !standable(j)) continue;
          const okStep = cleanF1 && (tt[j] === RAMP || tt[i] === RAMP)
            ? canStepH(hh[j] + (tt[j] === RAMP ? rrise[j] * rampFrac(rrdir[j], (x - a) > 0 ? 1 : (x - a) < 0 ? 0 : 0.5, (z - b) > 0 ? 1 : (z - b) < 0 ? 0 : 0.5) : 0), hh[i] + (tt[i] === RAMP ? rrise[i] * rampFrac(rrdir[i], (a - x) > 0 ? 1 : (a - x) < 0 ? 0 : 0.5, (b - z) > 0 ? 1 : (b - z) < 0 ? 0 : 0.5) : 0))
            : canStepH(hh[j], hh[i]);
          if (!okStep) continue;
          stamp[j] = round; seen[sn++] = j;
        }
      }
      // the tiles seen can all step their way onto i0: if i0 is shut in, so are they; if not, only i0 is known reachable
      if (open) pocket[i0] = 1; else for (let k = 0; k < sn; k++) pocket[seen[k]] = 2;
    };
    for (let z = MARGIN - 1; z <= MARGIN + CHUNK; z++) for (let x = MARGIN - 1; x <= MARGIN + CHUNK; x++) {
      const i = at(x, z);
      if (standable(i) && !pocket[i]) resolve(i);
      if (pocket[i] === 2) { tt[i] = WALL; hh[i] = 0; ff[i] = 0; wetA[i] = 0; rrdir[i] = -1; rrise[i] = 0; }
    }

    // 5. the chunk itself
    const g = newGrid(CHUNK);
    g.ox = 0; g.oz = 0;
    g.kind = 'region';
    g.regions = new Set();
    g.ceilT = new Float32Array(CHUNK * CHUNK);
    for (let z = 0; z < CHUNK; z++) for (let x = 0; x < CHUNK; x++) {
      const i = at(x + MARGIN, z + MARGIN), li = z * CHUNK + x, P = regs.get(ids[i]);
      g.regions.add(ids[i]);
      g.ceilT[li] = this.ceilSpec ? this.ceilAtTile(cx * CHUNK + x, cz * CHUNK + z, P) : this.ceilOf(P);
      g.tiles[li] = tt[i]; g.h[li] = hh[i]; g.form[li] = ff[i]; g.wet[li] = wetA[i];
      if (rrdir[i] >= 0) { g.rdir[li] = rrdir[i]; g.rise[li] = rrise[i]; }
      // cleanTerrain 1F derives rails solely from final shoreline and access ramps (including chunk seams).
      if (cleanF1) {
        if (walkable(tt[i]) && tt[i] !== SPIRAL && (!shut[i] || tt[i] === FLOOR)) {
          const wx = x + MARGIN, wz = z + MARGIN;
          const topW = (idx, fx, fz) => {
            const t = tt[idx];
            if (t === WALL || t === VOID) return null;
            if (t === RAMP && rrdir[idx] >= 0) return hh[idx] + rrise[idx] * rampFrac(rrdir[idx], fx, fz);
            return hh[idx];
          };
          for (let d = 0; d < 4; d++) {
            const dx = DX4[d], dz = DZ4[d], nx = wx + dx, nz = wz + dz;
            const j = at(nx, nz), tb = tt[j];
            if (shut[j] || tb === SPIRAL || tb === WALL || tb === VOID || tb === DEEP || tb === BARS || tb === COLS) continue;
            const [x0, z0, x1, z1] = edgeOf(x, z, d);
            const a0 = topW(i, x0 - x - dx * 0.02, z0 - z - dz * 0.02);
            const a1 = topW(i, x1 - x - dx * 0.02, z1 - z - dz * 0.02);
            const b0 = topW(j, x0 - (x + dx) + dx * 0.02, z0 - (z + dz) + dz * 0.02);
            const b1 = topW(j, x1 - (x + dx) + dx * 0.02, z1 - (z + dz) + dz * 0.02);
            if (a0 === null || b0 === null) continue;
            const drop = (a0 - b0 + a1 - b1) / 2;
            if (drop >= 0.7 - 1e-6) {
              // Keep small pools and medium drops open through the later facility autoRails pass too.
              if ((tb === SHALLOW || (tb === RAMP && wetA[j])) &&
                  ((smallPool[j] && (tt[i] === FLOOR || wetA[i])) || (tt[i] === FLOOR && drop < 1.2))) {
                g.noRail.push({ x0, z0, x1, z1 });
                continue;
              }
              g.rails.push({ x0, z0, x1, z1, y0: a0, y1: a1, ax: x, az: z });
            }
          }
        }
        continue;
      }
      // the rail round a small pool: on every edge between its dry floor and its water, but for the gap
      if (!P.rail || tt[i] !== FLOOR || shut[i]) continue;
      for (let d = 0; d < 4; d++) {
        const j = at(x + MARGIN + DX4[d], z + MARGIN + DZ4[d]);
        if (ids[j] !== ids[i] || tt[j] !== SHALLOW || water[j] !== WATER || shut[j]) continue;
        const jx = cx * CHUNK + x + DX4[d], jz = cz * CHUNK + z + DZ4[d];
        const k = tkey(cx * CHUNK + x, cz * CHUNK + z);
        if (P.rail.gap.has(k) || !P.rail.out.has(k) || !P.rail.pool.has(tkey(jx, jz))) continue;
        const [x0, z0, x1, z1] = edgeOf(x, z, d);
        g.rails.push({ x0, z0, x1, z1, y0: hh[i], y1: hh[i], ax: x, az: z });
      }
    }
    yield;
    // 6. lamps: every region's own pattern, kept 0.5 m clear of walls and columns and never overlapping each other.
    // Each lamp is listed in grid-local coordinates (it may reach outside the chunk): `lamps` holds the ones that touch the
    // chunk, `glow` every one close enough to light it
    const cands = [];
    for (const P of regs.values()) lampCandidates(this.seed, P, ox, oz, W, cands);
    const okTile = (x, z) => inW(x, z);
    const m = this.b1 ? 0 : 1;   // B1's corridors are too narrow to keep lamps a tile off their walls
    const lampOk = (l) => {
      for (let z = l.z - m; z < l.z + l.d + m; z++) for (let x = l.x - m; x < l.x + l.w + m; x++) {
        const lx = x - ox, lz = z - oz;
        if (!okTile(lx, lz)) return false;
        if (tt[at(lx, lz)] === WALL) return false;
      }
      for (let z = l.z; z < l.z + l.d; z++) for (let x = l.x; x < l.x + l.w; x++) if (ids[at(x - ox, z - oz)] !== l.region || keep[at(x - ox, z - oz)] || shut[at(x - ox, z - oz)]) return false;
      if (!l.along) return true;
      // a lamp along walls and pool rims: a wall, or water beside dry floor, 2 m from it
      for (let z = l.z - 2; z <= l.z + 2; z++) for (let x = l.x - 2; x <= l.x + 2; x++) {
        const lx = x - ox, lz = z - oz;
        if (!okTile(lx, lz)) continue;
        const i = at(lx, lz);
        if (tiles[i] === WALL) return true;
        if (water[i] === WATER && okTile(lx + 1, lz) && !water[at(lx + 1, lz)]) return true;
        if (water[i] === WATER && okTile(lx, lz + 1) && !water[at(lx, lz + 1)]) return true;
      }
      return false;
    };
    const fine = cands.filter(lampOk);
    // lamps keep half a metre apart, and LAMP_CLEAR (2 m) off a skylight's patch; a skylight wins over any lamp
    const clash = (p, q) => { const m = p.sky || q.sky ? 2 : 0.5; return p.x - m < q.x + q.w && q.x - m < p.x + p.w && p.z - m < q.z + q.d && q.z - m < p.z + p.d; };
    const kept = fine.filter((p) => !fine.some((q) => q !== p && q.pri > p.pri && clash(p, q)))
      .filter((p) => !this.cleanTerrain || p.sky || hash2(this.seed, p.x, p.z, 8517) / 4294967296 < 0.55);
    const cx0 = cx * CHUNK, cz0 = cz * CHUNK;
    const mineAt = (x, z) => x >= cx0 && z >= cz0 && x < cx0 + CHUNK && z < cz0 + CHUNK;
    for (const S of sealedHere) {   // its own lamp over the inside, its record and its toy go to the chunk holding its middle
      if (S.w >= 5 && S.d >= 5) kept.push({ x: S.x + 2, z: S.z + 2, w: S.w - 4, d: S.d - 4, round: false, lit: true });
      if (!mineAt(Math.floor(S.x + S.w / 2), Math.floor(S.z + S.d / 2))) continue;
      g.sealed.push({ x: S.x - cx0, z: S.z - cz0, w: S.w, d: S.d });
      if (S.inner === 'shallow') g.floaters.push({ x: S.x + S.w / 2 - cx0, z: S.z + S.d / 2 - cz0, y: SHALLOW_FLOOR + SHALLOW_DEPTH, kind: 'ring', phase: S.phase, color: S.color });
    }
    g.glow = [];
    for (const l of kept) {
      if (l.sky) {   // a skylight: every chunk its patch of light reaches is lit by it, the one holding its middle draws it
        const x = l.x + l.w / 2 - cx0, z = l.z + l.d / 2 - cz0, hw = l.w / 2 + 1.6, hd = l.d / 2 + 1.6;
        if (x + hw > 0 && x - hw < CHUNK && z + hd > 0 && z - hd < CHUNK) g.suns.push({ x, z, w: l.w, d: l.d, wx: x, wz: z, sky: true, own: mineAt(Math.floor(l.x + l.w / 2), Math.floor(l.z + l.d / 2)) });
        continue;
      }
      const loc = { x: l.x - cx0, z: l.z - cz0, w: l.w, d: l.d, k: l.lit ? 1 : 0, round: l.round };
      if (loc.x + loc.w > -8 && loc.x < 24 && loc.z + loc.d > -8 && loc.z < 24) g.glow.push(loc);
      if (loc.x + loc.w > 0 && loc.x < CHUNK && loc.z + loc.d > 0 && loc.z < CHUNK) g.lamps.push(loc);
    }
    return g;
  }
}

// a sealed room in the region: 5-10 m a side and 2 tiles clear of its edge and of tiles that must stay clear. Three kinds:
// a walled room with barred openings in 2-4 of its walls, three walls and one side all bars, or a 5 × 5 box with two
// walls and two sides of bars (the old barred box, now against walls). Inside: an empty pool, shallow water with a ring
// floating in it, or deep water
function placeSealed(self, P, r) {
  const kind = weighted(r, [['windows', 5], ['open3', 3], ['corner', 2]]);
  for (let t = 0; t < 16; t++) {
    const [bx, bz] = P.blocks[(r() * P.blocks.length) | 0];
    const w = kind === 'corner' ? 5 : 5 + ((r() * 6) | 0), d = kind === 'corner' ? 5 : 5 + ((r() * 6) | 0);
    const x = bx * BLOCK + ((r() * BLOCK) | 0), z = bz * BLOCK + ((r() * BLOCK) | 0);
    let ok = true;
    for (let zz = z - 2; zz < z + d + 2 && ok; zz++) for (let xx = x - 2; xx < x + w + 2; xx++) {
      if (self.tileId(xx, zz) !== P.id || self.clear(xx, zz)) { ok = false; break; }
    }
    if (!ok) continue;
    const S = { x, z, w, d, kind, inner: pick(r, ['empty', 'shallow', 'deep']), phase: r() * TAU, color: (r() * 4) | 0 };
    S.open = (r() * 4) | 0;   // open3: the barred side; corner: the first of its two barred sides (the next one round is the other)
    S.windows = [0, 1, 2, 3].map((side) => {   // windows: per side, [first, last] tile along it, or null
      if (side !== S.open && r() < 0.35) return null;
      const L = side < 2 ? d : w, len = 2 + ((r() * 2) | 0), a = 1 + ((r() * Math.max(1, L - len - 2)) | 0);
      return [a, Math.min(L - 2, a + len - 1)];
    });
    return S;
  }
  return null;
}

// the ring tile of a sealed room at (x, z): WALL or BARS. Sides: 0 east, 1 west, 2 south, 3 north
function sealedRing(S, x, z) {
  const sides = [];
  if (x === S.x + S.w - 1) sides.push(0);
  if (x === S.x) sides.push(1);
  if (z === S.z + S.d - 1) sides.push(2);
  if (z === S.z) sides.push(3);
  if (sides.length > 1) return WALL;   // corners are wall
  const s = sides[0], t = s < 2 ? z - S.z : x - S.x;
  if (S.kind === 'open3') return s === S.open ? BARS : WALL;
  if (S.kind === 'corner') return s === S.open || s === [2, 3, 1, 0][S.open] ? BARS : WALL;
  const win = S.windows[s];
  return win && t >= win[0] && t <= win[1] ? BARS : WALL;
}

const segKey = (bx, bz, d) => (bx + 65536) * 524288 + (bz + 65536) * 4 + d;
const tkey = (x, z) => (x + 1048576) * 2097152 + (z + 1048576);

// reuseWallSpace (plan A): where a stub stood beside a plain pool, move that straight bank out by 1 m into the
// freed floor. Banks are taken in world-aligned pieces of REUSE_SEG, so every chunk that shows part of a piece sees
// the whole of it, and every choice reads the water as it was before any piece moved. REUSE_DRY rows of level dry
// floor must remain behind a moved bank: no way gets narrower than that and no two pools meet.
const REUSE_DOOR_DRY = 2;
const REUSE_SEG = 5, REUSE_MIN = 4, REUSE_DRY = 3;
function extendPools(regs, ids, tiles, water, up, keep, shut, route, freed, ox, oz, at, inW, log) {
  const was = water.slice();
  const dry = (x, z) => inW(x, z) && tiles[at(x, z)] === FLOOR && !was[at(x, z)] && !up[at(x, z)] && !shut[at(x, z)];
  const moved = [];
  for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {   // from the pool towards the floor
    const ax = dz ? 1 : 0, az = dx ? 1 : 0;                     // along the bank
    const fits = (x, z) => {
      if (!dry(x, z) || keep[at(x, z)] || route[at(x, z)] || !inW(x - dx, z - dz)) return false;
      const i = at(x, z), j = at(x - dx, z - dz);
      if (was[j] !== WATER || tiles[j] !== FLOOR || shut[j] || ids[j] !== ids[i] || regs.get(ids[i]).water !== 'pools') return false;
      for (let k = 1; k <= REUSE_DRY; k++) if (!dry(x + dx * k, z + dz * k)) return false;
      return true;
    };
    const clearEnd = (x, z) => { for (let k = 0; k <= REUSE_DRY; k++) if (!dry(x + dx * k, z + dz * k)) return false; return true; };
    for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
      const u = ax ? ox + x : oz + z;
      // a run starts at a fitting tile that opens a piece or follows one that does not fit
      if (!fits(x, z) || (mod(u, REUSE_SEG) && fits(x - ax, z - az))) continue;
      let n = 1;
      while (mod(u + n, REUSE_SEG) && fits(x + ax * n, z + az * n)) n++;
      if (n < REUSE_MIN || !clearEnd(x - ax, z - az) || !clearEnd(x + ax * n, z + az * n)) continue;
      const cells = Array.from({ length: n }, (_, k) => at(x + ax * k, z + az * k));
      if (cells.some((i) => freed[i])) moved.push(...cells);
    }
  }
  for (const i of moved) {
    water[i] = WATER;
    log?.add(`${ox + (i % W)},${oz + ((i / W) | 0)}`);
  }
}

// Two walls that meet only at a corner leave a pinch no body passes: one of the pair goes (never a sealed ring,
// a pool room's frame or a placed column), decided on the walls as they were so that every window agrees.
function openDiagonals(tiles, baseWall, shut, framed, at) {
  const was = tiles.slice();
  const loose = (i) => baseWall[i] && !shut[i] && !framed(i);
  for (let z = 0; z < W - 1; z++) for (let x = 0; x < W - 1; x++) {
    const a = at(x, z), b = at(x + 1, z), c = at(x, z + 1), d = at(x + 1, z + 1);
    for (const [p, q, r, s] of [[a, d, b, c], [b, c, a, d]]) {
      if (was[p] !== WALL || was[q] !== WALL || was[r] === WALL || was[s] === WALL) continue;
      const out = loose(p) ? p : loose(q) ? q : -1;
      if (out >= 0) tiles[out] = FLOOR;
    }
  }
}

// Wall runs (8-connected) of STUB_TILES or fewer go: the leftovers of broken and opened boundaries. Sealed
// rooms' rings stay, and so does what placeCleanStructures put down (it is not in baseWall). A run that
// reaches the window's rim may go on outside it, so it stays; STUB_TILES is well under MARGIN, so every chunk
// that shows part of a stub sees the whole of it and they all agree.
const STUB_TILES = 8;
function removeWallStubs(tiles, baseWall, shut, seen, q, at, inW, freed) {
  const stub = (i) => tiles[i] === WALL && baseWall[i] && !shut[i];
  seen.fill(0);
  for (let i0 = 0; i0 < W * W; i0++) {
    if (seen[i0] || !stub(i0)) continue;
    let qn = 1, rim = false;
    q[0] = i0; seen[i0] = 1;
    for (let k = 0; k < qn; k++) {
      const x = q[k] % W, z = (q[k] / W) | 0;
      for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) {
        if (!inW(x + dx, z + dz)) { rim = true; continue; }
        const j = at(x + dx, z + dz);
        if (!seen[j] && stub(j)) { seen[j] = 1; q[qn++] = j; }
      }
    }
    if (!rim && qn <= STUB_TILES) for (let k = 0; k < qn; k++) { tiles[q[k]] = FLOOR; freed[q[k]] = 1; }
  }
}

// 0 open, 1 a broken wall, 2 a wall with openings, 3 a row of columns
export function boundaryStyle(seed, a, b, clean = false) {
  const v = hash2(seed, a | 0, b | 0, 8200) / 4294967296;
  if (clean) return v < 0.08 ? 0 : v < 0.20 ? 1 : v < 0.85 ? 2 : 3;
  return v < 0.35 ? 0 : v < 0.65 ? 1 : v < 0.8 ? 2 : 3;
}

// shape parameters inside the region's box (pools and raised floors)
function shapeParams(r, P, clean = false) {
  const bw = P.x1 - P.x0 + 1, bd = P.z1 - P.z0 + 1;
  const S = {};
  S.rects = [];
  const k = clean ? 1 : 1 + ((r() * 3) | 0);
  for (let i = 0; i < k; i++) {
    const rawW = (clean ? 6 : 3) + ((r() * Math.max(1, bw * 0.55)) | 0);
    const rawD = (clean ? 6 : 3) + ((r() * Math.max(1, bd * 0.55)) | 0);
    const w = clean ? Math.min(Math.max(4, bw - 2), rawW) : rawW;
    const d = clean ? Math.min(Math.max(4, bd - 2), rawD) : rawD;
    const x = P.x0 + 1 + ((r() * Math.max(1, bw - w - 2)) | 0), z = P.z0 + 1 + ((r() * Math.max(1, bd - d - 2)) | 0);
    S.rects.push([x, z, x + w - 1, z + d - 1]);
  }
  S.ex = P.cx + (r() - 0.5) * bw * 0.2; S.ez = P.cz + (r() - 0.5) * bd * 0.2;
  S.rx = Math.max(2.5, bw * (0.2 + r() * 0.25)); S.rz = Math.max(2.5, bd * (0.2 + r() * 0.25));
  S.inner = 0.35 + r() * 0.25;
  S.scale = 4 + r() * 6; S.cut = 0.5 + r() * 0.15;
  S.alongX = r() < 0.5; S.amp = 2 + r() * 4; S.wave = 5 + r() * 7; S.phase = r() * 6.3; S.width = 1 + ((r() * 2) | 0);
  S.fill = 0.47 + r() * 0.06;
  return S;
}

function inShape(seed, P, S, x, z) {
  switch (S.algo) {
    case 'rects': return S.rects.some(([a, b, c, d]) => x >= a && x <= c && z >= b && z <= d);
    case 'disc': return ((x + 0.5 - S.ex) / S.rx) ** 2 + ((z + 0.5 - S.ez) / S.rz) ** 2 <= 1;
    case 'ring': { const q = ((x + 0.5 - S.ex) / S.rx) ** 2 + ((z + 0.5 - S.ez) / S.rz) ** 2; return q <= 1 && q >= S.inner; }
    case 'blob': return vnoise(seed, P.salt, x, z, S.scale) > S.cut;
    case 'channel': {   // a meandering channel across the region
      const t = S.alongX ? x : z, c = (S.alongX ? S.ez : S.ex) + S.amp * Math.sin(t / S.wave + S.phase), v = S.alongX ? z + 0.5 : x + 0.5;
      return Math.abs(v - c) <= S.width;
    }
    default: return false;
  }
}

const mod = (a, m) => ((a % m) + m) % m;
const DX4 = [1, -1, 0, 0], DZ4 = [0, 0, 1, -1];   // the four directions, in DIRS order

// cellular-automaton pools: noise smoothed by four rounds of the 5-of-9 rule over the region's box (and 5 tiles round it,
// so every tile of the region comes out whole), worked out once per region
function caAt(seed, P, x, z) {
  if (!P.ca) {
    const x0 = P.x0 - 5, z0 = P.z0 - 5, w = P.x1 - P.x0 + 11, d = P.z1 - P.z0 + 11;
    let g = new Uint8Array(w * d);
    for (let k = 0; k < w * d; k++) g[k] = rh01(seed, x0 + (k % w), z0 + ((k / w) | 0), P.salt) < P.pool.fill ? 1 : 0;
    for (let it = 0; it < 4; it++) {
      const nx = new Uint8Array(w * d);
      for (let b = 1; b < d - 1; b++) for (let a = 1; a < w - 1; a++) {
        let sum = 0;
        for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) sum += g[(b + dz) * w + a + dx];
        nx[b * w + a] = sum >= 5 ? 1 : 0;
      }
      g = nx;
    }
    P.ca = { g, x0, z0, w, d };
  }
  const C = P.ca, a = x - C.x0, b = z - C.z0;
  return a >= 0 && b >= 0 && a < C.w && b < C.d && C.g[b * C.w + a] === 1;
}

function pillarAt(seed, P, x, z) {
  const C = P.pillars;
  if (C.algo === 'grid') return mod(x - C.ox, C.sx) === 0 && mod(z - C.oz, C.sz) === 0 && hash2(seed, x, z, 8400) / 4294967296 >= C.miss;
  if (C.algo === 'rows') {
    const [u, v] = C.alongX ? [x, z] : [z, x];
    return mod(v - C.o, C.every) === 0 && mod(u, C.gap + 1) === 0;
  }
  if (C.algo === 'scatter') {   // one column somewhere inside each cell, never on its last row or column
    const ci = Math.floor(x / C.cell), cj = Math.floor(z / C.cell);
    if (hash2(seed, ci, cj, 8401) / 4294967296 >= C.p) return false;
    const px = ci * C.cell + (hash2(seed, ci, cj, 8402) % (C.cell - 1)), pz = cj * C.cell + (hash2(seed, ci, cj, 8403) % (C.cell - 1));
    return x === px && z === pz;
  }
  return false;
}

// Place 2 m wide straight access ramps on deep flat-bottomed pools (hh < -STEP_UP).
// If no legal 2 m ramp fits on a pool component (or it lacks straight dry shore), flatten it to SHALLOW_FLOOR
// so players can always step back onto dry land.
function addFlatPoolStairs(seed, ox, oz, tt, hh, ff, wetA, rrdir, rrise, shut, keep, vis, q, at, inW, onFallback = null) {
  vis.fill(0);
  let mark = 0;
  for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
    const i0 = at(x, z);
    if (vis[i0] || tt[i0] !== SHALLOW || hh[i0] >= -STEP_UP - 0.01 || shut[i0]) continue;
    const poolH = hh[i0];
    mark++;
    const comp = [];
    let qn = 1;
    q[0] = i0; vis[i0] = mark;
    let touchesEdge = false;
    for (let k = 0; k < qn; k++) {
      const ci = q[k], cx2 = ci % W, cz2 = (ci / W) | 0;
      comp.push(ci);
      if (cx2 <= 1 || cz2 <= 1 || cx2 >= W - 2 || cz2 >= W - 2) touchesEdge = true;
      for (let d = 0; d < 4; d++) {
        const nx = cx2 + DX4[d], nz = cz2 + DZ4[d];
        if (!inW(nx, nz)) { touchesEdge = true; continue; }
        const j = at(nx, nz);
        if (vis[j] || tt[j] !== SHALLOW || shut[j] || Math.abs(hh[j] - poolH) > 0.05) continue;
        vis[j] = mark; q[qn++] = j;
      }
    }
    // Use the usable deep area, excluding the shelf. A direct climb to dry land needs no extra stairs.
    if (comp.length < 64 && !touchesEdge) {
      const exitsViaShelf = comp.some((i) => DX4.some((dx, d) => {
        let x = i % W, z = Math.floor(i / W);
        const next = () => {
          x += dx; z += DZ4[d];
          return inW(x, z) ? at(x, z) : -1;
        };
        let j = next(), h = poolH;
        if (tt[j] !== RAMP) return false;
        while (tt[j] === RAMP && wetA[j] && rrdir[j] === d && !shut[j] && Math.abs(hh[j] - h) < 0.01) {
          h += rrise[j];
          j = next();
        }
        if (tt[j] !== SHALLOW || Math.abs(hh[j] - h) > 0.01) return false;
        while (tt[j] === SHALLOW && !shut[j] && Math.abs(hh[j] - h) < 0.01) j = next();
        return tt[j] === FLOOR && !shut[j] && Math.abs(hh[j] - h) <= STEP_UP;
      }));
      if (exitsViaShelf) continue;
    }
    const len = -poolH > 1.0 ? 3 : 2;
    const rise = -poolH / len;
    // Enumerate candidate 2-tile-wide straight shoreline ramp sites leading from dry FLOOR (h=0) into this pool.
    const cands = [];
    for (const ci of comp) {
      const cx2 = ci % W, cz2 = (ci / W) | 0;
      for (let d = 0; d < 4; d++) {
        const dx = DX4[d], dz = DZ4[d];   // inward direction from shore into pool
        const ux = dz ? 1 : 0, uz = dx ? 1 : 0;   // along-shore direction (width = 2)
        const sx = cx2 - dx, sz = cz2 - dz;
        if (!inW(sx, sz)) continue;
        const si = at(sx, sz);
        if (tt[si] !== FLOOR || Math.abs(hh[si]) > 0.02 || shut[si]) continue;
        // Require 2 dry shore tiles, 2 dry landing tiles behind them, and 2x(len+1) open pool tiles ahead.
        let ok = true;
        for (let w2 = 0; w2 < 2 && ok; w2++) {
          const ax = sx + ux * w2, az = sz + uz * w2;
          const bx = ax - dx, bz = az - dz;
          if (!inW(ax, az) || !inW(bx, bz)) { ok = false; break; }
          const ai = at(ax, az), bi = at(bx, bz);
          if (tt[ai] !== FLOOR || Math.abs(hh[ai]) > 0.02 || shut[ai] || keep[ai]) { ok = false; break; }
          if (tt[bi] !== FLOOR || Math.abs(hh[bi]) > 0.02 || shut[bi]) { ok = false; break; }
          for (let s = 1; s <= len + 1; s++) {
            const px = ax + dx * s, pz = az + dz * s;
            if (!inW(px, pz)) { ok = false; break; }
            const pi = at(px, pz);
            if (tt[pi] !== SHALLOW || Math.abs(hh[pi] - poolH) > 0.05 || shut[pi] || keep[pi]) { ok = false; break; }
          }
        }
        if (!ok) continue;
        const wx = ox + sx, wz = oz + sz;
        // Reverse direction so ramp rises from pool bottom toward shore.
        const rdir = d ^ 1;
        cands.push({ sx, sz, dx, dz, ux, uz, rdir, wx, wz, pri: hash2(seed, wx, wz, 8800 + d) });
      }
    }
    if (!cands.length) {
      // Allow a deep pool that already connects via wet RAMP to a shallow shelf to keep its depth.
      let hasRampExit = false;
      for (const ci of comp) {
        const cx2 = ci % W, cz2 = (ci / W) | 0;
        for (let d = 0; d < 4; d++) {
          const nx = cx2 + DX4[d], nz = cz2 + DZ4[d];
          if (inW(nx, nz) && tt[at(nx, nz)] === RAMP && wetA[at(nx, nz)]) { hasRampExit = true; break; }
        }
        if (hasRampExit) break;
      }
      if (!touchesEdge && !hasRampExit) {
        // Cannot fit any valid 2 m ramp in this bounded pool: shallow to SHALLOW_FLOOR so it is directly walkable.
        for (const ci of comp) { hh[ci] = SHALLOW_FLOOR; ff[ci] &= ~FORM_DEEPER; }
        if (onFallback) onFallback('stair-missing-flattened');
      }
      continue;
    }
    // Sort deterministically by world coordinate priority and space out 1..2 stairs per pool.
    cands.sort((a, b) => b.pri - a.pri || a.wx - b.wx || a.wz - b.wz);
    const want = comp.length >= 160 ? 2 : 1;
    const minSep = 10;
    const chosen = [];
    for (const c of cands) {
      if (chosen.length >= want) break;
      if (chosen.some((o) => Math.hypot(o.wx - c.wx, o.wz - c.wz) < minSep)) continue;
      chosen.push(c);
    }
    for (const c of chosen) {
      for (let w2 = 0; w2 < 2; w2++) {
        for (let s = 1; s <= len; s++) {
          const px = c.sx + c.ux * w2 + c.dx * s, pz = c.sz + c.uz * w2 + c.dz * s;
          const pi = at(px, pz);
          // Ramp step s=1 sits right at the shore (highest), s=len touches pool bottom (lowest).
          tt[pi] = RAMP;
          hh[pi] = poolH + (len - s) * rise;
          rrise[pi] = rise;
          rrdir[pi] = c.rdir;
          wetA[pi] = 1;
          ff[pi] &= ~FORM_DEEPER;
        }
      }
    }
  }
}

const CLEAN_CLEAR = 2;   // minimum free floor gap (tiles) between independent structures and main walls/doorways
const DENSITY_CELL = 16; // world-coordinate 16x16 m budget cell for sparse halls
const waterKind = (w) => (w === WATER || w === DEEPW ? 1 : w === ANKLE ? 2 : 0);

// Build clean, contiguous, axis-aligned pool rectangles inside region P targeting `poolShare` of its usable open ground.
// Purely deterministic from P's geometry (no RNG consumption), so raising poolShare monotonically grows the pool
// without altering region selection, pillars, or lamp patterns. Prioritizes one large unbroken rectangle (4 straight sides)
// and only attaches a second wide wing (>= 4 m shared edge) in strongly L-shaped regions.
function buildCleanPoolRects(self, P, poolShare, kind = 'shore') {
  if (poolShare <= 0) return [];
  const bw = P.x1 - P.x0 + 1, bd = P.z1 - P.z0 + 1;
  if (bw < 6 || bd < 6) return [];
  const inSealed = (x, z) => P.sealed && x >= P.sealed.x - 1 && z >= P.sealed.z - 1 && x <= P.sealed.x + P.sealed.w && z <= P.sealed.z + P.sealed.d;
  const usable = (x, z) => self.tileId(x, z) === P.id && !self.clear(x, z) && !inSealed(x, z);
  const blockSet = new Set();
  for (const [bx, bz] of P.blocks) blockSet.add(tkey(bx, bz));
  const hasBlock = (bx, bz) => blockSet.has(tkey(bx, bz));

  // Interior tiles stay at least 1 m inside the region outline so walkways and boundary walls remain clear.
  const canWet = (x, z) => {
    if (!usable(x, z)) return false;
    const bx = Math.floor(x / BLOCK), bz = Math.floor(z / BLOCK);
    const lx = x - bx * BLOCK, lz = z - bz * BLOCK;
    if (lx === 0 && !hasBlock(bx - 1, bz)) return false;
    if (lx === BLOCK - 1 && !hasBlock(bx + 1, bz)) return false;
    if (lz === 0 && !hasBlock(bx, bz - 1)) return false;
    if (lz === BLOCK - 1 && !hasBlock(bx, bz + 1)) return false;
    return true;
  };

  let totalOpen = 0;
  for (const [bx, bz] of P.blocks) {
    for (let z = bz * BLOCK; z < bz * BLOCK + BLOCK; z++) for (let x = bx * BLOCK; x < bx * BLOCK + BLOCK; x++) {
      if (usable(x, z)) totalOpen++;
    }
  }
  const minArea = kind === 'channel' ? 20 : 36;
  const target = Math.floor(totalOpen * poolShare);
  if (target < minArea) return [];

  const rectClear = (x0, z0, x1, z1) => {
    for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (!canWet(x, z)) return false;
    return true;
  };

  // Channel archetype: long narrow straight axis (width 2..4 m, length >= 10 m) aligned with the region's long axis.
  if (kind === 'channel') {
    const alongX = bw >= bd;
    const chW = Math.min(4, Math.max(2, Math.round(Math.min(bw, bd) * 0.25)));
    let best = null, bestLen = 0;
    const colClear = (x, za, zb) => { for (let z = za; z <= zb; z++) if (!canWet(x, z)) return false; return true; };
    const rowClear = (z, xa, xb) => { for (let x = xa; x <= xb; x++) if (!canWet(x, z)) return false; return true; };
    if (alongX) {
      const zStart = Math.round(P.cz - chW / 2);
      for (let dz = 0; dz <= 4; dz++) {
        for (const z0 of dz === 0 ? [zStart] : [zStart - dz, zStart + dz]) {
          if (z0 < P.z0 || z0 + chW - 1 > P.z1) continue;
          let run = -1;
          for (let x = P.x0; x <= P.x1; x++) {
            const ok = colClear(x, z0, z0 + chW - 1);
            if (ok && run < 0) run = x;
            if ((!ok || x === P.x1) && run >= 0) {
              const end = ok ? x : x - 1;
              const len = end - run + 1;
              if (len >= 10 && len > bestLen) { bestLen = len; best = [run, z0, end, z0 + chW - 1]; }
              run = -1;
            }
          }
        }
      }
    } else {
      const xStart = Math.round(P.cx - chW / 2);
      for (let dx = 0; dx <= 4; dx++) {
        for (const x0 of dx === 0 ? [xStart] : [xStart - dx, xStart + dx]) {
          if (x0 < P.x0 || x0 + chW - 1 > P.x1) continue;
          let run = -1;
          for (let z = P.z0; z <= P.z1; z++) {
            const ok = rowClear(z, x0, x0 + chW - 1);
            if (ok && run < 0) run = z;
            if ((!ok || z === P.z1) && run >= 0) {
              const end = ok ? z : z - 1;
              const len = end - run + 1;
              if (len >= 10 && len > bestLen) { bestLen = len; best = [x0, run, x0 + chW - 1, end]; }
              run = -1;
            }
          }
        }
      }
    }
    if (best) return [best];
    // Fall back to standard rectangular pool if no long straight channel fits.
  }

  // Pick a deterministic 4x4 interior seed rectangle closest to the region centroid.
  let seedRect = null, bestD = Infinity;
  for (let z = P.z0; z + 3 <= P.z1; z++) for (let x = P.x0; x + 3 <= P.x1; x++) {
    const d = Math.hypot(x + 2 - P.cx, z + 2 - P.cz);
    if (d >= bestD) continue;
    if (rectClear(x, z, x + 3, z + 3)) { bestD = d; seedRect = [x, z, x + 3, z + 3]; }
  }
  if (!seedRect) return [];

  // Expand one unbroken rectangle outward one full side at a time (balances aspect ratio and stays straight).
  let [x0, z0, x1, z1] = seedRect;
  let area = 16;
  const colClear = (x, za, zb) => { for (let z = za; z <= zb; z++) if (!canWet(x, z)) return false; return true; };
  const rowClear = (z, xa, xb) => { for (let x = xa; x <= xb; x++) if (!canWet(x, z)) return false; return true; };
  while (area < target) {
    const w = x1 - x0 + 1, d = z1 - z0 + 1;
    const opts = [];
    if (x0 - 1 >= P.x0 && colClear(x0 - 1, z0, z1)) opts.push({ dir: 0, gain: d, aspect: (w + 1) / d });
    if (x1 + 1 <= P.x1 && colClear(x1 + 1, z0, z1)) opts.push({ dir: 1, gain: d, aspect: (w + 1) / d });
    if (z0 - 1 >= P.z0 && rowClear(z0 - 1, x0, x1)) opts.push({ dir: 2, gain: w, aspect: (d + 1) / w });
    if (z1 + 1 <= P.z1 && rowClear(z1 + 1, x0, x1)) opts.push({ dir: 3, gain: w, aspect: (d + 1) / w });
    if (!opts.length) break;
    opts.sort((a, b) => a.aspect - b.aspect || a.dir - b.dir);
    const pick = opts[0];
    if (area >= target * 0.85 && Math.abs(area + pick.gain - target) > Math.abs(area - target)) break;
    if (pick.dir === 0) x0--;
    else if (pick.dir === 1) x1++;
    else if (pick.dir === 2) z0--;
    else z1++;
    area += pick.gain;
  }

  // If the region is strongly non-rectangular (e.g. L-shaped) and we are still well below target,
  // attach at most one wide flush wing (>= 4 m wide, sharing a full 4+ m edge with the main rectangle) to keep edges long.
  const rects = [[x0, z0, x1, z1]];
  if (area < 36) return [];
  if (area < target * 0.72) {
    const inMain = (x, z) => x >= x0 && x <= x1 && z >= z0 && z <= z1;
    let bestWing = null, bestArea = 0;
    const tryWingDir = (side) => {
      if (side === 0 || side === 1) {
        // Horizontal wing attached to left/right edge of main rect: keep aligned segments >= 4 m tall.
        const wx = side === 0 ? x0 - 1 : x1 + 1;
        const step = side === 0 ? -1 : 1;
        for (let za = z0; za + 3 <= z1; za++) {
          let zb = za;
          while (zb + 1 <= z1 && colClear(wx, za, zb + 1)) zb++;
          if (zb - za + 1 < 4) continue;
          let we = wx;
          while (we + step >= P.x0 && we + step <= P.x1 && colClear(we + step, za, zb) && !inMain(we + step, za)) we += step;
          const a = (Math.abs(we - wx) + 1) * (zb - za + 1);
          if (a >= 16 && a > bestArea) {
            const need = Math.max(4, Math.min(Math.abs(we - wx) + 1, Math.ceil((target - area) / (zb - za + 1))));
            const ex = wx + step * (need - 1);
            bestArea = a;
            bestWing = [Math.min(wx, ex), za, Math.max(wx, ex), zb];
          }
          za = zb;
        }
      } else {
        const wz = side === 2 ? z0 - 1 : z1 + 1;
        const step = side === 2 ? -1 : 1;
        for (let xa = x0; xa + 3 <= x1; xa++) {
          let xb = xa;
          while (xb + 1 <= x1 && rowClear(wz, xa, xb + 1)) xb++;
          if (xb - xa + 1 < 4) continue;
          let we = wz;
          while (we + step >= P.z0 && we + step <= P.z1 && rowClear(we + step, xa, xb) && !inMain(xa, we + step)) we += step;
          const a = (Math.abs(we - wz) + 1) * (xb - xa + 1);
          if (a >= 16 && a > bestArea) {
            const need = Math.max(4, Math.min(Math.abs(we - wz) + 1, Math.ceil((target - area) / (xb - xa + 1))));
            const ez = wz + step * (need - 1);
            bestArea = a;
            bestWing = [xa, Math.min(wz, ez), xb, Math.max(wz, ez)];
          }
          xa = xb;
        }
      }
    };
    for (let s = 0; s < 4; s++) tryWingDir(s);
    if (bestWing) rects.push(bestWing);
  }
  return rects;
}

// Iteratively remove single-tile water tongues, 1-tile dry/water slits, short protruding bumps/notches (< 4 m),
// and 2x2 diagonal checkerboard pinches after region boundaries, keep-clear paths, and sealed rooms are carved out.
// Synchronous per pass for determinism.
function cleanShoreline(regs, ids, tiles, water, keep, shut, route, at, inW) {
  const isW = (x, z) => inW(x, z) && (water[at(x, z)] === WATER || water[at(x, z)] === DEEPW);
  const canEditDry = (i) => tiles[i] !== WALL && tiles[i] !== BARS && !keep[i] && !shut[i] && !route[i] && water[i] === 0 && regs.get(ids[i]).water !== 'sunk';
  const canEditWet = (i) => tiles[i] !== WALL && tiles[i] !== BARS && !keep[i] && !shut[i] && water[i] === WATER && regs.get(ids[i]).water !== 'sunk';

  for (let pass = 0; pass < 8; pass++) {
    const toDry = [], toWet = [];
    // 1. Single-tile tongues and 1-tile slits.
    for (let z = 1; z < W - 1; z++) for (let x = 1; x < W - 1; x++) {
      const i = at(x, z);
      const wE = isW(x + 1, z), wW = isW(x - 1, z), wS = isW(x, z + 1), wN = isW(x, z - 1);
      const wCnt = (wE ? 1 : 0) + (wW ? 1 : 0) + (wS ? 1 : 0) + (wN ? 1 : 0);
      if (canEditWet(i)) {
        // Water protruding on >= 3 dry/wall sides, or a 1-tile thin water canal slit.
        if (wCnt <= 1 || (!wE && !wW) || (!wS && !wN)) toDry.push(i);
      } else if (canEditDry(i)) {
        // Dry tongue jutting into water (>= 3 water sides) or 1-tile dry slit separating two pools in the same region.
        const sameRegX = wE && wW && ids[at(x + 1, z)] === ids[i] && ids[at(x - 1, z)] === ids[i];
        const sameRegZ = wS && wN && ids[at(x, z + 1)] === ids[i] && ids[at(x, z - 1)] === ids[i];
        if (wCnt >= 3 || sameRegX || sameRegZ) toWet.push(i);
      }
    }
    // 2. Short straight-shore bumps / notches (length 1..3 m, depth 1 m) along X and Z runs.
    const smoothRuns = (alongX, targetWet) => {
      const uMax = W - 2, vMax = W - 2;
      for (let v = 1; v <= vMax; v++) {
        let u = 1;
        while (u <= uMax) {
          const i0 = alongX ? at(u, v) : at(v, u);
          const curW = isW(alongX ? u : v, alongX ? v : u);
          if (curW !== targetWet) { u++; continue; }
          const reg0 = ids[i0];
          let uEnd = u;
          while (uEnd + 1 <= uMax) {
            const x2 = alongX ? uEnd + 1 : v, z2 = alongX ? v : uEnd + 1;
            if (isW(x2, z2) !== targetWet || ids[at(x2, z2)] !== reg0) break;
            uEnd++;
          }
          const len = uEnd - u + 1;
          if (len <= 3 && u > 1 && uEnd < uMax) {
            const xL = alongX ? u - 1 : v, zL = alongX ? v : u - 1;
            const xR = alongX ? uEnd + 1 : v, zR = alongX ? v : uEnd + 1;
            const flankedByOpp = isW(xL, zL) !== targetWet && isW(xR, zR) !== targetWet;
            if (flankedByOpp) {
              // Check one perpendicular side is all opposite (notch/bump sitting on a straight bank).
              let allPos = true, allNeg = true;
              for (let k = u; k <= uEnd; k++) {
                const xP = alongX ? k : v + 1, zP = alongX ? v + 1 : k;
                const xN = alongX ? k : v - 1, zN = alongX ? v - 1 : k;
                if (!inW(xP, zP) || isW(xP, zP) === targetWet) allPos = false;
                if (!inW(xN, zN) || isW(xN, zN) === targetWet) allNeg = false;
              }
              if (allPos || allNeg) {
                let ok = true;
                const list = [];
                for (let k = u; k <= uEnd; k++) {
                  const idx = alongX ? at(k, v) : at(v, k);
                  if (targetWet ? !canEditWet(idx) : !canEditDry(idx)) { ok = false; break; }
                  list.push(idx);
                }
                if (ok) {
                  if (targetWet) toDry.push(...list);
                  else toWet.push(...list);
                }
              }
            }
          }
          u = uEnd + 1;
        }
      }
    };
    smoothRuns(true, false);  // fill narrow dry notches (<= 3 m) inside a straight pool bank
    smoothRuns(false, false);
    smoothRuns(true, true);   // trim narrow water bumps (<= 3 m) protruding from a straight pool bank
    smoothRuns(false, true);
    // 3. 2x2 diagonal checkerboard water pinches: prefer joining into a wide channel if legal, else drain to separate cleanly.
    for (let z = 1; z < W - 2; z++) for (let x = 1; x < W - 2; x++) {
      const i00 = at(x, z), i10 = at(x + 1, z), i01 = at(x, z + 1), i11 = at(x + 1, z + 1);
      const w00 = isW(x, z), w10 = isW(x + 1, z), w01 = isW(x, z + 1), w11 = isW(x + 1, z + 1);
      if (w00 === w11 && w10 === w01 && w00 !== w10) {
        const dryA = w00 ? i10 : i00, dryB = w00 ? i01 : i11;
        const wetA = w00 ? i00 : i10, wetB = w00 ? i11 : i01;
        if (canEditDry(dryA) && canEditDry(dryB) && ids[dryA] === ids[wetA] && ids[dryB] === ids[wetA]) {
          toWet.push(dryA, dryB);
        } else {
          if (canEditWet(wetA)) toDry.push(wetA);
          if (canEditWet(wetB)) toDry.push(wetB);
        }
      }
    }
    if (!toDry.length && !toWet.length) break;
    for (const i of toWet) water[i] = WATER;
    for (const i of toDry) water[i] = 0;
  }
}

// Plan B placement for cleanTerrain: fixed world-coordinate priority so positive/negative chunk load orders match.
// Also enforces a sparse 16x16 m density budget shared across ordinary columns, boundary column rows,
// independent short walls, and pillarpool pairs/triplets so sightlines stay open across halls.
function placeCleanStructures(seed, b1, noScatterPillars, noShortWalls, regs, ox, oz, ids, tiles, water, form, keep, shut, baseWall, pillarMask, boundCol, at, inW) {
  const N = W * W;
  for (let i = 0; i < N; i++) if (tiles[i] === WALL || tiles[i] === BARS) baseWall[i] = 1;
  const clearOfMask = (wx, wz, mask) => {
    const lx = wx - ox, lz = wz - oz;
    for (let dz = -CLEAN_CLEAR; dz <= CLEAN_CLEAR; dz++) for (let dx = -CLEAN_CLEAR; dx <= CLEAN_CLEAR; dx++) {
      const a = lx + dx, b = lz + dz;
      if (!inW(a, b)) continue;
      if (mask[at(a, b)]) return false;
    }
    return true;
  };
  const clearFixed = (wx, wz) => {
    const lx = wx - ox, lz = wz - oz;
    for (let dz = -CLEAN_CLEAR; dz <= CLEAN_CLEAR; dz++) for (let dx = -CLEAN_CLEAR; dx <= CLEAN_CLEAR; dx++) {
      const a = lx + dx, b = lz + dz;
      if (!inW(a, b)) continue;
      const j = at(a, b);
      if (keep[j] || shut[j] || baseWall[j]) return false;
    }
    return true;
  };

  // Helper: deterministic sparse budget per world 16x16 cell (non-pillarpool 1F regions).
  // ~60% of cells stay completely empty; the rest allow at most 2 independent columns and 1 whole short wall.
  const cellOpen = (ci, cj) => rh01(seed, ci, cj, 8470) >= 0.6;
  const isPillarPoolCol = (P) => P.arche === 'pillarpool';

  // 1. Collect candidate columns (ordinary, boundary row, and pillarpool pairs/triplets).
  const pilCands = [];
  const ppGroups = new Set();
  for (let z = 0; z < W; z++) for (let x = 0; x < W; x++) {
    const i = at(x, z), P = regs.get(ids[i]), wx = ox + x, wz = oz + z;
    if (!b1 && P.arche === 'pillarpool') {
      // Pillarpool: keep at most one small pair or triplet (spacing 4-5 m) per 16x16 cell.
      const ci = Math.floor(wx / DENSITY_CELL), cj = Math.floor(wz / DENSITY_CELL);
      const gk = tkey(ci, cj);
      if (ppGroups.has(gk)) continue;
      ppGroups.add(gk);
      if (rh01(seed, ci, cj, 8471) < 0.45) continue;
      const h = hash2(seed, ci, cj, 8472);
      const cnt = (h & 1) ? 3 : 2;
      const alongX = ((h >> 1) & 1) === 1;
      const step = 4 + ((h >> 2) & 1);
      const ox0 = ci * DENSITY_CELL + 3 + ((h >> 4) % Math.max(1, DENSITY_CELL - 6 - (cnt - 1) * step));
      const oz0 = cj * DENSITY_CELL + 3 + ((h >> 8) % Math.max(1, DENSITY_CELL - 6 - (alongX ? 0 : (cnt - 1) * step)));
      const members = [];
      let allOk = true;
      for (let k = 0; k < cnt; k++) {
        const px = ox0 + (alongX ? k * step : 0), pz = oz0 + (alongX ? 0 : k * step);
        const lx = px - ox, lz = pz - oz;
        if (!inW(lx, lz)) { allOk = false; break; }
        const pi = at(lx, lz);
        if (ids[pi] !== P.id || !clearFixed(px, pz)) { allOk = false; break; }
        members.push({ wx: px, wz: pz, i: pi });
      }
      if (!allOk) continue;
      for (const m of members) pilCands.push({ wx: m.wx, wz: m.wz, i: m.i, region: P.id, round: true, pp: true, pri: hash2(seed, m.wx, m.wz, 8451) });
      continue;
    }
    const wantBound = !b1 && boundCol[i] === 1;
    const wantOrd = P.pillars && !(noScatterPillars && P.pillars.algo === 'scatter') && !(b1 && water[i] === WATER) && pillarAt(seed, P, wx, wz);
    if (!wantBound && !wantOrd) continue;
    if (!clearFixed(wx, wz)) continue;
    if (!b1 && !isPillarPoolCol(P)) {
      const ci = Math.floor(wx / DENSITY_CELL), cj = Math.floor(wz / DENSITY_CELL);
      if (!cellOpen(ci, cj)) continue;
    }
    const round = wantBound ? true : Boolean(P.pillars.round);
    const pri = hash2(seed, wx, wz, wantBound ? 8452 : 8450);
    pilCands.push({ wx, wz, i, region: P.id, round, pp: false, pri });
  }

  // Filter peer clearance (2 m between different regions) and shared 16x16 cell cap (<= 2 non-pillarpool columns).
  const pilDrop = new Uint8Array(pilCands.length);
  for (let a = 0; a < pilCands.length; a++) {
    const A = pilCands[a];
    for (let b = a + 1; b < pilCands.length; b++) {
      const B = pilCands[b];
      if (A.region === B.region) continue;
      if (Math.abs(A.wx - B.wx) <= CLEAN_CLEAR && Math.abs(A.wz - B.wz) <= CLEAN_CLEAR) {
        const aWins = A.pri > B.pri || (A.pri === B.pri && (A.wx < B.wx || (A.wx === B.wx && A.wz < B.wz)));
        if (aWins) pilDrop[b] = 1; else pilDrop[a] = 1;
      }
    }
  }
  if (!b1) {
    // Non-cascading sliding density cap over 16x16 cells: keep top 2 columns per cell.
    const byCell = new Map();
    for (let a = 0; a < pilCands.length; a++) {
      const A = pilCands[a];
      if (pilDrop[a] || A.pp) continue;
      const ck = tkey(Math.floor(A.wx / DENSITY_CELL), Math.floor(A.wz / DENSITY_CELL));
      let arr = byCell.get(ck);
      if (!arr) { arr = []; byCell.set(ck, arr); }
      arr.push(a);
    }
    for (const arr of byCell.values()) {
      arr.sort((ia, ib) => {
        const A = pilCands[ia], B = pilCands[ib];
        return B.pri - A.pri || A.wx - B.wx || A.wz - B.wz;
      });
      for (let k = 2; k < arr.length; k++) pilDrop[arr[k]] = 1;
    }
    // Sliding 16x16 window (<= 2 non-pillarpool columns within ±8 m).
    const survivors = [];
    for (let a = 0; a < pilCands.length; a++) if (!pilDrop[a] && !pilCands[a].pp) survivors.push(a);
    for (const a of survivors) {
      const A = pilCands[a];
      let higher = 0;
      for (const b of survivors) {
        if (a === b) continue;
        const B = pilCands[b];
        if (Math.abs(A.wx - B.wx) <= 8 && Math.abs(A.wz - B.wz) <= 8) {
          const bWins = B.pri > A.pri || (B.pri === A.pri && (B.wx < A.wx || (B.wx === A.wx && B.wz < A.wz)));
          if (bWins) higher++;
        }
      }
      if (higher >= 2) pilDrop[a] = 1;
    }
  }
  for (let a = 0; a < pilCands.length; a++) {
    if (pilDrop[a]) continue;
    const A = pilCands[a];
    tiles[A.i] = WALL;
    form[A.i] = A.round ? FORM_CYL : 0;
    pillarMask[A.i] = 1;
  }

  // B1 keeps its maze walls (not 1F independent stubs/dashed walls); skip short walls when noShortWalls is on.
  if (b1 || noShortWalls) return;

  // 2. Enumerate whole straight runs ('dashed') and whole straight/L walls ('stubs').
  //    Reject any whole piece if any tile crosses region or dry/wet boundaries, falls inside a closed 16x16 cell,
  //    or comes within 2 m of main walls/boundaries/doorways/sealed rooms/columns.
  const partCands = [];
  const x0 = ox, z0 = oz, x1 = ox + W - 1, z1 = oz + W - 1;
  const tryPart = (P, cells, pri) => {
    if (!cells.length) return;
    let w0 = -1;
    const cxm = cells.reduce((s, p) => s + p[0], 0) / cells.length;
    const czm = cells.reduce((s, p) => s + p[1], 0) / cells.length;
    if (!cellOpen(Math.floor(cxm / DENSITY_CELL), Math.floor(czm / DENSITY_CELL))) return;
    for (const [wx, wz] of cells) {
      const lx = wx - ox, lz = wz - oz;
      if (!inW(lx, lz)) return;
      const i = at(lx, lz);
      if (ids[i] !== P.id) return;
      const wk = waterKind(water[i]);
      if (w0 < 0) w0 = wk;
      else if (wk !== w0) return;   // never cross dry/wet shoreline
      if (!clearFixed(wx, wz) || !clearOfMask(wx, wz, pillarMask)) return;
    }
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const [wx, wz] of cells) {
      if (wx < minX) minX = wx; if (wx > maxX) maxX = wx;
      if (wz < minZ) minZ = wz; if (wz > maxZ) maxZ = wz;
    }
    partCands.push({ cells, minX, maxX, minZ, maxZ, cx: cxm, cz: czm, pri, ax: cells[0][0], az: cells[0][1] });
  };
  for (const P of regs.values()) {
    const Q = P.part;
    if (!Q) continue;
    const rx0 = Math.max(x0, P.x0), rx1 = Math.min(x1, P.x1), rz0 = Math.max(z0, P.z0), rz1 = Math.min(z1, P.z1);
    if (rx0 > rx1 || rz0 > rz1) continue;
    if (Q.algo === 'dashed') {
      const step = Q.run + Q.gap;
      const addRuns = (alongX) => {
        const u0 = alongX ? rx0 : rz0, u1 = alongX ? rx1 : rz1;
        const v0 = alongX ? rz0 : rx0, v1 = alongX ? rz1 : rx1;
        for (let v = v0; v <= v1; v++) {
          if (mod(v - Q.o, Q.every) !== 0) continue;
          let uStart = u0 - mod(u0 + Q.o, step);
          if (uStart < u0) uStart += step;
          for (let u = uStart; u <= u1; u += step) {
            const cells = [];
            for (let k = 0; k < Q.run; k++) cells.push(alongX ? [u + k, v] : [v, u + k]);
            tryPart(P, cells, hash2(seed, alongX ? u : v, alongX ? v : u, alongX ? 8460 : 8461));
          }
        }
      };
      addRuns(Q.alongX);
      if (Q.both) addRuns(!Q.alongX);
    } else if (Q.algo === 'stubs') {
      const c = Q.cell;
      for (let cj = Math.floor(rz0 / c); cj <= Math.floor(rz1 / c); cj++) {
        for (let ci = Math.floor(rx0 / c); ci <= Math.floor(rx1 / c); ci++) {
          if (hash2(seed, ci, cj, 8410) / 4294967296 >= Q.p) continue;
          const h = hash2(seed, ci, cj, 8411), len = 2 + (h % 3);
          const ax = ci * c + 2 + ((h >> 4) % 2), az = cj * c + 2 + ((h >> 6) % 2);
          const shape = (h >> 8) % 3;
          const cells = [];
          if (shape === 0 || shape === 1) for (let k = 0; k < len; k++) cells.push([ax + k, az]);
          if (shape === 0 || shape === 2) for (let k = shape === 0 ? 1 : 0; k < len; k++) cells.push([ax, az + k]);
          tryPart(P, cells, hash2(seed, ci, cj, 8462));
        }
      }
    }
  }
  const partClash = (A, B) => {
    if (Math.abs(A.cx - B.cx) <= 8 && Math.abs(A.cz - B.cz) <= 8) return true;   // <= 1 short wall per sliding 16x16 m window
    if (A.maxX + CLEAN_CLEAR < B.minX || B.maxX + CLEAN_CLEAR < A.minX) return false;
    if (A.maxZ + CLEAN_CLEAR < B.minZ || B.maxZ + CLEAN_CLEAR < A.minZ) return false;
    for (const [ax, az] of A.cells) for (const [bx, bz] of B.cells) {
      if (Math.abs(ax - bx) <= CLEAN_CLEAR && Math.abs(az - bz) <= CLEAN_CLEAR) return true;
    }
    return false;
  };
  const partDrop = new Uint8Array(partCands.length);
  for (let a = 0; a < partCands.length; a++) {
    const A = partCands[a];
    for (let b = a + 1; b < partCands.length; b++) {
      const B = partCands[b];
      if (!partClash(A, B)) continue;
      const aWins = A.pri > B.pri || (A.pri === B.pri && (A.ax < B.ax || (A.ax === B.ax && A.az < B.az)));
      if (aWins) partDrop[b] = 1; else partDrop[a] = 1;
    }
  }
  for (let a = 0; a < partCands.length; a++) {
    if (partDrop[a]) continue;
    for (const [wx, wz] of partCands[a].cells) {
      const i = at(wx - ox, wz - oz);
      tiles[i] = WALL;
      form[i] = 0;
    }
  }
}

// partitions: dashed walls (runs of 2-4 m with 2 m gaps, lines 6-9 m apart) or short stubs in some cells
function partAt(seed, P, x, z) {
  const Q = P.part;
  if (Q.algo === 'dashed') {
    const line = (u, v) => mod(v - Q.o, Q.every) === 0 && mod(u + Q.o, Q.run + Q.gap) < Q.run;
    return Q.alongX ? line(x, z) || (Q.both && line(z, x)) : line(z, x) || (Q.both && line(x, z));
  }
  if (Q.algo === 'maze') {   // walls on a lattice of cells `cell` m apart; every cell opens to its west or north neighbour, and
    // any other wall is missing `braid` of the time, so the corridors join up with loops
    const c = Q.cell, lx = mod(x, c), lz = mod(z, c);
    if (lx && lz) return false;
    if (!lx && !lz) return true;
    const ci = Math.floor(x / c), cj = Math.floor(z / c), west = !lx;
    if ((hash2(seed, ci, cj, 8420) & 1) === (west ? 0 : 1)) return false;
    return hash2(seed, ci * 2 + (west ? 0 : 1), cj, 8421) / 4294967296 >= Q.braid;
  }
  if (Q.algo === 'stubs') {   // an L or a straight stub in a cell, starting 2 tiles in from its corner
    const ci = Math.floor(x / Q.cell), cj = Math.floor(z / Q.cell);
    if (hash2(seed, ci, cj, 8410) / 4294967296 >= Q.p) return false;
    const h = hash2(seed, ci, cj, 8411), lx = x - ci * Q.cell, lz = z - cj * Q.cell, len = 2 + (h % 3);
    const ax = 2 + ((h >> 4) % 2), az = 2 + ((h >> 6) % 2);
    const armX = lz === az && lx >= ax && lx < ax + len, armZ = lx === ax && lz >= az && lz < az + len;
    return (h >> 8) % 3 === 0 ? armX || armZ : (h >> 8) % 3 === 1 ? armX : armZ;
  }
  return false;
}

// B1's water from one field of land height shared by every region: a channel winding along one of its contour lines
// through every region, basins in the low ground ('terrain' regions), ankle-deep ditches along a contour of a second
// field ('terrain' and 'ditch' regions)
function landWater(seed, P, x, z) {
  const t = vnoise(seed, 8700, x, z, 22) * 0.75 + vnoise(seed, 8701, x, z, 7) * 0.25;
  if (Math.abs(t - 0.5) < 0.035 || (P.water === 'terrain' && t < P.basin)) return WATER;
  return P.water !== 'channel' && Math.abs(vnoise(seed, 8702, x, z, 15) - 0.5) < 0.03 ? ANKLE : 0;
}

// winding walkways over a deep region: two zigzag lines across its box, each turning every 3-6 tiles
function sunkPaths(self, P, r) {
  const set = new Set();
  const paint = (x, z) => { for (const [dx, dz] of [[0, 0], [1, 0], [0, 1], [1, 1]]) set.add(tkey(x + dx, z + dz)); };
  for (const alongX of [true, false]) {
    const [u0, u1, v0, v1] = alongX ? [P.x0 - 2, P.x1 + 2, P.z0, P.z1] : [P.z0 - 2, P.z1 + 2, P.x0, P.x1];
    let v = Math.round((v0 + v1) / 2 + (r() - 0.5) * (v1 - v0) * 0.3), u = u0, turns = 0;
    while (u <= u1) {
      const run = 3 + ((r() * 4) | 0);
      for (let k = 0; k < run && u <= u1; k++, u++) alongX ? paint(u, v) : paint(v, u);
      const shift = (2 + ((r() * 4) | 0)) * (r() < 0.5 ? -1 : 1);
      const nv = Math.max(v0 + 1, Math.min(v1 - 2, v + shift));
      if (nv !== v) turns++;
      for (let t = Math.min(v, nv); t <= Math.max(v, nv); t++) alongX ? paint(u, t) : paint(t, u);
      v = nv;
    }
    if (!turns) P.straight = true;
  }
  return set;
}

// lamp candidates of a region inside the window, world tile coordinates; pri orders them when two would overlap
function lampCandidates(seed, P, ox, oz, Wn, out) {
  const L = P.lamps, [w, d] = L.size;
  const x0 = Math.max(ox, P.x0), z0 = Math.max(oz, P.z0), x1 = Math.min(ox + Wn - 1, P.x1), z1 = Math.min(oz + Wn - 1, P.z1);
  if (x0 > x1 || z0 > z1) return;
  const add = (x, z, lw, ld) => out.push({ x, z, w: lw, d: ld, region: P.id, round: L.round, along: L.algo === 'along', pri: hash2(seed, x, z, 8500) });
  const cells = (cell, fn) => {
    for (let cj = Math.floor(z0 / cell); cj <= Math.floor(z1 / cell); cj++) for (let ci = Math.floor(x0 / cell); ci <= Math.floor(x1 / cell); ci++) fn(ci, cj);
  };
  switch (L.algo) {
    case 'grid':
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (mod(x - L.ox, L.sx) === 0 && mod(z - L.oz, L.sz) === 0) add(x, z, w, d);
      break;
    case 'strip':
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
        const [u, v] = L.alongX ? [x, z] : [z, x];
        if (mod(v - L.o, L.every) === 0 && mod(u, L.len + 1) === 0) L.alongX ? add(x, z, L.len, 1) : add(x, z, 1, L.len);
      }
      break;
    case 'scatter':   // one lamp at a random spot in each 5 m cell (some cells empty), a tile clear of the cell's far side
      cells(5, (ci, cj) => {
        if (hash2(seed, ci, cj, P.salt + 1) / 4294967296 > 0.65) return;
        add(ci * 5 + (hash2(seed, ci, cj, P.salt + 2) % (5 - w)), cj * 5 + (hash2(seed, ci, cj, P.salt + 3) % (5 - d)), w, d);
      });
      break;
    case 'cluster':   // 3-5 small lamps on a 2 m lattice round a point in each 12 m cell
      cells(12, (ci, cj) => {
        if (hash2(seed, ci, cj, P.salt + 4) / 4294967296 > 0.7) return;
        const h = hash2(seed, ci, cj, P.salt + 5), bx = ci * 12 + 2 + (h % 6), bz = cj * 12 + 2 + ((h >> 8) % 6), k = 3 + ((h >> 16) % 3);
        for (let j = 0; j < k; j++) { const q = hash2(seed, ci * 7 + j, cj, P.salt + 6); add(bx + 2 * (q % 3), bz + 2 * ((q >> 4) % 3), 1, 1); }
      });
      break;
    case 'along':     // a lamp every 3 m near walls and pool rims (checked against the tiles in lampOk)
      for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) if (mod(x, 3) === 0 && mod(z, 3) === 0) add(x, z, 1, 1);
      break;
    case 'sky':       // skylights instead of lamps: a 2-3 m opening in most 10 m cells, its patch of light on the floor. Three
      // spots are tried in turn (the clash check keeps the first that fits)
      cells(10, (ci, cj) => {
        const h = hash2(seed, ci, cj, P.salt + 10);
        if (h / 4294967296 > 0.7) return;
        const n = 2 + (h & 1);
        for (let k = 0; k < 3; k++) {
          const q = hash2(seed, ci, cj, P.salt + 11 + k);
          out.push({ x: ci * 10 + 1 + (q % (8 - n)), z: cj * 10 + 1 + ((q >> 8) % (8 - n)), w: n, d: n, region: P.id, sky: true, pri: 2 ** 32 * (4 - k) + (q >>> 12) });
        }
      });
      break;
    case 'dark':      // almost nothing: one small lamp in some 13 m cells
      cells(13, (ci, cj) => {
        if (hash2(seed, ci, cj, P.salt + 7) / 4294967296 > 0.45) return;
        add(ci * 13 + 2 + (hash2(seed, ci, cj, P.salt + 8) % 9), cj * 13 + 2 + (hash2(seed, ci, cj, P.salt + 9) % 9), 1, 1);
      });
      break;
  }
}
