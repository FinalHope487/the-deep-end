// STAGE 1: where columns stand, and the wells in the floors
import { HALF, ringOf, funnelOf } from './field-size.js';
import { markOf } from './field-areas.js';

const R = 0.3;

// columns keep to one lattice across the whole world, so a grid begun in one region runs on into the next
export function standColumns(F) {
  // the first landmark is a thick round core: the page draws it, here it is only solid
  const core = F.marks.find((m) => m.n === 0), foot = core && F.column(core.x, core.z)[0];
  if (foot) F.add({ x: core.x, z: core.z, r: 2.6, y0: foot.lo, y1: foot.hi, kind: 'core' });
  // so with the ring of columns of the third (none stands where one comes straight at it), and the posts of the door out
  for (const m of F.marks) {
    const s = F.column(m.x, m.z)[0], kind = markOf(m.n)?.kind;
    if (!s) continue;
    if (kind === 'funnel') { const { r, y } = funnelOf(s); F.add({ x: m.x, z: m.z, r, y0: y, y1: s.hi, kind: 'hung' }); }
    if (kind === 'ring') {
      // the ring is turned until the main line goes between its columns; one that would still stand in the way is left out
      const near = F.line.filter((p) => Math.hypot(p.x + 0.5 - m.x, p.z + 0.5 - m.z) < 5.5);
      const clear = ([a, c]) => near.every((p) => Math.hypot(p.x + 0.5 - m.x - a, p.z + 0.5 - m.z - c) >= 0.26 + R);
      const rings = [0, 0.25, -0.25, 0.5].map((turn) => ringOf(turn).filter(clear));
      m.ring = rings.reduce((a, b) => (b.length > a.length ? b : a));
      for (const [a, c] of m.ring) F.add({ x: m.x + a, z: m.z + c, r: 0.26, y0: s.lo, y1: Math.min(s.hi, s.lo + 17), kind: 'mark' });
    }
    if (kind === 'exit') {
      const from = F.line[Math.max(0, F.line.length - 5)];
      m.across = Math.abs(from.x - m.x) >= Math.abs(from.z - m.z) ? 0 : 1;   // the door is gone through along x, or along z
      const posts = (across) => [-1.75, 1.75].map((q) => ({ x: m.x + 0.5 + (across ? q : 0), z: m.z + 0.5 + (across ? 0 : q), hx: 0.3, hz: 0.3, y0: s.lo, y1: s.lo + 4.2, kind: 'mark', gate: true }));
      const free = (list) => F.line.slice(-9).every((p) => list.every((c) => Math.abs(p.x + 0.5 - c.x) >= c.hx + R + 0.1 || Math.abs(p.z + 0.5 - c.z) >= c.hz + R + 0.1));   // (with room to spare, or one brushes against them)
      if (!free(posts(m.across)) && free(posts(1 - m.across))) m.across = 1 - m.across;
      if (free(posts(m.across))) for (const c of posts(m.across)) F.add(c);
    }
  }
  for (let z = -HALF + 5; z < HALF - 5; z++) for (let x = -HALF + 5; x < HALF - 5; x++) {
    const i = F.at(x, z);
    if (F.mass[i] || F.foreign[i] || F.keep[i]) continue;
    if (F.cap[i] === F.cap[i] || F.marks.some((m) => Math.hypot(x - m.x, z - m.z) < 12)) continue;
    for (const s of F.column(x, z)) {
      const R = s.k === 0 ? F.reaches[F.own[i]] : s.k >= 4 ? F.lands[s.k - 4].reaches[F.lands[s.k - 4].own[i]] : null;
      if (!R || !['round', 'square', 'funnel'].includes(R.motif) || s.hi - s.lo < 2.2 || s.far <= 2) continue;
      if (s.k === 0 && F.walk[i] && F.pool[i] === 0 && R.water !== 'none') continue;   // a causeway stays clear
      if (((x % R.gap) + R.gap) % R.gap !== 2 || ((z % R.gap) + R.gap) % R.gap !== 2) continue;
      // one floor under all of its foot, and one ceiling over all of its head
      if (![-1, 0, 1].every((q) => [-1, 0, 1].every((p) => F.column(x + p, z + q).some((t) => Math.abs(t.lo - s.lo) < 0.01 && Math.abs(t.hi - s.hi) < 0.01)))) continue;
      if (F.hall && Math.hypot(x - F.hall.lx, z - F.hall.lz) < 4) continue;   // (under the skylight there)
      F.add({ x: x + 0.5, z: z + 0.5, ...(R.motif === 'square' ? { hx: R.thick, hz: R.thick } : { r: R.thick + 0.05 }), y0: s.lo, y1: s.hi, kind: R.motif });
    }
  }
  // the arcades round the hall: piers four metres apart, a round arch from each to the next
  for (const S of F.vast?.sills ?? []) for (let s = S.from + ((S.to - S.from) % 4 >> 1); s < S.to; s += 4) {
    // (as high as the ceiling there really is)
    const top = Math.min(S.top, ...[0, 1, 2, 3, 4].map((k) => (s + k < S.to ? F.column(S.axis ? s + k : S.p, S.axis ? S.p : s + k).find((q) => Math.abs(q.lo - S.y) < 0.05)?.hi ?? S.top : S.top)));
    F.add({ x: S.axis ? s + 0.5 : S.p + 0.5, z: S.axis ? S.p + 0.5 : s + 0.5, hx: 0.45, hz: 0.45, y0: S.y, y1: top, kind: 'pier' });
    if (s + 4 < S.to) F.arches.push({ x: S.axis ? s + 2.5 : S.p + 0.5, z: S.axis ? S.p + 0.5 : s + 2.5, axis: S.axis, half: 1.55, thick: 0.45, y: S.y, top });
  }
  // one that stands in the only way through goes again
  const free = F.reach(false);
  for (let pass = 0; pass < 5; pass++) {
    const got = F.reach(), gone = new Set();
    for (const c of F.columns) {
      if (['core', 'pier', 'mark', 'hung'].includes(c.kind)) continue;
      const x = Math.floor(c.x), z = Math.floor(c.z);
      let on = false, off = false;
      for (let b = -2; b <= 2; b++) for (let a = -2; a <= 2; a++) { const i = F.at(x + a, z + b), n = F.column(x + a, z + b).findIndex((q) => Math.abs(q.lo - c.y0) < 0.9); if (n < 0 || !(free[i] >>> n & 1) || F.blockedBy(x + a + 0.5, z + b + 0.5, c.y0)) continue; if (got[i] >>> n & 1) on = true; else off = true; }
      if (on && off) gone.add(c);
    }
    if (!gone.size) break;
    F.columns = F.columns.filter((c) => !gone.has(c));
    for (const [k, list] of F.by) if (list.some((c) => gone.has(c))) F.by.set(k, list.filter((c) => !gone.has(c)));
  }
}
