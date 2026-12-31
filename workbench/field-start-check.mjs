// Loading /field.html and beginning anew: is what was made before the same as what is made, does the bar only go forward, does a new
// game begin on the same page in the very world a fresh page would show, does one get on from a far place, does it work without areas made before,
// and what does one meet who is at a border before the next area is made.
//   node workbench/field-start-check.mjs [pack] [bar] [kept] [ahead] [again] [far] [make] [border]      all of them beside each other when none is named; some five minutes, `again` alone four to six
// (again: run node workbench/field-worlds.mjs first)
/* global indexedDB */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chromium } from 'playwright';
import { freeze, thaw } from './js/field-pack.js';
import { Loading, Making, told } from './js/field-progress.js';
import { EXIT_MARK } from '../js/field-areas.js';

const PORT = 8417, URL0 = `http://127.0.0.1:${PORT}/field.html`, LIMIT = 170000;
let browser;
async function open(address, save = null, viewport = { width: 960, height: 540 }) {
  const page = await (await browser.newContext({ viewport })).newPage(), wrong = [];
  page.on('pageerror', (e) => wrong.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()); });
  await page.addInitScript((s) => {
    if (s && !sessionStorage.getItem('begun')) { localStorage.setItem('field-save', JSON.stringify(s)); sessionStorage.setItem('begun', '1'); }
    window.__bars = []; window.__asked = [];   // (what areas are asked for, and whether there was a world by then)
    const post = Worker.prototype.postMessage; Worker.prototype.postMessage = function (m, ...more) { if (m.area) window.__asked.push([m.area.i, m.area.j, Boolean(m.frozen), Boolean(window.__field)]); return post.call(this, m, ...more); };
    setInterval(() => { for (const id of ['title-load', 'fade-load']) { const el = document.getElementById(id); if (el && !el.hidden && el.innerText !== window.__bars.at(-1)) window.__bars.push(el.innerText); } }, 50);
  }, save);
  await page.goto(address);
  return { page, wrong, free: () => page.waitForFunction(() => window.__field && !document.getElementById('title-go').disabled, null, { timeout: LIMIT }), playing: () => page.waitForFunction(() => window.__field?.game?.playing && window.__field.ready, null, { timeout: LIMIT }) };
}
// the world about the player: every corner of every tile within 40 m, the lamps and the first signs
const about = (page) => page.evaluate(() => {
  const { F, built, player } = window.__field, sum = (a) => { let h = 7; for (const v of a) { h = Math.imul(h ^ Math.round(v * 1000), 0x9e3779b1); h ^= h >>> 15; } return h >>> 0; }, out = {};
  for (const [k, b] of built) if (Math.hypot(b.cx * 16 + 8 - player.x, b.cz * 16 + 8 - player.z) < 40) out[k] = sum(b.near.pos);
  return { seed: F.seed, start: F.start, areas: F.areas.length, lamps: F.lamps.length, marks: F.marks.length, posts: F.by.size, bright: window.__field.uniforms.dim.value, chunks: Object.entries(out).sort() };
});

