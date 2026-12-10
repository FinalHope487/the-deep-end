// The one command that makes workbench pictures.
//   node workbench/shots.mjs <sheet> [--stage=tile|sun|water|indirect|final] [--out=<name>] [--serve] [--gallery]
// --gallery makes one contact sheet of every camera pair <name>-dry / <name>-wet of the room (one row per component, dry left, wet right).
// --serve keeps the local server running and prints the walk URL (first-person walk in the viewer).
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { loadSheetRoom } from './js/join-rooms.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const args = process.argv.slice(2);
const sheet = args.find((a) => !a.startsWith('--'));
const opt = (k, d) => (args.find((a) => a.startsWith(`--${k}=`)) || '').slice(k.length + 3) || d;
if (!sheet) { console.error('usage: node workbench/shots.mjs <sheet> [--stage=...] [--out=name] [--serve] [--gallery]'); process.exit(2); }
const stage = opt('stage', 'final');
const outName = opt('out', `${sheet}-${stage}`);
if (!/^[\w.-]+$/.test(sheet) || !/^[\w.-]+$/.test(outName)) { console.error('bad sheet or out name'); process.exit(2); }

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.jpg': 'image/jpeg', '.png': 'image/png' };
const roots = [['/vendor/', path.join(repo, 'tools', 'vendor')], ['/pictures/', path.join(repo, 'pictures')], ['/', here]];

