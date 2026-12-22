// The areas that are there so far, read as one world by mesh, light and player: a Field in world coordinates. Whose a place
// is, is written in the areas themselves (Field.foreign), so two never claim the same ground.
import { Field, HALF } from './field.js';
import { PITCH } from './field-areas.js';

export class World extends Field {
  constructor() {
    super(null);
    this.areas = []; this.grid = new Map(); this.columns = []; this.windows = []; this.lamps = []; this.marks = []; this.line = []; this.chambers = []; this.shafts = []; this.slides = []; this.arches = []; this.patches = []; this.ladders = []; this.by = new Map();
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
  inside(x, z) { return this.areaAt(x, z) !== null; }
  column(x, z) { const A = this.areaAt(x, z); return A ? A.column(x - A.ox, z - A.oz) : []; }
  look(x, z) { const A = this.areaAt(x, z); return A ? A.look(x - A.ox, z - A.oz) : []; }
  mood(x, z, y, near) { const [A] = this.areas; return A.mood(x - A.ox, z - A.oz, y, near); }   // (the same in all)
  get(i, j) { return this.grid.get(`${i},${j}`); }
  // lets go of an area that nobody is near; made again it comes out the same
  drop(A) {
    this.areas.splice(this.areas.indexOf(A), 1); this.grid.delete(`${A.area.i},${A.area.j}`);
    for (const list of ['columns', 'windows', 'lamps', 'marks', 'chambers', 'shafts', 'slides', 'arches', 'patches', 'ladders']) this[list] = this[list].filter((c) => c.of !== A);
    for (const [k, list] of this.by) { const left = list.filter((c) => c.of !== A); if (left.length) this.by.set(k, left); else this.by.delete(k); }
    this.lines();
    return this;
  }
  // the main line runs through the areas that have landmarks, in their order; elsewhere there is none
  lines() {
    this.marks.sort((a, b) => a.n - b.n); this.line = [];
    for (const A of new Set(this.marks.map((m) => m.of))) { const steps = this.line.length; for (const m of this.marks) if (m.of === A) m.step = A.marks.find((q) => q.n === m.n).step + steps; for (const p of A.line) this.line.push({ ...p, x: p.x + A.ox, z: p.z + A.oz }); }
  }
  // takes in a finished area. Its own things keep its own coordinates; the world gets copies in the world's
  add(A) {
    const { ox, oz } = A, mine = (c) => !A.foreign[A.at(Math.floor(c.x), Math.floor(c.z))], moved = (c) => ({ ...c, x: c.x + ox, z: c.z + oz, of: A });
    if (!this.areas.length) { this.seed = A.base; this.stepUp = A.stepUp; this.stepDown = A.stepDown; this.start = [A.start[0] + ox, A.start[1] + oz]; this.hall = A.hall; this.face = A.face; this.reaches = []; }
    this.areas.push(A); this.grid.set(A.area ? `${A.area.i},${A.area.j}` : '0,0', A);
    for (const c of A.columns.filter(mine)) { const m = moved(c); this.columns.push(m); }
    for (const [k, list] of A.by) { const x = (k % (HALF * 2)) - HALF + ox, z = Math.floor(k / (HALF * 2)) - HALF + oz, i = this.at(x, z); this.by.set(i, [...(this.by.get(i) ?? []), ...list.map(moved)]); }
    this.windows.push(...A.windows.filter(mine).map(moved)); this.lamps.push(...A.lamps.filter(mine).map(moved));
    this.marks.push(...A.marks.map((m) => ({ ...moved(m), at: [m.at[0] + ox, m.at[1], m.at[2] + oz] })));
    this.chambers.push(...A.chambers.map((c) => ({ ...c, x0: c.x0 + ox, x1: c.x1 + ox, z0: c.z0 + oz, z1: c.z1 + oz, door: moved(c.door), of: A })));
    this.shafts.push(...A.shafts.map(moved));
    this.arches.push(...(A.arches ?? []).map(moved));
    this.ladders.push(...(A.ladders ?? []).map(moved));
    this.patches.push(...(A.patches ?? []).map((q) => ({ ...moved(q), X: q.X + ox, Z: q.Z + oz })));
    this.slides.push(...(A.slides ?? []).map((q) => ({ ...moved(q), pts: q.pts.map(([x, y, z]) => [x + ox, y, z + oz]), entry: q.entry && moved(q.entry), land: q.land && moved(q.land), posts: q.posts.map(([x, z, a, b]) => [x + ox, z + oz, a, b]) }))); this.lines();
    return this;
  }
}
