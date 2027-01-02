// What one's own body does in /field.html: things on the water give way to it and are never walked through, and the jump of the test
// version brings nobody where he could not walk. And when one is led on to somewhere else, no sign that can be read still says the old way. Headless, the mouse is left alone. About a minute.   node workbench/field-body-check.mjs
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), require = createRequire(path.join(process.env.NODE_MODULES ?? path.join(here, '..', 'node_modules'), 'x.js')), { chromium } = require('@playwright/test'), port = 8161;
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(cond ? 'PASS' : 'FAIL', name, extra); if (!cond) fails++; };
const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), `--port=${port}`, '--idle=5'], { stdio: ['ignore', 'pipe', 'ignore'] });
await new Promise((r) => server.stdout.once('data', r));
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] }), errors = [];
async function start(more) {
  const page = await browser.newPage({ viewport: { width: 640, height: 400 } });
  page.on('pageerror', (e) => { if (!/ResizeObserver/.test(e.message)) errors.push(e.message); });
  await page.addInitScript(() => { Element.prototype.requestPointerLock = Element.prototype.requestFullscreen = () => Promise.resolve(); });
  await page.goto(`http://127.0.0.1:${port}/field.html?seed=28${more}`);
  await page.waitForFunction(() => window.__field, null, { timeout: 90000 });
  await page.locator('#title-go').click({ timeout: 60000 });
  await page.waitForFunction(() => window.__field.game.playing && window.__field.ready, null, { timeout: 120000 });
  return page;
}
// what the body does for so long, frame by frame, with these keys down; where frames are slow, until it has come down again
const watch = (page, ms) => page.evaluate((ms) => new Promise((done) => { const p = window.__field.player, out = [], end = performance.now() + ms; const look = () => { out.push([p.x, p.y - 1.6, p.z, p.floorH]); if (performance.now() < end || (p.air && performance.now() < end + 8000)) requestAnimationFrame(look); else done(out); }; look(); }), ms);
const hop = async (page) => { const seen = watch(page, 1400); await page.keyboard.press('Space'); return seen; };

