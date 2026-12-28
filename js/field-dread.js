// STAGE 0, pure reckoning
// How badly the player sees: one slow number D (0..1, only grows) and the picture settings that follow from it.
// Pure data: no THREE, no DOM. The scene calls update() then apply(view) each frame; js anomalies may then add to the view.
//
//   const d = new Dread(seed, { at: secondsAlreadyPlayed, wells: landmarksAlreadyReached, calm });
//   every frame: d.update(dt, { moved, wells }); d.apply(view);
//
// view fields (apply writes every one of them each call):
//   far 1..0.28 (scale of the haze's end, 60 m at 1), near 1..0.25 (of its start), dim 0..0.45, drain 0..0.6,
//   vignette 0..0.8, blur 0..0.6, double 0..0.35, grain 0..0.5, sway (roll now, radians, within +-0.02), warp 0..0.35,
//   crawl 0..0.6, flicker (multiplies all light, 1 is normal), dead [] (spheres { x, y, z, r, k }, emptied here)
import { hash2, mulberry32 } from './rng.js';

// D against explored seconds (standing still counts a quarter; every landmark reached adds WELL_SECONDS)
const CURVE = [[0, 0], [90, 0.03], [300, 0.4], [660, 0.74], [1080, 0.96], [1300, 1]];
const WELL_SECONDS = 20, WELL_EASE = 30;   // a well's share arrives over half a minute: never a jump
const WALKING = 1.2;                       // m/s from which time counts in full
export const MAX_DEAD = 4;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ramp = (D, from) => clamp((D - from) / (1 - from));
export function curve(t) {
  for (let i = 1; i < CURVE.length; i++) {
    const [a, p] = CURVE[i - 1], [b, q] = CURVE[i];
    if (t <= b) return p + (q - p) * clamp((t - a) / (b - a));
  }
  return 1;
}

export class Dread {
  // pace: how fast explored time runs; at: explored seconds already behind; calm: prefers-reduced-motion
  constructor(seed, { pace = 1, at = 0, wells = 0, calm = false } = {}) {
    this.pace = pace; this.calm = calm;
    this.explored = at; this.time = 0; this.wells = clamp(wells, 0, 4);
    this._D = curve(at + WELL_SECONDS * this.wells);
    this.waveRng = mulberry32(hash2(seed >>> 0, 1, 0, 700));
    this.dipRng = mulberry32(hash2(seed >>> 0, 2, 0, 700));
    this.wave = { from: 20 + this.waveRng() * 30, len: 15 };
    this.dips = { from: 5, n: 0, period: 0.5, depth: 0 };
  }

  get D() { return this._D; }

  // moved: metres walked this frame; wells: how many of the main line's landmarks have been reached (0..4)
  update(dt, { moved = 0, wells = 0 } = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    this.time += dt;
    this.explored += dt * this.pace * (0.25 + 0.75 * clamp(moved / dt / WALKING));
    if (wells > this.wells) this.wells = Math.min(wells, 4, this.wells + (dt * this.pace) / WELL_EASE);
    this._D = Math.max(this._D, curve(this.explored + WELL_SECONDS * this.wells));
    const w = this.wave;
    if (this.time > w.from + w.len) { w.from += w.len + 20 + this.waveRng() * 40; w.len = 10 + this.waveRng() * 10; }
    const p = this.dips;
    if (this.time > p.from + p.n * p.period) {
      // the next run of dips in the light; a dip is never shorter than 0.45 s, so never three flashes a second
      const r = this.dipRng, D = this._D;
      p.from = this.time + (8 + r() * 20) * (1.6 - D);
      const n = 1 + Math.floor(r() * 3), period = 0.45 + r() * 0.3, depth = (0.4 + 0.6 * r()) * 0.35;
      p.n = this.calm ? 1 : n; p.period = this.calm ? 3 : period;
      p.depth = (this.calm ? 0.6 : 1) * depth * Math.min(1, ramp(D, 0.4) / 0.6);   // full depth from D 0.76 on
    }
  }

  // 0..1, the swell that makes some symptoms come and go
  swell() {
    const u = (this.time - this.wave.from) / this.wave.len;
    return u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 * ramp(this._D, 0.15) ** 0.5 : 0;
  }

  apply(view) {
    const D = this._D, t = this.time, w = this.swell(), move = this.calm ? 0 : 1;
    // trend value at D 1, its onset, how much a swell adds, the limit
    const f = (from, end, more, max) => Math.min(max, end * ramp(D, from) * (1 + more * w));
    view.far = Math.max(0.28, 1 - f(0.05, 0.66, 0.12, 0.72));
    view.near = 1 - f(0.3, 0.7, 0.08, 0.75);
    view.dim = f(0.1, 0.4, 0.12, 0.45);
    view.drain = f(0.15, 0.52, 0.15, 0.6);
    view.vignette = f(0.2, 0.68, 0.25, 0.8);
    view.grain = f(0.25, 0.43, 0.16, 0.5);
    view.sway = move * f(0.35, 0.016, 0.25, 0.02) * (0.75 * Math.sin((t * 2 * Math.PI) / 11) + 0.25 * Math.sin((t * 2 * Math.PI) / 6.7));
    view.blur = f(0.45, 0.5, 0.3, 0.6);
    view.crawl = move * f(0.55, 0.5, 0.2, 0.6);
    view.warp = move * f(0.6, 0.29, 0.3, 0.35);
    view.double = move * f(0.72, 0.3, 0.3, 0.35);
    const p = this.dips, u = (t - p.from) / p.period;
    view.flicker = u > 0 && u < p.n ? 1 - p.depth * Math.sin(Math.PI * (u % 1)) ** 2 : 1;
    (view.dead ??= []).length = 0;
    return view;
  }
}
