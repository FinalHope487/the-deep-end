// What happens on getting somewhere (workbench/js/field-arrive.js), without a browser: node workbench/field-arrive-check.mjs
import { registerHooks } from 'node:module';
registerHooks({ resolve: (spec, at, next) => next(spec.startsWith('/v1js/') ? new URL(`../js/${spec.slice(6)}`, import.meta.url).href : spec, at) });
const { Arrivals, MARKS, LAST, nameOf } = await import('./js/field-arrive.js');
import { Dread } from '../js/field-dread.js';

let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) fails++; console.log(cond ? 'PASS' : 'FAIL', name, extra); };

let same = 0;
for (const seed of [28, 42, 7, 101, 67, 5, 1, 2, 6, 13]) for (let i = -12; i <= 12; i++) for (let j = -12; j <= 12; j++) {
  if (!nameOf(seed, i, j) || nameOf(seed, i, j) !== nameOf(seed, i, j)) same++;
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) if ((a || b) && nameOf(seed, i, j) === nameOf(seed, i + a, j + b)) same++;
}
ok('every area has a name that none about it has', same === 0, same);

const said = [], rung = [], dt = 1 / 60;
const HINT = '四處探索，順著路牌方向走到終點';
const make = (calm = false) => new Arrivals(28, { say: (...a) => said.push(a), ring: (...a) => rung.push(a), calm });
const run = (a, s, area, each = () => {}) => { for (let t = 0; t < s; t += dt) { a.update(dt, area); each(t); } };
const home = { i: 0, j: 0 }, next = { i: 1, j: 0 };

let a = make();
run(a, 10, home); ok('one is told where one is, once', said.length === 1 && said[0][0] === nameOf(28, 0, 0), JSON.stringify(said));
ok('setting out, one is told what to do', said[0][1] === HINT, said[0][1]);
run(a, 0.5, next); run(a, 5, home); ok('a step over the border and back says nothing', said.length === 1);
run(a, 5, next); ok('the next area says its name', said.length === 2 && said[1][0] === nameOf(28, 1, 0) && !said[1][1]);
run(a, 320, next); run(a, 5, home); ok('back at the start much later, only its name', said.length === 3 && !said[2][1], JSON.stringify(said[2]));

for (const calm of [false, true]) for (let n = 0; n < LAST; n++) {
  a = make(calm); run(a, 10, home); said.length = rung.length = 0;
  let steep = 0, was = 1, lo = 9, hi = 0, bad = 0, seen = 0, wornOff = 1;
  const d = new Dread(28, { D: 0.7 }), v = {}, plain = {};
  a.mark(n);
  run(a, 80, home, (t) => {
    const l = a.light; steep = Math.max(steep, Math.abs(l - was) / dt); was = l; lo = Math.min(lo, l); hi = Math.max(hi, l);
    d.update(dt, { moved: 0.03 }); d.apply(plain); d.apply(v); a.apply(v);
    for (const k in v) if (typeof v[k] === 'number' && !Number.isFinite(v[k])) bad++;
    if (Math.abs(t - 8) < dt) seen = (v.far - plain.far) / (1 - plain.far);
    if (Math.abs(t - 25) < dt) wornOff = a.relief;
  });
  const m = MARKS[n];
  ok(`${m.name}${calm ? ' (calm)' : ''}: one bell, one name, no flash, and one sees well for a while`, rung.length === 1 && said.length === 1 && said[0][0] === m.name && steep < 1.4 && seen > 0.99 && wornOff === 0 && bad === 0 && a.light === 1 && a.still === 1 && a.relief === 0 && (!calm || (lo >= 0.74 && hi <= 1)), `light ${lo.toFixed(2)}..${hi.toFixed(2)}, ${steep.toFixed(2)} a second`);
}
a = make(); rung.length = said.length = 0; a.mark(LAST);
ok('the way out rings at once and leaves the words to the end', rung.length === 1 && said.length === 0);
console.log('FAILS', fails);
process.exit(fails ? 1 : 0);