const jumps = async () => {
  const [page, plain] = await Promise.all([start('&test=1'), start('')]);
  const a = await hop(page), up = Math.max(...a.map((q) => q[1])) - a[0][1], b = await hop(plain);
  ok('in the test version Space jumps, and not high', up > 0.3 && up < 0.8, `${up.toFixed(2)} m`);
  ok('and one lands where one was', Math.abs(a.at(-1)[3] - a[0][3]) < 0.05);
  ok('in the real one it does nothing', Math.max(...b.map((q) => q[1])) - b[0][1] < 0.08);
  // running and jumping about for a while: never on a floor higher than a step from where one was, never in the rock
  await page.keyboard.down('KeyW'); await page.keyboard.down('ShiftLeft');
  let worst = 0, lost = 0;
  for (let n = 0; n < 9; n++) {
    await page.evaluate((n) => { window.__field.player.yaw += 0.9 * (n % 3 ? 1 : -2); }, n);
    const s = await hop(page); for (let k = 1; k < s.length; k++) worst = Math.max(worst, s[k][3] - s[k - 1][3]);
    lost += await page.evaluate(() => { const { F, player: p } = window.__field; return F.column(Math.floor(p.x), Math.floor(p.z)).some((q) => Math.abs(q.lo - p.floorH) < 0.5) || p.climb || p.dive ? 0 : 1; });
  }
  await page.keyboard.up('KeyW'); await page.keyboard.up('ShiftLeft');
  ok('no jump brings one up more than a step', worst < 0.72, `${worst.toFixed(2)} m`); ok('nor into the rock', lost === 0, `${lost}`);
  await Promise.all([page.close(), plain.close()]);
};
const pushes = async () => {
  const page = await start('&dread=0');
  const list = await page.evaluate(() => {
    const { dressed, F } = window.__field, out = [], kinds = new Set();
    for (const d of dressed.values()) for (const [n, f] of (d.floats?.items ?? []).entries()) {
      if (f.orbit || f.kind === 'bead' || kinds.has(f.kind)) continue;
      // open water all round, no deeper than one wades, and room to push it
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let lo = null, fine = true;
        for (let k = -3; k <= 4 && fine; k++) { const s = F.column(Math.floor(f.x + dx * k), Math.floor(f.z + dz * k)).find((q) => Math.abs((q.wl ?? -99) - f.y) < 0.1); fine = Boolean(s) && (lo === null || Math.abs(s.lo - lo) < 0.05) && f.y - s.lo < 1.3 && !F.blockedBy(f.x + dx * k, f.z + dz * k, s.lo); if (s) lo = s.lo; }
        if (fine) { kinds.add(f.kind); out.push({ kind: f.kind, n, key: [...dressed.values()].indexOf(d), dx, dz, lo }); break; }
      }
    }
    return out;
  });
  ok('there is something on the water to push', list.length > 0, list.map((q) => q.kind).join(' '));
  for (const q of list.slice(0, 5)) {
    await page.evaluate((q) => { const f = window.__field, it = [...f.dressed.values()][q.key].floats.items[q.n]; window.it = it; f.place(it.x - q.dx * 2, q.lo, it.z - q.dz * 2, Math.atan2(-q.dx, -q.dz)); }, q);
    await page.waitForFunction(() => window.__field.ready, null, { timeout: 60000 });
    const from = await page.evaluate(() => [window.it.x, window.it.z]);
    await page.keyboard.down('KeyW');
    const r = await page.evaluate(() => new Promise((done) => { const p = window.__field.player, t = performance.now(); let near = 9; const look = () => { near = Math.min(near, Math.hypot(window.it.x - p.x, window.it.z - p.z)); if (performance.now() - t < 2600) requestAnimationFrame(look); else done({ near, x: window.it.x, z: window.it.z }); }; look(); }));
    await page.keyboard.up('KeyW');
    const went = Math.hypot(r.x - from[0], r.z - from[1]);
    ok(`${q.kind}: it gives way and one does not go through it`, went > 0.6 && r.near > 0.3, `${went.toFixed(2)} m, never nearer than ${r.near.toFixed(2)} m`);
  }
  await page.close();
};
// the way signs: walked along the line of the first area, and then led on
const signs = async () => {
  const page = await start('&dread=0');
  const r = await page.evaluate(async () => {
    const f = window.__field, { way, F, player: p } = f, frames = (n) => new Promise((done) => { const go = () => (n-- > 0 ? requestAnimationFrame(go) : done()); go(); });
    const lit = () => [...way.shown].filter(([, q]) => !q.out).map(([s]) => s), out = { most: 0, mixed: 0, seen: 0, stood: 0, goals: new Set() };
    const A = F.get(0, 0), hall = A.marks[0], line = F.line.slice(0, (hall.step ?? 560) + 12); out.want = [...A.vias.map((_, k) => (k + 1) / 10), 0]; out.legs = A.vias.map((v, k) => v.step - (A.vias[k - 1]?.step ?? 0));
    for (let k = 0; k < line.length; k += 6) {
      const a = line[k], b = line[Math.min(line.length - 1, k + 4)]; p.teleport(f.F, a.x + 0.5, a.z + 0.5, Math.atan2(a.x - b.x, a.z - b.z), a.y); await frames(10);
      const near = lit().filter((s) => Math.hypot(s.x - p.x, s.z - p.z) < 60), goals = new Set(near.map((s) => s.goal)); near.forEach((s) => out.goals.add(s.goal));
      out.stood++; out.most = Math.max(out.most, goals.size); if (goals.size > 1) out.mixed++; if (near.length) out.seen++;
    }
    const a = line[60]; f.place(a.x + 0.5, a.y, a.z + 0.5); await frames(90);
    const before = lit().length; way.goal++; await frames(40);
    out.before = before; out.left = lit().filter((s) => Math.floor(s.goal) !== way.goal).length; out.goals = [...out.goals];
    return out;
  });
  ok('there are signs along the way', r.seen > r.stood * 0.5, `at ${r.seen} of ${r.stood} places`);
  ok('they lead by the rooms on the way, one after the other', (() => { const seen = r.goals.filter((g) => g < 1), must = r.want.filter((g, k) => k >= r.legs.length || r.legs[k] >= 45); return must.every((g) => seen.includes(g)) && seen.every((g, k) => !k || r.want.indexOf(g) > r.want.indexOf(seen[k - 1])); })(), `${r.goals.join(' ')} (of ${r.want.join(' ')}; a leg under 45 m may go without one: ${r.legs.join(' ')} m)`);
  ok('no two that can be read say different things', r.mixed === 0, `mixed at ${r.mixed} places`);
  ok('led on, the old ones go out at once', r.before > 0 && r.left === 0, `${r.before} lit before, ${r.left} of them after`);
  await page.close();
};
await Promise.all([jumps(), pushes(), signs()]);
ok('no error in the page', !errors.length, errors.slice(0, 2).join(' | '));
await browser.close(); server.kill();
console.log(`FAILS ${fails}`); process.exitCode = fails ? 1 : 0;
