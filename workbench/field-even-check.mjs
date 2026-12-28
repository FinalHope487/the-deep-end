// Is the building even, or does it look like boxes? node workbench/field-even-check.mjs seed,i,j ... [-v]
//   steps   walls that go aslant but are drawn as steps of a metre from floor to ceiling, because something holds them
//   runs    pieces of straight wall of 3-5 m, of all pieces: a wall that stands out and back every few metres
//   slots   blind recesses a metre or two wide at a floor (a narrow way that leads on is none)
//   shade   floors and ceilings along a slanting wall whose shadow goes by the squares and not by the line of the wall. (Up to three
//           are right so: where a slant ends within a tile the last bit of wall does lie along the square)
// The faults of single faces are in field-face-check.mjs, waves in field-wall-check.mjs
import { readFileSync } from 'node:fs';
import { Field, SIZE, HALF } from '../js/field.js';
import { areaPlan } from '../js/field-areas.js';
import { outlines } from '../js/field-shape.js';
import { blindSlots } from '../js/field-comb.js';

const url = new URL('./js/', import.meta.url), code = readFileSync(new URL('field-mesh.js', url), 'utf8').replaceAll("'/v1js/", `'${new URL('../js/', import.meta.url)}`).replaceAll("from './", `from '${url}`);
const { meshChunk, KIND, CHUNK } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const LIMIT = { steps: 3, runs: 33, slots: 25, shade: 3 };   // %, %, number, number
const args = process.argv.slice(2), jobs = args.filter((a) => a[0] !== '-');
let fails = 0;
for (const job of jobs.length ? jobs : ['28,0,0']) {
  const [seed, i = 0, j = 0] = job.split(',').map(Number), F = Field.from(new Field(seed, areaPlan(i, j)).pack()), [X0, Z0] = [0, 0], N = SIZE * SIZE;
  const tell = (what, n, more = '') => { const ok = n <= LIMIT[what]; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'} [${job}] ${what}: ${n} (<=${LIMIT[what]}) ${more}`); };
  const tile = (q) => [(q % SIZE) - HALF + X0, Math.floor(q / SIZE) - HALF + Z0], mine = (q) => !F.foreign?.[q];
  const O = F.shape(), P = outlines(F, true);
  let all = 0; const held = [];
  const heights = new Map();
  for (let q = 0; q < N; q++) {
    if (!mine(q)) continue;
    const [x, z] = tile(q);
    for (const s of F.column(x, z)) {
      if (s.k !== 3 && s.hi - s.lo > 1.9) heights.set(s.lo, (heights.get(s.lo) ?? 0) + 1);
      const y = s.lo + 1, v = P.shift(x, z, y);
      if (Math.abs(v.x) === 0.25 && Math.abs(v.z) === 0.25) { all++; if (!O.shift(x, z, y).moved) held.push([x, +s.lo.toFixed(1), z].join()); }
    }
  }
  tell('steps', Math.round((100 * held.length) / Math.max(1, all)), `% of ${all}${args.includes('-v') ? ' ' + held.slice(0, 12).join(' ') : ''}`);
  // the plan of the rock at eye height over every floor
  let runs = 0, short = 0; const slots = [];
  for (const [lo, n] of heights) {
    if (n < 60) continue;
    const y = lo + 1.5, solid = new Uint8Array(N), here = new Uint8Array(N);
    for (let q = 0; q < N; q++) { const s = mine(q) ? F.column(...tile(q)).find((t) => t.lo < y && t.hi > y) : null; solid[q] = mine(q) && s ? 0 : 1; here[q] = s && s.k !== 3 && Math.abs(s.lo - lo) < 0.05 ? 1 : 0; }
    for (const [e, f] of [[1, SIZE], [SIZE, 1]]) for (const side of [1, -1]) for (let a = 1; a < SIZE - 1; a++) for (let b = 1, run = 0; b < SIZE; b++) {
      const q = a * e + b * f;
      if (b < SIZE - 1 && here[q] && solid[q + e * side] && mine(q + e * side)) { run++; continue; }
      if (run) { runs++; if (run > 2 && run < 6) short++; run = 0; }
    }
    for (const list of blindSlots(solid, SIZE)) if (list.length > 2 && list.every((q) => here[q])) slots.push([...tile(list[0]), +lo.toFixed(1), list.length].join());
  }
  tell('runs', Math.round((100 * short) / Math.max(1, runs)), `% of ${runs}`);
  tell('slots', slots.length, args.includes('-v') ? slots.slice(0, 20).join(' ') : '');
  const shade = [];
  const C = Math.ceil(HALF / CHUNK);
  for (let c = -C; c < C; c++) for (let a = -C; a < C; a++) {
    const { pos, kind, ao, nor } = meshChunk(F, a, c).solid;
    for (let v = 0; v < kind.length; v++) if ((kind[v] === KIND.floor || kind[v] === KIND.ceiling) && Math.abs(nor[v * 3 + 1]) > 0.99 && Math.abs(pos[v * 3] % 0.5) === 0.25 && Math.abs(pos[v * 3 + 2] % 0.5) === 0.25 && ao[v * 4] > 0 && ao[v * 4] < 16 && ao[v * 4 + 1] === 0) shade.push([...pos.slice(v * 3, v * 3 + 3)].map((n) => +n.toFixed(2)).concat(kind[v] === KIND.floor ? 'floor' : 'ceiling', ao[v * 4]).join());
  }
  tell('shade', shade.length, shade.slice(0, 8).join(' '));
}
console.log(`FAILS ${fails}`); process.exitCode = fails ? 1 : 0;
