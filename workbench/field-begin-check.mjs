// Can every world one may be given at the title be begun, and has one some way to go before the first hall?
// (The room one begins in once stood with its walls in the middle of that hall: the world could not be made at all.)
//   node workbench/field-begin-check.mjs            all of js/field-save.js SEEDS, some at a time; 30 s. PASS / FAIL, exit 1
import { fork } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { SEEDS } from '../js/field-save.js';
import { SIZE, HALF } from '../js/field-size.js';

const self = fileURLToPath(import.meta.url), LEAST = 400, CLEAR = 12;   // m of main line in the first area; m about the hall's middle where no wall of the first room stands
if (process.argv[2] === '--one') {
  const [{ Field }, { areaPlan }] = await Promise.all([import('../js/field.js'), import('../js/field-areas.js')]), F = new Field(Number(process.argv[3]), areaPlan(0, 0)), m = F.marks[0], bad = [];
  if (!m.hall) bad.push('the first hall was not made');
  if (F.line.length < LEAST) bad.push(`only ${F.line.length} m of main line`);
  if (F.hall.tiles.some((i) => Math.hypot((i % SIZE) - HALF - m.x, Math.floor(i / SIZE) - HALF - m.z) < CLEAR)) bad.push('the first room stands in the hall');
  process.send({ bad, metres: F.line.length }, () => process.exit(0));
} else {
  const todo = [...SEEDS]; let fails = 0;
  const next = async () => { for (let s; (s = todo.shift()) !== undefined;) await new Promise((done) => { let got = null; const p = fork(self, ['--one', String(s)], { execArgv: ['--no-warnings'], silent: true }); p.on('message', (v) => { got = v; }); p.on('exit', () => { const bad = got?.bad ?? ['it could not be made']; if (bad.length) fails++; console.log(`${bad.length ? 'FAIL' : 'PASS'} [${s}] ${bad.join(', ') || `${got.metres} m`}`); done(); }); }); };
  await Promise.all(Array.from({ length: Math.min(5, Math.max(1, availableParallelism() - 1)) }, next));
  console.log(`${fails ? 'FAIL' : 'PASS'} field-start: ${SEEDS.length} worlds`); process.exitCode = fails ? 1 : 0;
}
