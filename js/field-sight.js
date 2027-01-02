// STAGE 2, asked of the finished ground
// What is in the air and what is not: a clear line from one point to another, and a flat piece of wall with nothing on it. It only
// reads. Of use to signs, lamps, styles and the page alike, and belongs to none of them.

export const spanAt = (F, x, z, y) => F.column(x, z).find((s) => s.lo < y && s.hi > y);
// is the straight line between two points in the air?
export function clear(F, ax, ay, az, bx, by, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2) || 1;
  for (let k = 1; k < n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t; if (!spanAt(F, Math.floor(x), Math.floor(z), y) || F.blockedBy(x, z, y - 1, -0.1)) return false; }
  return true;
}
export const floorAt = (F, x, z, y) => F.column(x, z).find((s) => Math.abs(s.lo - y) < 0.75);
// lamps on walls and windows by the 16 m square they are in: a sign asks about its own corner only
const things = new WeakMap(), none = [];
function thingsAt(F, x, z) {
  let I = things.get(F);
  const many = F.lamps.length + F.windows.length;
  if (I?.many !== many) {   // (while lamps are still being hung there are more every time)
    things.set(F, I = new Map()); I.many = many;
    const put = (v, key) => { for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) { const k = `${Math.floor(v.x / 16) + a},${Math.floor(v.z / 16) + c}`; if (!I.has(k)) I.set(k, { lamps: [], windows: [] }); I.get(k)[key].push(v); } };
    for (const l of F.lamps) if (l.kind === 'wall') put(l, 'lamps');
    for (const w of F.windows) put(w, 'windows');
  }
  return I.get(`${Math.floor(x / 16)},${Math.floor(z / 16)}`) ?? { lamps: none, windows: none };
}
// Does a thing that stands or hangs about (F.props, js/field-props.js: known only once the map is made) take the place of a sign?
export const taken = (F, x, z, y0, y1, r) => F.props?.some((q) => q.y0 < y1 && q.y1 > y0 && Math.hypot(q.x - x, q.z - z) < r + q.r) ?? false;
// a flat piece of wall wide enough for a sign, looking along (nx, nz), whose air tile is (x, z)
export function wallFor(F, x, z, y, nx, nz) {
  const X = x + 0.5 - nx * 0.42, Z = z + 0.5 - nz * 0.42;
  const { lamps, windows } = thingsAt(F, x, z);
  if (taken(F, X, Z, y - 0.35, y + 0.35, 0.6)) return false;
  if (F.taken?.some((q) => Math.hypot(q.x - X, q.z - Z) < 1.4)) return false;   // (a pipe on it: js/styles/)
  if (F.giants?.some((g) => Math.abs(g.y - y) < g.h / 2 + 0.5 && Math.hypot(g.x - X, g.z - Z) < g.w / 2 + 1)) return false;   // (what is written large there: js/field-giants.js)
  if (lamps.some((l) => l.nx === nx && l.nz === nz && Math.hypot(l.x - X, l.z - Z) < 1.6 && Math.abs(l.y - y) < 0.7)) return false;
  for (let k = -1; k <= 1; k++) {
    const a = x + (nz ? k : 0), c = z + (nx ? k : 0);
    if (!spanAt(F, a, c, y - 0.3) || !spanAt(F, a, c, y + 0.35) || F.blockedBy(a + 0.5, c + 0.5, y - 1.2, 0)) return false;
    if (F.column(a - nx, c - nz).some((s) => s.lo < y + 0.35 && s.hi > y - 0.35)) return false;
    if (windows.some((w) => w.dx === nx && w.dz === nz && w.x === a && w.z === c && w.y0 < y + 0.6 && w.y1 > y - 0.6)) return false;
  }
  return true;
}
// where to stand to see form f of a finished area, and which way to look: on a floor one can get to, some way off, nothing between
export function viewOf(F, f) {
  const [sx, sz] = f.see ?? [f.x, f.z];
  let best = null;
  for (let z = Math.floor(sz) - 24; z <= sz + 24; z++) for (let x = Math.floor(sx) - 24; x <= sx + 24; x++) {
    if (!F.inside(x, z)) continue;
    const s = F.column(x, z).find((q) => Math.abs(q.lo - f.y) < 0.7 && q.hi - q.lo >= 2.2 && q.far < 9999), dx = sx - x - 0.5, dz = sz - z - 0.5, d = Math.hypot(dx, dz);
    if (!s || d < 4 || F.blockedBy(x + 0.5, z + 0.5, s.lo, 0.8)) continue;
    // (along the axis of one that has one; else a dozen metres off, or as far as it says, and a little from the side)
    const worth = f.along === undefined ? -Math.abs(d - (f.off ?? 12)) - 3 * Math.min(1, Math.abs(Math.min(Math.abs(dx), Math.abs(dz)) - 5) / 5) : (f.along ? Math.abs(dz) : Math.abs(dx)) - 4 * (f.along ? Math.abs(dx) : Math.abs(dz));
    if ((best && worth <= best.worth) || !clear(F, x + 0.5, s.lo + 1.6, z + 0.5, sx, s.lo + 1.6, sz)) continue;
    best = { worth, x: x + 0.5, y: s.lo, z: z + 0.5, yaw: Math.atan2(-dx, -dz), pitch: f.tilt ?? 0 };
  }
  // (nothing in sight of its middle, which may be a pier: then from near there down the longest free view)
  if (!best) for (let z = Math.floor(sz) - 16; z <= sz + 16; z++) for (let x = Math.floor(sx) - 16; x <= sx + 16; x++) {
    const s = F.inside(x, z) && F.own[F.at(x, z)] === f.k && F.column(x, z).find((q) => Math.abs(q.lo - f.y) < 0.7 && q.hi - q.lo >= 2.2 && q.far < 9999);
    if (!s || F.blockedBy(x + 0.5, z + 0.5, s.lo, 0.8)) continue;
    for (const [dx, dz] of [[1, 0], [0, 1], [-1, 0], [0, -1]]) for (const d of [24, 16, 10, 5]) {
      const worth = d - Math.hypot(x - sx, z - sz) / 2;
      if ((best && worth <= best.worth) || !clear(F, x + 0.5, s.lo + 1.6, z + 0.5, x + 0.5 + dx * d, s.lo + 1.6, z + 0.5 + dz * d)) continue;
      best = { worth, x: x + 0.5, y: s.lo, z: z + 0.5, yaw: Math.atan2(-dx, -dz), pitch: f.tilt ?? 0 };
    }
  }
  if (best) delete best.worth;
  return best;
}

// Round the hall with the board nothing is written, neither large nor small: one is to see the white window there and who stands before it
const HUSH = 40;
export function hushed(F) { const m = F.marks.find((q) => q.hall?.board); return (x, z) => Boolean(m) && Math.hypot(m.x - x, m.z - z) < HUSH; }
