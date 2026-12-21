// Build the self-contained delivery single-file HTML (dist/index.html) from the f2e791a workbench v1render game.
// Embeds vendored Three.js, all reachable ES modules (via import map data: URLs), look/room JSON presets, and audio MP3s.
// Node built-ins only (runs in GitHub Pages workflow without npm install).
// usage: node tools/build-delivery.mjs [--root DIR] [--out DIR] [--html <path>.html]
//   defaults: repo root, <root>/dist, tools/delivery-template.html
//   exit codes: 0 = ok, 1 = source/asset/syntax/path error, 2 = usage error
import {
  existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync,
  realpathSync, rmSync, statSync, writeFileSync,
} from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { basename, dirname, isAbsolute, join, posix, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ENTRY_MODULE = 'workbench/js/v1-render.js';
const DEFAULT_HTML = 'tools/delivery-template.html';
const VENDOR_NAME = 'three-0.170.0.module.min.js';
const VENDOR_REL = `tools/vendor/${VENDOR_NAME}`;
const VENDOR_SHA256 = '08fd7545d13d2c7fb65ab691530a802dafefd638596501854f267d0fb13c39e7';
const MODULE_PREFIX = '@deepend/';
const LOOK_KINDS = ['light', 'water', 'material', 'finish', 'feel'];
const PLACEHOLDERS = ['<!--DELIVERY_IMPORTMAP-->', '<!--DELIVERY_ASSETS-->', '<!--DELIVERY_BOOT-->'];
// Dev-only dynamic import guarded by `if (!DELIVERY && q.has('panel'))` in v1-render.js.
const ALLOWED_DYNAMIC_IMPORTS = new Map([
  [ENTRY_MODULE, new Set(['./panel.js'])],
]);

export class DeliveryBuildError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

const fail = (msg) => { throw new DeliveryBuildError(1, msg); };
const usage = (msg) => {
  throw new DeliveryBuildError(2,
    `${msg}\nusage: node tools/build-delivery.mjs [--root DIR] [--out DIR] [--html <path>.html]`);
};

const inside = (a, b) => {
  const r = relative(b, a);
  return r === '' || (r !== '..' && !r.startsWith('..' + sep) && !isAbsolute(r));
};

const plainPosix = (p) => p !== '' && !p.includes('\\') && !posix.isAbsolute(p) && !/^[a-zA-Z]:/.test(p)
  && p.split('/').every((s) => s !== '' && s !== '.' && s !== '..');

function canonical(path) {
  const tail = [];
  for (let cur = path; ; cur = dirname(cur)) {
    try { return join(realpathSync.native(cur), ...tail); }
    catch (e) {
      const up = dirname(cur);
      if (e.code !== 'ENOENT' || up === cur || lstatSync(cur, { throwIfNoEntry: false })) {
        fail(`cannot resolve ${path}`);
      }
      tail.unshift(basename(cur));
    }
  }
}

function realInside(file, base, what) {
  let real, realBase;
  try {
    real = realpathSync.native(file);
    realBase = realpathSync.native(base);
  } catch {
    fail(`${what} cannot be resolved: ${file}`);
  }
  if (!inside(real, realBase)) fail(`${what} resolves outside ${base}: ${file}`);
}

const isIdentStart = (ch) => (ch >= 'A' && ch <= 'Z') || (ch >= 'a' && ch <= 'z') || ch === '_' || ch === '$';
const isIdentPart = (ch) => isIdentStart(ch) || (ch >= '0' && ch <= '9');

function skipWsAndComments(src, i) {
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') {
      i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) fail('unterminated block comment');
      i = end + 2;
      continue;
    }
    break;
  }
  return i;
}

