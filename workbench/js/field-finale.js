// STAGE 4, showing
// What happens on the board over the abyss. With every few metres one goes out on it the lamps behind go out, one row after the other.
// With the first of them somebody stands on the far side, and looks. At the end of the board he has turned his back; then the rest of the light
// goes, and there is only the arch that shines down in the water. One steps off (js/field-walker.js).
//
//   const f = new Finale({ figure, gate, calm, on });   every frame, before the figure: f.update(dt, ctx)   ctx as for the figure
//   gate: a Vector4, where the arch is that shines in the deep, and how much of it is seen from above
//   f.pane: { x, y, z, nx, nz, w, h, k } the white window behind him, k how bright (0: none)
//   f.active: nothing else strange may happen meanwhile;  on(what, k): 'clack' n, 'dark'
const ROWS = [0.74, 0.46, 0.18], LEAVE = 24, GONE = 1.5, AFTER = 1;   // at which share of the board still to go; m away: all is as before; s
const clamp = (v) => Math.min(1, Math.max(0, v)), smooth = (v) => { const t = clamp(v); return t * t * (3 - 2 * t); };

export class Finale {
  constructor({ figure, gate, calm = false, on = () => {} }) { Object.assign(this, { figure, gate, calm, on }); this.reset(); }
  reset() { this.active = false; this.row = 0; this.lit = [0, 0, 0]; this.end = -1; this.turned = false; this.told = false; this.pane = null; }
  update(dt, ctx) {
    const { player: p, F, view } = ctx, m = F.marks.find((q) => q.leap), hall = m && F.marks.find((q) => q.n === m.n - 1), b = hall?.hall?.board;
    if (!b) { if (this.active) this.reset(); return; }
    const l = m.leap, ahead = (l.x + 0.5 - p.x) * l.dx + (l.z + 0.5 - p.z) * l.dz, aside = Math.abs((l.x + 0.5 - p.x) * l.dz + (l.z + 0.5 - p.z) * l.dx), y0 = hall.hall.y0;
    const g = hall.hall.gate; if (g) this.gate.set(g.x + (hall.of?.ox ?? 0), g.y + 1.6, g.z + (hall.of?.oz ?? 0), p.dive || Math.hypot(ahead, aside) > 40 ? 0 : 0.5 + 0.35 * this.row + 1.2 * smooth(this.end / GONE)); else this.gate.w = 0;
    if (!this.active) { if (aside < 1.8 && ahead > -0.6 && ahead < b.len * ROWS[0] && p.floorH > y0 + 0.3) this.active = true; else return; }
    if (Math.hypot(ahead, aside) > LEAVE && !p.dive) { if (this.figure.now?.fixed) this.figure.leave(ctx, 'hidden', false); this.reset(); return; }
    while (this.row < 3 && ahead < b.len * ROWS[this.row]) {
      this.on('clack', this.row);
      if (!this.row++) { const at = this.across(F, l, y0, p); if (at) { this.figure.stage(ctx, at); this.pane = { x: at.x + l.dx * 0.9, y: at.y, z: at.z + l.dz * 0.9, nx: -l.dx, nz: -l.dz, w: 3.2, h: Math.min(5, at.s.hi - at.y - 0.3), k: 0 }; } }
    }
    if (!this.turned && ahead < 0.9) { this.turned = true; this.figure.turnAway(ctx); this.end = -AFTER; }
    if (this.turned && (this.end += dt) >= 0 && !this.told) { this.told = true; this.on('dark'); }
    if (this.pane) this.pane.k = p.dive ? 0 : Math.min(1, this.pane.k + dt / 0.12) * (1 - smooth(this.end / GONE));   // (it dies when he has turned his back)
    if (p.dive && this.figure.now?.fixed) this.figure.leave(ctx, 'hidden', false);
    // the rows go out from behind one: a ball of darkness for each, and at the end one for the whole hall, high up, so that it is not night down in the water too
    const dead = (view.dead ??= []), back = (q) => ({ x: l.x + 0.5 - l.dx * q, y: y0 + 4, z: l.z + 0.5 - l.dz * q });
    for (let n = 0; n < 3; n++) { this.lit[n] = clamp(this.lit[n] + (this.row > n ? dt / 0.09 : -dt)); if (this.lit[n] && dead.length < 4) dead.push({ ...back(b.len * ROWS[n] + 11), r: 17, k: 0.95 * this.lit[n] }); }
    const k = smooth(this.end / GONE); if (k > 0) { dead.length = Math.min(dead.length, 3); dead.push({ x: hall.x, y: y0 + 9, z: hall.z, r: 46, k: 0.985 * k }); }
  }
  // on the far bank, where it is brightest behind him: as near to straight on as that goes
  across(F, l, y0, p) {
    const eye = { x: l.x + 0.5 - l.dx * 3, y: p.y, z: l.z + 0.5 - l.dz * 3 }; let best = null;
    for (let k = 4; k < 20; k++) for (let c = -9; c <= 9; c++) {
      const x = l.x + l.dx * k + l.dz * c, z = l.z + l.dz * k + l.dx * c, s = F.column(x, z).find((q) => Math.abs(q.lo - y0) < 1.3 && !(q.wl > q.lo) && q.hi - q.lo > 2.6);
      if (!s) continue;
      const score = this.figure.stands(F, eye, x + 0.5, s.lo, z + 0.5), worth = score - Math.abs(c) * 0.02 - Math.abs(k - 9) * 0.01;
      if (score && (!best || worth > best.worth)) best = { x: x + 0.5, y: s.lo, z: z + 0.5, s, deep: false, r: k, score, worth };
    }
    return best;
  }
}
