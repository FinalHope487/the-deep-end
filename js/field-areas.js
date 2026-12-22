// One area after another. The world is a row of squares, each worked out by itself (js/field.js) and only when somebody comes
// near it. What two neighbours must agree on they each work out from the seed and the place in the world, without asking the
// other:
//   sites   the lattice of places the open spaces lie round is one for the whole world, so where a space ends is the same seen
//           from both sides, and the border runs along the solid between spaces: it is not a line, and no wall of its own
//   gates   the few places where that solid is cut through, their form, and the height of the ground there
import { hash2 } from './rng.js';
import { TERRACE } from './field-size.js';

export const PITCH = 320, PER = 7;   // metres from area to area; sites to a side
const CELL = PITCH / PER, REACH = 22, APART = 56;   // how far from the border both sides see alike; metres between two gates

export const siteKey = (I, J) => (I + 4096) * 8192 + J + 4096;
const u = (seed, a, b, salt) => hash2(seed, a, b, salt) / 4294967296;

// the sites in and round area (i, j), in its own coordinates
export function sitesOf(seed, i, j) {
  const out = [];
  for (let J = j * PER - 2; J < (j + 1) * PER + 2; J++) for (let I = i * PER - 2; I < (i + 1) * PER + 2; I++) {
    out.push({ x: (I + 0.5 + (u(seed, I, J, 9311) - 0.5) * 0.7) * CELL - PITCH / 2 - i * PITCH, z: (J + 0.5 + (u(seed, I, J, 9312) - 0.5) * 0.7) * CELL - PITCH / 2 - j * PITCH, key: siteKey(I, J), area: [Math.floor(I / PER), Math.floor(J / PER)] });
  }
  return out;
}

// the gates of one border. pairs: [{ a, b, w }] the best straight way between each two sites on either side of it, a in the
// lesser area; side: the direction of the border from here. The first is the one the main line takes
export function gatesOf(seed, pairs, axis, line) {
  const mid = (w) => (w.axis ? [w.l, (w.p0 + w.p1) / 2] : [(w.p0 + w.p1) / 2, w.l]), out = [];
  for (const p of pairs.map((q) => ({ ...q, along: mid(q.w)[1 - axis] * 4 + 2, v: u(seed, q.a.key % 65536, q.b.key % 65536, 9313) })).sort((p, q) => p.v - q.v || p.along - q.along)) {
    if (out.length < 3 && out.every((q) => Math.abs(q.along - p.along) >= APART)) out.push(p);
  }
  out.sort((p, q) => Math.abs(p.along - line) - Math.abs(q.along - line));
  if (!out.length) return out;
  const base = TERRACE * (Math.floor(u(seed, out[0].a.key % 65536, out[0].b.key % 65536, 9314) * 3) - 1);
  out.forEach((g, n) => {
    const v = (k) => u(seed, g.a.key % 65536, g.b.key % 65536, 9315 + k);
    g.narrow = n > 0 && v(0) < 0.6; g.v = v(1); g.low = 2.3 + 0.8 * v(2);
    g.ya = base; g.yb = base + (out.every((o) => o === g || o.b !== g.b) ? TERRACE * (Math.floor(v(3) * 3) - 1) : 0);
  });
  return out;
}
export const nearBorder = (p, axis, at) => Math.abs(p[axis] - at) <= REACH;
