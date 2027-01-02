// STAGE 1, the terrain
// A low wide hall waist-deep in dull water, and in it row behind row of rusty steel lockers, their numbers running on as they should until 028
import { SIZE, levelBy, r1, room, drain, ground, cuboid, digits, HALF } from './kit.js';
import { numberOf } from '../field-looks.js';

export const name = '沉沒更衣櫃廳', from = '', about = '齊腰的濁水裡整整齊齊站著一排又一排生鏽的更衣櫃，號碼到 028 之後就不對了';
export const zones = [3];
const WIDE = 0.5, TALL = 2.4, THICK = 0.55, AISLE = 2.2;

export function make(F, P) {
  const B = room(F, P, 12, 15, [16, 20]);
  if (P.strays || !B) return false;
  drain(F, P);
  const lo = r1(P.y - 0.8), wl = levelBy(P.y), hi = Math.min(P.hi, r1(P.y + 3.6));   // (low: one is to feel it)
  for (const i of B.tiles) { const x = i % SIZE - B.x, z = Math.floor(i / SIZE) - B.z, edge = !x || !z || x === B.w - 1 || z === B.d - 1; ground(F, i, { lo: edge ? r1(P.y - 0.4) : lo, hi, wl, k: 0 }); }
  // rows across the long way, one behind the other, so that one sees all of them over the water
  const along = B.long, span = along ? B.d : B.w, gap = AISLE + THICK, many = Math.max(3, Math.min(6, Math.floor((span - 4.6) / gap) + 1)), rows = [...Array(many).keys()].map((k) => (k - (many - 1) / 2) * gap), EACH = Math.min(16, Math.floor(((along ? B.w : B.d) - 4) / WIDE)), half = (EACH * WIDE) / 2;
  const at = (a, c) => (along ? [B.cx + c, B.cz + a] : [B.cx + a, B.cz + c]);
  const slabs = rows.map((a) => { const [x, z] = at(a, 0); return { x: r1(x), z: r1(z), hx: along ? half : THICK / 2, hz: along ? THICK / 2 : half, y0: lo, y1: r1(lo + TALL) }; });
  const lamps = rows.slice(0, -1).map((a, k) => { const [x, z] = at(a + gap / 2, 0); return { kind: 'panel', shape: 'long', axis: along ? 0 : 1, half: 1.5, x: Math.round(x * 2) / 2, z: Math.round(z * 2) / 2, y: hi, r: 0.5, power: P.mood ? (k ? 0.03 : 1.1) : k % 3 === 2 ? 0.15 : 0.7 }; });
  return { slabs, lamps, under: B.tiles, draw: { along, lo, wl, EACH, out: Boolean(P.mood) }, see: at(rows[1], 0), eye: at(rows[0] - 1.6, half - 1), tilt: -0.03, reach: { look: numberOf('locker-hall' + P.mood), motif: 'bare', water: 'none', sun: null, lamps: 'none' }, x0: B.x - HALF };
}

export function dress(put, { draw: D, slabs }, KIND) {
  const { EACH } = D, last = (slabs ?? []).length * EACH, shell = [0.075, 0.1, 0.11, 0], rust = [0.1, 0.045, 0.025, 0], ink = [0.8, 0.82, 0.76, 0];
  (slabs ?? []).forEach((c, row) => {
    // f: out of the row's front (towards lower rows), v: along it
    const p = (f, y, v) => (D.along ? [c.x - v, y, c.z - f] : [c.x - f, y, c.z + v]), box = (f0, y0, v0, f1, y1, v1, ex, skip) => { const a = p(f0, y0, v0), b = p(f1, y1, v1); cuboid(put, a.map((q, i) => Math.min(q, b[i])), a.map((q, i) => Math.max(q, b[i])), KIND.slide, { ex, skip }); };
    const t = THICK / 2, half = (EACH * WIDE) / 2, top = D.lo + TALL;
    box(-t, D.lo, -half, t - 0.03, top, half, shell);
    box(-t - 0.02, top, -half - 0.02, t + 0.01, top + 0.03, half + 0.02, rust);
    for (let k = 0; k < EACH; k++) {
      const a = -half + k * WIDE, no = row * EACH + k + 1, open = D.out ? (no * 7) % 10 < 6 : no % 19 === 11, fade = 0.8 + 0.1 * ((no * 7) % 5), worn = [0.085 * fade, 0.125 * fade, 0.145 * fade, 0], n = (f, v) => (D.along ? [-v, 0, -f] : [-f, 0, v]);
      const ang = open ? 1.05 : 0, ca = Math.cos(ang), sa = Math.sin(ang), q = (v, y, e = 0) => p(t + 0.012 + v * sa + e * ca, y, a + 0.015 + v * ca - e * sa), w = WIDE - 0.03, y0 = D.lo + 0.08, y1 = top - 0.06;
      if (open) put([p(t - 0.02, y0, a + 0.02), p(t - 0.02, y0, a + WIDE - 0.02), p(t - 0.02, y1, a + WIDE - 0.02), p(t - 0.02, y1, a + 0.02)], n(1, 0), [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], KIND.slide, undefined, [0.004, 0.005, 0.005, 0]);
      for (const e of [0, -0.02]) put([q(0, y0, e), q(w, y0, e), q(w, y1, e), q(0, y1, e)], n(e ? -ca : ca, e ? sa : -sa), [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], KIND.slide, undefined, worn);
      // slits to let the damp out, a handle, rust that has run down from it, and the number
      for (let s = 0; s < 4; s++) put([q(0.1, y1 - 0.12 - s * 0.05, 0.003), q(w - 0.1, y1 - 0.12 - s * 0.05, 0.003), q(w - 0.1, y1 - 0.1 - s * 0.05, 0.003), q(0.1, y1 - 0.1 - s * 0.05, 0.003)], n(ca, -sa), [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], KIND.slide, undefined, [0.02, 0.022, 0.022, 0]);
      const rl = 0.2 + 0.11 * ((no * 5) % 7); put([q(0.06, D.wl - 0.02, 0.002), q(0.06 + 0.3 * (((no * 3) % 4) / 4 + 0.3), D.wl - 0.02, 0.002), q(0.1 + 0.16 * (((no * 3) % 4) / 4 + 0.3), D.wl + rl, 0.002), q(0.07, D.wl + rl * 0.7, 0.002)], n(ca, -sa), [[0, 0.5], [0.1, 0.5], [0.1, 0.6], [0, 0.6]], KIND.slide, undefined, rust);
      const h = q(w - 0.07, D.lo + 1.1, 0), g = q(w - 0.05, D.lo + 1.25, 0.025); cuboid(put, h.map((v, i) => Math.min(v, g[i])), h.map((v, i) => Math.max(v, g[i])), KIND.trim);
      digits(put, no === last ? '999' : no > 28 ? '029' : String(no).padStart(3, '0'), (x, y) => q(0.135 + x, y1 - 0.5 + y, 0.004), n(ca, -sa), 0.017, KIND.slide, ink);
    }
  });
}
