// Is the page all English where English is asked for, and the same world in both? Every text the code says has its English; no Chinese is left on
// the page in any of its screens; the walls have the same signs at the same places; a browser that knows Chinese gets Chinese; the switch works.
// Headless, no mouse. Half a minute.   node workbench/field-lang-check.mjs
import { spawn } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { ENGLISH } from './js/field-english.js';
import { ZONES, MARKED, LOOKS } from '../js/field-looks.js';
import { HALLS } from '../js/field-areas.js';

const at = (rel) => fileURLToPath(new URL(rel, import.meta.url)), port = 4600 + Math.floor(Math.random() * 300), HAN = /[\u3400-\u9fff]/;
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) fails++; };

// what the code says through t('…'), and the names it hands over
const said = new Set(); for (const f of readdirSync(at('./js/')).filter((q) => q.startsWith('field-'))) for (const m of readFileSync(at(`./js/${f}`), 'utf8').matchAll(/(?<![\w.])t\((?:\w+ \? )?'([^']+)'(?: : '([^']+)')?/g)) for (const q of m.slice(1)) if (q && HAN.test(q)) said.add(q);
for (const q of [...ZONES.flatMap((z) => [z.name, z.about]), ...Object.values(MARKED).map((m) => m.name), ...LOOKS.map((l) => l.name), ...Object.values(HALLS).map((h) => h.name)]) if (q) said.add(q);
const without = [...said].filter((q) => !ENGLISH[q]);
ok(`${said.size} texts have their English`, !without.length, without.slice(0, 8).join(' | '));

const server = spawn(process.execPath, [at('serve.mjs'), `--port=${port}`, '--idle=5'], { stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] }), errors = [];
async function open(query, locale, kept = null) {
  const page = await (await browser.newContext({ locale, viewport: { width: 800, height: 500 } })).newPage();
  page.on('pageerror', (e) => { if (!/ResizeObserver/.test(e.message)) errors.push(e.message); });
  await page.addInitScript(() => { Element.prototype.requestPointerLock = Element.prototype.requestFullscreen = () => Promise.resolve(); });
  if (kept) await page.addInitScript((s) => localStorage.setItem('field-save', s), JSON.stringify(kept));
  await page.goto(`http://127.0.0.1:${port}/field.html${query}`);
  await page.waitForFunction(() => window.__field, null, { timeout: 90000 });
  return page;
}
// every text on the page, shown or not, and what it says to who cannot see it, but for the names languages call themselves by
const left = (page) => page.evaluate(() => { const out = [], own = (el) => el?.closest('[lang="zh"], script, style'), walk = document.createTreeWalker(document.body, 4); while (walk.nextNode()) if (/[\u3400-\u9fff]/.test(walk.currentNode.data) && !own(walk.currentNode.parentElement)) out.push(walk.currentNode.data.trim()); for (const el of document.querySelectorAll('[aria-label]')) if (/[\u3400-\u9fff]/.test(el.getAttribute('aria-label'))) out.push(el.getAttribute('aria-label')); return out; });
const begin = async (page) => { await page.locator('#title-go').click({ timeout: 60000 }); await page.waitForFunction(() => window.__field.game.playing && window.__field.ready, null, { timeout: 120000 }); };
const signs = (page) => page.evaluate(() => window.__field.F.areas[0].giants.map((g) => [g.kind, g.id ?? '', g.x, g.y, g.z, g.w, g.h].join()).join(';'));

const english = async () => {
  const page = await open('?seed=28&test=1&panel=1', 'de-DE');
  ok('a browser without Chinese gets English', (await page.evaluate(() => document.documentElement.lang)) === 'en' && (await page.locator('#title-settings').textContent()) === 'Settings');
  const title = await left(page); ok('no Chinese on the title', !title.length, title.slice(0, 5).join(' | '));
  await begin(page); await page.waitForFunction(() => document.querySelector('#place b')?.textContent, null, { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => window.__field.game.title.end({ minutes: 12, distance: 3100, slides: 2 }));
  const game = await left(page); ok('nor in the game, its panels and its end', !game.length, game.slice(0, 8).join(' | '));
  ok('the place has said its name', Boolean(await page.locator('#place b').textContent()), await page.locator('#place').textContent());
  return signs(page);
};
const chinese = async () => {
  const page = await open('?seed=28&test=1', 'zh-TW');
  ok('a browser with Chinese gets Chinese', (await page.locator('#title-settings').textContent()) === '設定' && (await page.locator('#title h1').textContent()) === '深水區');
  await begin(page); const all = await signs(page);
  const other = await open('', 'zh-TW'); await other.locator('#title .other').click(); await other.waitForFunction(() => document.documentElement.lang === 'en', null, { timeout: 30000 });
  ok('the switch on the title turns it', /lang=en/.test(other.url()) && (await other.evaluate(() => localStorage.getItem('field-lang'))) === 'en');
  // (a world asked for while another is saved is not kept: one is told before it is lost, and may stay)
  const loose = await open('?seed=28', 'zh-TW', { v: 1, seed: 7, at: null, goal: 0, seconds: 9, distance: 9, slides: 0 }); await begin(loose);
  let asked = ''; loose.once('dialog', (d) => { asked = d.message(); return d.dismiss(); });
  await loose.evaluate(() => { const s = document.querySelector('#settings [data-speak]'); s.value = 'en'; s.dispatchEvent(new Event('change')); });
  ok('a game that is not kept is not lost unasked', /沒有存檔/.test(asked) && (await loose.evaluate(() => document.documentElement.lang !== 'en' && document.querySelector('#settings [data-speak]').value === 'zh')), asked);
  return all;
};
const [a, b] = await Promise.all([english(), chinese()]);
ok('the same signs hang at the same places', a === b && a.length > 100);
ok('no errors on the page', !errors.length, errors.slice(0, 2).join(' | '));
await browser.close(); server.kill();
console.log(fails ? `FAILS ${fails}` : 'PASS field-lang-check');
process.exitCode = fails ? 1 : 0;
