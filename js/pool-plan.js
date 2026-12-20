// Pure planning for plan=1: which water a region holds (one whole rectangle or none), the four hand-set
// compositions, and where halls (a composition or an author room) stand. World tiles are 1 m; no three.js.
import { hash2 } from './rng.js';

export const PLAN_CELL = 72;              // halls never cross the edge of a cell of this lattice (m); the longest room needs 66
export const PLAN_MOAT = 2;               // dry floor kept all round a hall (m)
const EDGE = PLAN_MOAT + 1;               // moat plus the hall's own wall ring
const COMP_SHARE = 0.45;                  // of the cells that hold a hall, how many are compositions
const HALL_TRIES = 24;                    // halls drawn for each cell; every one that still fits is placed
const POOL_INSET = 2;                     // water keeps this far inside the block rectangle: wall 1 m + 1 m of floor
const POOL_MIN_SIDE = 4, POOL_MIN_AREA = 48;

const span = (v, a, b) => v >= a && v < b;
const inRect = (x, z, [x0, z0, x1, z1]) => span(x, x0, x1) && span(z, z0, z1);

// ---------- the four compositions: interior size, water, columns, inner walls and doors (side: N/S/E/W, from, to) ----------
export const COMPOSITIONS = {
  long:    { w: 16, d: 24, water: [[4, 4, 12, 20]], doors: [['S', 1, 4], ['N', 10, 14]] },
  lane:    { w: 18, d: 40, water: [[6, 4, 12, 36]], doors: [['S', 7, 11], ['N', 7, 11]], columns: Array.from({ length: 8 }, (_, k) => [6 + 4 * k]).flatMap(([z]) => [[3, z], [15, z]]) },
  flooded: { w: 20, d: 18, ankle: [[0, 0, 20, 14]], doors: [['W', 14, 18], ['E', 14, 18]] },
  twin:    { w: 16, d: 37, water: [[4, 4, 12, 14], [4, 23, 12, 33]], walls: [[0, 18, 6, 19], [10, 18, 16, 19]], doors: [['S', 1, 4], ['N', 1, 4]] },
};

// what a composition puts at interior tile (u, v), ring included (u = -1 or w): 'wall' | 'water' | 'ankle' | 'floor'
export function compositionTile(C, u, v) {
  if (u < 0 || v < 0 || u >= C.w || v >= C.d) {
    const side = v < 0 ? 'N' : v >= C.d ? 'S' : u < 0 ? 'W' : 'E', t = side === 'N' || side === 'S' ? u : v;
    return C.doors.some(([s, a, b]) => s === side && span(t, a, b)) ? 'floor' : 'wall';
  }
  if (C.walls?.some((r) => inRect(u, v, r)) || C.columns?.some(([x, z]) => x === u && z === v)) return 'wall';
  if (C.water?.some((r) => inRect(u, v, r))) return 'water';
  return C.ankle?.some((r) => inRect(u, v, r)) ? 'ankle' : 'floor';
}

// ---------- halls ----------

