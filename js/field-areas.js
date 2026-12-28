// STAGE 0, pure reckoning
// One area after another. The world is a grid of squares without end, each worked out by itself (js/field.js) and only when somebody comes
// near it. What two neighbours must agree on they each work out from the seed and the place in the world, without asking the
// other:
//   sites   the lattice of places the open spaces lie round is one for the whole world, so where a space ends is the same seen
//           from both sides, and the border runs along the solid between spaces: it is not a line, and no wall of its own
//   gates   the few places where that solid is cut through, their form, and the height of the ground there
// So areas come out the same in whatever order they are made, and one that was let go can be made again.
import { hash2 } from './rng.js';
import { TERRACE, howFar } from './field-size.js';

export const PITCH = 320, PER = 7;   // metres from area to area; sites to a side
const CELL = PITCH / PER, REACH = 22, APART = 56;   // how far from the border both sides see alike; metres between two gates

export const siteKey = (I, J) => (I + 4096) * 8192 + J + 4096;
export const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];
// what area (i, j) holds. The main line starts in (0, 0) and ends in (1, 0); in the others it is the way that joins all gates
export function areaPlan(i, j) {
  const plan = { i, j, open: SIDES, marks: [] };
  if (j === 0 && i === 0) return { ...plan, begins: true, marks: [0, 1], to: [1, 0] };
  if (j === 0 && i === 1) return { ...plan, marks: [2, 3], from: [-1, 0] };
  return plan;
}
// the side to leave (i, j) by, for one who wants to get to the area of landmark n
export const sideTo = (i, j, n) => { const di = (n > 1 ? 1 : 0) - i; return di ? [Math.sign(di), 0] : j ? [0, -Math.sign(j)] : null; };
// how far (x, z) is from the square of area (i, j)
export const awayFrom = (i, j, x, z) => Math.hypot(Math.max(0, Math.abs(x - i * PITCH) - PITCH / 2), Math.max(0, Math.abs(z - j * PITCH) - PITCH / 2));
// the height of the ground at a gate, on the side of a site: a slow swell of the whole world, and one terrace up or not.
// Two sites never differ by more terraces than there are necks between them
function gateLevel(seed, s) {
  const W = 900, p = s.wx / W, q = s.wz / W, i = Math.floor(p), j = Math.floor(q), e = (t) => t * t * (3 - 2 * t), a = e(p - i), b = e(q - j), v = (m, n) => u(seed, m, n, 9316);
  const swell = ((v(i, j) * (1 - a) + v(i + 1, j) * a) * (1 - b) + (v(i, j + 1) * (1 - a) + v(i + 1, j + 1) * a) * b - 0.5) * 4;
  // and all of it lies lower the further out. (Together never more than a terrace in eighty metres, about as far as a link is long:
  // steeper, and an area is found whose gates no stairs can bring together)
  return TERRACE * Math.round(swell - 2 * howFar(s.wx, s.wz));
}
const u = (seed, a, b, salt) => hash2(seed, a, b, salt) / 4294967296;

// the sites in and round area (i, j), in its own coordinates
export function sitesOf(seed, i, j) {
  const out = [];
  for (let J = j * PER - 2; J < (j + 1) * PER + 2; J++) for (let I = i * PER - 2; I < (i + 1) * PER + 2; I++) {
    out.push({ x: (I + 0.5 + (u(seed, I, J, 9311) - 0.5) * 0.7) * CELL - PITCH / 2 - i * PITCH, z: (J + 0.5 + (u(seed, I, J, 9312) - 0.5) * 0.7) * CELL - PITCH / 2 - j * PITCH, key: siteKey(I, J), wx: (I + 0.5) * CELL - PITCH / 2, wz: (J + 0.5) * CELL - PITCH / 2, at: [I - PER * Math.floor(I / PER), J - PER * Math.floor(J / PER)], area: [Math.floor(I / PER), Math.floor(J / PER)] });
  }
  return out;
}

// the gates of one border. pairs: [{ a, b, w }] the best straight way between each two sites on either side of it, a in the
// lesser area; side: the direction of the border from here. The first is the one the main line takes
export function gatesOf(seed, pairs, axis, line) {
  // the sites at the corners take no part, so that none has gates on two borders
  pairs = pairs.filter(({ a, b }) => [a, b].every((s) => s.at[1 - axis] > 0 && s.at[1 - axis] < PER - 1));
  const mid = (w) => (w.axis ? [w.l, (w.p0 + w.p1) / 2] : [(w.p0 + w.p1) / 2, w.l]), out = [];
  for (const p of pairs.map((q) => ({ ...q, along: mid(q.w)[1 - axis] * 4 + 2, v: u(seed, q.a.key % 65536, q.b.key % 65536, 9313) })).sort((p, q) => p.v - q.v || p.along - q.along)) {
    if (out.length < 3 && out.every((q) => Math.abs(q.along - p.along) >= APART)) out.push(p);
  }
  out.sort((p, q) => Math.abs(p.along - line) - Math.abs(q.along - line));
  if (!out.length) return out;
  out.forEach((g, n) => {
    const v = (k) => u(seed, g.a.key % 65536, g.b.key % 65536, 9315 + k);
    g.narrow = n > 0 && v(0) < 0.6; g.v = v(1); g.low = 2.3 + 0.8 * v(2);
    g.ya = gateLevel(seed, g.a); g.yb = gateLevel(seed, g.b);
    // over it, for most, a second way through, some storeys up: how high, how wide, how much headroom
    g.over = n === 0 || v(3) < 0.6 ? { up: TERRACE * (4 + 2 * Math.floor(v(4) * 3)), wide: 4 + 2 * Math.floor(v(5) * 3), head: 3 + 0.8 * Math.floor(v(6) * 3) } : null;
  });
  return out;
}
export const nearBorder = (p, axis, at) => Math.abs(p[axis] - at) <= REACH;
