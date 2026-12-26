// Where a flight's rail on the wall meets the steel railing beyond the wall's end, the two top tubes are one: same point, same height.
//   node workbench/field-rail-check.mjs [seed,i,j ...] [-v]     PASS / FAIL, exit 1
// Every handrail the mesh draws is noted as it is drawn; pairs of one of each kind that follow one another along a side are compared.
import { readFileSync, writeFileSync, rmSync } from 'node:fs';
import { Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { HALF } from '../js/field-size.js';

const own = new URL('./js/field-mesh.js', import.meta.url), tmp = new URL(`./js/.rail-${process.pid}.mjs`, import.meta.url);
const HEAD_LINE = /function handrail\(([^)]*)\) \{/;
const source = readFileSync(own, 'utf8');
if (!HEAD_LINE.test(source)) throw new Error('handrail() not found');
writeFileSync(tmp, source.replaceAll("'/v1js/", "'../../js/").replace(HEAD_LINE, (all) => `${all}\n  (globalThis.__rails ??= []).push({ axis, c, a, y0, y1, wall: wallSide !== 0 });`));
let M;
try { M = await import(tmp.href); } finally { rmSync(tmp); }
const { meshChunk, CHUNK } = M;

const args = process.argv.slice(2), jobs = args.filter((q) => q[0] !== '-'), loud = args.includes('-v');
let fails = 0;
for (const job of jobs.length ? jobs : ['28,0,0', '1,0,0', '7,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), most = Math.floor(HALF / CHUNK) - 1;
  globalThis.__rails = [];
  for (let cz = -most; cz < most; cz++) for (let cx = -most; cx < most; cx++) meshChunk(F, cx, cz);
  const at = new Map();
  for (const r of globalThis.__rails) if (!r.wall) for (const [along, y] of [[r.a, r.y0], [r.a + 1, r.y1]]) { const k = `${r.axis},${along},${Math.round(r.c)}`; if (!at.has(k)) at.set(k, []); at.get(k).push({ r, y }); }
  let met = 0; const off = [];
  for (const w of globalThis.__rails) if (w.wall) for (const [along, y, side] of [[w.a, w.y0, -1], [w.a + 1, w.y1, 1]]) {
    // the steel rail that goes on from this end, on this side of the line and on this storey
    for (const { r, y: sy } of at.get(`${w.axis},${along},${Math.round(w.c)}`) ?? []) {
      if (r.a !== w.a + side || Math.abs(r.c - w.c) > 0.05 || Math.abs(sy - y) > 1) continue;
      met++;
      if (Math.abs(r.c - w.c) > 0.01 || Math.abs(sy - y) > 0.01) off.push({ x: w.axis ? along : w.c, z: w.axis ? w.c : along, wall: y, steel: sy, apart: Math.abs(r.c - w.c) });
    }
  }
  const high = off.filter((q) => Math.abs(q.wall - q.steel) > 0.01).length;
  if (off.length || !met) fails++;
  console.log(off.length || !met ? 'FAIL' : 'PASS', `[${job}] ${met} places where a rail on the wall goes on as a steel one, ${off.length} do not meet (${high} by height)`);
  if (loud) console.log(off.filter((q) => Math.abs(q.wall - q.steel) > 0.01).slice(0, 12).map((q) => `     x ${q.x.toFixed(2)} z ${q.z.toFixed(2)} wall ${q.wall.toFixed(2)} steel ${q.steel.toFixed(2)}`).join('\n'));
}
console.log('FAILS', fails); process.exitCode = fails ? 1 : 0;
