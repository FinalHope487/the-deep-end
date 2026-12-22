// Pictures and figures of /field.html. node workbench/field-shots.mjs [--seed=28] [--only=start,line0] [--errors=42,7]
// Serves on port 8151 itself. Playwright is taken from NODE_MODULES (default: ./node_modules of the repo).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), repo = path.resolve(here, '..');
const require = createRequire(path.join(process.env.NODE_MODULES ?? path.join(repo, 'node_modules'), 'x.js'));
const { chromium } = require('@playwright/test');
const arg = (name, or) => (process.argv.find((a) => a.startsWith(`--${name}=`)) ?? `--${name}=${or}`).slice(name.length + 3);
const seed = Number(arg('seed', 28)), only = arg('only', '').split(',').filter(Boolean), others = arg('errors', '').split(',').filter(Boolean);
const out = path.join(repo, 'work', 'field', 'shots'), port = 8151;
fs.mkdirSync(out, { recursive: true });

const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), `--port=${port}`], { stdio: 'ignore' });
const browser = await chromium.launch({ channel: 'chromium', args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11'] });
const errors = [];
async function open(s) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
  page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(`seed ${s} ${m.type()}: ${m.text()}`); });
  page.on('pageerror', (e) => errors.push(`seed ${s} pageerror: ${e.message}`));
  page.on('response', (r) => { if (r.status() >= 400) errors.push(`seed ${s} ${r.status()} ${r.url()}`); });
  const t = Date.now();
  await page.goto(`http://127.0.0.1:${port}/field.html?seed=${s}&shot=1`);
  await page.waitForFunction(() => window.__field?.ready && window.__field.lightReady, null, { timeout: 90000 });
  return { page, ms: Date.now() - t };
}
const settle = async (page) => {
  await page.waitForFunction(() => window.__field.ready && window.__field.lightReady, null, { timeout: 60000 });
  await page.waitForTimeout(900);
};

