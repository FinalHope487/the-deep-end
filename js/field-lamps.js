// STAGE 3, placing (docs/project-rules.md〈模組邊界〉). Reads the finished ground (F.column, F.look), writes its own list and nothing else. A hollow, niche or recess it
// wants is cut by a ground file that leaves a list of the places. No import from another placing file: what two need goes to a file of its own.
// The lamps in the ceilings, and one more wherever it is still dark
import { SIZE, HALF } from './field-size.js';
import { spanAt, floorAt, clear, wallFor } from './field-sight.js';
import { markOf } from './field-areas.js';
import { LOOKS } from './field-looks.js';

const D4 = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const markKind = (F, m) => m.kind ?? markOf(m.n, F.halls)?.kind;
const hallNear = (F, x, z, pad = 14) => F.marks.find((m) => Math.abs(x - m.x) <= pad && Math.abs(z - m.z) <= pad);

// How lamps hang: by the ceiling they are in, never by a grid of the world.
//   A ceiling is what lies at one height without a break. The largest rectangle in it is lit first, then the next one that is
//   still far from any lamp. In a rectangle the lamps stand in even rows along it: in the middle of the bays where columns stand,
//   else shared out evenly, as far from the walls as half the way to the next. A narrow way has one row in its middle, a small
//   place one lamp in its centre. One that has no room is left out: it is never put beside its row.
//   One kind of lamp to a place: round, square or long.
const KINDS = {
  round: [{ shape: 'round', r: 0.5 }, { shape: 'round', r: 0.75 }], square: [{ shape: 'square', r: 0.45 }, { shape: 'square', r: 0.65 }],
  long: [{ shape: 'long', r: 0.5, half: 1 }, { shape: 'long', r: 0.6, half: 1.5 }], sky: [{ shape: 'round', r: 0.75 }, { kind: 'sky', r: 1.6 }],
};
// All the lamps of an area, once its ground is finished: those the ground itself was made for (F.fittings), daylight over the landmarks,
// the ceilings, the walls along the way, and last what is still dark
export function lightUp(F) {
  F.lamps = F.fittings.map((l) => ({ ...l }));
  for (const m of F.marks) {
    const kind = markKind(F, m), top = F.column(m.x, m.z).at(-1).hi;
    if (kind === 'core') {
      F.lamps.push({ kind: 'sky', x: m.x, z: m.z, r: m.hall?.skyR ?? 5.6, y: top, power: 1.6, focus: 0.75, hall: 'core' });
    } else if (kind === 'skylight') {
      F.lamps.push({ kind: 'sky', x: m.x, z: m.z, r: m.hall?.skyR ?? 10.2, y: top, power: 2.2, bright: 1, hall: 'skylight' });
    } else if (kind === 'inverted') {
      const H = m.hall;
      F.lamps.push({ kind: 'pool', x: m.x, z: m.z, r: H ? Math.max(H.poolHx, H.poolHz) : 6.4, hx: H?.poolHx ?? 6.4, hz: H?.poolHz ?? 5.2, y: H?.waterY ?? (top - 2.4), bedY: H?.bedY ?? (top - 0.12), power: 1.25, hall: 'inverted', noMesh: true });
    } else if (kind === 'broken') {
      // No central skylight: high perimeter linear ceiling strips wash the shaft walls evenly in medium-dim cool grey,
      // paired with restrained bulkhead lamps along the winding gallery & ground perimeter so paths, stairs, balconies & signs read clearly while upper voids stay pitch-black.
      const H = m.hall, placed = [];
      for (const st of H?.strips ?? []) {
        const sx = m.x + st.ox, sz = m.z + st.oz;
        // Uniform strip power avoids cloudy uneven ceiling patches while keeping subtle directional wash down the shaft
        const len = Math.hypot(st.ox, st.oz) || 1;
        F.lamps.push({ kind: 'panel', shape: 'long', x: sx, z: sz, y: top, hx: st.hx, hz: st.hz, r: 0.55, power: 0.72, hall: 'broken', slant: [-st.ox / len * 0.24, -0.97, -st.oz / len * 0.24] });
      }
      for (let dz = -13; dz <= 13; dz++) for (let dx = -13; dx <= 13; dx++) {
        const X = m.x + dx, Z = m.z + dz;
        if (!F.inside(X, Z)) continue;
        for (const s of F.column(X, Z)) {
          if (s.k !== 3 || s.hi - s.lo < 2.3 || s.wl > s.lo + 1.8) continue;
          const y = s.lo + 2.05;
          if (placed.some((l) => Math.hypot(l.x - X, l.z - Z, (l.y - y) * 1.2) < 10.5)) continue;
          const at = D4.find(([nx, nz]) => wallFor(F, X, Z, y, nx, nz));
          if (at) {
            const [nx, nz] = at;
            const l = { kind: 'wall', nx, nz, y, r: 0.17, power: 0.44, hall: 'broken', x: nx ? X + (nx > 0 ? 0.08 : 0.92) : X + 0.5, z: nz ? Z + (nz > 0 ? 0.08 : 0.92) : Z + 0.5 };
            placed.push(l);
            F.lamps.push(l);
          }
        }
      }
      // Wall bulkhead lamps mounted near the ground perimeter so walkways, lower broken stairs & signs are clearly legible from both ground and upper gallery
      const foot = F.column(m.x, m.z)[0]?.lo ?? m.y;
      for (const [dx, dz] of D4) {
        const y = foot + 2.15;
        for (let r = 8; r <= 14; r++) {
          const X = m.x + dx * r, Z = m.z + dz * r;
          if (!F.inside(X, Z)) break;
          if (wallFor(F, X, Z, y, -dx, -dz)) {
            const l = { kind: 'wall', nx: -dx, nz: -dz, y, r: 0.17, power: 0.68, hall: 'broken', x: -dx ? X + (-dx > 0 ? 0.08 : 0.92) : X + 0.5, z: -dz ? Z + (-dz > 0 ? 0.08 : 0.92) : Z + 0.5 };
            if (!placed.some((o) => Math.hypot(o.x - l.x, o.z - l.z, o.y - l.y) < 8)) { placed.push(l); F.lamps.push(l); }
            break;
          }
        }
      }
    } else if (kind === 'ring') {
      // Small cold-white skylight focused tightly inside the column ring; subtle wall bulkheads keep winding gallery & signs legible while hall stays dim
      const H = m.hall, placed = [];
      F.lamps.push({ kind: 'sky', x: m.x, z: m.z, r: H?.skyR ?? 3.2, y: top, power: 1.5, hall: 'ring' });
      for (let dz = -13; dz <= 13; dz++) for (let dx = -13; dx <= 13; dx++) {
        const X = m.x + dx, Z = m.z + dz;
        if (!F.inside(X, Z)) continue;
        for (const s of F.column(X, Z)) {
          if (s.k !== 3 || s.hi - s.lo < 2.3 || s.wl > s.lo + 1.8) continue;
          const y = s.lo + 2.05;
          if (placed.some((l) => Math.hypot(l.x - X, l.z - Z, (l.y - y) * 1.2) < 12.5)) continue;
          const at = D4.find(([nx, nz]) => wallFor(F, X, Z, y, nx, nz));
          if (at) {
            const [nx, nz] = at;
            const l = { kind: 'wall', nx, nz, y, r: 0.17, power: 0.30, hall: 'ring', x: nx ? X + (nx > 0 ? 0.08 : 0.92) : X + 0.5, z: nz ? Z + (nz > 0 ? 0.08 : 0.92) : Z + 0.5 };
            placed.push(l);
            F.lamps.push(l);
          }
        }
      }
      const foot = H?.y0 ?? F.column(m.x, m.z)[0]?.lo ?? m.y;
      for (const [dx, dz] of D4) {
        const y = foot + 2.15;
        for (let r = 8; r <= 14; r++) {
          const X = m.x + dx * r, Z = m.z + dz * r;
          if (!F.inside(X, Z)) break;
          if (wallFor(F, X, Z, y, -dx, -dz)) {
            const l = { kind: 'wall', nx: -dx, nz: -dz, y, r: 0.17, power: 0.28, hall: 'ring', x: -dx ? X + (-dx > 0 ? 0.08 : 0.92) : X + 0.5, z: -dz ? Z + (-dz > 0 ? 0.08 : 0.92) : Z + 0.5 };
            if (!placed.some((o) => Math.hypot(o.x - l.x, o.z - l.z, o.y - l.y) < 11)) { placed.push(l); F.lamps.push(l); }
            break;
          }
        }
      }
    } else if (kind === 'abyss') {
      // Darkest hall: no central skylight; one restrained overhead lamp over the white diving board + dim perimeter wall bulkheads so walkways & signs read clearly
      const H = m.hall, placed = [];
      if (H?.board) {
        const b = H.board, bx = (b.x0 + b.x1) / 2, bz = (b.z0 + b.z1) / 2;
        if (F.inside(Math.floor(bx), Math.floor(bz)) && F.column(Math.floor(bx), Math.floor(bz)).some((s) => Math.abs(s.hi - top) < 0.05)) {
          F.lamps.push({ kind: 'panel', shape: 'round', x: Math.round(bx * 2) / 2, z: Math.round(bz * 2) / 2, r: 0.6, y: top, power: 0.56, hall: 'abyss' });
        }
      }
      const foot = H?.y0 ?? m.y;
      for (let dz = -13; dz <= 13; dz++) for (let dx = -13; dx <= 13; dx++) {
        if (Math.abs(dx) < 8 && Math.abs(dz) < 8) continue;
        const X = m.x + dx, Z = m.z + dz;
        if (!F.inside(X, Z)) continue;
        for (const s of F.column(X, Z)) {
          if (s.hi - s.lo < 2.3 || s.wl > s.lo + 1.8) continue;
          const isGround = Math.abs(s.lo - foot) < 0.45, isStair = s.k === 3;
          if (!isGround && !isStair) continue;
          const y = s.lo + 2.05, minGap = isGround ? 9.0 : 11.5;
          if (placed.some((l) => Math.hypot(l.x - X, l.z - Z, (l.y - y) * 1.2) < minGap)) continue;
          const at = D4.find(([nx, nz]) => wallFor(F, X, Z, y, nx, nz));
          if (at) {
            const [nx, nz] = at;
            const l = { kind: 'wall', nx, nz, y, r: 0.17, power: isGround ? 0.68 : 0.46, hall: 'abyss', x: nx ? X + (nx > 0 ? 0.08 : 0.92) : X + 0.5, z: nz ? Z + (nz > 0 ? 0.08 : 0.92) : Z + 0.5 };
            placed.push(l);
            F.lamps.push(l);
          }
        }
      }
    } else if (!F.marks.some((q) => q !== m && q.hall && Math.hypot(q.x - m.x, q.z - m.z) < 20)) {   // (not for the way out of the last hall: that hall is dark)
      F.lamps.push({ kind: 'sky', x: m.x, z: m.z, r: 5, y: top, power: 1 });
    }
  }
  if (F.hall) { const { lx, lz } = F.hall, c = F.column(lx, lz)[0]; if (c) F.lamps.push({ kind: 'sky', x: lx, z: lz, r: 2.5, y: c.hi, power: 1 }); }   // what shines round the corner one sees first
  for (const p of F.hall ? [0, 11, 22] : []) { const H = F.hall, x = F.start[0] + (H.axis ? 0 : H.dir * p), z = F.start[1] + (H.axis ? H.dir * p : 0), c = F.column(x, z)[0]; if (c && [[-1, -1], [0, -1], [-1, 0]].every(([a, b]) => F.column(x + a, z + b).some((q) => Math.abs(q.hi - c.hi) < 0.05))) F.lamps.push({ kind: 'panel', shape: 'round', x, z, r: 0.5, y: c.hi, power: 0.8 }); }   // and a row of lamps over the path
  hangLamps(F); wallLamps(F); lightDark(F);
}

