// Takes an authored room into the v1 world (plan=1): cuts one 2 m entrance in its outer wall (on a copy; the room
// file is never touched), makes a dry step-down when the floor inside is under water, and answers the walking body's
// questions from the room's own collision world. No three.js. Heights are relative to the entrance floor.
import { parseRoom, waterLevelAt } from './room.js';
import { createWorld } from './move/world.js';

const STEP_UP = 0.45, STEP_DOWN = 0.7, BODY = 0.3, TALL = 1.75;   // as js/tiles.js and js/player.js
const DOOR = 2, DOOR_HEAD = 2.6, STAIR = 0.25, MAX_DEPTH = 8;
// outward normal, and the cell at position t along the side, r cells in from it
// the authored rooms that go into the v1 world: the main version of each room that has a reference picture
export const MAIN_ROOMS = ['pool1', 'pool2', 'pool3', 'pool4', 'pool5', 'pool6', 'pool7', 'pool8', 'pool9', 'pool10', 'pool11',
  'pool12', 'ppool12', 'pool13', 'pool14', 'pool15-rebuild', 'pool16', 'pool18', 'pool19', 'pool20', 'pool21'];

const SIDES = {
  N: (R, t, r) => [t, r], S: (R, t, r) => [t, R.d - 1 - r], W: (R, t, r) => [r, t], E: (R, t, r) => [R.w - 1 - r, t],
};

const floorAt = (rw, R, x, z) => rw.groundHeight((x + 0.5) * R.unit, (z + 0.5) * R.unit, Infinity);

// cells a body walks to from (x, z), and whether it can walk back the same way
function reachCells(rw, R, x, z) {
  const u = R.unit, key = (a, b) => b * R.w + a;
  const h0 = floorAt(rw, R, x, z);
  if (!Number.isFinite(h0)) return new Map();
  const seen = new Map([[key(x, z), h0]]), q = [[x, z]];
  for (let k = 0; k < q.length; k++) {
    const [cx, cz] = q[k], h = seen.get(key(cx, cz));
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const a = cx + dx, b = cz + dz;
      if (a < 0 || b < 0 || a >= R.w || b >= R.d || seen.has(key(a, b))) continue;
      const px = (a + 0.5) * u, pz = (b + 0.5) * u, g = rw.groundHeight(px, pz, h + STEP_UP);
      if (!Number.isFinite(g) || g - h > STEP_UP + 1e-6 || h - g > STEP_DOWN + 1e-6 || rw.blocked(px, pz, h, Math.min(BODY, u), STEP_UP, TALL)) continue;
      seen.set(key(a, b), g);
      q.push([a, b]);
    }
  }
  return seen;
}

// a copy of the room with the entrance of side `side` at position t carved `depth` cells in
function carve(room, side, t, depth, datum) {
  const at = SIDES[side], k = Math.max(1, Math.round(DOOR / room.unit));
  const rows = room.plan.map((r) => r.split(''));
  const platformHeights = new Map(room.platformHeights), doorHeights = new Map(room.doorHeights);
  const water = room.waterGrid?.map((r) => r.split('')) ?? null;
  const set = (x, z, h, lintel) => {
    const i = z * room.w + x;
    rows[z][x] = '.';
    platformHeights.set(i, h);
    if (water) water[z][x] = '.';
    if (lintel) doorHeights.set(i, Math.max(2, Math.min(DOOR_HEAD, room.ceiling - h - 0.01)));
  };
  const landing = Math.max(1, depth);
  for (let j = 0; j < k; j++) for (let r = 0; r < landing; r++) { const [x, z] = at(room, t + j, r); set(x, z, datum, r < depth); }
  // step down (or up) from the landing until the floor inside is within one step
  const before = createWorld(room);
  for (let j = 0; j < k; j++) {
    for (let n = 1, r = landing; n <= 40; n++, r++) {
      const [x, z] = at(room, t + j, r);
      if (x < 0 || z < 0 || x >= room.w || z >= room.d || room.plan[z][x] !== '.') break;
      const floor = floorAt(before, room, x, z), step = datum - floor, rise = STAIR * Math.ceil((n * room.unit) / 0.5);
      if (!Number.isFinite(floor) || Math.abs(step) <= rise + 1e-9) break;
      set(x, z, datum - Math.sign(step) * rise, false);
    }
  }
  return { ...room, plan: rows.map((r) => r.join('')), platformHeights, doorHeights, waterGrid: water ? water.map((r) => r.join('')) : room.waterGrid };
}

