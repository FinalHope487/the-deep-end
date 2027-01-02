// /field.html as one file: dist/field.html plays by double-clicking it, with no server and no network.
//   node workbench/field-build.mjs
// The modules are not merged: each one is carried as text and becomes a blob: module when the page opens, its imports
// pointing at the blobs of the modules it asks for. So names, live bindings and top-level await stay as they are. The
// only things rewritten are the specifiers and the one line that starts the worker. The sounds go in as base64, and so do
// the areas a new game begins in (workbench/field-worlds.mjs; made on the first build after the map's code has changed).
// A page opened from a file may not start a module worker (Chrome refuses it). The worker is therefore a classic one,
// which makes blobs of its own modules, holds what it is sent until they have run, and hands it on.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join, posix } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Script } from 'node:vm';
import { worlds, worldsVersion } from './field-worlds.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const fail = (msg) => { console.error('field-build: ' + msg); process.exit(1); };
const read = (rel) => readFileSync(join(ROOT, ...rel.split('/')), 'utf8').replace(/\r\n/g, '\n');

// where workbench/serve.mjs would have found it
const THREE = 'tools/vendor/three-0.170.0.module.min.js';
function resolve(from, spec) {
  if (spec === 'three') return THREE;
  if (spec.startsWith('/v1js/')) return 'js/' + spec.slice(6);
  if (spec.startsWith('/')) return 'workbench' + spec;
  if (spec.startsWith('.')) return posix.join(posix.dirname(from), spec);
  return fail(`${from}: cannot place the import '${spec}'`);
}

const STATIC = /^((?:import|export)\b[^;'"]*?\bfrom\s*|import\s+)(['"])([^'"\n]+)\2/gm;
const DYNAMIC = /(?<![\w$.])import\(\s*(['"])([^'"\n]+)\1\s*\)/g;
const WORKER = /new Worker\(new URL\('\.\/field-worker\.js', import\.meta\.url\), \{ type: 'module' \}\)/g;

const mods = [], ids = new Map();
function add(rel, stack = []) {
  if (stack.includes(rel)) fail('import cycle: ' + [...stack, rel].join(' -> '));
  if (ids.has(rel)) return ids.get(rel);
  if (!existsSync(join(ROOT, ...rel.split('/')))) fail(`${stack.at(-1) ?? 'entry'}: ${rel} does not exist`);
  let src = read(rel);
  const dep = (spec) => `"@@${add(resolve(rel, spec), [...stack, rel])}@@"`;
  if (rel !== THREE) {
    src = src.replace(WORKER, 'new Worker(globalThis.__fieldWorker)');
    src = src.replace(STATIC, (m, head, q, spec) => head + dep(spec)).replace(DYNAMIC, (m, q, spec) => `import(${dep(spec)})`);
    const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');   // without its comment lines
    if (/import\.meta|new (Shared)?Worker\((?!globalThis)|importScripts/.test(code)) fail(`${rel}: it reaches for a file in a way this build does not know`);
  }
  ids.set(rel, mods.length);
  mods.push(src);
  return mods.length - 1;
}
const worker = add('workbench/js/field-worker.js');
const entry = add('workbench/js/field-scene.js');

const audio = {};
for (const f of [...read('js/audio.js').matchAll(/'([\w-]+\.mp3)'/g)].map((m) => m[1])) audio[f] = readFileSync(join(ROOT, 'audio', f)).toString('base64');

const begun = { version: worldsVersion() };
for (const [seed, file] of await worlds()) begun[seed] = readFileSync(file).toString('base64');

// (modules were pushed after what they ask for, so the order of the list is the order to make them in)
const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
const boot = `(function () {
  globalThis.__DEEPEND_ASSETS__ = { audio: ${json(audio)} };
  globalThis.__fieldWorlds = ${json(begun)};
  var sources = ${json(mods)};
  // every module after the ones it asks for, so their addresses are known
  function blobs(list) {
    var urls = [];
    for (var i = 0; i < list.length; i++) {
      var text = list[i].replace(/"@@(\\d+)@@"/g, function (m, n) { return JSON.stringify(urls[n]); });
      urls.push(URL.createObjectURL(new Blob([text], { type: 'text/javascript' })));
    }
    return urls;
  }
  var inWorker = 'var held = []; self.onmessage = function (e) { held.push(e); };\\n' + blobs.toString() +
    '\\nimport(blobs(' + JSON.stringify(sources.slice(0, ${worker + 1})) + ')[${worker}]).then(function () { held.forEach(function (e) { self.onmessage(e); }); }, function (e) { setTimeout(function () { throw e; }); });';
  globalThis.__fieldWorker = URL.createObjectURL(new Blob([inWorker], { type: 'text/javascript' }));
  import(blobs(sources)[${entry}]).catch(function (e) {
    console.error(e);
    var note = document.getElementById('note');
    note.hidden = false; note.textContent = document.documentElement.lang === 'en' ? 'This browser cannot open it. Please use a recent Chrome, Edge or Firefox.' : '這個瀏覽器開不起來，請換新版的 Chrome、Edge 或 Firefox';
  });
})();`;
try { new Script(boot); } catch (e) { fail('the start-up script does not parse: ' + e.message); }

let html = read('workbench/field.html');
const cut = (re, what) => { if (!re.test(html)) fail(`field.html: no ${what}`); html = html.replace(re, ''); };
cut(/<script type="importmap">.*?<\/script>\n?/s, 'import map');
cut(/<script type="module" src="\/js\/field-scene\.js"><\/script>\n?/, 'module script');
if (/<script|<link[^>]+href="(?!data:)|\ssrc="/.test(html)) fail('field.html asks for another file: ' + html.match(/.*(<script|<link|\ssrc=").*/)[0].trim());
if (!html.includes('</body>')) fail('field.html: no </body>');
html = html.replace('</body>', () => `<script>\n${boot}\n</script>\n</body>`);

mkdirSync(join(ROOT, 'dist'), { recursive: true });
writeFileSync(join(ROOT, 'dist', 'field.html'), html);
console.log(`dist/field.html  ${(Buffer.byteLength(html) / 1048576).toFixed(2)} MiB  (${mods.length} modules, ${Object.keys(audio).length} sounds, ${Object.keys(begun).length - 1} worlds)`);