// The halls of lattice cell (i, j), packed one after another into whatever ground is still free.
// `rooms`: [{ id, w, d }] that may stand here naturally (metres). `taken(x, z)`: tiles no hall may cover.
// `forced`: { i, j, room }, placed first; a room of kind 'comp' is a composition.
export function hallsOfCell(seed, i, j, rooms, taken, forced = null) {
  const N = PLAN_CELL, ox = i * N, oz = j * N;
  // sum[z][x]: taken tiles above and left of (x, z), so a rectangle is tested in one step
  const sum = new Int32Array((N + 1) * (N + 1)), at = (x, z) => z * (N + 1) + x;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) sum[at(x + 1, z + 1)] = sum[at(x, z + 1)] + sum[at(x + 1, z)] - sum[at(x, z)] + (taken(ox + x, oz + z) ? 1 : 0);
  const out = [];
  const free = (x, z, W, D) => sum[at(x + W, z + D)] - sum[at(x, z + D)] - sum[at(x + W, z)] + sum[at(x, z)] === 0
    && !out.some((h) => ox + x < h.x + h.W && ox + x + W > h.x && oz + z < h.z + h.D && oz + z + D > h.z);
  const place = (k, kind, { id, w, d }) => {
    const W = Math.ceil(w) + 2 * EDGE, D = Math.ceil(d) + 2 * EDGE;
    if (W > N || D > N) return;
    const nx = Math.floor((N - W) / 4) + 1, nz = Math.floor((N - D) / 4) + 1, start = hash2(seed, i + 977 * k, j, 9403);
    for (let t = 0; t < nx * nz; t++) {
      const n = (start + t) % (nx * nz), x = 4 * (n % nx), z = 4 * Math.floor(n / nx);
      if (!free(x, z, W, D)) continue;
      out.push({ kind, id, x: ox + x, z: oz + z, W, D, ix: ox + x + EDGE, iz: oz + z + EDGE, w, d, cell: [i, j, k] });
      return;
    }
  };
  if (forced && forced.i === i && forced.j === j) place(0, forced.room.kind ?? 'room', forced.room);
  const comps = Object.keys(COMPOSITIONS);
  for (let k = 1; k <= HALL_TRIES; k++) {
    const h = hash2(seed, i + 977 * k, j, 9402);
    const left = rooms.filter((r) => !out.some((o) => o.id === r.id));
    if (!left.length || hash2(seed, i + 977 * k, j, 9401) / 4294967296 < COMP_SHARE) {
      const id = comps[(((i + 3 * j + k) % comps.length) + comps.length) % comps.length];
      place(k, 'comp', { id, ...COMPOSITIONS[id] });
    } else place(k, 'room', left[h % left.length]);
  }
  return out;
}

// ---------- the pool of an ordinary region ----------

// One rectangle of water inside the region's own blocks, or null with the reason. `blocks`: [[bx, bz]] of `block` m.
export function planRegionPool(blocks, block, clear, { freq, share, roll, shift }) {
  if (!(share > 0)) return { rect: null, why: 'share 0' };
  if (!(roll < freq)) return { rect: null, why: 'frequency' };
  const own = new Set(blocks.map(([x, z]) => `${x},${z}`));
  const budget = blocks.length * block * block * share;
  let best = null;
  for (const [bx, bz] of [...blocks].sort((a, b) => a[1] - b[1] || a[0] - b[0])) {
    let width = 0;
    while (own.has(`${bx + width},${bz}`)) width++;
    for (let h = 1; own.has(`${bx},${bz + h - 1}`); h++) {
      let w = 0;
      while (w < width && own.has(`${bx + w},${bz + h - 1}`)) w++;
      width = w;
      const W = width * block - 2 * POOL_INSET, D = h * block - 2 * POOL_INSET;
      if (W < POOL_MIN_SIDE || D < POOL_MIN_SIDE || W * D < POOL_MIN_AREA) continue;
      if (!best || W * D > best.W * best.D) best = { x: bx * block + POOL_INSET, z: bz * block + POOL_INSET, W, D };
    }
  }
  if (!best) return { rect: null, why: 'no whole rectangle' };
  // shrink both sides evenly towards the budget, never under the minimum, and slide it to one side of the room
  const k = Math.min(1, Math.sqrt(budget / (best.W * best.D)));
  const W = Math.max(POOL_MIN_SIDE, Math.round(best.W * k)), D = Math.max(POOL_MIN_SIDE, Math.round(best.D * k));
  if (W * D < POOL_MIN_AREA) return { rect: null, why: 'budget under the smallest pool' };
  const x = best.x + Math.round((best.W - W) * shift), z = best.z + Math.round((best.D - D) / 2);
  for (let tz = z - 1; tz < z + D + 1; tz++) for (let tx = x - 1; tx < x + W + 1; tx++) if (clear(tx, tz)) return { rect: null, why: 'reserved ground' };
  return { rect: [x, z, x + W, z + D], why: 'placed' };
}