const EDGE = 0.55;   // of ceiling left beside a lamp, at least

// the largest rectangle of a w x d mask, no side under 3: [x, z, w, d]
function largest(mask, w, d) {
  const up = new Int32Array(w + 1), stack = [];
  let best = null, most = 0;
  for (let z = 0; z < d; z++) {
    for (let x = 0; x < w; x++) up[x] = mask[z * w + x] ? up[x] + 1 : 0;
    stack.length = 0;
    for (let x = 0; x <= w; x++) {
      let from = x;
      while (stack.length && stack.at(-1)[1] >= up[x]) { const [at, h] = stack.pop(); from = at; if (h >= 3 && x - at >= 3 && h * (x - at) > most) { most = h * (x - at); best = [at, z - h + 1, x - at, h]; } }
      stack.push([from, up[x]]);
    }
  }
  return best;
}

// the middle of the ceiling over (x, z), across and along, if there is room for a small round lamp
function middle(F, x, z, y) {
  const roof = (a, c) => F.column(a, c).some((q) => Math.abs(q.hi - y) < 0.05 && !(q.k === 0 && F.covered?.has(F.at(a, c)))), way = (a, c, dx, dz) => { let k = 0; while (k < 8 && roof(a + dx * (k + 1), c + dz * (k + 1))) k++; return k; };
  if (!roof(x, z)) return null;
  let X = x + 0.5, Z = z + 0.5;
  for (let n = 0; n < 2; n++) { const a = Math.floor(X), c = Math.floor(Z), l = way(a, c, -1, 0), m = way(a, c, 1, 0), o = way(a, c, 0, -1), p = way(a, c, 0, 1); if (l + m < 14) X = a + 0.5 + (m - l) / 2; if (o + p < 14) Z = c + 0.5 + (p - o) / 2; }
  for (let c = Math.floor(Z - 0.9); c < Z + 0.9; c++) for (let a = Math.floor(X - 0.9); a < X + 0.9; a++) if (!roof(a, c) || F.blockedBy(a + 0.5, c + 0.5, y - 1, 0.6)) return null;
  return F.lamps.some((l) => l.kind !== 'wall' && Math.abs(l.y - y) < 0.05 && Math.hypot(l.x - X, l.z - Z) < 3) ? null : [X, Z];
}

