import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {
  cpSync, existsSync, mkdtempSync, readFileSync, rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  scanModuleSpecifiers,
  rewriteModuleSource,
  extractAudioFiles,
} from '../../tools/build-delivery.mjs';
import { AudioSys } from '../../js/audio.js';

const REPO = fileURLToPath(new URL('../../', import.meta.url));
const BUILDER = join(REPO, 'tools', 'build-delivery.mjs');
const VENDOR = join(REPO, 'tools', 'vendor', 'three-0.170.0.module.min.js');

function runBuilder(args, cwd = REPO) {
  const res = spawnSync(process.execPath, [BUILDER, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
    windowsHide: true,
  });
  assert.equal(res.error, undefined, `builder spawn failed: ${res.error}`);
  return res;
}

async function withTempDir(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'deepend-delivery-test-'));
  try {
    return await fn(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

function extractImportMap(html) {
  const maps = [...html.matchAll(/<script type="importmap">([\s\S]*?)<\/script>/g)];
  assert.equal(maps.length, 1, `expected exactly 1 importmap, found ${maps.length}`);
  return JSON.parse(maps[0][1]);
}

function extractAssets(html) {
  const m = /<script>window\.__DEEPEND_ASSETS__\s*=\s*(\{[\s\S]*?\});<\/script>/.exec(html);
  assert.ok(m, 'missing embedded window.__DEEPEND_ASSETS__ script');
  return JSON.parse(m[1]);
}

function extractRouterScript(html) {
  const m = /<head>[\s\S]*?(<script>[\s\S]*?<\/script>)/.exec(html);
  assert.ok(m, 'missing head router script');
  return m[1].replace(/^<script>|<\/script>$/g, '');
}

test('package.json preserves npm run build and defines npm run build:delivery', () => {
  const pkg = JSON.parse(readFileSync(join(REPO, 'package.json'), 'utf8'));
  assert.equal(pkg.scripts.build, 'node tools/build.mjs');
  assert.equal(pkg.scripts['build:delivery'], 'node tools/build-delivery.mjs');
});

test('scanModuleSpecifiers & rewriteModuleSource handle comments, strings, templates, regexes, and re-exports', () => {
  const sample = `
    // import { fake } from './nope.js';
    /* export * from './also-nope.js'; */
    import * as THREE from 'three';
    import {
      World,
      SPAWN,
    } from '/v1js/world.js';
    export { helper } from './sub/helper.js';
    const text = "import { x } from './string.js';";
    const tpl = \`hello \${/['"]/.test(text)} import { y } from './tpl.js'\`;
    const re = /foo'bar"baz/;
  `;
  const scanned = scanModuleSpecifiers(sample);
  assert.deepEqual(scanned.statics.map((s) => s.value), ['three', '/v1js/world.js', './sub/helper.js']);
  assert.deepEqual(scanned.dynamics, []);

  const rewritten = rewriteModuleSource('workbench/js/v1-render.js', sample);
  assert.deepEqual(rewritten.deps, ['js/world.js', 'workbench/js/sub/helper.js']);
  assert.match(rewritten.code, /from 'three'/);
  assert.match(rewritten.code, /from '@deepend\/js\/world\.js'/);
  assert.match(rewritten.code, /from '@deepend\/workbench\/js\/sub\/helper\.js'/);
  assert.match(rewritten.code, /import \{ x \} from '\.\/string\.js'/);

  assert.throws(
    () => rewriteModuleSource('workbench/js/v1-render.js', "const x = import('./evil.js');"),
    /unsupported dynamic import/,
  );
});

test('delivery build produces a self-contained single HTML with vendored three, modules, JSON presets, and audio', () => {
  return withTempDir((dir) => {
    const outA = join(dir, 'out-a');
    const outB = join(dir, 'out-b');
    const existingDist = join(REPO, 'dist', 'index.html');
    const distBefore = existsSync(existingDist) ? readFileSync(existingDist) : null;

    const rA = runBuilder(['--out', outA]);
    assert.equal(rA.status, 0, `exit=${rA.status}\nstdout=${rA.stdout}\nstderr=${rA.stderr}`);
    const rB = runBuilder(['--out', outB]);
    assert.equal(rB.status, 0, `exit=${rB.status}\nstderr=${rB.stderr}`);

    const htmlA = readFileSync(join(outA, 'index.html'), 'utf8');
    const htmlB = readFileSync(join(outB, 'index.html'), 'utf8');
    assert.equal(htmlA, htmlB, 'delivery build must be byte-for-byte deterministic');

    if (distBefore) {
      assert.deepEqual(readFileSync(existingDist), distBefore, 'isolated --out must not alter repo dist/index.html');
    }

    // No external script/stylesheet/CDN/workbench links in the emitted HTML
    assert.doesNotMatch(htmlA, /<(?:script|link)\b[^>]*\b(?:src|href)\s*=\s*["']?(?:https?:)?\/\//i);
    assert.doesNotMatch(htmlA, /cdn\.jsdelivr\.net|unpkg\.com|\/rooms\.html|\/looks-api\//);
    assert.match(htmlA, /bootV1Render/);

    // Verify import map integrity
    const map = extractImportMap(htmlA);
    const entries = Object.entries(map.imports);
    assert.ok(entries.length >= 40, `expected full v1render module graph, got ${entries.length} entries`);
    assert.ok(map.imports.three, 'import map missing three');
    assert.ok(map.imports['@deepend/workbench/js/v1-render.js'], 'import map missing v1-render.js');
    assert.ok(map.imports['@deepend/workbench/js/v1-ui.js'], 'import map missing v1-ui.js');
    assert.ok(map.imports['@deepend/workbench/js/v1-landmarks.js'], 'import map missing v1-landmarks.js');
    assert.ok(map.imports['@deepend/workbench/js/v1-water.js'], 'import map missing v1-water.js');
    assert.ok(map.imports['@deepend/js/world.js'], 'import map missing js/world.js');
    assert.ok(map.imports['@deepend/js/audio.js'], 'import map missing js/audio.js');
    assert.equal(map.imports['@deepend/js/main.js'], undefined, 'old js/main.js must not be bundled as the new game');
    assert.equal(map.imports['@deepend/workbench/js/panel.js'], undefined, 'workbench dev panel must not be bundled');

    // Vendored Three.js matches byte-for-byte
    const threePrefix = 'data:text/javascript;base64,';
    assert.ok(map.imports.three.startsWith(threePrefix));
    const threeDecoded = Buffer.from(map.imports.three.slice(threePrefix.length), 'base64');
    assert.deepEqual(threeDecoded, Buffer.from(readFileSync(VENDOR, 'utf8').replaceAll('\r\n', '\n')), 'embedded three.js must match tools/vendor');

    // Every module uses data:text/javascript;base64 and every static import resolves inside import map
    const knownKeys = new Set(Object.keys(map.imports));
    for (const [spec, url] of entries) {
      assert.ok(url.startsWith(threePrefix), `${spec} is not a base64 JS data URL`);
      if (spec === 'three') continue;
      const src = Buffer.from(url.slice(threePrefix.length), 'base64').toString('utf8');
      const { statics } = scanModuleSpecifiers(src);
      for (const s of statics) {
        assert.ok(knownKeys.has(s.value), `module ${spec} imports unresolved specifier ${s.value}`);
      }
    }

    // Embedded JSON presets and rooms match source files
    const assets = extractAssets(htmlA);
    const expectedJson = [
      ['/looks/light/light-test-sky.json', 'workbench/looks/light/light-test-sky.json'],
      ['/looks/water/deep-demo.json', 'workbench/looks/water/deep-demo.json'],
      ['/looks/material/tilevar-demo.json', 'workbench/looks/material/tilevar-demo.json'],
      ['/looks/finish/neutral.json', 'workbench/looks/finish/neutral.json'],
      ['/looks/feel/mid.json', 'workbench/looks/feel/mid.json'],
      ['/rooms/k6-demo.room.json', 'workbench/rooms/k6-demo.room.json'],
      ['/rooms/pool12.room.json', 'workbench/rooms/pool12.room.json'],
    ];
    for (const [key, rel] of expectedJson) {
      assert.deepEqual(
        assets.json[key],
        JSON.parse(readFileSync(join(REPO, ...rel.split('/')), 'utf8')),
        `embedded JSON mismatch for ${key}`,
      );
    }

    // Embedded audio matches every mp3 listed in js/audio.js byte-for-byte
    const audioList = extractAudioFiles(readFileSync(join(REPO, 'js', 'audio.js'), 'utf8'));
    assert.deepEqual(Object.keys(assets.audio).sort(), audioList);
    for (const name of audioList) {
      const decoded = Buffer.from(assets.audio[name], 'base64');
      assert.deepEqual(decoded, readFileSync(join(REPO, 'audio', name)), `embedded audio mismatch for ${name}`);
    }
  });
});

test('delivery head router handles /the-deep-end/ subpath routes and default boot cleanly', () => {
  return withTempDir((dir) => {
    const out = join(dir, 'out');
    const res = runBuilder(['--out', out]);
    assert.equal(res.status, 0, res.stderr);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const routerCode = extractRouterScript(html);

    const runRouter = (urlStr, extra = {}) => {
      const u = new URL(urlStr);
      let replaced = null;
      let stopped = false;
      let fetched = null;
      const docEl = { innerHTML: '' };
      const statusEl = { textContent: '' };
      const ctx = {
        URL,
        URLSearchParams,
        setTimeout: () => 1,
        clearTimeout: () => {},
        AbortController,
        location: { href: u.href, search: u.search, hash: u.hash, replace: (next) => { replaced = next; } },
        document: {
          documentElement: docEl,
          getElementById: () => statusEl,
        },
        fetch: (target) => {
          fetched = target;
          return new Promise(() => {});
        },
        window: null,
      };
      ctx.window = ctx;
      ctx.window.stop = () => { stopped = true; };
      Object.assign(ctx.window, extra);
      vm.runInNewContext(routerCode, ctx);
      return { replaced, stopped, fetched, routed: Boolean(ctx.window.__deependRouted), statusText: statusEl.textContent };
    };

    const plain = runRouter('https://finalhope487.github.io/the-deep-end/');
    assert.equal(plain.replaced, null);
    assert.equal(plain.routed, false);

    const preCol = runRouter('https://finalhope487.github.io/the-deep-end/?v=pre-column#saved');
    assert.equal(preCol.replaced, 'legacy/pre-column/#saved');
    assert.equal(preCol.routed, true);

    const latest = runRouter('https://finalhope487.github.io/the-deep-end/?v=latest#a');
    assert.equal(latest.replaced, 'legacy/latest/#a');
    assert.equal(latest.routed, true);

    const noCol = runRouter('https://finalhope487.github.io/the-deep-end/?v=no-colonnade#b');
    assert.equal(noCol.replaced, 'legacy/no-colonnade/#b');
    assert.equal(noCol.routed, true);

    // Object.prototype key must not trigger a redirect
    const proto = runRouter('https://finalhope487.github.io/the-deep-end/?v=constructor');
    assert.equal(proto.replaced, null);
    assert.equal(proto.routed, false);

    // v3 phase route uses subpath-relative manifest URL and stops default boot
    const v3 = runRouter('https://finalhope487.github.io/the-deep-end/?gen=v3&phase=p0&v=latest');
    assert.equal(v3.stopped, true);
    assert.equal(v3.routed, true);
    assert.equal(v3.fetched, 'versions/p0/manifest.json');

    // Archived version guard skips router completely
    const archived = runRouter('https://finalhope487.github.io/the-deep-end/versions/p0/index.html?gen=v3&phase=p1', {
      __deependVersion: { phase: 'p0' },
    });
    assert.equal(archived.stopped, false);
    assert.equal(archived.replaced, null);
    assert.equal(archived.routed, false);
  });
});

test('AudioSys decodes embedded delivery audio without fetch and keeps fetch fallback without embedded assets', async () => {
  await withTempDir(async (dir) => {
    const out = join(dir, 'out');
    const res = runBuilder(['--out', out]);
    assert.equal(res.status, 0, res.stderr);
    const html = readFileSync(join(out, 'index.html'), 'utf8');
    const assets = extractAssets(html);

    const prevWindow = globalThis.window;
    const prevAssets = globalThis.__DEEPEND_ASSETS__;
    const prevFetch = globalThis.fetch;

    const makeFakeAC = (decodedSizes) => class FakeAudioContext {
      constructor() {
        this.sampleRate = 8000;
        this.currentTime = 0;
        this.destination = {};
      }
      resume() {}
      suspend() {}
      createGain() { return { gain: { value: 1, setTargetAtTime() {}, setValueAtTime() {} }, connect() {} }; }
      createDynamicsCompressor() {
        return { threshold: {}, knee: {}, ratio: {}, attack: {}, release: {}, connect() {} };
      }
      createConvolver() { return { buffer: null, connect() {} }; }
      createPanner() { return { positionX: {}, positionY: {}, positionZ: {}, connect() {} }; }
      createBuffer(ch, len) { return { getChannelData: () => new Float32Array(len) }; }
      createBufferSource() { return { playbackRate: {}, connect() {}, start() {}, stop() {} }; }
      decodeAudioData(buf, ok) {
        decodedSizes.push(buf.byteLength);
        ok({ duration: 1, sampleRate: 8000, getChannelData: () => new Float32Array(800) });
      }
    };

    try {
      // 1. Embedded delivery mode: zero fetch calls, all 14 mp3s decoded from memory
      const decodedSizes = [];
      let fetchCalls = 0;
      globalThis.window = { AudioContext: makeFakeAC(decodedSizes) };
      globalThis.__DEEPEND_ASSETS__ = assets;
      globalThis.fetch = () => { fetchCalls++; throw new Error('fetch must not be called when embedded audio exists'); };

      const sys = new AudioSys();
      sys.unlock();
      await new Promise((r) => setImmediate(r));

      assert.equal(fetchCalls, 0, 'embedded delivery audio must not invoke fetch');
      assert.equal(sys.failed, 0, 'embedded audio decoding had failures');
      assert.equal(Object.keys(sys.buf).length, 14, 'all 14 audio buffers must decode');
      assert.equal(decodedSizes.length, 14);

      // 2. Non-delivery fallback mode: uses fetch('audio/...')
      const fallbackUrls = [];
      globalThis.__DEEPEND_ASSETS__ = undefined;
      globalThis.window = { AudioContext: makeFakeAC([]) };
      globalThis.fetch = (url) => {
        fallbackUrls.push(url);
        return Promise.resolve({ ok: true, arrayBuffer: () => Promise.resolve(new ArrayBuffer(16)) });
      };

      const fallbackSys = new AudioSys();
      fallbackSys.unlock();
      await new Promise((r) => setImmediate(r));
      assert.equal(fallbackUrls.length, 14);
      assert.equal(Object.keys(fallbackSys.buf).length, 14);
      assert.ok(fallbackUrls.every((u) => u.startsWith('audio/') && u.endsWith('.mp3')));
    } finally {
      globalThis.window = prevWindow;
      globalThis.__DEEPEND_ASSETS__ = prevAssets;
      globalThis.fetch = prevFetch;
    }
  });
});

test('delivery builder rejects overlapping --out, bad flags, and missing required audio', () => {
  for (const badOut of [REPO, join(REPO, 'js'), join(REPO, 'workbench'), join(REPO, 'audio'), join(REPO, 'tools')]) {
    const r = runBuilder(['--out', badOut]);
    assert.equal(r.status, 1, `expected exit 1 for unsafe --out ${badOut}, got ${r.status}`);
  }

  const badFlag = runBuilder(['--nope', '1']);
  assert.equal(badFlag.status, 2, `expected usage exit 2, got ${badFlag.status}`);

  return withTempDir((dir) => {
    const copy = join(dir, 'repo');
    cpSync(join(REPO, 'js'), join(copy, 'js'), { recursive: true });
    cpSync(join(REPO, 'workbench', 'js'), join(copy, 'workbench', 'js'), { recursive: true });
    cpSync(join(REPO, 'workbench', 'looks'), join(copy, 'workbench', 'looks'), { recursive: true });
    cpSync(join(REPO, 'workbench', 'rooms'), join(copy, 'workbench', 'rooms'), { recursive: true });
    cpSync(join(REPO, 'audio'), join(copy, 'audio'), { recursive: true });
    cpSync(join(REPO, 'tools', 'vendor'), join(copy, 'tools', 'vendor'), { recursive: true });
    cpSync(join(REPO, 'tools', 'delivery-template.html'), join(copy, 'tools', 'delivery-template.html'));
    rmSync(join(copy, 'audio', 'pickup.mp3'));

    const missing = runBuilder(['--root', copy, '--out', join(dir, 'out')]);
    assert.equal(missing.status, 1, `expected exit 1 on missing audio, got ${missing.status}`);
    assert.match(missing.stderr, /pickup\.mp3/);
  });
});
