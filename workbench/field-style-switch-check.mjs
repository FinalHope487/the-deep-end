// The styles of open space in the settings of /field.html: a list of all, one switched off, the world made anew, and one stands where one
// stood; the others are still there, and "go and look" takes one to them. About a minute.   node workbench/field-style-switch-check.mjs [picture.png]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ALL } from '../js/styles/index.js';

const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.NODE_MODULES ?? path.join(here, '..', 'node_modules'), 'x.js')), { chromium } = require('@playwright/test'), port = 8153;
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, cond ? '' : JSON.stringify(extra)); if (!cond) fails++; };
const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), `--port=${port}`, '--idle=5'], { stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } }), errors = [];
  page.on('pageerror', (e) => errors.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
  await page.addInitScript(() => { Element.prototype.requestPointerLock = () => Promise.resolve(); Element.prototype.requestFullscreen = () => Promise.resolve(); });   // (the mouse stays the user's)
  const playing = () => page.waitForFunction(() => window.__field?.game?.playing && window.__field.ready, null, { timeout: 90000 });
  const styles = () => page.evaluate(() => window.__field.F.get(0, 0).forms.map((f) => f.form)), at = () => page.evaluate(() => { const p = window.__field.player; return [p.x, p.floorH, p.z]; });
  await page.goto(`http://127.0.0.1:${port}/field.html?seed=28`);
  await page.waitForFunction(() => window.__field, null, { timeout: 90000 });
  await page.locator('#title-go').click({ timeout: 60000 });
  await playing();
  const before = await styles();
  ok('all styles to begin with', before.includes('nave') && before.includes('panes'), before);
  const open = async () => { await page.locator('#gear').click(); await page.locator('summary', { hasText: '空間風格' }).click(); };
  await open();
  ok('a row for each', (await page.locator('#styles .style').count()) === ALL.length);
  ok('nothing to apply yet', await page.locator('#styles-apply').isHidden());
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
  await page.getByRole('button', { name: '去看拱廊水渠' }).click();
  await page.waitForTimeout(500);
  const stood = await at(), nave = await page.evaluate(() => window.__field.F.get(0, 0).forms.find((f) => f.form === 'nave'));
  ok('one is taken to it', Math.hypot(stood[0] - nave.x, stood[2] - nave.z) < 40, [stood, nave]);
  await page.locator('#gear').click();
  await page.getByRole('checkbox', { name: '拱廊水渠' }).uncheck();
  ok('now there is something to apply', await page.locator('#styles-apply').isVisible());
  await Promise.all([page.waitForEvent('load'), page.locator('#styles-apply').click()]);
  await playing();
  const after = await styles(), now = await at();
  ok('that one is gone, the others are not', !after.includes('nave') && after.join() === before.filter((v) => v !== 'nave').join(), after);
  ok('and one stands where one stood', Math.hypot(now[0] - stood[0], now[2] - stood[2]) < 3, [stood, now]);
  await open();
  ok('it is remembered, and cannot be visited', !(await page.getByRole('checkbox', { name: '拱廊水渠' }).isChecked()) && await page.getByRole('button', { name: '去看拱廊水渠' }).isHidden());
  await page.locator('#defaults').click();
  ok('defaults bring it back, once applied', (await page.getByRole('checkbox', { name: '拱廊水渠' }).isChecked()) && await page.locator('#styles-apply').isVisible());
  ok('no errors', !errors.length, errors);
} finally { await browser.close(); server.kill(); }
console.log('FAILS', fails);
process.exit(fails ? 1 : 0);
