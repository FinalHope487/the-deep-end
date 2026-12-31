// STAGE 2, asked of the finished ground
// Flights of steps and the undersides of flights, asked of the spans of air (F.look) and of nothing else.
export const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]];   // 0:+x 1:+z 2:-x 3:-z
const cm = (v) => Math.round(v * 100) / 100;
export const airAt = (F, x, z, y) => F.look(x, z).some((s) => s.lo <= y && s.hi >= y);

export const spanNear = (F, x, z, y) => F.look(x, z).find((q) => !q.ghost && Math.abs(q.lo - y) < 0.05);
// does the floor at (x, z), height lo, go on up to side d as a flight of two or more?
function rises(F, x, z, lo, d) {
  const [dx, dz] = SIDES[d];
  return Boolean(spanNear(F, x + dx, z + dz, lo + 0.4) && (spanNear(F, x + 2 * dx, z + 2 * dz, lo + 0.8) || spanNear(F, x - dx, z - dz, lo - 0.4)));
}
// the sides on which a floor tile goes up by one step as part of a flight of two or more
export function climbs(F, x, z, s) {
  const out = [];
  if (s.ghost) return out;
  for (let d = 0; d < 4; d++) {
    if (!rises(F, x, z, s.lo, d)) continue;
    const [dx, dz] = SIDES[d];
    // (a pool's bed, its rim and the foot of a flight beside it make such a line too, one tile wide: steps that lead out of water
    // are wider than that)
    const wet = [-1, 0, 1, 2].some((k) => F.look(x + k * dx, z + k * dz).some((t) => !t.ghost && !t.dive && Math.abs(t.lo - s.lo - 0.4 * k) < 0.05 && t.wl > t.lo));
    if (wet && ![-1, 1].some((k) => { const X = x + dz * k, Z = z + dx * k, t = spanNear(F, X, Z, s.lo); return t && rises(F, X, Z, t.lo, d); })) continue;
    out.push(d);
  }
  return out;
}
// The sides a floor tile has fine steps up to, or null: those it climbs, and in the corner of a sunk floor the two sides of which
// the neighbours along them climb one each. With two at right angles the steps of both are there, as one L
export function stepSides(F, x, z, s) {
  if (s.ghost) return null;
  const any = new Set(climbs(F, x, z, s)), at = (a, c, y) => spanNear(F, a, c, y), goes = (a, c, d) => { const t = at(a, c, s.lo); return Boolean(t) && climbs(F, a, c, t).includes(d); };
  for (let d = 0; d < 4; d++) {
    const e = (d + 1) % 4, [ax, az] = SIDES[d], [bx, bz] = SIDES[e];
    if (at(x + ax, z + az, s.lo + 0.4) && at(x + bx, z + bz, s.lo + 0.4) && goes(x - bx, z - bz, d) && goes(x - ax, z - az, e)) any.add(d).add(e);
  }
  return any.size ? [...any] : null;
}
// is the third (i along x, j along z) of a tile with steps up to those sides solid in step k (1, 2)?
export const solidAt = (sides, i, j, k) => Boolean(sides) && sides.some((d) => [i, j, 2 - i, 2 - j][d] >= k);
// the heights at either end of side d of a tile that climbs to the sides up (climbs(), none on a block), where that is the side of a flight, or null
export function along(lo, d, up) {
  const e = up.find((q) => (q & 1) !== (d & 1));
  if (e === undefined) return null;
  const rise = SIDES[e][0] + SIDES[e][1] > 0;
  return [cm(lo + (rise ? 0 : 0.4)), cm(lo + (rise ? 0.4 : 0))];
}

// ---------- the underside of flights ----------
// a ceiling that comes down by one step to each next tile is one smooth slope: the side it falls to, or -1
const ceilingAt = (F, x, z, y) => F.look(x, z).some((q) => Math.abs(q.hi - y) < 0.05 || (q.slant !== undefined && Math.abs(q.slant - y) < 0.05));   // (slant: where the slants beside a landing run to, js/field-under.js)
function slopeOf(F, x, z, s) {
  // (under the foot of a flight it goes on down to the floor)
  if ((s.hi - s.lo < 2.2 && !s.ghost) || s.slant !== undefined) return -1;
  for (let d = 0; d < 4; d++) { const [dx, dz] = SIDES[d]; if ((ceilingAt(F, x + dx, z + dz, s.hi - 0.4) || (s.ghost && s.hi - s.lo < 0.75 && !airAt(F, x + dx, z + dz, s.lo + 0.1))) && ceilingAt(F, x - dx, z - dz, s.hi + 0.4)) return d; }
  // the first metre under a landing at the head of a flight carries the slant on, up to the landing's own underside
  const over = (X, Z, hi) => F.column(X, Z).some((t) => (t.k === 3 || (s.ghost && t.k !== 2)) && Math.abs(t.lo - hi - 0.4) < 0.05);   // (in the hollow under a flight by the heights alone: its lower steps can be plain floor)
  if (over(x, z, s.hi)) for (let d = 0; d < 4; d++) {
    const [dx, dz] = SIDES[d], t = F.look(x + dx, z + dz).find((q) => Math.abs(q.hi - s.hi + 0.4) < 0.05);
    if (t && over(x + dx, z + dz, t.hi) && ceilingAt(F, x + dx * 2, z + dz * 2, t.hi - 0.4) && slopeOf(F, x + dx, z + dz, t) === d) return d;
  }
  return -1;
}
// Over steps a ceiling that goes down with them by one step is a slope too: the top and the foot of the slant over a flight. Only where the
// whole row does, from wall to wall or to where another ceiling begins: a slope beside a level piece would leave a notch
export function soffit(F, x, z, s) {
  const own = slopeOf(F, x, z, s);
  if (own >= 0 || s.ghost || s.k === 2 || s.slant !== undefined || s.hi - s.lo < 2.2) return own;
  const falls = (X, Z, q, d) => { const t = spanNear(F, X + SIDES[d][0], Z + SIDES[d][1], q.lo - 0.4); return Boolean(t) && Math.abs(t.hi - q.hi + 0.4) < 0.05; };
  for (let d = 0; d < 4; d++) {
    if (!falls(x, z, s, d)) continue;
    const [dx, dz] = SIDES[d], row = (way) => {
      for (let n = 1; n < 64; n++) {
        const X = x + dz * way * n, Z = z + dx * way * n, q = F.look(X, Z).find((o) => Math.abs(o.hi - s.hi) < 0.05);
        if (!q) return true;
        if (q.ghost || q.k === 2 || q.slant !== undefined || q.hi - q.lo < 2.2 || !falls(X, Z, q, d) || ![-1, d].includes(slopeOf(F, X, Z, q))) return false;
      }
      return true;
    };
    if (row(1) && row(-1)) return d;
  }
  return -1;
}
