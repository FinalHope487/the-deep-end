// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.look), writes its own list and nothing else. A hollow, niche or recess it
// wants is cut by a ground file that leaves a list of the places. No import from another placing file: what two need goes to a file of its own.
// The few things that stand about: plain data, the same from the same seed. Every open space is of one of five worlds
// (js/field-looks.js) and is given one or two arrangements of that, or none. Things stand along walls and at the water's edge, in rows, evenly apart, and
// now and then one of a row is not as the others are. The map does not change by them and they never stand in anybody's way:
// not on the main line, never where the ground would fall into two parts without them.
//   layProps(F, { moved, murals }) -> [{ kind, x, y, z, yaw, size, old, pick }]    the area's own positions; y: the floor (of a clock: its middle)
//   bodiesOf(list, ox, oz) -> what of them one runs into, as js/field.js blockedBy() asks for it
// yaw 0 looks to +z, with its back to -z.
import { HALF } from './field-size.js';
import { LOOKS, ZONES, zoneAt } from './field-looks.js';

// metres across, deep and high; solid: is it in the way of a body?
export const THINGS = {
  bench: { w: 1.8, d: 0.42, h: 0.45, solid: true }, lounger: { w: 0.65, d: 1.9, h: 0.85, solid: true }, plant: { w: 0.9, d: 0.9, h: 1.4, solid: true, r: 0.3 },
  ball: { w: 1, d: 1, h: 1, solid: true, r: 0.45 }, clock: { w: 0.6, d: 0.08, h: 0.6 }, shower: { w: 0.8, d: 0.45, h: 2.2 }, locker: { w: 0.4, d: 0.5, h: 1.9, solid: true },
  guard: { w: 0.9, d: 1.1, h: 2.3, solid: true }, block: { w: 0.55, d: 0.7, h: 0.72, solid: true }, chair: { w: 0.56, d: 0.56, h: 0.82, solid: true },
};
const D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]], r2 = (v) => Math.round(v * 100) / 100;

// the arrangements. at: along a wall, along the edge of a pool, or free on the floor; n: how many; apart: from middle to middle;
// deep: tiles of clear floor before the wall or behind the edge; odd: the chance that one of them is not as the others
const ROWS = {
  benches: { kind: 'bench', at: 'wall', n: [2, 4], apart: 3.2, deep: 3 },
  lockers: { kind: 'locker', at: 'wall', n: [9, 18], apart: 0.4, deep: 3, whole: true },
  showers: { kind: 'shower', at: 'wall', n: [4, 8], apart: 1.2, deep: 3 },
  plants: { kind: 'plant', at: 'wall', n: [4, 8], apart: 2.4, deep: 3 },
  plant: { kind: 'plant', at: 'wall', n: [1, 1], apart: 1, deep: 3 },
  clock: { kind: 'clock', at: 'wall', n: [1, 1], apart: 1, deep: 4, high: 2.6 },
  loungers: { kind: 'lounger', at: 'edge', n: [3, 7], apart: 1.6, deep: 4, odd: 0.35 },
  blocks: { kind: 'block', at: 'edge', n: [3, 6], apart: 2.4, deep: 2 },
  guard: { kind: 'guard', at: 'edge', n: [1, 1], apart: 1, deep: 3 },
  chair: { kind: 'chair', at: 'free', n: [1, 1] },
  stacks: { kind: 'chair', at: 'wall', n: [2, 3], apart: 0.8, deep: 3, stack: true },
  balls: { kind: 'ball', at: 'free', n: [2, 5] },
};
const SHARE = 0.8, APART = 9;   // of the open spaces are given anything; metres between two arrangements

