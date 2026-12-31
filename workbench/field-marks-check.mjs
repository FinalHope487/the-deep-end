// Five-hall + exit main-line check across areas (0,0)..(4,0). Pure Node, no browser.
// Usage: node workbench/field-marks-check.mjs [seed ...]   default 28 42 7; one child process per seed (max 3 in parallel)
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Field } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan, ROUTE, MARK_COUNT, HALL_COUNT, EXIT_MARK, sideTo } from '../js/field-areas.js';

const SEEDS = [28, 42, 7], PARALLEL = 3;
const UP = 0.451, DOWN = 0.701, HEAD = 1.9 - 1e-4, MIN_DIST = 300;
const AREAS = [...new Set(ROUTE.map((r) => r.area.join()))].map((s) => s.split(',').map(Number));

function runSeed(seed) {
  const lines = [], say = (ok, name, text) => lines.push(`${ok === null ? 'INFO' : ok ? 'PASS' : 'FAIL'} [${seed}] ${name}: ${text}`);
  const t0 = Date.now();
  const areas = AREAS.map(([i, j]) => Field.from(structuredClone(new Field(seed, areaPlan(i, j)).pack())));

  // 1. Each area loaded alone: own marks found by n (not by array index)
  const soloBad = [];
  for (const A of areas) {
    const W1 = new World();
    W1.add(A);
    const want = ROUTE.filter((r) => r.area[0] === A.area.i && r.area[1] === A.area.j).map((r) => r.n);
    const got = W1.marks.map((m) => m.n);
    if (String(got) !== String(want)) soloBad.push(`(${A.area.i},${A.area.j}) got [${got}] want [${want}]`);
    for (const n of want) {
      const m = W1.marks.find((q) => q.n === n);
      if (!m || !Number.isFinite(m.x) || !Number.isFinite(m.z) || !Number.isFinite(m.y) || !m.at) soloBad.push(`(${A.area.i},${A.area.j}) missing mark ${n}`);
      else if (W1.areaAt(m.x, m.z) !== A) soloBad.push(`(${A.area.i},${A.area.j}) mark ${n} at (${m.x},${m.z}) outside own area`);
      for (const r of ROUTE) {
        const s = sideTo(A.area.i, A.area.j, r.n);
        const expect = r.area[0] === A.area.i && r.area[1] === A.area.j ? null : [Math.sign(r.area[0] - A.area.i), Math.sign(r.area[1] - A.area.j)];
        if (String(s) !== String(expect)) soloBad.push(`sideTo(${A.area.i},${A.area.j},${r.n})=${JSON.stringify(s)} want ${JSON.stringify(expect)}`);
      }
    }
  }
  say(!soloBad.length, 'solo load by n', soloBad.length ? soloBad.slice(0, 4).join(' / ') : `all ${areas.length} areas resolve their own marks by n`);

  // 2. Full 5-area world: all 6 marks in their expected areas and kinds
  const W = new World();
  for (const A of areas) W.add(A);
  const placeBad = [];
  if (W.marks.length !== MARK_COUNT) placeBad.push(`count ${W.marks.length} !== ${MARK_COUNT}`);
  for (const r of ROUTE) {
    const m = W.marks.find((q) => q.n === r.n), expect = W.get(...r.area);
    if (!m) { placeBad.push(`missing n=${r.n}`); continue; }
    if (m.of !== expect || W.areaAt(m.x, m.z) !== expect) placeBad.push(`n=${r.n} in (${m.of?.area.i},${m.of?.area.j}) want (${r.area})`);
    const cols = W.columns.filter((c) => c.of === expect && Math.hypot(c.x - m.x, c.z - m.z) < 6 && ['core', 'hung', 'mark'].includes(c.kind));
    if (r.kind === 'core' && !cols.some((c) => c.kind === 'core')) placeBad.push('n=0 missing core');
    if (r.kind === 'funnel' && !cols.some((c) => c.kind === 'hung')) placeBad.push('n=1 missing funnel');
    if (r.kind === 'empty' && cols.length) placeBad.push(`n=${r.n} empty shaft has ${cols.length} mark columns`);
    if (r.kind === 'ring' && (!m.ring?.length || !cols.some((c) => c.kind === 'mark'))) placeBad.push(`n=${r.n} missing ring`);
    if (r.kind === 'exit' && !m.out && !cols.some((c) => c.gate)) placeBad.push(`n=${r.n} missing exit`);
  }
  say(!placeBad.length, 'marks placement', placeBad.length ? placeBad.slice(0, 4).join(' / ') : `${W.marks.length} marks in areas ${ROUTE.map((r) => `${r.n}@(${r.area})`).join(', ')}`);

  // 3. Adjacent hall straight-line distances >= 300 m, z-staggering, and 4->5 in opposite corners
  const distBad = [], dists = [];
  for (let n = 0; n + 1 < HALL_COUNT; n++) {
    const a = W.marks.find((q) => q.n === n), b = W.marks.find((q) => q.n === n + 1);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    dists.push(`${n}->${n + 1}: ${d.toFixed(1)}m (z ${a.z}/${b.z})`);
    if (d < MIN_DIST) distBad.push(`${n}->${n + 1} is ${d.toFixed(1)} m (<${MIN_DIST})`);
    if (Math.sign(a.z) === 0 || Math.sign(b.z) === 0 || Math.sign(a.z) !== -Math.sign(b.z)) distBad.push(`${n}->${n + 1} z not staggered (${a.z}, ${b.z})`);
  }
  {
    const a = W.marks.find((q) => q.n === HALL_COUNT - 1), b = W.marks.find((q) => q.n === EXIT_MARK);
    const d = Math.hypot(b.x - a.x, b.z - a.z);
    dists.push(`${HALL_COUNT - 1}->${EXIT_MARK}: ${d.toFixed(1)}m`);
    if (Math.sign(a.x - a.of.ox) === Math.sign(b.x - b.of.ox) || Math.sign(a.z) === Math.sign(b.z)) distBad.push(`${HALL_COUNT - 1}->${EXIT_MARK} not in opposite corners`);
  }
  say(null, 'distances', dists.join(' | '));
  say(!distBad.length, 'hall distances >= 300m', distBad.length ? distBad.join(' / ') : `all adjacent halls >= ${MIN_DIST} m and z-staggered`);

  // 4. Main line continuity from start to exit across all 4 area seams
  const lineBad = [], L = W.line, seams = new Set();
  const exit = W.marks.find((q) => q.n === EXIT_MARK);
  if (!L.length) lineBad.push('empty line');
  else {
    if (L[0].x !== W.start[0] || L[0].z !== W.start[1]) lineBad.push(`start mismatch (${L[0].x},${L[0].z}) vs (${W.start})`);
    if (L.at(-1).x !== exit.at[0] || L.at(-1).z !== exit.at[2] || Math.abs(L.at(-1).y - exit.at[1]) > 0.05) lineBad.push(`end mismatch (${L.at(-1).x},${L.at(-1).y},${L.at(-1).z}) vs (${exit.at})`);
    let prevStep = -1;
    for (const r of ROUTE) {
      const m = W.marks.find((q) => q.n === r.n);
      if (m.step <= prevStep || m.step >= L.length) lineBad.push(`mark ${r.n} step ${m.step} out of order (prev ${prevStep})`);
      prevStep = m.step;
    }
    const spanOf = (p) => W.column(p.x, p.z).find((s) => Math.abs(s.lo - p.y) < 0.05);
    for (let k = 0; k < L.length; k++) {
      const p = L[k], sp = spanOf(p);
      if (!sp) { lineBad.push(`step ${k} (${p.x},${p.y},${p.z}) no span`); break; }
      if (W.blockedBy(p.x + 0.5, p.z + 0.5, p.y)) { lineBad.push(`step ${k} (${p.x},${p.y},${p.z}) blocked`); break; }
      if (k > 0) {
        const q = L[k - 1], sq = spanOf(q), md = Math.abs(p.x - q.x) + Math.abs(p.z - q.z), dy = p.y - q.y;
        const aq = W.areaAt(q.x, q.z), ap = W.areaAt(p.x, p.z);
        if (aq && ap && aq !== ap) seams.add(`${aq.area.i}->${ap.area.i}`);
        if (md !== 1) { lineBad.push(`step ${k} gap ${md} from (${q.x},${q.z}) to (${p.x},${p.z})`); break; }
        if (dy > UP || -dy > DOWN) { lineBad.push(`step ${k} drop ${dy.toFixed(2)} m at (${p.x},${p.z})`); break; }
        if (sq && Math.min(sp.hi, sq.hi) - Math.max(sp.lo, sq.lo) < HEAD) { lineBad.push(`step ${k} low headroom at (${p.x},${p.z})`); break; }
      }
    }
    for (let i = 0; i < areas.length - 1; i++) if (!seams.has(`${i}->${i + 1}`)) lineBad.push(`missing seam ${i}->${i + 1}`);
  }
  say(!lineBad.length, 'line continuity', lineBad.length ? lineBad.slice(0, 4).join(' / ') : `${L.length} m contiguous across seams [${[...seams].join(', ')}]`);

  // 5. Drop and reload earlier areas: marks stay keyed by n with no duplicates or loss
  const dropBad = [], origLen = W.line.length;
  for (const A of areas.slice(0, 3)) W.drop(A);
  if (String(W.marks.map((m) => m.n)) !== '3,4,5') dropBad.push(`after drop got [${W.marks.map((m) => m.n)}]`);
  if (!W.marks.find((m) => m.n === EXIT_MARK)) dropBad.push('exit not found after drop');
  for (const A of [areas[2], areas[0], areas[1]]) W.add(A);
  if (String(W.marks.map((m) => m.n)) !== '0,1,2,3,4,5' || W.line.length !== origLen) dropBad.push(`after reload got [${W.marks.map((m) => m.n)}] len ${W.line.length} vs ${origLen}`);
  say(!dropBad.length, 'drop and reload', dropBad.length ? dropBad.join(' / ') : 'marks and line restored identically');

  lines.push(`INFO [${seed}] time: ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  return { lines };
}

const argv = process.argv.slice(2);
if (argv[0] === '--child') {
  const out = runSeed(Number(argv[1]));
  process.send(out, () => process.disconnect());
} else {
  const t0 = Date.now(), given = argv.filter((a) => /^\d+$/.test(a)).map(Number), seeds = given.length ? given : SEEDS;
  const self = fileURLToPath(import.meta.url), results = [];
  const run = (seed) => new Promise((done) => {
    const child = fork(self, ['--child', String(seed)], { execArgv: ['--max-old-space-size=4096'] });
    let got = null;
    child.on('message', (m) => { got = m; });
    child.on('exit', (code) => done(got ?? { lines: [`FAIL [${seed}] child exited ${code}`] }));
  });
  let next = 0, shown = 0;
  const worker = async () => {
    while (next < seeds.length) {
      const n = next++;
      results[n] = await run(seeds[n]);
      for (; results[shown]; shown++) console.log(results[shown].lines.join('\n'));
    }
  };
  await Promise.all(Array.from({ length: Math.min(PARALLEL, seeds.length) }, worker));
  const failed = results.flatMap((r) => r.lines).filter((l) => l.startsWith('FAIL')).length;
  console.log(`${failed ? 'FAIL' : 'PASS'}: ${failed} failed lines, ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  process.exitCode = failed ? 1 : 0;
}
