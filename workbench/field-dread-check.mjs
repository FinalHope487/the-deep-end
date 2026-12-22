// Dread is pure data: node workbench/field-dread-check.mjs
import { Dread, curve, MAX_DEAD } from '../js/field-dread.js';

let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(cond ? 'PASS' : 'FAIL', name, extra); };

let rising = true;
for (let t = 0, last = 0; t <= 2000; t += 1) { const d = curve(t); rising &&= d >= last && d >= 0 && d <= 1; last = d; }
ok('curve rises from 0 to 1 and no further', rising && curve(0) === 0 && curve(2000) === 1);

const LIMIT = { far: [0.28, 1], near: [0.25, 1], dim: [0, 0.45], drain: [0, 0.6], vignette: [0, 0.8], blur: [0, 0.6], double: [0, 0.35], grain: [0, 0.5], sway: [-0.02, 0.02], warp: [0, 0.35], crawl: [0, 0.6], flicker: [0.6, 1] };
function run(seed, opts, seconds = 1600) {
  const d = new Dread(seed, opts), view = {}, out = [], worst = {};
  let grows = true, inside = true, last = d.D, dips = 0, under = false, fastest = Infinity, began = -Infinity;
  for (let i = 0; i < seconds * 30; i++) {
    d.update(1 / 30, { moved: 0.1, wells: Math.min(4, Math.floor(i / (30 * 200))) });
    d.apply(view);
    grows &&= d.D >= last; last = d.D;
    for (const [k, [lo, hi]] of Object.entries(LIMIT)) { inside &&= view[k] >= lo - 1e-9 && view[k] <= hi + 1e-9; worst[k] = k === 'far' || k === 'near' || k === 'flicker' ? Math.min(worst[k] ?? 1, view[k]) : Math.max(worst[k] ?? 0, view[k]); }
    // a flash: the light goes under 0.95 of itself
    if (view.flicker < 0.95 && !under) { fastest = Math.min(fastest, i / 30 - began); began = i / 30; dips++; }
    under = view.flicker < 0.95;
    if (i % 900 === 0) out.push([d.D, view.far, view.flicker, view.sway].map((v) => v.toFixed(5)).join(','));
  }
  return { grows, inside, out: out.join(' '), worst, dips, fastest, D: d.D };
}
const a = run(28), b = run(28), c = run(29);
ok('D only grows', a.grows);
ok('everything inside its limits', a.inside, JSON.stringify(a.worst));
ok('same seed, same run', a.out === b.out);
ok('another seed, another run', a.out !== c.out);
ok('never three dips a second', a.dips > 0 && a.fastest > 1 / 3, `dips ${a.dips}, closest ${a.fastest.toFixed(2)} s apart`);
ok('reaches the end', a.D === 1);
const resumed = new Dread(28, { at: 600, wells: 2 });
ok('a game gone on with starts where it was', Math.abs(resumed.D - curve(640)) < 1e-9, resumed.D.toFixed(3));
ok('MAX_DEAD', MAX_DEAD === 4);
console.log('FAILS', fails);
process.exit(fails ? 1 : 0);
