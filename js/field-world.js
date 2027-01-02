// STAGE 5, putting together
// The areas that are there so far, read as one world by mesh, light and player: a Field in world coordinates. Whose a place
// is, is written in the areas themselves (Field.foreign), so two never claim the same ground.
import { lay } from './field-ground.js';
import { Field, HALF } from './field.js';
import { PITCH } from './field-areas.js';
import { outward } from './field-ways.js';
import { forgetShape } from './field-shape.js';

export class World extends Field {
  constructor() {
    super(null);
    this.areas = []; this.grid = new Map(); this.columns = []; this.windows = []; this.lamps = []; this.marks = []; this.line = []; this.chambers = []; this.shafts = []; this.slides = []; this.arches = []; this.patches = []; this.hung = []; this.ladders = []; this.taken = []; this.by = new Map();
  }
  at(x, z) { return (z + 1048576) * 2097152 + x + 1048576; }
  // the area whose ground (x, z) is, or null where none has been made yet
  areaAt(x, z) {
    // (most often it is the square the place lies in; the border wanders a little to either side)
    const own = this.grid.get(`${Math.round(x / PITCH)},${Math.round(z / PITCH)}`);
    if (own) { const a = x - own.ox, c = z - own.oz; if (!own.foreign[own.at(a, c)]) return own; }
    for (const A of this.areas) { const a = x - A.ox, c = z - A.oz; if (A.inside(a, c) && !A.foreign[A.at(a, c)]) return A; }
    return null;
  }
  // where a body can stand at (x, z, y), or else as near to it as there is a floor; null: nowhere about
  footing(x, z, y) {
    let best = null;
    for (let c = -8; c <= 8; c++) for (let a = -8; a <= 8; a++) {
      const X = a || c ? Math.floor(x) + a + 0.5 : x, Z = a || c ? Math.floor(z) + c + 0.5 : z;
      for (const s of this.column(Math.floor(X), Math.floor(Z))) {
        const d = Math.hypot(X - x, Z - z) + Math.abs(s.lo - y) * 2;
        if (s.hi - s.lo >= 1.9 && d < (best?.d ?? 14) && (s.dive || !(s.wl - s.lo > 1.4)) && !this.blockedBy(X, Z, s.lo)) best = { d, x: X, y: s.lo, z: Z };
      }
    }
    return best;
  }
  // things that stand about in area A (js/field-props.js), for whoever would walk into them. They are no part of the map
  stand(bodies, A) {
    for (const b of bodies) { const c = { ...b, of: A }, ex = (b.r ?? b.hx) + 0.35, ez = (b.r ?? b.hz) + 0.35; for (let z = Math.floor(b.z - ez); z <= b.z + ez; z++) for (let x = Math.floor(b.x - ex); x <= b.x + ex; x++) { const i = this.at(x, z); this.by.set(i, [...(this.by.get(i) ?? []), c]); } }
  }
  // and away with them again
  leave(bodies, A) {
    for (const b of bodies) { const e = (b.r ?? Math.max(b.hx, b.hz)) + 0.35; for (let z = Math.floor(b.z - e); z <= b.z + e; z++) for (let x = Math.floor(b.x - e); x <= b.x + e; x++) { const i = this.at(x, z), left = this.by.get(i)?.filter((c) => c.of !== A); if (left?.length) this.by.set(i, left); else this.by.delete(i); } }
  }
  inside(x, z) { return this.areaAt(x, z) !== null; }
  column(x, z) { const A = this.areaAt(x, z); return A ? A.column(x - A.ox, z - A.oz) : []; }
  look(x, z) { const A = this.areaAt(x, z); return A ? A.look(x - A.ox, z - A.oz) : []; }
  skin(x, z, s) { const A = this.areaAt(x, z); return A ? A.skin(x - A.ox, z - A.oz, s) : [0, 0, 0]; }
  mood(x, z, y, near) { const [A] = this.areas; return A.mood(x - A.ox, z - A.oz, y, near); }   // (the same in all)
  get(i, j) { return this.grid.get(`${i},${j}`); }
  // lets go of an area that nobody is near; made again it comes out the same
  drop(A) {
    this.areas.splice(this.areas.indexOf(A), 1); this.grid.delete(`${A.area.i},${A.area.j}`);
    for (const list of ['columns', 'windows', 'lamps', 'marks', 'chambers', 'shafts', 'slides', 'arches', 'patches', 'ladders', 'taken', 'hung']) this[list] = this[list].filter((c) => c.of !== A);
    for (const [k, list] of this.by) { const left = list.filter((c) => c.of !== A); if (left.length) this.by.set(k, left); else this.by.delete(k); }
    this.lines(); forgetShape(this);
    return this;
  }
  // the main line runs through the areas that have landmarks, in their order; elsewhere there is none
  lines() {
    this.marks.sort((a, b) => a.n - b.n); this.line = [];
    for (const A of new Set(this.marks.map((m) => m.of))) {
      const same = this.line.length && A.line.length && this.line.at(-1).x === A.line[0].x + A.ox && this.line.at(-1).z === A.line[0].z + A.oz && Math.abs(this.line.at(-1).y - A.line[0].y) < 0.05;
      const steps = this.line.length - (same ? 1 : 0);
      for (const m of this.marks) if (m.of === A) m.step = A.marks.find((q) => q.n === m.n).step + steps;
      for (const p of same ? A.line.slice(1) : A.line) this.line.push({ ...p, x: p.x + A.ox, z: p.z + A.oz });
    }
  }
  // A way storeys up goes over a border only where both areas found a stair for their half; neither can know of the other. Where
  // one did not, the way ends at the border: not at a blank wall but at a window, a place to look out from
  lookouts(A) {
    for (const B of this.areas) for (const o of B.overs ?? []) {
      const C = this.get(B.area.i + o.dir[0], B.area.j + o.dir[1]), ahead = outward(B, o) ? 1 : -1;
      if (!C || (B !== A && C !== A)) continue;
      const at = (p, s) => (o.axis ? [o.side + s + B.ox, p + B.oz] : [p + B.ox, o.side + s + B.oz]), floor = (p, s) => { const t = at(p, s); return this.areaAt(...t) === B && this.column(...t).some((q) => Math.abs(q.lo - o.y) < 0.05); };
      const shut = (p, s) => !this.column(...at(p, s)).some((q) => q.lo < o.y + o.head && q.hi > o.y), last = (s) => { for (let n = 0; n < o.to - o.from; n++) { const p = ahead > 0 ? o.to - 1 - n : o.from + n; if (floor(p, s)) return p; } return null; };
      // (the other side has laid its half after all: it goes on)
      const wide = [...Array(o.w).keys()], runs = [...Array(o.to - o.from).keys()].map((n) => (ahead > 0 ? o.to - 1 - n : o.from + n));   // from the border inwards
      if (wide.some((s) => { const p = last(s); return p !== null && !shut(p + ahead, s); })) continue;
      // the border has corners: a strip of the other's ground beside the last metres would stand out into the way as a stub of wall.
      // It ends where it still has its whole breadth
      const whole = runs.findIndex((p) => wide.every((s) => floor(p, s)));
      if (whole < 0) continue;
      for (const p of runs.slice(0, whole)) for (const s of wide) if (floor(p, s)) {
        const [x, z] = at(p, s), i = B.at(x - B.ox, z - B.oz), left = this.column(x, z).filter((q) => Math.abs(q.lo - o.y) >= 0.05);
        lay(B, i, left);
        (B.lost ??= []).push([i, o.y]);   // (the way-finding hears of it: Signs.mind)
        // (out of the area's own list too: it may be let go and taken in again)
        const lit = (q, ox, oz) => Math.floor(q.x) + ox === x && Math.floor(q.z) + oz === z && q.y > o.y && q.y < o.y + o.head + 0.1;
        B.lamps = B.lamps.filter((q) => !lit(q, B.ox, B.oz)); this.lamps = this.lamps.filter((q) => q.of !== B || !lit(q, 0, 0));
      }
      // in the middle of the wall, with a metre of it to either side
      const places = [...Array(o.w).keys()].sort((a, b) => Math.abs(a - (o.w - 1) / 2) - Math.abs(b - (o.w - 1) / 2));
      for (const s of places) {
        const p = last(s);
        if (p === null || ![-1, 0, 1].every((k) => [1, 2].every((d) => shut(p + ahead * d, s + k)))) continue;
        const [x, z] = at(p, s), y0 = o.y + 0.5, w = { x, z, dx: o.axis ? 0 : -ahead, dz: o.axis ? -ahead : 0, w: 1, y0, y1: y0 + Math.min(2.6, o.head - 1), shape: 'capsule', wide: 0.84, of: A, lookout: true };
        if (!this.windows.some((q) => q.x === x && q.z === z && Math.abs(q.y0 - y0) < 0.05)) this.windows.push(w);
        break;
      }
    }
  }
  // takes in a finished area. Its own things keep its own coordinates; the world gets copies in the world's
  add(A) {
    const { ox, oz } = A, mine = (c) => !A.foreign[A.at(Math.floor(c.x), Math.floor(c.z))], moved = (c) => ({ ...c, x: c.x + ox, z: c.z + oz, of: A });
    if (!this.areas.length) { this.seed = A.base; this.stepUp = A.stepUp; this.stepDown = A.stepDown; this.start = [A.start[0] + ox, A.start[1] + oz]; this.hall = A.hall; this.face = A.face; this.reaches = []; }
    this.areas.push(A); this.grid.set(A.area ? `${A.area.i},${A.area.j}` : '0,0', A);
    for (const c of A.columns.filter(mine)) { const m = moved(c); this.columns.push(m); }
    for (const [k, list] of A.by) { const x = (k % (HALF * 2)) - HALF + ox, z = Math.floor(k / (HALF * 2)) - HALF + oz, i = this.at(x, z); this.by.set(i, [...(this.by.get(i) ?? []), ...list.map(moved)]); }
    this.windows.push(...A.windows.filter(mine).map(moved)); this.lamps.push(...A.lamps.filter(mine).map(moved));
    this.marks.push(...A.marks.map((m) => ({ ...moved(m), at: [m.at[0] + ox, m.at[1], m.at[2] + oz], ...(m.out ? { out: moved(m.out), foot: [m.foot[0] + ox, m.foot[1], m.foot[2] + oz] } : {}), ...(m.leap ? { leap: { ...moved(m.leap), to: moved(m.leap.to), arch: moved(m.leap.arch) } } : {}) })));
    this.chambers.push(...A.chambers.map((c) => ({ ...c, x0: c.x0 + ox, x1: c.x1 + ox, z0: c.z0 + oz, z1: c.z1 + oz, door: moved(c.door), of: A })));
    this.shafts.push(...A.shafts.map(moved));
    this.arches.push(...(A.arches ?? []).map(moved));
    this.ladders.push(...(A.ladders ?? []).map(moved)); this.taken.push(...(A.taken ?? []).map(moved));
    this.hung.push(...(A.hung ?? []).map(moved));
    this.patches.push(...(A.patches ?? []).map((q) => ({ ...moved(q), X: q.X + ox, Z: q.Z + oz })));
    this.slides.push(...(A.slides ?? []).map((q) => ({ ...moved(q), pts: q.pts.map(([x, y, z]) => [x + ox, y, z + oz]), entry: q.entry && moved(q.entry), land: q.land && moved(q.land), posts: q.posts.map(([x, z, a, b]) => [x + ox, z + oz, a, b]) }))); this.lines();
    if (A.area) this.lookouts(A);
    forgetShape(this);
    return this;
  }
}
