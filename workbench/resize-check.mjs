// A resized viewer draws what a freshly loaded one of that size draws (the water's mirror target follows the window).
//   node workbench/resize-check.mjs
// Not part of feel-check: it needs a browser with a GPU or WebGL. Every page gets its own browser: pages that share one gave
// differences of their own.
import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const here = path.dirname(fileURLToPath(import.meta.url));
const server = spawn(process.execPath, [path.join(here, 'shots.mjs'), 'lamp-gallery', '--serve']);
const base = await new Promise((ok, fail) => {
  const late = setTimeout(() => { server.kill(); fail(new Error('the server printed no address within 60 s')); }, 60000);
  server.stdout.on('data', (d) => { const m = String(d).match(/http:\/\/127\.0\.0\.1:\d+/); if (m) { clearTimeout(late); ok(m[0]); } });
  server.on('error', fail);
  server.on('exit', (code) => fail(new Error(`server exited with ${code}`)));
});

let fails = 0, total = 0;
const report = (name, ok, detail) => { total++; if (!ok) fails++; console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  (' + detail + ')' : ''}`); };
const errors = [], browsers = [];
async function open(width, height, query, held) {
  const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
  browsers.push(browser);
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => { if (m.type() === 'error' && !m.text().includes('404')) errors.push(m.text()); });
  if (held) await page.route('**/js/panel.js', async (route) => { await held; await route.continue(); }); // the viewer is ready but still waiting for the panel
  await page.goto(`${base}/index.html?${query}`);
  await page.waitForFunction(() => window.__wb && (window.__wb.ready || window.__wb.error), null, { timeout: 120000 });
  const err = await page.evaluate(() => window.__wb.error);
  if (err) throw new Error(`viewer error (${query}): ${err}`);
  return page;
}
async function resize(page, width, height) {
  await page.setViewportSize({ width, height });
  // a viewer that never takes the new size is reported by the comparison, not by a crash
  await page.waitForFunction(([w, h]) => document.getElementById('view').width === w && document.getElementById('view').height === h, [width, height], { timeout: 15000 }).catch(() => {});
}
// the walker sets the body down after the load, so the picture is taken only once the camera has stopped moving
async function still(page) {
  await page.waitForFunction(() => {
    const at = window.__wb.camera.position.toArray().map((v) => v.toFixed(7)).join();
    if (at !== window.__at) { window.__at = at; window.__since = performance.now(); }
    return performance.now() - window.__since > 1000;
  }, null, { polling: 100, timeout: 60000 });
  return page.evaluate(() => window.__wb.still(4.0));
}
// pixels that differ by more than 2 levels in some channel
const diff = (page, a, b) => page.evaluate(async ([a, b]) => {
  const data = async (url) => { const i = new Image(); i.src = url; await i.decode(); const c = new OffscreenCanvas(i.width, i.height).getContext('2d'); c.drawImage(i, 0, 0); return c.getImageData(0, 0, i.width, i.height).data; };
  const [x, y] = [await data(a), await data(b)];
  if (x.length !== y.length) return -1;
  let n = 0;
  for (let k = 0; k < x.length; k += 4) if (Math.max(Math.abs(x[k] - y[k]), Math.abs(x[k + 1] - y[k + 1]), Math.abs(x[k + 2] - y[k + 2])) > 2) n++;
  return n;
}, [a, b]);

const CASES = [
  { name: 'one water level, window made narrower', query: 'sheet=lamp-gallery&camera=lamps-wet', from: [900, 700], to: [600, 800] },
  { name: 'one water level, window made wider', query: 'sheet=lamp-gallery&camera=lamps-wet', from: [600, 800], to: [900, 700] },
  { name: 'two water levels', query: 'sheet=two-pools', from: [900, 700], to: [600, 800] },
  { name: 'resize while the panel loads', query: 'sheet=lamp-gallery&camera=lamps-wet&panel=1', from: [900, 700], to: [600, 800], holdPanel: true },
  { name: 'water built again after the resize', query: 'sheet=lamp-gallery&camera=lamps-wet', from: [900, 700], to: [600, 800], after: () => window.__wb.setMethod('m2') },
];
try {
  for (const c of CASES) {
    let release; const held = c.holdPanel ? new Promise((ok) => { release = ok; }) : null;
    const resized = await open(...c.from, c.query, held), fresh = await open(...c.to, c.query), dry = await open(...c.to, `${c.query}&view=no-water`);
    if (held) { await resized.setViewportSize({ width: c.to[0], height: c.to[1] }); await resized.waitForTimeout(500); release(); }
    await resize(resized, ...c.to);
    if (c.after) for (const p of [resized, fresh, dry]) await p.evaluate(c.after);
    const a = await still(resized), b = await still(fresh);
    // the control: the picture shows enough water for a wrong mirror to be seen
    const water = await diff(fresh, b, await still(dry));
    report(`${c.name}: the picture has water in it`, water > 5000, `${water} pixels`);
    const n = await diff(fresh, a, b);
    report(`${c.name}: resized equals freshly loaded`, n >= 0 && n < 100, `${n} pixels differ`);
    while (browsers.length) await browsers.pop().close();
  }
  report('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
} finally {
  for (const b of browsers) await b.close();
  server.kill();
}
console.log(`\n${total - fails}/${total} checks passed`);
process.exit(fails ? 1 : 0);
