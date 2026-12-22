// What leads on along the main line is part of the building and is always there: lit direction signs, as in a real bath, and
// small lamps on the walls of the narrow ways, so that the opening to go through glows from within. Nothing comes on or goes
// out for the player. From where one sign stands the next is in view, and each shows what it leads to and which way to turn.
// -> F.signs [{ x, y, z middle of its face, nx, nz the way it faces, how: 'wall' | 'hung' | 'post', roof, floor, turn, climb, leg, at, px, pz }]
//    turn: eighths of a full turn to the right from straight on (0 on, 2 right, 4 back, 6 left); climb: 1 up, -1 down, 0 level;
//    leg: which landmark it leads to; at: its place in F.line; px, pz: where on the line one passes it
export const SIGN_W = 1.5, SIGN_H = 0.46;
const REACH = 42, D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];

const spanAt = (F, x, z, y) => F.column(x, z).find((s) => s.lo < y && s.hi > y);
// is the straight line between two points in the air?
function clear(F, ax, ay, az, bx, by, bz) {
  const n = Math.ceil(Math.hypot(bx - ax, bz - az) * 2) || 1;
  for (let k = 1; k < n; k++) { const t = k / n, x = ax + (bx - ax) * t, z = az + (bz - az) * t, y = ay + (by - ay) * t; if (!spanAt(F, Math.floor(x), Math.floor(z), y) || F.blockedBy(x, z, y - 1, -0.1)) return false; }
  return true;
}
// can its face be read by one standing at (x, z) on a floor at height y?
export function readsSign(F, x, z, y, s, most = 45) {
  const dx = x - s.x, dz = z - s.z, d = Math.hypot(dx, dz);
  return d < most && d > 0.3 && (dx * s.nx + dz * s.nz) / d > 0.3 && Math.abs(s.y - y) < 9 && clear(F, x, y + 1.6, z, s.x + s.nx * 0.12, s.y, s.z + s.nz * 0.12);
}
// for one who has strayed: the sign furthest along that can be read from here, but not beyond the one ahead; -1 for none
export function signFor(F, x, z, y, ahead) {
  for (let k = Math.min(ahead, F.signs.length - 1); k >= 0; k--) if (readsSign(F, x, z, y, F.signs[k])) return k;
  return -1;
}

const floorAt = (F, x, z, y) => F.column(x, z).find((s) => Math.abs(s.lo - y) < 0.75);
// a flat piece of wall wide enough for a sign, looking along (nx, nz), whose air tile is (x, z)
function wallFor(F, x, z, y, nx, nz) {
  for (let k = -1; k <= 1; k++) {
    const a = x + (nz ? k : 0), c = z + (nx ? k : 0);
    if (!spanAt(F, a, c, y - 0.3) || !spanAt(F, a, c, y + 0.35) || F.blockedBy(a + 0.5, c + 0.5, y - 1.2, 0)) return false;
    if (F.column(a - nx, c - nz).some((s) => s.lo < y + 0.35 && s.hi > y - 0.35)) return false;
    if (F.windows.some((w) => w.dx === nx && w.dz === nz && w.x === a && w.z === c && w.y0 < y + 0.6 && w.y1 > y - 0.6)) return false;
  }
  return true;
}
// where a sign may stand for one who comes from (vx, vz) and passes p, best kind first
function* places(F, p, vx, vz, onLine) {
  const s = floorAt(F, p.x, p.z, p.y);
  if (!s) return;
  const facing = D4.map(([x, z]) => [x, z, (x * (vx - p.x) + z * (vz - p.z)) / (Math.hypot(vx - p.x, vz - p.z) || 1)]).filter((d) => d[2] > 0.35).sort((a, b) => b[2] - a[2]);
  const base = { floor: p.y, px: p.x + 0.5, pz: p.z + 0.5 };
  for (const [nx, nz] of facing) for (let k = 0; k <= 5; k++) {
    const x = p.x - nx * k, z = p.z - nz * k, y = p.y + 1.95;
    if (!spanAt(F, x, z, y)) break;
    if (wallFor(F, x, z, y, nx, nz)) { yield { ...base, how: 'wall', nx, nz, y, x: nx ? x + (nx > 0 ? 0 : 1) : x + 0.5, z: nz ? z + (nz > 0 ? 0 : 1) : z + 0.5, gain: 8 - k }; break; }
  }
  const [nx, nz] = facing[0] ?? [], room = s.hi - s.lo;
  if (nx === undefined) return;
  if (room >= 3 && room <= 6.4) {
    const level = [-1, 0, 1].every((k) => spanAt(F, p.x + (nz ? k : 0), p.z + (nx ? k : 0), p.y + 2.6));
    if (level) yield { ...base, how: 'hung', nx, nz, y: p.y + 2.62, x: p.x + 0.5, z: p.z + 0.5, roof: s.hi, gain: 3 };
  }
  // out in the open it stands on a post beside the way
  for (const side of [2, -2, 3, -3]) {
    const x = p.x + (nz ? side : 0), z = p.z + (nx ? side : 0), q = floorAt(F, x, z, p.y);
    if (q && !onLine.has(F.at(x, z)) && !(q.wl - q.lo > 0.5) && !F.blockedBy(x + 0.5, z + 0.5, q.lo, 0.5) && [-1, 1].every((k) => spanAt(F, x + (nz ? k : 0), z + (nx ? k : 0), p.y + 2))) { yield { ...base, how: 'post', nx, nz, y: q.lo + 1.95, foot: q.lo, x: x + 0.5, z: z + 0.5, gain: 0 }; break; }
  }
}

