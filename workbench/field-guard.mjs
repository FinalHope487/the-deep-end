// Keeps the generated map from being changed without anybody meaning to.
// The other checks ask whether a map is a good one (one can walk it, walls are straight). Many maps are. This one asks whether it is
// still the SAME map: it makes a few areas and compares them, layer by layer and in blocks of 32 m, with workbench/field-guard.json.
//   node workbench/field-guard.mjs                     compare; one to two minutes, two processes. PASS / FAIL, exit 1.
//                                                      When nothing has changed it notes the sources as compared, so that they can be committed
//   node workbench/field-guard.mjs --accept="why"      the map is meant to change: runs the checks for a good map too, and only when they
//                                                      all pass records the new one, with the reason. For a change the user knows of
//   node workbench/field-guard.mjs --commit            for git's pre-commit: are the sources about to be committed the ones compared? At once
//   node workbench/field-guard.mjs --install           puts that into the hooks of this clone (all its worktrees)
import { execFileSync, fork, spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, mkdirSync, chmodSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const self = fileURLToPath(import.meta.url), ROOT = join(dirname(self), '..'), LOCK = 'workbench/field-guard.json';
// what decides the map and its shape in the picture; whatever these import is found from there. Light, colours and sound are not in it
const ENTRIES = ['js/field-world.js', 'js/field-murals.js', 'js/field-floats.js', 'js/field-line.js', 'workbench/js/field-mesh.js', 'workbench/js/field-art.js', 'workbench/js/field-wall-shade.js'];
// areas that between them hold a hall, slides, atria, the main line from end to end and a border. closed: one world by itself, as the checks use it.
// These are made with the first styles of open space only (js/styles/index.js), so that the ground the others stand on is watched by itself;
// 'styles': with all of them
const JOBS = [
  { areas: [[28, 0, 0], [28, 1, 0], [67, 1, 0, 'styles']], joined: true },
  { areas: [[67, 1, 0], [42, 0, -1], [28, 4, 0], [28]] },
];
const CHECKS = [['field-marks-check', '28'], ['field-seam-check', '28', '0,0'], ['field-slit-check', '28'], ['field-even-check', '28,0,0', '67,0,0'], ['field-wall-check', '28'], ['field-wall-check', '67'], ['field-check', '28'], ['field-check', '67'], ['field-slide-check', '28'], ['field-pinch-check', '28'], ['field-sign-check', '28'], ['field-again-check', '28', '67'], ['field-corner-check', '2', '13'], ['field-face-check', '28,0,0'], ['field-face-check', '7,0,0'], ['field-same-check', '28,0,0'], ['field-same-check', '7,0,0'], ['field-ceiling-check', '28,0,0'], ['field-ceiling-check', '7,0,0'], ['field-gap-check', '28,0,0'], ['field-gap-check', '7,0,0'], ['field-water-check', '28,0,0'], ['field-water-check', '1,0,0'], ['field-walk-check', '28,0,0'], ['field-walk-check', '28,1,0'], ['field-walk-check', '28,2,0'], ['field-form-check', '28', '--each'], ['field-frag-check', '28', '67']];
// asked every time, even when the map is the same: does every wall look like one face, joints and shade? Does all that comes after leave the finished ground alone?
const ALWAYS = [['field-face-check', '28,0,0', '4'], ['field-seal-check', '28,0,0']];
const BLOCK = 32, git = (...a) => execFileSync('git', a, { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });

// ---------- which files it hangs on ----------
function sources() {
  const seen = new Set(), todo = [...ENTRIES];
  while (todo.length) {
    const f = todo.pop();
    if (seen.has(f)) continue;
    seen.add(f);
    for (const [, to] of readFileSync(join(ROOT, f), 'utf8').matchAll(/^\s*(?:import|export)\b[^;'"]*?['"]([^'"]+)['"]/gm)) {
      if (to.startsWith('/v1js/')) todo.push(`js/${to.slice(6)}`); else if (to.startsWith('.')) todo.push(posix.normalize(posix.join(posix.dirname(f), to)));
    }
  }
  return [...seen].sort();
}
// as git would store them, so that line ends do not matter
const blobs = (files) => { const ids = git('hash-object', '--', ...files).trim().split(/\s+/); return Object.fromEntries(files.map((f, i) => [f, ids[i]])); };

// ---------- prints ----------
const mix = (h, v) => { h = Math.imul(h ^ (v | 0), 0x9e3779b1); return h ^ (h >>> 15); };
const number = (h, v) => mix(h, v === null || v === undefined ? 0x7ffffff1 : Number.isFinite(v) ? Math.round(v * 1000) : 0x7ffffff3);   // to the millimetre
function whole(h, v) {
  if (typeof v === 'number' || v === null || v === undefined) return number(h, v);
  if (typeof v === 'boolean') return mix(h, v ? 3 : 5);
  if (typeof v === 'string') { for (let i = 0; i < v.length; i++) h = mix(h, v.charCodeAt(i)); return mix(h, 11); }
  if (Array.isArray(v) || ArrayBuffer.isView(v)) { for (const q of v) h = whole(h, q); return mix(h, 13); }
  for (const k of Object.keys(v).sort()) if (k !== 'of') h = whole(whole(h, k), v[k]);
  return mix(h, 17);
}
// a sum for each block, so that the order in which things were put there does not matter
class Layer {
  constructor(x0, z0, w, d) { Object.assign(this, { x0, z0, w: Math.ceil(w / BLOCK), d: Math.ceil(d / BLOCK), n: 0 }); this.sum = new Uint32Array(this.w * this.d); }
  put(x, z, h) {
    const i = Math.min(this.w - 1, Math.max(0, Math.floor((x - this.x0) / BLOCK))), k = Math.min(this.d - 1, Math.max(0, Math.floor((z - this.z0) / BLOCK)));
    this.sum[k * this.w + i] += mix(mix(h, 19), 23); this.n++;
  }
  text() { return [...this.sum].map((v) => (mix(mix(v, 29), 31) >>> 16).toString(16).padStart(4, '0')).join(''); }
}
function print(F, mesh, more, x0, z0, w, d) {
  const L = {}, layer = (name) => (L[name] ??= new Layer(x0, z0, w, d)), count = { floor: 0, wet: 0, low: 0, high: 0, over: 0 }, within = (x, z) => x >= x0 && z >= z0 && x < x0 + w && z < z0 + d;
  for (let z = z0; z < z0 + d; z++) for (let x = x0; x < x0 + w; x++) {
    const at = whole(whole(7, x), z), all = F.look(x, z), solid = F.column(x, z);
    for (const s of all) {
      layer('floors').put(x, z, whole(whole(at, s.lo), s.k)); layer('ceilings').put(x, z, whole(whole(at, s.lo), s.hi));
      if (s.wl !== null && !Number.isNaN(s.wl) && s.wl > s.lo) layer('water').put(x, z, whole(at, s.wl));
    }
    for (const s of solid) layer('walked').put(x, z, whole(whole(whole(at, s.lo), s.hi), s.k));
    const stand = solid.filter((s) => s.k !== 2 && s.hi - s.lo >= 1.9);
    count.floor += stand.length; count.over += stand.length > 1 ? stand.length : 0;
    for (const s of stand) { count.wet += s.wl > s.lo ? 1 : 0; count.low += s.hi - s.lo < 3 ? 1 : 0; count.high += s.hi - s.lo > 8 ? 1 : 0; }
    if (F.mood && !(x & 3) && !(z & 3) && solid.length) layer('mood').put(x, z, whole(at, F.mood(x, z, solid[0].lo, solid[0].far ?? 255)));
  }
  for (const name of ['columns', 'windows', 'lamps', 'arches', 'slides', 'ladders', 'marks', 'gates']) for (const q of F[name] ?? []) if (within(q.x, q.z)) layer(name).put(q.x, q.z, whole(7, q));
  (F.line ?? []).forEach((p) => within(p.x, p.z) && layer('line').put(p.x, p.z, whole(7, [p.x, p.y, p.z])));
  for (const [name, list] of Object.entries(more)) for (const q of list) layer(name).put(q.x, q.z, whole(7, q));
  // the picture: every triangle by its three corners and all they carry
  for (let cz = Math.floor(z0 / mesh.CHUNK); cz * mesh.CHUNK < z0 + d; cz++) for (let cx = Math.floor(x0 / mesh.CHUNK); cx * mesh.CHUNK < x0 + w; cx++) {
    for (const [name, B] of Object.entries(mesh.meshChunk(F, cx, cz))) {
      const n = B.pos.length / 3, keys = Object.keys(B).filter((k) => k !== 'idx').sort(), v = new Int32Array(n);
      for (let i = 0; i < n; i++) { let h = 7; for (const k of keys) { const s = B[k].length / n; for (let a = i * s; a < (i + 1) * s; a++) h = number(h, B[k][a]); } v[i] = h; }
      for (let t = 0; t < B.idx.length; t += 3) layer(`drawn ${name}`).put(cx * mesh.CHUNK, cz * mesh.CHUNK, mix(mix(mix(7, v[B.idx[t]]), v[B.idx[t + 1]]), v[B.idx[t + 2]]));
    }
  }
  const share = (v) => Math.round((1000 * v) / Math.max(1, count.floor)) / 10;
  return { x0: x0 + (F.ox ?? 0), z0: z0 + (F.oz ?? 0), wide: Math.ceil(w / BLOCK), sums: { 'floor m2': count.floor, 'in water %': share(count.wet), 'ceiling under 3 m %': share(count.low), 'over 8 m %': share(count.high), 'storeys over one another %': share(count.over) },
    counts: Object.fromEntries(Object.entries(L).map(([k, l]) => [k, l.n])), layers: Object.fromEntries(Object.entries(L).map(([k, l]) => [k, l.text()])) };
}

// ---------- one process: some areas, and perhaps what they are side by side ----------
async function make({ areas, joined }) {
  const [{ Field, SIZE, HALF }, { World }, { areaPlan, PITCH }, { layMurals }, { layFloats }, { ART }, { howFar, between }, { ROUNDS, ALL }] = await Promise.all(['js/field.js', 'js/field-world.js', 'js/field-areas.js', 'js/field-murals.js', 'js/field-floats.js', 'workbench/js/field-art.js', 'js/field-size.js', 'js/styles/index.js'].map((f) => import(new URL(`../${f}`, import.meta.url))));
  const root = new URL('../', import.meta.url).href, code = readFileSync(join(ROOT, 'workbench/js/field-mesh.js'), 'utf8').replaceAll("'/v1js/", `'${root}js/`).replaceAll("from './", `from '${root}workbench/js/`);
  const mesh = await import(`data:text/javascript;base64,${Buffer.from(code).toString('base64')}`), out = {}, made = [];
  for (const [seed, i, j, styles] of areas) {
    const F = new Field(seed, i === undefined ? null : areaPlan(i, j), 0, styles ? ALL : ROUNDS[0]);
    if (!styles) made.push(F);
    // (as workbench/js/field-worker.js dresses an area)
    const more = { murals: layMurals(F, { art: ART, odd: F.area ? between(0.06, 0.8, howFar(F.ox, F.oz)) : 0.06, moved: (x, z, y) => F.shape().shift(x, z, y).moved }), floats: layFloats(F) };
    out[i === undefined ? `${seed} closed` : `${seed} area ${i},${j}${styles ? ' with all styles' : ''}`] = print(F, mesh, more, -HALF, -HALF, SIZE, SIZE);
  }
  if (joined) { const W = new World(); for (const F of made) W.add(F); out[`${areas[0][0]} border`] = print(W, mesh, {}, PITCH / 2 - 48, -HALF, 96, SIZE); }
  return out;
}

// ---------- telling the difference ----------
function compare(was, now) {
  const lines = [];
  for (const name of new Set([...Object.keys(was), ...Object.keys(now)])) {
    const a = was[name], b = now[name];
    if (!a || !b) { lines.push(`${name}: ${a ? 'no longer made' : 'new'}`); continue; }
    const got = [];
    for (const l of new Set([...Object.keys(a.layers), ...Object.keys(b.layers)])) {
      const p = a.layers[l] ?? '', q = b.layers[l] ?? '', at = [];
      for (let i = 0; i < Math.max(p.length, q.length); i += 4) if (p.slice(i, i + 4) !== q.slice(i, i + 4)) at.push(i / 4);
      if (!at.length) continue;
      const place = at.slice(0, 3).map((i) => `x ${b.x0 + (i % b.wide) * BLOCK}..${b.x0 + ((i % b.wide) + 1) * BLOCK} z ${b.z0 + Math.floor(i / b.wide) * BLOCK}..${b.z0 + (Math.floor(i / b.wide) + 1) * BLOCK}`);
      got.push(`   ${l}: ${at.length} of ${Math.max(p.length, q.length) / 4} blocks${a.counts[l] === b.counts[l] ? '' : `, ${a.counts[l] ?? 0} -> ${b.counts[l] ?? 0}`}; ${place.join(' | ')}${at.length > 3 ? ' ...' : ''}`);
    }
    for (const k of Object.keys(b.sums)) if (a.sums[k] !== b.sums[k]) got.push(`   ${k}: ${a.sums[k]} -> ${b.sums[k]}`);
    if (got.length) lines.push(`${name}`, ...got);
  }
  return lines;
}
const run = (job) => new Promise((done, fail) => {
  const p = fork(self, ['--make', JSON.stringify(job)], { execArgv: ['--no-warnings', '--max-old-space-size=6144'] });
  let got = null;
  p.on('message', (m) => { got = m; }); p.on('exit', (code) => (got ? done(got) : fail(new Error(`could not make ${JSON.stringify(job.areas)} (exit ${code})`))));
});
const check = ([c, ...a]) => new Promise((r) => { let t = ''; const p = spawn(process.execPath, ['--no-warnings', `workbench/${c}.mjs`, ...a], { cwd: ROOT, windowsHide: true }); p.stdout.on('data', (d) => { t += d; }); p.stderr.on('data', (d) => { t += d; }); p.on('exit', (v) => r([v, t])); });
async function goodMap() {
  let n = 0, bad = 0;
  const next = async () => {
    while (n < CHECKS.length) {
      const [c, ...a] = CHECKS[n++];
      const [code, text] = await check([c, ...a]);
      console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${c} ${a.join(' ')}`);
      if (code !== 0) { bad++; console.log(text.split('\n').filter((l) => /FAIL|Error/.test(l)).slice(0, 5).join('\n')); }
    }
  };
  await Promise.all([next(), next()]);
  return !bad;
}

// ---------- git ----------
const HOW = `compare first:  node workbench/field-guard.mjs   (one to two minutes; passes when the map is the same)
If the map is MEANT to change and the user knows of it:  node workbench/field-guard.mjs --accept="why"
Then stage ${LOCK} as well.`;
function commit() {
  try { execFileSync(process.execPath, [join(ROOT, 'workbench/field-bounds.mjs')], { cwd: ROOT, encoding: 'utf8' }); } catch (err) { console.error(`COMMIT STOPPED: a part of the endless world reaches into another (docs/project-rules.md, 模組邊界). Part it otherwise; do not loosen the check.\n${err.stdout || err}`); return 1; }
  let lock;
  try { lock = JSON.parse(git('show', `:${LOCK}`)); } catch { return 0; }   // a branch without it
  const staged = Object.fromEntries(git('ls-files', '-s').split('\n').filter(Boolean).map((l) => { const [head, f] = l.split('\t'); return [f, head.split(' ')[1]]; }));
  const off = Object.keys(lock.sources).filter((f) => staged[f] !== lock.sources[f]);
  if (!off.length) return 0;
  console.error(`COMMIT STOPPED: ${off.join(', ')} decide${off.length > 1 ? '' : 's'} the map, and what is staged has not been compared with it.\n${HOW}`);
  return 1;
}
function install() {
  const dir = join(git('rev-parse', '--path-format=absolute', '--git-common-dir').trim(), 'hooks'), line = '[ ! -f workbench/field-guard.mjs ] || node workbench/field-guard.mjs --commit || exit 1   # field-guard';
  mkdirSync(dir, { recursive: true });
  for (const name of ['pre-commit', 'pre-merge-commit']) {
    const f = join(dir, name), was = existsSync(f) ? readFileSync(f, 'utf8') : '#!/bin/sh\n';
    if (was.includes('# field-guard')) continue;
    const l = was.split('\n'), n = l.findIndex((q) => !q.startsWith('#'));   // before whatever else it does, which may end it early; after its heading, by which its own installer knows it
    l.splice(n, 0, line); writeFileSync(f, l.join('\n')); chmodSync(f, 0o755); console.log(`${name}: put in`);
  }
  return 0;
}

const arg = process.argv.slice(2), accept = arg.find((a) => a.startsWith('--accept'));
if (arg[0] === '--make') { const got = await make(JSON.parse(arg[1])); process.send(got, () => process.exit(0)); } else if (arg.includes('--commit')) process.exitCode = commit();
else if (arg.includes('--install')) process.exitCode = install();
else {
  const why = accept?.split('=').slice(1).join('=').trim(), t = Date.now(), files = sources(), ids = blobs(files);
  if (accept && (why ?? '').length < 8) { console.log('say why the map is to change: --accept="..."'); process.exit(2); }
  install();   // (another installer may have written the hook anew)
  const lock = existsSync(join(ROOT, LOCK)) ? JSON.parse(readFileSync(join(ROOT, LOCK), 'utf8')) : { accepted: [], node: process.version, sources: {}, prints: {} };
  const inTurn = async () => { const got = []; for (const c of ALWAYS) got.push(await check(c)); return got; };
  const [made, even] = await Promise.all([Promise.all(JOBS.map(run)), inTurn()]);
  even.forEach(([code, text], n) => { console.log(`${code === 0 ? 'PASS' : 'FAIL'} ${ALWAYS[n].join(' ')}`); if (code !== 0) console.log(text.split('\n').filter((l) => /FAIL|Error|^ {3}/.test(l)).slice(0, 8).join('\n')); });
  if (even.some(([code]) => code !== 0)) process.exit(1);
  const now = Object.assign({}, ...made), lines = compare(lock.prints, now), same = !lines.length;
  if (JSON.stringify(blobs(files)) !== JSON.stringify(ids)) { console.log('FAIL the sources changed while it ran: run it again'); process.exit(1); }
  const save = () => writeFileSync(join(ROOT, LOCK), `${JSON.stringify({ ...lock, sources: ids }, null, 1)}\n`);
  console.log(`${same ? 'PASS the map is the same' : 'the map has CHANGED'}: ${Object.keys(now).length} places, ${files.length} sources, ${((Date.now() - t) / 1000).toFixed(0)} s`);
  if (!same) console.log(lines.join('\n'));
  if (same) { if (JSON.stringify(lock.sources) !== JSON.stringify(ids)) { save(); console.log(`noted as compared: stage ${LOCK} with the change`); } } else if (!accept) {
    if (lock.node !== process.version) console.log(`(recorded with node ${lock.node}, this is ${process.version}: that alone can move a last digit)`);
    console.log(`FAIL. Not meant? Undo it. Meant, and the user knows of it, and you have looked at the places above:\n  node workbench/field-guard.mjs --accept="why"`); process.exitCode = 1;
  } else if (await goodMap()) {
    lock.accepted.push({ on: new Date().toISOString().slice(0, 10), why, changed: lines.filter((l) => !l.startsWith(' ')) }); lock.node = process.version; lock.prints = now;
    save(); console.log(`recorded. Stage ${LOCK} with the change`);
  } else { console.log('FAIL not recorded: the new map breaks a rule'); process.exitCode = 1; }
}