export function layProps(F, { moved = () => false, murals = [] } = {}) {
  let seed = (F.seed ^ 0x70726f70) >>> 0;
  const r = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t ^= t + Math.imul(t ^ (t >>> 7), 61 | t); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const line = new Set(F.line.map((p) => `${p.x},${p.z},${Math.round(p.y * 10)}`)), onLine = (x, z, y) => line.has(`${x},${z},${Math.round(y * 10)}`);
  const inner = (x, z) => x >= -HALF + 6 && z >= -HALF + 6 && x < HALF - 6 && z < HALF - 6 && !F.foreign[F.at(x, z)];
  // the floor of (x, z) at height y, dry, with room to stand and nothing on it
  const floor = (x, z, y) => { const s = inner(x, z) && F.column(x, z).find((q) => Math.abs(q.lo - y) < 0.02); return s && !(s.wl > s.lo) && s.k !== 2 && s.k !== 3 && !s.well && s.hi - y >= 2.4 && !F.blockedBy(x + 0.5, z + 0.5, y, 0.5) ? s : null; };
  const air = (x, z, y0, y1) => F.column(x, z).some((s) => s.lo < y1 && s.hi > y0);

  // does a thing hang or stand where it would be?
  const things = [...F.windows.map((w) => [w.x + 0.5, w.z + 0.5, 1.9, w.y0 - 0.2, w.y1]), ...F.lamps.filter((l) => l.nx !== undefined).map((l) => [l.x, l.z, 0.9, l.y - 0.4, l.y + 0.4]),
    ...murals.map((m) => [m.x, m.z, m.w / 2 + 0.6, m.y - m.h / 2, m.y + m.h / 2]), ...F.arches.map((a) => [a.x, a.z, 2.6, a.y - 4, a.y + 4]), ...F.marks.map((m) => [m.x, m.z, 9, m.y - 4, m.y + 12]),
    ...F.slides.flatMap((q) => q.pts.map(([x, y, z]) => [x, z, 1.8, y - 1.6, y + 1.6])), ...(F.ladders ?? []).map((q) => [q.x + 0.5, q.z + 0.5, 1.8, -999, 999])];
  const near = new Map();
  for (const t of things) for (let c = Math.floor((t[1] - t[2]) / 4); c <= Math.floor((t[1] + t[2]) / 4); c++) for (let a = Math.floor((t[0] - t[2]) / 4); a <= Math.floor((t[0] + t[2]) / 4); a++) { const k = a * 1000 + c; (near.get(k) ?? near.set(k, []).get(k)).push(t); }
  const taken = (x, z, y0, y1) => (near.get(Math.floor(x / 4) * 1000 + Math.floor(z / 4)) ?? []).some(([a, c, d, lo, hi]) => Math.abs(a - x) < d && Math.abs(c - z) < d && lo < y1 && hi > y0);

  // straight stretches of wall and of pool's edge, each by the open space it lies in: { x, z, d, y, long }, from its first tile on
  const spaces = new Map(), siteOf = (i, s) => (s.k === 0 ? F.reaches[F.own[i]] : s.k >= 4 ? F.lands[s.k - 4]?.reaches[F.lands[s.k - 4].own[i]] : null);
  const spaceOf = (x, z, s) => { const R = siteOf(F.at(x, z), s); if (!R) return null; const k = `${Math.round(R.x)},${Math.round(R.z)},${s.k}`; return spaces.get(k) ?? spaces.set(k, { x: R.x, z: R.z, look: R.look, wall: [], edge: [], free: [] }).get(k); };
  const clear = (x, z, d, y, deep) => { const [dx, dz] = D4[d]; for (let k = 0; k < deep; k++) if (!floor(x - dx * k, z - dz * k, y)) return false; return !onLine(x, z, y); };
  const wallAt = (x, z, d, y) => { const [dx, dz] = D4[d], px = x + (dx > 0 ? 1 : 0), pz = z + (dz > 0 ? 1 : 0); return !air(x + dx, z + dz, y - 0.05, y + 2.9) && ![0, 1].some((k) => [y + 0.1, y + 1.2, y + 2.4].some((h) => moved(px + (dz ? k : 0), pz + (dx ? k : 0), h))) && !taken(x + 0.5 + dx * 0.5, z + 0.5 + dz * 0.5, y, y + 2.4); };
  const edgeAt = (x, z, d, y) => { const [dx, dz] = D4[d]; return inner(x + dx, z + dz) && F.column(x + dx, z + dz).some((s) => s.wl > s.lo + 0.5 && s.wl <= y + 0.02 && s.wl > y - 0.9 && s.hi > y + 2) && !taken(x + 0.5, z + 0.5, y, y + 2.4); };
  const seen = new Set();
  for (let z = -HALF + 6; z < HALF - 6; z++) for (let x = -HALF + 6; x < HALF - 6; x++) for (const s of F.foreign[F.at(x, z)] ? [] : F.column(x, z)) {
    if (!floor(x, z, s.lo)) continue;
    const S = spaceOf(x, z, s), y = s.lo;
    if (!S) continue;
    if (((x * 7 + z * 13) & 15) === 0) S.free.push([x, z, y]);
    for (let d = 0; d < 4; d++) for (const [name, at] of [['wall', wallAt], ['edge', edgeAt]]) {
      const key = (a, c) => `${name}${d},${a},${c},${y}`, [ax, az] = D4[d][0] ? [0, 1] : [1, 0], good = (a, c) => at(a, c, d, y) && clear(a, c, d, y, name === 'edge' ? 2 : 3);
      if (seen.has(key(x, z)) || !good(x, z)) continue;
      let long = 0;
      while (good(x + ax * long, z + az * long)) { seen.add(key(x + ax * long, z + az * long)); long++; }
      if (long >= 2) S[name].push({ x, z, d, y, long });
    }
  }

  const out = [], spots = [];
  // Would the ground about these fall apart? Tiles that hang together in the piece round them must do so still
  const parts = (made) => {
    const y = made[0].y, xs = made.map((q) => q.x), zs = made.map((q) => q.z), x0 = Math.floor(Math.min(...xs)) - 4, x1 = Math.floor(Math.max(...xs)) + 4, z0 = Math.floor(Math.min(...zs)) - 4, z1 = Math.floor(Math.max(...zs)) + 4;
    const bodies = bodiesOf([...made, ...out.filter((q) => Math.abs(q.y - y) < 3 && q.x > x0 - 2 && q.x < x1 + 2 && q.z > z0 - 2 && q.z < z1 + 2)], 0, 0), hit = (x, z) => bodies.some((b) => (b.r === undefined ? Math.abs(x - b.x) < b.hx + 0.3 && Math.abs(z - b.z) < b.hz + 0.3 : Math.hypot(x - b.x, z - b.z) < b.r + 0.3));
    const stand = (x, z, h) => F.column(x, z).find((s) => Math.abs(s.lo - h) < 0.45 && s.hi - s.lo >= 1.9 && !F.blockedBy(x + 0.5, z + 0.5, s.lo));
    const count = (with_) => { const got = new Map(); let n = 0, lost = 0; for (let z = z0; z <= z1; z++) for (let x = x0; x <= x1; x++) {
      const s = stand(x, z, y); if (!s || got.has(`${x},${z}`)) continue;
      if (with_ && hit(x + 0.5, z + 0.5)) { lost++; if (onLine(x, z, s.lo)) return Infinity; continue; }
      n++; const q = [[x, z, s.lo]]; got.set(`${x},${z}`, n);
      for (let k = 0; k < q.length; k++) for (const [dx, dz] of D4) { const X = q[k][0] + dx, Z = q[k][1] + dz; if (X < x0 || X > x1 || Z < z0 || Z > z1 || got.has(`${X},${Z}`)) continue; const t = stand(X, Z, q[k][2]); if (!t || (with_ && hit(X + 0.5, Z + 0.5))) continue; got.set(`${X},${Z}`, n); q.push([X, Z, t.lo]); }
    } return lost ? n : n; };
    return count(true) <= count(false);
  };
  const far = (x, z, y) => spots.every((p) => Math.abs(p[1] - y) > 3 || Math.hypot(p[0] - x, p[2] - z) > APART);
  // is there a lamp or a window about, for a thing to be seen by?
  const lit = (x, z, y) => F.lamps.some((l) => l.y > y && l.y < y + 9 && Math.hypot(l.x - x, l.z - z) < 8) || F.windows.some((w) => w.y1 > y && w.y0 < y + 6 && Math.hypot(w.x - x, w.z - z) < 11);
  // The places where it may be, in a shuffled order; before the others those one sees from the main line, and those with light
  const seenFrom = (x, z, y) => F.line.some((p) => Math.abs(p.y - y) < 3 && Math.hypot(p.x - x, p.z - z) < 15);
  const some = (list) => list.map((v) => { const [x, z, y] = Array.isArray(v) ? v : [v.x + (D4[v.d][0] ? 0 : v.long / 2), v.z + (D4[v.d][0] ? v.long / 2 : 0), v.y]; return [r() + (seenFrom(x, z, y) ? 0 : 1) + (lit(x, z, y) ? 0 : 1.5), v]; }).sort((a, b) => a[0] - b[0]).map((v) => v[1]);
  const hour = r();   // the clocks of an area have all stopped at the same time
  const put = (S, name) => {
    const G = ROWS[name], T = THINGS[G.kind], want = G.n[0] + Math.floor(r() * (G.n[1] - G.n[0] + 1)), old = r(), tall = 1.2 + 0.3 * r();   // (plants as high as a man and higher: a dark shape one sees from afar)
    const thing = (x, y, z, yaw, more) => ({ kind: G.kind, x: r2(x), y: r2(y), z: r2(z), yaw, size: 1, old: r2(Math.min(1, old * 0.8 + r() * 0.2)), pick: r2(G.kind === 'clock' ? hour : r()), ...more });
    if (G.at === 'free') {
      for (const [x, z, y] of some(S.free).slice(0, 14)) {
        if (!far(x, z, y)) continue;
        const made = [], turn = r() * Math.PI * 2;
        for (let tries = 0; made.length < want && tries < want * 6; tries++) {
          const size = G.kind === 'ball' ? r2(made.length ? 0.4 + 0.6 * r() : 1.2 + 0.5 * r()) : 1, a = r() * Math.PI * 2, d = made.length ? 0.8 + r() * 2.4 : 0, X = x + 0.5 + Math.cos(a) * d, Z = z + 0.5 + Math.sin(a) * d;
          const ok = [-1, 0, 1].every((p) => [-1, 0, 1].every((q) => floor(Math.floor(X) + p, Math.floor(Z) + q, y) && !onLine(Math.floor(X) + p, Math.floor(Z) + q, y)));
          if (ok && !taken(X, Z, y, y + 2) && made.every((q) => Math.hypot(q.x - X, q.z - Z) > (q.size + size) / 2 + 0.25)) made.push(thing(X, y, Z, turn, { size, ...(G.kind === 'chair' ? { pick: r2(r() * 0.8) } : {}) }));
        }
        if (made.length >= Math.min(2, want) && parts(made)) { out.push(...made); spots.push([x, y, z]); return true; }
      }
      return false;
    }
    for (const L of some(S[G.at])) {
      const n = Math.min(want, Math.floor((L.long - 0.3 - T.w) / G.apart) + 1), [dx, dz] = D4[L.d], [ax, az] = dx ? [0, 1] : [1, 0];
      if (n < Math.min(G.n[0], 2) || (G.whole && n < G.n[0])) continue;
      const wide = (n - 1) * G.apart, first = G.whole ? T.w / 2 + 0.15 + r() * Math.max(0, L.long - 0.3 - T.w - wide) : (L.long - wide) / 2, mid = first + wide / 2, X = L.x + ax * mid, Z = L.z + az * mid;
      if (!far(X, Z, L.y)) continue;
      // before the wall, or behind the edge looking at the water
      const back = G.at === 'wall' ? 0.5 - T.d / 2 - 0.01 : 0.5 - T.d / 2 - (G.kind === 'lounger' ? 0.55 : G.kind === 'guard' ? 0.3 : 0.06), yaw = G.at === 'wall' ? Math.atan2(-dx, -dz) : Math.atan2(dx, dz);
      const deep = [0, 1, 2, 3].every((k) => k >= G.deep || [0, 0.5, 1].every((t) => floor(Math.floor(L.x + ax * (first + wide * t)) - dx * k, Math.floor(L.z + az * (first + wide * t)) - dz * k, L.y)));
      if (!deep) continue;
      const odd = r() < (G.odd ?? 0) ? Math.floor(r() * n) : -1;
      const made = Array.from({ length: n }, (_, k) => { const t = first + k * G.apart; return thing((dx ? L.x + 0.5 : L.x + t) + dx * back, L.y + (G.high ?? 0), (dz ? L.z + 0.5 : L.z + t) + dz * back, yaw + (k === odd ? Math.PI : 0), G.kind === 'plant' ? { size: r2(tall + 0.12 * r()) } : G.stack ? { pick: r2(0.86 + 0.14 * r()) } : G.kind === 'chair' ? { pick: r2(r() * 0.8) } : {}); });
      if (T.solid && !parts(made)) continue;
      out.push(...made); spots.push([X, L.y, Z]);
      return true;
    }
    return false;
  };
  for (const S of spaces.values()) {
    if (r() > SHARE && !S.free.some((q) => seenFrom(...q))) continue;
    const L = LOOKS[S.look ?? 0];
    for (const [name, share] of L.put ?? (L.marked ? [] : ZONES[L.zone < 0 ? zoneAt(S.x + (F.ox ?? 0)) : L.zone].put)) if (r() < share) put(S, name);
  }
  return out;
}

export function bodiesOf(list, ox, oz) {
  return list.filter((q) => THINGS[q.kind].solid).map((q) => {
    const T = THINGS[q.kind], y1 = q.y + (q.kind === 'chair' && q.pick > 0.85 ? 1.2 : T.h * q.size), at = { x: q.x + ox, z: q.z + oz, y0: q.y, y1, kind: 'prop' };
    if (T.r) return { ...at, r: T.r * q.size };
    const c = Math.abs(Math.cos(q.yaw)), s = Math.abs(Math.sin(q.yaw));
    return { ...at, hx: (T.w * c + T.d * s) / 2, hz: (T.w * s + T.d * c) / 2 };
  });
}
// the room each of them takes up, for what is to keep clear of it: round about its middle, from y0 to y1
export const roomsOf = (list) => list.map((q) => { const T = THINGS[q.kind], k = q.kind === 'clock'; return { x: q.x, z: q.z, r: (Math.max(T.w, k ? 0 : T.d) * q.size) / 2, y0: k ? q.y - 0.3 : q.y, y1: k ? q.y + 0.3 : q.y + (q.kind === 'chair' && q.pick > 0.85 ? 1.2 : T.h * q.size) }; });
