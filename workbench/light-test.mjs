// Item 2: the comparison page of the light test. node workbench/light-test.mjs  ->  workbench/out/light-test/index.html (and table-full.png, table-low.png)
// Five views x three methods x two forms: picture, load time (median of 3), frame time, and the linear luminance of the darkest tenth,
// the median and the brightest tenth. The same cameras, light presets and size for all. The user chooses; this only measures.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '..'), out = path.join(here, 'out', 'light-test');
const VIEWS = [
  { id: 'a', sheet: 'light-test-a', name: 'A near dark (pool12)', ref: 'pool12.jpg' },
  { id: 'b', sheet: 'light-test-b', name: 'B ceiling panels (pool20)', ref: 'pool20.jpg' },
  { id: 'c', sheet: 'light-test-c', name: 'C window row (ppool12)', ref: 'ppool12.jpg' },
  { id: 'd', sheet: 'light-test-d', name: 'D two joined rooms (item 34)', ref: null },
  { id: 'e', sheet: 'dark-test-d3', name: 'E dark test room (extra)', ref: null },
];
const METHODS = [['m1', 'Method 1: bounce per vertex + live lamps'], ['m2', 'Method 2: light texture'], ['m3', 'Method 3: live lights only']];
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg' };
const roots = [['/vendor/', path.join(repo, 'tools', 'vendor')], ['/pictures/', path.join(repo, 'pictures')], ['/', here]];
const server = http.createServer((q, r) => {
  const url = decodeURIComponent(new URL(q.url, 'http://x').pathname);
  for (const [prefix, dir] of roots) {
    if (!url.startsWith(prefix)) continue;
    const f = path.resolve(dir, url === '/' ? 'index.html' : url.slice(prefix.length));
    if (!f.startsWith(dir + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
    r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(r);
    return;
  }
  r.writeHead(404); r.end();
});
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const base = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
fs.mkdirSync(out, { recursive: true });
const rows = [];
let gl = '';
try {
  for (const view of VIEWS) for (const [method] of METHODS) for (const quality of ['full', 'low']) {
    const loads = [];
    let shot, ft, lum;
    for (let i = 0; i < 3; i++) {
      const page = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const t0 = Date.now();
      await page.goto(`${base}/index.html?sheet=${view.sheet}&shot=1&method=${method}&quality=${quality}`);
      await page.waitForFunction(() => window.__wb && (window.__wb.ready || window.__wb.error), null, { timeout: 180000 });
      const err = (await page.evaluate(() => window.__wb.error)) || errors[0];
      if (err) throw new Error(`${view.sheet} ${method} ${quality}: ${err}`);
      loads.push(Date.now() - t0);
      if (i === 2) {
        gl = await page.evaluate(() => window.__wb.glRenderer);
        ft = await page.evaluate(() => window.__wb.measure(300, 30));
        shot = await page.evaluate(() => window.__wb.still(4.0));
        lum = await page.evaluate(async (url) => {
          const img = new Image(); img.src = url; await img.decode();
          const c = new OffscreenCanvas(img.width, img.height), g = c.getContext('2d'); g.drawImage(img, 0, 0);
          const d = g.getImageData(0, 0, img.width, img.height).data, lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
          const y = new Float64Array(d.length / 4);
          for (let k = 0; k < y.length; k++) y[k] = 0.2126 * lin(d[k * 4]) + 0.7152 * lin(d[k * 4 + 1]) + 0.0722 * lin(d[k * 4 + 2]);
          y.sort();
          const tenth = Math.floor(y.length / 10), mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
          return [mean(y.subarray(0, tenth)), y[y.length >> 1], mean(y.subarray(y.length - tenth))];
        }, shot);
      }
      await page.close();
    }
    const file = `${view.id}-${method}-${quality}.png`;
    fs.writeFileSync(path.join(out, file), Buffer.from(shot.split(',')[1], 'base64'));
    rows.push({ view: view.id, method, quality, file, load: loads.sort((a, b) => a - b)[1], mean: ft.mean, p99: ft.p99, lum });
    console.log(`${view.id} ${method} ${quality}: load ${rows.at(-1).load} ms, frame ${ft.mean.toFixed(2)}/${ft.p99.toFixed(2)} ms, luminance ${lum.map((v) => v.toFixed(4)).join(' / ')}`);
  }
  const refData = (f) => `data:image/jpeg;base64,${fs.readFileSync(path.join(repo, 'pictures', f)).toString('base64')}`;
  const cell = (r, src) => `<td><a href="${r.file}"><img src="${src}"></a><div>load ${(r.load / 1000).toFixed(1)} s · frame ${r.mean.toFixed(1)} ms (p99 ${r.p99.toFixed(1)})<br>dark/mid/bright ${r.lum.map((v) => v.toFixed(3)).join(' / ')}</div></td>`;
  const table = (quality, src) => `<h2>${quality === 'full' ? 'Full' : 'Low-cost form'}</h2><table><tr><th>View</th><th>Reference</th>${METHODS.map(([, n]) => `<th>${n}</th>`).join('')}</tr>${VIEWS.map((v) =>
    `<tr><th>${v.name}</th><td>${v.ref ? `<img src="${refData(v.ref)}">` : '—'}</td>${METHODS.map(([m]) => { const r = rows.find((x) => x.view === v.id && x.method === m && x.quality === quality); return cell(r, src(r)); }).join('')}</tr>`).join('')}</table>`;
  const notes = `<p>Measured in headless Chromium, ${gl}, 1200 × 900, one PC. Not measured on a phone. Luminance is linear, mean of the darkest tenth / median / mean of the brightest tenth.
References: pool12 0.006 / 0.041 / 0.67, ppool12 0.001 / 0.007 / 0.55, pool20 0.096 / 0.19 / 0.74.</p>
<ul><li>Water ambient: method 1 and 2 give each water vertex the gathered light at that place (walls block it); method 3 gives one ambient value plus the unblocked lights.</li>
<li>Method 3: only the sun casts shadows; the other lights pass through walls. Its low form has no corner shade.</li>
<li>Method 1 low form: no live lamps; the lamps' light remains only in the bounce. Method 2: no live lamps in either form.</li>
<li>Nothing was tuned per picture.</li></ul>`;
  const page = (body) => `<!doctype html><meta charset="utf-8"><title>Light test (item 2)</title><style>body{background:#111;color:#ddd;font:14px/1.4 sans-serif;margin:16px}table{border-collapse:collapse}td,th{border:1px solid #333;padding:4px;vertical-align:top;font-weight:normal}img{width:300px;display:block}th{max-width:180px}a{color:inherit}</style><h1>Light test (item 2)</h1>${body}`;
  fs.writeFileSync(path.join(out, 'index.html'), page(notes + table('full', (r) => r.file) + table('low', (r) => r.file)));
  const sheet = await browser.newPage({ viewport: { width: 1500, height: 900 } });
  for (const quality of ['full', 'low']) {
    const uri = (r) => `data:image/png;base64,${fs.readFileSync(path.join(out, r.file)).toString('base64')}`;
    await sheet.setContent(page(table(quality, uri)));
    await sheet.screenshot({ path: path.join(out, `table-${quality}.png`), fullPage: true });
  }
  console.log(`page: ${path.join(out, 'index.html')}`);
} finally {
  await browser.close();
  server.close();
}
