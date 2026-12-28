// STAGE 1: the only file that writes columns of air (F.spans). A tile's column is a list of spans { lo, hi, wl, k ... }, lowest first, or
// nothing: then it is worked out from the heights when it is next asked for (js/field.js build()). Whoever changes the terrain says so here
export const restart = (F) => { F.spans = new Array(F.h.length); };             // all of them are worked out anew
export const stale = (F, i) => { if (F.spans) F.spans[i] = undefined; };        // its heights have changed: this one is
export const lay = (F, i, spans) => (F.spans[i] = spans);
const spansOf = (F, i) => F.spans[i] ?? F.build(i);
// one more hollow in the column
export const carve = (F, i, span) => lay(F, i, [...spansOf(F, i), span].sort((a, b) => a.lo - b.lo));
// another ground, with its water; a lower ceiling over it; or rock in its place
export const ground = (F, i, s) => { lay(F, i, [s, ...F.spans[i].slice(1)]); F.h[i] = s.lo; F.wl[i] = s.wl; F.pool[i] = s.wl === s.wl ? 1 : 0; };
export const lower = (F, i, hi) => lay(F, i, [{ ...F.spans[i][0], hi }, ...F.spans[i].slice(1)]);
export const shutUp = (F, i) => { lay(F, i, F.spans[i].slice(1)); F.mass[i] = 1; F.pool[i] = 0; F.wl[i] = NaN; };
// rock taken out from a to b
export const openUp = (F, i, a, b) => { (F.air.get(i) ?? F.air.set(i, []).get(i)).push([a, b]); stale(F, i); };
// for a change that may be taken back: how a tile was, and back to that
export const keep = (F, i) => [F.spans[i], F.mass[i], F.h[i], F.wl[i], F.pool[i]];
export const putBack = (F, i, was) => { [F.spans[i], F.mass[i], F.h[i], F.wl[i], F.pool[i]] = was; };
