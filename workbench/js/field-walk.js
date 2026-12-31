// STAGE 4, showing (docs/project-rules.md〈模組邊界〉). Reads the finished ground and draws, lights or stops the body by it. No shape is worked out here or
// borrowed from another file of this stage: straightened walls, rounded corners, pits and pool rims belong in the ground (js/, called by js/field.js).
// The ground as it is drawn, for the body that walks on it. The world is made of square tiles, and slanting walls and pool edges
// are drawn as one line through their steps (js/field-shape.js). Here a point belongs to the tile whose drawn shape it
// lies in, not to the square under it: so one walks along the very line one sees, and slides along it when pushed against it.
//
//   const ground = groundOf(F);          // all of F, but for what js/player.js asks about the ground
//   player.update(ground, dt, move);
//   const [x, z] = ground.setDown(x, z, y);   // where to put somebody who stood there on the square tiles
//   ground.forget();                     // once areas were taken in or let go
import { CORNERS, arcFrom } from '/v1js/field-shape.js';
import { BODY } from '/v1js/field-size.js';

const cm = (v) => Math.round(v * 100) / 100, KEPT = 6000, R = 0.3;   // so many tiles are kept; half the width of the body (PLAYER_R in js/player.js)
// the ways to go on along what stands in the way, by how little they turn off
const TURNS = [22.5, 45, 67.5].flatMap((a) => [a, -a]).map((a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]);

const inside = (p, x, z) => {
  let odd = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd;
  return odd;
};

export function groundOf(F) {
  const tiles = new Map(), about = new Map();
  // what one can stand on in tile (x, z), each with the shape its floor is drawn in where that is not the square: [span, points or null]
  const tile = (x, z) => {
    const key = `${x},${z}`;
    let t = tiles.get(key);
    if (!t) {
      if (tiles.size >= KEPT) forget();
      // the bit cut off at a rounded corner is a little column by itself, with floors and ceilings of its own (airs)
      const O = F.shape(), own = F.column(x, z), bits = [0, 1, 2, 3].map((k) => {
        const u = O.upright(x, z, k), airs = [];
        if (!u) return null;
        for (const { from, to, air } of u.runs) if (air) { if (airs.at(-1)?.to === from) airs.at(-1).to = to; else airs.push({ from, to }); }
        return { ...u, ...O.bit(u, k), airs };
      });
      const same = (s, a) => Math.abs(s.lo - a.from) < 0.02 && Math.abs(s.hi - a.to) < 0.02, cut = (s, k) => (bits[k] && !bits[k].airs.some((a) => same(s, a)) ? bits[k] : null);
      t = own.map((s) => {
        const y = cm(s.lo);
        let bent = false;
        const p = CORNERS.flatMap(([a, c], n) => {
          const X = x + a, Z = z + c, v = O.shift(X, Z, y), w = O.part(X, Z, y, x, z), at = [X + v.x, Z + v.z], b = !v.moved && !w && cut(s, n);
          if (v.moved || w || b) bent = true;
          // (a rounded corner: off this tile, or a bit more to it, out to the arc and back)
          if (w) return w.tile[0] === x && w.tile[1] === z ? arcFrom(w, n) : [at, ...w.pts, at];
          return b ? b.arc : [at];
        });
        return [s, bent ? p : null];
      });
      for (const u of bits) if (u) for (const a of u.airs) {
        if (O.shift(u.X, u.Z, a.from).moved || own.some((s) => same(s, a))) continue;
        const like = CORNERS.flatMap(([i, j]) => F.look(u.X - i, u.Z - j)).find((s) => !s.ghost && Math.abs(s.lo - a.from) < 0.02);
        if (like) t.push([{ ...like, lo: a.from, hi: a.to }, [u.corner, ...u.arc]]);
      }
      tiles.set(key, t);
    }
    return t;
  };
  // all that may lie under a point of the square (x, z); null where everything about is square
  const round = (x, z) => {
    const key = `${x},${z}`;
    let r = about.get(key);
    if (r === undefined) {
      r = [];
      for (let c = -1; c <= 1; c++) for (let a = -1; a <= 1; a++) for (const t of tile(x + a, z + c)) if (t[1] || (!a && !c)) r.push(t);
      if (!r.some((t) => t[1])) r = null;
      about.set(key, r);
    }
    return r;
  };
  const spans = (x, z) => round(Math.floor(x), Math.floor(z))?.filter(([, p]) => !p || inside(p, x, z)).map(([s]) => s) ?? F.column(Math.floor(x), Math.floor(z));
  const fits = (s, y) => y - s.lo <= F.stepDown + 1e-3 && s.lo - y <= 1 && s.hi >= Math.max(y, s.lo) + BODY;
  function forget() { tiles.clear(); about.clear(); }

  const ground = Object.create(F);
  // (set down where a wall is drawn, as by an old save: the square still holds one, so one can walk out)
  const under = Object.create(F);
  let here = [];
  under.column = () => here;
  ground.land = (x, z, y, limit) => { here = spans(x, z); return under.land(x, z, y, limit) ?? (limit && !here.length ? F.land(x, z, y, limit) : null); };
  ground.blockedAt = (x, z, y) => !spans(x, z).some((s) => fits(s, y));
  ground.railPush = (x, z, r, y, x0, z0) => {
    if (!round(Math.floor(x), Math.floor(z)) && !round(Math.floor(x0), Math.floor(z0))) return null;
    const dx = x - x0, dz = z - z0;
    for (const [c, s] of TURNS) {
      const X = x0 + (dx * c - dz * s) * c, Z = z0 + (dx * s + dz * c) * c;
      if ([[-r, -r], [r, -r], [r, r], [-r, r]].every(([a, b]) => !ground.blockedAt(X + a, Z + b, y)) && ground.surfaceAt(X, Z, y)) return [X, Z];
    }
    return null;
  };
  // An older save knows the square tiles only: what was floor there can be drawn as the pool beside it, too deep to get out of.
  // -> the nearest place on the same floor with room for the body, or the place itself where nothing has changed
  ground.setDown = (x, z, y) => {
    const h = F.surfaceNear(x, z, y)?.h, on = (X, Z) => Math.abs((ground.surfaceNear(X, Z, y)?.h ?? NaN) - h) < 0.05;
    if (h === undefined || on(x, z)) return [x, z];
    for (let d = 0.05; d < 0.9; d += 0.05) for (let k = 0; k < 16; k++) {
      const X = x + Math.cos((k * Math.PI) / 8) * d, Z = z + Math.sin((k * Math.PI) / 8) * d;
      if (on(X, Z) && [[-R, -R], [R, -R], [R, R], [-R, R]].every(([a, b]) => !ground.blockedAt(X + a, Z + b, h))) return [X, Z];
    }
    return [x, z];
  };
  ground.spansAt = spans;   // what one can stand on at a point, lowest and highest of each: { lo, hi, ... }
  ground.forget = forget;
  return ground;
}
