// STAGE 1, the terrain
// POOLS: a white square shaft with stairs going different ways and dark round-headed doorways at several heights.
// One climbs the west wall to the north gallery, another the east wall from there to the south gallery.
import { grid, roundHead } from './kit.js';

export function make(vary, rng) {
  const N = 16, M = 3, w = N + M * 2, tall = 11 + (vary % 3), mirror = vary % 2 === 1;
  const G = grid(w, w), heads = [];
  const X = (u) => (mirror ? N - 1 - u : u) + M, set = (u0, v0, u1, v1, ...s) => G.set(Math.min(X(u0), X(u1)), v0 + M, Math.max(X(u0), X(u1)), v1 + M, ...s);
  set(0, 0, 15, 15, { lo: 0, hi: tall });
  set(0, 0, 15, 1, { lo: 0, hi: 2.8 }, { lo: 3.2, hi: tall });   // north gallery
  set(0, 2, 1, 3, { lo: 3.2, hi: tall, k: 3 }); set(14, 2, 15, 3, { lo: 3.2, hi: tall, k: 3 });   // its landings
  for (let n = 1; n <= 8; n++) {
    const up = +(n * 0.4).toFixed(1), v = 12 - n;   // west: 0.4 at v 11 up to 3.2 at v 4
    set(0, v, 1, v, { lo: up, hi: tall, k: 3 });
    const h = +(3.2 + up).toFixed(1), v2 = 3 + n;    // east: 3.6 at v 4 up to 6.4 at v 11, open under where one can stand
    set(14, v2, 15, v2, ...(h - 0.4 >= 2.4 ? [{ lo: 0, hi: +(h - 0.4).toFixed(1) }] : []), { lo: h, hi: tall, k: 3 });
  }
  set(0, 12, 15, 15, { lo: 0, hi: 6 }, { lo: 6.4, hi: tall });   // south gallery
  // doorways into the walls: dark and blind, some of them left out as the shaft varies
  const doors = [[3, 3.2, 'n'], [9, 3.2, 'n'], [6, 0, 'n'], [12, 0, 'n'], [4, 6.4, 's'], [11, 6.4, 's'], [6, 6.4, 'w'], [6, 0, 'e']];
  doors.forEach(([p, y, side], i) => {
    if (i > 3 && rng() < 0.25) return;
    const s = { lo: y, hi: +(y + 2.6).toFixed(1) };
    if (side === 'n') { set(p, -2, p + 1, -1, s); heads.push({ axis: 1, at: M, mid: X(p) + (mirror ? 0 : 1), half: 1, spring: y + 1.6 }); }
    else if (side === 's') { set(p, 16, p + 1, 17, s); heads.push({ axis: 1, at: M + N, mid: X(p) + (mirror ? 0 : 1), half: 1, spring: y + 1.6 }); }
    else {
      const u = side === 'w' ? -2 : 16;
      set(u, p, u + 1, p + 1, s); heads.push({ axis: 0, at: (side === 'w') !== mirror ? M : M + N, mid: p + M + 1, half: 1, spring: y + 1.6 });
    }
  });
  // the ways in: south and north, on the floor
  set(7, 16, 9, 18, { lo: 0, hi: 2.8 });
  set(2, -3, 4, -1, { lo: 0, hi: 2.8 });
  const gx = (u) => Math.min(X(u), X(u + 2)), mid = w / 2;
  return {
    w, d: w,
    spans: (x, z) => G.at(x, z),
    lamps: [{ kind: 'sky', x: mid, z: mid, r: 3, y: tall, power: 1 }, { kind: 'panel', x: mid, z: M + 1, r: 0.6, y: 2.8, power: 0.5 }, { kind: 'panel', x: mid, z: M + 14, r: 0.8, y: 6, power: 0.7 }],
    gates: [{ x: gx(7), z: w - 1, dx: 0, dz: 1, y: 0, wide: 3 }, { x: gx(2), z: 0, dx: 0, dz: -1, y: 0, wide: 3 }],
    start: [gx(7) + 1, w - M - 2],
    args: { heads },
  };
}

export function dress(put, { heads }, KIND) { for (const h of heads) roundHead(put, KIND, h); }