function startServer() {
  const server = http.createServer((req, res) => {
    const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
    for (const [prefix, dir] of roots) {
      if (!url.startsWith(prefix)) continue;
      const f = path.resolve(dir, url === '/' ? 'index.html' : url.slice(prefix.length));
      if (!f.startsWith(dir + path.sep) && f !== dir) break;
      if (prefix === '/' && f.startsWith(path.join(here, 'out'))) break;
      if (!fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
      res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
      fs.createReadStream(f).pipe(res);
      return;
    }
    res.writeHead(404); res.end('not found');
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok({ server, base: `http://127.0.0.1:${server.address().port}` })));
}

const git = (c) => { try { return execSync(`git ${c}`, { cwd: repo, encoding: 'utf8' }).trim(); } catch { return ''; } };
const hash = (git('rev-parse --short HEAD') || 'nogit') + (git('status --porcelain -- workbench') ? '+dirty' : '');

// item 39: "view": { "aspect": width / height } in the sheet sets the picture width (height stays 900)
const aspect = JSON.parse(fs.readFileSync(path.join(here, 'sheets', `${sheet}.json`), 'utf8')).view?.aspect;
if (aspect !== undefined && !(typeof aspect === 'number' && aspect >= 0.5 && aspect <= 2.4)) { console.error('sheet: "view.aspect" must be a number from 0.5 to 2.4'); process.exit(2); }
const W = aspect === undefined ? 888 : Math.round(900 * aspect);

const { server, base } = await startServer();
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Camera pairs of a room: `<name>-dry` with `<name>-wet`. Anything else (e.g. "main") is ignored; a lone half is an error.
function galleryPairs(cameras) {
  const names = Object.keys(cameras).filter((n) => /-(dry|wet)$/.test(n));
  const bases = [...new Set(names.map((n) => n.replace(/-(dry|wet)$/, '')))];
  const lone = names.filter((n) => !(names.includes(`${n.replace(/-(dry|wet)$/, '')}-dry`) && names.includes(`${n.replace(/-(dry|wet)$/, '')}-wet`)));
  if (lone.length) throw new Error(`gallery: camera without its pair: ${lone.join(', ')}`);
  if (!bases.length) throw new Error('gallery: the room has no camera pair <name>-dry / <name>-wet');
  return bases;
}

if (args.includes('--serve')) {
  console.log(`walk in the room: ${base}/index.html?sheet=${sheet}\n(press Ctrl+C to stop)`);
} else if (args.includes('--gallery')) {
  const sheetJson = JSON.parse(fs.readFileSync(path.join(here, 'sheets', `${sheet}.json`), 'utf8'));
  const room = await loadSheetRoom(sheetJson, (id) => fs.readFileSync(path.join(here, 'rooms', `${id}.room.json`), 'utf8'));
  const bases = galleryPairs(room.cameras);
  const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
  try {
    const page = await browser.newPage({ viewport: { width: W, height: 900 }, deviceScaleFactor: 1 });
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[page ${m.type()}]`, m.text()); });
    page.on('pageerror', (e) => console.log('[page exception]', e.message));
    const shots = {};
    for (const cam of bases.flatMap((b) => [`${b}-dry`, `${b}-wet`])) {
      await page.goto(`${base}/index.html?sheet=${sheet}&shot=1&stage=${stage}&camera=${encodeURIComponent(cam)}`);
      await page.waitForFunction(() => window.__wb && (window.__wb.ready || window.__wb.error), null, { timeout: 120000 });
      const err = await page.evaluate(() => window.__wb.error);
      if (err) throw new Error(`viewer error (camera ${cam}): ${err}`);
      const roomId = await page.evaluate(() => window.__wb.room.id);
      if (roomId !== room.id) throw new Error(`camera ${cam}: viewer loaded room "${roomId}", expected "${room.id}"`);
      shots[cam] = await page.evaluate(() => window.__wb.still(4.0));
      console.log(`captured ${cam}`);
    }
    const ids = `${room.id} | light ${sheetJson.light} | water ${sheetJson.water} | material ${sheetJson.material}${sheetJson.finish === undefined ? '' : ` | finish ${sheetJson.finish}`}`;
    const when = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const cell = (cam) => `<div style="width:444px"><img src="${shots[cam]}" style="width:444px;height:${Math.round((444 * 900) / W)}px;display:block"><div style="padding:2px 6px;height:20px">${esc(cam)}</div></div>`;
    const rowsHtml = bases.map((b) => `<div style="display:flex">${cell(`${b}-dry`)}${cell(`${b}-wet`)}</div>`).join('');
    const sheetPage = await browser.newPage({ viewport: { width: 888, height: 600 }, deviceScaleFactor: 1 });
    await sheetPage.setContent(`<!doctype html><body style="margin:0;background:#111"><div id="gallery" style="width:888px;background:#111;color:#fff;font:15px/20px monospace">
      <div style="display:flex;padding:6px 6px 2px"><div style="width:444px">DRY</div><div style="width:444px">WET</div></div>${rowsHtml}
      <div style="padding:8px 12px;height:44px">${esc(room.id)} gallery | commit ${esc(hash)} | ${esc(when)} | stage ${esc(stage)}<br>${esc(ids)}</div></div></body>`);
    await sheetPage.waitForFunction(() => [...document.images].every((i) => i.complete && i.naturalWidth > 0));
    fs.mkdirSync(path.join(here, 'out'), { recursive: true });
    const outPath = path.join(here, 'out', `${outName}.png`);
    await sheetPage.locator('#gallery').screenshot({ path: outPath });
    const size = await sheetPage.evaluate(() => { const b = document.getElementById('gallery').getBoundingClientRect(); return `${Math.round(b.width)}x${Math.round(b.height)}`; });
    console.log(`contact sheet: ${outPath} (${size}, ${bases.length * 2} views: ${bases.join(', ')})`);
    console.log(`commit ${hash} | ${when} | ${ids} | stage ${stage}`);
  } finally {
    await browser.close();
    server.close();
  }
} else {
  const browser = await chromium.launch({ headless: true, args: ['--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=d3d11', '--enable-webgl'] });
  try {
    const page = await browser.newPage({ viewport: { width: W, height: 900 }, deviceScaleFactor: 1 });
    page.on('console', (m) => { if (['error', 'warning'].includes(m.type())) console.log(`[page ${m.type()}]`, m.text()); });
    page.on('pageerror', (e) => console.log('[page exception]', e.message));
    await page.goto(`${base}/index.html?sheet=${sheet}&shot=1&stage=${stage}`);
    await page.waitForFunction(() => window.__wb && (window.__wb.ready || window.__wb.error), null, { timeout: 120000 });
    const err = await page.evaluate(() => window.__wb.error);
    if (err) throw new Error(`viewer error: ${err}`);
    const info = await page.evaluate(() => ({ room: window.__wb.room.id, ref: window.__wb.room.ref, sheet: window.__wb.sheet, gl: window.__wb.glRenderer, verts: window.__wb.vertices }));
    const ft = await page.evaluate(() => window.__wb.measure(300, 30));
    const shot = await page.evaluate(() => window.__wb.still(4.0));
    const ids = `${info.room} | light ${info.sheet.light} | water ${info.sheet.water} | material ${info.sheet.material}${info.sheet.finish === undefined ? '' : ` | finish ${info.sheet.finish}`}`;
    const when = new Date().toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
    const stats = `frame mean ${ft.mean.toFixed(1)} ms  p99 ${ft.p99.toFixed(1)} ms  (render cost, 300 frames)`;

    const cmp = await browser.newPage({ viewport: { width: 2 * W, height: 960 }, deviceScaleFactor: 1 });
    await cmp.setContent(`<!doctype html><body style="margin:0;background:#111"><div id="comparison" style="width:${2 * W}px;background:#111;color:#fff;font:15px/20px monospace">
      <div style="display:flex;height:900px"><img id="a" src="${shot}" style="width:${W}px;height:900px">
      <div style="width:${W}px;height:900px;display:flex;align-items:center;justify-content:center;background:#000"><img id="b" src="${base}/${info.ref}" style="width:${W}px;height:900px;object-fit:contain"></div></div>
      <div style="padding:8px 12px;height:44px">render (left) vs ${esc(info.ref)} (right) | commit ${esc(hash)} | ${esc(when)} | stage ${esc(stage)}<br>${esc(ids)} | ${esc(stats)}</div></div></body>`);
    await cmp.waitForFunction(() => document.getElementById('a').complete && document.getElementById('b').complete && document.getElementById('b').naturalWidth > 0);
    fs.mkdirSync(path.join(here, 'out'), { recursive: true });
    const outPath = path.join(here, 'out', `${outName}.png`);
    await cmp.locator('#comparison').screenshot({ path: outPath });
    console.log(`picture: ${outPath}`);
    console.log(`commit ${hash} | ${when} | ${ids} | stage ${stage}`);
    console.log(`frame time: mean ${ft.mean.toFixed(2)} ms, p99 ${ft.p99.toFixed(2)} ms, min ${ft.min.toFixed(2)}, max ${ft.max.toFixed(2)} (n=${ft.n}, render cost with GPU sync)`);
    console.log(`webgl renderer: ${info.gl} | vertices: ${info.verts}`);
  } finally {
    await browser.close();
    server.close();
  }
}
