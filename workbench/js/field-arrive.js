// STAGE 4, showing
// Getting somewhere. Each of the five worlds says its name, and so does every place that has one of its own (js/field-looks.js): the name is
// that of what one sees, never one dealt out. A landmark is a moment: the light sinks and the place goes
// quiet, then a bell, the name, and the light comes back; for a while one sees as well as at the beginning and nothing strange
// happens. No DOM and no THREE here: who makes it hands over what to say, ring and shake with.
//
//   const a = new Arrivals(seed, { say, ring, shake, calm, t });   say: false if names are not wanted; t: who puts it into the language of the page
//   a.mark(n) on reaching landmark n · a.begin() when one is set down · every frame: a.update(dt, { id, name, sub }) of the place one is in, then a.apply(view)
import { fill } from './field-english.js';
import { EXIT_MARK, HALL_COUNT, HALLS, ROUTE, DEFAULT_HALLS, hallKind } from '/v1js/field-areas.js';

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export const LAST = EXIT_MARK;   // the way out: the end of the game tells of it
// low: what is left of the light; bell: s until it rings; high: the light after it; rate: how deep it rings; quiet: s without a sound of the place
export function marksFor(halls = DEFAULT_HALLS, t = fill) {
  return ROUTE.map((r) => {
    if (r.exit) return { name: t('出口'), sub: '', low: 1, bell: 0, high: 1, rate: 0.75, quiet: 3 };
    const h = HALLS[hallKind(r.n, halls)];
    const extra = r.n === HALL_COUNT - 1 ? t(' · 跟著綠色的出口牌') : '';
    return { name: t(h.name), sub: t('地標 {n} / {all}', { n: r.n + 1, all: HALL_COUNT }) + extra, ...h.arrive };
  });
}
export const MARKS = marksFor();
const CLEAR = 10, FADING = 10;   // s one sees well, and s until that has worn off

const HINT = '四處探索，順著路牌方向走到終點';   // under the name of the first place, as one sets out (user 2026-12-28)
const SETTLED = 1.2, AGAIN = 300;   // s one has to be there (borders wind); s until a place says its name once more
export class Arrivals {
  constructor(seed, { say = () => {}, ring = () => {}, shake = () => {}, calm = false, halls = DEFAULT_HALLS, t = fill } = {}) {
    Object.assign(this, { seed, say, ring, shake, calm, marks: marksFor(halls, t), t });
    this.time = 0; this.told = new Map(); this.busy = 0;
    this.now = null; this.at = null; this.since = 0;
  }
  begin() { this.now = null; this.at = null; this.since = 0; this.told.clear(); }

  mark(n) {
    const m = this.marks[n];
    if (!m) return;
    this.now = { m, n, t: 0, rung: false };
    if (!m.bell) this.toll();   // (the way out: the game stands still from now on)
  }
  toll() {
    const e = this.now;
    e.rung = true;
    this.ring(e.m.rate, true); this.shake([30, 70, 60]);
    if (e.n !== LAST) { this.say(e.m.name, e.m.sub); this.busy = this.time + 7; }
  }
  update(dt, place) {
    this.time += dt;
    const e = this.now;
    if (e) {
      e.t += dt;
      if (!e.rung && e.t >= e.m.bell) this.toll();
      if (e.t > e.m.bell + CLEAR + FADING) this.now = null;
    }
    if (!place) return;
    const key = place.id;
    if (key !== this.at) { this.at = key; this.since = 0; }
    this.since += dt;
    // (the name waits until a landmark has had its moment)
    if (this.since < SETTLED || this.time < this.busy || (e && !e.rung)) return;
    if (this.time - (this.told.get(key) ?? -Infinity) > AGAIN) { if (this.say(this.t(place.name), this.t(this.told.size ? place.sub : HINT)) !== false) this.ring(0.375, false); this.busy = this.time + 5; }
    this.told.set(key, this.time);
  }

  // 0..1: how much better one sees than one should by now
  get relief() {
    const e = this.now;
    if (!e || e.n === LAST) return 0;
    const t = e.t - e.m.bell;
    return smooth(0, 2.5, t) * (1 - smooth(CLEAR, CLEAR + FADING, t));
  }
  // nothing strange begins now
  get rest() { const e = this.now; return Boolean(e) && e.n !== LAST && e.t < e.m.bell + CLEAR + FADING / 2; }
  // 0..1: how much is left of the sounds of the place
  get still() { const e = this.now; return e ? 1 - 0.95 * smooth(0, 1.2, e.t) * (1 - smooth(e.m.quiet, e.m.quiet + 5, e.t)) : 1; }
  // slow enough that it is never a flash
  get light() {
    const e = this.now;
    if (!e) return 1;
    const low = this.calm ? Math.max(0.75, e.m.low) : e.m.low, high = this.calm ? 1 : e.m.high, { bell } = e.m;
    return 1 + (low - 1) * smooth(0, bell * 0.8, e.t) * (1 - smooth(bell, bell + 2.2, e.t)) + (high - 1) * smooth(bell, bell + 2.2, e.t) * (1 - smooth(bell + 4, bell + 10, e.t));
  }
  // after what the dread wrote (js/field-dread.js)
  apply(view) {
    const w = this.relief;
    view.flicker = (view.flicker ?? 1) * this.light;
    if (!w) return;
    for (const k of ['far', 'near']) view[k] += (1 - view[k]) * w;
    for (const k of ['dim', 'drain', 'cold', 'vignette', 'grain', 'sway', 'blur', 'crawl', 'warp', 'double']) if (view[k] !== undefined) view[k] *= 1 - w;
  }
}