function hangLamps(F) {
  const N = SIZE * SIZE, done = new Set(), chamber = new Uint8Array(N), vast = new Set(F.vast?.tiles);
  for (const c of F.chambers) for (let z = c.z0; z < c.z1; z++) for (let x = c.x0; x < c.x1; x++) if (F.inside(x, z)) chamber[F.at(x, z)] = 1;
  const placeOf = (i, s) => (s.k === 0 ? F.reaches[F.own[i]] : s.k >= 4 ? F.lands[s.k - 4].reaches[F.lands[s.k - 4].own[i]] : null);
  const under = (i, y) => { const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; return F.column(x, z).find((s) => Math.abs(s.hi - y) < 0.05); };
  const may = (i, s) => {
    if (F.foreign[i] || chamber[i] || vast.has(i) || s.k === 3 || s.k === 2 || s.hi - s.lo < 1.9 || (s.k === 0 && F.covered?.has(i)) || (F.hall && s.k === 0 && !F.own[i])) return false;
    const x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF, m = hallNear(F, x, z, 14);
    if (m && s.hi > m.y + 8) { const k = markKind(F, m); if (k === 'core' || k === 'skylight' || k === 'inverted' || k === 'broken' || k === 'ring' || k === 'abyss') return false; }
    return true;
  };
  const posts = new Map(), sky = F.lamps.filter((l) => l.kind === 'sky');
  for (const c of F.columns) if (c.kind !== 'slide') { const k = `${Math.floor(c.x / 8)},${Math.floor(c.z / 8)}`; (posts.get(k) ?? posts.set(k, []).get(k)).push(c); }
  const postsIn = (x0, z0, x1, z1, y) => { const out = []; for (let b = Math.floor(z0 / 8); b <= Math.floor(z1 / 8); b++) for (let a = Math.floor(x0 / 8); a <= Math.floor(x1 / 8); a++) for (const c of posts.get(`${a},${b}`) ?? []) if (c.x > x0 && c.x < x1 && c.z > z0 && c.z < z1 && c.y1 > y - 0.3 && c.y0 < y) out.push(c); return out; };
  // no place that the main line crosses is a dim one
  const crossed = new Set(), kinds = new Map();
  for (const p of F.line) { const i = F.at(p.x, p.z), s = F.column(p.x, p.z).find((t) => Math.abs(t.lo - p.y) < 0.05); if (s) crossed.add(placeOf(i, s)); }
  const manyOf = (P) => (P.lamps === 'none' && crossed.has(P) ? 'one' : P.lamps);
  const kindOf = (P) => { if (!kinds.has(P)) kinds.set(P, ['round', 'round', 'square', 'long'][Math.floor(F.u(Math.round(P.x), Math.round(P.z), 9983) * 4)]); return kinds.get(P); };
  const put = [];
  const lay = (y, mask, x0, z0, w, d) => {
    const mine = [], air = (x, z) => x >= x0 && z >= z0 && x < x0 + w && z < z0 + d && mask[(z - z0) * w + x - x0];
    // is there room for l at its place: ceiling under all of it and a little more, no head of a column, no other lamp
    const fits = (l) => {
      const e = EDGE, hx = (l.hx ?? l.r) + e, hz = (l.hz ?? l.r) + e;
      // (and daylight only where nothing is built above)
      for (let c = Math.floor(l.z - hz); c < l.z + hz; c++) for (let a = Math.floor(l.x - hx); a < l.x + hx; a++) if (!air(a, c) || (l.kind === 'sky' && F.column(a, c).at(-1).hi > y + 0.1)) return false;
      if (postsIn(l.x - hx - 2.5, l.z - hz - 2.5, l.x + hx + 2.5, l.z + hz + 2.5, y).some((c) => { const r = c.kind === 'funnel' ? 2.3 : (c.r ?? c.hx) + 0.1; return Math.abs(c.x - l.x) < hx - e + 0.1 + r && Math.abs(c.z - l.z) < hz - e + 0.1 + r; })) return false;
      return !sky.some((o) => Math.abs(o.y - y) < 0.5 && Math.hypot(o.x - l.x, o.z - l.z) < o.r + 2 + Math.max(hx, hz));
    };
    // where the lamps go across a length: in the bays between the lines of columns, or shared out
    const lines = (from, to, at, step) => {
      const cut = [...new Set(at.map((v) => Math.round(v * 2) / 2))].sort((a, b) => a - b).filter((v) => v - from > 1.6 && to - v > 1.6);
      if (cut.length) {
        const edge = [from, ...cut, to], bays = edge.slice(1).map((v, k) => [edge[k], v]).filter(([a, b]) => b - a >= 3).map(([a, b]) => (a + b) / 2), wide = (to - from) / bays.length, skip = Math.max(1, Math.round(step / wide));
        if (bays.length) return bays.filter((_, k) => (k - ((bays.length - 1) % skip >> 1)) % skip === 0);
      }
      const n = Math.max(1, Math.round((to - from) / step));
      return Array.from({ length: n }, (_, k) => Math.round((from + ((k + 0.5) * (to - from)) / n) * 2) / 2);
    };
    for (let turn = 0; turn < 24; turn++) {
      const R = largest(mask.left ??= mask.slice(), w, d);
      if (!R) break;
      const [a, c, W, D] = R, X0 = a + x0, Z0 = c + z0, mid = [X0 + W / 2, Z0 + D / 2];
      for (let q = c; q < c + D; q++) mask.left.fill(0, q * w + a, q * w + a + W);
      const i = F.at(Math.floor(mid[0]), Math.floor(mid[1])), s = under(i, y), P = s && placeOf(i, s);
      if (!P) continue;
      const many = manyOf(P);
      const long = W >= D ? 0 : 1, thin = Math.min(W, D), high = s.hi - s.lo, { lamp } = LOOKS[P.look], kind = P.lampKind ?? (P.motif === 'bare' && thin >= 7 ? 'sky' : kindOf(P));
      const step = (many === 'all' ? 9.5 : many === 'one' ? 12 : 15) * (thin <= 7 ? 0.8 : 1), as = KINDS[kind][thin >= 6 && high > 2.7 ? 1 : 0];
      const inside = postsIn(X0, Z0, X0 + W, Z0 + D, y), xs = lines(X0, X0 + W, inside.map((p) => p.x), step), zs = lines(Z0, Z0 + D, inside.map((p) => p.z), step);
      // (what lies beside a larger piece is lit by the lamps of that)
      const all = xs.flatMap((x) => zs.map((z) => [x, z])), far = Math.min(step * 0.85, 10);
      if (mine.length && !all.some(([x, z]) => mine.every((m) => Math.hypot(m.x - x, m.z - z) > far))) continue;
      const mood = F.mood(Math.floor(mid[0]), Math.floor(mid[1])), power = (0.78 + 0.4 * mood.level) * (many === 'none' ? 0.75 : 1) * Math.max(1, high / 4.2) * (thin <= 4 ? 0.75 : 1);
      for (const [x, z] of all) {
        if (mine.some((m) => Math.hypot(m.x - x, m.z - z) < far * 0.75)) continue;
        if (lamp.many < 1 && mine.length && F.u(Math.round(x * 2), Math.round(z * 2), 9984) > lamp.many) continue;   // (some of them are out for good)
        const { half, ...form } = as, l = { kind: 'panel', x, z, y, power, ...form, ...(half ? { hx: long ? 0.16 : half, hz: long ? half : 0.16 } : {}) };
        if (fits(l)) mine.push(l);
        else if (l.kind === 'sky' || l.r > 0.5) { const small = { kind: 'panel', x, z, y, power, shape: 'round', r: 0.5 }; if (kind !== 'long' && kind !== 'square' && fits(small)) mine.push(small); }
      }
    }
    put.push(...mine);
  };
  // the ceilings one after another
  const queue = [];
  for (let i = 0; i < N; i++) {
    if (F.foreign[i]) continue;
    const X = (i % SIZE) - HALF, Z = Math.floor(i / SIZE) - HALF;
    for (const s of F.column(X, Z)) {
      const id = i * 1024 + (Math.round((s.hi + 40) * 10) % 1024);
      if (done.has(id) || !may(i, s)) continue;
      done.add(id); queue.length = 0; queue.push(i);
      let x0 = X, x1 = X, z0 = Z, z1 = Z;
      for (const o of queue) {
        const x = (o % SIZE) - HALF, z = Math.floor(o / SIZE) - HALF;
        x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
        for (const [dx, dz] of D4) {
          if (!F.inside(x + dx, z + dz)) continue;
          const n = F.at(x + dx, z + dz), t = under(n, s.hi), key = t && n * 1024 + (Math.round((t.hi + 40) * 10) % 1024);
          if (t && !done.has(key) && may(n, t)) { done.add(key); queue.push(n); }
        }
      }
      if (queue.length < 9) continue;
      const w = x1 - x0 + 1, d = z1 - z0 + 1, mask = new Uint8Array(w * d);
      for (const o of queue) mask[(Math.floor(o / SIZE) - HALF - z0) * w + (o % SIZE) - HALF - x0] = 1;
      lay(s.hi, mask, x0, z0, w, d);
    }
  }
  F.lamps.push(...put);
  // in the middle of a small room that is shut off, but not in every one
  for (const c of F.chambers) {
    if (F.u(c.x0, c.z0, 9982) >= 0.6) continue;
    const x = (c.x0 + c.x1) >> 1, z = (c.z0 + c.z1) >> 1, y = F.column(x, z)[0]?.hi, m = y !== undefined && middle(F, x, z, y);
    if (m) F.lamps.push({ kind: 'panel', shape: 'round', x: m[0], z: m[1], r: 0.35, y, power: 0.45 });
  }
}

