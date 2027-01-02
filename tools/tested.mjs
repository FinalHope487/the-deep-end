// What has been tested, and what has changed since: a table, kept in tools/tested.json. A test is run again only when something it hangs on has changed.
//   node tools/tested.mjs                    the table: every test, when it last ran, how it went, and what has changed since (nothing is run)
//   node tools/tested.mjs scopes             by part of the code: when it was last changed, which tests hang on it, how those stand
//   node tools/tested.mjs run [word ...]     runs those that are due: never run, failed, or something they hang on has changed. word: only tests whose name has it
//        --all: also those that are not due      --jobs=6: so many side by side      --first: stop at the first failure
//   node tools/tested.mjs due [word ...]     exit 1 if any of them is due or failed (for a hook, or before a push)
// What a test hangs on is found from its own text: every file it names or imports, and what those name and import (a comment is no change).
// When the map is compared and found the same (workbench/field-guard.mjs), its tests hold without being run: `kept` says when that was found.
// To add a test: put it into TESTS. A test nobody can run without a screen or a phone does not belong here.
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, statSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), TABLE = join(ROOT, 'tools/tested.json');
const field = (...list) => list.flatMap(([name, ...runs]) => runs.map((a) => ({ id: `${name} ${a}`.trim(), group: 'map', from: [`workbench/${name}.mjs`], cmd: ['--no-warnings', `workbench/${name}.mjs`, ...a.split(' ').filter(Boolean)] })));
const pure = (...names) => names.map((name) => ({ id: name, group: 'field', from: [`workbench/${name}.mjs`], cmd: ['--no-warnings', `workbench/${name}.mjs`] }));
export const TESTS = [
  // is it a good map? (workbench/field-guard.mjs --accept wants all of these)
  ...field(['field-marks-check', '28'], ['field-seam-check', '28 0,0'], ['field-slit-check', '28'], ['field-even-check', '28,0,0', '67,0,0'], ['field-wall-check', '28', '67'], ['field-check', '28', '67'], ['field-slide-check', '28'], ['field-pinch-check', '28'],
    ['field-sign-check', '28'], ['field-again-check', '28', '67'], ['field-corner-check', '2 13'], ['field-face-check', '28,0,0 4', '7,0,0'], ['field-same-check', '28,0,0', '7,0,0'], ['field-ceiling-check', '28,0,0', '7,0,0'], ['field-gap-check', '28,0,0', '7,0,0'],
    ['field-water-check', '28,0,0', '1,0,0'], ['field-walk-check', '28,0,0', '28,1,0', '28,2,0', '28,3,0', '28,4,0'], ['field-form-check', '28 --each'], ['field-frag-check', '28 67'], ['field-seal-check', '28,0,0'], ['field-begin-check', '']),
  ...pure('field-bounds', 'field-arrive-check', 'field-dread-check', 'field-props-check', 'field-tune-check', 'field-figure-check', 'field-exit-check', 'field-sound-check', 'field-body-check', 'field-rounds-check', 'field-words-check', 'field-save-check', 'field-lang-check', 'field-start-check', 'field-pace-check', 'field-card-check', 'field-lookout-check', 'field-rail-check', 'field-space-check'),
  ...['world', 'chunks', 'save', 'player', 'build'].map((n) => ({ id: `unit ${n}`, group: 'old', from: [`tests/unit/${n}.test.mjs`], cmd: ['--test', `tests/unit/${n}.test.mjs`] })),
].filter((t) => t.from.every((f) => existsSync(join(ROOT, f))));

