// The areas that are there so far, read as one world by mesh, light and player: a Field in world coordinates. Whose a place
// is, is written in the areas themselves (Field.foreign), so two never claim the same ground.
import { Field, HALF } from './field.js';
import { PITCH } from './field-areas.js';

export class World extends Field {
  constructor() {
    super(null);
    this.areas = []; this.columns = []; this.windows = []; this.lamps = []; this.marks = []; this.line = []; this.chambers = []; this.shafts = []; this.by = new Map();
  }
  at(x, z) { return (z + 8192) * 16384 + x + 8192; }
  // the area whose ground (x, z) is, or null where none has been made yet
  areaAt(x, z) {
    for (const A of this.areas) { const a = x - A.ox, c = z - A.oz; if (A.inside(a, c) && !A.foreign[A.at(a, c)]) return A; }
    return null;
  }
  inside(x, z) { return this.areaAt(x, z) !== null; }
  column(x, z) { const A = this.areaAt(x, z); return A ? A.column(x - A.ox, z - A.oz) : []; }
  mood(x, z, y, near) { return this.areas[0].mood(x - this.areas[0].ox, z - this.areas[0].oz, y, near); }
  // takes in a finished area. Its own things keep its own coordinates; the world gets copies in the world's
  add(A) {
    const { ox, oz } = A, mine = (c) => !A.foreign[A.at(Math.floor(c.x), Math.floor(c.z))], moved = (c) => ({ ...c, x: c.x + ox, z: c.z + oz }), steps = this.line.length;
    if (!this.areas.length) { this.seed = A.base; this.stepUp = A.stepUp; this.stepDown = A.stepDown; this.start = [A.start[0] + ox, A.start[1] + oz]; this.hall = A.hall; this.reaches = []; }
    this.areas.push(A);
    for (const c of A.columns.filter(mine)) { const m = moved(c); this.columns.push(m); }
    for (const [k, list] of A.by) { const x = (k % (HALF * 2)) - HALF + ox, z = Math.floor(k / (HALF * 2)) - HALF + oz, i = this.at(x, z); this.by.set(i, [...(this.by.get(i) ?? []), ...list.map(moved)]); }
    this.windows.push(...A.windows.filter(mine).map(moved)); this.lamps.push(...A.lamps.filter(mine).map(moved));
    this.marks.push(...A.marks.map((m) => ({ ...moved(m), at: [m.at[0] + ox, m.at[1], m.at[2] + oz], step: m.step + steps })));
    this.chambers.push(...A.chambers.map((c) => ({ ...c, x0: c.x0 + ox, x1: c.x1 + ox, z0: c.z0 + oz, z1: c.z1 + oz, door: moved(c.door) })));
    this.shafts.push(...A.shafts.map(moved)); this.line.push(...A.line.map(moved));
    return this;
  }
}

// the two areas of the sample (/field.html?areas=2): the first with the start and two landmarks, the second with the other two
export const SAMPLE = [{ i: 0, j: 0, open: [[1, 0]], marks: [0, 1], to: [1, 0] }, { i: 1, j: 0, open: [[-1, 0]], marks: [2, 3], from: [-1, 0] }];
export const BORDER = PITCH / 2;