// small round lamps on the wall: where the main line goes through a narrow way one in about nine metres, and where no other
// light is near it, so that nobody has to go on into black
function wallLamps(F) {
  const put = [];
  let run = 0;
  F.line.forEach((p, i) => {
    const n = F.line[i + 1], s = floorAt(F, p.x, p.z, p.y);
    if (!n || !s || s.wl > p.y + 1.8) return;   // (none under water)
    const dx = n.x - p.x, dz = n.z - p.z, y = p.y + 2.05, free = (e) => { let k = 1; while (k < 7 && spanAt(F, p.x + dz * e * k, p.z + dx * e * k, y)) k++; return k; };
    const narrow = free(1) + free(-1) <= 7;
    if (!narrow) run = 0;
    else if (run++ < 2) return;
    if (!narrow && [...F.lamps, ...F.windows].some((l) => { const h = l.y ?? l.y0; return Math.hypot(l.x - p.x, l.z - p.z) < 11 && h > p.y && h < p.y + 9 && clear(F, p.x + 0.5, p.y + 1.6, p.z + 0.5, l.x + (l.dx ?? 0) * 0.6, h - 0.3, l.z + (l.dz ?? 0) * 0.6); })) return;
    if ([...put, ...F.fittings].some((l) => l.nx !== undefined && Math.abs(l.y - y) < 2.5 && Math.hypot(l.x - p.x, l.z - p.z) < 9)) return;
    for (const [nx, nz] of [[dz, dx], [-dz, -dx]]) for (let k = 0; k <= (narrow ? 3 : 9); k++) {
      const x = p.x - nx * k, z = p.z - nz * k;
      if (!spanAt(F, x, z, y)) break;
      if (!wallFor(F, x, z, y, nx, nz)) continue;
      const m = hallNear(F, p.x, p.z, 15) ?? hallNear(F, x, z, 15), mk = m && markKind(F, m);
      if (mk === 'skylight' || mk === 'core' || mk === 'inverted' || mk === 'broken' || mk === 'ring' || mk === 'abyss') return;
      const l = { kind: 'wall', nx, nz, y, r: 0.17, power: narrow ? 0.34 : 0.6, x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5 };
      put.push(l);
      return;
    }
  });
  // and on the stairs that go through the thick of the rock, wherever they are
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (F.foreign[i]) continue;
    const X = (i % SIZE) - HALF, Z = Math.floor(i / SIZE) - HALF;
    const m = hallNear(F, X, Z, 15), mk = m && markKind(F, m);
    if (mk === 'skylight' || mk === 'core' || mk === 'inverted' || mk === 'broken' || mk === 'ring' || mk === 'abyss') continue;
    for (const s of F.column(X, Z)) {
      if (s.k !== 3 || s.hi - s.lo < 2.3 || s.wl > s.lo + 1.8) continue;
      // (a high one only in a shaft: by an open place it has the light of that)
      const y = s.lo + 2.05, wall = ([dx, dz]) => { for (let k = 1; k <= 5; k++) if (!spanAt(F, X + dx * k, Z + dz * k, y)) return true; return false; };
      if (s.hi - s.lo > 7 && !((wall(D4[0]) && wall(D4[1])) || (wall(D4[2]) && wall(D4[3])))) continue;
      const by = (l) => { const h = l.y ?? l.y0; return h > s.lo && h < s.lo + 9 && Math.hypot(l.x - X, l.z - Z) < (l.kind === 'wall' ? 7 : 6); };
      if (put.some(by) || F.lamps.some(by)) continue;
      const at = D4.find(([nx, nz]) => wallFor(F, X, Z, y, nx, nz));
      if (at) { const [nx, nz] = at; put.push({ kind: 'wall', nx, nz, y, r: 0.17, power: 0.95 * Math.max(1, (s.hi - s.lo) / 4.2), x: nx ? X + (nx > 0 ? 0.08 : 0.92) : X + 0.5, z: nz ? Z + (nz > 0 ? 0.08 : 0.92) : Z + 0.5 }); }
    }
  }
  F.lamps.push(...put);
}

