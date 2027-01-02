// Can every sign be written, and is every world dealt what it should? node workbench/field-words-check.mjs   (a second)
// After any change of a text in js/field-words.js the letters have to be drawn again: node workbench/field-type.mjs
import { TYPE } from './js/field-type.js';
import { BANS, NOTICE, RULER, SETS, SIDES, TALES, WORDS, textsOf } from '../js/field-words.js';
import { BANS_EN, MISSING, NOTICE_EN, SETS_EN, SIDES_EN, SIGNS } from '../js/field-words-en.js';
import { ART_EN } from './js/field-art-en.js';
import { ART } from './js/field-art.js';
import { TYPE_EN } from './js/field-type-en.js';
import { PLAIN, TALE_NAMES } from '../js/field-tales.js';
import { HOMES, RARE_IDS, dealOf } from '../js/field-deal.js';
import { NAMED } from '../js/styles/index.js';

const wrong = new Set(), fail = (what) => wrong.add(what);
if (Object.keys(TALES).sort().join() !== [...TALE_NAMES].sort().join() || WORDS.some((w) => !w.tale && !PLAIN[w.zone].includes(w.id)) || PLAIN.flat().some((id) => !WORDS.some((w) => w.id === id && !w.tale))) fail('js/field-tales.js does not name the signs js/field-words.js has');
const write = (font, text, where) => { const have = new Set(TYPE.letters[font]); for (const c of text) if (c !== ' ' && !have.has(c)) fail(`no letter ${c} in ${font}, wanted by ${where} (run node workbench/field-type.mjs)`); };
for (const q of WORDS) for (const [t] of [...q.lines, ...(q.then ?? [])]) write(SETS[q.zone].font, t, q.id);
write(SETS[0].font, NOTICE, 'NOTICE');
for (const [name, list] of Object.entries({ SIDES, BANS, RULER: { all: RULER } })) for (const [id, texts] of Object.entries(list)) write(SETS[3].font, texts.join(''), `${name} ${id}`);
// the same in English: every sign has its words, short enough for a plate that was cut for ours, and every letter is there
const latin = (font, text, where) => { const have = new Set(TYPE_EN.letters[font]); for (const c of text) if (c !== ' ' && !have.has(c)) fail(`no English letter ${c} in ${font}, wanted by ${where} (run node workbench/field-type.mjs)`); };
for (const q of WORDS) { const e = SIGNS[q.id]; if (!e || !e.then !== !q.then) { fail(`${q.id} has no English, or not both of its texts`); continue; } for (const [t] of [...e.lines, ...(e.then ?? [])]) { latin(SETS_EN[q.zone].font, t, q.id); if (t.length > 12) fail(`${q.id}: "${t}" is longer than twelve letters`); } }
latin(SETS_EN[0].font, NOTICE_EN, 'NOTICE_EN'); for (const list of [SIDES_EN, BANS_EN, { RULER }]) for (const [id, texts] of Object.entries(list)) latin(SETS_EN[3].font, texts.join(''), id);
if (MISSING.length) fail(`no English plate for ${MISSING}`);
for (const name of Object.keys(ART_EN)) if (!ART.some((a) => a.name === name)) fail(`English picture ${name} of nothing (run node workbench/field-art-en.mjs)`);
const letters = Object.values(TYPE.letters).reduce((n, a) => n + [...a].length, 0);
if (TYPE.wide.length !== letters || TYPE.wide.some((w) => !(w > 0))) fail('widths and letters do not go together');

for (const id of [...NAMED, ...RARE_IDS]) if (!SIDES[id]) fail(`${id} has no small plate`);
const seen = new Set();
for (let seed = 0; seed < 2000; seed++) {
  const d = dealOf(seed), named = d.named.flat();
  if (d.named.length !== 5 || new Set(named).size !== named.length || d.named.some((ids, z) => !ids.length || ids.some((id) => !HOMES[z].includes(id)))) fail(`world ${seed}: landmarks ${JSON.stringify(d.named)}`);
  if (new Set(d.rare).size !== 5) fail(`world ${seed}: rooms ${d.rare}`);
  for (let z = 0; z < 5; z++) if (textsOf(d, z).length < 3) fail(`world ${seed}, area ${z}: only ${textsOf(d, z).length} texts`);
  for (const [id] of d.named) seen.add(id);
}
for (const id of NAMED) if (!seen.has(id)) fail(`${id} is never dealt`);
console.log(wrong.size ? `FAIL field-words: ${wrong.size}\n  ${[...wrong].slice(0, 12).join('\n  ')}` : `PASS field-words: ${WORDS.length} texts, ${letters} letters, 2000 worlds dealt`);
process.exitCode = wrong.size ? 1 : 0;
