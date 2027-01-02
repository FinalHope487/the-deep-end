// The record of the rounds on the title of /field.html: nothing at first; then what has been seen, the rest blacked out; a new game takes a
// world with more that is new; and being in a place writes it down. Headless. Half a minute.   node workbench/field-rounds-check.mjs [picture]
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.NODE_MODULES ?? path.join(here, '..', 'node_modules'), 'x.js')), { chromium } = require('@playwright/test'), port = 8162;
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) fails++; };
const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), `--port=${port}`, '--idle=5'], { stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] }), errors = [];
const open = async (had, query = '', viewport = { width: 900, height: 700 }) => {
  const page = await (await browser.newContext({ viewport })).newPage(); page.on('pageerror', (e) => { if (!/ResizeObserver/.test(e.message)) errors.push(e.message); });
  await page.addInitScript((had) => { Element.prototype.requestPointerLock = Element.prototype.requestFullscreen = () => Promise.resolve(); if (had && !localStorage.getItem('field-rounds')) localStorage.setItem('field-rounds', JSON.stringify(had)); }, had);
  await page.goto(`http://127.0.0.1:${port}/field.html${query}`); await page.waitForFunction(() => window.__field, null, { timeout: 90000 }); return page;
};
const HAD = { 'black-pool': 1, 'hung-pool': 3, 'guard-tower': 1, 'slow-orbit': 1, 'red-steam': 1, sunset: 1, nonsense: 1 };
await Promise.all([(async () => {
  const page = await open(null, '?seed=28');
  ok('one who has seen nothing finds no record', await page.locator('#title-rounds').isHidden());
  await page.locator('#title-go').click({ timeout: 60000 }); await page.waitForFunction(() => window.__field.game.playing && window.__field.ready, null, { timeout: 120000 });
  const id = await page.evaluate(async () => { const f = window.__field, q = f.named.list()[0], v = f.named.view(q); f.place(q.x, q.y, q.z, 0); if (!(await new Promise((done) => setTimeout(() => done(f.here.look.marked), 1500))) && v) f.place(v.x, v.y, v.z, v.yaw); await new Promise((done) => setTimeout(done, 1500)); return q.form; });
  const kept = await page.evaluate(() => JSON.parse(localStorage.getItem('field-rounds') ?? '{}'));
  ok('being there writes it down', kept[id] > 0, `${id} ${JSON.stringify(kept)}`);
})(), (async () => {
  const page = await open(HAD, '', { width: 390, height: 780 });
  await page.locator('#title-rounds').click({ timeout: 60000 });
  const rows = await page.locator('#rounds-rows tr').allInnerTexts(), sum = await page.locator('#rounds-sum').innerText();
  ok('the sheet has all of them, and what was seen by its name', rows.length === 20 && rows.filter((t) => t.includes('已確認')).length === 6 && /6 \/ 20/.test(sum), sum);
  ok('both ways of one place stand in it', rows.some((t) => t.includes('；')));
  ok('it fits on a phone', await page.evaluate(() => { const d = document.getElementById('rounds'); return d.scrollWidth <= d.clientWidth + 1; }));
  if (process.argv[2]) await page.screenshot({ path: process.argv[2] });
  const fresh = await page.evaluate(async () => { const { freshSeed } = await import('/js/field-rounds.js').catch(() => import('./js/field-rounds.js')), { dealOf } = await import('/v1js/field-deal.js'), had = JSON.parse(localStorage.getItem('field-rounds')), old = (s) => [...dealOf(s).rare, ...dealOf(s).named.map((q) => q[0])].filter((id) => had[id]).length, mean = (a) => a.reduce((x, y) => x + y, 0) / a.length; return [mean([...Array(40)].map(() => old(freshSeed()))), mean([...Array(200)].map((_, k) => old(k * 7919)))]; });
  ok('a new game takes a world with less that one knows', fresh[0] < fresh[1] - 0.7, `${fresh.map((v) => v.toFixed(1)).join(' instead of ')}`);
})()]);
ok('no error in the page', !errors.length, errors.slice(0, 2).join(' | '));
await browser.close(); server.kill(); console.log(`FAILS ${fails}`); process.exitCode = fails ? 1 : 0;
