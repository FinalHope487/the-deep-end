// The reaches that are of another kind (js/field-forms.js): are there some, does the main line get through them, does a round pit
// stop a body at its rim all the way round, does no screen end in the open and no beam in the air?
// node workbench/field-form-check.mjs [seed] [i,j]
import { Field, SIZE } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';

const seed = Number(process.argv[2] ?? 28), [i, j] = (process.argv[3] ?? '0,0').split(',').map(Number), F = new Field(seed, areaPlan(i, j));
let fails = 0;
const ok = (name, cond, extra = '') => { if (!cond) { fails++; console.log('FAIL', name, extra); } };
const solid = (x, z, y) => !F.column(x, z).some((s) => s.lo < y && s.hi > y);

ok('several forms', F.forms.length >= 4, F.forms.length);
ok('of three kinds or more', new Set(F.forms.map((f) => f.form)).size >= 3, F.forms.map((f) => f.form).join());
for (const p of F.line) ok('the main line is clear', !F.blockedBy(p.x + 0.5, p.z + 0.5, p.y), JSON.stringify(p));
for (const c of F.columns) if (c.kind === 'pit') for (let k = 0; k < 48; k++) {
  const a = (k / 48) * Math.PI * 2, at = (d) => [c.x + Math.cos(a) * (c.wide + d), c.z + Math.sin(a) * (c.wide + d), c.top];
  ok('one stands at the rim of a pit', F.surfaceAt(...at(0.1)), `${c.x},${c.z}`);
  ok('and not over it', !F.surfaceAt(...at(-0.1)) && F.blockedBy(c.x, c.z, c.top), `${c.x},${c.z}`);
}
for (const f of F.forms) for (const [axis, p, from, to] of f.sheets ?? []) for (const s of [from - 1, to]) for (const q of [p, p + 1]) ok('a screen ends in the rock', axis ? solid(q, s, f.y + 1.5) : solid(s, q, f.y + 1.5), JSON.stringify([axis, p, from, to]));
// a tile of beam goes on, or meets a wall or another beam, on two sides at least (the slanting underside of a flight may be as high as a beam and is none)
for (const f of F.forms) if (f.form === 'coffers') for (let n = 0; n < SIZE * SIZE; n++) {
  if (F.own[n] !== f.k) continue;
  const x = (n % SIZE) - SIZE / 2, z = Math.floor(n / SIZE) - SIZE / 2, low = (a, c) => !F.column(a, c).some((s) => s.lo < f.hi - 0.2 && s.hi > f.hi - 0.2), s = F.column(x, z)[0];
  if (s && Math.abs(s.lo - f.y) < 3 && s.hi < f.hi - 0.9 && s.hi === f.low && !F.column(x, z).some((t) => t.k === 3 && Math.abs(t.lo - s.hi - 0.4) < 0.05)) ok('no beam ends in the air', [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([a, c]) => low(x + a, z + c)).length >= 2, `${x},${z}`);
}
console.log(seed, i, j, F.forms.map((f) => f.form).join(' '), '| pits', F.columns.filter((c) => c.kind === 'pit').length, '| FAILS', fails);
process.exit(fails ? 1 : 0);