function readStringLiteral(src, i) {
  const quote = src[i];
  if (quote !== '\'' && quote !== '"') return null;
  let j = i + 1;
  while (j < src.length) {
    const ch = src[j];
    if (ch === '\\') { j += 2; continue; }
    if (ch === quote) {
      return { start: i, end: j + 1, quote, value: src.slice(i + 1, j) };
    }
    if (ch === '\n' || ch === '\r') return null;
    j++;
  }
  return null;
}

function readIdent(src, i) {
  if (i >= src.length || !isIdentStart(src[i])) return null;
  let j = i + 1;
  while (j < src.length && isIdentPart(src[j])) j++;
  return { name: src.slice(i, j), end: j };
}

const EXPR_START_KEYWORDS = new Set([
  'return', 'case', 'throw', 'else', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await',
]);

// Scan an ES module source string and locate all top-level static `import`/`export ... from` specifiers
// as well as any dynamic `import(...)` calls (at any nesting depth), skipping comments, strings, templates, and regexes.
export function scanModuleSpecifiers(src) {
  const statics = [];
  const dynamics = [];
  const n = src.length;
  let i = 0;
  let brace = 0, paren = 0, bracket = 0;
  const tplBraces = [];
  let prevChar = '';
  let lastToken = 'exprStart';

  const skipQuoted = (quote) => {
    i++;
    while (i < n) {
      if (src[i] === '\\') { i += 2; continue; }
      if (src[i] === quote) { i++; return; }
      i++;
    }
    fail('unterminated string literal');
  };

  const skipRegex = () => {
    i++;
    let inClass = false;
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '[') { inClass = true; i++; continue; }
      if (ch === ']') { inClass = false; i++; continue; }
      if (!inClass && ch === '/') {
        i++;
        while (i < n && isIdentPart(src[i])) i++;
        return;
      }
      if (ch === '\n' || ch === '\r') return;
      i++;
    }
  };

  const skipTemplateBody = () => {
    while (i < n) {
      const ch = src[i];
      if (ch === '\\') { i += 2; continue; }
      if (ch === '`') { i++; return; }
      if (ch === '$' && src[i + 1] === '{') {
        i += 2;
        tplBraces.push(brace);
        brace++;
        prevChar = '{';
        lastToken = 'exprStart';
        return;
      }
      i++;
    }
    fail('unterminated template literal');
  };

  while (i < n) {
    const ch = src[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n' || ch === '\f' || ch === '\v') { i++; continue; }
    if (ch === '/' && src[i + 1] === '/') {
      i += 2;
      while (i < n && src[i] !== '\n' && src[i] !== '\r') i++;
      continue;
    }
    if (ch === '/' && src[i + 1] === '*') {
      const end = src.indexOf('*/', i + 2);
      if (end < 0) fail('unterminated block comment');
      i = end + 2;
      continue;
    }
    if (ch === '/' && lastToken === 'exprStart') {
      skipRegex();
      prevChar = '/';
      lastToken = 'exprEnd';
      continue;
    }
    if (ch === '\'' || ch === '"') { skipQuoted(ch); prevChar = '"'; lastToken = 'exprEnd'; continue; }
    if (ch === '`') { i++; skipTemplateBody(); prevChar = '`'; lastToken = 'exprEnd'; continue; }
    if (ch >= '0' && ch <= '9') {
      while (i < n && (isIdentPart(src[i]) || src[i] === '.')) i++;
      prevChar = '0';
      lastToken = 'exprEnd';
      continue;
    }
    if (ch === '{') { brace++; prevChar = ch; lastToken = 'exprStart'; i++; continue; }
    if (ch === '}') {
      brace--;
      if (tplBraces.length && tplBraces[tplBraces.length - 1] === brace) {
        tplBraces.pop();
        i++;
        skipTemplateBody();
        prevChar = '`';
        lastToken = 'exprEnd';
        continue;
      }
      prevChar = ch;
      lastToken = 'exprStart';
      i++;
      continue;
    }
    if (ch === '(') { paren++; prevChar = ch; lastToken = 'exprStart'; i++; continue; }
    if (ch === ')') { paren--; prevChar = ch; lastToken = 'exprEnd'; i++; continue; }
    if (ch === '[') { bracket++; prevChar = ch; lastToken = 'exprStart'; i++; continue; }
    if (ch === ']') { bracket--; prevChar = ch; lastToken = 'exprEnd'; i++; continue; }

    if (isIdentStart(ch)) {
      const id = readIdent(src, i);
      const isMember = prevChar === '.';
      const atTop = brace === 0 && paren === 0 && bracket === 0 && tplBraces.length === 0;

      if (!isMember && id.name === 'import') {
        const after = skipWsAndComments(src, id.end);
        if (src[after] === '(') {
          const argStart = skipWsAndComments(src, after + 1);
          const lit = readStringLiteral(src, argStart);
          dynamics.push({ start: i, spec: lit ? lit.value : null });
          i = id.end;
          prevChar = 'i';
          lastToken = 'exprEnd';
          continue;
        }
        if (atTop && src[after] !== '.') {
          // Side-effect import: import 'x';
          const direct = readStringLiteral(src, after);
          if (direct) {
            statics.push(direct);
            i = direct.end;
            prevChar = '"';
            lastToken = 'exprEnd';
            continue;
          }
          // Static import clause ending with `from 'x'`
          let cur = after;
          let depth = 0;
          while (cur < n) {
            cur = skipWsAndComments(src, cur);
            const c = src[cur];
            if (c === '{') { depth++; cur++; continue; }
            if (c === '}') { depth--; cur++; continue; }
            if (depth === 0 && isIdentStart(c)) {
              const kw = readIdent(src, cur);
              if (kw.name === 'from') {
                const spAt = skipWsAndComments(src, kw.end);
                const lit = readStringLiteral(src, spAt);
                if (!lit) fail('expected module specifier string after `from`');
                statics.push(lit);
                i = lit.end;
                prevChar = '"';
                lastToken = 'exprEnd';
                cur = -1;
                break;
              }
              cur = kw.end;
              continue;
            }
            cur++;
          }
          if (cur === -1) continue;
        }
      } else if (!isMember && atTop && id.name === 'export') {
        let cur = skipWsAndComments(src, id.end);
        const c = src[cur];
        if (c === '*' || c === '{') {
          let depth = 0;
          let found = false;
          while (cur < n) {
            cur = skipWsAndComments(src, cur);
            const cc = src[cur];
            if (cc === '{') { depth++; cur++; continue; }
            if (cc === '}') { depth--; cur++; continue; }
            if (depth === 0 && (cc === ';' || cc === '\n')) {
              // Peek past newline to see if `from` sits on the next line
              const peek = skipWsAndComments(src, cur + 1);
              const nextKw = readIdent(src, peek);
              if (cc === ';' || !nextKw || nextKw.name !== 'from') break;
              cur = peek;
              continue;
            }
            if (depth === 0 && isIdentStart(cc)) {
              const kw = readIdent(src, cur);
              if (kw.name === 'from') {
                const spAt = skipWsAndComments(src, kw.end);
                const lit = readStringLiteral(src, spAt);
                if (!lit) fail('expected module specifier string after `export ... from`');
                statics.push(lit);
                i = lit.end;
                prevChar = '"';
                lastToken = 'exprEnd';
                found = true;
                break;
              }
              cur = kw.end;
              continue;
            }
            cur++;
          }
          if (found) continue;
        }
      }

      i = id.end;
      prevChar = 'a';
      lastToken = !isMember && EXPR_START_KEYWORDS.has(id.name) ? 'exprStart' : 'exprEnd';
      continue;
    }

    prevChar = ch;
    lastToken = 'exprStart';
    i++;
  }
  return { statics, dynamics };
}

