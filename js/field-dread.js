// STAGE 0, pure reckoning
// How badly the player sees: one slow number D (0..1, only grows) and the picture settings that follow from it.
// Pure data: no THREE, no DOM. Driven mainly by landmark progress (using wayTo's `left` steps), with time as a bounded helper.
//
//   const d = new Dread(seed, { at: secondsAlreadyPlayed, wells: landmarksAlreadyReached, D: forcedD, calm });
//   every frame: d.update(dt, { moved, wells, left, toMark, area }); d.apply(view);
//
// view fields (apply writes every one of them each call):
//   far 1..0.72 (scale of the haze's end), near 1..0.68 (of its start), dim 0..0.14, drain 0..0.8, cold 0..1,
//   vignette 0..0.21, blur 0..1, double 0..0.31, grain 0..0.32, sway (roll now, radians, within +-0.02), warp 0..0.8,
//   crawl 0..1, flicker (multiplies all light, 1 is normal), dead [] (spheres { x, y, z, r, k }, emptied here)
import { hash2, mulberry32 } from './rng.js';
import { MARK_COUNT } from './field-areas.js';

// Legacy time curve (kept for ?dread=<seconds> > 1 debug usage)
const CURVE = [[0, 0], [90, 0.03], [300, 0.4], [660, 0.74], [1080, 0.96], [1300, 1]];
// Guaranteed floor of D upon reaching landmarks 0..MARK_COUNT (start, halls 1..5, exit)
export const FLOORS = [0, 0.2, 0.4, 0.58, 0.76, 0.9, 1];
const TIME_CAP = 0.08, TIME_TAU = 240;     // max time helper per segment; seconds for ~63% of it
const MAX_RATE = 0.009, EASE_TAU = 6;      // max D/s (a 0.2 floor takes ~25 s to arrive); gentle lag, never a frame jump
const WALKING = 1.2;                       // m/s from which time counts in full
export const MAX_DEAD = 4;

const clamp = (v, lo = 0, hi = 1) => Math.min(hi, Math.max(lo, v));
const ramp = (D, from) => clamp((D - from) / (1 - from));
const band = (D, a, b) => clamp((D - a) / (b - a));
const timeBonus = (s) => (s > 0 ? TIME_CAP * (1 - Math.exp(-s / TIME_TAU)) : 0);

export function curve(t) {
  for (let i = 1; i < CURVE.length; i++) {
    const [a, p] = CURVE[i - 1], [b, q] = CURVE[i];
    if (t <= b) return p + (q - p) * clamp((t - a) / (b - a));
  }
  return 1;
}

export class Dread {
  // pace: speed multiplier; at: played seconds from save; wells: landmarks reached (0..MARK_COUNT); D: explicit debug start (0..1); calm: prefers-reduced-motion
  constructor(seed, { pace = 1, at = 0, wells = 0, D = null, calm = false } = {}) {
    this.pace = pace; this.calm = calm; this.time = 0;
    this.wells = clamp(Math.floor(wells), 0, MARK_COUNT);
    this.segTime = 0; this.legShare = 0; this._sub = null;
    if (D !== null && Number.isFinite(D)) {
      const startD = clamp(D);
      let w = 0;
      for (let i = 0; i < FLOORS.length; i++) if (startD >= FLOORS[i] - 1e-9) w = i;
      this.wells = Math.max(this.wells, Math.min(w, MARK_COUNT));
      this._D = this._target = startD;
      if (this.wells < MARK_COUNT) {
        const lo = FLOORS[this.wells], hi = FLOORS[this.wells + 1];
        this.legShare = clamp((startD - lo) / (hi - lo));
      }
    } else if (this.wells >= MARK_COUNT) {
      this._D = this._target = 1;
    } else {
      const lo = FLOORS[this.wells], hi = FLOORS[this.wells + 1];
      const est = at > 0 ? at / (this.wells + 1) : 0;
      this.segTime = est;
      this._D = this._target = Math.min(hi, lo + timeBonus(est));
    }
    this.waveRng = mulberry32(hash2(seed >>> 0, 1, 0, 700));
    this.dipRng = mulberry32(hash2(seed >>> 0, 2, 0, 700));
    this.wave = { from: 20 + this.waveRng() * 30, len: 15 };
    this.dips = { from: 5, n: 0, period: 0.5, depth: 0 };
  }

  get D() { return this._D; }

