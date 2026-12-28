// Is there one ground only? At points all over the map the floors and ceilings that are drawn (field-mesh.js) are held against those the
// body walks on (field-walk.js): the same floor, and room to stand under what is drawn over it. Both read the finished shape of the ground (js/field-shape.js), so they have to be the same everywhere.
//   node workbench/field-same-check.mjs [seed,i,j ...] [-v]     PASS / FAIL, exit 1
import { readFileSync } from 'node:fs';
import { Field, BODY } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { HALF } from '../js/field-size.js';

const root = new URL('../', import.meta.url).href, load = (name) => import('data:text/javascript;base64,' + Buffer.from(readFileSync(new URL(`js/${name}`, import.meta.url), 'utf8').replaceAll("'/v1js/", `'${root}js/`).replaceAll("from './", `from '${root}workbench/js/`)).toString('base64'));
const { meshChunk, CHUNK, KIND } = await load('field-mesh.js'), { groundOf } = await load('field-walk.js');
const args = process.argv.slice(2), jobs = args.filter((q) => q[0] !== '-'), loud = args.includes('-v');
// points in a tile, well off its edges and closer together towards its corners, where shapes are rounded
const AT = [0.03, 0.12, 0.31, 0.52, 0.71, 0.89, 0.97], NEAR = 0.03, side = (a, b, x, z) => ((b[0] - a[0]) * (z - a[1]) - (b[1] - a[1]) * (x - a[0])) / Math.hypot(b[0] - a[0], b[1] - a[1]);   // (how far off the line a-b)

for (const job of jobs.length ? jobs : ['28,0,0', '7,0,0', '1,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), G = groundOf(F), most = Math.floor(HALF / CHUNK) - 1;
  const flats = new Map();   // the level pieces over each tile: [up, height, points]
  for (let cz = -most; cz < most; cz++) for (let cx = -most; cx < most; cx++) {
    const { solid: B } = meshChunk(F, cx, cz);
    for (let t = 0; t < B.idx.length; t += 3) {
      const at = [B.idx[t], B.idx[t + 1], B.idx[t + 2]], k = Math.round(B.kind[at[0]]), n = B.nor[at[0] * 3 + 1];
      if ((k !== KIND.floor && k !== KIND.ceiling) || Math.abs(n) < 0.5) continue;
      const p = at.map((a) => [B.pos[a * 3], B.pos[a * 3 + 2], B.pos[a * 3 + 1]]), lo = [0, 1].map((q) => Math.floor(Math.min(...p.map((v) => v[q])))), hi = [0, 1].map((q) => Math.floor(Math.max(...p.map((v) => v[q]))));
      for (let z = lo[1]; z <= hi[1]; z++) for (let x = lo[0]; x <= hi[0]; x++) { const key = `${x},${z}`; (flats.get(key) ?? flats.set(key, []).get(key)).push([n > 0, p]); }
    }
  }
  const bad = { floor: [], ceiling: [] };
  let asked = 0;
  for (let z = -most * CHUNK + 1; z < most * CHUNK - 1; z++) for (let x = -most * CHUNK + 1; x < most * CHUNK - 1; x++) {
    const list = flats.get(`${x},${z}`) ?? [];
    // (steps, their undersides, slides and what only shows through glass have shapes of their own)
    if ([-1, 0, 1].some((c) => [-1, 0, 1].some((a) => F.look(x + a, z + c).some((s) => s.k === 3 || s.k === 2 || s.ghost || s.dive)))) continue;
    for (const v of AT) for (const u of AT) {
      const X = x + u, Z = z + v;
      const over = (up) => list.filter(([n, p]) => {
        if (n !== up) return false;
        const d = [side(p[0], p[1], X, Z), side(p[1], p[2], X, Z), side(p[2], p[0], X, Z)];
        return d.every((q) => q > -0.0005) || d.every((q) => q < 0.0005);
      }).map(([, p]) => p[0][2]);
      const floors = over(true), ceilings = over(false);
      for (const s of G.spansAt(X, Z)) {
        asked++;
        if (!floors.some((y) => Math.abs(y - s.lo) < NEAR)) bad.floor.push([X, s.lo, Z]);
        // (the body asks of a ceiling only whether it can stand under it)
        const top = Math.min(...ceilings.filter((y) => y > s.lo + NEAR));
        if (top === Infinity || (top - s.lo >= BODY - NEAR) !== (s.hi - s.lo >= BODY - NEAR)) bad.ceiling.push([X, s.hi, Z]);
      }
    }
  }
  console.log(`[${job}] ${asked} points`);
  if (!asked) { process.exitCode = 1; console.log('     FAIL nothing to check'); }
  for (const [sort, l] of Object.entries(bad)) {
    const places = [...new Map(l.map((p) => [p.map(Math.round).join(), p])).values()];
    if (places.length) process.exitCode = 1;
    console.log(`     ${places.length ? 'FAIL' : 'PASS'} ${sort}: ${l.length} points in ${places.length} places where one stands on what is not drawn`);
    for (const p of places.slice(0, loud ? 30 : 4)) console.log(`       ${p.map((v) => v.toFixed(2)).join(', ')}`);
  }
}
