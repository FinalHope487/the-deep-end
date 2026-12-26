// Where two pieces of rail meet, on posts or on a wall, straight, slanting or round a corner, their tubes are one: the same point.
//   node workbench/field-rail-check.mjs [seed,i,j ...] [--mesh=file] [-v]     PASS / FAIL, exit 1
// Every piece of rail the mesh draws is noted as it is drawn: the points of the outline it runs between, and where its tube ends.
// Two ends at one point, less than a step apart in height, are to be one.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { HALF } from '../js/field-size.js';

const args = process.argv.slice(2), jobs = args.filter((q) => q[0] !== '-'), loud = args.includes('-v'), given = args.find((q) => q.startsWith('--mesh='));
const own = given ? pathToFileURL(resolve(given.slice(7))) : new URL('./js/field-mesh.js', import.meta.url), tmp = new URL(`./js/.rail-${process.pid}.mjs`, import.meta.url);
let source = readFileSync(own, 'utf8').replaceAll("'/v1js/", "'../../js/");
const NOTE = 'globalThis.__rails.push';
const patch = (find, add) => { if (!source.includes(find)) return false; source = source.replace(find, `${find}${add}`); return true; };
// (the drawing before the joins were made over had two functions; kept so that it can be measured again)
const now = patch('function railPiece(B, g, ends, y, mates) {', `\n  ${NOTE}({ P: [g.p, g.q], E: ends.map((e, k) => [e[0], y[k], e[1]]), wall: g.wall, n: g.n });`);
const before = !now && patch('function handrail(B, axis, c, a, y0, y1, posts, wallSide = 0, ends = 0, floor = null) {', `\n  { const P = [a, a + 1].map((t) => (axis === 0 ? [Math.round(c), t] : [t, Math.round(c)])), s = Math.sign(c - Math.round(c)); ${NOTE}({ P, E: [a, a + 1].map((t, k) => (axis === 0 ? [c, [y0, y1][k], t] : [t, [y0, y1][k], c])), wall: wallSide !== 0, n: axis === 0 ? [s, 0] : [0, s] }); }`)
  && patch('if (n[0] * (mx - p[0]) + n[1] * (mz - p[1]) < 0) n = n.map((v) => -v);', `\n  ${NOTE}({ P: [p, q], E: [p, q].map((e, k) => [e[0] + n[0] * 0.08, [y0, y1][k], e[1] + n[1] * 0.08]), wall: false, n });`);
if (!now && !before) throw new Error('no rail drawing found in the mesh');
writeFileSync(tmp, source);
let M;
try { M = await import(tmp.href); } finally { rmSync(tmp); }
const { meshChunk, CHUNK } = M;

const KINDS = ['straight', 'slant', 'concave corner', 'convex corner'];
let fails = 0;
for (const job of jobs.length ? jobs : ['28,0,0', '1,0,0', '7,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), most = Math.floor(HALF / CHUNK) - 1;
  globalThis.__rails = [];
  for (let cz = -most; cz < most; cz++) for (let cx = -most; cx < most; cx++) meshChunk(F, cx, cz);
  const at = new Map();
  for (const r of globalThis.__rails) for (const k of [0, 1]) {
    const P = r.P[k], Q = r.P[1 - k], l = Math.hypot(Q[0] - P[0], Q[1] - P[1]);
    if (l < 0.05) continue;
    const key = P.map((v) => Math.round(v * 100)).join(), e = { P, u: [(Q[0] - P[0]) / l, (Q[1] - P[1]) / l], n: r.n, E: r.E[k], far: r.E[1 - k][1], wall: r.wall };
    if (!at.has(key)) at.set(key, []);
    at.get(key).push(e);
  }
  const met = Object.fromEntries(KINDS.map((k) => [k, 0])), off = { ...met }, where = [];
  let steps = 0, steep = 0;
  for (const list of at.values()) {
    const pairs = [], dot = (p, q) => p[0] * q[0] + p[1] * q[1];
    for (let a = 0; a < list.length; a++) for (let b = a + 1; b < list.length; b++) {
      const p = list[a], q = list[b], dy = Math.abs(p.E[1] - q.E[1]);
      if (dot(p.u, q.u) > 0.9) continue;   // (two sides of one edge)
      pairs.push({ p, q, dy, cost: dy * 10 + 1 + dot(p.u, q.u) });
    }
    const used = new Set();
    for (const { p, q, dy } of pairs.sort((a, b) => a.cost - b.cost)) {
      if (used.has(p) || used.has(q)) continue;
      // (more than a step apart, each ends for itself)
      if (dy > 0.41) { if (dy < 1.2) { steps++; used.add(p).add(q); } continue; }
      used.add(p).add(q);
      // (nor joined where that would tip either piece into a steep tube)
      if (dy > 0.01 && (Math.abs(p.E[1] - q.far) > 0.41 || Math.abs(q.E[1] - p.far) > 0.41)) { steep++; continue; }
      const slanted = [p, q].some((e) => Math.min(Math.abs(e.u[0]), Math.abs(e.u[1])) > 0.01);
      const kind = slanted ? 'slant' : dot(p.u, q.u) < -0.9 ? 'straight' : dot(q.u, p.n) > 0 ? 'concave corner' : 'convex corner';
      met[kind]++;
      if (Math.hypot(p.E[0] - q.E[0], p.E[1] - q.E[1], p.E[2] - q.E[2]) > 0.01) { off[kind]++; where.push(`${kind}${p.wall || q.wall ? ' (wall)' : ''} ${p.P[0]},${p.E[1].toFixed(2)},${p.P[1]}`); }
    }
  }
  const bad = Object.values(off).reduce((n, v) => n + v, 0);
  if (bad || !met.straight) fails++;
  console.log(bad ? 'FAIL' : 'PASS', `[${job}] ${globalThis.__rails.length} pieces; apart / met: ${KINDS.map((k) => `${k} ${off[k]}/${met[k]}`).join(', ')}; ${steps} ends more than a step apart, ${steep} left apart or else steep`);
  if (loud) for (const k of KINDS) console.log(where.filter((w) => w.startsWith(k)).slice(0, 4).map((w) => `     ${w}`).join('\n'));
}
console.log('FAILS', fails); process.exitCode = fails ? 1 : 0;
