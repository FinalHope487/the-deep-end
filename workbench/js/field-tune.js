// STAGE 0, pure reckoning
// How strong each filter and light is: a share of what the game does by itself, 1 as it is, 0 none of it. For everywhere (`all`), and on top of
// that for each of the five worlds (`zones`; js/field-looks.js). What a filter does and when is the business of who writes it into `view`
// (js/field-dread.js by how far one has come, field-lens.js by where one is): this only holds it back or lets more of it through.
//   const tune = new Tune();   tune.update(dt, zone) every frame;   tune.apply(view, 'dread') once that has been written;   tune.of('expo')
// The panel that changes them is field-tune-panel.js, the values everybody gets are in field-tuned.js
import { TUNED } from './field-tuned.js';

export const ZONES = 5;
// from: who writes it into view. id: its name there. most: no more of it than this, however it is set
const filter = (from, id, name, most = 1, max = 2) => ({ group: 'filter', from, id, name, most, max });
const light = (id, name, max = 2) => ({ group: 'light', id, name, max });
export const KNOBS = [
  filter('gel', 'gel', '各區色調'), filter('dread', 'drain', '褪色'), filter('dread', 'cold', '冷調'), filter('dread', 'haze', '遠處的霧'), filter('dread', 'dim', '整體變暗', 0.5),
  filter('dread', 'vignette', '四角變暗', 0.7, 3), filter('dread', 'grain', '顆粒', 1, 3), filter('dread', 'blur', '模糊'), filter('dread', 'double', '重影', 0.6), filter('dread', 'warp', '畫面扭曲'),
  filter('dread', 'sway', '左右搖晃', 0.05), filter('dread', 'crawl', '牆面蠕動'), filter('dread', 'flicker', '燈光明滅'),
  filter('lens', 'bend', '魚眼', 0.4), filter('lens', 'soft', '邊緣柔焦', 2), filter('lens', 'fringe', '邊緣色散', 2), filter('lens', 'bloom', '亮處光暈', 5), filter('lens', 'night', '暗處雜訊'),
  light('expo', '曝光'), light('contrast', '明暗對比'), light('lamp', '燈光的顏色'), light('least', '腳邊最低亮度'), light('gloss', '磚面反光'), light('shine', '水面倒影'), light('net', '水底光紋', 3), light('murk', '水的混濁'),
];
const BY = new Map(KNOBS.map((k) => [k.id, k]));
// other sets to begin from. live: everything as the game does it
export const SETS = {
  live: { name: '目前線上版', all: {} },
  clear: { name: '清爽', all: { gel: 0.3, drain: 0, cold: 0.1, blur: 0, double: 0, warp: 0, sway: 0, crawl: 0.5, bend: 0, soft: 0, fringe: 0.2, bloom: 0.7, grain: 0.6 } },
  none: { name: '全部關掉', all: Object.fromEntries(KNOBS.filter((k) => k.group === 'filter').map((k) => [k.id, 0])) },
};

const one = (v) => { const out = {}; for (const [id, k] of BY) { const n = v?.[id]; if (Number.isFinite(n) && n !== 1) out[id] = Math.min(k.max, Math.max(0, Math.round(n * 100) / 100)); } return out; };
// only what is known and makes sense of it
export const clean = (v) => ({ all: one(v?.all), zones: Array.from({ length: ZONES }, (_, n) => one(v?.zones?.[n])) });
export const fileText = (v) => `// STAGE 0, pure reckoning\n// How strong each filter and light is for everybody, as set in the panel of /field.html?panel=1 (field-tune.js). Written by workbench/serve.mjs\nexport const TUNED = ${JSON.stringify(clean(v))};\n`;

export class Tune {
  constructor(values = TUNED) { this.now = {}; this.zone = 0; this.put(values); }
  put(values) { this.values = clean(values); this.snap(); }
  get(id, zone = null) { return (zone === null ? this.values.all : this.values.zones[zone])[id] ?? 1; }
  set(id, v, zone = null) { const at = zone === null ? this.values.all : this.values.zones[zone]; at[id] = v; this.put(this.values); }
  aim(id) { return Math.min(BY.get(id).max, this.get(id) * this.get(id, this.zone)); }
  snap() { for (const id of BY.keys()) this.now[id] = this.aim(id); }
  // from one world into the next it goes over slowly
  update(dt, zone) { this.zone = zone; const k = 1 - Math.exp(-dt / 2.2); for (const id of BY.keys()) this.now[id] += (this.aim(id) - this.now[id]) * k; }
  of(id) { return this.now[id]; }
  apply(view, from) {
    for (const { id, from: by, most } of KNOBS) {
      if (by !== from) continue;
      const k = this.now[id];
      if (k === 1) continue;
      if (id === 'haze') { view.far = Math.max(0.4, 1 - (1 - view.far) * k); view.near = Math.max(0.3, 1 - (1 - view.near) * k); }
      else if (id === 'flicker') view.flicker = Math.max(0.2, 1 - (1 - view.flicker) * k);
      else if (view[id]) view[id] = Math.max(-most, Math.min(most, view[id] * k));
    }
  }
}