export function laySigns(F) {
  const L = F.line;
  F.signs = [];
  // the line and a tile to each side: no post stands in the way of any pass of it
  const onLine = new Set(L.flatMap((p) => [-1, 0, 1].flatMap((b) => [-1, 0, 1].map((a) => F.at(p.x + a, p.z + b)))));
  for (let i = 0; i < L.length - 4;) {
    const v = L[i], w = L[i + 1];
    let best = null, plain = null;
    for (let k = i + 3; k < Math.min(L.length, i + 60); k++) {
      const p = L[k];
      if (Math.hypot(p.x - v.x, p.z - v.z) > REACH || Math.abs(p.y - v.y) > 5) break;
      for (const s of places(F, p, v.x, v.z, onLine)) {
        if (F.signs.some((q) => Math.hypot(q.x - s.x, q.z - s.z) < 3 && Math.abs(q.y - s.y) < 1.5)) continue;   // never two in one place
        if (!plain) plain = { ...s, at: k };
        if (s.gain + k <= (best ? best.gain + best.at : -1)) continue;
        if (readsSign(F, v.x + 0.5, v.z + 0.5, v.y, s) && readsSign(F, w.x + 0.5, w.z + 0.5, w.y, s)) best = { ...s, at: k };
      }
    }
    const s = best ?? plain;
    if (!s) { i += 3; continue; }
    // which way from here: where the line is some steps on, as seen by one who reads the sign
    const p = L[s.at], q = L[Math.min(L.length - 1, s.at + 7)], far = L[Math.min(L.length - 1, s.at + 12)], fx = -s.nx, fz = -s.nz, dx = q.x - p.x, dz = q.z - p.z;
    s.turn = dx || dz ? (Math.round(Math.atan2(dx * -fz + dz * fx, dx * fx + dz * fz) / (Math.PI / 4)) + 8) % 8 : 0;
    s.climb = far.y - p.y > 1.1 ? 1 : far.y - p.y < -1.1 ? -1 : 0;
    s.leg = Math.max(0, F.marks.findIndex((m) => s.at < m.step - 3));
    if (s.at >= F.marks.at(-1).step - 3) s.leg = F.marks.length - 1;
    F.signs.push(s);
    if (s.how === 'post') { const i = F.at(Math.floor(s.x), Math.floor(s.z)); (F.by.get(i) ?? F.by.set(i, []).get(i)).push({ x: s.x, z: s.z, r: 0.04, y0: s.foot, y1: s.y }); }   // one cannot walk through it
    i = s.at;
  }
  wallLamps(F);
}

// small round lamps on the wall: where the main line goes through a narrow way one in about nine metres, and where no other
// light is near it, so that nobody has to go on into black
function wallLamps(F) {
  const put = [];
  let run = 0;
  F.line.forEach((p, i) => {
    const n = F.line[i + 1], s = floorAt(F, p.x, p.z, p.y);
    if (!n || !s) return;
    const dx = n.x - p.x, dz = n.z - p.z, y = p.y + 2.05, free = (e) => { let k = 1; while (k < 7 && spanAt(F, p.x + dz * e * k, p.z + dx * e * k, y)) k++; return k; };
    const narrow = free(1) + free(-1) <= 7;
    if (!narrow) run = 0;
    else if (run++ < 2) return;
    if (!narrow && [...F.lamps, ...F.windows].some((l) => { const h = l.y ?? l.y0; return Math.hypot(l.x - p.x, l.z - p.z) < 11 && h > p.y && h < p.y + 9 && clear(F, p.x + 0.5, p.y + 1.6, p.z + 0.5, l.x + (l.dx ?? 0) * 0.6, h - 0.3, l.z + (l.dz ?? 0) * 0.6); })) return;
    if (put.some((l) => Math.abs(l.y - y) < 2.5 && Math.hypot(l.x - p.x, l.z - p.z) < 9)) return;
    for (const [nx, nz] of [[dz, dx], [-dz, -dx]]) for (let k = 0; k <= (narrow ? 3 : 9); k++) {
      const x = p.x - nx * k, z = p.z - nz * k;
      if (!spanAt(F, x, z, y)) break;
      if (!wallFor(F, x, z, y, nx, nz)) continue;
      const l = { kind: 'wall', nx, nz, y, r: 0.17, power: narrow ? 0.34 : 0.6, x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5 };
      if (F.signs.some((q) => Math.hypot(q.x - l.x, q.z - l.z) < 1.6 && Math.abs(q.y - y) < 1)) continue;
      put.push(l);
      return;
    }
  });
  F.lamps.push(...put);
}
