// STAGE 4, showing
// Getting somewhere. A new area says its name, as the original did. A landmark is a moment: the light sinks and the place goes
// quiet, then a bell, the name, and the light comes back; for a while one sees as well as at the beginning and nothing strange
// happens. No DOM and no THREE here: who makes it hands over what to say, ring and shake with.
//
//   const a = new Arrivals(seed, { say, ring, shake, calm });   say: false if names are not wanted
//   a.mark(n) on reaching landmark n · a.begin() when one is set down · every frame: a.update(dt, area), then a.apply(view)
import { EXIT_MARK, HALL_COUNT } from '/v1js/field-areas.js';

const smooth = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export const LAST = EXIT_MARK;   // the way out: the end of the game tells of it
// low: what is left of the light; bell: s until it rings; high: the light after it; rate: how deep it rings; quiet: s without a sound of the place
export const MARKS = [
  { name: '巨柱', sub: `地標 1 / ${HALL_COUNT}`, low: 0.3, bell: 1.8, high: 1.3, rate: 0.5, quiet: 5 },
  { name: '天光井', sub: `地標 2 / ${HALL_COUNT}`, low: 0.35, bell: 1.8, high: 1.45, rate: 0.6, quiet: 5 },
  { name: '斷梯空井', sub: `地標 3 / ${HALL_COUNT}`, low: 0.28, bell: 2.0, high: 1.28, rate: 0.48, quiet: 6 },
  { name: '柱環', sub: `地標 4 / ${HALL_COUNT}`, low: 0.24, bell: 2.2, high: 1.22, rate: 0.44, quiet: 7 },
  { name: '深淵跳台', sub: `地標 5 / ${HALL_COUNT} · 跟著綠色的出口牌`, low: 0.18, bell: 2.6, high: 1.15, rate: 0.4, quiet: 9 },
  { name: '出口', sub: '', low: 1, bell: 0, high: 1, rate: 0.75, quiet: 3 },
];
const CLEAR = 10, FADING = 10;   // s one sees well, and s until that has worn off

const FIRST = { '0,0': '淺水大廳', '1,0': '天光水廊', '2,0': '斷階天井', '3,0': '迴柱深池', '4,0': '深水黑池' };   // the five main-line areas
const NAMES = ['靜水區', '回聲區', '無人泳道', '白磚迴廊', '午後池', '緩坡池', '長廊池', '無聲池', '柱影區', '溫水灣', '遠光池', '空池區', '低語區', '倒影池', '夜間池', '交界水域', '薄霧池', '無風帶', '深處淺池', '沉睡池', '無名水域', '晚場池', '盡頭之前'];
const HINT = '四處探索，順著路牌方向走到終點';   // under the name of the first place, as one sets out (user 2026-12-28)
// always the same for a place; none of the eight about it has the same (5, 9, 14 and 4 are no multiples of 23)
export function nameOf(seed, i, j) {
  const n = NAMES.length;
  return FIRST[`${i},${j}`] ?? NAMES[(((i * 5 + j * 9 + (seed % n)) % n) + n) % n];
}

const SETTLED = 1.2, AGAIN = 300;   // s one has to be there (borders wind); s until a place says its name once more
export class Arrivals {
  constructor(seed, { say = () => {}, ring = () => {}, shake = () => {}, calm = false } = {}) {
    Object.assign(this, { seed, say, ring, shake, calm });
    this.time = 0; this.told = new Map(); this.busy = 0;
    this.now = null; this.at = null; this.since = 0;
  }
  begin() { this.now = null; this.at = null; this.since = 0; this.told.clear(); }

  mark(n) {
    const m = MARKS[n];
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
  update(dt, area) {
    this.time += dt;
    const e = this.now;
    if (e) {
      e.t += dt;
      if (!e.rung && e.t >= e.m.bell) this.toll();
      if (e.t > e.m.bell + CLEAR + FADING) this.now = null;
    }
    if (!area) return;
    const key = `${area.i},${area.j}`;
    if (key !== this.at) { this.at = key; this.since = 0; }
    this.since += dt;
    // (the name waits until a landmark has had its moment)
    if (this.since < SETTLED || this.time < this.busy || (e && !e.rung)) return;
    if (this.time - (this.told.get(key) ?? -Infinity) > AGAIN) { if (this.say(nameOf(this.seed, area.i, area.j), key === '0,0' && !this.told.has(key) ? HINT : '') !== false) this.ring(0.375, false); this.busy = this.time + 5; }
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
