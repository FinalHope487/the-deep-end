// Is all water that meets one water? node workbench/field-water-check.mjs seed,i,j ... [-v]
//   seams   places where two pieces of the drawn surface touch and are told another depth: the look of water goes by its depth
//           alone (field-scene.js), so there it would end as if cut with a knife. None are right
//   levels  open water beside open water of another level with nothing between them: a step in the surface. None are right
import { HALF, Field } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { readFileSync } from 'node:fs';

const url = new URL('./js/', import.meta.url), code = readFileSync(new URL('field-mesh.js', url), 'utf8').replaceAll("'/v1js/", `'${new URL('../js/', import.meta.url)}`).replaceAll("from './", `from '${url}`);
const { meshChunk, CHUNK } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const NEAR = 0.02;   // m, of depth
const args = process.argv.slice(2), jobs = args.filter((a) => a[0] !== '-');
let fails = 0;
for (const job of jobs.length ? jobs : ['28,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack());
  const met = new Map(), seams = [], levels = [];
  let count = 0;
  for (let cz = -HALF / CHUNK; cz < HALF / CHUNK; cz++) for (let cx = -HALF / CHUNK; cx < HALF / CHUNK; cx++) {
    const { pos, depth } = meshChunk(F, cx, cz).water;
    for (let v = 0; v < depth.length; v++) {
      const [x, y, z] = pos.subarray(v * 3, v * 3 + 3), d = depth[v];
      count++;
      const key = [x, y, z].map((q) => Math.round(q * 100)).join();
      const had = met.get(key);
      if (had === undefined) met.set(key, d); else if (Math.abs(had - d) > NEAR) seams.push(`${key} ${had.toFixed(2)}/${d.toFixed(2)}`);
    }
  }
  const tops = (x, z) => F.column(x, z).filter((s) => s.wl > s.lo + 0.02);
  for (let z = -HALF; z < HALF - 1; z++) for (let x = -HALF; x < HALF - 1; x++) for (const s of tops(x, z)) for (const [a, c] of [[1, 0], [0, 1]]) {
    const t = tops(x + a, z + c).find((q) => q.lo < s.wl && s.lo < q.wl && Math.abs(q.wl - s.wl) > 0.005);
    if (t) levels.push(`${x},${z} ${s.wl.toFixed(2)}/${t.wl.toFixed(2)}`);
  }
  for (const [what, list] of [['seams', seams], ['levels', levels]]) {
    if (list.length) fails++;
    console.log(`${list.length ? 'FAIL' : 'PASS'} [${job}] ${what}: ${list.length} of ${count}${args.includes('-v') || list.length ? ' ' + list.slice(0, args.includes('-v') ? 40 : 5).join(' | ') : ''}`);
  }
}
process.exitCode = fails ? 1 : 0;