// Nobody stands in the dark: from every place there is a lamp, a window or a skylight not too far off as the light goes, round
// the corners and not through walls. Where there is none a weak one hangs
function lightDark(F, far = 14) {
  const N = SIZE * SIZE, first = new Int32Array(N + 1), spans = [], tile = [];
  for (let i = 0; i < N; i++) { first[i] = spans.length; for (const s of F.column((i % SIZE) - HALF, Math.floor(i / SIZE) - HALF)) { spans.push(s); tile.push(i); } }
  first[N] = spans.length;
  const dist = new Uint8Array(spans.length).fill(255), hall = new Set(F.vast?.tiles);
  const spread = (from) => {
    for (const a of from) dist[a] = 0;
    for (const a of from) {
      const i = tile[a], x = i % SIZE, z = (i - x) / SIZE, s = spans[a], d = dist[a] + 1;
      if (d > far) continue;
      for (const [dx, dz] of D4) {
        if (x + dx < 0 || z + dz < 0 || x + dx >= SIZE || z + dz >= SIZE) continue;
        const o = i + dx + dz * SIZE;
        for (let b = first[o]; b < first[o + 1]; b++) if (dist[b] > d && Math.min(s.hi, spans[b].hi) - Math.max(s.lo, spans[b].lo) >= 1.2) { dist[b] = d; from.push(b); }
      }
    }
  };
  const spanOf = (x, z, y) => { if (!F.inside(x, z)) return -1; const i = F.at(x, z); for (let b = first[i]; b < first[i + 1]; b++) if (spans[b].lo - 0.1 <= y && spans[b].hi + 0.1 >= y) return b; return -1; };
  spread([...F.lamps.map((l) => spanOf(Math.floor(l.x), Math.floor(l.z), l.y - (l.kind === 'wall' ? 0 : 0.3))), ...F.windows.map((w) => spanOf(w.x, w.z, (w.y0 + w.y1) / 2))].filter((a) => a >= 0));
  const put = [], floorOf = (s) => (s.wl > s.lo ? s.wl : s.lo);
  for (let a = 0; a < spans.length; a++) {
    const s = spans[a], i = tile[a];
    if (dist[a] <= far || s.hi - floorOf(s) < 1.9 || F.foreign[i] || hall.has(i)) continue;
    const X = (i % SIZE) - HALF, Z = Math.floor(i / SIZE) - HALF;
    if (Math.max(Math.abs(X), Math.abs(Z)) > HALF - 6) continue;
    const hm = hallNear(F, X, Z, 14), hmk = hm && markKind(F, hm);
    if (hmk === 'core' || hmk === 'skylight' || hmk === 'inverted' || hmk === 'broken' || hmk === 'ring' || hmk === 'abyss') continue;
    // a few metres in from where it gets dark
    let at = null;
    for (let c = 0; c <= 6 && !at; c++) for (const [x, z] of [[X + c, Z + c], [X + c, Z], [X, Z + c], [X + (c >> 1), Z + c], [X + c, Z + (c >> 1)]]) {
      const b = spanOf(x, z, s.lo + 1.2);
      if (b < 0 || dist[b] <= far || F.foreign[tile[b]]) continue;
      const y = floorOf(spans[b]) + 2.05, w = spans[b].hi > y + 0.4 && D4.find(([nx, nz]) => wallFor(F, x, z, y, nx, nz));
      if (w) { const [nx, nz] = w; at = { kind: 'wall', nx, nz, y, r: 0.17, power: 0.75, x: nx ? x + (nx > 0 ? 0.08 : 0.92) : x + 0.5, z: nz ? z + (nz > 0 ? 0.08 : 0.92) : z + 0.5, b }; break; }
      const m = s.hi - s.lo < 7 && middle(F, x, z, spans[b].hi);
      if (m) { at = { kind: 'panel', shape: 'round', x: m[0], z: m[1], r: 0.35, y: spans[b].hi, power: 0.5 * Math.max(1, (spans[b].hi - spans[b].lo) / 4.2), b }; break; }
    }
    if (!at) continue;
    const { b, ...l } = at;
    put.push(l); F.lamps.push(l); spread([b]);
  }
  F.weak = put.length;
}