// a save far from the start, in a world like that of any player: none of those whose first area was made beforehand
const FAR = { v: 1, seed: 999, at: { x: 30.5, y: 0, z: -290.5, yaw: 0 }, goal: 1, seconds: 60, distance: 100, slides: 0 };
const CASES = {
  pack() {
    const same = { x: 1 }, rows = Float64Array.from({ length: 7000 }, (_, i) => (i % 7 ? Math.sin(i % 5) : i * 0.1)), rare = Float32Array.from([NaN, -0, 0, Infinity, 1.5]);
    const all = { a: [same, same, null, undefined, NaN, -0, -Infinity, '', 'list', true], m: new Map([[3, [same]], ['k', new Set([1, 'b'])]]), rows, rare, none: new Uint8Array(0), big: new Uint32Array([4294967295, 0]), int: new Int32Array([-5]) };
    all.self = all.a;
    const got = thaw(freeze(all, new Map([[rows, 7]])));
    assert.deepStrictEqual(got, all); assert.equal(got.a[0], got.m.get(3)[0]); assert.equal(got.self, got.a);
    assert.throws(() => freeze({ f() {} })); assert.throws(() => thaw(freeze(all).slice(0, -9)));
  },
  bar() {
    const m = new Making(0), l = new Loading();
    l.begin('make', 0, m);
    let last = -1;
    for (let t = 0; t <= 20; t += 0.1) {
      if (Math.abs(t - 4) < 0.01) m.step(0.4, 0.6, t);
      if (Math.abs(t - 5) < 0.01) m.step(0, 0.1, t);   // a hall that did not fit: it begins again
      if (Math.abs(t - 12) < 0.01) m.step(0.6, 0.9, t);
      const at = l.read(t);
      assert.ok(at.share >= last && at.share < 0.88, `${t}: ${at.share} after ${last}`); last = at.share;
    }
    assert.match(told(l.read(13)), /^生成世界 \d+%・約剩 \d+ 秒$/);
    l.laid(1, 4); assert.ok(l.read(21).share > last); l.laid(4, 4); assert.equal(l.read(22).text, '點亮燈光');
    l.end(); l.laid(1, 4); assert.equal(l.read(23), null);
  },
  async again() {
    const { page, wrong, free, playing } = await open(URL0), born = await page.evaluate(() => performance.timeOrigin);
    await free(); await page.click('#title-go'); await playing();
    const was = await about(page);
    await page.evaluate(() => document.getElementById('gear').click()); await page.click('#to-menu'); await page.click('#title-fresh'); await page.click('#title-yes');
    await page.waitForFunction((s) => window.__field.F.seed !== s, was.seed, { timeout: LIMIT }); await playing();
    const now = await about(page);
    assert.equal(await page.evaluate(() => performance.timeOrigin), born, 'it is still the same page');
    const other = await open(`${URL0}?seed=${now.seed}`);
    await other.free(); await other.page.click('#title-go'); await other.playing();
    assert.deepEqual(now, await about(other.page), 'the world begun anew is the one a fresh page shows');
    // through the door (put before one's feet, in the place of the real one, which is there already where the game began near its area), then back to the title: again another world, and one can go
    await page.evaluate((exit) => { const { F, player } = window.__field, x = player.x - 0.5, z = player.z - 0.5, y = player.floorH; F.marks = F.marks.filter((m) => m.n !== exit); F.marks.push({ n: exit, x, y, z, at: [x, y, z], step: 1, out: { x, y, z } }); }, EXIT_MARK);
    await page.waitForSelector('#end:not([hidden])', { timeout: LIMIT }); await page.click('#end-menu');
    await page.waitForFunction((s) => window.__field.F.areas.length && window.__field.F.seed !== s, now.seed, { timeout: LIMIT }); await free(); await page.click('#title-go'); await playing();
    assert.equal(await page.evaluate(() => performance.timeOrigin), born);
    assert.deepEqual([...wrong, ...other.wrong], []);
  },
  // which areas the browser keeps: never does one go that is in the world now, else the one longest not used
  async kept() {
    const page = await (await browser.newContext()).newPage();
    await page.goto(URL0.replace('field.html', 'js/field-kept.js'));
    const left = await page.evaluate(async () => {
      const { keepArea, keptArea, areaKey, shrink } = await import('/js/field-kept.js'), key = (i, seed = 5) => areaKey('v', seed, i, 0, [1, 2]), later = () => new Promise((r) => { setTimeout(r, 5); });
      await keepArea(areaKey('old', 5, 0, 0, [1, 2]), new Uint8Array([9])); await later();
      for (let i = 0; i < 16; i++) { await keepArea(key(i), await shrink(new Uint8Array([i]))); await later(); }
      await keptArea(key(1)); await later();   // (read: used again)
      for (let i = 16; i < 19; i++) { await keepArea(key(i), await shrink(new Uint8Array([i])), [[0, 0], [i, 0]]); await later(); }
      const out = [];
      for (let i = 0; i < 19; i++) { const got = await keptArea(key(i)); if (got) out.push(new Uint8Array(got)[0]); }
      return [out, await keptArea(areaKey('old', 5, 0, 0, [1, 2]))];
    });
    assert.deepEqual(left, [[0, 1, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18], null]);
  },
  // going on far away: both areas are asked for before there is a world. A phone (lower than 600) has the first made before it asks for the other
  async ahead() {
    const asked = async (height) => { const { page } = await open(URL0, FAR, { width: 1280, height }); await page.waitForFunction(() => window.__asked.length > 0, null, { timeout: LIMIT }); await page.waitForTimeout(1500); const got = await page.evaluate(() => window.__asked); await page.context().close(); return got; };
    assert.deepEqual(await asked(720), [[0, 0, false, false], [0, -1, false, false]]);
    assert.deepEqual(await asked(540), [[0, 0, false, false]]);
  },
  async far() {
    const { page, wrong, free, playing } = await open(URL0, FAR);
    const begun = Date.now();
    await free(); await page.click('#title-go');
    await page.waitForFunction(() => /生成世界 \d+%・約剩/.test(document.getElementById('fade-load').innerText), null, { timeout: LIMIT });
    assert.ok(Number(await page.evaluate(() => getComputedStyle(document.getElementById('fade-load')).opacity)) > 0.9, 'the bar is seen in the dark');
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/far.png` });
    await playing();
    // the next time it is there at once, and it is the same
    const first = (Date.now() - begun) / 1000, was = await about(page);
    await page.waitForFunction(() => new Promise((ok) => { const q = indexedDB.open('field-areas', 1); q.onsuccess = () => { const db = q.result, n = db.transaction('areas').objectStore('areas').count(); n.onsuccess = () => { db.close(); ok(n.result > 1); }; }; }), null, { timeout: LIMIT, polling: 500 });
    await page.reload(); const t = Date.now();
    await free(); await page.click('#title-go'); await playing();
    const took = (Date.now() - t) / 1000, now = await about(page);
    console.log(`  (far: ${first.toFixed(0)} s, ${took.toFixed(0)} s the second time)`);
    assert.deepEqual(await page.evaluate(() => window.__asked.slice(0, 2)), [[0, 0, true, false], [0, -1, true, false]], 'both are read');
    assert.deepEqual((await page.evaluate(() => window.__bars)).filter((s) => s.startsWith('生成')), [], 'nothing is made a second time');
    assert.deepEqual(now.chunks, was.chunks); assert.ok(took < first / 2, `${took} s after ${first} s`);
    assert.deepEqual(wrong, []);
  },
  // quicker than the maker: one meets a wall, is told why, and goes on once the area is there. The others are made too, but not put into the world
  async border() {
    const { page, wrong, free, playing } = await open(`${URL0}?seed=28`), step = async (ms) => { await page.keyboard.down('KeyW'); await page.waitForTimeout(ms); await page.keyboard.up('KeyW'); return page.evaluate(() => { const { F, player: p } = window.__field; return F.areaAt(Math.floor(p.x), Math.floor(p.z)).area.i; }); };
    await free(); await page.click('#title-go'); await playing();
    await page.evaluate(() => { const { F, go, player } = window.__field, g = F.areas[0].gates.find((q) => q.dir[0] === 1), [dx, dz] = g.dir, x = g.x + 0.5 - dx * 8, z = g.z + 0.5 - dz * 8; go({ ...F.footing(x, z, player.floorH), yaw: Math.atan2(-dx, -dz) }); });
    await page.waitForFunction(() => window.__field.near, null, { timeout: LIMIT });
    const note = () => page.evaluate(() => { const n = document.getElementById('note'); return n.hidden ? null : n.textContent; });
    assert.equal(await step(3000), 0);
    assert.match(String(await note()), /^前方還在生成/);
    await page.waitForFunction(() => window.__field.F.get(1, 0), null, { timeout: LIMIT }); await page.waitForTimeout(1500);
    assert.equal(await note(), null); assert.equal(await step(5000), 1, 'the way is open');
    await page.waitForFunction(() => window.__field.stock.held.size > 1, null, { timeout: LIMIT });
    assert.ok(await page.evaluate(() => window.__field.F.areas.length) < 4);
    assert.deepEqual(wrong, []);
  },
  async make() {
    const { page, wrong, free } = await open(`${URL0}?seed=999`);
    await page.waitForFunction(() => /生成世界 \d+%・約剩/.test(document.getElementById('title-load').innerText), null, { timeout: LIMIT });
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/make.png` });
    await free();
    const shares = (await page.evaluate(() => window.__bars)).filter((t) => t.startsWith('生成')).map((t) => parseInt(t.split(' ')[1], 10));
    assert.ok(shares.length > 20 && shares.every((v, i) => !i || v >= shares[i - 1]), 'it goes forward, often');
    assert.deepEqual(wrong, []);
  },
};

const names = process.argv.slice(2).filter((n) => CASES[n]), run = names.length ? names : Object.keys(CASES), server = spawn(process.execPath, ['workbench/serve.mjs', `--port=${PORT}`], { stdio: 'ignore', windowsHide: true });
try {
  if (run.some((n) => !['pack', 'bar'].includes(n))) {
    for (let n = 0; n < 50 && !(await fetch(URL0).catch(() => null)); n++) await new Promise((r) => { setTimeout(r, 100); });
    browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
  }
  await Promise.all(run.map(async (n) => { const t = Date.now(); try { await CASES[n](); console.log(`PASS ${n} ${((Date.now() - t) / 1000).toFixed(0)} s`); } catch (e) { process.exitCode = 1; console.log(`FAIL ${n}: ${e.message.slice(0, 700)}`); } }));
} finally { await browser?.close(); server.kill(); }
