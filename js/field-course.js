// STAGE 2, asked of the finished ground
// Where the signs lead at this moment. A landmark has sights on the way to it (F.vias, chosen in js/field-line.js) and the signs lead
// past them one after the other. Nobody has to go: who has been at one, or walks on away from it, is shown the next, and at the end the landmark.
// The state is small and comes again of itself: a saved game keeps only the number of the landmark.
import { spanId } from './field-ways.js';

const THERE = 9, AWAY = 50;   // steps: so near one has seen it; so much further off than one was already, and one does not want to go there
export class Course {
  constructor() { this.goal = null; this.k = 0; this.low = 65535; }
  // set down somewhere: it is found anew
  clear() { this.goal = null; }
  // the sights of area A on the way to `goal`, as [the first one left, how many there are]
  from(A, goal) { const n = A.marks?.[0]?.n === goal ? (A.vias ?? []).length : 0; return [this.goal === goal ? this.k : 0, n]; }
  // the key into what wayTo has reckoned for the area (js/field-ways.js), and the number its signs carry: signs to a sight are others than those to the landmark
  key(A, goal) { const [k, n] = this.from(A, goal); return k < n ? `v${k}` : goal; }
  number(A, goal) { const [k, n] = this.from(A, goal); return k < n ? goal + (k + 1) / 10 : goal; }
  // the player stands at (x, z), y of area A, in its own metres. -> the sight he has just come to, or null
  update({ A, net, ways }, goal, x, z, y) {
    if (A.marks?.[0]?.n !== goal) return null;
    const vias = A.vias ?? [];
    if (this.goal !== goal) {
      // as far along the line as the nearest place on it
      let near = Infinity, step = 0;
      A.line.forEach((p, n) => { const d = Math.hypot(p.x + 0.5 - x, p.z + 0.5 - z) + 3 * Math.abs(p.y - y); if (d < near) { near = d; step = n; } });
      this.goal = goal; this.low = 65535; this.k = vias.findIndex((v) => v.step > step + 3); if (this.k < 0) this.k = vias.length;
    }
    const v = vias[this.k], w = v && ways[`v${this.k}`];
    if (!w) return null;
    const X = Math.floor(x), Z = Math.floor(z), a = A.inside(X, Z) ? spanId(A, net, X, Z, y) : -1, left = a >= 0 ? w.left[a] : 65535;
    if (left === 65535) return null;
    this.low = Math.min(this.low, left);
    const there = left <= THERE;
    if (!there && left <= this.low + AWAY) return null;
    this.k++; this.low = 65535;
    return there ? v : null;
  }
  // steps from span a to the landmark by the way the signs lead, 65535 for none
  left({ A, ways }, goal, a) {
    const [k, n] = this.from(A, goal), own = (w) => (w ? w.left[a] : 65535), first = k < n ? own(ways[`v${k}`]) : 65535;
    if (first === 65535) return own(ways[goal]);
    const m = A.marks[0], end = A.line.findIndex((p) => Math.max(Math.abs(p.x - m.x), Math.abs(p.z - m.z)) < 13);
    return first + Math.max(0, (end < 0 ? A.line.length : end) - A.vias[k].step);
  }
}
