// The settings of /field.html say how to change to another graphics card, only on Windows, on a chip that is part of the processor and
// while it has been too slow. The name of the card and the pace are made up here. About a minute.   node workbench/field-card-check.mjs [folder for pictures]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.NODE_MODULES ?? path.join(here, '..', 'node_modules'), 'x.js')), { chromium } = require('@playwright/test'), port = 8157;
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : JSON.stringify(extra)); if (!cond) fails++; };
const IRIS = 'ANGLE (Intel, Intel(R) Iris(R) Xe Graphics (0x0000A7A0) Direct3D11 vs_5_0 ps_5_0, D3D11)', RTX = 'ANGLE (NVIDIA, NVIDIA GeForce RTX 4060 Laptop GPU (0x000028E0) Direct3D11 vs_5_0 ps_5_0, D3D11)';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0.0.0 Safari/537.36', MAC = WINDOWS.replace('Windows NT 10.0; Win64; x64', 'Macintosh; Intel Mac OS X 10_15_7');
const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), `--port=${port}`, '--idle=5'], { stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errors = [];
async function start(card, userAgent, viewport = { width: 320, height: 568 }) {
  const page = await browser.newPage({ viewport, userAgent });
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((name) => {
    Element.prototype.requestPointerLock = Element.prototype.requestFullscreen = () => Promise.resolve();   // (the mouse stays the user's)
    const real = window.WebGL2RenderingContext.prototype.getParameter;
    window.WebGL2RenderingContext.prototype.getParameter = function (what) { return what === 0x9246 ? name : real.call(this, what); };
    // the time a frame is told: `pace` of them to a second, however fast they are drawn
    const raf = window.requestAnimationFrame.bind(window);
    let at = performance.now(), shown = 0; window.pace = 60;
    window.requestAnimationFrame = (fn) => raf((t) => { if (t !== shown) { shown = t; at += 1000 / window.pace; } fn(at); });
  }, card);
  await page.goto(`http://127.0.0.1:${port}/field.html?seed=28`);
  await page.waitForFunction(() => window.__field, null, { timeout: 90000 });
  await page.locator('#title-go').click({ timeout: 60000 });
  await page.waitForFunction(() => window.__field.game.playing && window.__field.ready, null, { timeout: 90000 });
  return page;
}
const run = (page, pace, seconds) => page.evaluate(([pace, frames]) => new Promise((done) => {
  window.pace = pace;
  const count = () => { if (frames-- > 0) requestAnimationFrame(count); else done(); };
  count();
}), [pace, pace * seconds]);
const says = async (page) => { await page.locator('#gear').click(); return page.locator('#card').isVisible(); };
const shut = (page) => page.locator('#resume').click();
try {
  await Promise.all([
    (async () => {
      const page = await start(IRIS, WINDOWS);
      await run(page, 60, 3);
      ok('nothing while it runs well', !(await says(page))); await shut(page);
      await run(page, 25, 2);
      ok('nothing for a short stall', !(await says(page))); await shut(page);
      await run(page, 25, 6);
      ok('slow on a chip that is part of the processor: how to change', await says(page));
      ok('and it is in sight, however far down the settings were left', await page.evaluate(() => {
        const card = document.getElementById('card').getBoundingClientRect(), box = document.querySelector('.panel').getBoundingClientRect();
        return card.top >= box.top && card.bottom <= box.bottom;
      }));
      ok('it fits a narrow window', await page.evaluate(() => { const box = document.querySelector('.panel'); return box.scrollWidth <= box.clientWidth && document.documentElement.scrollWidth <= innerWidth; }));
      if (process.argv[2]) await page.screenshot({ path: path.join(process.argv[2], 'card-narrow.png') });
      if (process.argv[2]) { await page.setViewportSize({ width: 1100, height: 800 }); await page.screenshot({ path: path.join(process.argv[2], 'card-wide.png') }); await page.setViewportSize({ width: 320, height: 568 }); }
      await shut(page);
      await run(page, 50, 30);
      ok('gone once it runs well again', !(await says(page)));
    })(),
    (async () => { const page = await start(RTX, WINDOWS); await run(page, 25, 8); ok('nothing on a card of its own', !(await says(page))); await page.close(); })(),
    (async () => { const page = await start(IRIS, MAC); await run(page, 25, 8); ok('nothing where the steps would not hold', !(await says(page))); await page.close(); })(),
  ]);
  ok('no errors', !errors.length, errors);
} finally { await browser.close(); server.kill(); }
console.log('FAILS', fails);
process.exit(fails ? 1 : 0);