export function resolveModuleSpecifier(fromPosix, rawSpec) {
  if (rawSpec === 'three') return { bare: 'three', target: null };
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/)/i.test(rawSpec)) {
    fail(`${fromPosix}: external URL import is not allowed (${rawSpec})`);
  }
  let target;
  if (rawSpec.startsWith('/v1js/')) {
    target = posix.normalize('js/' + rawSpec.slice('/v1js/'.length));
    if (!target.startsWith('js/') || target.includes('..')) {
      fail(`${fromPosix}: import '${rawSpec}' escapes js/`);
    }
  } else if (rawSpec.startsWith('./') || rawSpec.startsWith('../')) {
    target = posix.normalize(posix.join(posix.dirname(fromPosix), rawSpec));
  } else {
    fail(`${fromPosix}: unsupported bare/root import '${rawSpec}'`);
  }
  if (!target.endsWith('.js') || (!target.startsWith('js/') && !target.startsWith('workbench/js/'))) {
    fail(`${fromPosix}: import '${rawSpec}' resolves outside js/ or workbench/js/ (${target})`);
  }
  return { bare: MODULE_PREFIX + target, target };
}

export function rewriteModuleSource(modPosix, src, allowedDynamic = ALLOWED_DYNAMIC_IMPORTS) {
  const { statics, dynamics } = scanModuleSpecifiers(src);
  const allowed = allowedDynamic.get(modPosix);
  for (const dyn of dynamics) {
    if (!dyn.spec || !allowed?.has(dyn.spec)) {
      fail(`${modPosix}: unsupported dynamic import(${dyn.spec ?? 'expression'})`);
    }
  }
  const deps = [];
  const edits = [];
  for (const lit of statics) {
    const resolved = resolveModuleSpecifier(modPosix, lit.value);
    if (resolved.target) deps.push(resolved.target);
    edits.push({ start: lit.start, end: lit.end, text: `${lit.quote}${resolved.bare}${lit.quote}` });
  }
  edits.sort((a, b) => b.start - a.start);
  let code = src;
  for (const e of edits) code = code.slice(0, e.start) + e.text + code.slice(e.end);
  return { code, deps };
}