try {
  const { page, ms } = await open(seed);
  const info = await page.evaluate(() => {
    const gl = window.__field.renderer.getContext(), dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return { gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : '?', buildSeconds: window.__field.stats.buildSeconds };
  });
  console.log(`seed ${seed}: ready in ${ms} ms (world ${info.buildSeconds.toFixed(1)} s) on ${info.gpu}`);
  // the views, worked out from the world itself
  const views = await page.evaluate(() => {
    const W = window.__field, F = W.F, line = F.line, list = [['start', W.startPlace()]];
    const yawTo = (dx, dz) => Math.atan2(-dx, -dz);
    for (let n = 0; n < 10; n++) {
      const i = Math.floor(((n + 0.5) / 10) * line.length), p = line[i], q = line[Math.min(line.length - 1, i + 7)];
      list.push([`line${n}`, { x: p.x + 0.5, y: p.y, z: p.z + 0.5, yaw: yawTo(q.x - p.x, q.z - p.z), pitch: Math.max(-0.45, Math.min(0.35, Math.atan2(q.y - p.y - 1.2, Math.hypot(q.x - p.x, q.z - p.z) || 1))) }]);
    }
    for (let n = 0; n < 4; n++) list.push([`mark${n}`, W.markPlace(n)]);
    // each landmark from the ground below it too
    for (let n = 0; n < 4; n++) {
      const m = F.marks[n], foot = F.column(m.x, m.z)[0].lo;
      let seen = null;
      for (const r of [11, 9, 13, 7]) for (let a = 0; a < 8 && !seen; a++) {
        const x = Math.floor(m.x + Math.cos((a * Math.PI) / 4) * r), z = Math.floor(m.z + Math.sin((a * Math.PI) / 4) * r);
        const s = F.column(x, z).find((q) => Math.abs(q.lo - foot) < 1.3 && q.hi - q.lo > 6);
        if (s && !F.blockedBy(x + 0.5, z + 0.5, s.lo)) seen = { x: x + 0.5, y: s.lo, z: z + 0.5, yaw: yawTo(m.x - x, m.z - z), pitch: 0.45 };
      }
      if (seen) list.push([`mark${n}-ground`, seen]);
    }
    for (const p of W.places()) list.push([p.id, p]);
    { const i = Math.floor(line.length * 0.83), p = line[i], q = line[i + 7]; list.push(['exit-way', { x: p.x + 0.5, y: p.y, z: p.z + 0.5, yaw: yawTo(q.x - p.x, q.z - p.z), pitch: 0 }]); }
    // signs from near by, one of each make, the way out and a stair
    for (const [id, ok] of [['sign-wall', (s) => s.how === 'wall'], ['sign-hung', (s) => s.how === 'hung'], ['sign-post', (s) => s.how === 'post'], ['sign-stair', (s) => s.climb]]) {
      const s = [...W.way.shown.keys()].find(ok), c = s && F.column(Math.floor(s.x + s.nx * 3.4), Math.floor(s.z + s.nz * 3.4)).find((q) => Math.abs(q.lo - s.floor) < 1.5);
      if (c) list.push([id, { x: s.x + s.nx * 3.4 + s.nz * 0.7, y: c.lo, z: s.z + s.nz * 3.4 - s.nx * 0.7, yaw: yawTo(-s.nx * 3.4 - s.nz * 0.7, -s.nz * 3.4 + s.nx * 0.7), pitch: Math.atan2(s.y - c.lo - 1.6, 3.4) }]);
    }
    // a long sheet of water, seen low
    let best = null;
    for (let z = -180; z < 180; z += 3) for (let x = -180; x < 180; x += 3) for (const s of F.column(x, z)) {
      if (!(s.wl === s.wl) || s.wl - s.lo > 0.6 || s.hi - s.wl < 3 || s.far > 60) continue;
      for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let k = 0;
        while (k < 30 && F.column(x + dx * (k + 1), z + dz * (k + 1)).some((t) => Math.abs(t.wl - s.wl) < 0.05) && !F.blockedBy(x + dx * (k + 1) + 0.5, z + dz * (k + 1) + 0.5, s.lo)) k++;
        const score = k * Math.min(10, s.hi - s.lo);
        if (!best || score > best.score) best = { score, x: x + 0.5, y: s.lo, z: z + 0.5, yaw: yawTo(dx, dz), pitch: -0.2 };
      }
    }
    if (best) list.push(['water-low', best]);
    return list;
  });
  const figures = [];
  for (const [name, p] of views) {
    if (only.length && !only.includes(name)) continue;
    await page.evaluate((q) => window.__field.go(q), p);
    await settle(page);
    await page.screenshot({ path: path.join(out, `${seed}-${name}.png`) });
    const f = await page.evaluate(() => ({ ms: window.__field.bench(40), tri: window.__field.renderer.info.render.triangles, fps: window.__field.stats.fps, frame: window.__field.stats.frameMs }));
    figures.push(f.ms);
    console.log(`${name}: ${f.ms.toFixed(2)} ms/frame, ${(f.tri / 1000).toFixed(0)}k tri (both passes), ${f.fps} fps, at ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)},${p.yaw.toFixed(2)},${(p.pitch ?? 0).toFixed(2)}`);
  }
  figures.sort((a, b) => a - b);
  if (figures.length) console.log(`frame time median ${figures[figures.length >> 1].toFixed(2)} ms, worst ${figures.at(-1).toFixed(2)} ms`);
  const chunk = await page.evaluate(() => { const t = [...window.__field.stats.buildTimes].sort((a, b) => a - b); return [t.length, t[t.length >> 1], t.at(-1)]; });
  console.log(`chunks meshed ${chunk[0]}, median ${chunk[1].toFixed(1)} ms, worst ${chunk[2].toFixed(1)} ms`);
  await page.close();
  for (const s of others) { const o = await open(Number(s)); await o.page.waitForTimeout(1500); await o.page.screenshot({ path: path.join(out, `${s}-start.png`) }); console.log(`seed ${s}: ready in ${o.ms} ms`); await o.page.close(); }
} finally {
  console.log(errors.length ? `console:\n${[...new Set(errors)].join('\n')}` : 'console: clean');
  await browser.close();
  server.kill();
}
