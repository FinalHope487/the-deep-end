// The open spaces that are of another kind (js/field-forms.js, js/styles/): are there some, does the main line get through them, can
// one get about in them past what stands there, does a round pit stop a body at its rim all the way round, does no screen end in the
// open and no beam in the air, does nothing hang where a style has its own ceiling; and does leaving styles out leave all others where they were?
// node workbench/field-form-check.mjs [seed] [i,j] [--each]     --each: makes the area once more for some of the styles left out
import { Field, SIZE, HALF } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { viewOf } from '../js/field-sight.js';
import { ALL } from '../js/styles/index.js';

const args = process.argv.slice(2).filter((a) => !a.startsWith('--')), seed = Number(args[0] ?? 28), [i, j] = (args[1] ?? '0,0').split(',').map(Number);
const t0 = performance.now(), F = new Field(seed, areaPlan(i, j)), took = performance.now() - t0;
let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) { fails++; if (fails < 30) console.log('FAIL', name, extra); } };
const solid = (x, z, y) => !F.column(x, z).some((s) => s.lo < y && s.hi > y), at = (n) => [(n % SIZE) - HALF, Math.floor(n / SIZE) - HALF];

ok('several forms', F.forms.length >= 8, F.forms.length);
ok('of six kinds or more', new Set(F.forms.map((f) => f.form)).size >= 6, F.forms.map((f) => f.form).join());
for (const p of F.line) ok('the main line is clear', !F.blockedBy(p.x + 0.5, p.z + 0.5, p.y), JSON.stringify(p));
for (const c of F.columns) if (c.kind === 'pit') for (let k = 0; k < 48; k++) {
  const a = (k / 48) * Math.PI * 2, spot = (d) => [c.x + Math.cos(a) * (c.wide + d), c.z + Math.sin(a) * (c.wide + d), c.top];
  ok('one stands at the rim of a pit', F.surfaceAt(...spot(0.1)), `${c.x},${c.z}`);
  ok('and not over it', !F.surfaceAt(...spot(-0.1)) && F.blockedBy(c.x, c.z, c.top), `${c.x},${c.z}`);
}
for (const f of F.forms) for (const [axis, p, from, to] of f.sheets ?? []) for (const s of [from - 1, to]) for (const q of [p, p + 1]) ok('a screen ends in the rock', axis ? solid(q, s, f.y + 1.5) : solid(s, q, f.y + 1.5), JSON.stringify([axis, p, from, to]));
// a tile of beam goes on, or meets a wall or another beam, on two sides at least (the slanting underside of a flight may be as high as a beam and is none)
for (const f of F.forms) if (f.form === 'coffers') for (let n = 0; n < SIZE * SIZE; n++) {
  if (F.own[n] !== f.k) continue;
  const [x, z] = at(n), low = (a, c) => !F.column(a, c).some((s) => s.lo < f.hi - 0.2 && s.hi > f.hi - 0.2), s = F.column(x, z)[0];
  if (s && Math.abs(s.lo - f.y) < 3 && s.hi < f.hi - 0.9 && s.hi === f.low && !F.column(x, z).some((t) => t.k === 3 && Math.abs(t.lo - s.hi - 0.4) < 0.05)) ok('no beam ends in the air', [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, c]) => low(x + a, z + c)).length >= 2, `${x},${z}`);
}
// past the columns and slabs one gets to every floor one would get to without them, but for corners behind them
const free = F.reach(false), got = F.reach(), kinds = new Map(F.forms.map((f) => [f.k, { f, n: 0, cut: 0 }]));
for (let n = 0; n < SIZE * SIZE; n++) { const q = kinds.get(F.own[n]), s = F.column(...at(n))[0]; if (!q || F.mass[n] || !s || !(free[n] & 1) || F.blockedBy(at(n)[0] + 0.5, at(n)[1] + 0.5, s.lo)) continue; q.n++; if (!(got[n] & 1)) q.cut++; }
for (const { f, n, cut } of kinds.values()) ok('one gets about in it', cut <= n * 0.01, `${f.form} ${f.x},${f.z}: ${cut} of ${n} m2 shut off`);
// what stands there stands on something, and reaches no further than the ceiling
for (const c of F.columns) if (['pier', 'slab', 'square'].includes(c.kind) && kinds.has(F.own[F.at(Math.floor(c.x), Math.floor(c.z))])) {
  const s = F.column(Math.floor(c.x), Math.floor(c.z)).find((q) => q.lo < c.y1 && q.hi > c.y0 + 0.1);
  const under = F.columns.some((q) => q !== c && ['pier', 'slab', 'square'].includes(q.kind) && Math.abs(q.y1 - c.y0) < 0.01 && Math.hypot(q.x - c.x, q.z - c.z) < 1);   // or on another
  ok('it stands on the floor', s && (under || c.y0 <= s.lo + 0.01) && c.y1 <= s.hi + 0.05, `${c.kind} ${c.x},${c.z} ${c.y0}-${c.y1} ${JSON.stringify(s)}`);
}
for (const l of F.lamps) if (l.kind !== 'wall' && F.covered?.has(F.at(Math.floor(l.x), Math.floor(l.z)))) ok('no lamp behind a ceiling of its own', !kinds.has(F.own[F.at(Math.floor(l.x), Math.floor(l.z))]) || Math.abs(l.y - kinds.get(F.own[F.at(Math.floor(l.x), Math.floor(l.z))]).f.hi) > 0.1, `${l.x},${l.z}`);
for (const f of F.forms) ok('there is a place to see it from', viewOf(F, f), `${f.form} ${f.x},${f.z}`);
// each by itself: with others left out it comes out in the same places
const where = (G, list) => G.forms.filter((f) => list.includes(f.form)).map((f) => `${f.form} ${f.x},${f.z}`).sort().join(' | ');
if (process.argv.includes('--each')) for (const list of [[], ALL.filter((_, n) => n % 2), ALL.filter((_, n) => !(n % 2))]) {
  const G = new Field(seed, areaPlan(i, j), 0, list);
  ok('only what is wanted', G.forms.every((f) => list.includes(f.form)), G.forms.map((f) => f.form).join());
  ok('and where it was', where(G, list) === where(F, list), `${where(F, list)} -> ${where(G, list)}`);
}
console.log(seed, i, j, `${(took / 1000).toFixed(1)} s`, F.forms.map((f) => f.form).join(' '), '| pits', F.columns.filter((c) => c.kind === 'pit').length, '| FAILS', fails);
process.exit(fails ? 1 : 0);
