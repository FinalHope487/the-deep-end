// Static server for the viewer (Node built-ins only).
//   node workbench/serve.mjs [--lan] [--port=8080]
// Default: 127.0.0.1 only. --lan: all interfaces, and the LAN URL(s) are printed for a phone on the same network.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARAMS, checkPreset } from './js/params.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const args = process.argv.slice(2);
const lan = args.includes('--lan');
const port = Number((args.find((a) => a.startsWith('--port=')) || '').slice(7)) || 8080;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.jpg': 'image/jpeg', '.png': 'image/png' };
const roots = [['/vendor/', path.join(repo, 'tools', 'vendor')], ['/pictures/', path.join(repo, 'pictures')], ['/', here]];

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (url === '/presets.json') { // the preset ids of each kind, read from looks/<kind>/*.json (the panel switch lists them)
    const out = {};
    for (const kind of fs.readdirSync(path.join(here, 'looks'))) out[kind] = fs.readdirSync(path.join(here, 'looks', kind)).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).sort();
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out));
    return;
  }
  if (url === '/save-look') { saveLook(req, res); return; }
  for (const [prefix, dir] of roots) {
    if (!url.startsWith(prefix)) continue;
    const f = path.resolve(dir, url === '/' ? 'index.html' : url.slice(prefix.length));
    if (!f.startsWith(dir + path.sep) && f !== dir) break;
    if (prefix === '/' && (f.startsWith(path.join(here, 'out')) || f === path.join(here, 'serve.mjs') || f === path.join(here, 'shots.mjs'))) break;
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(res);
    return;
  }
  res.writeHead(404); res.end('not found');
});
// POST /save-look?kind=<kind>&id=<id>, body: the preset JSON -> writes looks/<kind>/<id>.json (the panel's "save" button).
// Refused with --lan (anyone on the Wi-Fi could write). The preset must pass the same check the viewer uses when it loads one.
function saveLook(req, res) {
  const reply = (code, text) => { res.writeHead(code, { 'content-type': 'text/plain; charset=utf-8' }); res.end(text); };
  if (req.method !== 'POST') return reply(405, 'POST only');
  if (lan) return reply(403, 'saving is off with --lan: run node workbench/serve.mjs without --lan');
  const q = new URL(req.url, 'http://x').searchParams, kind = q.get('kind') || '', id = q.get('id') || '';
  if (!Object.hasOwn(PARAMS, kind)) return reply(400, `unknown preset kind "${kind}"`);
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)) return reply(400, 'name: lower-case letters, digits and "-" only (at most 64), not starting with "-"');
  let body = '', size = 0;
  req.setEncoding('utf8');
  req.on('data', (chunk) => { size += chunk.length; if (size > 65536) { reply(413, 'too large'); req.destroy(); } else body += chunk; });
  req.on('end', () => {
    if (res.headersSent) return;
    let preset;
    try { preset = JSON.parse(body); } catch { return reply(400, 'body is not JSON'); }
    if (!preset || typeof preset !== 'object' || Array.isArray(preset)) return reply(400, 'body must be a JSON object');
    const bad = checkPreset(kind, preset);
    if (bad.length) return reply(400, bad.slice(0, 3).join('; '));
    const file = path.join(here, 'looks', kind, `${id}.json`);
    try { fs.writeFileSync(file, JSON.stringify(preset, null, 1) + '\n'); } catch (err) { return reply(500, String(err.message || err)); }
    reply(200, `workbench/looks/${kind}/${id}.json`);
  });
}

server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
  const q = '/index.html?sheet=m1-pool15-e5&stats=1';
  console.log(`local: http://127.0.0.1:${port}${q}`);
  if (lan) {
    for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`phone: http://${i.address}:${port}${q}`);
    console.log('The phone must be on the same Wi-Fi. If it does not open, allow Node through the firewall.');
  }
  console.log('(press Ctrl+C to stop)');
});
