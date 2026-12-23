// The things that stand about (js/field-props.js): are they on a floor and against what they should be against, clear of each other
// and of the main line, and does a body still get everywhere it got without them?   node workbench/field-props-check.mjs [seed,i,j ...]
import { Field } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan } from '../js/field-areas.js';
import { layMurals } from '../js/field-murals.js';
import { layProps, bodiesOf, roomsOf, THINGS } from '../js/field-props.js';
import { wallFor } from '../js/field-signs.js';
import { THEMES, themeOf } from '../js/field-themes.js';
import { ART } from './js/field-art.js';

const jobs = process.argv.slice(2).length ? process.argv.slice(2).map((a) => a.split(',').map(Number)) : [[28, 0, 0]], D4 = [[1, 0], [0, 1], [-1, 0], [0, -1]];
let bad = 0;
const say = (ok, name, what) => { if (!ok) bad++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${what}`); };
for (const [seed, i = 0, j = 0] of jobs) {
  const name = `seed ${seed} area ${i},${j}`, A = Field.from(new Field(seed, areaPlan(i, j)).pack()), murals = layMurals(A, { art: ART }), t = performance.now(), L = layProps(A, { murals }), took = performance.now() - t;
  const W = new World(); W.add(A);
  const { ox, oz } = A, spanAt = (x, z, y) => W.column(Math.floor(x), Math.floor(z)).find((s) => Math.abs(s.lo - y) < 0.06);
  // everywhere a body gets from the beginning of the line (an area without landmarks has none: from where it begins): tiles by their spans
  const open = [0, 8, 16, 24, 40, 60].flatMap((d) => [[d, 0], [0, d], [-d, 0], [0, -d]]).map(([a, b]) => [A.start[0] + ox + a, A.start[1] + oz + b]).map(([x, z]) => ({ x, z, y: W.column(x, z).find((c) => c.k === 0 && c.hi - c.lo > 2)?.lo })).find((q) => q.y !== undefined);
  const from = W.line.find((p) => spanAt(p.x, p.z, p.y)) ?? open;   // (the line may begin in the neighbour's part of a gate)
  const walk = () => {
    const p = from, q = [[p.x, p.z, p.y]], got = new Set([`${p.x},${p.z},${p.y.toFixed(1)}`]);
    for (let n = 0; n < q.length; n++) for (const [dx, dz] of D4) {
      const [x, z, y] = q[n], X = x + dx, Z = z + dz, s = W.column(x, z).find((c) => Math.abs(c.lo - y) < 0.06);
      for (const c of W.column(X, Z)) { const k = `${X},${Z},${c.lo.toFixed(1)}`; if (got.has(k) || c.lo - y > 0.41 || y - c.lo > 0.61 || Math.min(s.hi, c.hi) - Math.max(s.lo, c.lo) < 1.8 || W.blockedBy(X + 0.5, Z + 0.5, c.lo)) continue; got.add(k); q.push([X, Z, c.lo]); }
    }
    return got;
  };
  const before = walk();
  say(before.size > 2000, name, `${before.size} tiles one gets to`);
  const bodies = bodiesOf(L, ox, oz);
  W.stand(bodies, A);
  const after = walk();
  const kinds = {}; for (const q of L) kinds[q.kind] = (kinds[q.kind] ?? 0) + 1;
  say(L.length > 60 && L.length < 600, name, `${L.length} things in ${Math.round(took)} ms: ${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')}`);
  const lost = [...before].filter((k) => !after.has(k)), cut = lost.filter((k) => { const [x, z, y] = k.split(',').map(Number); return !W.blockedBy(x + 0.5, z + 0.5, y); });
  say(!cut.length, name, `${cut.length} tiles nobody gets to any more (${lost.length} have a thing on them)${cut.length ? `, as ${cut.slice(0, 3).join(' | ')}` : ''}`);
  const on = W.line.filter((p) => W.blockedBy(p.x + 0.5, p.z + 0.5, p.y, 0.3)).length, was = W.line.filter((p) => (W.by.get(W.at(p.x, p.z)) ?? []).every((c) => c.kind !== 'prop') && W.blockedBy(p.x + 0.5, p.z + 0.5, p.y, 0.3)).length;
  say(on === was, name, `${on - was} tiles of the main line with a thing on them`);
  const loose = L.filter((q) => { const T = THINGS[q.kind], y = q.kind === 'clock' ? q.y - 2.6 : q.y, c = Math.cos(q.yaw), s = Math.sin(q.yaw), w = (T.w * q.size) / 2 - 0.06, d = (T.d * q.size) / 2 - 0.06; return ![[0, 0], ...(T.r ? [] : [[w, d], [-w, d], [w, -d], [-w, -d]])].every(([a, b]) => spanAt(q.x + ox + a * c + b * s, q.z + oz - a * s + b * c, y)); });
  say(!loose.length, name, `${loose.length} things that stand over an edge or in a wall${loose.length ? `, as ${JSON.stringify(loose[0])}` : ''}`);
  let hit = 0;
  for (let a = 0; a < bodies.length; a++) for (let b = a + 1; b < bodies.length; b++) { const p = bodies[a], q = bodies[b], e = (v, k) => v.r ?? v[k]; if (p.y0 < q.y1 && q.y0 < p.y1 && Math.abs(p.x - q.x) < e(p, 'hx') + e(q, 'hx') - 0.02 && Math.abs(p.z - q.z) < e(p, 'hz') + e(q, 'hz') - 0.02 && !(p.r && q.r && Math.hypot(p.x - q.x, p.z - q.z) >= p.r + q.r)) hit++; }
  say(!hit, name, `${hit} pairs that stand in each other`);
  // a sign would have hung over some of them: not any more
  const over = () => L.filter((q) => ['clock', 'shower', 'plant'].includes(q.kind) && (q.kind !== 'plant' || THINGS.plant.h * q.size > 1.8)).filter((q) => { const nx = Math.round(Math.sin(q.yaw)), nz = Math.round(Math.cos(q.yaw)), y = (q.kind === 'clock' ? q.y - 2.6 : q.y) + 2.1; return wallFor(A, Math.floor(q.x), Math.floor(q.z), y, nx, nz); }).length;
  const bare = over(); A.props = roomsOf(L);
  say(bare > 0 && over() === 0, name, `signs keep off what hangs on the walls (${bare} places where one would have covered something, ${over()} now)`);
  say(JSON.stringify(layProps(A, { murals })) === JSON.stringify(L), name, 'the same things when made again');
}
// no two parts of the world beside each other have the same theme, and all of them come up
const all = new Set(); let same = 0;
for (const [seed] of jobs) for (let x = -800; x < 800; x += 26) for (let z = -800; z < 800; z += 26) { const t = themeOf(seed, x, z); all.add(t.name); if (!THEMES.includes(t)) same++; }
say(jobs.every(([seed]) => themeOf(seed, 0, 0).name === 'ash'), 'themes', 'one begins in the white one');
say(all.size === THEMES.length && !same, 'themes', `${all.size} of ${THEMES.length} come up`);
console.log('FAILS', bad);
process.exitCode = bad ? 1 : 0;
