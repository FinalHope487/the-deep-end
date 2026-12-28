// Any world, not only the ten the other checks take: can the game be played to its end in it? Pure Node.
//   node workbench/field-any-check.mjs [--count=20] [--first=0] [--jobs=4] [seed ...]
// Without seeds it draws them, always the same ones: number --first and the --count after it. For every world, in a process of
// its own (one that hangs is stopped after LIMIT and counts as a FAIL), the two areas of the main line (and one it only cuts across) are made and looked at:
//   line    it passes all four landmarks without a gap, and a body walks it from the start to the way out
//   gates   every way over a border can be reached from the start
//   traps   wherever a body can get to on foot, by a slide or up a ladder, it can get back to the line
// One PASS / FAIL line a world, exit 1 on a FAIL. About 45 s a world and job.
import { fork } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Field, SIZE, HALF } from '../js/field.js';
import { World } from '../js/field-world.js';
import { areaPlan } from '../js/field-areas.js';
import { network } from '../js/field-line.js';
import { Player } from '../js/player.js';
import { hash2 } from '../js/rng.js';

const LIMIT = 240000, FRAMES = 480;   // ms for a world; frames of 1/60 s to get from one tile of the line to the next

// the first tile of the line a body does not get to, or null
function walk(W) {
  const P = new Player(), [first, ...rest] = W.line;
  P.teleport(W, first.x + 0.5, first.z + 0.5, 0, first.y);
  for (const q of rest) {
    let n = 0;
    for (; Math.hypot(P.x - q.x - 0.5, P.z - q.z - 0.5) > 0.25 && n < FRAMES; n++) { P.yaw = Math.atan2(-(q.x + 0.5 - P.x), -(q.z + 0.5 - P.z)); P.update(W, 1 / 60, { x: 0, z: 1, run: false }); }
    if (n >= FRAMES || Math.abs(P.floorH - q.y) > 0.8) return q;
  }
  return null;
}

// what is wrong with the ways in one area
export function ways(F) {
  const { spans, tile, first, next } = network(F), M = spans.length, wrong = [];
  const at = (x, z, y) => { const i = F.at(x, z); let b = -1; for (let a = first[i]; a < first[i + 1]; a++) if (b < 0 || (y === undefined ? spans[a].lo < spans[b].lo : Math.abs(spans[a].lo - y) < Math.abs(spans[b].lo - y))) b = a; return b; };
  const spread = (from, step) => { const got = new Uint8Array(M), q = []; const add = (a) => { if (a >= 0 && !got[a]) { got[a] = 1; q.push(a); } }; from.forEach(add); for (const a of q) step(a, add); return got; };
  // (a slide takes one on from its mouth to where it lands)
  const rides = (F.slides ?? []).filter((s) => s.entry && s.land).map((s) => [at(Math.floor(s.entry.x), Math.floor(s.entry.z), s.entry.y), at(Math.floor(s.land.x), Math.floor(s.land.z), s.land.y)]);
  // (and a ladder lets one out of the pool, or down again)
  for (let a = 0; a < M; a++) { const i = tile[a], x = (i % SIZE) - HALF, z = Math.floor(i / SIZE) - HALF; for (const [X, Z, n] of F.climbs(x, z, spans[a])) rides.push([a, first[F.at(X, Z)] + n]); }
  const back = Array.from({ length: M }, () => []);
  for (let a = 0; a < M; a++) for (let d = 0; d < 4; d++) if (next[a * 4 + d] >= 0) back[next[a * 4 + d]].push(a);
  const got = spread([at(...F.start)], (a, add) => { for (let d = 0; d < 4; d++) add(next[a * 4 + d]); for (const [m, l] of rides) if (m === a) add(l); });
  const home = spread(F.line.map((p) => at(p.x, p.z, p.y)), (a, add) => { back[a].forEach(add); for (const [m, l] of rides) if (l === a) add(m); });
  const shut = F.gates.filter((g) => !got[at(g.x, g.z)]);
  if (shut.length) wrong.push(`${shut.length} of ${F.gates.length} gates shut`);
  let trap = 0, where;
  for (let a = 0; a < M; a++) if (got[a] && !home[a] && !F.foreign[tile[a]]) { trap++; where ??= [(tile[a] % SIZE) - HALF, spans[a].lo, Math.floor(tile[a] / SIZE) - HALF]; }
  if (trap) wrong.push(`${trap} m2 without a way back, at ${where}`);
  return wrong;
}

