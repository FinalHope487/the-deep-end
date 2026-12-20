// Pure planning for reuseWallSpace (handoff 5B): whole doorways along a shared wall, and a free-standing pool room.
// Everything here works on arrays and world coordinates, so every chunk reaches the same answer. No three.js.

export const REUSE_DOOR_W = 3;        // a doorway cut into a long wall (m)
export const REUSE_LONG_WALL = 12;    // solid stretches longer than this get one
const PIECE = 2;                // wall left beside a doorway, and the narrowest gap a body should meet (m)

// \`wall\`: one boolean per metre along one shared edge. Returns which metres to open on top of what is open already; a
// wall is only ever removed, so no way that was there closes. \`pick\` 0..1 places the doorway.
export function planDoors(wall, pick = 0.5) {
  const out = wall.slice(), n = out.length;
  // a gap one metre wide becomes two
  for (let i = 0; i < n; i++) if (!out[i] && i > 0 && out[i - 1] && i + 1 < n && out[i + 1]) out[i + 1] = false;
  // a piece of wall under two metres between two gaps goes
  for (let i = 1; i < n; i++) {
    if (!out[i] || out[i - 1]) continue;
    let j = i;
    while (j < n && out[j]) j++;
    if (j < n && j - i < PIECE) out.fill(false, i, j);
  }
  // a long solid stretch gets a doorway with wall on both sides
  for (let i = 0; i < n; i++) {
    if (!out[i]) continue;
    let j = i;
    while (j < n && out[j]) j++;
    if (j - i > REUSE_LONG_WALL) {
      const at = i + PIECE + Math.floor(pick * (j - i - 2 * PIECE - REUSE_DOOR_W + 1));
      out.fill(false, at, at + REUSE_DOOR_W);
    }
    i = j;
  }
  return out.map((w, i) => wall[i] && !w);
}

// A pool room standing free inside a region: a 1 m frame with a doorway in two opposite sides, a 2 m dry walk inside
// and the pool in the middle. It needs one whole block (4 m) of its own region all round, which stays the way past it.
const ROOM_SIZES = [[3, 4], [4, 3], [3, 3]];   // in blocks of \`block\` metres
export function planPoolRoom(blocks, block, clear, pick = 0) {
  const own = new Set(blocks.map(([x, z]) => `${x},${z}`));
  const sorted = [...blocks].sort((a, b) => a[1] - b[1] || a[0] - b[0]);
  for (const [w, d] of ROOM_SIZES) {
    next: for (const [bx, bz] of sorted) {
      for (let z = bz - 1; z <= bz + d; z++) for (let x = bx - 1; x <= bx + w; x++) if (!own.has(`${x},${z}`)) continue next;
      for (let z = (bz - 1) * block; z < (bz + d + 1) * block; z++) for (let x = (bx - 1) * block; x < (bx + w + 1) * block; x++) if (clear(x, z)) continue next;
      return { x: bx * block, z: bz * block, w: w * block, d: d * block, doorsX: pick < 0.5 };
    }
  }
  return null;
}

// what the room puts at world tile (x, z): 'wall', 'pool', 'floor' (inside it) or null (outside)
export function poolRoomTile(R, x, z) {
  const u = x - R.x, v = z - R.z;
  if (u < 0 || v < 0 || u >= R.w || v >= R.d) return null;
  if (u === 0 || v === 0 || u === R.w - 1 || v === R.d - 1) {
    const side = R.doorsX ? u === 0 || u === R.w - 1 : v === 0 || v === R.d - 1;
    const t = R.doorsX ? v : u, mid = ((R.doorsX ? R.d : R.w) - REUSE_DOOR_W) >> 1;
    return side && t >= mid && t < mid + REUSE_DOOR_W ? 'floor' : 'wall';
  }
  return u >= 3 && v >= 3 && u < R.w - 3 && v < R.d - 3 ? 'pool' : 'floor';
}
