// STAGE 4, showing (docs/project-rules.md〈模組邊界〉). Reads the finished ground and draws, lights or stops the body by it. No shape is worked out here or
// borrowed from another file of this stage: straightened walls, rounded corners, pits and pool rims belong in the ground (js/, called by js/field.js).
// The ground as it is drawn, for the body that walks on it. The world is made of square tiles, and slanting walls and pool edges
// are drawn as one line through their steps (outlines() in field-mesh.js). Here a point belongs to the tile whose drawn shape it
// lies in, not to the square under it: so one walks along the very line one sees, and slides along it when pushed against it.
//
//   const ground = groundOf(F);          // all of F, but for what js/player.js asks about the ground
//   player.update(ground, dt, move);
//   const [x, z] = ground.setDown(x, z, y);   // where to put somebody who stood there on the square tiles
//   ground.forget();                     // once areas were taken in or let go
import { CHUNK, arcFrom, outlines } from './field-mesh.js';
import { BODY } from '/v1js/field.js';

const cm = (v) => Math.round(v * 100) / 100, KEPT = 24, R = 0.3;   // so many chunks' outlines are kept; half the width of the body (PLAYER_R in js/player.js)
// the ways to go on along what stands in the way, by how little they turn off
const TURNS = [22.5, 45, 67.5].flatMap((a) => [a, -a]).map((a) => [Math.cos((a * Math.PI) / 180), Math.sin((a * Math.PI) / 180)]);

const inside = (p, x, z) => {
  let odd = false;
  for (let i = 0, j = p.length - 1; i < p.length; j = i++) if ((p[i][1] > z) !== (p[j][1] > z) && x < ((p[j][0] - p[i][0]) * (z - p[i][1])) / (p[j][1] - p[i][1]) + p[i][0]) odd = !odd;
  return odd;
};

export function groundOf(F) {
  const lines = new Map(), tiles = new Map(), about = new Map();
  const outline = (x, z) => {
    const cx = Math.floor(x / CHUNK), cz = Math.floor(z / CHUNK), key = `${cx},${cz}`;
    let O = lines.get(key);
    if (!O) {
      if (lines.size >= KEPT) forget();
      const near = (v, c) => v >= (c - 1) * CHUNK && v < (c + 2) * CHUNK;
      lines.set(key, O = outlines(F, F.windows.filter((w) => near(w.x, cx) && near(w.z, cz))));
    }
    return O;
  };
  // the spans of tile (x, z), each with the shape its floor is drawn in where that is not the square: [span, points or null]
  const tile = (x, z) => {
    const key = `${x},${z}`;
    let t = tiles.get(key);
    if (!t) {
      const O = outline(x, z);
      tiles.set(key, t = F.column(x, z).map((s) => {
        const y = cm(s.lo);
        let bent = false;
        const p = [[x, z], [x + 1, z], [x + 1, z + 1], [x, z + 1]].flatMap(([a, c], n) => {
          const v = O.shift(a, c, y), w = O.part(a, c, y, x, z), at = [a + v.x, c + v.z], own = w && w.tile[0] === x && w.tile[1] === z;
          if (v.moved || w) bent = true;
          if (!w) return [at];
          // (a rounded corner: off this tile, or a bit more to it, out to the arc and back)
          return own ? arcFrom(w, n) : [at, ...w.pts, at];
        });
        return [s, bent ? p : null];
      }));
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
  const fits = (s, y) => Math.abs(s.lo - y) <= 1 && s.hi >= Math.max(y, s.lo) + BODY;
  function forget() { lines.clear(); tiles.clear(); about.clear(); }

  const ground = Object.create(F);
  // (set down where a wall is drawn, as by an old save: the square still holds one, so one can walk out)
  const under = Object.create(F);
  let here = [];
  under.column = () => here;
  ground.land = (x, z, y, limit) => { here = spans(x, z); return under.land(x, z, y, limit) ?? (here.length ? null : F.land(x, z, y, limit)); };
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
  ground.forget = forget;
  return ground;
}
