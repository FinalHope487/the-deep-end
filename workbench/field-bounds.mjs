// Do the parts of the endless world keep to their own? (docs/project-rules.md〈模組邊界〉) node workbench/field-bounds.mjs   (a second)
// Every file says on its first line which stage it is of: // STAGE n
//   0 pure reckoning   1 the terrain   2 asked of the finished ground   3 placing   4 showing   5 putting together
// and may import only what READS allows. The terrain (all that stage 1 writes on an area) is written by stage 1 alone, columns of air by
// js/field-ground.js alone, and what is placed by the one file whose list it is. There is no list of exceptions here and none is to
// be made: a file that does not fit is of the wrong stage, or does two things and is to be parted.
// A file that is none of the endless world's (not field-*, no style, no space) may be used only if the original game (js/main.js) uses it too.
// The terrain has three doors: a file of stage 5 comes in by them alone, and a file of stage 1 that none of them leads to is no terrain.
// What it cannot see from the words of the code, field-seal-check.mjs sees when it runs.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { posix } from 'node:path';

const ROOT = new URL('../', import.meta.url), READS = { 0: [0], 1: [0, 1, 2], 2: [0, 2], 3: [0, 2], 4: [0, 2], 5: [0, 1, 2, 3, 4, 5] };
const NAMES = 'pure reckoning|the terrain|asked of the finished ground|placing|showing|putting together'.split('|');
// a style or a space is a file that puts itself into the terrain (make) and draws what tiles cannot say (dress), which is given its own list and never the area
const plugIn = (f) => /^js\/(styles|spaces)\//.test(f);
const files = ['js', 'js/styles', 'js/spaces', 'workbench/js'].flatMap((d) => readdirSync(new URL(`${d}/`, ROOT)).filter((f) => f.endsWith('.js') && (d.split('/')[1] === 'styles' || d.split('/')[1] === 'spaces' || /^field/.test(f))).map((f) => `${d}/${f}`));
const wrong = [], say = (f, line, what) => wrong.push(`${f}:${line}  ${what}`);
// the code without what is said about it; strings and templates stay (shaders have no F.)
const bare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' ')).replace(/(^|[^:'"`\\])\/\/[^\n]*/g, (m, a) => a + ' '.repeat(m.length - a.length));
const code = new Map(files.map((f) => [f, bare(readFileSync(new URL(f, ROOT), 'utf8'))])), stage = new Map();
for (const f of files) {
  const m = /^\/\/ STAGE (\d)\b/.exec(readFileSync(new URL(f, ROOT), 'utf8'));
  if (!m || !(m[1] in READS)) say(f, 1, 'does not say on its first line which stage it is of (// STAGE 0-5)');
  stage.set(f, m ? Number(m[1]) : null);
}
const DOORS = ['js/field-ground.js', 'js/field-grow.js', 'js/field-patch.js'];
const lineOf = (s, at) => s.slice(0, at).split('\n').length;
const olds = new Set(['js/main.js']);
for (const f of olds) for (const m of bare(readFileSync(new URL(f, ROOT), 'utf8')).matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"](\.[^'"]+\.js)['"]/g)) { const to = posix.join(posix.dirname(f), m[1]); if (existsSync(new URL(to, ROOT))) olds.add(to); }
const leads = new Map(files.map((f) => [f, []]));
for (const [f, s] of code) for (const m of s.matchAll(/(?:\bfrom\s*|\bimport\s*\(?\s*)['"]([^'"]+\.js)['"]/g)) {
  const to = m[1].startsWith('/v1js/') ? `js/${m[1].slice(6)}` : posix.join(posix.dirname(f), m[1]);
  if (!stage.has(to) && !olds.has(to)) say(f, lineOf(s, m.index), `imports ${to}, which is no part of the endless world: name it field-* and say its stage`);
  if (!stage.has(to) || stage.get(f) === null || stage.get(to) === null) continue;
  leads.get(f).push(to);
  if (stage.get(f) === 5 && stage.get(to) === 1 && !DOORS.includes(to) && !plugIn(to)) say(f, lineOf(s, m.index), `comes into the terrain by ${to}: the ways in are ${DOORS.join(', ')}. What only asks goes to a file of stage 2`);
  if (!READS[stage.get(f)].includes(stage.get(to)) && !plugIn(to)) say(f, lineOf(s, m.index), `stage ${stage.get(f)} (${NAMES[stage.get(f)]}) imports ${to} of stage ${stage.get(to)} (${NAMES[stage.get(to)]}): what both need goes to a file of stage 0 or 2`);
}
const inside = new Set(DOORS);
for (const f of inside) for (const to of leads.get(f) ?? []) inside.add(to);
for (const f of files) if (stage.get(f) === 1 && !inside.has(f) && !plugIn(f)) say(f, 1, 'says it is terrain, but nothing that makes the terrain (js/field-grow.js) uses it: it is of another stage');
// who writes what on an area. An area goes by F, A or B; what is taken out of it by name ({ h, mass } = F) counts too
const WRITE = String.raw`(?:\s*(?:\[[^\]\n]*(?:\[[^\]\n]*\][^\]\n]*)*\]|\.get\([^)\n]*\)|\.\w+(?=\s*[-+*/|&^?]*=(?!=|>))))*\s*(?:(?:[-+*/|&^]|\?\?|\|\||&&)?=(?!=|>)|\+\+|--)`;
const CHANGE = String.raw`(?:\?\.)?(?:\[[^\]\n]*\]|\.get\([^)\n]*\))*\??\.(?:push|set|delete|add|splice|clear|fill|sort|unshift|pop|shift|reverse|copyWithin)\(`;
const writes = new Map(), wrote = (f, key, line) => { const by = writes.get(key) ?? writes.set(key, new Map()).get(key); if (!by.has(f)) by.set(f, line); };
for (const [f, s] of code) {
  if (stage.get(f) === 5 && /new Field\(null\)|class \w+ (?:extends Field )?\{[\s\S]*super\(null\)/.test(s)) continue;   // (makes an empty area, and fills it)
  for (const m of s.matchAll(new RegExp(String.raw`(?<![\w.$])[FAB]\.(\w+)(?:${WRITE}|${CHANGE})`, 'g'))) wrote(f, m[1], lineOf(s, m.index));
  for (const m of s.matchAll(/\bdelete [FAB]\.(\w+)/g)) wrote(f, m[1], lineOf(s, m.index));
  for (const m of s.matchAll(/(?:const|let) \{([^}=]+)\} = [FAB]\b(?!\.)/g)) for (const part of m[1].split(',')) {
    const [key, as = key] = part.split(':').map((q) => q.trim());
    const w = key && new RegExp(String.raw`(?<![\w.$])${as}(?:(?=[[.])${WRITE}|${CHANGE})`).exec(s.slice(m.index + m[0].length));
    if (w) wrote(f, key, lineOf(s, m.index + m[0].length + w.index));
  }
  for (const m of s.matchAll(/(?<![\w.$])[FAB]\.(floor|add|addPit|sink)\(/g)) if (![1, 5].includes(stage.get(f))) say(f, lineOf(s, m.index), `changes the terrain (${m[1]}())`);
  // (nor is what an area answers with a place to write: it is the ground itself)
  if (stage.get(f) !== 1) for (const m of s.matchAll(/(?<![\w.$])\(?[FAB]\.(?:(?:column|build|look)\([^\n;]*?\)|\w+\??\.get\([^)\n]*\)[^\n;.]*)\??\.(?:push|splice|fill|sort|unshift|pop|shift|reverse|set|add|delete|clear)\(/g)) say(f, lineOf(s, m.index), 'changes what the area answers with, which is the ground itself');
  if (f !== 'js/field-ground.js') for (const m of s.matchAll(new RegExp(String.raw`(?<![\w$])\w+\.spans(?:\[[^\]\n]*(?:\[[^\]\n]*\][^\]\n]*)*\])+(?:\.\w+)*\s*=(?!=|>)`, 'g'))) say(f, lineOf(s, m.index), 'writes a column of air: that is done by js/field-ground.js alone');
}
for (const [key, by] of writes) {
  const at = [...by], ground = at.filter(([f]) => stage.get(f) === 1), later = at.filter(([f]) => stage.get(f) !== 1);
  if (ground.length) for (const [f, line] of later) say(f, line, `writes F.${key}, which is terrain (${ground[0][0]}): only stage 1 changes it`);
  else if (later.length > 1) for (const [f, line] of later) say(f, line, `writes F.${key}, and so ${later.length > 2 ? 'do others' : `does ${later.find(([g]) => g !== f)[0]}`}: a list has one owner`);
}
for (const [f, s] of code) if (plugIn(f)) for (const m of s.matchAll(/export (?:function|const) dress\b[^\n]*(?:\n(?!\})[^\n]*)*/g)) if (/(?<![\w.$])F\b/.test(m[0])) say(f, lineOf(s, m.index), 'dress() asks the area itself: it draws from the list that make() left, and from nothing else');
wrong.sort();
console.log(wrong.length ? `FAIL field-bounds: ${wrong.length}\n  ${wrong.join('\n  ')}` : `PASS field-bounds: ${files.length} files keep to their stage, ${writes.size} fields have their owner`);
process.exitCode = wrong.length ? 1 : 0;