export function judge(make) {
  const W = new World(), wrong = [];
  for (const i of [0, 1]) { const F = make(i, 0); wrong.push(...ways(F).map((w) => `area ${i}: ${w}`)); W.add(F); }
  // (the line may go some way over the ground of a third area)
  for (const F of [...W.areas]) for (const p of F.line) if (!W.areaAt(p.x + F.ox, p.z + F.oz)) {
    const [i, j] = Math.abs(p.x) > Math.abs(p.z) ? [Math.sign(p.x), 0] : [0, Math.sign(p.z)];
    if (!W.get(F.area.i + i, j)) W.add(make(F.area.i + i, j));
  }
  const L = W.line, gap = L.findIndex((p, k) => k && (Math.abs(p.x - L[k - 1].x) + Math.abs(p.z - L[k - 1].z) > 1 || Math.abs(p.y - L[k - 1].y) > 0.701));
  if (W.marks.length !== 4) wrong.push(`${W.marks.length} landmarks`);
  for (const [k, m] of W.marks.entries()) if (!(m.step > (W.marks[k - 1]?.step ?? 0))) wrong.push(`the line does not go on to landmark ${m.n}`);
  if (W.marks.at(-1)?.step !== L.length - 1) wrong.push('the line does not end at the last landmark');
  if (gap >= 0) wrong.push(`a gap in the line at ${Object.values(L[gap])}`);
  else if (L.length) { const stuck = walk(W); if (stuck) wrong.push(`a body is stuck at ${Object.values(stuck)}`); }
  return { wrong, metres: L.length, exit: W.marks.at(-1)?.out ? 'stairwell' : 'door' };
}

const one = process.argv.find((a) => a.startsWith('--world='));
if (one) {
  const seed = Number(one.slice(8));
  process.send(judge((i, j) => new Field(seed, areaPlan(i, j))), () => process.exit(0));
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const opt = (name, or) => Number(process.argv.find((a) => a.startsWith(`--${name}=`))?.split('=')[1] ?? or), given = process.argv.slice(2).filter((a) => /^\d+$/.test(a)).map(Number);
  const left = given.length ? given : Array.from({ length: opt('count', 20) }, (_, k) => hash2(opt('first', 0) + k, 0, 0, 9399) >>> 0), all = left.length;
  let fails = 0, doors = 0;
  const run = () => new Promise((done) => {
    const seed = left.shift();
    if (seed === undefined) return done();
    const began = Date.now(), child = fork(fileURLToPath(import.meta.url), [`--world=${seed}`], { silent: true });
    let got = null, err = '', late = false;
    child.stderr.on('data', (d) => { err += d; }); child.on('message', (m) => { got = m; });
    const stop = setTimeout(() => { late = true; child.kill('SIGKILL'); }, LIMIT);
    child.on('close', (code) => {
      clearTimeout(stop);
      const wrong = got ? got.wrong : [late ? `not done after ${LIMIT / 1000} s` : `broke off (${code}): ${err.match(/^\w*Error.*$/m)?.[0] ?? err.slice(-300)}`];
      if (wrong.length) fails++; if (got?.exit === 'door') doors++;
      console.log(`${wrong.length ? 'FAIL' : 'PASS'} ${seed}: ${wrong.join('; ') || `${got.metres} m walked to the ${got.exit}`} (${((Date.now() - began) / 1000).toFixed(0)} s)`);
      run().then(done);
    });
  });
  await Promise.all(Array.from({ length: opt('jobs', 4) }, run));
  console.log(`FAILS ${fails} of ${all}, ${doors} with a door in place of the stairwell`);
  process.exitCode = fails ? 1 : 0;
}