// every place an entrance could be cut, best first: dry inside, shallow cut, level floor
function candidates(room) {
  const base = createWorld(room), k = Math.max(1, Math.round(DOOR / room.unit)), out = [];
  const fx = room.w * room.unit, fz = room.d * room.unit;
  for (const side of ['S', 'N', 'W', 'E']) {
    if ((side === 'E' && fx % 1) || (side === 'S' && fz % 1)) continue;   // the wall ring would stand half a metre off
    const along = side === 'N' || side === 'S' ? room.w : room.d, into = side === 'N' || side === 'S' ? room.d : room.w;
    for (let t = 0; t + k <= along; t += Math.max(1, Math.round(0.5 / room.unit))) {
      let depth = 0, ok = true;
      const floors = [], waters = [];
      for (let j = 0; j < k && ok; j++) {
        let r = 0;
        const max = Math.min(into, Math.round(MAX_DEPTH / room.unit));
        while (r < max) { const [x, z] = SIDES[side](room, t + j, r); if (room.plan[z][x] === '.') break; r++; }
        const [x, z] = SIDES[side](room, t + j, r);
        const floor = r < max ? floorAt(base, room, x, z) : Infinity;
        ok = Number.isFinite(floor);
        if (!ok) break;
        depth = Math.max(depth, r);
        floors.push(floor);
        waters.push(waterLevelAt(room, (x + 0.5) * room.unit, (z + 0.5) * room.unit));
      }
      if (!ok) continue;
      const low = Math.min(...floors), high = Math.max(...floors), level = Math.max(...waters);
      const wet = level > high + 0.04;
      out.push({ side, t, depth, datum: wet ? level + 0.02 : high, score: (wet ? 1000 : 0) + depth * room.unit * 10 + (high - low) * 100 });
    }
  }
  return out.sort((a, b) => a.score - b.score);
}

// Parse a room file and give it its entrance. Throws with the room's name when none reaches into the room.
export function prepareRoom(text) {
  const source = parseRoom(text);
  const k = Math.max(1, Math.round(DOOR / source.unit));
  let best = null, tried = 0;
  const floorCells = source.plan.reduce((n, r) => n + r.split('.').length - 1, 0);
  for (const c of candidates(source)) {
    const room = carve(source, c.side, c.t, c.depth, c.datum), rw = createWorld(room);
    const [x, z] = SIDES[c.side](room, c.t + (k >> 1), 0);
    const reach = reachCells(rw, room, x, z).size;
    if (!best || reach > best.reach) best = { ...c, room, rw, reach, start: [x, z] };
    if (reach >= 0.6 * floorCells || ++tried >= 60) break;
  }
  if (!best || best.reach < 2 * k * k) throw new Error(`room "${source.id}": no wall where an entrance leads inside`);
  const { room, rw, side, t, datum } = best;
  const w = room.w * room.unit, d = room.d * room.unit;
  const door = new Set();   // ring tiles "u,v" the entrance opens
  const from = Math.floor(t * room.unit), to = Math.ceil((t + k) * room.unit - 1e-9);
  for (let n = from; n < to; n++) door.add(side === 'N' ? `${n},-1` : side === 'S' ? `${n},${Math.ceil(d)}` : side === 'W' ? `-1,${n}` : `${Math.ceil(w)},${n}`);
  return { id: source.id, source, room, rw, w, d, T: datum, side, t, door, start: best.start, reach: best.reach, floorCells };
}

// a room's own collision calls everything past its edge a wall; what is past the edge is the world's to answer
const EDGE = 0.02;
const inside = (v, size) => Math.min(size - 2 * EDGE, Math.max(2 * EDGE, v));

// the answers js/world.js asks for inside a room's footprint; (x, z) in the room's own metres
export function createRoomPack() {
  const rooms = new Map();
  return {
    rooms,
    add(id, prepared) { rooms.set(id, prepared); },
    surface(id, x, z, curH, up = STEP_UP) {
      const P = rooms.get(id), g = P.rw.groundHeight(x, z, curH + P.T + up);
      if (!Number.isFinite(g)) return null;
      const level = waterLevelAt(P.room, x, z);
      return { h: g - P.T, wl: level > g ? level - P.T : NaN };
    },
    blocked(id, x, z, curH, up = STEP_UP) {
      const P = rooms.get(id);
      return P.rw.blocked(inside(x, P.w), inside(z, P.d), curH + P.T, EDGE, up, TALL);
    },
  };
}
