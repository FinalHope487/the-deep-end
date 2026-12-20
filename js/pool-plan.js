// Pure planning for plan=1: which water a region holds (one whole rectangle or none), the four hand-set
// compositions, and where halls (a composition or an author room) stand. World tiles are 1 m; no three.js.
import { hash2 } from './rng.js';
import { CHUNK } from './tiles.js';

export const PLAN_CELL = 72;              // one hall at most in each cell of this lattice (m); the longest room needs 66
export const PLAN_MOAT = 2;               // dry floor kept all round a hall (m)
const EDGE = PLAN_MOAT + 1;               // moat plus the hall's own wall ring
const COMP_SHARE = 0.45;                  // of the cells that hold a hall, how many are compositions
const HALL_SHARE = 0.8;                   // of all cells, how many try to hold a hall
const POOL_INSET = 3;                     // water keeps this far inside the block rectangle: wall 1 m + 2 m of floor
const POOL_MIN_SIDE = 6, POOL_MIN_AREA = 48;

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

// The hall of lattice cell (i, j), or null. `rooms`: [{ id, w, d }] that may stand here naturally (metres).
// `free(x0, z0, x1, z1)`: whether that rectangle is ordinary ground with nothing reserved. `forced`: { i, j, room }, where a room of kind 'comp' is a composition.
export function hallOfCell(seed, i, j, rooms, free, forced = null) {
  const roll = hash2(seed, i, j, 9401) / 4294967296;
  let kind, id, w, d;
  if (forced && forced.i === i && forced.j === j) { kind = forced.room.kind ?? 'room'; ({ id, w, d } = forced.room); } else {
    if (roll >= HALL_SHARE) return null;
    const h = hash2(seed, i, j, 9402);
    if (!rooms.length || roll < HALL_SHARE * COMP_SHARE) {
      kind = 'comp';
      // neighbouring cells along x take successive compositions, so all four turn up close together
      id = Object.keys(COMPOSITIONS)[((i + 3 * j) % 4 + 4) % 4];
      ({ w, d } = COMPOSITIONS[id]);
    } else { kind = 'room'; ({ id, w, d } = rooms[h % rooms.length]); }
  }
  const W = Math.ceil(w) + 2 * EDGE, D = Math.ceil(d) + 2 * EDGE;
  if (W > PLAN_CELL || D > PLAN_CELL) return null;
  const nx = Math.floor((PLAN_CELL - W) / 4) + 1, nz = Math.floor((PLAN_CELL - D) / 4) + 1, start = hash2(seed, i, j, 9403);
  for (let k = 0; k < nx * nz; k++) {
    const n = (start + k) % (nx * nz), x = i * PLAN_CELL + 4 * (n % nx), z = j * PLAN_CELL + 4 * Math.floor(n / nx);
    if (free(x, z, x + W, z + D)) return { kind, id, x, z, W, D, ix: x + EDGE, iz: z + EDGE, w, d, cell: [i, j] };
  }
  return null;
}

// whether the rectangle is plain region ground (chunk by chunk, then tile by tile against `clear`)
export function rectFree(x0, z0, x1, z1, chunkOk, clear) {
  for (let cz = Math.floor(z0 / CHUNK); cz <= Math.floor((z1 - 1) / CHUNK); cz++) for (let cx = Math.floor(x0 / CHUNK); cx <= Math.floor((x1 - 1) / CHUNK); cx++) if (!chunkOk(cx, cz)) return false;
  for (let z = z0; z < z1; z++) for (let x = x0; x < x1; x++) if (clear(x, z)) return false;
  return true;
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
  for (let tz = z - 2; tz < z + D + 2; tz++) for (let tx = x - 2; tx < x + W + 2; tx++) if (clear(tx, tz)) return { rect: null, why: 'reserved ground' };
  return { rect: [x, z, x + W, z + D], why: 'placed' };
}
