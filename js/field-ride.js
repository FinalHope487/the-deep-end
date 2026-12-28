// STAGE 2, asked of the finished ground: the slides in it as one meets them. It only reads
export const COLOURS = [[0.86, 0.50, 0.05], [0.62, 0.045, 0.035], [0.035, 0.30, 0.46], [0.10, 0.36, 0.19]];   // ochre, red, blue, green

// the slide whose mouth a body at (x, z), standing at height y and moving along (fx, fz), walks into
export function mouthAt(slides, x, z, y, fx, fz) {
  for (const s of slides) {
    const e = s.entry;
    if (!e || Math.abs(e.y - y) > 0.1) continue;
    const out = (x - e.x) * e.dx + (z - e.z) * e.dz, side = Math.abs((x - e.x) * e.dz - (z - e.z) * e.dx);
    if (out > -0.75 && out < 0.2 && side < 0.7 && fx * e.dx + fz * e.dz > 0.5) return s;
  }
  return null;
}

// one ride: call step(dt) every frame till done. at: where the eye is; yaw, pitch, roll: where it looks by itself
export class Ride {
  constructor(slide, yaw, pitch) {
    const { pts } = slide;
    this.slide = slide; this.s = 0; this.v = 1.6; this.done = false; this.acc = [0];
    for (let k = 1; k < pts.length; k++) this.acc.push(this.acc[k - 1] + Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1], pts[k][2] - pts[k - 1][2]));
    this.long = this.acc.at(-1); this.yaw = yaw; this.pitch = pitch; this.roll = 0;
    this.at = pts[0].slice();
  }
  point(s) {
    const { pts } = this.slide, { acc } = this;
    s = Math.max(0, Math.min(this.long - 1e-6, s));
    let k = Math.min(pts.length - 2, Math.floor(s / this.long * (pts.length - 1)));
    while (k > 0 && acc[k] > s) k--;
    while (k < pts.length - 2 && acc[k + 1] <= s) k++;
    const t = (s - acc[k]) / (acc[k + 1] - acc[k]), a = pts[k], b = pts[k + 1];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
  }
  step(dt) {
    const p = this.point(this.s - 0.5), q = this.point(this.s + 0.5), far = this.point(this.s + 2.2), here = this.point(this.s), fall = (p[1] - q[1]) / Math.max(0.2, Math.hypot(q[0] - p[0], q[1] - p[1], q[2] - p[2]));
    this.v = Math.max(1.6, Math.min(8.5, this.v + (9.8 * fall * 0.62 - 0.045 * this.v * this.v - 0.35) * dt));
    this.s += this.v * dt;
    const dx = far[0] - here[0], dy = far[1] - here[1], dz = far[2] - here[2], flat = Math.hypot(dx, dz), turn = (a, b) => Math.atan2(Math.sin(a - b), Math.cos(a - b)), ease = Math.min(1, dt * 6);
    if (flat > 0.3) {
      const by = turn(Math.atan2(-dx, -dz), this.yaw);
      this.yaw += by * ease; this.pitch += (Math.atan2(dy, flat) * 0.8 - this.pitch) * ease;
      this.roll += (Math.max(-0.2, Math.min(0.2, by * 0.45)) - this.roll) * Math.min(1, dt * 3);
    }
    const g = this.point(this.s), low = 0.12 * Math.min(1, this.s);   // the eye of somebody lying back
    this.at = [g[0], g[1] - low, g[2]];
    if (this.s >= this.long - 0.05) this.done = true;
  }
}
