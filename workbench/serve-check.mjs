// The preset manager of serve.mjs refuses requests from other pages and a "save as new" onto an existing name.
//   node workbench/serve-check.mjs   (starts the server on port 8137; touches only presets named zz-serve-check-*)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), port = 8137, P = `zz-serve-check-${Date.now()}`; // unique per run, so no existing file is touched; never quoted whole in code
const file = (id) => path.join(here, 'looks', 'finish', `${id}.json`);
const call = (op, { headers = {}, body = '{}' } = {}) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, method: 'POST', path: `/looks-api/${op}`, headers: { 'content-length': Buffer.byteLength(body), ...headers } }, (res) => { res.resume(); res.on('end', () => ok(res.statusCode)); });
  r.on('error', no); r.end(body);
});
const get = (reqPath) => new Promise((ok, no) => {
  const r = http.request({ host: '127.0.0.1', port, method: 'GET', path: reqPath }, (res) => {
    let data = '';
    res.setEncoding('utf8');
    res.on('data', (c) => { data += c; });
    res.on('end', () => ok({ status: res.statusCode, body: data }));
  });
  r.on('error', no); r.end();
});
const body = fs.readFileSync(file('neutral'), 'utf8'), own = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, [path.join(here, 'serve.mjs'), `--port=${port}`]);
await new Promise((ok, no) => { server.stdout.once('data', ok); server.once('exit', () => no(new Error('server did not start'))); });
let fails = 0;
const check = (name, pass, got) => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}  (${got})`); };
try {
  let s = await call(`save?kind=finish&id=${P}-a`, { body, headers: { origin: 'http://example.com' } });
  check('another origin cannot write', s === 403 && !fs.existsSync(file(`${P}-a`)), s);
  s = await call(`save?kind=finish&id=${P}-b`, { body, headers: { host: `example.com:${port}` } });
  check('another host name (DNS rebinding) cannot write', s === 403 && !fs.existsSync(file(`${P}-b`)), s);
  s = await call(`save?kind=finish&id=${P}-c`, { body, headers: { origin: own } });
  check('the viewer itself can write', s === 200 && fs.existsSync(file(`${P}-c`)), s);
  fs.writeFileSync(file(`${P}-c`), 'kept');
  s = await call(`save?kind=finish&id=${P}-c&create=1`, { body, headers: { origin: own } });
  check('save as new never overwrites', s === 409 && fs.readFileSync(file(`${P}-c`), 'utf8') === 'kept', s);
  s = await call(`delete?kind=finish&id=${P}-c`, { headers: { host: `localhost:${port}`, origin: `http://localhost:${port}` } });
  check('delete works from localhost', s === 200 && !fs.existsSync(file(`${P}-c`)), s);
  const sheetsRes = await get('/sheets.json');
  const sheetIds = sheetsRes.status === 200 ? JSON.parse(sheetsRes.body).map((x) => x.id) : [];
  check('/sheets.json excludes world and journey', sheetsRes.status === 200 && sheetIds.length > 0 && !sheetIds.includes('world') && !sheetIds.includes('journey'), `${sheetsRes.status}, count=${sheetIds.length}`);
} finally {
  server.kill();
  for (const id of ['a', 'b', 'c']) fs.rmSync(file(`${P}-${id}`), { force: true });
}
console.log(fails ? `${fails} FAIL` : 'all PASS');
process.exit(fails ? 1 : 0);