  // moved: metres walked this frame; wells: landmarks reached (0..MARK_COUNT);
  // left: wayTo steps remaining (null/undefined/>=65535 when area not ready); toMark: true if left leads to the landmark itself, false if to an area gate; area: area key
  update(dt, { moved = 0, wells = this.wells, left = null, toMark = true, area = null } = {}) {
    if (!(dt > 0)) return;
    dt = Math.min(dt, 0.25);
    this.time += dt;
    const w = clamp(Math.floor(wells), 0, MARK_COUNT);
    if (w > this.wells) {
      this.wells = w;
      this.segTime = 0;
      this.legShare = 0;
      this._sub = null;
    }
    this.segTime += dt * this.pace * (0.25 + 0.75 * clamp(moved / dt / WALKING));
    if (this.wells >= MARK_COUNT) {
      this._target = 1;
    } else {
      if (left !== null && left !== undefined && Number.isFinite(left) && left >= 0 && left < 65535) {
        const sub = this._sub, direct = Boolean(toMark);
        const crossed = !sub || sub.toMark !== direct || (area !== null && sub.area !== area) || (area === null && left - sub.prev > 25);
        if (crossed) {
          const cap = direct ? 1 : 0.5;
          this._sub = { area, toMark: direct, base: Math.min(this.legShare, cap), cap, start: left, prev: left };
        } else {
          sub.prev = left;
        }
        const cur = this._sub;
        const u = cur.start > 0 ? clamp(1 - left / cur.start) : 1;
        const share = cur.base + (cur.cap - cur.base) * u;
        if (share > this.legShare) this.legShare = share;
      }
      const lo = FLOORS[this.wells], hi = FLOORS[this.wells + 1];
      const raw = Math.min(hi, lo + (hi - lo) * this.legShare + timeBonus(this.segTime));
      if (raw > this._target) this._target = raw;
    }
    const gap = this._target - this._D;
    if (gap > 0) {
      const step = Math.min(gap, 0.009, MAX_RATE * dt * this.pace, gap * (1 - Math.exp(-(dt * this.pace) / EASE_TAU)));
      this._D = Math.min(1, this._D + (gap < 1e-5 ? gap : step));
    }
    const wave = this.wave;
    if (this.time > wave.from + wave.len) { wave.from += wave.len + 20 + this.waveRng() * 40; wave.len = 10 + this.waveRng() * 10; }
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
  swell(D = this._D) {
    const u = (this.time - this.wave.from) / this.wave.len;
    return u > 0 && u < 1 ? Math.sin(Math.PI * u) ** 2 * ramp(D, 0.15) ** 0.5 : 0;
  }

  // D: as it is, or as it would be so far on (field-tune-panel.js)
  apply(view, D = this._D) {
    const t = this.time, w = this.swell(D), move = this.calm ? 0 : 1;
    // Stage 1 (0..0.2): mostly clear, slight drain
    // Stage 2 (0.2..0.4): distant haze closes in, cool tint
    // Stage 3 (0.4..0.58): blur & fine grain
    // Stage 4 (0.58..0.76): wall crawl & warp (reduced motion: heavier drain & blur)
    // Stage 5 (0.76..1.0): double vision, others hold (reduced motion: even heavier drain & blur)
    const s1 = band(D, 0, 0.2), s2 = band(D, 0.2, 0.4), s3 = band(D, 0.4, 0.58), s4 = band(D, 0.58, 0.76), s5 = band(D, 0.76, 1);
    const drainBase = 0.25 * s1 + 0.05 * s2 + (this.calm ? 0.24 * s4 + 0.22 * s5 : 0);
    view.drain = Math.min(this.calm ? 0.8 : 0.35, drainBase * (1 + 0.12 * w));
    view.cold = Math.min(1, (0.88 * s2 + 0.04 * s3) * (1 + 0.06 * w));
    view.far = Math.max(0.72, 1 - (0.26 * s2) * (1 + 0.08 * w));
    view.near = Math.max(0.68, 1 - (0.30 * s2) * (1 + 0.06 * w));
    view.dim = Math.min(0.14, (0.10 * s2 + 0.01 * s3) * (1 + 0.1 * w));
    view.vignette = Math.min(0.21, (0.11 * s2 + 0.06 * s3) * (1 + 0.12 * w));
    const blurBase = 0.64 * s3 + (this.calm ? 0.18 * s4 + 0.18 * s5 : 0);
    view.blur = Math.min(this.calm ? 1 : 0.72, blurBase * (1 + 0.12 * w));
    view.grain = Math.min(0.32, (0.28 * s3) * (1 + 0.12 * w));
    view.crawl = move * Math.min(1, (0.90 * s4) * (1 + 0.1 * w));
    view.warp = move * Math.min(0.8, (0.68 * s4) * (1 + 0.12 * w));
    view.sway = move * Math.min(0.02, 0.015 * s4 * (1 + 0.2 * w)) * (0.75 * Math.sin((t * 2 * Math.PI) / 11) + 0.25 * Math.sin((t * 2 * Math.PI) / 6.7));
    view.double = move * Math.min(0.31, 0.27 * s5 * (1 + 0.12 * w));
    const p = this.dips, u = (t - p.from) / p.period;
    view.flicker = u > 0 && u < p.n ? 1 - p.depth * Math.sin(Math.PI * (u % 1)) ** 2 : 1;
    (view.dead ??= []).length = 0;
    return view;
  }
}