export function escapeInlineScriptJson(value) {
  return JSON.stringify(value)
    .replaceAll('<', '\\u003c')
    .replaceAll('>', '\\u003e')
    .replaceAll('&', '\\u0026')
    .replaceAll('\u2028', '\\u2028')
    .replaceAll('\u2029', '\\u2029');
}

export function extractAudioFiles(audioJsSrc) {
  const block = /\bconst AUDIO_FILES\s*=\s*\{([\s\S]*?)\};/.exec(audioJsSrc);
  if (!block) fail('js/audio.js has no AUDIO_FILES table');
  const files = [...block[1].matchAll(/:\s*['"]([^'"]+\.mp3)['"]/g)].map((m) => m[1]);
  if (!files.length) fail('js/audio.js AUDIO_FILES lists no mp3 files');
  for (const f of files) {
    if (!plainPosix(f) || f.includes('/')) fail(`invalid audio filename in js/audio.js: ${f}`);
  }
  return [...new Set(files)].sort();
}

export function extractRequiredJsonAssets(v1RenderSrc, v1LandmarksSrc) {
  const out = new Map();
  for (const kind of LOOK_KINDS) {
    const re = new RegExp(`\\b${kind}\\s*:\\s*q\\.get\\(['"]${kind}['"]\\)\\s*\\|\\|\\s*['"]([a-z0-9-]+)['"]`);
    const m = re.exec(v1RenderSrc);
    if (!m) fail(`could not find default "${kind}" preset id in ${ENTRY_MODULE}`);
    const id = m[1];
    out.set(`/looks/${kind}/${id}.json`, `workbench/looks/${kind}/${id}.json`);
  }
  for (const [label, src] of [[ENTRY_MODULE, v1RenderSrc], ['workbench/js/v1-landmarks.js', v1LandmarksSrc]]) {
    for (const m of src.matchAll(/getJSON\(\s*['"](\/rooms\/([a-z0-9-]+\.room\.json))['"]\s*\)/g)) {
      if (!plainPosix(m[2])) fail(`invalid room asset path in ${label}: ${m[1]}`);
      out.set(m[1], `workbench/rooms/${m[2]}`);
    }
  }
  return out;
}

// Verify every rewritten module and the boot script parse as valid ESM and every static specifier exists in importMap.
function verifyModulesSyntaxAndLinks(modules, bootCode, importKeys) {
  const payload = JSON.stringify({
    keys: [...importKeys],
    boot: bootCode,
    modules: [...modules.entries()].map(([name, code]) => [MODULE_PREFIX + name, code]),
  });
  const checker = `
import vm from 'node:vm';
import { readFileSync } from 'node:fs';
const data = JSON.parse(readFileSync(0, 'utf8'));
const known = new Set(data.keys);
for (const [id, code] of data.modules) {
  const mod = new vm.SourceTextModule(code, { identifier: id });
  for (const dep of mod.dependencySpecifiers) {
    if (!known.has(dep)) {
      console.error('unresolved import specifier ' + JSON.stringify(dep) + ' in ' + id);
      process.exit(1);
    }
  }
}
new vm.SourceTextModule(data.boot, { identifier: 'delivery-boot.mjs' });
`;
  try {
    execFileSync(process.execPath, ['--experimental-vm-modules', '--no-warnings', '--input-type=module', '-e', checker], {
      input: payload,
      stdio: ['pipe', 'pipe', 'pipe'],
      maxBuffer: 32 * 1024 * 1024,
      windowsHide: true,
    });
    return;
  } catch (e) {
    const stderr = String(e.stderr || e.message || '');
    if (!/unknown option|SourceTextModule/i.test(stderr)) {
      fail('rewritten module verification failed:\n' + stderr.split('\n').slice(0, 8).join('\n'));
    }
  }

  // Fallback if a Node runtime lacks --experimental-vm-modules: syntax-check every module with `node --check`.
  const checkDir = mkdtempSync(join(tmpdir(), 'deepend-delivery-check-'));
  try {
    let idx = 0;
    for (const [name, code] of [...modules.entries(), ['boot.mjs', bootCode]]) {
      const f = join(checkDir, `m${idx++}.mjs`);
      writeFileSync(f, code);
      try {
        execFileSync(process.execPath, ['--check', f], { stdio: 'pipe', windowsHide: true });
      } catch (e) {
        fail(`syntax error in ${name}:\n` + String(e.stderr || e.message).split('\n').slice(0, 6).join('\n'));
      }
    }
  } finally {
    rmSync(checkDir, { recursive: true, force: true });
  }
}

function parseCliArgs(argv) {
  const flags = new Map();
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (!['--root', '--out', '--html'].includes(flag)) usage(`unknown argument ${flag}`);
    if (flags.has(flag)) usage(`${flag} was given twice`);
    if (value === undefined || value.startsWith('--')) usage(`${flag} needs a value`);
    flags.set(flag, value);
  }
  const defaultRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const root = resolve(flags.get('--root') ?? defaultRoot);
  const out = resolve(flags.get('--out') ?? join(root, 'dist'));
  const htmlRel = flags.get('--html') ?? DEFAULT_HTML;
  return { root, out, htmlRel };
}

export function buildDelivery({ root, out, htmlRel = DEFAULT_HTML }) {
  if (!plainPosix(htmlRel)) fail(`--html ${htmlRel} must be a POSIX path inside ${root}`);
  const htmlFile = join(root, ...htmlRel.split('/'));
  const real = {
    root: canonical(root),
    js: canonical(join(root, 'js')),
    workbench: canonical(join(root, 'workbench')),
    audio: canonical(join(root, 'audio')),
    tools: canonical(join(root, 'tools')),
    out: canonical(out),
  };
  if (inside(real.root, real.out)
    || inside(real.out, real.js)
    || inside(real.out, real.workbench)
    || inside(real.out, real.audio)
    || inside(real.out, real.tools)) {
    fail(`--out ${out} overlaps the sources in ${root}`);
  }
  if (!existsSync(htmlFile) || !statSync(htmlFile).isFile()) {
    fail(`--html ${htmlRel} is not a file under ${root}`);
  }
  realInside(htmlFile, root, `template ${htmlRel}`);
  if (realpathSync.native(htmlFile) === join(real.out, 'index.html')) {
    fail(`template ${htmlRel} resolves to output ${join(out, 'index.html')}`);
  }

  const vendorPath = join(root, ...VENDOR_REL.split('/'));
  if (!existsSync(vendorPath) || !statSync(vendorPath).isFile()) {
    fail(`missing vendored Three.js at ${VENDOR_REL}`);
  }
  realInside(vendorPath, root, `vendor ${VENDOR_REL}`);
  const vendorBuf = Buffer.from(readFileSync(vendorPath, 'utf8').replaceAll('\r\n', '\n'));
  const vendorSha = createHash('sha256').update(vendorBuf).digest('hex');
  if (vendorSha !== VENDOR_SHA256) {
    fail(`vendored Three.js hash ${vendorSha} differs from pinned ${VENDOR_SHA256}`);
  }

  const template = readFileSync(htmlFile, 'utf8').replaceAll('\r\n', '\n');
  for (const marker of PLACEHOLDERS) {
    const count = template.split(marker).length - 1;
    if (count !== 1) fail(`${htmlRel} must contain ${marker} exactly once (found ${count})`);
  }

  // Walk module graph from workbench/js/v1-render.js and rewrite all static imports to bare import-map specifiers.
  const rewritten = new Map();
  const rawSources = new Map();
  const queue = [ENTRY_MODULE];
  while (queue.length) {
    const modPosix = queue.shift();
    if (rewritten.has(modPosix)) continue;
    const modFile = join(root, ...modPosix.split('/'));
    if (!existsSync(modFile) || !statSync(modFile).isFile()) {
      fail(`missing module ${modPosix}`);
    }
    realInside(modFile, root, `module ${modPosix}`);
    const src = readFileSync(modFile, 'utf8').replaceAll('\r\n', '\n');
    rawSources.set(modPosix, src);
    const { code, deps } = rewriteModuleSource(modPosix, src);
    rewritten.set(modPosix, code);
    for (const dep of deps) {
      if (!rewritten.has(dep)) queue.push(dep);
    }
  }

  if (!rawSources.has('js/audio.js')) fail('expected js/audio.js in v1render module graph');
  if (!rawSources.has('workbench/js/v1-landmarks.js')) fail('expected workbench/js/v1-landmarks.js in v1render module graph');

  // Collect embedded JSON presets & authored room data.
  const jsonMap = extractRequiredJsonAssets(
    rawSources.get(ENTRY_MODULE),
    rawSources.get('workbench/js/v1-landmarks.js'),
  );
  const embeddedJson = {};
  for (const [key, relPath] of [...jsonMap.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const file = join(root, ...relPath.split('/'));
    if (!existsSync(file) || !statSync(file).isFile()) fail(`missing required JSON asset ${relPath}`);
    realInside(file, root, `asset ${relPath}`);
    try {
      embeddedJson[key] = JSON.parse(readFileSync(file, 'utf8'));
    } catch (e) {
      fail(`invalid JSON asset ${relPath}: ${e.message}`);
    }
  }

  // Collect embedded audio files named by js/audio.js AUDIO_FILES.
  const audioNames = extractAudioFiles(rawSources.get('js/audio.js'));
  const embeddedAudio = {};
  for (const name of audioNames) {
    const file = join(root, 'audio', name);
    if (!existsSync(file) || !statSync(file).isFile()) fail(`missing required audio asset audio/${name}`);
    realInside(file, join(root, 'audio'), `audio/${name}`);
    const buf = readFileSync(file);
    if (!buf.length) fail(`empty audio asset audio/${name}`);
    embeddedAudio[name] = buf.toString('base64');
  }

  // Construct deterministic import map with base64 data: URLs (pure ASCII, immune to </script> injection).
  const imports = {
    three: `data:text/javascript;base64,${vendorBuf.toString('base64')}`,
  };
  const sortedMods = [...rewritten.keys()].sort();
  for (const modPosix of sortedMods) {
    const b64 = Buffer.from(rewritten.get(modPosix), 'utf8').toString('base64');
    imports[MODULE_PREFIX + modPosix] = `data:text/javascript;base64,${b64}`;
  }

  const bootCode = [
    'if (!window.__deependRouted) {',
    '  (async () => {',
    '    window.__DEEPEND_DELIVERY__ = true;',
    '    const wb = window.__wb = { ready: false, error: null };',
    '    const status = document.getElementById(\'delivery-status\');',
    '    const fail = (e) => {',
    '      wb.error = String(e?.message || e);',
    '      if (status) {',
    '        status.className = \'error\';',
    '        status.textContent = \'載入失敗：\' + wb.error;',
    '      }',
    '      console.error(e);',
    '    };',
    '    try {',
    `      const { bootV1Render } = await import('${MODULE_PREFIX}${ENTRY_MODULE}');`,
    '      await bootV1Render(new URLSearchParams(location.search), wb, fail);',
    '      if (!wb.error) {',
    '        window.__deepEndBooted = true;',
    '        status?.remove();',
    '      }',
    '    } catch (e) {',
    '      fail(e);',
    '    }',
    '  })();',
    '}',
  ].join('\n');

  verifyModulesSyntaxAndLinks(rewritten, bootCode, Object.keys(imports));

  const importMapTag = `<script type="importmap">\n${JSON.stringify({ imports }, null, 2)}\n</script>`;
  const assetsTag = `<script>window.__DEEPEND_ASSETS__ = ${escapeInlineScriptJson({ json: embeddedJson, audio: embeddedAudio })};</script>`;
  const bootTag = `<script type="module">\n${bootCode}\n</script>`;

  const outputHtml = template
    .replace('<!--DELIVERY_IMPORTMAP-->', () => importMapTag)
    .replace('<!--DELIVERY_ASSETS-->', () => assetsTag)
    .replace('<!--DELIVERY_BOOT-->', () => bootTag);

  // Final output sanity checks: no external script/CDN/workbench links in the emitted HTML shell.
  if (/<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i.test(outputHtml)) {
    fail('emitted HTML contains an external script or stylesheet reference');
  }
  if (/cdn\.jsdelivr\.net|unpkg\.com|\/rooms\.html|\/looks-api\//.test(outputHtml)) {
    fail('emitted HTML contains a forbidden CDN or workbench server link');
  }

  mkdirSync(out, { recursive: true });
  const outPath = join(out, 'index.html');
  rmSync(outPath, { force: true });
  writeFileSync(outPath, outputHtml, 'utf8');

  return {
    outPath,
    bytes: Buffer.byteLength(outputHtml, 'utf8'),
    modules: sortedMods,
    jsonKeys: Object.keys(embeddedJson),
    audioFiles: audioNames,
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href;
if (isMain) {
  try {
    const opts = parseCliArgs(process.argv.slice(2));
    const res = buildDelivery(opts);
    console.log(
      `build-delivery: ${res.outPath} (${Math.round(res.bytes / 1024)} KB, `
      + `${res.modules.length} modules, ${res.jsonKeys.length} json, ${res.audioFiles.length} audio)`
    );
  } catch (e) {
    if (e instanceof DeliveryBuildError) {
      console.error('build-delivery: ' + e.message);
      process.exit(e.code);
    }
    console.error('build-delivery: unexpected error:', e);
    process.exit(1);
  }
}