// ---------- what hangs on what ----------
const NAMED = /(['"`])((?:\.{1,2}\/|\/|[\w-]+\/)?[\w./-]+\.(?:m?js|json|html|svg))\1/g, text = new Map(), asks = new Map(), sums = new Map();
const isFile = (f) => { const p = join(ROOT, f); return existsSync(p) && statSync(p).isFile(); };
// without its comment lines and blank ones: what is said about the code is not the code (but for the stage a file says it is of, which is looked at)
const read = (f) => { if (!text.has(f)) { const t = readFileSync(join(ROOT, f), 'utf8').replace(/\r\n/g, '\n'); text.set(f, /\.m?js$/.test(f) ? t.split('\n').filter((l) => l.trim() && (!/^\s*\/\//.test(l) || l.startsWith('// STAGE'))).join('\n') : t); } return text.get(f); };
const sum = (f) => { if (!sums.has(f)) sums.set(f, createHash('sha1').update(read(f)).digest('hex').slice(0, 10)); return sums.get(f); };
const place = (from, to) => [to.startsWith('/v1js/') ? `js/${to.slice(6)}` : to.startsWith('/') ? `workbench${to}` : posix.normalize(posix.join(posix.dirname(from), to)), posix.normalize(to), `workbench/${to}`].find((f) => !f.startsWith('..') && !f.startsWith('/') && isFile(f));
const next = (f) => { if (!asks.has(f)) asks.set(f, /\.(m?js|html)$/.test(f) ? [...new Set([...read(f).matchAll(NAMED)].map((m) => place(f, m[2])).filter((q) => q && q !== 'tools/tested.json' && q !== f))] : []); return asks.get(f); };
export function filesOf(t) { const seen = new Set(), todo = [...t.from]; while (todo.length) { const f = todo.pop(); if (!seen.has(f)) { seen.add(f); todo.push(...next(f)); } } return [...seen].sort(); }
const whole = (files) => createHash('sha1').update(files.map((f) => `${f} ${sum(f)}`).join('\n')).digest('hex').slice(0, 12);

// ---------- the table ----------
const SCOPES = [['地形', (f, s) => s === 1 || s === 2], ['擺設（燈、牌、壁畫、漂浮物）', (f, s) => s === 3], ['畫面與聲音', (f, s) => s === 4], ['組裝（遊戲本體）', (f, s) => s === 5 || f === 'workbench/field.html'], ['共用數字（大小、材質表）', (f, s) => s === 0], ['原版遊戲', (f) => f.startsWith('js/')], ['檢查本身', (f) => /check|guard|bounds|^tests\//.test(f)], ['其他', () => true]];
const stageOf = (f) => Number(/^\/\/ STAGE (\d)/.exec(readFileSync(join(ROOT, f), 'utf8'))?.[1] ?? NaN), scopeOf = (f) => SCOPES.find(([, is]) => is(f, stageOf(f)))[0];
const load = () => { try { return JSON.parse(readFileSync(TABLE, 'utf8')); } catch { return { files: {}, tests: {} }; } };
const stamp = () => new Date().toISOString().slice(0, 23).replace('T', ' ');
// when each file was first seen to be as it is now
function look(table) { const all = [...new Set(TESTS.flatMap(filesOf))].sort(), files = {}; for (const f of all) { const was = table.files[f]; files[f] = was?.sum === sum(f) ? was : { sum: sum(f), since: stamp() }; } table.files = files; return table; }
const save = (table) => writeFileSync(TABLE, `{\n "files": {\n${Object.entries(table.files).map(([f, v]) => `  ${JSON.stringify(f)}: ${JSON.stringify(v)}`).join(',\n')}\n },\n "tests": {\n${Object.entries(table.tests).sort().map(([f, v]) => `  ${JSON.stringify(f)}: ${JSON.stringify(v)}`).join(',\n')}\n }\n}\n`);
export function stateOf(t, table) {
  const files = filesOf(t), had = table.tests[t.id];
  if (!had) return { state: 'never', why: [] };
  if (had.of !== whole(files)) return { state: 'due', why: files.filter((f) => (table.files[f]?.since ?? '') >= had.at), had };
  return { state: had.ok ? 'ok' : 'failed', why: [], had };
}
const SAY = { ok: '通過', failed: '沒過', due: '要重跑', never: '沒跑過' };

function runOne(t) {
  return new Promise((done) => { let out = ''; const from = Date.now(), p = spawn(process.execPath, t.cmd, { cwd: ROOT, windowsHide: true }); for (const s of [p.stdout, p.stderr]) s.on('data', (d) => { out += d; }); p.on('exit', (code) => done({ ok: code === 0, s: Math.round((Date.now() - from) / 1000), out })); });
}
// -> how many failed. Only what is due, unless all; the table is written after every one, so that what is broken off is not lost
export async function runDue({ tests = TESTS, all = false, jobs = 6, first = false, say = console.log } = {}) {
  const table = look(load()), todo = tests.filter((t) => all || stateOf(t, table).state !== 'ok').sort((a, b) => (table.tests[b.id]?.s ?? 60) - (table.tests[a.id]?.s ?? 60)), failed = [];
  say(`${todo.length} of ${tests.length} are due`); save(table);
  const from = Date.now();
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, async () => {
    while (todo.length && !(first && failed.length)) {
      const t = todo.shift(), of = whole(filesOf(t)), at = stamp(), got = await runOne(t), bad = got.out.split('\n').filter((l) => /FAIL|Error|not ok/.test(l)).slice(0, 4).map((l) => l.trim().slice(0, 200));
      table.tests[t.id] = { ok: got.ok, at, s: got.s, of, ...(got.ok ? {} : { said: bad }) };
      if (!got.ok) failed.push(t.id);
      save(table); say(`${got.ok ? 'PASS' : 'FAIL'} ${t.id}  ${got.s} s${bad.length && !got.ok ? `\n   ${bad.join('\n   ')}` : ''}`);
    }
  }));
  say(`${failed.length ? 'FAIL' : 'PASS'} ${failed.length} failed, ${((Date.now() - from) / 1000).toFixed(0)} s`);
  return failed.length;
}

// workbench/field-guard.mjs has found these areas ('seed,i,j') to be the same to the last number: what has passed about them holds, if nothing but the
// map's own files has changed. Of other worlds that says nothing, so a test that looks at any other, or does not say at which, stays due
export function stillGood(sources, areas) {
  const table = look(load()), own = new Set(sources); let n = 0;
  for (const t of TESTS.filter((q) => q.group === 'map' && /,/.test(q.id) && q.id.split(' ').slice(1).every((a) => !/[,\d]{2}/.test(a) || areas.includes(a)))) { const { state, why, had } = stateOf(t, table); if (state === 'due' && had.ok && why.length && why.every((f) => own.has(f))) { table.tests[t.id] = { ...had, of: whole(filesOf(t)), kept: stamp() }; n++; } }
  save(table);
  return n;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === join(process.argv[1])) {
  const arg = process.argv.slice(2), what = ['run', 'due', 'scopes'].includes(arg[0]) ? arg.shift() : 'table', words = arg.filter((a) => !a.startsWith('--')), jobs = Number(/--jobs=(\d+)/.exec(arg.join(' '))?.[1] ?? 6), tests = TESTS.filter((t) => !words.length || words.some((w) => t.id.includes(w) || t.group === w));
  if (!tests.length) { console.log(`no test is called ${words.join(' ')}`); process.exit(2); }
  if (what === 'run') process.exitCode = (await runDue({ tests, jobs, all: arg.includes('--all'), first: arg.includes('--first') })) ? 1 : 0;
  else {
    const table = look(load());
    if (what === 'scopes') {
      const by = new Map(); for (const f of Object.keys(table.files)) { const k = scopeOf(f); (by.get(k) ?? by.set(k, []).get(k)).push(f); }
      for (const [k] of SCOPES) { const files = by.get(k); if (!files) continue; const last = files.reduce((a, b) => (table.files[a].since >= table.files[b].since ? a : b)), on = TESTS.filter((t) => filesOf(t).some((f) => files.includes(f))), n = on.filter((t) => stateOf(t, table).state === 'ok').length; console.log(`${k}：${files.length} 個檔，最後改動 ${table.files[last].since}（${last}）；相關測試 ${on.length} 項，目前有效 ${n} 項`); }
    } else for (const t of tests) { const { state, why, had } = stateOf(t, table); if (what === 'table' || state !== 'ok') console.log(`${SAY[state].padEnd(4, '　')} ${t.id.padEnd(30)} ${had ? `${had.at.slice(0, 16)}  ${String(had.s).padStart(4)} s` : ''}${why.length ? `  改過：${why.slice(0, 3).join('、')}${why.length > 3 ? ` 等 ${why.length} 個` : ''}` : ''}`); }
    if (what === 'due') process.exitCode = tests.some((t) => stateOf(t, table).state !== 'ok') ? 1 : 0;
  }
}
