// Static server for the viewer (Node built-ins only).
//   node workbench/serve.mjs [--lan | --host=<address>] [--port=8080]
// Default: 127.0.0.1 only. --lan: all interfaces, and the LAN URL(s) are printed for a phone on the same network.
// --host=<address>: that address (plus this PC's loopback) only, e.g. the PC's VPN (Tailscale) address: a phone on the VPN reaches it, the Wi-Fi does not.
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { PARAMS, checkPreset } from './js/params.js';
import { sanitizeOverrides } from '../js/region-looks.js';
import { validateDefaultSnapshot } from '../js/default-snapshot.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const repo = path.resolve(here, '..');
const args = process.argv.slice(2);
const lan = args.includes('--lan');
const host = (args.find((a) => a.startsWith('--host=')) || '').slice(7);
const remote = lan || host !== ''; // other devices can reach the server
const port = Number((args.find((a) => a.startsWith('--port=')) || '').slice(7)) || 8080;
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.jpg': 'image/jpeg', '.png': 'image/png' };
const roots = [['/vendor/', path.join(repo, 'tools', 'vendor')], ['/pictures/', path.join(repo, 'pictures')], ['/audio/', path.join(repo, 'audio')], ['/v1js/', path.join(repo, 'js')], ['/', here]];

const server = http.createServer((req, res) => {
  const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (url === '/presets.json') { // the preset ids of each kind, read from looks/<kind>/*.json (the panel switch lists them)
    const out = {};
    for (const entry of fs.readdirSync(path.join(here, 'looks'), { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      out[entry.name] = fs.readdirSync(path.join(here, 'looks', entry.name)).filter((n) => n.endsWith('.json')).map((n) => n.slice(0, -5)).sort();
    }
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out));
    return;
  }
  if (url === '/sheets.json') { // the room picker (rooms.html): every sheet id, and whether pictures/<id>.jpg exists to show beside it
    const out = fs.readdirSync(path.join(here, 'sheets')).filter((n) => n.endsWith('.json') && n !== 'world.json' && n !== 'journey.json').map((n) => n.slice(0, -5)).sort()
      .map((id) => ({ id, picture: fs.existsSync(path.join(repo, 'pictures', `${id.replace(/-rebuild$/, '')}.jpg`)) ? `${id.replace(/-rebuild$/, '')}.jpg` : null }));
    res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(out));
    return;
  }
  if (url.startsWith('/looks-api/')) { looksApi(url.slice(11), req, res); return; }
  for (const [prefix, dir] of roots) {
    if (!url.startsWith(prefix)) continue;
    const f = path.resolve(dir, url === '/' ? 'index.html' : url.slice(prefix.length));
    if (!f.startsWith(dir + path.sep) && f !== dir) break;
    if (prefix === '/v1js/' && path.extname(f) !== '.js') break;
    if (prefix === '/' && (f.startsWith(path.join(here, 'out')) || f === path.join(here, 'serve.mjs') || f === path.join(here, 'shots.mjs'))) break;
    if (!fs.existsSync(f) || !fs.statSync(f).isFile()) continue;
    res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream', 'cache-control': 'no-store' });
    fs.createReadStream(f).pipe(res);
    return;
  }
  res.writeHead(404); res.end('not found');
});
// The panel's preset manager (local only; every call is refused with --lan or --host, where other devices could reach it).
//   GET  /looks-api/index                       -> { kind: [{ id, sheets: [sheet ids], fixed: bool }] }
//   POST /looks-api/save?kind=&id=   body JSON  -> writes looks/<kind>/<id>.json (new or in place); checked like a loaded preset
//   POST /looks-api/rename?kind=&id=&to=        -> renames the file and rewrites every sheet that names it
//   POST /looks-api/delete?kind=&id=            -> deletes the file; refused while a sheet or code names it
// save with &create=1 never overwrites. Every call must come from the viewer's own address: another web page may not write (it could
// otherwise post to 127.0.0.1 without asking), nor a foreign host name that resolves to it.
// A preset is "fixed" (no rename, no delete) when code names it: a default (neutral, mid) or a test.
const ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const presetFile = (kind, id) => path.join(here, 'looks', kind, `${id}.json`);
function sheetUse() { // kind -> id -> [sheet ids]
  const use = {};
  for (const kind of Object.keys(PARAMS)) use[kind] = {};
  for (const n of fs.readdirSync(path.join(here, 'sheets')).filter((f) => f.endsWith('.json'))) {
    let sheet;
    try { sheet = JSON.parse(fs.readFileSync(path.join(here, 'sheets', n), 'utf8')); } catch { continue; }
    for (const kind of Object.keys(PARAMS)) if (typeof sheet[kind] === 'string') (use[kind][sheet[kind]] ||= []).push(n.slice(0, -5));
  }
  return use;
}
let codeText = null;
function namedInCode(id) { // a quoted id in the workbench code (defaults, tests, picture scripts)
  if (codeText === null) {
    const files = [...fs.readdirSync(here).filter((f) => f.endsWith('.mjs')).map((f) => path.join(here, f)), ...fs.readdirSync(path.join(here, 'js'), { recursive: true }).filter((f) => f.endsWith('.js')).map((f) => path.join(here, 'js', f))];
    codeText = files.map((f) => fs.readFileSync(f, 'utf8')).join('\n');
  }
  return codeText.includes(`'${id}'`) || codeText.includes(`"${id}"`);
}
function looksApi(op, req, res) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': typeof body === 'string' ? 'text/plain; charset=utf-8' : 'application/json', 'cache-control': 'no-store' }); res.end(typeof body === 'string' ? body : JSON.stringify(body)); };
  if (remote) return reply(403, 'the preset manager is off with --lan or --host: run node workbench/serve.mjs without them');
  const { host, origin } = req.headers;
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(host) || (origin !== undefined && origin !== `http://${host}`)) return reply(403, `the preset manager only answers the viewer opened at http://127.0.0.1:${port}`);
  const q = new URL(req.url, 'http://x').searchParams, kind = q.get('kind') || '', id = q.get('id') || '';
  if (op === 'default-snapshot') {
    const file = path.join(here, 'looks', 'default-snapshot.json');
    if (req.method === 'GET') {
      if (!fs.existsSync(file)) return reply(200, { exists: false, snapshot: null });
      let raw;
      try { raw = JSON.parse(fs.readFileSync(file, 'utf8')); }
      catch (err) { return reply(500, `default-snapshot.json is not valid JSON: ${err.message || err}`); }
      const checked = validateDefaultSnapshot(raw, checkPreset);
      if (!checked.ok) return reply(500, `default-snapshot.json invalid: ${checked.errors.slice(0, 5).join('; ')}`);
      return reply(200, { exists: true, snapshot: checked.snapshot });
    }
    if (req.method !== 'POST') return reply(405, 'GET or POST only');
    let body = '', size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => { size += chunk.length; if (size > 262144) { reply(413, 'too large'); req.destroy(); } else body += chunk; });
    req.on('end', () => {
      if (res.headersSent) return;
      let raw;
      try { raw = JSON.parse(body); } catch { return reply(400, 'body is not JSON'); }
      const checked = validateDefaultSnapshot(raw, checkPreset);
      if (!checked.ok) return reply(400, `invalid default snapshot: ${checked.errors.slice(0, 5).join('; ')}`);
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      try {
        fs.writeFileSync(tmp, JSON.stringify(checked.snapshot, null, 2) + '\n');
        fs.renameSync(tmp, file);
      } catch (err) {
        try { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); } catch { /* ignore cleanup error */ }
        return reply(500, String(err.message || err));
      }
      return reply(200, { exists: true, file: 'workbench/looks/default-snapshot.json', snapshot: checked.snapshot });
    });
    return;
  }
  if (op === 'region-overrides') {
    const file = path.join(here, 'looks', 'region-overrides.json');
    if (req.method === 'GET') {
      if (!fs.existsSync(file)) return reply(200, {});
      try { return reply(200, sanitizeOverrides(JSON.parse(fs.readFileSync(file, 'utf8')))); }
      catch { return reply(200, {}); }
    }
    if (req.method !== 'POST') return reply(405, 'GET or POST only');
    let body = '', size = 0;
    req.setEncoding('utf8');
    req.on('data', (chunk) => { size += chunk.length; if (size > 65536) { reply(413, 'too large'); req.destroy(); } else body += chunk; });
    req.on('end', () => {
      if (res.headersSent) return;
      let raw;
      try { raw = JSON.parse(body); } catch { return reply(400, 'body is not JSON'); }
      const clean = sanitizeOverrides(raw);
      try { fs.writeFileSync(file, JSON.stringify(clean, null, 2) + '\n'); }
      catch (err) { return reply(500, String(err.message || err)); }
      return reply(200, clean);
    });
    return;
  }
  if (op === 'index') {
    const use = sheetUse(), out = {};
    for (const k of Object.keys(PARAMS)) out[k] = fs.readdirSync(path.join(here, 'looks', k)).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5)).sort()
      .map((i) => ({ id: i, sheets: (use[k][i] || []).sort(), fixed: namedInCode(i) }));
    return reply(200, out);
  }
  if (req.method !== 'POST') return reply(405, 'POST only');
  if (!Object.hasOwn(PARAMS, kind)) return reply(400, `unknown preset kind "${kind}"`);
  if (!ID.test(id)) return reply(400, 'name: lower-case letters, digits and "-" only (at most 64), not starting with "-"');
  if (op === 'save') {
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
      try { fs.writeFileSync(presetFile(kind, id), JSON.stringify(preset, null, 1) + '\n', { flag: q.get('create') ? 'wx' : 'w' }); }
      catch (err) { return err.code === 'EEXIST' ? reply(409, `"${id}" already exists`) : reply(500, String(err.message || err)); }
      reply(200, `workbench/looks/${kind}/${id}.json`);
    });
    return;
  }
  if (!fs.existsSync(presetFile(kind, id))) return reply(404, `no ${kind} preset "${id}"`);
  if (namedInCode(id)) return reply(409, `"${id}" is named in the workbench code (a default or a test); it cannot be renamed or deleted`);
  const sheets = sheetUse()[kind][id] || [];
  if (op === 'delete') {
    if (sheets.length) return reply(409, `"${id}" is used by ${sheets.length} sheet(s): ${sheets.slice(0, 5).join(', ')}${sheets.length > 5 ? ', ...' : ''}`);
    fs.unlinkSync(presetFile(kind, id));
    return reply(200, `deleted workbench/looks/${kind}/${id}.json`);
  }
  if (op === 'rename') {
    const to = q.get('to') || '';
    if (!ID.test(to)) return reply(400, 'new name: lower-case letters, digits and "-" only (at most 64), not starting with "-"');
    if (fs.existsSync(presetFile(kind, to))) return reply(409, `"${to}" already exists`);
    fs.renameSync(presetFile(kind, id), presetFile(kind, to));
    for (const s of sheets) { // rewrite only the one key; the rest of the file keeps its text
      const f = path.join(here, 'sheets', `${s}.json`), text = fs.readFileSync(f, 'utf8');
      fs.writeFileSync(f, text.replace(new RegExp(`("${kind}"\\s*:\\s*)"${id}"`), `$1"${to}"`));
    }
    return reply(200, `renamed to ${to}; ${sheets.length} sheet(s) updated`);
  }
  reply(404, 'unknown operation');
}

server.listen(port, host || (lan ? '0.0.0.0' : '127.0.0.1'), () => {
  const q = '/index.html?sheet=m1-pool15-e5&stats=1';
  if (host) console.log(`phone (VPN): http://${host}:${port}/index.html?world=1`);
  else console.log(`local: http://127.0.0.1:${port}${q}`);
  if (lan) {
    for (const list of Object.values(os.networkInterfaces())) for (const i of list || []) if (i.family === 'IPv4' && !i.internal) console.log(`phone: http://${i.address}:${port}${q}`);
    console.log('The phone must be on the same Wi-Fi. If it does not open, allow Node through the firewall.');
  }
  console.log('(press Ctrl+C to stop)');
});
// With --host, also answer on this PC's own loopback (the Wi-Fi still cannot reach it): the desktop app's
// preview checks 127.0.0.1:<port> and stops a server that never answers there.
if (host) http.createServer(server.listeners('request')[0]).listen(port, '127.0.0.1');
